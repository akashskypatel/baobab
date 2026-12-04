/** Exact caller-supplied binding. Equality here is not proof of authority or tokenization. */
export interface SupervisedBoundary {
  readonly datasetId: string;
  readonly datasetVersion: string;
  readonly scope: string;
  readonly split: "train";
  readonly recordId: string;
  readonly sourceRevision: string;
  readonly outputRevision: string;
  readonly contextRevision: string;
  readonly tokenizerRevision: string;
  readonly templateRevision: string | null;
  readonly format: "baobab-training-v1";
}

export type SupervisedProjection =
  | { readonly status: "ready"; readonly example: {
      readonly datasetVersion: { readonly datasetId: string; readonly version: string };
      readonly method: "supervised";
      readonly sourceRevision: string;
      readonly chosen: { readonly revision: string; readonly contextRevision: string; readonly tokens: readonly string[] };
      readonly rejected: null;
      readonly tokenMask: { readonly tokenizer: string; readonly target: readonly boolean[] };
      readonly format: "baobab-training-v1";
    } }
  | { readonly status: "rejected"; readonly reason: "invalid-boundary" | "boundary-mismatch" | "invalid-tokens" | "invalid-mask" };

function validText(value: unknown, allowWhitespace = false): value is string {
  if (typeof value !== "string" || (allowWhitespace ? value.length === 0 : !value.trim())) return false;
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(++i);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return false;
    } else if (code >= 0xdc00 && code <= 0xdfff) return false;
  }
  return true;
}

function validBoundary(value: SupervisedBoundary): boolean {
  return !!value && [value.datasetId, value.datasetVersion, value.scope, value.recordId,
    value.sourceRevision, value.outputRevision, value.contextRevision, value.tokenizerRevision].every(value => validText(value)) &&
    (value.templateRevision === null || validText(value.templateRevision)) &&
    value.split === "train" && value.format === "baobab-training-v1";
}

/** Pure consistency projection; callers own verification, admission and tokenization. */
export function projectSupervisedExample(input: {
  readonly expected: SupervisedBoundary;
  readonly boundary: SupervisedBoundary;
  readonly tokens: readonly string[];
  readonly targetMask: readonly boolean[];
}): SupervisedProjection {
  if (!input || !validBoundary(input.expected) || !validBoundary(input.boundary)) {
    return { status: "rejected", reason: "invalid-boundary" };
  }
  const keys: readonly (keyof SupervisedBoundary)[] = ["datasetId", "datasetVersion", "scope", "split", "recordId",
    "sourceRevision", "outputRevision", "contextRevision", "tokenizerRevision", "templateRevision", "format"];
  if (keys.some(key => input.expected[key] !== input.boundary[key])) {
    return { status: "rejected", reason: "boundary-mismatch" };
  }
  if (!Array.isArray(input.tokens) || input.tokens.length === 0) return { status: "rejected", reason: "invalid-tokens" };
  for (let i = 0; i < input.tokens.length; i += 1) {
    if (!Object.prototype.hasOwnProperty.call(input.tokens, i) || !validText(input.tokens[i], true)) {
      return { status: "rejected", reason: "invalid-tokens" };
    }
  }
  if (!Array.isArray(input.targetMask) || input.targetMask.length !== input.tokens.length) {
    return { status: "rejected", reason: "invalid-mask" };
  }
  for (let i = 0; i < input.targetMask.length; i += 1) {
    if (!Object.prototype.hasOwnProperty.call(input.targetMask, i) || typeof input.targetMask[i] !== "boolean") {
      return { status: "rejected", reason: "invalid-mask" };
    }
  }
  if (!input.targetMask.some(Boolean)) return { status: "rejected", reason: "invalid-mask" };
  const b = input.boundary;
  return { status: "ready", example: {
    datasetVersion: { datasetId: b.datasetId, version: b.datasetVersion }, method: "supervised",
    sourceRevision: b.sourceRevision, chosen: { revision: b.outputRevision, contextRevision: b.contextRevision, tokens: [...input.tokens] },
    rejected: null, tokenMask: { tokenizer: b.tokenizerRevision, target: [...input.targetMask] }, format: b.format,
  } };
}
