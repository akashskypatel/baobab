import { compareFixtureRecords, type FixtureRecord } from './benchmark-comparison-proposal.ts';

/** Synthetic policy only: this is not production approval or Measurement v1. */
export type FixturePolicy = Readonly<{
  id: 'fixture:policy'; revision: 'fixture:revision-1';
  baselineRef: string; candidateRef: string;
  metric: 'capability_score' | 'output_throughput';
  target: 'candidate_value' | 'delta';
  unit: 'percent' | 'percentage_point' | 'tokens/s';
  lower: number; upper: number;
}>;

export function evaluateFixturePolicy(baseline: unknown, candidate: unknown, policy: unknown):
  { status: 'pass' | 'fail' } | { status: 'unavailable'; reason: string } {
  const comparison = compareFixtureRecords(baseline, candidate, 'adapter-change');
  if (comparison.status !== 'comparable') return { status: 'unavailable', reason: 'incomparable' };
  if (!policy || typeof policy !== 'object') return { status: 'unavailable', reason: 'invalid_policy' };
  const p = policy as FixturePolicy;
  const b = baseline as FixtureRecord;
  const c = candidate as FixtureRecord;
  if (p.id !== 'fixture:policy' || p.revision !== 'fixture:revision-1' ||
      p.baselineRef !== b.ref || p.candidateRef !== c.ref || p.metric !== b.metric ||
      (p.target !== 'candidate_value' && p.target !== 'delta') ||
      p.unit !== (p.target === 'delta' ? comparison.unit : c.unit) ||
      typeof p.lower !== 'number' || !Number.isFinite(p.lower) ||
      typeof p.upper !== 'number' || !Number.isFinite(p.upper) || p.lower > p.upper) {
    return { status: 'unavailable', reason: 'invalid_policy' };
  }
  const value = p.target === 'delta' ? comparison.delta : c.value;
  return { status: value >= p.lower && value <= p.upper ? 'pass' : 'fail' };
}
