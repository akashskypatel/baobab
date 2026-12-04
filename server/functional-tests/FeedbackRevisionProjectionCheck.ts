import assert from "node:assert/strict";
import { projectFeedbackHistory, type FeedbackIdentity, type FeedbackRevision } from "../src/feedback/feedback-revision-projection.js";

const identity: FeedbackIdentity = { scope: "scope-a", recordId: "record-1", branchId: "branch-1", subjectRevision: "branch-r1" };
const first: FeedbackRevision = { ...identity, revisionId: "feedback-r1", previousRevision: null, author: "author-a", signal: "correction", consent: "granted" };
const second: FeedbackRevision = { ...identity, revisionId: "feedback-r2", previousRevision: "feedback-r1", author: "author-a", signal: "preference", consent: "revoked" };
const input = { identity, expectedHead: "feedback-r2", revisions: [second, first], conflict: "clear" as const };
assert.deepEqual(projectFeedbackHistory(input), { status: "ready", current: second, superseded: [first] });
const decorated = [{ ...second, sentinel: "secret" }, { ...first, sentinel: "secret" }];
assert.deepEqual(projectFeedbackHistory({ ...input, revisions: decorated }),
  { status: "ready", current: second, superseded: [first] }, "unrelated fields never leave the projection");
assert.deepEqual(projectFeedbackHistory({ ...input, expectedHead: "feedback-r1" }), { status: "rejected", reason: "stale-head" });
assert.deepEqual(projectFeedbackHistory({ ...input, conflict: "unresolved" }), { status: "rejected", reason: "unresolved-conflict" });
assert.deepEqual(projectFeedbackHistory({ ...input, conflict: undefined as unknown as "clear" }), { status: "rejected", reason: "unresolved-conflict" });
const invalid: FeedbackRevision[][] = [
  [], [first, first], [first, { ...second, scope: "scope-b" }], [first, { ...second, branchId: "branch-b" }],
  [first, { ...second, previousRevision: "missing" }], [first, second, { ...second, revisionId: "fork" }],
  [{ ...first, previousRevision: "feedback-r2" }, second], [first, { ...second, previousRevision: null }],
  [first, { ...second, previousRevision: "feedback-r2" }], [first, { ...second, consent: "unknown" as "granted" }],
  [first, { ...second, author: "" }], Array(2) as FeedbackRevision[],
];
for (const revisions of invalid) {
  assert.deepEqual(projectFeedbackHistory({ ...input, revisions }), { status: "rejected", reason: "invalid-history" });
}
console.log("PASS FeedbackRevisionProjectionCheck");
