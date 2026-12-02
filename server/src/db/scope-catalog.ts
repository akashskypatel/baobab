import { randomUUID } from "node:crypto";
import type Database from "better-sqlite3";

const metaSchema = `CREATE TABLE IF NOT EXISTS scope_catalog_meta (
  catalog_id INTEGER PRIMARY KEY CHECK (catalog_id = 1),
  revision TEXT NOT NULL
)`;
const revisionSchema = `CREATE TABLE IF NOT EXISTS scope_catalog_revisions (
  revision TEXT PRIMARY KEY NOT NULL
)`;
const scopeSchema = `CREATE TABLE IF NOT EXISTS training_scopes (
  scope_id TEXT PRIMARY KEY NOT NULL,
  display_name TEXT NOT NULL
)`;
const parentSchema = `CREATE TABLE IF NOT EXISTS scope_parent_edges (
  parent_scope_id TEXT NOT NULL REFERENCES training_scopes(scope_id) ON DELETE RESTRICT,
  child_scope_id TEXT NOT NULL REFERENCES training_scopes(scope_id) ON DELETE RESTRICT,
  PRIMARY KEY (parent_scope_id, child_scope_id),
  CHECK (parent_scope_id <> child_scope_id)
)`;

export interface ScopeCatalogSnapshot {
  readonly revision: string;
  readonly scopes: readonly { readonly scopeId: string; readonly parentIds: readonly string[] }[];
}

type ScopeCatalogError = "invalid-input" | "missing-scope" | "missing-parent" | "self-parent" | "cycle";

export type ScopeCatalogMutation =
  | { readonly status: "changed" | "unchanged"; readonly catalog: ScopeCatalogSnapshot; readonly scopeId: string }
  | { readonly status: "stale"; readonly catalog: ScopeCatalogSnapshot }
  | { readonly status: "invalid"; readonly catalog: ScopeCatalogSnapshot; readonly reason: ScopeCatalogError };

type ScopeRow = { scope_id: string; display_name: string };
type EdgeRow = { parent_scope_id: string; child_scope_id: string };

function distinctNonemptyIds(values: unknown): values is readonly string[] {
  return Array.isArray(values) && Array.from(values).every(value => typeof value === "string" && value.trim().length > 0) &&
    new Set(values).size === values.length;
}

function normalizeSql(sql: string): string {
  let result = "";
  let outside = "";
  let quoted = false;
  for (let index = 0; index < sql.length; index += 1) {
    const character = sql[index];
    if (character === "'") {
      if (quoted && sql[index + 1] === "'") {
        result += "''";
        index += 1;
      } else {
        result += outside.replace(/\bif\s+not\s+exists\b/gi, "").replace(/\s+/g, " ").toLowerCase();
        outside = "";
        result += character;
        quoted = !quoted;
      }
    } else if (quoted) result += character;
    else outside += character;
  }
  result += outside.replace(/\bif\s+not\s+exists\b/gi, "").replace(/\s+/g, " ").toLowerCase();
  return result.trim().replace(/;$/, "").trim();
}

function readSnapshotInTransaction(db: Database.Database): ScopeCatalogSnapshot {
  const meta = db.prepare<[], { revision: string }>(
    "SELECT revision FROM scope_catalog_meta WHERE catalog_id = 1",
  ).get();
  if (typeof meta?.revision !== "string" || !meta.revision.trim()) throw new Error("scope-catalog-revision-missing");
  const scopes = db.prepare<[], ScopeRow>("SELECT scope_id, display_name FROM training_scopes ORDER BY scope_id").all();
  const edges = db.prepare<[], EdgeRow>(
    "SELECT parent_scope_id, child_scope_id FROM scope_parent_edges ORDER BY child_scope_id, parent_scope_id",
  ).all();
  const parents = new Map<string, string[]>();
  for (const edge of edges) {
    const list = parents.get(edge.child_scope_id) ?? [];
    list.push(edge.parent_scope_id);
    parents.set(edge.child_scope_id, list);
  }
  return {
    revision: meta.revision,
    scopes: scopes.map(scope => ({ scopeId: scope.scope_id, parentIds: parents.get(scope.scope_id) ?? [] })),
  };
}

function isAcyclic(edges: readonly EdgeRow[]): boolean {
  const children = new Map<string, string[]>();
  for (const edge of edges) {
    const list = children.get(edge.parent_scope_id) ?? [];
    list.push(edge.child_scope_id);
    children.set(edge.parent_scope_id, list);
  }
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const visit = (scopeId: string): boolean => {
    if (visiting.has(scopeId)) return false;
    if (visited.has(scopeId)) return true;
    visiting.add(scopeId);
    for (const child of children.get(scopeId) ?? []) if (!visit(child)) return false;
    visiting.delete(scopeId);
    visited.add(scopeId);
    return true;
  };
  return [...new Set(edges.flatMap(edge => [edge.parent_scope_id, edge.child_scope_id]))].every(visit);
}

