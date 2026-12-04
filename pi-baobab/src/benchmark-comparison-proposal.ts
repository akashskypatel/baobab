/** Synthetic fixture protocol only. This is not BenchmarkRun v1 or an acceptance gate. */
export type FixtureRecord = {
  ref: string;
  scope: 'fixture:authorized';
  metric: 'capability_score' | 'output_throughput';
  unit: 'percent' | 'tokens/s';
  value: number;
  availability: 'measured';
  adapter: { status: 'none'; verified: true } | { status: 'loaded'; revision: string; verified: true };
  controls: {
    model: string; tokenizer: string; quantization: string; engine: string; hardware: string;
    suite: string; profile: string; template: string; contextTokens: number; inputTokens: number;
    outputTokens: number; seed: number; concurrency: number; cache: string; warmups: number;
    repetitions: number; taskSet: string; dataset: string; scoring: string;
  };
  sample: { count: number; required: number; partial: false };
};

type Result = { status: 'comparable'; delta: number; unit: 'percentage_point' | 'tokens/s' }
  | { status: 'unavailable'; reason: string };

const strings = ['model', 'tokenizer', 'quantization', 'engine', 'hardware', 'suite', 'profile', 'template', 'cache', 'taskSet', 'dataset', 'scoring'] as const;
const integers = ['contextTokens', 'inputTokens', 'outputTokens', 'seed', 'concurrency', 'warmups', 'repetitions'] as const;

function validRecord(value: unknown): value is FixtureRecord {
  if (!value || typeof value !== 'object') return false;
  const r = value as FixtureRecord;
  if (typeof r.ref !== 'string' || !r.ref.trim() || r.scope !== 'fixture:authorized' || r.availability !== 'measured' ||
      typeof r.value !== 'number' || !Number.isFinite(r.value)) return false;
  if (!((r.metric === 'capability_score' && r.unit === 'percent' && r.value >= 0 && r.value <= 100) ||
        (r.metric === 'output_throughput' && r.unit === 'tokens/s' && r.value >= 0))) return false;
  if (!r.adapter || r.adapter.verified !== true || !((r.adapter.status === 'none') ||
      (r.adapter.status === 'loaded' && typeof r.adapter.revision === 'string' && !!r.adapter.revision.trim()))) return false;
  if (!r.controls || typeof r.controls !== 'object' || !r.sample || typeof r.sample !== 'object') return false;
  if (!strings.every((key) => typeof r.controls[key] === 'string' && !!r.controls[key].trim() &&
      !['unknown', 'n/a'].includes(r.controls[key].trim().toLowerCase()))) return false;
  if (!integers.every((key) => Number.isSafeInteger(r.controls[key]) && r.controls[key] >= (key === 'seed' || key === 'warmups' ? 0 : 1))) return false;
  // Fixture inputTokens is the full templated input budget, not requested raw input length.
  if (r.controls.outputTokens > r.controls.contextTokens || r.controls.inputTokens > r.controls.contextTokens - r.controls.outputTokens) return false;
  // Fixture protocol: each result requires at least 20 complete observations; not a gBench validity rule.
  return Number.isSafeInteger(r.sample.count) && r.sample.count >= 20 && r.sample.required === 20 && r.sample.partial === false;
}

export function compareFixtureRecords(baseline: unknown, candidate: unknown, intent: unknown): Result {
  if (!validRecord(baseline) || !validRecord(candidate)) return { status: 'unavailable', reason: 'invalid_or_missing_record' };
  if (baseline.ref === candidate.ref || intent !== 'adapter-change' || candidate.adapter.status !== 'loaded' ||
      (baseline.adapter.status === 'loaded' && baseline.adapter.revision === candidate.adapter.revision)) {
    return { status: 'unavailable', reason: 'invalid_pair_or_intent' };
  }
  if (baseline.metric !== candidate.metric || baseline.unit !== candidate.unit ||
      !strings.every((key) => baseline.controls[key] === candidate.controls[key]) ||
      !integers.every((key) => baseline.controls[key] === candidate.controls[key])) {
    return { status: 'unavailable', reason: 'incomparable' };
  }
  const delta = candidate.value - baseline.value;
  if (!Number.isFinite(delta)) return { status: 'unavailable', reason: 'invalid_delta' };
  return { status: 'comparable', delta, unit: baseline.metric === 'capability_score' ? 'percentage_point' : 'tokens/s' };
}
