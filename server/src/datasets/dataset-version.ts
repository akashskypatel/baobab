export type DatasetSplit = "train" | "validation" | "evaluation";
export type DatasetPurpose = "training" | "validation" | "evaluation" | "teacher-example";

export interface DatasetMemberInput {
  readonly scope: string;
  readonly recordId: string;
  readonly recordRevision: string;
  readonly relatedGroupId?: string | null;
  readonly sourceIdentity?: string | null;
  readonly split: DatasetSplit;
  readonly lineageIds: readonly string[];
  readonly rights: {
    readonly recordId: string;
    readonly recordRevision: string;
    readonly purposes: readonly DatasetPurpose[];
  };
  /** Caller-supplied trusted source classification; never inferred from purpose rights. */
  readonly protectedEvaluation: boolean;
  /** Synthetic caller-supplied current disposition; not persisted in the immutable descriptor. */
  readonly currentDisposition: "approved" | "unapproved" | "withdrawn";
}

export interface DatasetReleaseInput {
  readonly scope: string;
  readonly transformationRevision: string;
  readonly rendererRevision: string;
  readonly schemaRevision: string;
  readonly serializationRevision: string;
  readonly tokenizerRevision: string | null;
  readonly templateRevision: string | null;
  readonly rightsPolicyRevision: string;
  readonly members: readonly DatasetMemberInput[];
  /** Groups in the candidate's actual immutable training provenance, including prior releases. */
  readonly trainingProvenanceGroupIds: readonly string[];
}

export interface DatasetReleaseDescriptor {
  readonly schema: "baobab-dataset-release-v1";
  readonly scope: string;
  readonly transformationRevision: string;
  readonly rendererRevision: string;
  readonly schemaRevision: string;
  readonly serializationRevision: string;
  readonly tokenizerRevision: string | null;
  readonly templateRevision: string | null;
  readonly rightsPolicyRevision: string;
  readonly members: readonly {
    readonly recordId: string;
    readonly recordRevision: string;
    readonly protectedEvaluation: boolean;
    readonly resolvedRelatedGroupId: string;
    readonly split: DatasetSplit;
    readonly lineageIds: readonly string[];
    readonly rights: {
      readonly recordId: string;
      readonly recordRevision: string;
      readonly purposes: readonly DatasetPurpose[];
    };
  }[];
}

export type DatasetReleaseError =
  | "invalid-metadata"
  | "empty-membership"
  | "invalid-member"
  | "unknown-lineage"
  | "duplicate-record-revision"
  | "record-crosses-splits"
  | "duplicate-lineage"
  | "duplicate-purpose"
  | "rights-subject-mismatch"
  | "purpose-not-authorized"
  | "protected-evaluation-in-train"
  | "source-unapproved"
  | "source-withdrawn"
  | "group-crosses-splits"
  | "training-provenance-overlap";

export type DatasetReleaseProjection =
  | { readonly status: "ready"; readonly descriptor: DatasetReleaseDescriptor }
  | { readonly status: "rejected"; readonly reason: DatasetReleaseError };

function validText(value: unknown): value is string {
  if (typeof value !== "string" || value.trim().length === 0) return false;
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(i + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return false;
      i += 1;
    } else if (code >= 0xdc00 && code <= 0xdfff) return false;
  }
  return true;
}

function compareUtf8(left: string, right: string): number {
  const a = new TextEncoder().encode(left);
  const b = new TextEncoder().encode(right);
  for (let i = 0; i < Math.min(a.length, b.length); i += 1) {
    if (a[i] !== b[i]) return a[i] - b[i];
  }
  return a.length - b.length;
}

function duplicate(values: readonly string[]): boolean {
  return new Set(values).size !== values.length;
}

function denseArray(value: unknown): value is readonly unknown[] {
  if (!Array.isArray(value)) return false;
  for (let index = 0; index < value.length; index += 1) {
    if (!Object.prototype.hasOwnProperty.call(value, index)) return false;
  }
  return true;
}

function requiredPurpose(split: DatasetSplit): DatasetPurpose {
  return split === "train" ? "training" : split;
}

