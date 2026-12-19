import { strict as assert } from 'node:assert';
import { evaluateAcceptanceGate, evaluateAcceptanceGateAcrossBaselines, type EvaluationMetric, type RequiredMetric } from '../src/evaluation-acceptance-guard.ts';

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
  status: 'review-required',
  differences: [
    { id: 'correctness', value: 2, unit: 'percentage_point' },
    { id: 'general-correctness', value: -1, unit: 'percentage_point' },
  ],
});
assert.deepEqual(evaluateAcceptanceGate({ required, baseline, candidate: [candidate[1]] }), { status: 'blocked', reasons: ['correctness:missing'] });
assert.deepEqual(evaluateAcceptanceGate({ required, baseline, candidate: [{ ...candidate[0], status: 'missing', value: null }, candidate[1]] }), { status: 'blocked', reasons: ['correctness:missing'] });
assert.deepEqual(evaluateAcceptanceGate({ required, baseline, candidate: [{ ...candidate[0], status: 'failed' }, candidate[1]] }), { status: 'blocked', reasons: ['correctness:failed'] });
assert.deepEqual(evaluateAcceptanceGate({ required, baseline: [], candidate }), { status: 'blocked', reasons: ['correctness:missing', 'general-correctness:missing'] });
assert.deepEqual(evaluateAcceptanceGate({ required, baseline, candidate: [{ ...candidate[0], comparisonKey: 'different-profile' }, candidate[1]] }), { status: 'blocked', reasons: ['correctness:incomparable'] });
assert.deepEqual(evaluateAcceptanceGate({ required, baseline, candidate: [{ ...candidate[0], value: Number.NaN }, candidate[1]] }), { status: 'blocked', reasons: ['correctness:incomparable'] });
assert.deepEqual(evaluateAcceptanceGate({ required, baseline: [{ ...baseline[0], value: Number.NaN }, baseline[1]], candidate }), { status: 'blocked', reasons: ['correctness:incomparable'] });
assert.deepEqual(evaluateAcceptanceGate({ required: [], baseline, candidate }), { status: 'blocked', reasons: ['criteria:empty'] });
assert.deepEqual(evaluateAcceptanceGate({ required: [required[1]], baseline, candidate }), { status: 'blocked', reasons: ['criteria:primary-required'] });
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

