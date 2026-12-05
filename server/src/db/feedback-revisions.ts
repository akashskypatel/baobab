import { randomUUID } from "node:crypto";
import type Database from "better-sqlite3";
import type { FeedbackIdentity, FeedbackRevision } from "../feedback/feedback-revision-projection.js";

type Db = Database.Database;
export type FeedbackConsent = FeedbackRevision["consent"];
export interface AppendIntent {
  readonly identity: FeedbackIdentity;
  readonly operationId: string;
  readonly expectedHead: string | null;
  readonly signal: string;
  readonly consent: FeedbackConsent;
}
/** Callbacks are trusted synchronous reads only: no writes, PRAGMAs or transaction control. */
export type WriteAuthority = (input: { readonly db: Db; readonly intent: AppendIntent }) =>
  | { readonly status: "allow"; readonly author: string }
  | { readonly status: "deny" | "unavailable" };
export type ObservationAuthority = (input: { readonly db: Db; readonly identity: FeedbackIdentity }) => "allow" | "deny" | "unavailable";
export type AppendResult = { readonly status: "committed"; readonly revisionId: string } |
  { readonly status: "invalid" | "denied" | "conflict" | "busy" | "rolled-back" | "unknown" };
export type SnapshotResult = { readonly status: "ready"; readonly snapshot: readonly FeedbackRevision[] } |
  { readonly status: "invalid" | "denied" | "unavailable" | "stale" };

const revisionSchema = `CREATE TABLE IF NOT EXISTS feedback_revisions_v1 (
  scope TEXT NOT NULL, record_id TEXT NOT NULL, branch_id TEXT NOT NULL, subject_revision TEXT NOT NULL,
  revision_id TEXT NOT NULL, previous_revision TEXT, operation_id TEXT NOT NULL,
  author TEXT NOT NULL, signal TEXT NOT NULL, consent TEXT NOT NULL CHECK(consent IN ('granted','denied','revoked')),
  PRIMARY KEY(scope,record_id,branch_id,subject_revision,revision_id), UNIQUE(scope,operation_id),
  UNIQUE(scope,record_id,branch_id,subject_revision,previous_revision),
  FOREIGN KEY(scope,record_id,branch_id,subject_revision,previous_revision)
    REFERENCES feedback_revisions_v1(scope,record_id,branch_id,subject_revision,revision_id)
)`;
const seriesSchema = `CREATE TABLE IF NOT EXISTS feedback_series_v1 (
  scope TEXT NOT NULL, record_id TEXT NOT NULL, branch_id TEXT NOT NULL, subject_revision TEXT NOT NULL,
  head_revision TEXT NOT NULL, PRIMARY KEY(scope,record_id,branch_id,subject_revision),
  FOREIGN KEY(scope,record_id,branch_id,subject_revision,head_revision)
    REFERENCES feedback_revisions_v1(scope,record_id,branch_id,subject_revision,revision_id)
)`;
const valid = (value: unknown): value is string => typeof value === "string" && value.length > 0 && value.length <= 256 && /^[\x21-\x7e]+$/.test(value);
const validIdentity = (i: FeedbackIdentity): boolean => !!i && [i.scope, i.recordId, i.branchId, i.subjectRevision].every(valid);
const keys = (i: FeedbackIdentity): [string, string, string, string] => [i.scope, i.recordId, i.branchId, i.subjectRevision];
function ready(db: Db): boolean {
  try {
    if (!db || db.inTransaction || db.memory || db.readonly || db.pragma("foreign_keys", { simple: true }) !== 1) return false;
    const journal = db.pragma("journal_mode", { simple: true });
    const sync = db.pragma("synchronous", { simple: true });
    return (journal === "wal" || journal === "delete") && (sync === 2 || sync === 3);
  } catch { return false; }
}
function snapshotIdentity(i: FeedbackIdentity): FeedbackIdentity {
  return Object.freeze({ scope: i.scope, recordId: i.recordId, branchId: i.branchId, subjectRevision: i.subjectRevision });
}
function normalize(sql: string): string {
  return sql.replace(/\bIF NOT EXISTS\b/gi, "").replace(/\s+/g, " ").trim();
}
export function initializeFeedbackRevisions(db: Db): void {
  if (!ready(db)) throw new Error("feedback-settings-required");
  db.transaction(() => {
    for (const [name, schema] of [["feedback_revisions_v1", revisionSchema], ["feedback_series_v1", seriesSchema]] as const) {
      db.exec(schema);
      const row = db.prepare<[string], { sql: string | null }>("SELECT sql FROM sqlite_schema WHERE type='table' AND name=?").get(name);
      if (!row?.sql || normalize(row.sql) !== normalize(schema)) throw new Error("incompatible-feedback-schema");
    }
  }).immediate();
}
class Conflict extends Error {}
class Denied extends Error {}
class Unavailable extends Error {}

