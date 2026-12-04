import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { assembleExport } from "../src/datasets/export-manifest.js";
import type { DatasetReleaseInput } from "../src/datasets/dataset-version.js";

const release: DatasetReleaseInput = {
  scope: "scope-a", transformationRevision: "transform-1", rendererRevision: "renderer-1",
  schemaRevision: "schema-1", serializationRevision: "jsonl-1", tokenizerRevision: null,
  templateRevision: null, rightsPolicyRevision: "rights-1", trainingProvenanceGroupIds: [],
  members: [
    { scope: "scope-a", recordId: "b", recordRevision: "r2", relatedGroupId: "group-b", split: "train",
      lineageIds: ["lineage-b"], rights: { recordId: "b", recordRevision: "r2", purposes: ["training"] },
      protectedEvaluation: false, currentDisposition: "approved" },
    { scope: "scope-a", recordId: "a", recordRevision: "r1", relatedGroupId: "group-a", split: "train",
      lineageIds: ["lineage-a"], rights: { recordId: "a", recordRevision: "r1", purposes: ["training"] },
      protectedEvaluation: false, currentDisposition: "approved" },
    { scope: "scope-a", recordId: "z", recordRevision: "r3", relatedGroupId: "group-z", split: "evaluation",
      lineageIds: ["lineage-z"], rights: { recordId: "z", recordRevision: "r3", purposes: ["evaluation"] },
      protectedEvaluation: true, currentDisposition: "approved" },
  ],
};
const rows = [
  { recordId: "b", recordRevision: "r2", jsonObject: '{"text":"🌳"}' },
  { recordId: "a", recordRevision: "r1", jsonObject: '{"text":"café"}' },
];
const input = { datasetId: "dataset-1", release, split: "train" as const, rows };
const built = assembleExport(input);
assert.equal(built.status, "ready");
if (built.status !== "ready") throw new Error("unreachable");
const expected = Buffer.from('{"text":"café"}\n{"text":"🌳"}\n', "utf8");
assert.deepEqual(built.bytes, new Uint8Array(expected));
assert.equal(built.manifest.rowCount, 2);
assert.equal(built.manifest.byteLength, expected.length);
assert.equal(built.manifest.artifactDigest, `sha256:${createHash("sha256").update(expected).digest("hex")}`);
assert.deepEqual(built.manifest.members.map(member => member.recordId), ["a", "b"]);
assert.deepEqual(built.manifest.members[0].lineageIds, ["lineage-a"]);
assert.equal(assembleExport({ ...input, previousManifest: built.manifest }).status, "ready");
assert.deepEqual(assembleExport({ ...input, previousManifest: { ...built.manifest, rowCount: 3 } }), { status: "rejected", reason: "stale-manifest" });
assert.deepEqual(assembleExport({ ...input, rows: [rows[0]] }), { status: "rejected", reason: "invalid-rows" });
assert.deepEqual(assembleExport({ ...input, rows: [rows[0], rows[0]] }), { status: "rejected", reason: "invalid-rows" });
assert.deepEqual(assembleExport({ ...input, rows: [rows[0], { ...rows[1], recordRevision: "wrong" }] }), { status: "rejected", reason: "invalid-rows" });
for (const jsonObject of ['[]', 'null', '{"x":1}\n', '{"x":', '{"x":"\\ud800"}']) {
  assert.deepEqual(assembleExport({ ...input, rows: [rows[0], { ...rows[1], jsonObject }] }), { status: "rejected", reason: "invalid-rows" });
}
const replacementRow = { ...rows[1], jsonObject: '{"text":"�"}' };
const replacement = assembleExport({ ...input, rows: [rows[0], replacementRow] });
assert.equal(replacement.status, "ready", "literal U+FFFD is valid Unicode");
if (replacement.status === "ready") {
  assert.deepEqual(replacement.bytes, new Uint8Array(Buffer.from('{"text":"�"}\n{"text":"🌳"}\n', "utf8")));
}
assert.deepEqual(assembleExport({ ...input, rows: [rows[0], { ...rows[1], jsonObject: '{"x":"' + String.fromCharCode(0xd800) + '"}' }] }),
  { status: "rejected", reason: "invalid-rows" }, "literal lone surrogate rejected");
assert.deepEqual(assembleExport({ ...input, rows: [rows[0], { recordId: "z", recordRevision: "r3", jsonObject: '{}' }] }),
  { status: "rejected", reason: "invalid-rows" }, "otherwise valid evaluation tuple rejected in train");
assert.deepEqual(assembleExport({ ...input, rows: [...rows, { recordId: "z", recordRevision: "r3", jsonObject: '{}' }] }),
  { status: "rejected", reason: "invalid-rows" }, "extra row rejected");
assert.deepEqual(assembleExport({ ...input, split: "validation", rows: [] }), { status: "rejected", reason: "empty-split" });
assert.equal(assembleExport({ ...input, rows: [rows[0], { ...rows[1], jsonObject: '{"text":"changed"}' }], previousManifest: built.manifest }).status, "rejected");
for (const previousManifest of [
  { ...built.manifest, split: "evaluation" as const },
  { ...built.manifest, splitVersion: "sha256:stale" },
  { ...built.manifest, membershipDigest: "sha256:stale" },
  { ...built.manifest, rendererRevision: "renderer-stale" },
  { ...built.manifest, artifactDigest: "sha256:stale" },
]) {
  assert.deepEqual(assembleExport({ ...input, previousManifest }), { status: "rejected", reason: "stale-manifest" });
}
const protectedTrain = { ...release, members: release.members.map(member =>
  member.recordId === "a" ? { ...member, protectedEvaluation: true } : member) };
assert.deepEqual(assembleExport({ ...input, release: protectedTrain }), { status: "rejected", reason: "invalid-release" });
console.log("PASS ExportManifestCheck");
