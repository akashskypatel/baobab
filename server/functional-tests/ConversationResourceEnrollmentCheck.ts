import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import Database from "better-sqlite3";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { initDatabase } from "../src/db/index.js";
import {
  authorizeConversationResource,
  createConversationResourceCapability,
  initializeConversationResourceCapabilities,
  revokeConversationResourceCapability,
} from "../src/db/conversation-resource-capabilities.js";
import {
  createConversationResourceEnrollmentRepository,
  initializeConversationResourceEnrollmentSchema,
  type CurrentEnrollmentPairFacts,
} from "../src/db/conversation-resource-enrollments.js";

function withDatabase(check: (db: Database.Database, reopen: () => Database.Database) => void): void {
  const directory = mkdtempSync(join(tmpdir(), "baobab-resource-enrollment-"));
  const path = join(directory, "test.sqlite");
  let db = new Database(path);
  const reopen = (): Database.Database => {
    db.close();
    db = new Database(path);
    return db;
  };
  try {
    check(db, reopen);
  } finally {
    try {
      db.close();
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  }
}

const activePair: CurrentEnrollmentPairFacts = {
  pairingId: "fixture-pairing",
  pairEpoch: "fixture-epoch-1",
  state: "active",
  leaseExpiresAtMs: 100_000,
};

withDatabase((db, reopen) => {
  initDatabase(db);
  const legacy = createConversationResourceCapability(db);
  assert.equal(db.prepare<[], { count: number }>(
    "SELECT COUNT(*) AS count FROM conversation_resource_enrollments_v1",
  ).get()?.count, 0, "fresh startup creates an empty enrollment table");
  let nowMs = 1_000;
  let pair = activePair;
  const repository = createConversationResourceEnrollmentRepository(db, () => nowMs);
  const attemptId = "10000000-0000-4000-8000-000000000001";
  const pending = repository.issue({ attemptId, currentPair: () => pair });
  assert.equal(!!pending, true, "fresh pair can create pending delivery");
  if (!pending) throw new Error("pending_enrollment_missing");
  assert.equal(pending.expiresAtMs, nowMs + 60_000, "pending lifetime is capped at sixty seconds");
  assert.deepEqual(authorizeConversationResource(db, pending.resourceId, pending.secret), { status: "denied" });
  assert.equal(repository.issue({ attemptId, currentPair: () => pair }) === null, true,
    "duplicate attempt does not disclose a second secret");
  assert.equal(db.prepare<[string], { count: number }>(
    "SELECT COUNT(*) AS count FROM conversation_resource_enrollments_v1 WHERE attempt_id = ?",
  ).get(attemptId)?.count, 1);
  const verifier = db.prepare<[string], { secret_verifier: Buffer }>(
    "SELECT secret_verifier FROM conversation_resource_enrollments_v1 WHERE attempt_id = ?",
  ).get(attemptId)?.secret_verifier;
  assert.equal(Buffer.isBuffer(verifier), true);
  assert.equal(verifier?.length, 32);
  assert.equal(verifier?.toString("base64url") === pending.secret, false, "raw secret is not persisted");
  assert.equal(repository.status({ attemptId, resourceId: pending.resourceId, secret: pending.secret }), "pending");
  assert.equal(repository.status({ attemptId, resourceId: pending.resourceId, secret: "wrong" }), "denied");
  assert.equal(repository.status({ attemptId, resourceId: pending.resourceId, secret: legacy.secret }), "denied");
  assert.equal(repository.status({ attemptId, resourceId: pending.resourceId, secret: pending.secret, pairingId: pair.pairingId }), "denied");
  assert.equal(repository.activate({ attemptId, resourceId: pending.resourceId, secret: "wrong", currentPair: () => pair }), "denied");
  assert.equal(db.prepare<[string], { state: string }>(
    "SELECT state FROM conversation_resource_enrollments_v1 WHERE attempt_id = ?",
  ).get(attemptId)?.state, "pending", "wrong proof does not mutate enrollment");
  assert.equal(repository.activate({ attemptId, resourceId: "not-a-resource-id", secret: pending.secret, currentPair: () => pair }), "denied");
  const unrelatedPair: CurrentEnrollmentPairFacts = {
    pairingId: "unrelated-pairing", pairEpoch: "unrelated-epoch", state: "active", leaseExpiresAtMs: 100_000,
  };
  assert.equal(repository.activate({ attemptId, resourceId: pending.resourceId, secret: pending.secret,
    currentPair: () => unrelatedPair }), "denied");
  const staleEpochPair: CurrentEnrollmentPairFacts = { ...activePair, pairEpoch: "different-epoch" };
  assert.equal(repository.activate({ attemptId, resourceId: pending.resourceId, secret: pending.secret,
    currentPair: () => staleEpochPair }), "denied");
  assert.equal(db.prepare<[string], { state: string }>(
    "SELECT state FROM conversation_resource_enrollments_v1 WHERE attempt_id = ?",
  ).get(attemptId)?.state, "pending", "wrong pair facts do not mutate enrollment");
  assert.equal(authorizeConversationResource(db, pending.resourceId, pending.secret).status, "denied");

  db.exec(`CREATE TEMP TRIGGER fail_enrollment_activation BEFORE UPDATE OF state ON conversation_resource_enrollments_v1
    WHEN OLD.attempt_id = '${attemptId}' AND NEW.state = 'activated'
    BEGIN SELECT RAISE(ABORT, 'forced activation failure'); END`);
  assert.equal(repository.activate({ attemptId, resourceId: pending.resourceId, secret: pending.secret, currentPair: () => pair }), "unknown");
  assert.equal(db.prepare<[string], { state: string }>(
    "SELECT state FROM conversation_resource_enrollments_v1 WHERE attempt_id = ?",
  ).get(attemptId)?.state, "pending", "attempt transition rolls back");
  assert.equal(authorizeConversationResource(db, pending.resourceId, pending.secret).status, "denied");
  db.exec("DROP TRIGGER fail_enrollment_activation");

  assert.equal(repository.activate({ attemptId, resourceId: pending.resourceId, secret: pending.secret, currentPair: () => pair }), "activated");
  assert.deepEqual(authorizeConversationResource(db, pending.resourceId, pending.secret), { status: "authorized" });
  assert.equal(repository.status({ attemptId, resourceId: pending.resourceId, secret: pending.secret }), "active");
  assert.equal(repository.activate({ attemptId, resourceId: pending.resourceId, secret: pending.secret, currentPair: () => pair }), "already-activated");
  assert.deepEqual(revokeConversationResourceCapability(db, pending.resourceId, pending.secret), { status: "revoked" });
  assert.equal(repository.status({ attemptId, resourceId: pending.resourceId, secret: pending.secret }), "revoked");
  assert.equal(repository.activate({ attemptId, resourceId: pending.resourceId, secret: pending.secret, currentPair: () => pair }), "denied");

  const revokedAttemptId = "20000000-0000-4000-8000-000000000002";
  const revokedPending = repository.issue({ attemptId: revokedAttemptId, currentPair: () => pair });
  assert.equal(!!revokedPending, true);
  if (!revokedPending) throw new Error("revocation_fixture_pending_missing");
  pair = { ...activePair, state: "revoked" };
  assert.equal(repository.activate({ attemptId: revokedAttemptId, resourceId: revokedPending.resourceId,
    secret: revokedPending.secret, currentPair: () => pair }), "denied");
  assert.equal(db.prepare<[string], { state: string }>(
    "SELECT state FROM conversation_resource_enrollments_v1 WHERE attempt_id = ?",
  ).get(revokedAttemptId)?.state, "pending", "revoked pair denial does not mutate enrollment");
  assert.equal(authorizeConversationResource(db, revokedPending.resourceId, revokedPending.secret).status, "denied");

  pair = activePair;
  nowMs = 2_000;
  const expiringAttemptId = "30000000-0000-4000-8000-000000000003";
  pair = { ...activePair, leaseExpiresAtMs: nowMs + 10_000 };
  const expiring = repository.issue({ attemptId: expiringAttemptId, currentPair: () => pair });
  assert.equal(!!expiring, true);
  if (!expiring) throw new Error("expiry_fixture_pending_missing");
  assert.equal(expiring.expiresAtMs, pair.leaseExpiresAtMs, "pending expiry is capped by the earlier pair lease");
  nowMs = expiring.expiresAtMs;
  const v2StateBeforeStatus = db.prepare<[string], { state: string }>(
    "SELECT state FROM conversation_resource_enrollments_v1 WHERE attempt_id = ?",
  ).get(expiringAttemptId)?.state;
  assert.equal(repository.status({ attemptId: expiringAttemptId, resourceId: expiring.resourceId, secret: expiring.secret }), "expired");
  assert.equal(db.prepare<[string], { state: string }>(
    "SELECT state FROM conversation_resource_enrollments_v1 WHERE attempt_id = ?",
  ).get(expiringAttemptId)?.state, v2StateBeforeStatus, "expiry status read does not mutate the attempt");
  assert.equal(repository.activate({ attemptId: expiringAttemptId, resourceId: expiring.resourceId,
    secret: expiring.secret, currentPair: () => pair }), "denied", "expiry equality is rejected");
  assert.equal(db.prepare<[string], { state: string }>(
    "SELECT state FROM conversation_resource_enrollments_v1 WHERE attempt_id = ?",
  ).get(expiringAttemptId)?.state, "pending", "expiry denial does not mutate enrollment before sweep");
  assert.equal(repository.expirePending(), 1, "expiry sweep closes an unacknowledged pending row");
  assert.equal(db.prepare<[string], { state: string }>(
    "SELECT state FROM conversation_resource_enrollments_v1 WHERE attempt_id = ?",
  ).get(expiringAttemptId)?.state, "expired");
  assert.equal(authorizeConversationResource(db, expiring.resourceId, expiring.secret).status, "denied");

  nowMs = 2_100;
  const missingAttemptId = "35000000-0000-4000-8000-000000000005";
  const missingPending = repository.issue({ attemptId: missingAttemptId, currentPair: () => activePair });
  assert.equal(!!missingPending, true);
  if (!missingPending) throw new Error("missing_pair_fixture_pending_missing");
  pair = { ...activePair, state: "missing" };
  assert.equal(repository.activate({ attemptId: missingAttemptId, resourceId: missingPending.resourceId,
    secret: missingPending.secret, currentPair: () => pair }), "denied");
  assert.equal(db.prepare<[string], { state: string }>(
    "SELECT state FROM conversation_resource_enrollments_v1 WHERE attempt_id = ?",
  ).get(missingAttemptId)?.state, "pending", "missing pair denial does not mutate enrollment");

  pair = activePair;
  nowMs = 3_000;
  const restartAttemptId = "40000000-0000-4000-8000-000000000004";
  const beforeRestart = repository.issue({ attemptId: restartAttemptId, currentPair: () => pair });
  assert.equal(!!beforeRestart, true);
  if (!beforeRestart) throw new Error("restart_fixture_pending_missing");
  const reopened = reopen();
  initializeConversationResourceCapabilities(reopened);
  initializeConversationResourceEnrollmentSchema(reopened);
  const restartedRepository = createConversationResourceEnrollmentRepository(reopened, () => nowMs);
  assert.equal(restartedRepository.invalidatePendingOnRestart(), 3);
  assert.equal(restartedRepository.activate({ attemptId: restartAttemptId, resourceId: beforeRestart.resourceId,
    secret: beforeRestart.secret, currentPair: () => activePair }), "denied");
  const stateFor = (id: string) => reopened.prepare<[string], { state: string }>(
    "SELECT state FROM conversation_resource_enrollments_v1 WHERE attempt_id = ?",
  ).get(id)?.state;
  assert.equal(stateFor(revokedAttemptId), "revoked");
  assert.equal(stateFor(missingAttemptId), "revoked");
  assert.equal(stateFor(restartAttemptId), "revoked");
  assert.equal(stateFor(expiringAttemptId), "expired");
  assert.deepEqual(authorizeConversationResource(reopened, legacy.resourceId, legacy.secret), { status: "authorized" });
  assert.equal(reopened.prepare<[], { count: number }>(
    "SELECT COUNT(*) AS count FROM conversation_resource_capabilities_v1",
  ).get()?.count, 2, "v1 row set preserves original and only activated resource");
});

withDatabase(db => {
  initializeConversationResourceCapabilities(db);
  initializeConversationResourceEnrollmentSchema(db);
  let nowMs = 10_000;
  const pair = { ...activePair, leaseExpiresAtMs: 200_000 };
  const repository = createConversationResourceEnrollmentRepository(db, () => nowMs);
  const activated = repository.issue({ attemptId: randomUUID(), currentPair: () => pair });
  assert.equal(!!activated, true);
  if (!activated) throw new Error("cap_activated_attempt_missing");
  assert.equal(repository.activate({ attemptId: activated.attemptId, resourceId: activated.resourceId,
    secret: activated.secret, currentPair: () => pair }), "activated");
  assert.equal(repository.issue({ attemptId: activated.attemptId, currentPair: () => pair }) === null, true,
    "consumed attempt ID cannot be issued again");

  const pending = Array.from({ length: 8 }, () => repository.issue({ attemptId: randomUUID(), currentPair: () => pair }));
  assert.equal(pending.every(Boolean), true, "eight unexpired pending attempts fit the cap");
  assert.equal(db.prepare<[], { count: number }>(
    "SELECT COUNT(*) AS count FROM conversation_resource_enrollments_v1 WHERE state = 'pending'",
  ).get()?.count, 8);
  const rejectedAttemptId = randomUUID();
  assert.equal(repository.issue({ attemptId: rejectedAttemptId, currentPair: () => pair }) === null, true,
    "ninth pending attempt is refused without returning a secret");
  assert.equal(db.prepare<[string], { count: number }>(
    "SELECT COUNT(*) AS count FROM conversation_resource_enrollments_v1 WHERE attempt_id = ?",
  ).get(rejectedAttemptId)?.count ?? 0, 0, "rejected attempt creates no row");
  assert.equal(db.prepare<[], { count: number }>(
    "SELECT COUNT(*) AS count FROM conversation_resource_enrollments_v1 WHERE state = 'pending'",
  ).get()?.count, 8);

  const expiry = pending[0]?.expiresAtMs;
  assert.equal(typeof expiry, "number");
  if (typeof expiry !== "number") throw new Error("pending_expiry_missing");
  nowMs = expiry;
  const afterEquality = repository.issue({ attemptId: randomUUID(), currentPair: () => pair });
  assert.equal(!!afterEquality, true, "expiry equality frees a pending slot");
  if (!afterEquality) throw new Error("pending_capacity_not_freed");
  assert.equal(db.prepare<[], { count: number }>(
    "SELECT COUNT(*) AS count FROM conversation_resource_enrollments_v1 WHERE state = 'pending'",
  ).get()?.count, 1);
  assert.equal(db.prepare<[], { count: number }>(
    "SELECT COUNT(*) AS count FROM conversation_resource_enrollments_v1 WHERE state = 'expired'",
  ).get()?.count, 8);
  assert.deepEqual(authorizeConversationResource(db, activated.resourceId, activated.secret), { status: "authorized" });
});

withDatabase((db, reopen) => {
  initDatabase(db);
  const active = createConversationResourceCapability(db);
  const repository = createConversationResourceEnrollmentRepository(db, () => 2_000);
  const pending = repository.issue({
    attemptId: "50000000-0000-4000-8000-000000000005",
    currentPair: () => activePair,
  });
  assert.equal(!!pending, true);
  if (!pending) throw new Error("startup_fixture_pending_missing");
  const reopened = reopen();
  reopened.exec(`CREATE TEMP TRIGGER fail_pending_restart_invalidation
    BEFORE UPDATE OF state ON conversation_resource_enrollments_v1
    WHEN OLD.state = 'pending' AND NEW.state = 'revoked'
    BEGIN SELECT RAISE(ABORT, 'forced startup invalidation failure'); END`);
  assert.throws(() => initDatabase(reopened), /conversation-resource-enrollment-startup-invalidation-failed/);
  assert.equal(reopened.prepare<[string], { state: string }>(
    "SELECT state FROM conversation_resource_enrollments_v1 WHERE attempt_id = ?",
  ).get(pending.attemptId)?.state, "pending", "failed startup invalidation rolls back the pending state");
  assert.deepEqual(authorizeConversationResource(reopened, active.resourceId, active.secret), { status: "authorized" });
  reopened.exec("DROP TRIGGER fail_pending_restart_invalidation");
  initDatabase(reopened);
  assert.equal(reopened.prepare<[string], { state: string }>(
    "SELECT state FROM conversation_resource_enrollments_v1 WHERE attempt_id = ?",
  ).get(pending.attemptId)?.state, "revoked", "startup invalidates persisted pending enrollment");
  assert.deepEqual(authorizeConversationResource(reopened, active.resourceId, active.secret), { status: "authorized" });
  assert.equal(authorizeConversationResource(reopened, pending.resourceId, pending.secret).status, "denied");
});

withDatabase(db => {
  db.exec(`CREATE TABLE project_files (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    filename TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    size_bytes INTEGER NOT NULL,
    storage_path TEXT NOT NULL,
    created_at INTEGER NOT NULL
  )`);
  db.prepare(`INSERT INTO project_files
    (id, project_id, filename, mime_type, size_bytes, storage_path, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)`)
    .run("legacy-file", "legacy-project", "legacy.txt", "text/plain", 4, "legacy.txt", 1);
  initializeConversationResourceCapabilities(db);
  const legacy = createConversationResourceCapability(db);
  db.exec("CREATE TABLE conversation_resource_enrollments_v1 (attempt_id TEXT PRIMARY KEY, old_value TEXT NOT NULL)");
  db.prepare("INSERT INTO conversation_resource_enrollments_v1 (attempt_id, old_value) VALUES (?, ?)")
    .run("preserve-attempt", "preserve-marker");
  const schemaBefore = db.prepare<[], { sql: string }>(
    "SELECT sql FROM sqlite_schema WHERE type = 'table' AND name = 'conversation_resource_enrollments_v1'",
  ).get()?.sql;
  assert.throws(() => initDatabase(db), /incompatible-conversation-resource-enrollment-v1-schema/);
  assert.equal((db.pragma("table_info(project_files)") as Array<{ name: string }>)
    .some(column => column.name === "extracted_text"), true,
  "earlier project_files column migration commits before incompatible enrollment initialization");
  assert.equal(db.prepare<[string], { project_id: string; filename: string }>(
    "SELECT project_id, filename FROM project_files WHERE id = ?",
  ).get("legacy-file")?.filename, "legacy.txt", "legacy project file survives later initializer failure");
  assert.equal(db.prepare<[], { name: string }>(
    "SELECT name FROM sqlite_schema WHERE type = 'table' AND name = 'tool_receipts_v1'",
  ).get()?.name, "tool_receipts_v1", "earlier receipt initialization commits independently");
  assert.equal(db.prepare<[], { name: string }>(
    "SELECT name FROM sqlite_schema WHERE type = 'table' AND name = 'scope_catalog_meta'",
  ).get()?.name, "scope_catalog_meta", "earlier scope initialization commits independently");
  assert.equal(db.prepare<[], { sql: string }>(
    "SELECT sql FROM sqlite_schema WHERE type = 'table' AND name = 'conversation_resource_enrollments_v1'",
  ).get()?.sql, schemaBefore);
  assert.equal(db.prepare<[string], { old_value: string }>(
    "SELECT old_value FROM conversation_resource_enrollments_v1 WHERE attempt_id = ?",
  ).get("preserve-attempt")?.old_value, "preserve-marker");
  assert.deepEqual(authorizeConversationResource(db, legacy.resourceId, legacy.secret), { status: "authorized" });
});

process.stdout.write("PASS ConversationResourceEnrollmentCheck\n");