// Direction-aware thresholds: 'lower-is-better' is explicit criterion policy and is
// never inferred from the metric id. Reported deltas stay raw candidate-minus-baseline
// with units; only the threshold comparison is oriented.
const directedRequired: RequiredMetric[] = [
  { id: 'correctness', unit: 'percent', role: 'primary', threshold: 1 },
  { id: 'output-tokens', unit: 'tokens', role: 'primary', threshold: 50, direction: 'lower-is-better' },
];
const directedBaseline: EvaluationMetric[] = [
  { id: 'correctness', status: 'measured', value: 80, unit: 'percent', comparisonKey: 'profile/tasks/rules/limits-v1' },
  { id: 'output-tokens', status: 'measured', value: 500, unit: 'tokens', comparisonKey: 'profile/tasks/rules/limits-v1' },
];
const directedCandidate: EvaluationMetric[] = [
  { id: 'correctness', status: 'measured', value: 81, unit: 'percent', comparisonKey: 'profile/tasks/rules/limits-v1' },
  { id: 'output-tokens', status: 'measured', value: 450, unit: 'tokens', comparisonKey: 'profile/tasks/rules/limits-v1' },
];
// correctness +1 and tokens oriented +50 both meet threshold exactly; the tokens
// raw delta stays -50 (candidate minus baseline) while the gate sees +50 improvement.
assert.deepEqual(evaluateAcceptanceGate({ required: directedRequired, baseline: directedBaseline, candidate: directedCandidate }), {
  status: 'review-required',
  differences: [
    { id: 'correctness', value: 1, unit: 'percentage_point' },
    { id: 'output-tokens', value: -50, unit: 'tokens' },
  ],
});
// Fewer oriented improvement than the threshold blocks even though the raw delta is negative.
assert.deepEqual(evaluateAcceptanceGate({ required: directedRequired, baseline: directedBaseline, candidate: [
  directedCandidate[0], { ...directedCandidate[1], value: 460 },
] }), { status: 'blocked', reasons: ['output-tokens:below-threshold'] });
// A numeric decrease without declared direction is still higher-is-better: no inference from the id.
const unlabeledRequired: RequiredMetric[] = [{ id: 'unlabeled-score', unit: 'raw', role: 'primary', threshold: 0 }];
const unlabeledBaseline: EvaluationMetric[] = [{ id: 'unlabeled-score', status: 'measured', value: 0.7, unit: 'raw', comparisonKey: 'same' }];
const unlabeledCandidate: EvaluationMetric[] = [{ id: 'unlabeled-score', status: 'measured', value: 0.5, unit: 'raw', comparisonKey: 'same' }];
assert.deepEqual(evaluateAcceptanceGate({ required: unlabeledRequired, baseline: unlabeledBaseline, candidate: unlabeledCandidate }), { status: 'blocked', reasons: ['unlabeled-score:below-threshold'] });
// Permitted regression inside the bound passes for both directions; beyond it blocks.
const guardRequired: RequiredMetric[] = [
  { id: 'correctness', unit: 'percent', role: 'primary', threshold: 1 },
  { id: 'latency-ms', unit: 'ms', role: 'regression-guard', threshold: 10, direction: 'lower-is-better' },
];
const guardBaseline: EvaluationMetric[] = [
  { id: 'correctness', status: 'measured', value: 80, unit: 'percent', comparisonKey: 'profile/tasks/rules/limits-v1' },
  { id: 'latency-ms', status: 'measured', value: 100, unit: 'ms', comparisonKey: 'profile/tasks/rules/limits-v1' },
];
const guardMetrics = (latency: number): EvaluationMetric[] => [
  { id: 'correctness', status: 'measured', value: 81, unit: 'percent', comparisonKey: 'profile/tasks/rules/limits-v1' },
  { id: 'latency-ms', status: 'measured', value: latency, unit: 'ms', comparisonKey: 'profile/tasks/rules/limits-v1' },
];
// Oriented -10 sits exactly at the allowed regression bound -> permitted.
assert.equal(evaluateAcceptanceGate({ required: guardRequired, baseline: guardBaseline, candidate: guardMetrics(110) }).status, 'review-required');
// Oriented -15 exceeds it -> blocked; the raw delta stays +15 candidate-minus-baseline.
assert.deepEqual(evaluateAcceptanceGate({ required: guardRequired, baseline: guardBaseline, candidate: guardMetrics(115) }), { status: 'blocked', reasons: ['latency-ms:regression'] });
// A passing efficiency metric never substitutes for correctness: when the
// co-required correctness measure fails, the gate blocks on correctness alone.
assert.deepEqual(evaluateAcceptanceGate({ required: directedRequired, baseline: directedBaseline, candidate: [
  { ...directedCandidate[0], status: 'failed' }, directedCandidate[1],
] }), { status: 'blocked', reasons: ['correctness:failed'] });
// Invalid direction and unit mismatches fail closed regardless of direction.
const invalidDirection = evaluateAcceptanceGate({ required: [
  { id: 'output-tokens', unit: 'tokens', role: 'primary', threshold: 50, direction: 'sideways' as unknown as 'lower-is-better' },
], baseline: directedBaseline, candidate: directedCandidate });
assert.deepEqual(invalidDirection, { status: 'blocked', reasons: ['output-tokens:invalid-direction'] });
assert.deepEqual(evaluateAcceptanceGate({ required: directedRequired, baseline: directedBaseline, candidate: [
  directedCandidate[0], { ...directedCandidate[1], unit: 'bytes' },
] }), { status: 'blocked', reasons: ['output-tokens:incomparable'] });