function validateStoredCatalog(db: Database.Database): void {
  const scopes = db.prepare<[], ScopeRow>("SELECT scope_id, display_name FROM training_scopes").all();
  const scopeIds = new Set<string>();
  for (const scope of scopes) {
    if (typeof scope.scope_id !== "string" || !scope.scope_id.trim() || typeof scope.display_name !== "string" ||
        !scope.display_name.trim() || scopeIds.has(scope.scope_id)) {
      throw new Error("scope-catalog-scope-integrity-invalid");
    }
    scopeIds.add(scope.scope_id);
  }

  const revisions = db.prepare<[], { revision: string }>("SELECT revision FROM scope_catalog_revisions").all();
  if (revisions.some(({ revision }) => typeof revision !== "string" || !revision.trim())) {
    throw new Error("scope-catalog-revision-history-invalid");
  }
  const meta = db.prepare<[], { revision: string }>(
    "SELECT revision FROM scope_catalog_meta WHERE catalog_id = 1",
  ).get();
  if (typeof meta?.revision !== "string" || !meta.revision.trim() ||
      !revisions.some(({ revision }) => revision === meta.revision)) {
    throw new Error("scope-catalog-current-revision-invalid");
  }

  const edges = db.prepare<[], EdgeRow>("SELECT parent_scope_id, child_scope_id FROM scope_parent_edges").all();
  if (edges.some(edge => typeof edge.parent_scope_id !== "string" || !edge.parent_scope_id.trim() ||
      typeof edge.child_scope_id !== "string" || !edge.child_scope_id.trim() ||
      edge.parent_scope_id === edge.child_scope_id || !scopeIds.has(edge.parent_scope_id) || !scopeIds.has(edge.child_scope_id))) {
    throw new Error("scope-catalog-edge-integrity-invalid");
  }
  if (!isAcyclic(edges)) throw new Error("scope-catalog-cycle-detected");
}

function invalidParents(parentIds: readonly string[], childId: string, existingScopeIds: ReadonlySet<string>): ScopeCatalogError | null {
  if (!distinctNonemptyIds(parentIds)) return "invalid-input";
  if (parentIds.includes(childId)) return "self-parent";
  if (parentIds.some(id => !existingScopeIds.has(id))) return "missing-parent";
  return null;
}

function updateRevision(db: Database.Database, expectedRevision: string): string {
  const revision = randomUUID();
  db.prepare("INSERT INTO scope_catalog_revisions (revision) VALUES (?)").run(revision);
  const changed = db.prepare(
    "UPDATE scope_catalog_meta SET revision = ? WHERE catalog_id = 1 AND revision = ?",
  ).run(revision, expectedRevision).changes;
  if (changed !== 1) throw new Error("scope-catalog-revision-cas-failed");
  return revision;
}

export function initializeScopeCatalog(db: Database.Database): ScopeCatalogSnapshot {
  return db.transaction(() => {
    const definitions = [
      ["scope_catalog_meta", metaSchema], ["scope_catalog_revisions", revisionSchema],
      ["training_scopes", scopeSchema], ["scope_parent_edges", parentSchema],
    ] as const;
    for (const [name, sql] of definitions) {
      db.exec(sql);
      const stored = db.prepare<[string], { sql: string | null }>(
        "SELECT sql FROM sqlite_schema WHERE type = 'table' AND name = ?",
      ).get(name)?.sql;
      if (!stored || normalizeSql(stored) !== normalizeSql(sql)) throw new Error(`incompatible-${name}-schema`);
    }
    const meta = db.prepare<[], { revision: string }>(
      "SELECT revision FROM scope_catalog_meta WHERE catalog_id = 1",
    ).get();
    if (!meta) {
      const scopeCount = db.prepare<[], { count: number }>("SELECT COUNT(*) AS count FROM training_scopes").get()?.count ?? 0;
      const edgeCount = db.prepare<[], { count: number }>("SELECT COUNT(*) AS count FROM scope_parent_edges").get()?.count ?? 0;
      const revisionCount = db.prepare<[], { count: number }>("SELECT COUNT(*) AS count FROM scope_catalog_revisions").get()?.count ?? 0;
      if (scopeCount !== 0 || edgeCount !== 0 || revisionCount !== 0) throw new Error("scope-catalog-state-without-revision");
      const revision = randomUUID();
      db.prepare("INSERT INTO scope_catalog_revisions (revision) VALUES (?)").run(revision);
      db.prepare("INSERT INTO scope_catalog_meta (catalog_id, revision) VALUES (1, ?)").run(revision);
    }
    validateStoredCatalog(db);
    return readSnapshotInTransaction(db);
  }).immediate();
}

export function readScopeCatalog(db: Database.Database): ScopeCatalogSnapshot {
  return db.transaction(() => readSnapshotInTransaction(db)).deferred();
}

