import { strict as assert } from 'node:assert';
import { evaluateAcceptanceGate, type EvaluationMetric, type RequiredMetric } from '../src/evaluation-acceptance-guard.ts';

const required: RequiredMetric[] = [
  { id: 'correctness', unit: 'percent', role: 'primary', threshold: 1 },
  { id: 'general-correctness', unit: 'percent', role: 'regression-guard', threshold: 2 },
];
const baseline: EvaluationMetric[] = [
  { id: 'correctness', status: 'measured', value: 80, unit: 'percent', comparisonKey: 'profile/tasks/rules/limits-v1' },
  { id: 'general-correctness', status: 'measured', value: 90, unit: 'percent', comparisonKey: 'profile/tasks/rules/limits-v1' },
];
const candidate: EvaluationMetric[] = [
  { id: 'correctness', status: 'measured', value: 82, unit: 'percent', comparisonKey: 'profile/tasks/rules/limits-v1' },
  { id: 'general-correctness', status: 'measured', value: 89, unit: 'percent', comparisonKey: 'profile/tasks/rules/limits-v1' },
];
assert.deepEqual(evaluateAcceptanceGate({ required, baseline, candidate }), {
  status: 'review-required', differences: [{ id: 'correctness', value: 2 }, { id: 'general-correctness', value: -1 }],
});
assert.deepEqual(evaluateAcceptanceGate({ required, baseline, candidate: [candidate[1]] }), { status: 'blocked', reasons: ['correctness:missing'] });
assert.deepEqual(evaluateAcceptanceGate({ required, baseline, candidate: [{ ...candidate[0], status: 'failed' }, candidate[1]] }), { status: 'blocked', reasons: ['correctness:failed'] });
assert.deepEqual(evaluateAcceptanceGate({ required, baseline: [], candidate }), { status: 'blocked', reasons: ['correctness:missing', 'general-correctness:missing'] });
assert.deepEqual(evaluateAcceptanceGate({ required, baseline, candidate: [{ ...candidate[0], comparisonKey: 'different-profile' }, candidate[1]] }), { status: 'blocked', reasons: ['correctness:incomparable'] });
assert.deepEqual(evaluateAcceptanceGate({ required, baseline, candidate: [{ ...candidate[0], value: Number.NaN }, candidate[1]] }), { status: 'blocked', reasons: ['correctness:incomparable'] });
assert.deepEqual(evaluateAcceptanceGate({ required: [], baseline, candidate }), { status: 'blocked', reasons: ['criteria:empty'] });
assert.deepEqual(evaluateAcceptanceGate({ required: [required[0], required[0]], baseline, candidate }), { status: 'blocked', reasons: ['criteria:duplicate-or-empty-id'] });
assert.deepEqual(evaluateAcceptanceGate({ required, baseline: [...baseline, { ...baseline[0], status: 'failed' }], candidate }), { status: 'blocked', reasons: ['baseline:duplicate-or-empty-id'] });
assert.deepEqual(evaluateAcceptanceGate({ required, baseline, candidate: [...candidate, { ...candidate[0], status: 'failed' }] }), { status: 'blocked', reasons: ['candidate:duplicate-or-empty-id'] });
assert.deepEqual(evaluateAcceptanceGate({ required, baseline, candidate: [candidate[0], { ...candidate[1], value: 87 }] }), { status: 'blocked', reasons: ['general-correctness:regression'] });
assert.equal(evaluateAcceptanceGate({ required, baseline, candidate: [candidate[0], { ...candidate[1], value: 88 }] }).status, 'review-required');
assert.equal(evaluateAcceptanceGate({ required, baseline, candidate: [{ ...candidate[0], value: 81 }, candidate[1]] }).status, 'review-required');
assert.deepEqual(evaluateAcceptanceGate({ required, baseline, candidate: [{ ...candidate[0], value: 80.5 }, candidate[1]] }), { status: 'blocked', reasons: ['correctness:below-threshold'] });
assert.deepEqual(evaluateAcceptanceGate({ required, baseline, candidate: [{ ...candidate[0], unit: ' ' }, candidate[1]] }), { status: 'blocked', reasons: ['correctness:incomparable'] });
assert.deepEqual(evaluateAcceptanceGate({ required, baseline, candidate: [{ ...candidate[0], comparisonKey: '' }, candidate[1]] }), { status: 'blocked', reasons: ['correctness:incomparable'] });
const hugeRequired: RequiredMetric[] = [{ id: 'loss-proxy', unit: 'raw', role: 'primary', threshold: 0 }];
const hugeBase: EvaluationMetric[] = [{ id: 'loss-proxy', status: 'measured', value: -Number.MAX_VALUE, unit: 'raw', comparisonKey: 'same' }];
const hugeCandidate: EvaluationMetric[] = [{ id: 'loss-proxy', status: 'measured', value: Number.MAX_VALUE, unit: 'raw', comparisonKey: 'same' }];
assert.deepEqual(evaluateAcceptanceGate({ required: hugeRequired, baseline: hugeBase, candidate: hugeCandidate }), { status: 'blocked', reasons: ['loss-proxy:incomparable'] });
assert.deepEqual(evaluateAcceptanceGate({ required, baseline, candidate: [{ ...candidate[0], value: 101 }, candidate[1]] }), { status: 'blocked', reasons: ['correctness:incomparable'] });
