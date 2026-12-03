import assert from "node:assert/strict";
import Database from "better-sqlite3";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  initializeAccessAuthority,
  bootstrapOperatorCredential,
  revokeOperatorCredential,
  checkCurrentFileRead,
  type AppendAccessEvent,
  type TrustedOperatorContext,
} from "../src/db/access-authority.js";

const directory = mkdtempSync(join(tmpdir(), "baobab-access-authority-"));
const path = join(directory, "authority.sqlite");
let db: Database.Database | undefined;
let reopened: Database.Database | undefined;
let conflictDb: Database.Database | undefined;
let assertions = 0;
let report: string | undefined;
const operator: TrustedOperatorContext = { operatorId: "operator-test-1", authorizationSource: "os-acl" };

function check(actual: unknown, expected: unknown, label: string): void {
  assertions += 1;
  assert.deepEqual(actual, expected, label);
}

function createFixtureEventStore(connection: Database.Database): void {
  connection.exec(`CREATE TABLE test_access_events (
    event_id TEXT PRIMARY KEY NOT NULL, correlation_id TEXT NOT NULL, operator_id TEXT,
    target_actor_id TEXT, scope_id TEXT, project_id TEXT, subject_type TEXT, subject_id TEXT,
    operation TEXT NOT NULL, outcome TEXT NOT NULL, reason TEXT NOT NULL, occurred_at_ms INTEGER NOT NULL
  )`);
}