export function createScope(
  db: Database.Database,
  expectedRevision: string,
  displayName: string,
  parentIds: readonly string[] = [],
): ScopeCatalogMutation {
  return db.transaction((): ScopeCatalogMutation => {
    const catalog = readSnapshotInTransaction(db);
    if (catalog.revision !== expectedRevision) return { status: "stale", catalog };
    const name = typeof displayName === "string" ? displayName.trim() : "";
    if (!name || !distinctNonemptyIds(parentIds)) return { status: "invalid", reason: "invalid-input", catalog };
    const existing = db.prepare<[], { scope_id: string }>("SELECT scope_id FROM training_scopes").all();
    const existingIds = new Set(existing.map(row => row.scope_id));
    if (parentIds.some(id => !existingIds.has(id))) return { status: "invalid", reason: "missing-parent", catalog };
    const scopeId = randomUUID();
    if (existingIds.has(scopeId)) return { status: "invalid", reason: "invalid-input", catalog };
    const proposedEdges = [
      ...db.prepare<[], EdgeRow>("SELECT parent_scope_id, child_scope_id FROM scope_parent_edges").all(),
      ...parentIds.map(parent_scope_id => ({ parent_scope_id, child_scope_id: scopeId })),
    ];
    if (!isAcyclic(proposedEdges)) return { status: "invalid", reason: "cycle", catalog };
    db.prepare("INSERT INTO training_scopes (scope_id, display_name) VALUES (?, ?)").run(scopeId, name);
    const edge = db.prepare("INSERT INTO scope_parent_edges (parent_scope_id, child_scope_id) VALUES (?, ?)");
    for (const parentId of parentIds) edge.run(parentId, scopeId);
    updateRevision(db, expectedRevision);
    return { status: "changed", scopeId, catalog: readSnapshotInTransaction(db) };
  }).immediate();
}

export function renameScope(
  db: Database.Database,
  expectedRevision: string,
  scopeId: string,
  displayName: string,
): ScopeCatalogMutation {
  return db.transaction((): ScopeCatalogMutation => {
    const catalog = readSnapshotInTransaction(db);
    if (catalog.revision !== expectedRevision) return { status: "stale", catalog };
    const name = typeof displayName === "string" ? displayName.trim() : "";
    if (!scopeId.trim() || !name) return { status: "invalid", reason: "invalid-input", catalog };
    const existing = db.prepare<[string], { display_name: string }>(
      "SELECT display_name FROM training_scopes WHERE scope_id = ?",
    ).get(scopeId);
    if (!existing) return { status: "invalid", reason: "missing-scope", catalog };
    if (existing.display_name === name) return { status: "unchanged", scopeId, catalog };
    db.prepare("UPDATE training_scopes SET display_name = ? WHERE scope_id = ?").run(name, scopeId);
    updateRevision(db, expectedRevision);
    return { status: "changed", scopeId, catalog: readSnapshotInTransaction(db) };
  }).immediate();
}

export function setScopeParents(
  db: Database.Database,
  expectedRevision: string,
  scopeId: string,
  parentIds: readonly string[],
): ScopeCatalogMutation {
  return db.transaction((): ScopeCatalogMutation => {
    const catalog = readSnapshotInTransaction(db);
    if (catalog.revision !== expectedRevision) return { status: "stale", catalog };
    if (!scopeId.trim()) return { status: "invalid", reason: "invalid-input", catalog };
    const existing = db.prepare<[], { scope_id: string }>("SELECT scope_id FROM training_scopes").all();
    const existingIds = new Set(existing.map(row => row.scope_id));
    if (!existingIds.has(scopeId)) return { status: "invalid", reason: "missing-scope", catalog };
    const parentError = invalidParents(parentIds, scopeId, existingIds);
    if (parentError) return { status: "invalid", reason: parentError, catalog };
    const currentParents = catalog.scopes.find(scope => scope.scopeId === scopeId)?.parentIds ?? [];
    const requested = [...parentIds].sort();
    if (currentParents.length === requested.length && currentParents.every((id, index) => id === requested[index])) {
      return { status: "unchanged", scopeId, catalog };
    }
    const proposedEdges = [
      ...db.prepare<[string], EdgeRow>("SELECT parent_scope_id, child_scope_id FROM scope_parent_edges WHERE child_scope_id <> ?")
        .all(scopeId),
      ...requested.map(parent_scope_id => ({ parent_scope_id, child_scope_id: scopeId })),
    ];
    if (!isAcyclic(proposedEdges)) return { status: "invalid", reason: "cycle", catalog };
    db.prepare("DELETE FROM scope_parent_edges WHERE child_scope_id = ?").run(scopeId);
    const edge = db.prepare("INSERT INTO scope_parent_edges (parent_scope_id, child_scope_id) VALUES (?, ?)");
    for (const parentId of requested) edge.run(parentId, scopeId);
    updateRevision(db, expectedRevision);
    return { status: "changed", scopeId, catalog: readSnapshotInTransaction(db) };
  }).immediate();
}
