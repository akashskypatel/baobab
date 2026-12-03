import assert from "node:assert/strict";
import Database from "better-sqlite3";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { appendAdminEvent, initializeAccessAdminAuditSchema, type AdminAuditEvent } from "../src/db/access-admin-audit.js";

const root = mkdtempSync(join(tmpdir(), "baobab-admin-audit-"));
const connections: Database.Database[] = [];
function connect(file = join(root, "admin-audit.sqlite")): Database.Database {
  const db = new Database(file);
  connections.push(db);
  return db;
}
function count(db: Database.Database, eventId?: string): number {
  const row = eventId === undefined
    ? db.prepare<[], { count: number }>("SELECT COUNT(*) AS count FROM access_admin_events").get()
    : db.prepare<[string], { count: number }>("SELECT COUNT(*) AS count FROM access_admin_events WHERE event_id = ?").get(eventId);
  if (!row) throw new Error("fixture_count_row_missing");
  return row.count;
}
function body(db: Database.Database, eventId: string): string | undefined {
  return db.prepare<[string], { canonical_body: string }>(
    "SELECT canonical_body FROM access_admin_events WHERE event_id = ?",
  ).get(eventId)?.canonical_body;
}

const operator = { kind: "local-operator", operatorRef: "os-acl-ref-01" } as const;
const bootstrap: AdminAuditEvent = {
  eventId: "admin-event-bootstrap-01",
  correlationId: "admin-correlation-bootstrap-01",
  occurredAtMs: 1_800_000_000_000,
  actor: operator,
  operation: "credential.bootstrap",
  outcome: "allow",
  reason: "provisioned",
  scopeId: null,
  subject: {
    kind: "actor",
    ref: "application-actor-01",
    initialGrant: {
      projectRef: "opaque-project-01",
      fileRef: "opaque-file-01",
    },
  },
};
const revoke: AdminAuditEvent = {
  eventId: "admin-event-revoke-01",
  correlationId: "admin-correlation-revoke-01",
  occurredAtMs: 1_800_000_000_001,
  actor: operator,
  operation: "credential.revoke",
  outcome: "allow",
  reason: "revoked",
  scopeId: null,
  subject: { kind: "credential", ref: "opaque-credential-01" },
};

