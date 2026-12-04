import assert from "node:assert/strict";
import { projectSourceDraft, type SourceBinding, type SourceDraft } from "../src/records/source-draft-projection.js";

const expected: SourceBinding = { scope: "scope-a", recordId: "record-a", sourceIdentity: "lineage-a", sourceRevision: "source-r1" };
const candidate: SourceDraft = { ...expected, kind: "project-file-extract", lineageGroupId: "group-a",
  sourceRefs: ["project-a", "file-a"], lineageIds: ["lineage-a"],
  source: { versionId: "source-v1", digestProfile: "sha256-raw-v1", digest: "a".repeat(64), byteLength: 12 },
  extract: { versionId: "extract-v1", digestProfile: "sha256-raw-v1", digest: "a".repeat(64), byteLength: 12 },
  extractionRevision: "extract-r1", redactionRevision: "redact-r1", redactionStatus: "clear" };
assert.deepEqual(projectSourceDraft({ expected, candidate }), { status: "ready", draft: candidate }, "equal digest permits distinct versions");
for (const binding of [{ ...expected, scope: "other" }, { ...expected, sourceRevision: "stale" },
  { ...expected, recordId: "other" }, { ...expected, sourceIdentity: "other" }]) {
  assert.deepEqual(projectSourceDraft({ expected: binding, candidate }), { status: "rejected", reason: "binding-mismatch" });
}
const extra = { ...candidate, rawPayload: "must not pass" };
const invalid: SourceDraft[] = [extra, { ...candidate, kind: "other" as "project-file-extract" },
  { ...candidate, redactionStatus: "withheld" as "clear" }, { ...candidate, lineageIds: [] },
  { ...candidate, lineageIds: ["other"] }, { ...candidate, sourceRefs: [] },
  { ...candidate, extractionRevision: "" }, { ...candidate, redactionRevision: "" },
  { ...candidate, extract: { ...candidate.extract, versionId: candidate.source.versionId } },
  { ...candidate, extract: { ...candidate.extract, digest: "bad" } },
  { ...candidate, source: { ...candidate.source, byteLength: -1 } },
  { ...candidate, source: { ...candidate.source, byteLength: 0.5 } },
  { ...candidate, sourceRefs: ["same", "same"] }, { ...candidate, lineageIds: Array(1) as string[] }];
const extraRefs = ["project-a", "file-a"] as string[] & { extra?: string };
extraRefs.extra = "unvalidated";
const iteratorRefs = ["project-a", "file-a"];
Object.defineProperty(iteratorRefs, Symbol.iterator, { value: function* () { yield "unvalidated"; } });
invalid.push({ ...candidate, sourceRefs: extraRefs }, { ...candidate, sourceRefs: iteratorRefs });
for (const value of invalid) assert.deepEqual(projectSourceDraft({ expected, candidate: value }), { status: "rejected", reason: "invalid-draft" });
console.log("PASS SourceDraftProjectionCheck");
