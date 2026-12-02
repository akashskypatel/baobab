import assert from "node:assert/strict";
import Database from "better-sqlite3";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { resolveConversationScope } from "../../src/types/resolveConversationScope.js";
import { createScope, initializeScopeCatalog, readScopeCatalog, renameScope, setScopeParents } from "../src/db/scope-catalog.js";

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
  db.exec("CREATE TABLE tags (id TEXT PRIMARY KEY, name TEXT NOT NULL)");
  db.prepare("INSERT INTO tags (id, name) VALUES (?, ?)").run("legacy-tag", "keep");
  const before = initializeScopeCatalog(db);
  const reopened = reopen();
  const after = readScopeCatalog(reopened);
  assert.equal(after.revision, before.revision);
  assert.deepEqual(after.scopes, []);
  assert.equal(reopened.prepare<[], { name: string }>("SELECT name FROM tags WHERE id = 'legacy-tag'").get()?.name, "keep");
});

withDatabase(db => {
  db.exec("CREATE TABLE scope_catalog_revisions (revision TEXT PRIMARY KEY)");
  db.prepare("INSERT INTO scope_catalog_revisions (revision) VALUES (?)").run("legacy-revision");
  const before = db.prepare<[], { sql: string }>("SELECT sql FROM sqlite_schema WHERE type = 'table' AND name = 'scope_catalog_revisions'").get()?.sql;
  assert.throws(() => initializeScopeCatalog(db), /incompatible-scope_catalog_revisions-schema/);
  assert.equal(db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' AND name = 'scope_catalog_meta'").get(), undefined);
  assert.equal(db.prepare<[], { sql: string }>("SELECT sql FROM sqlite_schema WHERE type = 'table' AND name = 'scope_catalog_revisions'").get()?.sql, before);
  assert.equal(db.prepare<[], { count: number }>("SELECT COUNT(*) AS count FROM scope_catalog_revisions WHERE revision = 'legacy-revision'").get()?.count, 1);
});

withDatabase(db => {
  const initial = initializeScopeCatalog(db);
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
  const noOpRename = renameScope(db, rename.catalog.revision, child.scopeId, "Renamed child");
  assert.equal(noOpRename.status, "unchanged");
  assert.equal(noOpRename.catalog.revision, rename.catalog.revision);

  const related = setScopeParents(db, rename.catalog.revision, child.scopeId, [parentB.scopeId, parentA.scopeId]);
  assert.equal(related.status, "changed");
  assert.deepEqual(related.catalog.scopes.find(scope => scope.scopeId === child.scopeId)?.parentIds,
    [parentA.scopeId, parentB.scopeId].sort());
  const relationNoOp = setScopeParents(db, related.catalog.revision, child.scopeId, [parentA.scopeId, parentB.scopeId]);
  assert.equal(relationNoOp.status, "unchanged");
  assert.equal(relationNoOp.catalog.revision, related.catalog.revision);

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
  assert.equal(readScopeCatalog(db).revision, related.catalog.revision);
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
});

process.stdout.write("PASS ScopeCatalogSyntheticCheck\n");
