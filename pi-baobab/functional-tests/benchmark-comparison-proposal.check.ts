import { strict as assert } from 'node:assert';
import { compareFixtureRecords, type FixtureRecord } from '../src/benchmark-comparison-proposal.ts';

const base: FixtureRecord = {
  ref: 'fixture:base', scope: 'fixture:authorized', metric: 'capability_score', unit: 'percent', value: 70,
  availability: 'measured', adapter: { status: 'none', verified: true },
  controls: { model: 'fixture:model', tokenizer: 'fixture:tokenizer', quantization: 'fixture:f16', engine: 'fixture:engine',
    hardware: 'fixture:cpu', suite: 'fixture:suite', profile: 'fixture:profile', template: 'fixture:template',
    contextTokens: 512, inputTokens: 128, outputTokens: 16, seed: 1, concurrency: 1, cache: 'fixture:off',
    warmups: 1, repetitions: 1, taskSet: 'fixture:tasks', dataset: 'fixture:dataset', scoring: 'fixture:scoring' },
  sample: { count: 20, required: 20, partial: false },
};
const candidate: FixtureRecord = { ...base, ref: 'fixture:candidate', value: 72,
  adapter: { status: 'loaded', revision: 'fixture:adapter', verified: true }, sample: { count: 25, required: 20, partial: false } };
assert.deepEqual(compareFixtureRecords(base, candidate, 'adapter-change'), { status: 'comparable', delta: 2, unit: 'percentage_point' });
const servingBase: FixtureRecord = { ...base, metric: 'output_throughput', unit: 'tokens/s', value: 10 };
const servingCandidate: FixtureRecord = { ...candidate, metric: 'output_throughput', unit: 'tokens/s', value: 8 };
assert.deepEqual(compareFixtureRecords(servingBase, servingCandidate, 'adapter-change'), { status: 'comparable', delta: -2, unit: 'tokens/s' });
for (const invalid of [
  { ...candidate, scope: 'unknown' }, { ...candidate, unit: 'ms' }, { ...candidate, value: null },
  { ...candidate, availability: 'unavailable' }, { ...candidate, adapter: { status: 'unknown' } },
  { ...candidate, sample: { count: 19, required: 20, partial: false } },
  { ...candidate, sample: { count: 20, required: 20, partial: true } },
  { ...candidate, controls: { ...candidate.controls, model: 'unknown' } },
  { ...candidate, controls: { ...candidate.controls, dataset: 'fixture:other-dataset' } },
  { ...candidate, controls: { ...candidate.controls, scoring: 'fixture:other-scoring' } },
  { ...candidate, controls: { ...candidate.controls, contextTokens: 1024 } },
  { ...candidate, controls: { ...candidate.controls, contextTokens: 143 } },
  { ...candidate, controls: { ...candidate.controls, cache: undefined } },
  { ...candidate, ref: base.ref },
  { ...candidate, adapter: { status: 'none', verified: true } },
]) {
  const result = compareFixtureRecords(base, invalid, 'adapter-change');
  assert.equal(result.status, 'unavailable');
  assert.equal('delta' in result, false);
}
const wrongIntent = compareFixtureRecords(base, candidate, 'other');
assert.equal(wrongIntent.status, 'unavailable');
assert.equal('delta' in wrongIntent, false);
