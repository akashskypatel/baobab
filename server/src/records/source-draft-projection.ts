export interface SourceBinding {
  readonly scope: string;
  readonly recordId: string;
  readonly sourceIdentity: string;
  readonly sourceRevision: string;
}

export interface ObjectVersion {
  readonly versionId: string;
  readonly digestProfile: "sha256-raw-v1";
  readonly digest: string;
  readonly byteLength: number;
}

export interface SourceDraft extends SourceBinding {
  readonly kind: "project-file-extract";
  readonly lineageGroupId: string;
  readonly sourceRefs: readonly string[];
  readonly lineageIds: readonly string[];
  readonly source: ObjectVersion;
  readonly extract: ObjectVersion;
  readonly extractionRevision: string;
  readonly redactionRevision: string;
  readonly redactionStatus: "clear" | "redacted";
}

export type SourceDraftProjection =
  | { readonly status: "ready"; readonly draft: SourceDraft }
  | { readonly status: "rejected"; readonly reason: "invalid-binding" | "binding-mismatch" | "invalid-draft" };

function text(value: unknown): value is string {
  if (typeof value !== "string" || !value.trim()) return false;
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(++i);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return false;
    } else if (code >= 0xdc00 && code <= 0xdfff) return false;
  }
  return true;
}

function exactKeys(value: unknown, keys: readonly string[]): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const actual = Reflect.ownKeys(value);
  return actual.length === keys.length && actual.every(key => typeof key === "string" && keys.includes(key));
}

function refs(value: unknown): value is readonly string[] {
  if (!Array.isArray(value) || value.length === 0 || Reflect.ownKeys(value).length !== value.length + 1) return false;
  const seen = new Set<string>();
  for (let i = 0; i < value.length; i += 1) {
    if (!Object.prototype.hasOwnProperty.call(value, i) || !text(value[i]) || seen.has(value[i])) return false;
    seen.add(value[i]);
  }
  return true;
}

function version(value: ObjectVersion): boolean {
  return exactKeys(value, ["versionId", "digestProfile", "digest", "byteLength"]) && text(value.versionId) &&
    value.digestProfile === "sha256-raw-v1" && typeof value.digest === "string" && /^[0-9a-f]{64}$/.test(value.digest) &&
    Number.isSafeInteger(value.byteLength) && value.byteLength >= 0;
}

/** Metadata consistency only: no seal, content, rights, minimization or approval is established. */
export function projectSourceDraft(input: { readonly expected: SourceBinding; readonly candidate: SourceDraft }): SourceDraftProjection {
  const bindingKeys = ["scope", "recordId", "sourceIdentity", "sourceRevision"] as const;
  if (!input || !exactKeys(input.expected, bindingKeys) || !bindingKeys.every(key => text(input.expected[key]))) {
    return { status: "rejected", reason: "invalid-binding" };
  }
  const draftKeys = [...bindingKeys, "kind", "lineageGroupId", "sourceRefs", "lineageIds", "source", "extract",
    "extractionRevision", "redactionRevision", "redactionStatus"];
  const d = input.candidate;
  if (!exactKeys(d, draftKeys) || !bindingKeys.every(key => text(d[key])) || d.kind !== "project-file-extract" ||
      !text(d.lineageGroupId) || !refs(d.sourceRefs) || !refs(d.lineageIds) || !d.lineageIds.includes(d.sourceIdentity) ||
      !version(d.source) || !version(d.extract) || d.source.versionId === d.extract.versionId ||
      !text(d.extractionRevision) || !text(d.redactionRevision) || !["clear", "redacted"].includes(d.redactionStatus)) {
    return { status: "rejected", reason: "invalid-draft" };
  }
  if (bindingKeys.some(key => input.expected[key] !== d[key])) return { status: "rejected", reason: "binding-mismatch" };
  return { status: "ready", draft: {
    scope: d.scope, recordId: d.recordId, sourceIdentity: d.sourceIdentity, sourceRevision: d.sourceRevision,
    kind: d.kind, lineageGroupId: d.lineageGroupId, sourceRefs: Array.from({ length: d.sourceRefs.length }, (_, i) => d.sourceRefs[i]),
    lineageIds: Array.from({ length: d.lineageIds.length }, (_, i) => d.lineageIds[i]),
    source: { versionId: d.source.versionId, digestProfile: d.source.digestProfile, digest: d.source.digest, byteLength: d.source.byteLength },
    extract: { versionId: d.extract.versionId, digestProfile: d.extract.digestProfile, digest: d.extract.digest, byteLength: d.extract.byteLength },
    extractionRevision: d.extractionRevision, redactionRevision: d.redactionRevision, redactionStatus: d.redactionStatus,
  } };
}
