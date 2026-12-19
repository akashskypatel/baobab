import assert from "node:assert/strict";
import {
  projectDatasetRelease,
  type DatasetMemberInput,
  type DatasetReleaseInput,
} from "../src/datasets/dataset-version.js";

const member = (overrides: Partial<DatasetMemberInput> & Pick<DatasetMemberInput, "recordId" | "recordRevision" | "split">): DatasetMemberInput => ({
  scope: overrides.scope ?? "scope-synthetic",
  recordId: overrides.recordId,
  recordRevision: overrides.recordRevision,
  split: overrides.split,
  relatedGroupId: Object.prototype.hasOwnProperty.call(overrides, "relatedGroupId")
    ? overrides.relatedGroupId : `group-${overrides.recordId}`,
  sourceIdentity: overrides.sourceIdentity,
  lineageIds: overrides.lineageIds ?? [`source-${overrides.recordId}`],
  rights: overrides.rights ?? {
    recordId: overrides.recordId,
    recordRevision: overrides.recordRevision,
    purposes: [overrides.split === "train" ? "training" : overrides.split],
  },
  protectedEvaluation: overrides.protectedEvaluation ?? false,
  currentDisposition: overrides.currentDisposition ?? "approved",
});

const base: DatasetReleaseInput = {
  scope: "scope-synthetic",
  transformationRevision: "transform-r1",
  rendererRevision: "renderer-r1",
  schemaRevision: "schema-r1",
  serializationRevision: "jsonl-r1",
  tokenizerRevision: "tokenizer-r1",
  templateRevision: null,
  rightsPolicyRevision: "rights-r1",
  members: [
    member({ recordId: "record-z", recordRevision: "revision-z", split: "train", lineageIds: ["lineage-z", "lineage-a"], rights: {
      recordId: "record-z", recordRevision: "revision-z", purposes: ["training", "teacher-example"],
    } }),
    member({ recordId: "record-eval", recordRevision: "revision-eval", split: "evaluation" }),
    member({ recordId: "record-val", recordRevision: "revision-val", split: "validation" }),
    member({ recordId: "record-a", recordRevision: "revision-a", split: "train" }),
  ],
  trainingProvenanceGroupIds: ["group-from-earlier-release"],
};

let assertions = 0;
function equal(actual: unknown, expected: unknown, message: string): void {
  assertions += 1;
  assert.deepEqual(actual, expected, message);
}
function reject(input: DatasetReleaseInput, reason: string): void {
  const result = projectDatasetRelease(input);
  equal(result.status, "rejected", `reject: ${reason}`);
  if (result.status === "rejected") equal(result.reason, reason, `reason: ${reason}`);
}

const first = projectDatasetRelease(base);
equal(first.status, "ready", "valid synthetic release projects");
const teacherOnly = projectDatasetRelease({ ...base, members: base.members.map(item => item.recordId === "record-z"
  ? { ...item, rights: { ...item.rights, purposes: ["teacher-example"] } } : item) });
equal(teacherOnly, { status: "rejected", reason: "purpose-not-authorized" }, "teacher purpose alone does not authorize training or return a descriptor");
if (first.status === "ready") {
  equal(first.descriptor.schema, "baobab-dataset-release-v1", "release descriptor is versioned");
  equal(first.descriptor.members.map(item => item.recordId),
    ["record-a", "record-eval", "record-val", "record-z"], "members use unsigned UTF-8 tuple order");
  equal(first.descriptor.members.find(item => item.recordId === "record-z")?.lineageIds,
    ["lineage-a", "lineage-z"], "lineage arrays are sorted");
  equal(first.descriptor.members.find(item => item.recordId === "record-z")?.rights.purposes,
    ["teacher-example", "training"], "rights purposes are sorted");
  const reversed = projectDatasetRelease({ ...base, members: [...base.members].reverse() });
  equal(reversed.status, "ready", "reordered synthetic input projects");
  if (reversed.status === "ready") equal(reversed.descriptor.members, first.descriptor.members,
    "input ordering does not change projected membership ordering");
  const fallbackGroup = projectDatasetRelease({ ...base, members: [member({
    recordId: "fallback", recordRevision: "r-fallback", split: "train", relatedGroupId: null, sourceIdentity: "stable-source",
  })] });
  equal(fallbackGroup.status === "ready" ? fallbackGroup.descriptor.members[0].resolvedRelatedGroupId : fallbackGroup.reason,
    "stable-source", "null related group resolves to stable source identity");
}

const utf8Order = projectDatasetRelease({
  ...base,
  members: [
    member({ recordId: "𐀀", recordRevision: "r-astra", split: "train" }),
    member({ recordId: "", recordRevision: "r-bmp", split: "train" }),
  ],
});
equal(utf8Order.status, "ready", "Unicode synthetic IDs project");
if (utf8Order.status === "ready") equal(utf8Order.descriptor.members.map(item => item.recordId),
  ["", "𐀀"], "domain array ordering uses UTF-8 bytes; JCS object-key sorting remains separate");

const tupleBoundary = projectDatasetRelease({ ...base, members: [
  member({ recordId: "record:a", recordRevision: "r1", split: "train", relatedGroupId: "group-a" }),
  member({ recordId: "record", recordRevision: "a:r1", split: "train", relatedGroupId: "group-b" }),
] });
equal(tupleBoundary.status, "ready", "distinct colon-bearing member tuples project");
if (tupleBoundary.status === "ready") equal(tupleBoundary.descriptor.members.map(item => [item.recordId, item.recordRevision]),
  [["record", "a:r1"], ["record:a", "r1"]], "ordered exact member tuples are retained separately");