/** Synthetic resolver boundary only; it does not establish production authority. */
export function appendFeedback(input: { readonly db: Db; readonly intent: AppendIntent; readonly resolveAuthority: WriteAuthority }): AppendResult {
  const { db, resolveAuthority } = input;
  const i = input.intent;
  if (!i || !i.identity) return { status: "invalid" };
  const identity = snapshotIdentity(i.identity);
  if (!validIdentity(identity) || !valid(i.operationId) || !(i.expectedHead === null || valid(i.expectedHead)) ||
      !valid(i.signal) || !["granted", "denied", "revoked"].includes(i.consent) || typeof resolveAuthority !== "function") return { status: "invalid" };
  if (!ready(db)) return { status: "invalid" };
  const intent = Object.freeze({ identity, operationId: i.operationId, expectedHead: i.expectedHead, signal: i.signal, consent: i.consent });
  try { db.exec("BEGIN IMMEDIATE"); } catch (error) {
    return { status: (error as { code?: string }).code === "SQLITE_BUSY" ? "busy" : "unknown" };
  }
  try {
    const authority = resolveAuthority({ db, intent });
    if (!db.inTransaction || !authority || authority.status === "unavailable") throw new Unavailable();
    if (authority.status !== "allow" || !valid(authority.author)) throw new Denied();
    const existing = db.prepare<[string, string], { present: number }>("SELECT 1 AS present FROM feedback_revisions_v1 WHERE scope=? AND operation_id=?")
      .get(identity.scope, intent.operationId);
    if (existing) throw new Conflict();
    const head = db.prepare<[string, string, string, string], { head_revision: string }>(
      "SELECT head_revision FROM feedback_series_v1 WHERE scope=? AND record_id=? AND branch_id=? AND subject_revision=?",
    ).get(...keys(identity));
    if (head ? intent.expectedHead !== head.head_revision : intent.expectedHead !== null) throw new Conflict();
    const revisionId = randomUUID();
    const inserted = db.prepare<[string, string, string, string, string, string | null, string, string, string, FeedbackConsent]>(
      "INSERT INTO feedback_revisions_v1 (scope,record_id,branch_id,subject_revision,revision_id,previous_revision,operation_id,author,signal,consent) VALUES (?,?,?,?,?,?,?,?,?,?)",
    ).run(...keys(identity), revisionId, intent.expectedHead, intent.operationId, authority.author, intent.signal, intent.consent);
    if (inserted.changes !== 1) throw new Conflict();
    const changed = head
      ? db.prepare<[string, string, string, string, string, string]>(
          "UPDATE feedback_series_v1 SET head_revision=? WHERE scope=? AND record_id=? AND branch_id=? AND subject_revision=? AND head_revision=?",
        ).run(revisionId, ...keys(identity), intent.expectedHead!)
      : db.prepare<[string, string, string, string, string]>("INSERT INTO feedback_series_v1 (scope,record_id,branch_id,subject_revision,head_revision) VALUES (?,?,?,?,?)").run(...keys(identity), revisionId);
    if (changed.changes !== 1) throw new Conflict();
    if (!db.inTransaction) return { status: "unknown" };
    try { db.exec("COMMIT"); } catch { try { if (db.inTransaction) db.exec("ROLLBACK"); } catch {} return { status: "unknown" }; }
    return { status: "committed", revisionId };
  } catch (error) {
    if (!db.inTransaction) return { status: "unknown" };
    try { db.exec("ROLLBACK"); } catch { return { status: "unknown" }; }
    return { status: error instanceof Conflict ? "conflict" : error instanceof Denied ? "denied" : error instanceof Unavailable ? "unknown" : "rolled-back" };
  }
}

/** Fresh authorized snapshot only; this is not settlement or current-use authority. */
export function readFeedbackSnapshot(input: { readonly db: Db; readonly identity: FeedbackIdentity; readonly expectedHead: string; readonly resolveObservation: ObservationAuthority }): SnapshotResult {
  const { db, expectedHead, resolveObservation } = input;
  if (!input.identity) return { status: "invalid" };
  const identity = snapshotIdentity(input.identity);
  if (!validIdentity(identity) || !valid(expectedHead) || typeof resolveObservation !== "function") return { status: "invalid" };
  if (!ready(db)) return { status: "unavailable" };
  try {
    return db.transaction((): SnapshotResult => {
      const observed = resolveObservation({ db, identity });
      if (!db.inTransaction || observed === "unavailable") return { status: "unavailable" };
      if (observed !== "allow") return { status: "denied" };
      const head = db.prepare<[string, string, string, string], { head_revision: string }>(
        "SELECT head_revision FROM feedback_series_v1 WHERE scope=? AND record_id=? AND branch_id=? AND subject_revision=?",
      ).get(...keys(identity));
      if (!head || head.head_revision !== expectedHead) return { status: "stale" };
      const rows = db.prepare<[string, string, string, string], { revision_id: string; previous_revision: string | null; author: string; signal: string; consent: FeedbackConsent }>(
        "SELECT revision_id,previous_revision,author,signal,consent FROM feedback_revisions_v1 WHERE scope=? AND record_id=? AND branch_id=? AND subject_revision=?",
      ).all(...keys(identity));
      return { status: "ready", snapshot: rows.map(row => ({ scope: identity.scope, recordId: identity.recordId,
        branchId: identity.branchId, subjectRevision: identity.subjectRevision, revisionId: row.revision_id,
        previousRevision: row.previous_revision, author: row.author, signal: row.signal, consent: row.consent })) };
    }).deferred();
  } catch { return { status: "unavailable" }; }
}