// Multiple applicable baselines (EVL-017/EVL-019/EVL-022 scope): the candidate is
// evaluated against each caller-supplied baseline independently; any failing or
// incomparable supplied baseline blocks the gate. Labels only attribute output;
// they do not establish which baselines are applicable, approved, or authorized.
const approvedAdapterBaseline: EvaluationMetric[] = [
  { id: 'correctness', status: 'measured', value: 81, unit: 'percent', comparisonKey: 'profile/tasks/rules/limits-v1' },
  { id: 'general-correctness', status: 'measured', value: 89, unit: 'percent', comparisonKey: 'profile/tasks/rules/limits-v1' },
];
// vs base-model: correctness +2 meets threshold, general -1 inside the guard bound.
// vs approved-adapter: correctness +1 exactly at threshold, general 0.
assert.deepEqual(evaluateAcceptanceGateAcrossBaselines({
  required, candidate,
  baselines: [
    { label: 'base-model', metrics: baseline },
    { label: 'approved-adapter', metrics: approvedAdapterBaseline },
  ],
}), {
  status: 'review-required',
  comparisons: [
    { label: 'base-model', differences: [
      { id: 'correctness', value: 2, unit: 'percentage_point' },
      { id: 'general-correctness', value: -1, unit: 'percentage_point' },
    ]},
    { label: 'approved-adapter', differences: [
      { id: 'correctness', value: 1, unit: 'percentage_point' },
      { id: 'general-correctness', value: 0, unit: 'percentage_point' },
    ]},
  ],
});
// Contradiction: the same candidate passes against the base model but exceeds the
// permitted regression against the approved adapter; the gate blocks and names
// the failing baseline.
assert.deepEqual(evaluateAcceptanceGateAcrossBaselines({
  required, candidate,
  baselines: [
    { label: 'base-model', metrics: baseline },
    { label: 'approved-adapter', metrics: [
      approvedAdapterBaseline[0],
      { ...approvedAdapterBaseline[1], value: 92 },
    ] },
  ],
}), { status: 'blocked', reasons: ['approved-adapter:general-correctness:regression'] });
assert.deepEqual(evaluateAcceptanceGateAcrossBaselines({
  required, candidate,
  baselines: [
    { label: 'base-model', metrics: [baseline[1]] },
    { label: 'approved-adapter', metrics: [approvedAdapterBaseline[0], { ...approvedAdapterBaseline[1], value: 92 }] },
  ],
}), { status: 'blocked', reasons: ['base-model:correctness:missing', 'approved-adapter:general-correctness:regression'] });
// A metric missing from one applicable baseline blocks even when the other
// baseline compares cleanly; the reason identifies the affected baseline.
assert.deepEqual(evaluateAcceptanceGateAcrossBaselines({
  required, candidate,
  baselines: [
    { label: 'base-model', metrics: baseline },
    { label: 'approved-adapter', metrics: [approvedAdapterBaseline[0]] },
  ],
}), { status: 'blocked', reasons: ['approved-adapter:general-correctness:missing'] });
// Direction-aware criteria apply per baseline: token efficiency must improve
// against every supplied baseline, not just the easiest one.
const preTrainingAdapterBaseline: EvaluationMetric[] = [
  { id: 'correctness', status: 'measured', value: 80, unit: 'percent', comparisonKey: 'profile/tasks/rules/limits-v1' },
  { id: 'output-tokens', status: 'measured', value: 460, unit: 'tokens', comparisonKey: 'profile/tasks/rules/limits-v1' },
];
assert.deepEqual(evaluateAcceptanceGateAcrossBaselines({
  required: directedRequired, candidate: directedCandidate,
  baselines: [
    { label: 'base-model', metrics: directedBaseline },
    { label: 'pre-training-adapter', metrics: preTrainingAdapterBaseline },
  ],
}), { status: 'blocked', reasons: ['pre-training-adapter:output-tokens:below-threshold'] });
assert.equal(evaluateAcceptanceGateAcrossBaselines({
  required: directedRequired, candidate: directedCandidate,
  baselines: [
    { label: 'base-model', metrics: directedBaseline },
    { label: 'pre-training-adapter', metrics: [
      preTrainingAdapterBaseline[0],
      { ...preTrainingAdapterBaseline[1], value: 500 },
    ] },
  ],
}).status, 'review-required');
// A wrong comparison key on one baseline blocks as incomparable even though the
// other baseline compares cleanly; the reason identifies the affected baseline.
assert.deepEqual(evaluateAcceptanceGateAcrossBaselines({
  required, candidate,
  baselines: [
    { label: 'base-model', metrics: baseline },
    { label: 'approved-adapter', metrics: [
      approvedAdapterBaseline[0],
      { ...approvedAdapterBaseline[1], comparisonKey: 'other-profile' },
    ] },
  ],
}), { status: 'blocked', reasons: ['approved-adapter:general-correctness:incomparable'] });
// Criteria-level failures are baseline-independent but still reported per supplied
// baseline with attribution, e.g. empty criteria against two baselines.
assert.deepEqual(evaluateAcceptanceGateAcrossBaselines({
  required: [], candidate,
  baselines: [
    { label: 'base-model', metrics: baseline },
    { label: 'approved-adapter', metrics: approvedAdapterBaseline },
  ],
}), { status: 'blocked', reasons: ['base-model:criteria:empty', 'approved-adapter:criteria:empty'] });
// These two failures previously both appeared as a:b:c:missing. Only the
// label segment is escaped; the delegated reason remains opaque.
const collisionRequired: RequiredMetric[] = [
  { id: 'c', unit: 'count', role: 'primary', threshold: 0 },
  { id: 'b:c', unit: 'count', role: 'primary', threshold: 0 },
];
const collisionMetrics: EvaluationMetric[] = collisionRequired.map(({ id }) =>
  ({ id, status: 'measured', value: 1, unit: 'count', comparisonKey: 'same' }));
