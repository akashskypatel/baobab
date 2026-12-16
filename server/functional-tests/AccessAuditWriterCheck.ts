import assert from "node:assert/strict";
import Database from "better-sqlite3";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { append, initializeAccessAuditSchema, type AccessAuditEvent } from "../src/db/access-audit.js";

const root = mkdtempSync(join(tmpdir(), "baobab-access-audit-writer-"));
const path = join(root, "audit.sqlite");
const connections: Database.Database[] = [];
function connect(databasePath = path): Database.Database {
  const db = new Database(databasePath);
  connections.push(db);
  return db;
}

function countRows(db: Database.Database, eventId?: string): number {
  const row = eventId === undefined
    ? db.prepare<[], { count: number }>("SELECT COUNT(*) AS count FROM access_audit_events").get()
    : db.prepare<[string], { count: number }>("SELECT COUNT(*) AS count FROM access_audit_events WHERE event_id = ?").get(eventId);
  if (!row) throw new Error("fixture_count_query_returned_no_row");
  return row.count;
}

function readBody(db: Database.Database, eventId: string): string | undefined {
  return db.prepare<[string], { canonical_body: string }>(
    "SELECT canonical_body FROM access_audit_events WHERE event_id = ?",
  ).get(eventId)?.canonical_body;
}

function event(overrides: Partial<AccessAuditEvent> = {}): AccessAuditEvent {
  return {
    eventId: "event-0001",
    correlationId: "correlation-0001",
    occurredAtMs: 1_800_000_000_000,
    operation: "read-file-text",
    actor: { kind: "application-principal", principalRef: "principal-1" },
    subject: { kind: "file", fileRef: "file-1", projectRef: "project-1" },
    scopeRef: null,
    decision: "allow",
    reasonCode: "authorized",
    ...overrides,
  };
}

