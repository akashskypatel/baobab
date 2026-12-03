# Evaluation acceptance gate review packet

**Status:** Isolated pure guard proposal; no EvaluationDecision v1 freeze, benchmark execution, or adapter approval.

## Source basis and boundary

SRS EVL-005 requires authorized thresholds configured before evaluation; EVL-017–019 require candidate/baseline measurements under comparable profile, task identifiers, scoring rules and limits, reporting score differences in percentage points when applicable, and never treating an absent score as zero. EVL-021 requires held-out isolation; EVL-022 requires primary improvement and maximum regression thresholds; EVL-023 distinguishes repeatable improvement from noise; EVL-024 blocks automatic approval for missing, failed, or incomparable required measures. SCP-037 requires evaluation data applicable to the scope.

`../src/evaluation-acceptance-guard.ts` consumes caller-supplied required criteria and candidate/baseline metric records. It returns `blocked` for empty/duplicate criteria, duplicate metric IDs, missing/failed/malformed/incomparable evidence, primary criteria below the configured minimum improvement, or regression guards exceeding their allowed regression. It requires at least one primary criterion. Otherwise it returns `review-required` with raw candidate-minus-baseline differences. For percentage metrics values are constrained to 0–100 and the difference is interpreted as percentage points per EVL-019; the helper does not normalize scores, infer task denominators, or compute confidence intervals. Threshold equality passes.

Every input is trusted local data for this pure helper only. It does not authenticate the caller, prove threshold authorization or that thresholds were fixed before evaluation, verify DatasetVersion held-out status/rights/provenance, verify CandidateAdapter identity/checksum, attest benchmark execution, establish comparison keys, or authorize/deploy an adapter. `review-required` is explicitly not `approved`.

## Local comparison assumptions

- `comparisonKey` is an opaque equality token supplied by a future trusted evaluator for the full comparison conditions, including profile, task IDs, scoring rules, limits, and applicable model/adapter/environment fields. Equality is only a local precondition; fabricated or incomplete keys cannot establish comparability.
- Criterion values and thresholds use the declared unit. Direction is higher-is-better for primary criteria; regression guards allow a bounded negative difference. Lower-is-better efficiency/resource metrics need an explicitly reviewed transformation or criterion direction before inclusion; do not invert or normalize them implicitly.
- Primary threshold is the minimum improvement; regression-guard threshold is the maximum allowed regression. Both are nonnegative values in the criterion's unit. Equality at either boundary passes. The helper compares raw differences; no score normalization is invented.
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
