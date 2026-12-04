/** Local acceptance input only; it is not EvaluationDecision v1 or authorization. */
export interface EvaluationMetric {
  id: string;
  status: 'measured' | 'failed' | 'missing';
  value: number | null;
  unit: string;
  comparisonKey: string;
}

export interface RequiredMetric {
  id: string;
  unit: string;
  role: 'primary' | 'regression-guard';
  threshold: number;
  /** Explicit policy direction. Absent means 'higher-is-better' for existing callers; 'lower-is-better' must be declared and is never inferred from metric id, name, or unit. */
  direction?: 'higher-is-better' | 'lower-is-better';
}

export type EvaluationGateResult =
  | { status: 'blocked'; reasons: string[] }
  | { status: 'review-required'; differences: Array<{ id: string; value: number; unit: string }> };

/** Fails closed on incomplete/incomparable metrics. All evidence/configuration is caller-trusted input. Threshold checks use the criterion's declared direction; reported differences stay raw candidate-minus-baseline with units. */
export function evaluateAcceptanceGate(input: {
  required: RequiredMetric[];
  candidate: EvaluationMetric[];
  baseline: EvaluationMetric[];
}): EvaluationGateResult {
  const reasons: string[] = [];
  const differences: Array<{ id: string; value: number; unit: string }> = [];
  if (!input.required.length) return { status: 'blocked', reasons: ['criteria:empty'] };
  const unique = <T extends { id: string }>(values: T[], label: string): Map<string, T> => {
    const result = new Map<string, T>();
    for (const value of values) {
      if (!value.id.trim() || result.has(value.id)) reasons.push(`${label}:duplicate-or-empty-id`);
      else result.set(value.id, value);
    }
    return result;
  };
  const candidate = unique(input.candidate, 'candidate');
  const baseline = unique(input.baseline, 'baseline');
  unique(input.required, 'criteria');
  if (reasons.length) return { status: 'blocked', reasons };
  if (!input.required.some((criterion) => criterion.role === 'primary')) {
    return { status: 'blocked', reasons: ['criteria:primary-required'] };
  }

  for (const criterion of input.required) {
    const declaredDirection = criterion.direction === undefined ? 'higher-is-better' : criterion.direction;
    if (declaredDirection !== 'higher-is-better' && declaredDirection !== 'lower-is-better') {
      reasons.push(`${criterion.id}:invalid-direction`);
      continue;
    }
    const current = candidate.get(criterion.id);
    const prior = baseline.get(criterion.id);
    if (!current || !prior || current.status === 'missing' || prior.status === 'missing') {
      reasons.push(`${criterion.id}:missing`);
      continue;
    }
    if (current.status === 'failed' || prior.status === 'failed') {
      reasons.push(`${criterion.id}:failed`);
      continue;
    }
    if (!criterion.unit.trim() || !current.unit.trim() || !prior.unit.trim() ||
        !current.comparisonKey.trim() || current.status !== 'measured' || prior.status !== 'measured' ||
        current.value === null || prior.value === null || !Number.isFinite(current.value) ||
        !Number.isFinite(prior.value) || current.unit !== criterion.unit || prior.unit !== criterion.unit ||
        current.comparisonKey !== prior.comparisonKey ||
        !Number.isFinite(criterion.threshold) || criterion.threshold < 0 ||
        (criterion.role !== 'primary' && criterion.role !== 'regression-guard') ||
        (criterion.unit === 'percent' && (current.value < 0 || current.value > 100 || prior.value < 0 || prior.value > 100))) {
      reasons.push(`${criterion.id}:incomparable`);
      continue;
    }
    const difference = current.value - prior.value;
    if (!Number.isFinite(difference)) {
      reasons.push(`${criterion.id}:incomparable`);
      continue;
    }
    const oriented = declaredDirection === 'lower-is-better' ? -difference : difference;
    differences.push({ id: criterion.id, value: difference, unit: criterion.unit === 'percent' ? 'percentage_point' : criterion.unit });
    if (criterion.role === 'primary' && oriented < criterion.threshold) reasons.push(`${criterion.id}:below-threshold`);
    if (criterion.role === 'regression-guard' && oriented < -criterion.threshold) reasons.push(`${criterion.id}:regression`);
  }
  return reasons.length ? { status: 'blocked', reasons } : { status: 'review-required', differences };
}
