# Evaluation acceptance gate review packet

**Status:** Isolated pure guard proposal; no EvaluationDecision v1 freeze, benchmark execution, or adapter approval.

## Source basis and boundary

SRS EVL-005 requires authorized thresholds configured before evaluation; EVL-017–019 require candidate/baseline measurements under comparable profile, task identifiers, scoring rules and limits, reporting score differences in percentage points when applicable, and never treating an absent score as zero. EVL-021 requires held-out isolation; EVL-022 requires primary improvement and maximum regression thresholds; EVL-023 distinguishes repeatable improvement from noise; EVL-024 blocks automatic approval for missing, failed, or incomparable required measures. SCP-037 requires evaluation data applicable to the scope.

`../src/evaluation-acceptance-guard.ts` consumes caller-supplied required criteria and candidate/baseline metric records. It returns `blocked` for empty/duplicate criteria, duplicate metric IDs, missing/failed/malformed/incomparable evidence, primary criteria below the configured minimum improvement, or regression guards exceeding their allowed regression. It requires at least one primary criterion. Otherwise it returns `review-required` with raw candidate-minus-baseline differences. For percentage metrics values are constrained to 0–100 and the difference is interpreted as percentage points per EVL-019; the helper does not normalize scores, infer task denominators, or compute confidence intervals. Threshold equality passes.

Every input is trusted local data for this pure helper only. It does not authenticate the caller, prove threshold authorization or that thresholds were fixed before evaluation, verify DatasetVersion held-out status/rights/provenance, verify CandidateAdapter identity/checksum, attest benchmark execution, establish comparison keys, or authorize/deploy an adapter. `review-required` is explicitly not `approved`.

## Local comparison assumptions

- `comparisonKey` is an opaque equality token supplied by a future trusted evaluator for the full comparison conditions, including profile, task IDs, scoring rules, limits, and applicable model/adapter/environment fields. Equality is only a local precondition; fabricated or incomplete keys cannot establish comparability.
- Criterion values and thresholds use the declared unit. Direction is higher-is-better unless the criterion explicitly declares `direction: 'lower-is-better'`; direction is policy input and is never inferred from the metric id, name, or unit. Regression guards allow a bounded regression in the declared direction. Reported differences remain raw candidate-minus-baseline values with units (percent metrics report `percentage_point` deltas); only threshold comparisons are oriented. Any other direction value fails closed as `invalid-direction`. A passing lower-is-better efficiency/resource metric never substitutes for a required correctness measure: that requires an authorized policy containing a required correctness criterion, and this helper alone does not establish correctness or qualification.
- Primary threshold is the minimum improvement; regression-guard threshold is the maximum allowed regression. Both are nonnegative values in the criterion's unit. Equality at either boundary passes. Threshold comparisons use the oriented delta in the declared direction while reported differences remain raw candidate-minus-baseline values; no score normalization is invented.
- The gate handles required measures only. EVL-023 sample counts/variation and EVL-021 contamination/held-out checks need producer evidence and are not represented by this helper.

## Producer handoffs and blockers

- DatasetVersion v1 is proposed with scope, membership digest, split, lineage and rights; datasets depends on records/transfer. No production dataset provenance, held-out separation, or authorization is established here.
- CandidateAdapter v1 is proposed with artifact ID, base digest, scope, dataset version, training run and checksum. No candidate producer or artifact integrity validation is wired here.
- Benchmark evidence is limited to historical serving smoke/gBench r4 records in SRS §21.4; these do not establish a model-quality baseline, before/after training comparison, repeatability, or compatible local gBench pipeline.
- Assurance/audit evidence is not consumed by this helper. Authorized threshold changes, evaluation operation identity, durable results, and attributable approval need their owning producers and policy integration.

Before production binding, evaluators must supply validated candidate and baseline results with provenance and comparable conditions; data owners must attest a separate held-out split and rights; candidate identity/integrity must be verified; thresholds must be authorized and immutable for the evaluation; repeated-measurement uncertainty and scope policy must be enforced; and an authorized human/activation path must consume the result. None is supplied by the local fixture.

## Fixture scope

The fixture checks comparable synthetic metrics, empty criteria, duplicate criterion/candidate/baseline IDs (including failed+measured duplicates), missing candidate/baseline, failed measurement, mismatched/blank comparison key, malformed unit/non-finite/overflowing score, percentage range, threshold equality, below-threshold primary result, and within/outside-tolerance regression. It does not run gBench, inspect datasets/adapters, prove comparability, calculate statistical significance, or approve/deploy anything.

## Verification evidence

The synthetic fixture ran with Bun 1.4.0 using `bun pi-baobab/functional-tests/evaluation-acceptance-guard.check.ts`; exit code 0, no stdout or stderr. Source SHA-256: `E2C657B611B59932D4FF7313E66D06EBCF2F91A92A1C4C1569EBEC32D2927DFC`; fixture SHA-256: `B8315D359C3C9FA02039826F0C30C817072A0C3E3E6A375422333A1F72C28BEF`. Evidence is limited to synthetic pure-policy input behavior; no gBench, dataset, candidate artifact, authorization, repeatability, deployment, or production integration was exercised.

Direction-aware rerun: the same command `bun pi-baobab/functional-tests/evaluation-acceptance-guard.check.ts` with Bun 1.4.0 exited 0 with no stdout or stderr after adding explicit `direction` support. Source SHA-256: `6BAC594B22D76B161EC6DE49903D040367E36EDA1866226960F4F4521155126E`; fixture SHA-256: `36E24B84A43632D1FE77EE34C8D40554B95C7FF7F175EA1EAA3E92BACDCF6047`. Coverage adds lower-is-better threshold orientation with raw candidate-minus-baseline `percentage_point`/unit-preserving deltas, threshold equality, permitted/excessive regression in both declared directions, invalid-direction and unit fail-closed, non-inference from metric id, and blocked correctness failure despite passing efficiency. Still synthetic-only policy proof; no production claims.
