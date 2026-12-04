import assert from "node:assert/strict";
import { projectPreferenceExample, type PreferenceBoundary, type PreferenceBranch } from "../src/examples/preference-example.js";

const expected: PreferenceBoundary = { datasetId: "ds-4", datasetVersion: "v3", scope: "scope-a", split: "train",
  recordId: "record-1", sourceRevision: "record-r9", contextRevision: "ctx-r5", chosenRevision: "chosen-r2",
  rejectedRevision: "rejected-r4", tokenizerRevision: "tokenizer-2", templateRevision: null, format: "baobab-training-v1" };
const chosen: PreferenceBranch = { scope: "scope-a", recordId: "record-1", contextRevision: "ctx-r5", revision: "chosen-r2",
  tokenizerRevision: "tokenizer-2", templateRevision: null, format: "baobab-training-v1", completion: "complete", tokens: ["answer", " A"] };
const rejected: PreferenceBranch = { ...chosen, revision: "rejected-r4", tokens: ["answer", " B"] };
const input = { expected, boundary: { ...expected }, chosen, rejected, comparison: { comparable: true, chosenPreferred: true, conflict: "clear" } as const };
assert.deepEqual(projectPreferenceExample(input), { status: "ready", example: {
  datasetVersion: { datasetId: "ds-4", version: "v3" }, method: "preference", sourceRevision: "record-r9",
  chosen: { revision: "chosen-r2", contextRevision: "ctx-r5", tokens: ["answer", " A"] },
  rejected: { revision: "rejected-r4", contextRevision: "ctx-r5", tokens: ["answer", " B"] }, format: "baobab-training-v1",
} });
for (const boundary of [{ ...expected, scope: "other" }, { ...expected, datasetVersion: "stale" },
  { ...expected, contextRevision: "other" }, { ...expected, tokenizerRevision: "other" }, { ...expected, templateRevision: "other" }]) {
  assert.equal(projectPreferenceExample({ ...input, boundary }).status, "rejected");
}
for (const branch of [{ ...rejected, contextRevision: "other" }, { ...rejected, scope: "other" },
  { ...rejected, revision: "other" }, { ...rejected, tokenizerRevision: "other" },
  { ...rejected, templateRevision: "other" }, { ...rejected, completion: "incomplete" as const },
  { ...rejected, tokens: [] }, { ...rejected, tokens: Array(2) as string[] }, { ...rejected, tokens: ["\ud800"] }]) {
  assert.equal(projectPreferenceExample({ ...input, rejected: branch }).status, "rejected");
}
assert.equal(projectPreferenceExample({ ...input, chosen: { ...chosen, completion: "incomplete" } }).status, "rejected");
assert.equal(projectPreferenceExample({ ...input, expected: { ...expected, rejectedRevision: expected.chosenRevision } }).status, "rejected");
assert.equal(projectPreferenceExample({ ...input, comparison: undefined as unknown as typeof input.comparison }).status, "rejected");
assert.equal(projectPreferenceExample({ ...input, comparison: { ...input.comparison, comparable: false } as unknown as typeof input.comparison }).status, "rejected");
assert.equal(projectPreferenceExample({ ...input, comparison: { ...input.comparison, chosenPreferred: false } as unknown as typeof input.comparison }).status, "rejected");
assert.equal(projectPreferenceExample({ ...input, comparison: { ...input.comparison, conflict: "unresolved" } as unknown as typeof input.comparison }).status, "rejected");
console.log("PASS PreferenceExampleCheck");
