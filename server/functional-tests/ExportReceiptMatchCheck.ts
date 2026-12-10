import assert from "node:assert/strict";
import { matchExportReceipt, type ExportReceiptIdentity, type ObservedExportReceipt } from "../src/datasets/export-receipt-match.js";
import { assembleExport } from "../src/datasets/export-manifest.js";
import type { DatasetReleaseInput } from "../src/datasets/dataset-version.js";

const release: DatasetReleaseInput = { scope: "scope-a", transformationRevision: "transform", rendererRevision: "renderer",
  schemaRevision: "schema", serializationRevision: "jsonl", tokenizerRevision: null, templateRevision: null,
  rightsPolicyRevision: "policy", trainingProvenanceGroupIds: [], members: [{ scope: "scope-a", recordId: "record",
    recordRevision: "r1", relatedGroupId: "group", split: "train", lineageIds: ["ancestor"],
    rights: { recordId: "record", recordRevision: "r1", purposes: ["training"] },
    protectedEvaluation: false, currentDisposition: "approved" }] };
const assembled = assembleExport({ datasetId: "dataset", release, split: "train",
  rows: [{ recordId: "record", recordRevision: "r1", jsonObject: '{"x":1}' }] });
if (assembled.status !== "ready") throw new Error("fixture assembly failed");
const manifest = assembled.manifest;
const identity: ExportReceiptIdentity = { scope: "scope-a", operationId: "op", intentFingerprint: "b".repeat(64), receiptRef: "receipt", objectVersionId: "object-v1" };
const receipt: ObservedExportReceipt = { ...identity, manifest, digestProfile: "sha256-raw-v1", digest: manifest.artifactDigest.slice("sha256:".length), byteLength: manifest.byteLength };
const request = { expectedIdentity: identity, expectedManifest: manifest, observation: { status: "confirmed" as const, receipt } };
assert.deepEqual(matchExportReceipt(request), { status: "match" });
const releaseB: DatasetReleaseInput = { ...release, scope: "scope-b",
  members: release.members.map(member => ({ ...member, scope: "scope-b" })) };
const assembledB = assembleExport({ datasetId: "dataset", release: releaseB, split: "train",
  rows: [{ recordId: "record", recordRevision: "r1", jsonObject: '{"x":1}' }] });
if (assembledB.status !== "ready") throw new Error("scope-b fixture assembly failed");
const identityB: ExportReceiptIdentity = { ...identity, scope: "scope-b" };
const receiptB: ObservedExportReceipt = { ...receipt, ...identityB, manifest: assembledB.manifest,
  digest: assembledB.manifest.artifactDigest.slice("sha256:".length), byteLength: assembledB.manifest.byteLength };
assert.deepEqual(matchExportReceipt({ expectedIdentity: identityB, expectedManifest: assembledB.manifest,
  observation: { status: "confirmed", receipt: receiptB } }), { status: "match" });
assert.deepEqual(matchExportReceipt({ expectedIdentity: identity, expectedManifest: assembledB.manifest,
  observation: { status: "confirmed", receipt: { ...receiptB, ...identity } } }), { status: "no-match" });
for (const stale of [
  { ...manifest, splitVersion: "stale" }, { ...manifest, rendererRevision: "stale" },
  { ...manifest, members: [{ ...manifest.members[0], recordRevision: "stale" }] },
  { ...manifest, members: [{ ...manifest.members[0], lineageIds: ["other"] }] },
]) assert.deepEqual(matchExportReceipt({ ...request, observation: { status: "confirmed", receipt: { ...receipt, manifest: stale } } }), { status: "no-match" });
for (const changed of [
  { ...receipt, objectVersionId: "object-v2" }, { ...receipt, intentFingerprint: "c".repeat(64) },
  { ...receipt, receiptRef: "other" }, { ...receipt, digestProfile: "wrong" as "sha256-raw-v1" },
  { ...receipt, digest: "0".repeat(64) }, { ...receipt, byteLength: manifest.byteLength + 1 },
]) assert.deepEqual(matchExportReceipt({ ...request, observation: { status: "confirmed", receipt: changed } }), { status: "no-match" });
for (const malformed of [
  { ...manifest, rowCount: manifest.rowCount + 1 },
  { ...manifest, releaseId: "not-a-digest" },
  { ...manifest, splitVersion: "not-a-digest" },
  { ...manifest, membershipDigest: "not-a-digest" },
]) {
  assert.deepEqual(matchExportReceipt({ ...request, expectedManifest: malformed,
    observation: { status: "confirmed", receipt: { ...receipt, manifest: malformed } } }), { status: "no-match" });
}
for (const status of ["unresolved", "absent", "denied", "unavailable"] as const) {
  assert.deepEqual(matchExportReceipt({ ...request, observation: { status } }), { status: "no-match" });
}
console.log("PASS ExportReceiptMatchCheck");