reject({ ...base, members: [...base.members, member({ recordId: "record-a", recordRevision: "revision-a", split: "train" })] },
  "duplicate-record-revision");
reject({ ...base, members: [member({ recordId: "record-l", recordRevision: "r-l", split: "train", lineageIds: ["same", "same"] })] },
  "duplicate-lineage");
reject({ ...base, members: [member({ recordId: "record-l", recordRevision: "r-l", split: "train", rights: {
  recordId: "record-l", recordRevision: "r-l", purposes: ["training", "training"],
} })] }, "duplicate-purpose");
reject({ ...base, members: [member({ recordId: "record-l", recordRevision: "r-l", split: "evaluation", rights: {
  recordId: "record-l", recordRevision: "r-l", purposes: ["training"],
} })] }, "purpose-not-authorized");
reject({ ...base, members: [member({ recordId: "record-l", recordRevision: "r-l", split: "train", currentDisposition: "unapproved" })] },
  "source-unapproved");
reject({ ...base, members: [member({ recordId: "record-l", recordRevision: "r-l", split: "train", currentDisposition: "withdrawn" })] },
  "source-withdrawn");
reject({ ...base, members: [member({ recordId: "record-l", recordRevision: "r-l", split: "train", relatedGroupId: null, sourceIdentity: null })] },
  "unknown-lineage");
reject({ ...base, members: [
  member({ recordId: "record-t", recordRevision: "r-t", split: "train", relatedGroupId: "shared-group" }),
  member({ recordId: "record-e", recordRevision: "r-e", split: "evaluation", relatedGroupId: "shared-group" }),
] }, "group-crosses-splits");
reject({ ...base, trainingProvenanceGroupIds: ["group-record-eval"] }, "training-provenance-overlap");
const fallbackTrain = member({ recordId: "fallback-train", recordRevision: "r-train", split: "train", relatedGroupId: null, sourceIdentity: "shared-source" });
const fallbackEval = member({ recordId: "fallback-eval", recordRevision: "r-eval", split: "evaluation", relatedGroupId: null, sourceIdentity: "shared-source" });
const fallbackInput = { ...base, members: [fallbackTrain, fallbackEval] };
equal(projectDatasetRelease(fallbackInput), { status: "rejected", reason: "group-crosses-splits" }, "shared fallback source rejects without descriptor");
equal(projectDatasetRelease({ ...fallbackInput, members: [fallbackTrain, { ...fallbackEval, sourceIdentity: "other-source" }] }).status,
  "ready", "distinct fallback sources allow split separation");
reject({ ...base, members: [member({ recordId: "record-r", recordRevision: "r1", split: "train", rights: {
  recordId: "some-other-record", recordRevision: "r1", purposes: ["training"],
} })] }, "rights-subject-mismatch");
const exactRightsMember = member({ recordId: "record-exact", recordRevision: "r2", split: "train", rights: {
  recordId: "record-exact", recordRevision: "r2", purposes: ["training"],
} });
const exactRightsInput = { ...base, members: [exactRightsMember] };
equal(projectDatasetRelease(exactRightsInput).status, "ready", "exact record revision rights accepted");
const staleRights = projectDatasetRelease({ ...exactRightsInput, members: [{ ...exactRightsMember,
  rights: { ...exactRightsMember.rights, recordRevision: "r1" },
}] });
equal(staleRights, { status: "rejected", reason: "rights-subject-mismatch" }, "stale rights revision rejects without descriptor");
reject({ ...base, members: [member({ recordId: "record-scope", recordRevision: "r-s", split: "train", scope: "scope-other" })] },
  "invalid-member");
reject({ ...base, members: [
  member({ recordId: "record-cross", recordRevision: "r-train", split: "train", relatedGroupId: "group-train" }),
  member({ recordId: "record-cross", recordRevision: "r-eval", split: "evaluation", relatedGroupId: "group-eval" }),
] }, "record-crosses-splits");
const sameRecordR1 = member({ recordId: "record-same", recordRevision: "r1", split: "train", relatedGroupId: "same-group" });
const sameRecordR2 = member({ recordId: "record-same", recordRevision: "r2", split: "train", relatedGroupId: "same-group" });
const sameRecordInput = { ...base, members: [sameRecordR1, sameRecordR2] };
const sameRecordReady = projectDatasetRelease(sameRecordInput);
equal(sameRecordReady.status, "ready", "same record revisions in the same split and group project");
if (sameRecordReady.status === "ready") equal(sameRecordReady.descriptor.members.map(item => item.recordRevision),
  ["r1", "r2"], "both exact record revisions are retained");
equal(projectDatasetRelease({ ...sameRecordInput, members: [sameRecordR1, { ...sameRecordR2, relatedGroupId: "other-group" }] }),
  { status: "rejected", reason: "record-crosses-splits" }, "same record revisions with different groups reject without descriptor");
reject({ ...base, members: [member({ recordId: "protected-answer", recordRevision: "r-secret", split: "train",
  protectedEvaluation: true, rights: { recordId: "protected-answer", recordRevision: "r-secret", purposes: ["training"] },
})] }, "protected-evaluation-in-train");
const sparseLineage: string[] = [];
sparseLineage.length = 1;
reject({ ...base, members: [member({ recordId: "sparse", recordRevision: "r-sparse", split: "train", lineageIds: sparseLineage })] },
  "invalid-member");
const sparseGroups: string[] = [];
sparseGroups.length = 1;
reject({ ...base, trainingProvenanceGroupIds: sparseGroups }, "invalid-metadata");

process.stdout.write(`PASS DatasetVersionContractCheck (${assertions} assertions; synthetic pure producer only; no IDs, digests, persistence, or training)\n`);
