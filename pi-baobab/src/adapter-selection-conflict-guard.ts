/** Checks only ambiguity among caller-supplied eligible candidates; it does not authorize or select adapters. */
export type AdapterSelectionConflict =
  | { status: 'invalid-input' }
  | { status: 'no-candidates' }
  | { status: 'explicit-selection-required' }
  | { status: 'selection-not-candidate' }
  | { status: 'candidate-unambiguous'; candidateId: string }
  | { status: 'explicit-choice'; candidateId: string };

const nonblank = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0;
const validIds = (value: unknown): value is string[] => {
  if (!Array.isArray(value)) return false;
  const seen = new Set<string>();
  for (let index = 0; index < value.length; index++) {
    const id: unknown = Object.hasOwn(value, index) ? value[index] : undefined;
    if (!nonblank(id) || seen.has(id)) return false;
    seen.add(id);
  }
  return true;
};

export function resolveAdapterSelectionConflict(input: {
  candidateIds: unknown;
  explicitChoice?: unknown;
}): AdapterSelectionConflict {
  if (!validIds(input.candidateIds) ||
      (input.explicitChoice !== undefined && !nonblank(input.explicitChoice))) return { status: 'invalid-input' };
  if (input.explicitChoice !== undefined) {
    return input.candidateIds.includes(input.explicitChoice)
      ? { status: 'explicit-choice', candidateId: input.explicitChoice }
      : { status: 'selection-not-candidate' };
  }
  if (input.candidateIds.length === 0) return { status: 'no-candidates' };
  return input.candidateIds.length === 1
    ? { status: 'candidate-unambiguous', candidateId: input.candidateIds[0] }
    : { status: 'explicit-selection-required' };
}