export function projectDatasetRelease(input: DatasetReleaseInput): DatasetReleaseProjection {
  if (input === null || typeof input !== "object") return { status: "rejected", reason: "invalid-metadata" };
  const metadata = [input.scope, input.transformationRevision, input.rendererRevision, input.schemaRevision,
    input.serializationRevision, input.rightsPolicyRevision];
  if (metadata.some(value => !validText(value)) ||
      (input.tokenizerRevision !== null && !validText(input.tokenizerRevision)) ||
      (input.templateRevision !== null && !validText(input.templateRevision)) ||
      !denseArray(input.members) || !denseArray(input.trainingProvenanceGroupIds) ||
      input.trainingProvenanceGroupIds.some(value => !validText(value)) ||
      duplicate(input.trainingProvenanceGroupIds)) return { status: "rejected", reason: "invalid-metadata" };
  if (input.members.length === 0) return { status: "rejected", reason: "empty-membership" };

  const seenRecords = new Map<string, Set<string>>();
  const recordAssignments = new Map<string, { split: DatasetSplit; group: string }>();
  const groupSplits = new Map<string, DatasetSplit>();
  const trainingGroups = new Set(input.trainingProvenanceGroupIds);
  const projected: DatasetReleaseDescriptor["members"][number][] = [];

  for (const candidate of input.members) {
    if (candidate === null || typeof candidate !== "object") return { status: "rejected", reason: "invalid-member" };
    const member = candidate;
    if (!validText(member.scope) || member.scope !== input.scope ||
        !validText(member.recordId) || !validText(member.recordRevision) ||
        !["train", "validation", "evaluation"].includes(member.split) ||
        !denseArray(member.lineageIds) || !denseArray(member.rights?.purposes) ||
        typeof member.protectedEvaluation !== "boolean" ||
        !["approved", "unapproved", "withdrawn"].includes(member.currentDisposition)) {
      return { status: "rejected", reason: "invalid-member" };
    }
    const group = member.relatedGroupId ?? member.sourceIdentity;
    if (!validText(group)) return { status: "rejected", reason: "unknown-lineage" };
    if (member.lineageIds.some(id => !validText(id))) return { status: "rejected", reason: "unknown-lineage" };
    if (duplicate(member.lineageIds)) return { status: "rejected", reason: "duplicate-lineage" };
    if (!member.rights || member.rights.recordId !== member.recordId ||
        member.rights.recordRevision !== member.recordRevision) {
      return { status: "rejected", reason: "rights-subject-mismatch" };
    }
    if (member.rights.purposes.some(purpose => !["training", "validation", "evaluation", "teacher-example"].includes(purpose))) {
      return { status: "rejected", reason: "invalid-member" };
    }
    if (duplicate(member.rights.purposes)) return { status: "rejected", reason: "duplicate-purpose" };
    if (!member.rights.purposes.includes(requiredPurpose(member.split))) {
      return { status: "rejected", reason: "purpose-not-authorized" };
    }
    if (member.protectedEvaluation && member.split === "train") {
      return { status: "rejected", reason: "protected-evaluation-in-train" };
    }
    if (member.currentDisposition === "withdrawn") return { status: "rejected", reason: "source-withdrawn" };
    if (member.currentDisposition !== "approved") return { status: "rejected", reason: "source-unapproved" };

    const revisions = seenRecords.get(member.recordId) ?? new Set<string>();
    if (revisions.has(member.recordRevision)) return { status: "rejected", reason: "duplicate-record-revision" };
    const priorAssignment = recordAssignments.get(member.recordId);
    if (priorAssignment && (priorAssignment.split !== member.split || priorAssignment.group !== group)) {
      return { status: "rejected", reason: "record-crosses-splits" };
    }
    revisions.add(member.recordRevision);
    seenRecords.set(member.recordId, revisions);
    recordAssignments.set(member.recordId, { split: member.split, group });

    const assignedSplit = groupSplits.get(group);
    if (assignedSplit !== undefined && assignedSplit !== member.split) {
      return { status: "rejected", reason: "group-crosses-splits" };
    }
    groupSplits.set(group, member.split);
    if (member.split !== "train" && trainingGroups.has(group)) {
      return { status: "rejected", reason: "training-provenance-overlap" };
    }

    projected.push({
      recordId: member.recordId,
      recordRevision: member.recordRevision,
      protectedEvaluation: member.protectedEvaluation,
      resolvedRelatedGroupId: group,
      split: member.split,
      lineageIds: [...member.lineageIds].sort(compareUtf8),
      rights: {
        recordId: member.rights.recordId,
        recordRevision: member.rights.recordRevision,
        purposes: [...member.rights.purposes].sort(compareUtf8),
      },
    });
  }

  projected.sort((a, b) => compareUtf8(a.recordId, b.recordId) ||
    compareUtf8(a.recordRevision, b.recordRevision) || compareUtf8(a.resolvedRelatedGroupId, b.resolvedRelatedGroupId));
  return {
    status: "ready",
    descriptor: {
      schema: "baobab-dataset-release-v1",
      scope: input.scope,
      transformationRevision: input.transformationRevision,
      rendererRevision: input.rendererRevision,
      schemaRevision: input.schemaRevision,
      serializationRevision: input.serializationRevision,
      tokenizerRevision: input.tokenizerRevision,
      templateRevision: input.templateRevision,
      rightsPolicyRevision: input.rightsPolicyRevision,
      members: projected,
    },
  };
}