function eventAppender(tx: Database.Database, event: Parameters<AppendAccessEvent>[1]): "inserted_in_transaction" {
  tx.prepare(`INSERT INTO test_access_events
    (event_id, correlation_id, operator_id, target_actor_id, scope_id, project_id, subject_type, subject_id,
     operation, outcome, reason, occurred_at_ms)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(event.eventId, event.correlationId, event.operatorId, event.targetActorId, event.scopeId,
      event.projectId, event.subjectType, event.subjectId, event.operation, event.outcome, event.reason, event.occurredAtMs);
  return "inserted_in_transaction";
}

try {
  const dbPath = path;
  db = new Database(dbPath);
  db.pragma("foreign_keys = ON");
  initializeAccessAuthority(db, 1000);
  createFixtureEventStore(db);

  const boot = bootstrapOperatorCredential({
    db, operator, actorId: "actor-1", projectId: "project-1", subjectId: "file-1",
    destination: "baobab.files.read-text", ttlSeconds: 300, nowEpochMs: 1000, append: eventAppender,
  });
  check(boot.status, "committed", "first actor bootstrap commits");
  if (boot.status !== "committed") throw new Error("expected committed bootstrap");
  check(boot.value.expiresAtMs, 301000, "TTL produces bounded expiry");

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
      ttlSeconds, nowEpochMs: 1000, append: eventAppender }).status, "invalid", "invalid TTL rejected");
  }
  db.transaction(() => {
    check(bootstrapOperatorCredential({ db: db!, operator, actorId: "nested", projectId: "project-1",
      subjectId: "nested-file", destination: "baobab.files.read-text", ttlSeconds: 300,
      nowEpochMs: 1100, append: eventAppender }).status, "invalid", "nested mutation rejected");
  }).immediate();
  const secondBootstrap = bootstrapOperatorCredential({ db, operator, actorId: "actor-2", projectId: "project-1",
    subjectId: "file-2", destination: "baobab.files.read-text", ttlSeconds: 300, nowEpochMs: 1200, append: eventAppender });
  check(secondBootstrap.status, "conflict", "only first actor bootstrap is supported");
  check("value" in secondBootstrap, false, "conflict releases no token");

  conflictDb = new Database(join(directory, "conflict.sqlite"));
  initializeAccessAuthority(conflictDb, 1000);
  createFixtureEventStore(conflictDb);
  const conflictCounts = () => ({
    actors: conflictDb!.prepare<[], { count: number }>("SELECT COUNT(*) AS count FROM access_actors_v1").get()?.count,
    credentials: conflictDb!.prepare<[], { count: number }>("SELECT COUNT(*) AS count FROM access_credentials_v1").get()?.count,
    grants: conflictDb!.prepare<[], { count: number }>("SELECT COUNT(*) AS count FROM access_grants_v1").get()?.count,
    events: conflictDb!.prepare<[], { count: number }>("SELECT COUNT(*) AS count FROM test_access_events").get()?.count,
    revision: conflictDb!.prepare<[], { revision: string }>("SELECT revision FROM access_policy_meta_v1 WHERE singleton_id = 1").get()?.revision,
  });
  const beforeConflictCounts = conflictCounts();
  let conflictAppenderCalls = 0;
  const countedConflictAppender: AppendAccessEvent = () => { conflictAppenderCalls += 1; return "conflict"; };
  const appendConflict = bootstrapOperatorCredential({ db: conflictDb, operator, actorId: "actor-conflict", projectId: "project-1",
    subjectId: "file-conflict", destination: "baobab.files.read-text", ttlSeconds: 300, nowEpochMs: 1300, append: countedConflictAppender });
  check(appendConflict.status, "conflict", "bootstrap audit conflict is surfaced");
  check("value" in appendConflict, false, "conflict returns no secret");
  check(conflictAppenderCalls, 1, "conflict appender invoked");
  check(conflictCounts(), beforeConflictCounts, "conflicting append rolls back actor, credential, grant, revision, and event");
  let identicalAppenderCalls = 0;
  const identicalAppender: AppendAccessEvent = () => { identicalAppenderCalls += 1; return "identical_existing_event"; };
  const appendIdentical = bootstrapOperatorCredential({ db: conflictDb, operator, actorId: "actor-identical", projectId: "project-1",
    subjectId: "file-identical", destination: "baobab.files.read-text", ttlSeconds: 300, nowEpochMs: 1300, append: identicalAppender });
  check(appendIdentical.status, "conflict", "identical-event result cannot authorize mutation");
  check("value" in appendIdentical, false, "identical result releases no secret");
  check(identicalAppenderCalls, 1, "identical appender invoked");
  check(conflictCounts(), beforeConflictCounts, "identical-event response rolls back all authority state");

  reopened = new Database(dbPath);
  reopened.pragma("foreign_keys = ON");
  check(read(reopened, "file-1", 1400).status, "allow", "credential/grant survive reopen");
  const eventCount = reopened.prepare<[], { count: number }>("SELECT COUNT(*) AS count FROM test_access_events").get()?.count;
  const policyRevision = reopened.prepare<[], { revision: string }>(
    "SELECT revision FROM access_policy_meta_v1 WHERE singleton_id = 1",
  ).get()?.revision;
  const failingAppender: AppendAccessEvent = (tx, event) => { eventAppender(tx, event); throw new Error("append-failure"); };
  const failedRevoke = revokeOperatorCredential({ db: reopened, operator, credentialId: boot.value.credentialId,
    nowEpochMs: 1500, append: failingAppender });
  check(failedRevoke.status, "rolled-back", "appender throw plus confirmed rollback is reported rolled back");
  check("value" in failedRevoke, false, "rolled-back revoke has no success value");
  check(read(reopened, "file-1", 1600).status, "allow", "failed revoke does not claim revocation");
  check(reopened.prepare<[], { count: number }>("SELECT COUNT(*) AS count FROM test_access_events").get()?.count,
    eventCount, "failed revoke event insert rolled back");
  check(reopened.prepare<[], { revision: string }>("SELECT revision FROM access_policy_meta_v1 WHERE singleton_id = 1").get()?.revision,
    policyRevision, "failed revoke policy revision rolled back");
  reopened.transaction(() => {
    check(revokeOperatorCredential({ db: reopened!, operator, credentialId: boot.value.credentialId,
      nowEpochMs: 1700, append: eventAppender }).status, "invalid", "nested revoke rejected");
  }).immediate();
  const revoke = revokeOperatorCredential({ db: reopened, operator, credentialId: boot.value.credentialId,
    nowEpochMs: 2000, append: eventAppender });
  check(revoke.status, "committed", "revoke commits with event");
  check(read(reopened, "file-1", 2001).status, "deny", "revoked credential denied");
  reopened.close(); reopened = undefined;

  report = `PASS AccessAuthorityCheck (${assertions} assertions)\n`;
} finally {
  reopened?.close();
  conflictDb?.close();
  db?.close();
  rmSync(directory, { recursive: true, force: true });
}
if (report) process.stdout.write(report);
