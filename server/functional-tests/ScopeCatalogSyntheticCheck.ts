import assert from "node:assert/strict";
import Database from "better-sqlite3";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { resolveConversationScope } from "../../src/types/resolveConversationScope.js";
import { initDatabase } from "../src/db/index.js";
import { createScope, readScopeCatalog, renameScope, setScopeParents } from "../src/db/scope-catalog.js";

function withDatabase(check: (db: Database.Database, reopen: () => Database.Database) => void): void {
  const directory = mkdtempSync(join(tmpdir(), "baobab-scope-catalog-"));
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
  db.exec("CREATE TABLE project_files (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, filename TEXT NOT NULL, mime_type TEXT NOT NULL, size_bytes INTEGER NOT NULL, storage_path TEXT NOT NULL, created_at INTEGER NOT NULL)");
  db.prepare("INSERT INTO project_files (id, project_id, filename, mime_type, size_bytes, storage_path, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .run("legacy-file", "project-a", "note.txt", "text/plain", 4, "/unused", 1);
  db.exec("CREATE TABLE tags (id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE, color TEXT, created_at INTEGER NOT NULL)");
  db.prepare("INSERT INTO tags (id, name, created_at) VALUES (?, ?, ?)").run("legacy-tag", "keep", 1);
  initDatabase(db);
  const before = readScopeCatalog(db);
  const reopened = reopen();
  initDatabase(reopened);
  const after = readScopeCatalog(reopened);
  assert.equal(after.revision, before.revision);
  assert.deepEqual(after.scopes, []);
  assert.equal(reopened.prepare<[], { name: string }>("SELECT name FROM tags WHERE id = 'legacy-tag'").get()?.name, "keep");
  assert.equal(reopened.prepare<[], { extracted_text: string | null }>("SELECT extracted_text FROM project_files WHERE id = 'legacy-file'").get()?.extracted_text, null);
});

