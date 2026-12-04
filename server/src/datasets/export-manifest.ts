import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { datasetReleaseIdentities } from "./dataset-digest.js";
import { projectDatasetRelease, type DatasetReleaseInput, type DatasetSplit } from "./dataset-version.js";

/** Row identities are out-of-band; payload contents and authority are not verified here. */
export interface ExportRow {
  readonly recordId: string;
  readonly recordRevision: string;
  readonly jsonObject: string;
}

export interface ExportManifest {
  readonly schema: "baobab-export-manifest-v1";
  readonly datasetId: string;
  readonly scope: string;
  readonly split: DatasetSplit;
  readonly releaseId: string;
  readonly splitVersion: string;
  readonly membershipDigest: string;
  readonly transformationRevision: string;
  readonly rendererRevision: string;
  readonly schemaRevision: string;
  readonly serializationRevision: string;
  readonly tokenizerRevision: string | null;
  readonly templateRevision: string | null;
  readonly rightsPolicyRevision: string;
  readonly members: readonly { readonly recordId: string; readonly recordRevision: string; readonly lineageIds: readonly string[] }[];
  readonly artifactDigest: string;
  readonly byteLength: number;
  readonly rowCount: number;
}

export type ExportAssembly =
  | { readonly status: "ready"; readonly bytes: Uint8Array; readonly manifest: ExportManifest }
  | { readonly status: "rejected"; readonly reason: "invalid-input" | "invalid-release" | "empty-split" | "invalid-rows" | "stale-manifest" };

function validUnicode(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(++i);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return false;
    } else if (code >= 0xdc00 && code <= 0xdfff) return false;
  }
  return true;
}

function validJsonValue(value: unknown): boolean {
  if (typeof value === "string") return validUnicode(value);
  if (Array.isArray(value)) return value.every(validJsonValue);
  if (value !== null && typeof value === "object") {
    return Object.entries(value).every(([key, item]) => validUnicode(key) && validJsonValue(item));
  }
  return typeof value !== "number" || Number.isFinite(value);
}

function validObjectLine(line: unknown): line is string {
  if (typeof line !== "string" || line.length === 0 || /[\r\n]/.test(line) || !validUnicode(line)) return false;
  try {
    const parsed: unknown = JSON.parse(line);
    return parsed !== null && typeof parsed === "object" && !Array.isArray(parsed) && validJsonValue(parsed);
  } catch {
    return false;
  }
}

/** Pure byte assembly and historical equality only; never an authorization decision. */
export function assembleExport(input: {
  readonly datasetId: string;
  readonly release: DatasetReleaseInput;
  readonly split: DatasetSplit;
  readonly rows: readonly ExportRow[];
  readonly previousManifest?: ExportManifest;
}): ExportAssembly {
  if (!input || typeof input.datasetId !== "string" || !input.datasetId.trim() ||
      !validUnicode(input.datasetId) || !["train", "validation", "evaluation"].includes(input.split) ||
      !Array.isArray(input.rows)) return { status: "rejected", reason: "invalid-input" };
  const projected = projectDatasetRelease(input.release);
  if (projected.status !== "ready") return { status: "rejected", reason: "invalid-release" };
  const identities = datasetReleaseIdentities(input.release);
  if (identities.status !== "ready") return { status: "rejected", reason: "invalid-release" };
  const selected = projected.descriptor.members.filter(member => member.split === input.split);
  if (selected.length === 0) return { status: "rejected", reason: "empty-split" };
  const rows = new Map<string, Map<string, string>>();
  for (const row of input.rows) {
    if (!row || typeof row.recordId !== "string" || typeof row.recordRevision !== "string" || !validObjectLine(row.jsonObject)) {
      return { status: "rejected", reason: "invalid-rows" };
    }
    const revisions = rows.get(row.recordId) ?? new Map<string, string>();
    if (revisions.has(row.recordRevision)) return { status: "rejected", reason: "invalid-rows" };
    revisions.set(row.recordRevision, row.jsonObject);
    rows.set(row.recordId, revisions);
  }
  if (input.rows.length !== selected.length) return { status: "rejected", reason: "invalid-rows" };
  const lines: string[] = [];
  for (const member of selected) {
    const line = rows.get(member.recordId)?.get(member.recordRevision);
    if (line === undefined) return { status: "rejected", reason: "invalid-rows" };
    lines.push(line);
  }
  const bytes = new TextEncoder().encode(`${lines.join("\n")}\n`);
  const d = projected.descriptor;
  const splitIdentity = identities.identities.splits[input.split];
  const manifest: ExportManifest = {
    schema: "baobab-export-manifest-v1", datasetId: input.datasetId, scope: d.scope, split: input.split,
    releaseId: identities.identities.releaseId, splitVersion: splitIdentity.version,
    membershipDigest: splitIdentity.membershipDigest, transformationRevision: d.transformationRevision,
    rendererRevision: d.rendererRevision, schemaRevision: d.schemaRevision, serializationRevision: d.serializationRevision,
    tokenizerRevision: d.tokenizerRevision, templateRevision: d.templateRevision, rightsPolicyRevision: d.rightsPolicyRevision,
    members: selected.map(({ recordId, recordRevision, lineageIds }) => ({ recordId, recordRevision, lineageIds })),
    artifactDigest: `sha256:${createHash("sha256").update(bytes).digest("hex")}`, byteLength: bytes.length, rowCount: lines.length,
  };
  if (input.previousManifest !== undefined && !isDeepStrictEqual(input.previousManifest, manifest)) {
    return { status: "rejected", reason: "stale-manifest" };
  }
  return { status: "ready", bytes, manifest };
}
