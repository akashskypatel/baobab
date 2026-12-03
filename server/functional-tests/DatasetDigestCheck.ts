import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  datasetReleaseIdentities,
  datasetReleasePreimageBytes,
} from "../src/datasets/dataset-digest.js";
import {
  type DatasetMemberInput,
  type DatasetReleaseInput,
  type DatasetSplit,
} from "../src/datasets/dataset-version.js";

interface SplitPins {
  readonly membershipDigest: string;
  readonly version: string;
}
interface ReleasePins {
  readonly releaseId: string;
  readonly splits: Readonly<Record<DatasetSplit, SplitPins>>;
  readonly canonicalHex: Readonly<Record<
    | "release"
    | "membership:train" | "membership:validation" | "membership:evaluation"
    | "splitVersion:train" | "splitVersion:validation" | "splitVersion:evaluation",
    string>>;
}
const pins = JSON.parse(readFileSync(
  new URL("./dataset-vectors/release-ab-pins.json", import.meta.url), "utf8")) as {
    readonly releases: { readonly a: ReleasePins; readonly b: ReleasePins; readonly c: ReleasePins };
  };

const member = (overrides: Partial<DatasetMemberInput> & Pick<DatasetMemberInput, "recordId" | "recordRevision" | "split">): DatasetMemberInput => ({
  scope: overrides.scope ?? "scope-synthetic",
  recordId: overrides.recordId,
  recordRevision: overrides.recordRevision,
  split: overrides.split,
  relatedGroupId: Object.prototype.hasOwnProperty.call(overrides, "relatedGroupId")
    ? overrides.relatedGroupId : `group-${overrides.recordId}`,
  lineageIds: overrides.lineageIds ?? [`lineage-${overrides.recordId}`],
  rights: overrides.rights ?? {
    recordId: overrides.recordId,
    recordRevision: overrides.recordRevision,
    purposes: [overrides.split === "train" ? "training" : overrides.split],
  },
  protectedEvaluation: overrides.protectedEvaluation ?? false,
  currentDisposition: overrides.currentDisposition ?? "approved",
});

const releaseInput = (trainRevision: string, withValidation = false): DatasetReleaseInput => ({
  scope: "scope-synthetic",
  transformationRevision: "transform-r1",
  rendererRevision: "renderer-r1",
  schemaRevision: "schema-r1",
  serializationRevision: "jsonl-r1",
  tokenizerRevision: "tokenizer-r1",
  templateRevision: null,
  rightsPolicyRevision: "rights-r1",
  members: [
    member({
      recordId: "record-eval", recordRevision: "revision-eval", split: "evaluation",
      relatedGroupId: "group-eval", lineageIds: ["lineage-eval"], protectedEvaluation: true,
      rights: { recordId: "record-eval", recordRevision: "revision-eval", purposes: ["evaluation"] },
    }),
    member({
      recordId: "record-train", recordRevision: trainRevision, split: "train",
      relatedGroupId: "group-train", lineageIds: ["lineage-train"],
      rights: { recordId: "record-train", recordRevision: trainRevision, purposes: ["training"] },
    }),
    ...(withValidation ? [member({
      recordId: "record-val", recordRevision: "revision-val", split: "validation",
      relatedGroupId: "group-val", lineageIds: ["lineage-val"],
      rights: { recordId: "record-val", recordRevision: "revision-val", purposes: ["validation"] },
    })] : []),
  ],
  trainingProvenanceGroupIds: [],
});

const inputA = releaseInput("revision-train-a");
const inputB = releaseInput("revision-train-b");
const inputC = releaseInput("revision-train-a", true);

let assertions = 0;
function equal(actual: unknown, expected: unknown, message: string): void {
  assertions += 1;
  assert.deepEqual(actual, expected, message);
}
function hex(bytes: Uint8Array): string {
  return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
}