try {
  const db = connect();
  const invalidDb = connect(join(root, "uninitialized.sqlite"));
  const badBootstrap = { ...bootstrap, operation: "credential.bootstrap", reason: "revoked" } as unknown as AdminAuditEvent;
  assert.throws(() => invalidDb.transaction(() => appendAdminEvent(invalidDb, badBootstrap))(), /invalid_admin_audit_operation_subject_reason/);
  const noSchema = invalidDb.prepare<[], { count: number }>(
    "SELECT COUNT(*) AS count FROM sqlite_master WHERE type = 'table' AND name = 'access_admin_events'",
  ).get();
  assert.equal(noSchema?.count, 0, "invalid event must not initialize schema or mutate authorization tables");

  initializeAccessAdminAuditSchema(db);
  db.pragma("journal_mode = WAL");
  const observer = connect();
  assert.throws(() => appendAdminEvent(db, bootstrap), /admin_audit_transaction_required/);
  assert.equal(count(observer), 0, "append outside caller transaction has no row effect");

  const { reason: _missingReason, ...missingTopLevel } = bootstrap;
  const invalidCases: Array<{ value: unknown; reason: RegExp }> = [
    { value: missingTopLevel, reason: /invalid_admin_audit_event_shape/ },
    { value: { ...bootstrap, unexpected: true }, reason: /invalid_admin_audit_event_shape/ },
    { value: { ...bootstrap, occurredAtMs: -1 }, reason: /invalid_admin_audit_event_value/ },
    { value: { ...bootstrap, actor: { kind: "local-operator" } }, reason: /invalid_admin_audit_operator/ },
    { value: { ...bootstrap, actor: { kind: "local-operator", operatorRef: "", extra: "x" } }, reason: /invalid_admin_audit_operator/ },
    { value: { ...bootstrap, subject: { kind: "actor", ref: "actor", extra: "x", initialGrant: bootstrap.subject.kind === "actor" ? bootstrap.subject.initialGrant : {} } }, reason: /invalid_admin_audit_operation_subject_reason/ },
    { value: { ...bootstrap, subject: { kind: "actor", ref: "actor", initialGrant: { projectRef: "project" } } }, reason: /invalid_admin_audit_operation_subject_reason/ },
  ];
  const rowsBeforeInvalid = count(observer);
  for (const invalid of invalidCases) {
    assert.throws(() => db.transaction(() => appendAdminEvent(db, invalid.value as AdminAuditEvent))(), invalid.reason);
    assert.equal(count(observer), rowsBeforeInvalid, "invalid event must not change durable row count");
  }

  const expectedBootstrapBody = JSON.stringify(bootstrap);
  const txVisibleBody = db.transaction(() => {
    assert.equal(appendAdminEvent(db, bootstrap), "inserted_in_transaction");
    const reorderedBootstrap = {
      subject: {
        initialGrant: {
          fileRef: "opaque-file-01",
          projectRef: "opaque-project-01",
        },
        ref: "application-actor-01",
        kind: "actor",
      },
      scopeId: null,
      reason: "provisioned",
      outcome: "allow",
      operation: "credential.bootstrap",
      actor: { operatorRef: "os-acl-ref-01", kind: "local-operator" },
      occurredAtMs: 1_800_000_000_000,
      correlationId: "admin-correlation-bootstrap-01",
      eventId: "admin-event-bootstrap-01",
    } as AdminAuditEvent;
    assert.equal(appendAdminEvent(db, reorderedBootstrap), "identical_existing_event");
    assert.equal(count(observer), 0, "independent connection cannot see uncommitted event");
    return body(db, bootstrap.eventId);
  })();
  assert.equal(txVisibleBody, expectedBootstrapBody, "writer produces fixed canonical JSON field order");
  assert.equal(body(observer, bootstrap.eventId), expectedBootstrapBody, "commit makes bootstrap record independently visible");

  assert.equal(db.transaction(() => appendAdminEvent(db, bootstrap))(), "identical_existing_event");
  const changedBootstrap = { ...bootstrap, correlationId: "different-correlation" };
  assert.equal(db.transaction(() => appendAdminEvent(db, changedBootstrap))(), "conflict");
  assert.equal(body(observer, bootstrap.eventId), expectedBootstrapBody, "event ID conflict never overwrites body");

  assert.equal(db.transaction(() => appendAdminEvent(db, revoke))(), "inserted_in_transaction");
  const revokeBody = body(observer, revoke.eventId);
  assert.equal(revokeBody, JSON.stringify(revoke), "revoke event contains credential subject only");

  const crossOperationCases: unknown[] = [
    { ...bootstrap, operation: "credential.bootstrap", reason: "revoked", subject: { kind: "credential", ref: "credential" } },
    { ...bootstrap, operation: "credential.bootstrap", reason: "provisioned", subject: { kind: "credential", ref: "credential" } },
    { ...revoke, operation: "credential.revoke", reason: "provisioned", subject: { kind: "actor", ref: "actor", initialGrant: bootstrap.subject.kind === "actor" ? bootstrap.subject.initialGrant : { projectRef: "p", fileRef: "f" } } },
  ];
  for (const invalid of crossOperationCases) {
    assert.throws(() => db.transaction(() => appendAdminEvent(db, invalid as AdminAuditEvent))(), /invalid_admin_audit_operation_subject_reason/);
  }
  assert.throws(() => db.transaction(() => appendAdminEvent(db, {
    ...bootstrap,
    actor: { kind: "local-operator", operatorRef: "" },
  }))(), /invalid_admin_audit_operator/);

  db.exec(`CREATE TRIGGER synthetic_admin_audit_failure
    BEFORE INSERT ON access_admin_events
    WHEN NEW.event_id = 'admin-event-failure'
    BEGIN SELECT RAISE(ABORT, 'synthetic admin audit SQL failure'); END`);
  const marker = { ...bootstrap, eventId: "admin-event-marker", correlationId: "admin-correlation-marker" };
  const failure = { ...bootstrap, eventId: "admin-event-failure", correlationId: "admin-correlation-failure" };
  assert.throws(() => db.transaction(() => {
    assert.equal(appendAdminEvent(db, marker), "inserted_in_transaction");
    appendAdminEvent(db, failure);
  })(), /synthetic admin audit SQL failure/);
  assert.equal(db.inTransaction, false);
  assert.equal(count(observer, marker.eventId), 0, "earlier append rolls back with later SQL exception");
  assert.equal(count(observer, failure.eventId), 0);

  console.log("AccessAdminAuditWriterCheck PASS");
} finally {
  for (const db of connections.reverse()) db.close();
  rmSync(root, { recursive: true, force: true });
}
