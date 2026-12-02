import assert from "node:assert/strict";
import Database from "better-sqlite3";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { initDatabase } from "../src/db/index.js";
import {
  authorizeConversationResource,
  createConversationResourceCapability,
  revokeConversationResourceCapability,
} from "../src/db/conversation-resource-capabilities.js";

function withDatabase(check: (db: Database.Database, reopen: () => Database.Database) => void): void {
  const directory = mkdtempSync(join(tmpdir(), "baobab-resource-capability-"));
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

withDatabase((db, reopen) => {
  initDatabase(db);
  const first = createConversationResourceCapability(db);
  const second = createConversationResourceCapability(db);
  if (first.resourceId === second.resourceId || first.secret === second.secret) throw new Error("resource_capability_collision");
  if (!uuidPatternTest(first.resourceId) || !uuidPatternTest(second.resourceId)) throw new Error("invalid_server_resource_id");
  if (first.secret.length !== 43 || second.secret.length !== 43) throw new Error("invalid_secret_encoding");
  assert.deepEqual(authorizeConversationResource(db, first.resourceId, first.secret), { status: "authorized" });
  assert.deepEqual(authorizeConversationResource(db, second.resourceId, second.secret), { status: "authorized" });
  assert.deepEqual(authorizeConversationResource(db, second.resourceId, first.secret), { status: "denied" });
  assert.deepEqual(authorizeConversationResource(db, first.resourceId, second.secret), { status: "denied" });
  assert.deepEqual(authorizeConversationResource(db, first.resourceId, "bad"), { status: "denied" });
  assert.deepEqual(authorizeConversationResource(db, "not-an-id", first.secret), { status: "denied" });
  assert.deepEqual(authorizeConversationResource(db, "00000000-0000-4000-8000-000000000000", first.secret), { status: "denied" });
  assert.deepEqual(revokeConversationResourceCapability(db, first.resourceId, "bad"), { status: "denied" });
  assert.deepEqual(revokeConversationResourceCapability(db, first.resourceId, second.secret), { status: "denied" });
  assert.deepEqual(authorizeConversationResource(db, first.resourceId, first.secret), { status: "authorized" });

  const rows = db.prepare<[], { resource_id: string; secret_verifier: Buffer; state: string }>(
    "SELECT resource_id, secret_verifier, state FROM conversation_resource_capabilities_v1 ORDER BY resource_id",
  ).all();
  assert.equal(rows.length, 2);
  assert.deepEqual((db.pragma("table_info(conversation_resource_capabilities_v1)") as Array<{ name: string }>).map(column => column.name),
    ["resource_id", "secret_verifier", "state"]);
  assert.ok(rows.every(row => Buffer.isBuffer(row.secret_verifier) && row.secret_verifier.length === 32));
  if (rows.some(row => row.secret_verifier.toString("base64url") === first.secret || row.secret_verifier.toString("base64url") === second.secret)) {
    throw new Error("raw_secret_persisted");
  }
  if (rows.some(row => JSON.stringify(row).includes(first.secret) || JSON.stringify(row).includes(second.secret))) {
    throw new Error("raw_secret_in_persisted_row");
  }

  assert.throws(() => db.transaction(() => {
    assert.deepEqual(revokeConversationResourceCapability(db, first.resourceId, first.secret), { status: "denied" });
    throw new Error("rollback nested revoke");
  }).immediate(), /rollback nested revoke/);
  assert.deepEqual(authorizeConversationResource(db, first.resourceId, first.secret), { status: "authorized" });
  assert.deepEqual(revokeConversationResourceCapability(db, first.resourceId, first.secret), { status: "revoked" });
  assert.equal(db.prepare<[string], { state: string }>(
    "SELECT state FROM conversation_resource_capabilities_v1 WHERE resource_id = ?",
  ).get(first.resourceId)?.state, "revoked");
  const changesBeforeReplay = db.prepare<[], { changes: number }>("SELECT total_changes() AS changes").get()?.changes;
  assert.deepEqual(revokeConversationResourceCapability(db, first.resourceId, first.secret), { status: "revoked" });
  const changesAfterReplay = db.prepare<[], { changes: number }>("SELECT total_changes() AS changes").get()?.changes;
  assert.equal(changesAfterReplay, changesBeforeReplay);
  assert.deepEqual(revokeConversationResourceCapability(db, first.resourceId, second.secret), { status: "denied" });
  assert.equal(db.prepare<[string], { state: string }>(
    "SELECT state FROM conversation_resource_capabilities_v1 WHERE resource_id = ?",
  ).get(first.resourceId)?.state, "revoked");
  assert.deepEqual(authorizeConversationResource(db, first.resourceId, first.secret), { status: "denied" });
  const reopened = reopen();
  initDatabase(reopened);
  assert.deepEqual(authorizeConversationResource(reopened, first.resourceId, first.secret), { status: "denied" });
  assert.deepEqual(authorizeConversationResource(reopened, second.resourceId, second.secret), { status: "authorized" });
});

withDatabase(db => {
  db.exec("CREATE TABLE conversation_resource_capabilities_v1 (resource_id TEXT PRIMARY KEY, legacy_value TEXT NOT NULL)");
  db.prepare("INSERT INTO conversation_resource_capabilities_v1 (resource_id, legacy_value) VALUES (?, ?)")
    .run("existing-resource", "preserve-marker");
  const schemaBefore = db.prepare<[], { sql: string }>(
    "SELECT sql FROM sqlite_schema WHERE type = 'table' AND name = 'conversation_resource_capabilities_v1'",
  ).get()?.sql;
  assert.throws(() => initDatabase(db), /incompatible-conversation-resource-capability-schema/);
  assert.equal(db.prepare<[], { name: string }>("SELECT name FROM sqlite_schema WHERE type = 'table' AND name = 'scope_catalog_meta'").get()?.name,
    "scope_catalog_meta");
  assert.equal(db.prepare<[], { name: string }>("SELECT name FROM sqlite_schema WHERE type = 'table' AND name = 'tool_receipts_v1'").get()?.name,
    "tool_receipts_v1");
  assert.equal(db.prepare<[], { sql: string }>(
    "SELECT sql FROM sqlite_schema WHERE type = 'table' AND name = 'conversation_resource_capabilities_v1'",
  ).get()?.sql, schemaBefore);
  assert.equal(db.prepare<[], { count: number }>(
    "SELECT COUNT(*) AS count FROM conversation_resource_capabilities_v1 WHERE resource_id = 'existing-resource'",
  ).get()?.count, 1);
});

function uuidPatternTest(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value);
}

process.stdout.write("PASS ConversationResourceCapabilityCheck\n");