assert.deepEqual(evaluateAcceptanceGateAcrossBaselines({
  required: collisionRequired, candidate: collisionMetrics,
  baselines: [
    { label: 'a:b', metrics: [collisionMetrics[1]] },
    { label: 'a', metrics: [collisionMetrics[0]] },
    { label: 'a%3Ab', metrics: [collisionMetrics[1]] },
  ],
}), { status: 'blocked', reasons: ['a%3Ab:c:missing', 'a:b:c:missing', 'a%253Ab:c:missing'] });
// Review-required labels retain their original opaque value.
const punctuationPass = evaluateAcceptanceGateAcrossBaselines({ required, candidate, baselines: [
  { label: 'a:%', metrics: baseline },
] });
assert.equal(punctuationPass.status === 'review-required' && punctuationPass.comparisons[0].label, 'a:%');
// Empty or duplicate/blank baseline labels fail closed before any comparison.
assert.deepEqual(evaluateAcceptanceGateAcrossBaselines({ required, candidate, baselines: [] }), { status: 'blocked', reasons: ['baselines:empty'] });
assert.deepEqual(evaluateAcceptanceGateAcrossBaselines({ required, candidate, baselines: [
  { label: 'base-model', metrics: baseline }, { label: 'base-model', metrics: baseline },
] }), { status: 'blocked', reasons: ['baselines:duplicate-or-empty-label'] });
assert.deepEqual(evaluateAcceptanceGateAcrossBaselines({ required, candidate, baselines: [
  { label: ' ', metrics: baseline },
] }), { status: 'blocked', reasons: ['baselines:duplicate-or-empty-label'] });
// A single supplied baseline produces the same differences as the single-baseline gate.
assert.deepEqual(evaluateAcceptanceGateAcrossBaselines({
  required, candidate, baselines: [{ label: 'base-model', metrics: baseline }],
}), {
  status: 'review-required',
  comparisons: [{ label: 'base-model', differences: [
    { id: 'correctness', value: 2, unit: 'percentage_point' },
    { id: 'general-correctness', value: -1, unit: 'percentage_point' },
  ]}],
});
