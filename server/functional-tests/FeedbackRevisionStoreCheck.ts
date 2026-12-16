import assert from "node:assert/strict";
import Database from "better-sqlite3";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { appendFeedback, initializeFeedbackRevisions, readFeedbackSnapshot, type WriteAuthority } from "../src/db/feedback-revisions.js";
import { projectFeedbackHistory, type FeedbackIdentity } from "../src/feedback/feedback-revision-projection.js";

const directory = mkdtempSync(join(tmpdir(), "feedback-revisions-"));
let db: Database.Database | undefined;
let other: Database.Database | undefined;
let observer: Database.Database | undefined;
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
  // A held writer causes real BUSY; the following winner/stale attempts are sequential.
  other = open(); observer = open();
  const beforeRows = observer.prepare("SELECT * FROM feedback_revisions_v1 ORDER BY revision_id").all();
  const beforeHead = observer.prepare("SELECT * FROM feedback_series_v1").all();
  other.exec("BEGIN IMMEDIATE");
  assert.equal(other.inTransaction, true, "second connection holds the write reservation");
  const competing = { ...intent, operationId: "busy-op", expectedHead: second.revisionId, signal: "third" };
  assert.deepEqual(appendFeedback({ db, intent: competing, resolveAuthority: allow }), { status: "busy" });
  assert.deepEqual(observer.prepare("SELECT * FROM feedback_revisions_v1 ORDER BY revision_id").all(), beforeRows);
  assert.deepEqual(observer.prepare("SELECT * FROM feedback_series_v1").all(), beforeHead);
  other.exec("ROLLBACK");
  const third = appendFeedback({ db, intent: { ...competing, operationId: "winner-op" }, resolveAuthority: allow });
  assert.equal(third.status, "committed");
  if (third.status !== "committed") throw new Error("unreachable");
  assert.deepEqual(appendFeedback({ db: other, intent: { ...competing, operationId: "stale-other" }, resolveAuthority: allow }),
    { status: "conflict" });
  assert.deepEqual(observer.prepare("SELECT COUNT(*) AS n FROM feedback_revisions_v1").get(), { n: 3 });
  const independent = readFeedbackSnapshot({ db: observer, identity, expectedHead: third.revisionId, resolveObservation: () => "allow" });
  assert.equal(independent.status, "ready");
  if (independent.status !== "ready") throw new Error("unreachable");
  assert.deepEqual(projectFeedbackHistory({ identity, expectedHead: third.revisionId, revisions: independent.snapshot, conflict: "clear" }), {
    status: "ready", current: { ...identity, revisionId: third.revisionId, previousRevision: second.revisionId,
      author: "author-a", signal: "third", consent: "granted" },
    superseded: [
      { ...identity, revisionId: first.revisionId, previousRevision: null, author: "author-a", signal: "correction", consent: "granted" },
      { ...identity, revisionId: second.revisionId, previousRevision: first.revisionId, author: "author-a", signal: "preference", consent: "revoked" },
    ],
  });
  const replacementIdentity = { ...identity, subjectRevision: "branch-r2" };
  const syntheticAllow: WriteAuthority = () => ({ status: "allow", author: "author-a" });
  const originalRows = observer.prepare("SELECT * FROM feedback_revisions_v1 ORDER BY revision_id").all();
  const originalHeads = observer.prepare("SELECT * FROM feedback_series_v1").all();
  assert.deepEqual(appendFeedback({ db, intent: { ...intent, identity: replacementIdentity,
    operationId: "replacement-cross-head", expectedHead: third.revisionId }, resolveAuthority: syntheticAllow }), { status: "conflict" });
  assert.deepEqual(observer.prepare("SELECT * FROM feedback_revisions_v1 ORDER BY revision_id").all(), originalRows);
  assert.deepEqual(observer.prepare("SELECT * FROM feedback_series_v1").all(), originalHeads);
  const replacement = appendFeedback({ db, intent: { ...intent, identity: replacementIdentity,
    operationId: "replacement-genesis", expectedHead: null }, resolveAuthority: syntheticAllow });
  assert.equal(replacement.status, "committed");
  if (replacement.status !== "committed") throw new Error("unreachable");
  const originalAfterReplacement = readFeedbackSnapshot({ db: observer, identity, expectedHead: third.revisionId, resolveObservation: () => "allow" });
  assert.deepEqual(originalAfterReplacement, independent, "replacement preserves original history");
  const replacementSnapshot = readFeedbackSnapshot({ db: observer, identity: replacementIdentity,
    expectedHead: replacement.revisionId, resolveObservation: () => "allow" });
  assert.equal(replacementSnapshot.status, "ready");
  if (replacementSnapshot.status !== "ready") throw new Error("unreachable");
  assert.deepEqual(projectFeedbackHistory({ identity: replacementIdentity, expectedHead: replacement.revisionId,
    revisions: replacementSnapshot.snapshot, conflict: "clear" }), {
    status: "ready", current: { ...replacementIdentity, revisionId: replacement.revisionId, previousRevision: null,
      author: "author-a", signal: "correction", consent: "granted" }, superseded: [],
  });
  console.log("PASS FeedbackRevisionStoreCheck");
} finally {
  if (other?.inTransaction) other.exec("ROLLBACK");
  observer?.close(); other?.close(); db?.close(); rmSync(directory, { recursive: true, force: true });
}
