import assert from "node:assert/strict";
import Database from "better-sqlite3";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  initializeAccessAdminAuditSchema,
  type AdminAuditEvent,
} from "../src/db/access-admin-audit.js";
import {
  initializeAccessAuthority,
  bootstrapOperatorCredential,
  revokeOperatorCredential,
  checkCurrentFileRead,
  type TrustedOperatorContext,
} from "../src/db/access-authority.js";

const directory = mkdtempSync(join(tmpdir(), "baobab-access-authority-"));
const path = join(directory, "authority.sqlite");
let db: Database.Database | undefined;
let observer: Database.Database | undefined;
let failedBootstrapDb: Database.Database | undefined;
let assertions = 0;
let report: string | undefined;
const operator: TrustedOperatorContext = { operatorRef: "operator-test-1", authorizationSource: "os-acl" };

function check(actual: unknown, expected: unknown, label: string): void {
  assertions += 1;
  assert.deepEqual(actual, expected, label);
}

function count(connection: Database.Database, table: "access_admin_events" | "access_actors_v1" | "access_credentials_v1" | "access_grants_v1"): number {
  const row = connection.prepare<[], { count: number }>(`SELECT COUNT(*) AS count FROM ${table}`).get();
  if (!row) throw new Error("fixture-count-row-missing");
  return row.count;
}

function revision(connection: Database.Database): string | undefined {
  return connection.prepare<[], { revision: string }>(
    "SELECT revision FROM access_policy_meta_v1 WHERE singleton_id = 1",
  ).get()?.revision;
}

function events(connection: Database.Database): AdminAuditEvent[] {
  return connection.prepare<[], { canonical_body: string }>(
    "SELECT canonical_body FROM access_admin_events ORDER BY rowid",
  ).all().map(row => JSON.parse(row.canonical_body) as AdminAuditEvent);
}

