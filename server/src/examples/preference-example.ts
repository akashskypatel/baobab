/** Caller-supplied identity equality is not proof of admission or tokenization. */
export interface PreferenceBoundary {
  readonly datasetId: string;
  readonly datasetVersion: string;
  readonly scope: string;
  readonly split: "train";
  readonly recordId: string;
  readonly sourceRevision: string;
  readonly contextRevision: string;
  readonly chosenRevision: string;
  readonly rejectedRevision: string;
  readonly tokenizerRevision: string;
  readonly templateRevision: string | null;
  readonly format: "baobab-training-v1";
}

export interface PreferenceBranch {
  readonly scope: string;
  readonly recordId: string;
  readonly contextRevision: string;
  readonly revision: string;
  readonly tokenizerRevision: string;
  readonly templateRevision: string | null;
  readonly format: "baobab-training-v1";
  readonly completion: "complete" | "incomplete";
  readonly tokens: readonly string[];
}

export type PreferenceProjection =
  | { readonly status: "ready"; readonly example: {
      readonly datasetVersion: { readonly datasetId: string; readonly version: string };
      readonly method: "preference";
      readonly sourceRevision: string;
      readonly chosen: { readonly revision: string; readonly contextRevision: string; readonly tokens: readonly string[] };
      readonly rejected: { readonly revision: string; readonly contextRevision: string; readonly tokens: readonly string[] };
      readonly format: "baobab-training-v1";
    } }
  | { readonly status: "rejected"; readonly reason: "invalid-boundary" | "boundary-mismatch" | "invalid-branch" | "comparison-unavailable" };

function validText(value: unknown, token = false): value is string {
  if (typeof value !== "string" || (token ? value.length === 0 : !value.trim())) return false;
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(++i);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return false;
    } else if (code >= 0xdc00 && code <= 0xdfff) return false;
  }
  return true;
}

function validBoundary(value: PreferenceBoundary): boolean {
  return !!value && [value.datasetId, value.datasetVersion, value.scope, value.recordId, value.sourceRevision,
    value.contextRevision, value.chosenRevision, value.rejectedRevision, value.tokenizerRevision].every(item => validText(item)) &&
    value.chosenRevision !== value.rejectedRevision &&
    (value.templateRevision === null || validText(value.templateRevision)) &&
    value.split === "train" && value.format === "baobab-training-v1";
}

function validBranch(branch: PreferenceBranch, b: PreferenceBoundary, revision: string): boolean {
  if (!branch || branch.scope !== b.scope || branch.recordId !== b.recordId || branch.contextRevision !== b.contextRevision ||
      branch.revision !== revision || branch.tokenizerRevision !== b.tokenizerRevision ||
      branch.templateRevision !== b.templateRevision || branch.format !== b.format || branch.completion !== "complete" ||
      !Array.isArray(branch.tokens) || branch.tokens.length === 0) return false;
  for (let i = 0; i < branch.tokens.length; i += 1) {
    if (!Object.prototype.hasOwnProperty.call(branch.tokens, i) || !validText(branch.tokens[i], true)) return false;
  }
  return true;
}

/** Caller must independently verify facts, rights, tokenizer and current admission. */
export function projectPreferenceExample(input: {
  readonly expected: PreferenceBoundary;
  readonly boundary: PreferenceBoundary;
  readonly chosen: PreferenceBranch;
  readonly rejected: PreferenceBranch;
  readonly comparison: { readonly comparable: true; readonly chosenPreferred: true; readonly conflict: "clear" };
}): PreferenceProjection {
  if (!input || !validBoundary(input.expected) || !validBoundary(input.boundary)) return { status: "rejected", reason: "invalid-boundary" };
  const keys: readonly (keyof PreferenceBoundary)[] = ["datasetId", "datasetVersion", "scope", "split", "recordId",
    "sourceRevision", "contextRevision", "chosenRevision", "rejectedRevision", "tokenizerRevision", "templateRevision", "format"];
  if (keys.some(key => input.expected[key] !== input.boundary[key])) return { status: "rejected", reason: "boundary-mismatch" };
  if (!validBranch(input.chosen, input.boundary, input.boundary.chosenRevision) ||
      !validBranch(input.rejected, input.boundary, input.boundary.rejectedRevision)) return { status: "rejected", reason: "invalid-branch" };
  if (!input.comparison || input.comparison.comparable !== true || input.comparison.chosenPreferred !== true ||
      input.comparison.conflict !== "clear") return { status: "rejected", reason: "comparison-unavailable" };
  const b = input.boundary;
  return { status: "ready", example: {
    datasetVersion: { datasetId: b.datasetId, version: b.datasetVersion }, method: "preference", sourceRevision: b.sourceRevision,
    chosen: { revision: input.chosen.revision, contextRevision: input.chosen.contextRevision, tokens: [...input.chosen.tokens] },
    rejected: { revision: input.rejected.revision, contextRevision: input.rejected.contextRevision, tokens: [...input.rejected.tokens] },
    format: b.format,
  } };
}
