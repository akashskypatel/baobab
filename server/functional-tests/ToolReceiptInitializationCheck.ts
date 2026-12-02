import assert from "node:assert/strict";
import Database from "better-sqlite3";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { initDatabase } from "../src/db/index.js";
import { createToolReceiptSchema, openToolReceiptStore } from "../src/db/tool-receipts.js";

function withDatabase(check: (db: Database.Database) => void): void {
  const directory = mkdtempSync(join(tmpdir(), "baobab-receipt-init-"));
  let db: Database.Database | undefined;
  try {
    db = new Database(join(directory, "test.sqlite"));
    db.pragma("journal_mode = WAL");
    check(db);
  } finally {
    try {
      db?.close();
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  }
}

const intent = {
  issuerId: "issuer-a",
  approvalId: "approval-a",
  invocationId: "invocation-a",
  decisionId: "decision-a",
  branchId: "branch-a",
};

withDatabase(db => {
  db.pragma("synchronous = FULL");
  initDatabase(db);
  assert.equal(db.prepare<[], { name: string }>("SELECT name FROM sqlite_schema WHERE type = 'table' AND name = 'tool_receipts_v1'").get()?.name, "tool_receipts_v1");
  assert.equal(db.prepare<[], { count: number }>("SELECT COUNT(*) AS count FROM pragma_table_info('tool_receipts_v1')").get()?.count, 8);
});

withDatabase(db => {
  db.exec(`CREATE TABLE project_files (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, filename TEXT NOT NULL, mime_type TEXT NOT NULL, size_bytes INTEGER NOT NULL, storage_path TEXT NOT NULL, created_at INTEGER NOT NULL)`);
  db.prepare("INSERT INTO project_files (id, project_id, filename, mime_type, size_bytes, storage_path, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .run("legacy-file", "project-a", "note.txt", "text/plain", 4, "/unused", 1);
  db.exec(createToolReceiptSchema);
  db.prepare(`INSERT INTO tool_receipts_v1
    (invocation_id, issuer_id, approval_id, decision_id, branch_id, state, external_effect)
    VALUES (?, ?, ?, ?, ?, 'intent', 'unknown')`).run("existing-call", "issuer-a", "approval-a", "decision-a", "branch-a");
  initDatabase(db);
  assert.equal(db.prepare<[], { count: number }>("SELECT COUNT(*) AS count FROM project_files WHERE id = 'legacy-file'").get()?.count, 1);
  assert.equal(db.prepare<[], { extracted_text: string | null }>("SELECT extracted_text FROM project_files WHERE id = 'legacy-file'").get()?.extracted_text, null);
  assert.equal(openToolReceiptStore(db).find("existing-call")?.state, "intent");
});

withDatabase(db => {
  const weakCheckSchema = createToolReceiptSchema.replace(
    "CHECK (state IN ('intent', 'dispatch-eligible', 'dispatched'))",
    "CHECK (state IS NOT NULL)",
  );
  assert.notEqual(weakCheckSchema, createToolReceiptSchema);
  db.exec(weakCheckSchema);
  db.prepare(`INSERT INTO tool_receipts_v1
    (invocation_id, issuer_id, approval_id, decision_id, branch_id, state, external_effect)
    VALUES (?, ?, ?, ?, ?, 'intent', 'unknown')`).run("preserve-me", "issuer-a", "approval-a", "decision-a", "branch-a");
  const before = db.prepare<[], { sql: string }>("SELECT sql FROM sqlite_schema WHERE type = 'table' AND name = 'tool_receipts_v1'").get()?.sql;
  assert.throws(() => initDatabase(db), /incompatible-tool-receipts-v1-schema/);
  assert.equal(db.prepare<[], { sql: string }>("SELECT sql FROM sqlite_schema WHERE type = 'table' AND name = 'tool_receipts_v1'").get()?.sql, before);
  assert.equal(db.prepare<[], { count: number }>("SELECT COUNT(*) AS count FROM tool_receipts_v1 WHERE invocation_id = 'preserve-me'").get()?.count, 1);
  assert.equal(db.prepare<[], { name: string }>("SELECT name FROM sqlite_schema WHERE type = 'table' AND name = 'project_files'").get()?.name, "project_files");
});

for (const alteredSchema of [
  createToolReceiptSchema.replace("'intent'", "'INTENT'"),
  createToolReceiptSchema.replace("'intent'", "'in tent'"),
]) {
  assert.notEqual(alteredSchema, createToolReceiptSchema);
  withDatabase(db => {
    db.exec(alteredSchema);
    assert.throws(() => initDatabase(db), /incompatible-tool-receipts-v1-schema/);
  });
}

{
  const db = new Database(":memory:");
  try {
    assert.throws(() => initDatabase(db), /durable-writable-receipt-db-required/);
    assert.equal(db.prepare<[], { name: string }>("SELECT name FROM sqlite_schema WHERE type = 'table' AND name = 'project_files'").get()?.name, "project_files");
    assert.equal(db.prepare<[], { name: string }>("SELECT name FROM sqlite_schema WHERE type = 'table' AND name = 'tool_receipts_v1'").get(), undefined);
  } finally {
    db.close();
  }
}

withDatabase(db => {
  db.pragma("synchronous = NORMAL");
  initDatabase(db);
  assert.equal(db.pragma("synchronous", { simple: true }), 1);
  const store = openToolReceiptStore(db);
  assert.throws(() => store.claim(intent), /durable-receipt-settings-required/);
  assert.equal(db.prepare<[], { count: number }>("SELECT COUNT(*) AS count FROM tool_receipts_v1").get()?.count, 0);
});

process.stdout.write("PASS ToolReceiptInitializationCheck\n");
