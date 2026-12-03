import { createHash } from "node:crypto";
import { canonicalizeEx } from "json-canonicalize";
import {
  projectDatasetRelease,
  type DatasetReleaseDescriptor,
  type DatasetReleaseError,
  type DatasetReleaseInput,
  type DatasetSplit,
} from "./dataset-version.js";

export interface DatasetSplitIdentities {
  readonly membershipDigest: string;
  readonly version: string;
}

export interface DatasetReleaseIdentities {
  readonly releaseId: string;
  readonly splits: Readonly<Record<DatasetSplit, DatasetSplitIdentities>>;
}

export type DatasetIdentityResult =
  | { readonly status: "ready"; readonly identities: DatasetReleaseIdentities }
  | { readonly status: "rejected"; readonly reason: DatasetReleaseError | "invalid-digest-input" };

export interface DatasetReleasePreimageBytes {
  readonly release: Uint8Array;
  readonly membership: Readonly<Record<DatasetSplit, Uint8Array>>;
  readonly splitVersion: Readonly<Record<DatasetSplit, Uint8Array>>;
}

export type DatasetPreimageBytesResult =
  | { readonly status: "ready"; readonly bytes: DatasetReleasePreimageBytes }
  | { readonly status: "rejected"; readonly reason: DatasetReleaseError | "invalid-digest-input" };

const ALL_SPLITS: readonly DatasetSplit[] = ["train", "validation", "evaluation"];

class DigestInputError extends Error {}

function wellFormed(value: unknown, path: string): string | null {
  if (typeof value === "string") {
    for (let i = 0; i < value.length; i += 1) {
      const code = value.charCodeAt(i);
      if (code >= 0xd800 && code <= 0xdbff) {
        const next = value.charCodeAt(i + 1);
        if (!(next >= 0xdc00 && next <= 0xdfff)) return `lone-surrogate:${path}`;
        i += 1;
      } else if (code >= 0xdc00 && code <= 0xdfff) return `lone-surrogate:${path}`;
    }
    return null;
  }
  if (typeof value === "number") return Number.isFinite(value) ? null : `nonfinite:${path}`;
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      if (!Object.prototype.hasOwnProperty.call(value, i)) return `sparse-array:${path}`;
      const found = wellFormed(value[i], `${path}[${i}]`);
      if (found !== null) return found;
    }
    return null;
  }
  if (value !== null && typeof value === "object") {
    for (const key of Object.keys(value)) {
      const keyFound = wellFormed(key, `${path}.<key>`);
      if (keyFound !== null) return keyFound;
      const valueFound = wellFormed((value as Record<string, unknown>)[key], `${path}.${key}`);
      if (valueFound !== null) return valueFound;
    }
  }
  return null;
}

function canonicalJsonBytes(value: unknown): Uint8Array {
  const invalid = wellFormed(value, "$");
  if (invalid !== null) throw new DigestInputError(invalid);
  let text: string;
  try {
    text = canonicalizeEx(value, { strictUndefined: true });
  } catch (cause) {
    throw new DigestInputError(cause instanceof Error ? cause.message : String(cause));
  }
  return new TextEncoder().encode(text);
}

function sha256JcsDigest(bytes: Uint8Array): string {
  return `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
}

interface ComputedIdentities {
  readonly releaseId: string;
  readonly splits: Record<DatasetSplit, DatasetSplitIdentities>;
  readonly bytes: DatasetReleasePreimageBytes;
}

function computeIdentities(descriptor: DatasetReleaseDescriptor): ComputedIdentities {
  const releaseBytes = canonicalJsonBytes(descriptor);
  const releaseId = sha256JcsDigest(releaseBytes);
  const splits = {} as Record<DatasetSplit, DatasetSplitIdentities>;
  const membership = {} as Record<DatasetSplit, Uint8Array>;
  const splitVersion = {} as Record<DatasetSplit, Uint8Array>;
  for (const split of ALL_SPLITS) {
    const members = descriptor.members.filter(member => member.split === split);
    const membershipBytes = canonicalJsonBytes({ members, schema: "baobab-dataset-membership-v1", split });
    const versionBytes = canonicalJsonBytes({ releaseId, schema: "baobab-dataset-split-v1", split });
    membership[split] = membershipBytes;
    splitVersion[split] = versionBytes;
    splits[split] = { membershipDigest: sha256JcsDigest(membershipBytes), version: sha256JcsDigest(versionBytes) };
  }
  return { releaseId, splits, bytes: { release: releaseBytes, membership, splitVersion } };
}

function compute(input: DatasetReleaseInput):
  | { readonly status: "ready"; readonly computed: ComputedIdentities }
  | { readonly status: "rejected"; readonly reason: DatasetReleaseError | "invalid-digest-input" } {
  const projection = projectDatasetRelease(input);
  if (projection.status === "rejected") return projection;
  try {
    return { status: "ready", computed: computeIdentities(projection.descriptor) };
  } catch (cause) {
    if (cause instanceof DigestInputError) return { status: "rejected", reason: "invalid-digest-input" };
    throw cause;
  }
}

export function datasetReleaseIdentities(input: DatasetReleaseInput): DatasetIdentityResult {
  const result = compute(input);
  if (result.status === "rejected") return result;
  return { status: "ready", identities: { releaseId: result.computed.releaseId, splits: result.computed.splits } };
}

/** @internal Fixture-only seam: canonical preimage bytes for byte-exact assertions. Not part of the public identity API. */
export function datasetReleasePreimageBytes(input: DatasetReleaseInput): DatasetPreimageBytesResult {
  const result = compute(input);
  if (result.status === "rejected") return result;
  return { status: "ready", bytes: result.computed.bytes };
}