try {
  const failedBootstrapPath = join(directory, "failed-bootstrap.sqlite");
  failedBootstrapDb = new Database(failedBootstrapPath);
  failedBootstrapDb.pragma("foreign_keys = ON");
  initializeAccessAuthority(failedBootstrapDb, 900);
  initializeAccessAdminAuditSchema(failedBootstrapDb);
  const beforeFailedBootstrapRevision = revision(failedBootstrapDb);
  failedBootstrapDb.exec(`CREATE TRIGGER synthetic_admin_audit_failure
    BEFORE INSERT ON access_admin_events
    BEGIN SELECT RAISE(ABORT, 'synthetic admin audit SQL failure'); END`);
  const failedBootstrap = bootstrapOperatorCredential({
    db: failedBootstrapDb, operator, actorId: "actor-failed", projectId: "project-failed", subjectId: "file-failed",
    destination: "baobab.files.read-text", ttlSeconds: 300, nowEpochMs: 900,
  });
  check(failedBootstrap.status, "rolled-back", "real writer failure rolls back first bootstrap");
  check("value" in failedBootstrap, false, "failed bootstrap returns no credential");
  failedBootstrapDb.close();
  failedBootstrapDb = new Database(failedBootstrapPath, { readonly: true });
  check(count(failedBootstrapDb, "access_actors_v1"), 0, "failed first bootstrap leaves no actor");
  check(count(failedBootstrapDb, "access_credentials_v1"), 0, "failed first bootstrap leaves no credential row");
  check(count(failedBootstrapDb, "access_grants_v1"), 0, "failed first bootstrap leaves no grant");
  check(count(failedBootstrapDb, "access_admin_events"), 0, "failed first bootstrap leaves no event");
  check(revision(failedBootstrapDb), beforeFailedBootstrapRevision, "failed first bootstrap preserves policy revision");
  failedBootstrapDb.close();
  failedBootstrapDb = undefined;

  db = new Database(path);
  db.pragma("foreign_keys = ON");
  initializeAccessAuthority(db, 1000);
  initializeAccessAdminAuditSchema(db);
  db.pragma("journal_mode = WAL");
  observer = new Database(path);
  observer.pragma("foreign_keys = ON");

  const boot = bootstrapOperatorCredential({
    db, operator, actorId: "actor-1", projectId: "project-1", subjectId: "file-1",
    destination: "baobab.files.read-text", ttlSeconds: 300, nowEpochMs: 1000,
  });
  check(boot.status, "committed", "first actor bootstrap commits with the real admin writer");
  if (boot.status !== "committed") throw new Error("expected-committed-bootstrap");
  check(boot.value.expiresAtMs, 301000, "TTL produces bounded expiry");
  check(count(observer, "access_admin_events"), 1, "bootstrap event is durable to an independent connection");
  const bootstrapEvent = events(observer)[0];
  check(bootstrapEvent.actor, { kind: "local-operator", operatorRef: "operator-test-1" },
    "bootstrap records the tagged operator reference");
  check(bootstrapEvent.operation, "credential.bootstrap", "bootstrap operation is explicit");
  check(bootstrapEvent.subject, {
    kind: "actor", ref: "actor-1", initialGrant: { projectRef: "project-1", fileRef: "file-1" },
  }, "bootstrap event binds the exact actor and inserted project/file grant");
  check(JSON.stringify(bootstrapEvent).includes(boot.value.token), false, "audit event does not contain issued token");
  check(Object.keys(bootstrapEvent).sort(),
    ["actor", "correlationId", "eventId", "occurredAtMs", "operation", "outcome", "reason", "scopeId", "subject"].sort(),
    "event contains only the writer's closed fields");

  const read = (connection: Database.Database, file: string, time: number, project = "project-1", token = boot.value.token) =>
    connection.transaction(() => checkCurrentFileRead({ db: connection, credentialId: boot.value.credentialId,
      token, projectId: project, subjectId: file, destination: "baobab.files.read-text", nowEpochMs: time })).immediate();
  check(read(db, "file-1", 1000).status, "allow", "canonical token allows exact project/file grant");
  const unicodeAlias = String.fromCharCode(boot.value.token.charCodeAt(0) + 0x100) + boot.value.token.slice(1);
  check(unicodeAlias.length, boot.value.token.length, "unicode alias keeps length");
  check(Buffer.from(unicodeAlias, "ascii").equals(Buffer.from(boot.value.token, "ascii")), true,
    "unicode alias demonstrates lossy ASCII collision");
  check(read(db, "file-1", 1000, "project-1", unicodeAlias).status, "invalid", "unicode ASCII alias rejected");
  check(read(db, "file-1", 1000, "project-1", boot.value.token.slice(0, boot.value.token.length - 1)).status,
    "invalid", "wrong-length token rejected");
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  const finalIndex = alphabet.indexOf(boot.value.token.charAt(boot.value.token.length - 1));
  const noncanonicalAlias = boot.value.token.slice(0, -1) + alphabet[finalIndex + 1];
  check(Buffer.from(noncanonicalAlias, "base64url").equals(Buffer.from(boot.value.token, "base64url")), true,
    "noncanonical trailing-bit fixture aliases decoded bytes");
  check(read(db, "file-1", 1000, "project-1", noncanonicalAlias).status, "invalid", "noncanonical trailing bits rejected");
  const canonicalWrongToken = (boot.value.token.charAt(0) === "A" ? "B" : "A") + boot.value.token.slice(1);
  check(canonicalWrongToken.length, 43, "wrong canonical token retains canonical length");
  check(read(db, "file-1", 1000, "project-1", canonicalWrongToken).status, "deny", "canonical wrong token denied");
  check(read(db, "file-2", 1000).status, "deny", "other file denied");
  check(read(db, "file-1", 1000, "project-2").status, "deny", "other project denied");
  check(read(db, "file-1", 301000).status, "deny", "expiry equality denies");
  check(checkCurrentFileRead({ db, credentialId: boot.value.credentialId, token: boot.value.token,
    projectId: "project-1", subjectId: "file-1", destination: "baobab.files.read-text", nowEpochMs: 1000 }).status,
    "invalid", "decision requires caller transaction");

  for (const ttlSeconds of [0, -1, 86401, NaN]) {
    check(bootstrapOperatorCredential({ db, operator, actorId: `bad-${String(ttlSeconds)}`,
      projectId: "project-1", subjectId: `bad-file-${String(ttlSeconds)}`, destination: "baobab.files.read-text",
      ttlSeconds, nowEpochMs: 1000 }).status, "invalid", "invalid TTL rejected");
  }
  db.transaction(() => {
    check(bootstrapOperatorCredential({ db: db!, operator, actorId: "nested", projectId: "project-1",
      subjectId: "nested-file", destination: "baobab.files.read-text", ttlSeconds: 300,
      nowEpochMs: 1100 }).status, "invalid", "nested mutation rejected");
  }).immediate();
  const secondBootstrap = bootstrapOperatorCredential({ db, operator, actorId: "actor-2", projectId: "project-1",
    subjectId: "file-2", destination: "baobab.files.read-text", ttlSeconds: 300, nowEpochMs: 1200 });
  check(secondBootstrap.status, "conflict", "only first actor bootstrap is supported");
  check("value" in secondBootstrap, false, "conflict releases no token");
  check(count(observer, "access_actors_v1"), 1, "second bootstrap adds no actor");
  check(count(observer, "access_credentials_v1"), 1, "second bootstrap adds no credential");
  check(count(observer, "access_grants_v1"), 1, "second bootstrap adds no grant");
  check(count(observer, "access_admin_events"), 1, "second bootstrap adds no audit event");

  const beforeFailedRevoke = {
    actors: count(observer, "access_actors_v1"),
    credentials: count(observer, "access_credentials_v1"),
    grants: count(observer, "access_grants_v1"),
    events: count(observer, "access_admin_events"),
    revision: revision(observer),
  };
  db.exec(`CREATE TRIGGER synthetic_admin_audit_failure
    BEFORE INSERT ON access_admin_events
    BEGIN SELECT RAISE(ABORT, 'synthetic admin audit SQL failure'); END`);
  const failedRevoke = revokeOperatorCredential({ db, operator, credentialId: boot.value.credentialId, nowEpochMs: 1500 });
  check(failedRevoke.status, "rolled-back", "real writer failure plus confirmed rollback is reported rolled back");
  check("value" in failedRevoke, false, "rolled-back revoke has no success value");
  check(count(observer, "access_actors_v1"), beforeFailedRevoke.actors, "failed revoke preserves actor state");
  check(count(observer, "access_credentials_v1"), beforeFailedRevoke.credentials, "failed revoke preserves credential state");
  check(count(observer, "access_grants_v1"), beforeFailedRevoke.grants, "failed revoke preserves grant state");
  check(count(observer, "access_admin_events"), beforeFailedRevoke.events, "failed revoke event is not durable");
  check(revision(observer), beforeFailedRevoke.revision, "failed revoke preserves policy revision");
  check(read(observer, "file-1", 1600).status, "allow", "failed revoke does not claim revocation");
  db.exec("DROP TRIGGER synthetic_admin_audit_failure");

  db.transaction(() => {
    check(revokeOperatorCredential({ db: db!, operator, credentialId: boot.value.credentialId,
      nowEpochMs: 1700 }).status, "invalid", "nested revoke rejected");
  }).immediate();
  const revoke = revokeOperatorCredential({ db, operator, credentialId: boot.value.credentialId, nowEpochMs: 2000 });
  check(revoke.status, "committed", "revoke commits with real writer event");
  check(count(observer, "access_admin_events"), 2, "revoke event is durable to an independent connection");
  const revokeEvent = events(observer)[1];
  check(revokeEvent.actor, { kind: "local-operator", operatorRef: "operator-test-1" },
    "revoke records the tagged operator reference");
  check(revokeEvent.subject, { kind: "credential", ref: boot.value.credentialId },
    "revoke event identifies only the credential subject");
  check(Object.keys(revokeEvent.subject).sort(), ["kind", "ref"], "revoke subject omits actor and grant data");
  check(read(observer, "file-1", 2001).status, "deny", "revoked credential denied");
  report = `PASS AccessAuthorityCheck (${assertions} assertions; synthetic DB only; no OS adapter or production wiring)\n`;
} finally {
  observer?.close();
  db?.close();
  failedBootstrapDb?.close();
  rmSync(directory, { recursive: true, force: true });
}
if (report) process.stdout.write(report);