try {
  const writerDb = connect();
  initializeAccessAuditSchema(writerDb);
  writerDb.pragma("journal_mode = WAL");
  const observerDb = connect();

  const first = event();
  const firstBody = writerDb.transaction(() => {
    assert.equal(append(writerDb, first), "inserted_in_transaction");
    const reordered = {
      reasonCode: "authorized",
      decision: "allow",
      scopeRef: null,
      subject: { projectRef: "project-1", fileRef: "file-1", kind: "file" },
      actor: { principalRef: "principal-1", kind: "application-principal" },
      operation: "read-file-text",
      occurredAtMs: 1_800_000_000_000,
      correlationId: "correlation-0001",
      eventId: "event-0001",
    } as AccessAuditEvent;
    assert.equal(append(writerDb, reordered), "identical_existing_event");
    assert.equal(countRows(observerDb), 0,
      "another connection must not see an uncommitted audit row");
    return readBody(writerDb, first.eventId);
  })();
  const expectedFirstBody = JSON.stringify({
    eventId: first.eventId,
    correlationId: first.correlationId,
    occurredAtMs: first.occurredAtMs,
    operation: first.operation,
    actor: first.actor,
    subject: first.subject,
    scopeRef: null,
    decision: first.decision,
    reasonCode: first.reasonCode,
  });
  assert.equal(firstBody, expectedFirstBody, "stored body uses canonical field order");
  assert.equal(readBody(observerDb, first.eventId), expectedFirstBody);

  const committedDuplicate = writerDb.transaction(() => append(writerDb, first))();
  assert.equal(committedDuplicate, "identical_existing_event");

  const changedCorrelation = { ...first, correlationId: "correlation-other" };
  assert.equal(writerDb.transaction(() => append(writerDb, changedCorrelation))(), "conflict");
  assert.equal(readBody(observerDb, first.eventId), firstBody, "correlation conflict preserves the exact committed body");
  assert.equal(countRows(observerDb, first.eventId), 1, "correlation conflict preserves one event row");

  const changedBody = event({ reasonCode: "policy_denied", decision: "deny" });
  const conflict = writerDb.transaction(() => append(writerDb, changedBody))();
  assert.equal(conflict, "conflict");
  assert.equal(readBody(observerDb, first.eventId), firstBody,
    "conflicting event ID must not overwrite the committed body");

  const rolledBack = event({ eventId: "event-rollback", correlationId: "correlation-rollback" });
  assert.throws(() => writerDb.transaction(() => {
    assert.equal(append(writerDb, rolledBack), "inserted_in_transaction");
    throw new Error("fixture rollback");
  })(), /fixture rollback/);
  assert.equal(countRows(observerDb, rolledBack.eventId), 0);

  const preauth = event({
    eventId: "event-preauth",
    correlationId: "correlation-preauth",
    actor: { kind: "preauth", principalRef: null },
    subject: null,
    decision: "deny",
    reasonCode: "authentication_required",
  });
  writerDb.transaction(() => assert.equal(append(writerDb, preauth), "inserted_in_transaction"))();
  const invalidEvents: Array<{ value: unknown; error: RegExp }> = [
    { value: { ...first, extra: "not-allowed" }, error: /invalid_access_audit_event_shape/ },
    { value: { ...first, eventId: "" }, error: /invalid_access_audit_event_value/ },
    { value: { ...first, occurredAtMs: -1 }, error: /invalid_access_audit_event_value/ },
    { value: { ...first, operation: "delete-file" }, error: /invalid_access_audit_event_value/ },
    { value: { ...first, scopeRef: "inferred-scope" }, error: /invalid_access_audit_event_value/ },
    { value: { ...first, actor: { kind: "local-operator", principalRef: "os-user" } }, error: /invalid_access_audit_actor/ },
    { value: { ...first, actor: { kind: "preauth", principalRef: null }, subject: null }, error: /invalid_preauth_access_audit_combination/ },
    { value: { ...first, actor: { kind: "preauth", principalRef: null }, subject: null, decision: "deny", reasonCode: "authorized" }, error: /invalid_preauth_access_audit_combination/ },
    { value: { ...first, subject: { kind: "file", fileRef: "file-1", projectRef: null } }, error: /invalid_allow_access_audit_combination/ },
    { value: { ...first, decision: "deny", reasonCode: "authentication_required" }, error: /invalid_authenticated_deny_access_audit_combination/ },
  ];
  for (const invalid of invalidEvents) {
    assert.throws(() => writerDb.transaction(() => append(writerDb, invalid.value as AccessAuditEvent))(), invalid.error);
  }

  const authenticatedDeny = event({
    eventId: "event-auth-deny",
    correlationId: "correlation-auth-deny",
    subject: null,
    decision: "deny",
    reasonCode: "resource_unavailable",
  });
  writerDb.transaction(() => assert.equal(append(writerDb, authenticatedDeny), "inserted_in_transaction"))();
  assert.equal(countRows(observerDb, authenticatedDeny.eventId), 1);
  assert.equal(readBody(observerDb, authenticatedDeny.eventId), JSON.stringify({
    eventId: "event-auth-deny",
    correlationId: "correlation-auth-deny",
    occurredAtMs: 1_800_000_000_000,
    operation: "read-file-text",
    actor: { kind: "application-principal", principalRef: "principal-1" },
    subject: null,
    scopeRef: null,
    decision: "deny",
    reasonCode: "resource_unavailable",
  }), "writer preserves the supplied synthetic denial fields canonically");

  writerDb.exec(`CREATE TRIGGER synthetic_access_audit_failure
    BEFORE INSERT ON access_audit_events
    WHEN NEW.event_id = 'event-sql-failure'
    BEGIN SELECT RAISE(ABORT, 'synthetic unrelated SQL failure'); END`);
  const priorToSqlFailure = event({
    eventId: "event-prior-to-sql-failure",
    correlationId: "correlation-prior-to-sql-failure",
  });
  const sqlFailure = event({ eventId: "event-sql-failure", correlationId: "correlation-sql-failure" });
  assert.throws(
    () => writerDb.transaction(() => {
      assert.equal(append(writerDb, priorToSqlFailure), "inserted_in_transaction");
      append(writerDb, sqlFailure);
    })(),
    /synthetic unrelated SQL failure/,
  );
  assert.equal(writerDb.inTransaction, false, "caller transaction rolls back after propagated SQL error");
  assert.equal(countRows(observerDb, priorToSqlFailure.eventId), 0, "earlier insert rolls back with unrelated SQL error");
  assert.equal(countRows(observerDb, sqlFailure.eventId), 0);
  writerDb.exec("DROP TRIGGER synthetic_access_audit_failure");

  assert.throws(() => append(writerDb, first), /access_audit_transaction_required/);

  console.log("AccessAuditWriterCheck PASS");
} finally {
  for (const db of connections.reverse()) db.close();
  rmSync(root, { recursive: true, force: true });
}
