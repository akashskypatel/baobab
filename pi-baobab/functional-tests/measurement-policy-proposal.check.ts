import { strict as assert } from 'node:assert';
import { evaluateFixturePolicy, type FixturePolicy } from '../src/measurement-policy-proposal.ts';
import type { FixtureRecord } from '../src/benchmark-comparison-proposal.ts';

const baseline: FixtureRecord = {
  ref: 'fixture:base', scope: 'fixture:authorized', metric: 'capability_score', unit: 'percent', value: 70,
  availability: 'measured', adapter: { status: 'none', verified: true },
  controls: { model: 'fixture:model', tokenizer: 'fixture:tokenizer', quantization: 'fixture:f16', engine: 'fixture:engine',
    hardware: 'fixture:cpu', suite: 'fixture:suite', profile: 'fixture:profile', template: 'fixture:template',
    contextTokens: 512, inputTokens: 128, outputTokens: 16, seed: 1, concurrency: 1, cache: 'fixture:off',
    warmups: 1, repetitions: 1, taskSet: 'fixture:tasks', dataset: 'fixture:dataset', scoring: 'fixture:scoring' },
  sample: { count: 20, required: 20, partial: false },
};
const candidate: FixtureRecord = { ...baseline, ref: 'fixture:candidate', value: 72,
  adapter: { status: 'loaded', revision: 'fixture:adapter', verified: true } };
const policy: FixturePolicy = Object.freeze({ id: 'fixture:policy', revision: 'fixture:revision-1',
  baselineRef: baseline.ref, candidateRef: candidate.ref, metric: 'capability_score',
  target: 'delta', unit: 'percentage_point', lower: 2, upper: 3 });
assert.deepEqual(evaluateFixturePolicy(baseline, candidate, policy), { status: 'pass' }); // lower equality
assert.deepEqual(evaluateFixturePolicy(baseline, candidate, { ...policy, lower: 1, upper: 2 }), { status: 'pass' }); // upper equality
assert.deepEqual(evaluateFixturePolicy(baseline, candidate, { ...policy, lower: 3, upper: 4 }), { status: 'fail' });
assert.deepEqual(evaluateFixturePolicy(baseline, candidate, { ...policy, target: 'candidate_value', unit: 'percent', lower: 70, upper: 72 }), { status: 'pass' });
assert.deepEqual(evaluateFixturePolicy(baseline, candidate, { ...policy, target: 'candidate_value', unit: 'percent', lower: 1, upper: 3 }), { status: 'fail' });
const servingBase: FixtureRecord = { ...baseline, metric: 'output_throughput', unit: 'tokens/s', value: 10 };
const servingCandidate: FixtureRecord = { ...candidate, metric: 'output_throughput', unit: 'tokens/s', value: 8 };
assert.deepEqual(evaluateFixturePolicy(servingBase, servingCandidate, { ...policy, metric: 'output_throughput', unit: 'tokens/s', lower: -2, upper: -1 }), { status: 'pass' });
for (const invalid of [null, { ...policy, id: 'other' }, { ...policy, revision: '' },
  { ...policy, baselineRef: candidate.ref, candidateRef: baseline.ref }, { ...policy, metric: 'output_throughput' },
  { ...policy, target: 'other' }, { ...policy, unit: 'percent' }, { ...policy, lower: NaN },
  { ...policy, upper: Infinity }, { ...policy, lower: 4, upper: 3 }]) {
  assert.equal(evaluateFixturePolicy(baseline, candidate, invalid).status, 'unavailable');
}
assert.equal(evaluateFixturePolicy(baseline, { ...candidate, availability: 'unavailable' }, policy).status, 'unavailable');
assert.equal(evaluateFixturePolicy(baseline, { ...candidate, controls: { ...candidate.controls, engine: 'other' } }, policy).status, 'unavailable');
