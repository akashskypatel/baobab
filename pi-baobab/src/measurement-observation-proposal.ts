/** Fixture-only boundary, not Measurement v1 or an actual runtime producer. */
export type FixtureObservation = {
  operation: 'inference'; source: 'fixture:source'; sequence: number;
  observedAt: string; metric: 'output_throughput'; unit: 'tokens/s';
  availability: 'measured'; value: number;
} | {
  operation: 'inference'; source: 'fixture:source'; sequence: number;
  observedAt: string; metric: 'output_throughput'; unit: 'tokens/s';
  availability: 'unavailable'; value: null; reason: 'absent';
};

/** UTC timestamps have exactly millisecond resolution and are preserved verbatim. */
export function observeFixture(input: unknown):
  { status: 'recorded'; observation: FixtureObservation } | { status: 'invalid'; reason: string } {
  if (!input || typeof input !== 'object') return { status: 'invalid', reason: 'malformed' };
  const r = input as Record<string, unknown>;
  if (r.operation !== 'inference' || r.source !== 'fixture:source' || r.metric !== 'output_throughput' || r.unit !== 'tokens/s' ||
      typeof r.sequence !== 'number' || !Number.isSafeInteger(r.sequence) || r.sequence < 0 || r.sequence > 1_000_000) {
    return { status: 'invalid', reason: 'identity_or_unit' };
  }
  if (typeof r.observedAt !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(r.observedAt)) {
    return { status: 'invalid', reason: 'timestamp' };
  }
  const time = new Date(r.observedAt);
  if (!Number.isFinite(time.getTime()) || time.toISOString() !== r.observedAt) return { status: 'invalid', reason: 'timestamp' };
  const common = { operation: 'inference' as const, source: 'fixture:source' as const, sequence: r.sequence,
    observedAt: r.observedAt, metric: 'output_throughput' as const, unit: 'tokens/s' as const };
  if (r.availability === 'unavailable' && r.value === null && r.reason === 'absent') {
    return { status: 'recorded', observation: { ...common, availability: 'unavailable', value: null, reason: 'absent' } };
  }
  if (r.availability === 'measured' && typeof r.value === 'number' && Number.isFinite(r.value) && r.value >= 0 && r.reason === undefined) {
    return { status: 'recorded', observation: { ...common, availability: 'measured', value: r.value } };
  }
  return { status: 'invalid', reason: 'value_or_availability' };
}
