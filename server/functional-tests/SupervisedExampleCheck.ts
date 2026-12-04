import assert from "node:assert/strict";
import { projectSupervisedExample, type SupervisedBoundary } from "../src/examples/supervised-example.js";

const expected: SupervisedBoundary = {
  datasetId: "ds-4", datasetVersion: "v3", scope: "scope-a", split: "train", recordId: "record-1",
  sourceRevision: "correction-r6", outputRevision: "corrected-r3", contextRevision: "ctx-r5",
  tokenizerRevision: "tokenizer-rev-2", templateRevision: null, format: "baobab-training-v1",
};
const input = { expected, boundary: { ...expected }, tokens: ["reason", " corrected"], targetMask: [false, true] };
assert.deepEqual(projectSupervisedExample(input), { status: "ready", example: {
  datasetVersion: { datasetId: "ds-4", version: "v3" }, method: "supervised", sourceRevision: "correction-r6",
  chosen: { revision: "corrected-r3", contextRevision: "ctx-r5", tokens: ["reason", " corrected"] },
  rejected: null, tokenMask: { tokenizer: "tokenizer-rev-2", target: [false, true] }, format: "baobab-training-v1",
} });
for (const boundary of [
  { ...expected, sourceRevision: "stale" }, { ...expected, outputRevision: "stale" },
  { ...expected, contextRevision: "stale" }, { ...expected, tokenizerRevision: "stale" },
  { ...expected, templateRevision: "stale" }, { ...expected, datasetVersion: "stale" },
]) assert.deepEqual(projectSupervisedExample({ ...input, boundary }), { status: "rejected", reason: "boundary-mismatch" });
assert.equal(projectSupervisedExample({ ...input, boundary: { ...expected, split: "evaluation" as "train" } }).status, "rejected");
for (const targetMask of [[], [false, false], [true], [false, 1] as unknown as boolean[], Array(2) as boolean[]]) {
  assert.deepEqual(projectSupervisedExample({ ...input, targetMask }), { status: "rejected", reason: "invalid-mask" });
}
assert.equal(projectSupervisedExample({ ...input, tokens: [" ", " corrected"] }).status, "ready");
for (const tokens of [[], ["reason", ""], ["reason", "\ud800"], Array(2) as string[]]) {
  assert.deepEqual(projectSupervisedExample({ ...input, tokens }), { status: "rejected", reason: "invalid-tokens" });
}
console.log("PASS SupervisedExampleCheck");