function checkRelease(input: DatasetReleaseInput, expected: ReleasePins, label: string): void {
  const identities = datasetReleaseIdentities(input);
  equal(identities.status, "ready", `${label}: identities ready`);
  if (identities.status !== "ready") return;
  equal(identities.identities.releaseId, expected.releaseId, `${label}: releaseId`);
  for (const split of ["train", "validation", "evaluation"] as const) {
    equal(identities.identities.splits[split].membershipDigest, expected.splits[split].membershipDigest,
      `${label}: ${split} membership digest`);
    equal(identities.identities.splits[split].version, expected.splits[split].version,
      `${label}: ${split} split version`);
  }

  const bytes = datasetReleasePreimageBytes(input);
  equal(bytes.status, "ready", `${label}: preimage bytes ready`);
  if (bytes.status !== "ready") return;
  equal(hex(bytes.bytes.release), expected.canonicalHex.release, `${label}: release preimage bytes`);
  for (const split of ["train", "validation", "evaluation"] as const) {
    equal(hex(bytes.bytes.membership[split]), expected.canonicalHex[`membership:${split}`],
      `${label}: ${split} membership bytes`);
    equal(hex(bytes.bytes.splitVersion[split]), expected.canonicalHex[`splitVersion:${split}`],
      `${label}: ${split} split version bytes`);
  }
}

checkRelease(inputA, pins.releases.a, "release-a");
checkRelease(inputB, pins.releases.b, "release-b");
checkRelease(inputC, pins.releases.c, "release-c");

const a = datasetReleaseIdentities(inputA);
const b = datasetReleaseIdentities(inputB);
const c = datasetReleaseIdentities(inputC);
equal(a.status === "ready" && b.status === "ready" && c.status === "ready", true,
  "releases A/B/C all project to ready identities");
if (a.status === "ready" && b.status === "ready" && c.status === "ready") {
  equal(a.identities.splits.evaluation.membershipDigest, b.identities.splits.evaluation.membershipDigest,
    "untouched evaluation membership digest is stable across A/B");
  equal(a.identities.splits.evaluation.membershipDigest, c.identities.splits.evaluation.membershipDigest,
    "untouched evaluation membership digest is stable across A/C");
  equal(a.identities.splits.validation.membershipDigest, b.identities.splits.validation.membershipDigest,
    "empty validation membership digest is identical across A/B");
  equal(a.identities.releaseId === b.identities.releaseId, false, "release IDs differ across A/B");
  equal(a.identities.splits.train.version === b.identities.splits.train.version, false,
    "train split version changes across A/B");
  equal(a.identities.splits.evaluation.version === b.identities.splits.evaluation.version, false,
    "evaluation split version changes across A/B");
  equal(a.identities.splits.validation.membershipDigest === c.identities.splits.validation.membershipDigest, false,
    "populated validation changes membership digest (empty to populated)");
  equal(a.identities.splits.validation.version === c.identities.splits.validation.version, false,
    "populated validation changes split version (empty to populated)");
}

const reordered = datasetReleaseIdentities({ ...inputA, members: [...inputA.members].reverse() });
equal(reordered.status, "ready", "reordered input still projects to ready");
if (reordered.status === "ready" && a.status === "ready") {
  equal(reordered.identities, a.identities, "input member ordering does not change identities");
}

const protectedInTrain = datasetReleaseIdentities({
  ...inputA,
  members: [member({
    recordId: "record-secret", recordRevision: "revision-secret", split: "train",
    protectedEvaluation: true,
    rights: { recordId: "record-secret", recordRevision: "revision-secret", purposes: ["training"] },
  })],
});
equal(protectedInTrain.status, "rejected", "protected evaluation in train rejects");
if (protectedInTrain.status === "rejected") {
  equal(protectedInTrain.reason, "protected-evaluation-in-train", "rejection propagates projection reason");
}
const empty = datasetReleaseIdentities({ ...inputA, members: [] });
equal(empty.status, "rejected", "empty membership rejects");
if (empty.status === "rejected") {
  equal(empty.reason, "empty-membership", "rejection propagates projection reason");
}

process.stdout.write(`PASS DatasetDigestCheck (${assertions} assertions; synthetic A/B/C through real projection; pinned JCS bytes/digests)\n`);
