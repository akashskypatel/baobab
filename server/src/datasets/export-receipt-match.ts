import { isDeepStrictEqual } from "node:util";
import type { ExportManifest } from "./export-manifest.js";

export interface ExportReceiptIdentity {
  readonly scope: string;
  readonly operationId: string;
  readonly intentFingerprint: string;
  readonly receiptRef: string;
  readonly objectVersionId: string;
}

export interface ObservedExportReceipt extends ExportReceiptIdentity {
  readonly manifest: ExportManifest;
  readonly digestProfile: "sha256-raw-v1";
  readonly digest: string;
  readonly byteLength: number;
}

export type ReceiptObservation =
  | { readonly status: "confirmed"; readonly receipt: ObservedExportReceipt }
  | { readonly status: "unresolved" | "absent" | "denied" | "unavailable" };

const identityKeys = ["scope", "operationId", "intentFingerprint", "receiptRef", "objectVersionId"] as const;
const manifestKeys = ["schema", "datasetId", "scope", "split", "releaseId", "splitVersion", "membershipDigest",
  "transformationRevision", "rendererRevision", "schemaRevision", "serializationRevision", "tokenizerRevision",
  "templateRevision", "rightsPolicyRevision", "members", "artifactDigest", "byteLength", "rowCount"] as const;
const nonempty = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0;
const digest = (value: unknown): value is string => typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
const identityDigest = (value: unknown): value is string => typeof value === "string" && /^sha256:[0-9a-f]{64}$/.test(value);
function exactKeys(value: unknown, keys: readonly string[]): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const own = Reflect.ownKeys(value);
  return own.length === keys.length && own.every(key => typeof key === "string" && keys.includes(key));
}
function dense(value: unknown): value is readonly unknown[] {
  if (!Array.isArray(value) || Reflect.ownKeys(value).length !== value.length + 1) return false;
  for (let i = 0; i < value.length; i += 1) if (!Object.prototype.hasOwnProperty.call(value, i)) return false;
  return true;
}
function validManifest(value: ExportManifest): boolean {
  if (!exactKeys(value, manifestKeys) || value.schema !== "baobab-export-manifest-v1" ||
      !["train", "validation", "evaluation"].includes(value.split) ||
      !identityDigest(value.releaseId) || !identityDigest(value.splitVersion) || !identityDigest(value.membershipDigest) ||
      ![value.datasetId, value.scope,
        value.transformationRevision, value.rendererRevision, value.schemaRevision, value.serializationRevision,
        value.rightsPolicyRevision].every(nonempty) ||
      !(value.tokenizerRevision === null || nonempty(value.tokenizerRevision)) ||
      !(value.templateRevision === null || nonempty(value.templateRevision)) ||
      typeof value.artifactDigest !== "string" || !/^sha256:[0-9a-f]{64}$/.test(value.artifactDigest) ||
      !Number.isSafeInteger(value.byteLength) || value.byteLength < 0 ||
      !Number.isSafeInteger(value.rowCount) || value.rowCount < 1 || !dense(value.members) || value.members.length === 0 ||
      value.rowCount !== value.members.length) return false;
  for (const member of value.members) {
    if (!exactKeys(member, ["recordId", "recordRevision", "lineageIds"]) || !nonempty(member.recordId) ||
        !nonempty(member.recordRevision) || !dense(member.lineageIds) || !member.lineageIds.every(nonempty)) return false;
  }
  return true;
}

/** Historical equality only. Authentication, settlement, publication and delivery are external. */
export function matchExportReceipt(input: {
  readonly expectedIdentity: ExportReceiptIdentity;
  readonly expectedManifest: ExportManifest;
  readonly observation: ReceiptObservation;
}): { readonly status: "match" | "no-match" } {
  if (!input || !exactKeys(input.expectedIdentity, identityKeys) ||
      !identityKeys.every(key => nonempty(input.expectedIdentity[key])) || !digest(input.expectedIdentity.intentFingerprint) ||
      !validManifest(input.expectedManifest) || input.expectedManifest.scope !== input.expectedIdentity.scope ||
      !input.observation || input.observation.status !== "confirmed" || !exactKeys(input.observation, ["status", "receipt"])) {
    return { status: "no-match" };
  }
  const receipt = input.observation.receipt;
  if (!exactKeys(receipt, [...identityKeys, "manifest", "digestProfile", "digest", "byteLength"]) ||
      !identityKeys.every(key => receipt[key] === input.expectedIdentity[key]) ||
      receipt.digestProfile !== "sha256-raw-v1" || !digest(receipt.digest) ||
      receipt.digest !== input.expectedManifest.artifactDigest.slice("sha256:".length) ||
      receipt.byteLength !== input.expectedManifest.byteLength || !validManifest(receipt.manifest) ||
      !isDeepStrictEqual(receipt.manifest, input.expectedManifest)) return { status: "no-match" };
  return { status: "match" };
}
