import assert from "node:assert/strict";
import Database from "better-sqlite3";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { appendFeedback, initializeFeedbackRevisions, readFeedbackSnapshot, type WriteAuthority } from "../src/db/feedback-revisions.js";
import { projectFeedbackHistory, type FeedbackIdentity } from "../src/feedback/feedback-revision-projection.js";

const directory = mkdtempSync(join(tmpdir(), "feedback-revisions-"));
let db: Database.Database | undefined;
try {
  const path = join(directory, "fixture.sqlite");
  const open = () => {
    const connection = new Database(path, { timeout: 0 });
    connection.pragma("journal_mode = WAL"); connection.pragma("synchronous = FULL"); connection.pragma("foreign_keys = ON");
    return connection;
  };
  db = open(); initializeFeedbackRevisions(db);
  const identity: FeedbackIdentity = { scope: "scope-a", recordId: "record-1", branchId: "branch-1", subjectRevision: "branch-r1" };
  const allow: WriteAuthority = ({ intent }) => intent.identity.scope === identity.scope && intent.identity.subjectRevision === identity.subjectRevision
    ? { status: "allow", author: "author-a" } : { status: "deny" };
  const intent = { identity, operationId: "op-1", expectedHead: null, signal: "correction", consent: "granted" as const };
  const first = appendFeedback({ db, intent, resolveAuthority: allow });
  assert.equal(first.status, "committed");
  if (first.status !== "committed") throw new Error("unreachable");
  assert.deepEqual(appendFeedback({ db, intent, resolveAuthority: allow }), { status: "conflict" });
  const second = appendFeedback({ db, intent: { ...intent, operationId: "op-2", expectedHead: first.revisionId,
    signal: "preference", consent: "revoked" }, resolveAuthority: allow });
  assert.equal(second.status, "committed");
  if (second.status !== "committed") throw new Error("unreachable");
  assert.deepEqual(appendFeedback({ db, intent: { ...intent, operationId: "stale", expectedHead: first.revisionId }, resolveAuthority: allow }), { status: "conflict" });
  assert.deepEqual(appendFeedback({ db, intent: { ...intent, operationId: "wrong", identity: { ...identity, scope: "other" } }, resolveAuthority: allow }), { status: "denied" });
  db.exec("CREATE TRIGGER fail_feedback_head BEFORE UPDATE ON feedback_series_v1 BEGIN SELECT RAISE(ABORT,'fixture'); END");
  assert.deepEqual(appendFeedback({ db, intent: { ...intent, operationId: "fault", expectedHead: second.revisionId }, resolveAuthority: allow }), { status: "rolled-back" });
  assert.deepEqual(db.prepare("SELECT COUNT(*) AS n FROM feedback_revisions_v1").get(), { n: 2 });
  db.exec("DROP TRIGGER fail_feedback_head");
  db.close(); db = open(); initializeFeedbackRevisions(db);
  assert.deepEqual(readFeedbackSnapshot({ db, identity, expectedHead: second.revisionId, resolveObservation: () => "deny" }), { status: "denied" });
  assert.deepEqual(readFeedbackSnapshot({ db, identity, expectedHead: first.revisionId, resolveObservation: () => "allow" }), { status: "stale" });
  const alias = { ...identity };
  const aliased = readFeedbackSnapshot({ db, identity: alias, expectedHead: second.revisionId, resolveObservation: ({ identity: observed }) => {
    assert.equal(observed.scope, "scope-a");
    alias.scope = "scope-b";
    return "allow";
  } });
  assert.equal(aliased.status, "ready", "caller alias cannot switch queried scope after authorization");
  if (aliased.status === "ready") assert.equal(aliased.snapshot[0].scope, "scope-a");
  const closed = open(); closed.close();
  assert.deepEqual(readFeedbackSnapshot({ db: closed, identity, expectedHead: second.revisionId, resolveObservation: () => "allow" }), { status: "unavailable" });
  assert.deepEqual(appendFeedback({ db: closed, intent, resolveAuthority: allow }), { status: "invalid" });
  const snapshot = readFeedbackSnapshot({ db, identity, expectedHead: second.revisionId, resolveObservation: () => "allow" });
  assert.equal(snapshot.status, "ready");
  if (snapshot.status !== "ready") throw new Error("unreachable");
  assert.deepEqual(projectFeedbackHistory({ identity, expectedHead: second.revisionId, revisions: snapshot.snapshot, conflict: "clear" }), {
    status: "ready", current: { ...identity, revisionId: second.revisionId, previousRevision: first.revisionId,
      author: "author-a", signal: "preference", consent: "revoked" },
    superseded: [{ ...identity, revisionId: first.revisionId, previousRevision: null,
      author: "author-a", signal: "correction", consent: "granted" }],
  });
  console.log("PASS FeedbackRevisionStoreCheck");
} finally { db?.close(); rmSync(directory, { recursive: true, force: true }); }