withDatabase(db => {
  db.exec("CREATE TABLE scope_catalog_revisions (revision TEXT PRIMARY KEY)");
  db.prepare("INSERT INTO scope_catalog_revisions (revision) VALUES (?)").run("legacy-revision");
  const before = db.prepare<[], { sql: string }>("SELECT sql FROM sqlite_schema WHERE type = 'table' AND name = 'scope_catalog_revisions'").get()?.sql;
  assert.throws(() => initDatabase(db), /incompatible-scope_catalog_revisions-schema/);
  assert.equal(db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' AND name = 'scope_catalog_meta'").get(), undefined);
  assert.equal(db.prepare<[], { sql: string }>("SELECT sql FROM sqlite_schema WHERE type = 'table' AND name = 'scope_catalog_revisions'").get()?.sql, before);
  assert.equal(db.prepare<[], { count: number }>("SELECT COUNT(*) AS count FROM scope_catalog_revisions WHERE revision = 'legacy-revision'").get()?.count, 1);
  assert.equal(db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' AND name = 'project_files'").get() !== undefined, true);
});

withDatabase((db, reopen) => {
  initDatabase(db);
  const initial = readScopeCatalog(db);
  assert.ok(initial.revision.length > 0);
  assert.deepEqual(initial.scopes, []);
  assert.deepEqual(Object.keys(initial).sort(), ["revision", "scopes"]);

  const parentA = createScope(db, initial.revision, "Parent A");
  assert.equal(parentA.status, "changed");
  if (parentA.status !== "changed") throw new Error("parent A creation failed");
  const parentB = createScope(db, parentA.catalog.revision, "Parent B");
  assert.equal(parentB.status, "changed");
  if (parentB.status !== "changed") throw new Error("parent B creation failed");
  const child = createScope(db, parentB.catalog.revision, "Child", [parentA.scopeId]);
  assert.equal(child.status, "changed");
  if (child.status !== "changed") throw new Error("child creation failed");
  const beforeRename = child.catalog;
  const rename = renameScope(db, beforeRename.revision, child.scopeId, "Renamed child");
  assert.equal(rename.status, "changed");
  assert.equal(rename.scopeId, child.scopeId);
  assert.notEqual(rename.catalog.revision, beforeRename.revision);
  assert.equal(db.prepare<[string], { display_name: string }>("SELECT display_name FROM training_scopes WHERE scope_id = ?")
    .get(child.scopeId)?.display_name, "Renamed child");
  const beforeNoOpRename = readScopeCatalog(db);
  const noOpRename = renameScope(db, rename.catalog.revision, child.scopeId, "Renamed child");
  assert.equal(noOpRename.status, "unchanged");
  assert.equal(noOpRename.catalog.revision, rename.catalog.revision);
  assert.deepEqual(noOpRename.catalog, beforeNoOpRename);
  assert.deepEqual(readScopeCatalog(db), beforeNoOpRename);
  assert.deepEqual(renameScope(db, beforeRename.revision, child.scopeId, "Renamed child"),
    { status: "stale", catalog: beforeNoOpRename });
  assert.deepEqual(readScopeCatalog(db), beforeNoOpRename);
  assert.equal(db.prepare<[string], { display_name: string }>("SELECT display_name FROM training_scopes WHERE scope_id = ?")
    .get(child.scopeId)?.display_name, "Renamed child");

  const related = setScopeParents(db, rename.catalog.revision, child.scopeId, [parentB.scopeId, parentA.scopeId]);
  assert.equal(related.status, "changed");
  assert.deepEqual(related.catalog.scopes.find(scope => scope.scopeId === child.scopeId)?.parentIds,
    [parentA.scopeId, parentB.scopeId].sort());
  const beforeRelationNoOp = readScopeCatalog(db);
  const relationNoOp = setScopeParents(db, related.catalog.revision, child.scopeId, [parentA.scopeId, parentB.scopeId]);
  assert.equal(relationNoOp.status, "unchanged");
  assert.equal(relationNoOp.catalog.revision, related.catalog.revision);
  assert.deepEqual(relationNoOp.catalog, beforeRelationNoOp);
  assert.deepEqual(readScopeCatalog(db), beforeRelationNoOp);

  const resource = { type: "conversation" as const, id: "conversation-local-uuid" };
  const resolverResult = resolveConversationScope({
    resource,
    catalog: related.catalog,
    eligibility: { resourceId: resource.id, revision: related.catalog.revision, eligibleIds: [child.scopeId] },
    submittedChoice: { scopeId: child.scopeId, revision: related.catalog.revision },
  });
  assert.equal(resolverResult.status, "resolved");
  if (resolverResult.status === "resolved") {
    assert.equal(resolverResult.binding.scopeId, child.scopeId);
    assert.equal(resolverResult.binding.revision, related.catalog.revision);
  }
  assert.equal(resolveConversationScope({
    resource,
    catalog: related.catalog,
    eligibility: { resourceId: resource.id, revision: related.catalog.revision, eligibleIds: [child.scopeId] },
    submittedChoice: { scopeId: child.scopeId, revision: beforeRename.revision },
  }).status, "stale");

  const staleMutation = renameScope(db, beforeRename.revision, child.scopeId, "Stale rename");
  assert.equal(staleMutation.status, "stale");
  const staleParentWrite = setScopeParents(db, beforeRename.revision, child.scopeId, [parentB.scopeId]);
  assert.equal(staleParentWrite.status, "stale");
  const afterStaleParentWrite = readScopeCatalog(db);
  assert.equal(afterStaleParentWrite.revision, related.catalog.revision);
  assert.deepEqual(afterStaleParentWrite.scopes.find(scope => scope.scopeId === child.scopeId)?.parentIds,
    [parentA.scopeId, parentB.scopeId].sort());
  const self = setScopeParents(db, related.catalog.revision, child.scopeId, [child.scopeId]);
  assert.equal(self.status, "invalid");
  if (self.status === "invalid") assert.equal(self.reason, "self-parent");
  const missing = setScopeParents(db, related.catalog.revision, child.scopeId, ["missing-scope"]);
  assert.equal(missing.status, "invalid");
  if (missing.status === "invalid") assert.equal(missing.reason, "missing-parent");
  const cycle = setScopeParents(db, related.catalog.revision, parentA.scopeId, [child.scopeId]);
  assert.equal(cycle.status, "invalid");
  if (cycle.status === "invalid") assert.equal(cycle.reason, "cycle");
  const sparseParents = new Array(1) as unknown as string[];
  const sparseCreate = createScope(db, related.catalog.revision, "Sparse", sparseParents);
  assert.equal(sparseCreate.status, "invalid");
  if (sparseCreate.status === "invalid") assert.equal(sparseCreate.reason, "invalid-input");
  const sparseUpdate = setScopeParents(db, related.catalog.revision, child.scopeId, sparseParents);
  assert.equal(sparseUpdate.status, "invalid");
  if (sparseUpdate.status === "invalid") assert.equal(sparseUpdate.reason, "invalid-input");
  assert.equal(readScopeCatalog(db).revision, related.catalog.revision);

  db.exec(`CREATE TRIGGER fail_scope_edge BEFORE INSERT ON scope_parent_edges
    BEGIN SELECT RAISE(ABORT, 'fixture failure'); END`);
  assert.throws(() => createScope(db, related.catalog.revision, "Rollback child", [parentA.scopeId]));
  assert.equal(readScopeCatalog(db).revision, related.catalog.revision);
  assert.equal(db.prepare<[], { count: number }>("SELECT COUNT(*) AS count FROM training_scopes").get()?.count, 3);
  const beforeReopen = readScopeCatalog(db);
  const reopened = reopen();
  initDatabase(reopened);
  const afterReopen = readScopeCatalog(reopened);
  assert.equal(afterReopen.revision, beforeReopen.revision);
  assert.deepEqual(afterReopen.scopes, beforeReopen.scopes);
  // Synthetic eligibility composes with the exact reopened catalog; it is not a grant.
  const reopenedEligibility = { resourceId: resource.id, revision: afterReopen.revision,
    eligibleIds: [parentA.scopeId, child.scopeId] };
  assert.deepEqual(resolveConversationScope({ resource, catalog: afterReopen, eligibility: reopenedEligibility }), {
    status: "resolved", binding: { resolution: "ambiguous", scopeId: null, revision: afterReopen.revision,
      parentIds: null, resourceId: resource.id, selectionSource: null, choices: [parentA.scopeId, child.scopeId] },
  });
  assert.deepEqual(resolveConversationScope({ resource, catalog: afterReopen, eligibility: reopenedEligibility,
    submittedChoice: { scopeId: child.scopeId, revision: afterReopen.revision } }), {
    status: "resolved", binding: { resolution: "selected", scopeId: child.scopeId, revision: afterReopen.revision,
      parentIds: [parentA.scopeId, parentB.scopeId].sort(), resourceId: resource.id, selectionSource: "manual", choices: null },
  });
  assert.deepEqual(resolveConversationScope({ resource, catalog: afterReopen, eligibility: reopenedEligibility,
    submittedChoice: { scopeId: child.scopeId, revision: beforeRename.revision } }), { status: "stale" });

});

withDatabase(db => {
  initDatabase(db);
  const first = createScope(db, readScopeCatalog(db).revision, "Orphan source");
  assert.equal(first.status, "changed");
  if (first.status !== "changed") throw new Error("scope creation failed");
  const revision = first.catalog.revision;
  db.pragma("foreign_keys = OFF");
  db.prepare("INSERT INTO scope_parent_edges (parent_scope_id, child_scope_id) VALUES (?, ?)")
    .run("missing-parent", first.scopeId);
  const before = db.prepare<[], { count: number }>("SELECT COUNT(*) AS count FROM scope_parent_edges").get()?.count;
  assert.throws(() => initDatabase(db), /scope-catalog-edge-integrity-invalid/);
  assert.equal(readScopeCatalog(db).revision, revision);
  assert.equal(db.prepare<[], { count: number }>("SELECT COUNT(*) AS count FROM scope_parent_edges").get()?.count, before);
});

withDatabase(db => {
  initDatabase(db);
  const created = createScope(db, readScopeCatalog(db).revision, "Malformed value");
  assert.equal(created.status, "changed");
  if (created.status !== "changed") throw new Error("scope creation failed");
  const revision = created.catalog.revision;
  db.prepare("UPDATE training_scopes SET display_name = ? WHERE scope_id = ?").run(Buffer.from("blob-name"), created.scopeId);
  const before = db.prepare<[string], { display_name: Buffer | string }>(
    "SELECT display_name FROM training_scopes WHERE scope_id = ?",
  ).get(created.scopeId)?.display_name;
  assert.throws(() => initDatabase(db), /scope-catalog-scope-integrity-invalid/);
  assert.equal(readScopeCatalog(db).revision, revision);
  assert.deepEqual(db.prepare<[string], { display_name: Buffer | string }>(
    "SELECT display_name FROM training_scopes WHERE scope_id = ?",
  ).get(created.scopeId)?.display_name, before);
});

withDatabase(db => {
  initDatabase(db);
  const revision = readScopeCatalog(db).revision;
  db.prepare("DELETE FROM scope_catalog_revisions WHERE revision = ?").run(revision);
  assert.throws(() => initDatabase(db), /scope-catalog-current-revision-invalid/);
  assert.equal(db.prepare<[], { revision: string }>("SELECT revision FROM scope_catalog_meta WHERE catalog_id = 1").get()?.revision, revision);
  assert.equal(db.prepare<[string], { count: number }>("SELECT COUNT(*) AS count FROM scope_catalog_revisions WHERE revision = ?").get(revision)?.count, 0);
});

withDatabase(db => {
  initDatabase(db);
  const first = createScope(db, readScopeCatalog(db).revision, "Cycle A");
  assert.equal(first.status, "changed");
  if (first.status !== "changed") throw new Error("scope creation failed");
  const second = createScope(db, first.catalog.revision, "Cycle B");
  assert.equal(second.status, "changed");
  if (second.status !== "changed") throw new Error("scope creation failed");
  const revision = second.catalog.revision;
  db.prepare("INSERT INTO scope_parent_edges (parent_scope_id, child_scope_id) VALUES (?, ?)")
    .run(first.scopeId, second.scopeId);
  db.prepare("INSERT INTO scope_parent_edges (parent_scope_id, child_scope_id) VALUES (?, ?)")
    .run(second.scopeId, first.scopeId);
  const before = db.prepare<[], { count: number }>("SELECT COUNT(*) AS count FROM scope_parent_edges").get()?.count;
  assert.throws(() => initDatabase(db), /scope-catalog-cycle-detected/);
  assert.equal(readScopeCatalog(db).revision, revision);
  assert.equal(db.prepare<[], { count: number }>("SELECT COUNT(*) AS count FROM scope_parent_edges").get()?.count, before);
});

process.stdout.write("PASS ScopeCatalogSyntheticCheck\n");
