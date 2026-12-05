# Measurement v1 producer note: retained gBench r4 examples

**Status:** merge-candidate producer note for metrics/bench consumer review. Source-only: no live binding, benchmark rerun, model read, threshold invention, or second data collection. This note is standalone so it does not mix with unrelated `RUNTIME-INFERENCE-NEXT-PREP.md` drafts.

## Pins and evidence scope

- Worker base/output: `srs/runtime-luna` HEAD `d1b69afc6aa173ad38c495843e15c01e4a30a26c`.
- Integrated evidence reused: `pi-baobab/docs/RUNTIME-INVENTORY-EVIDENCE.md` git blob `5d9c838a296320be24cf2ed49d08c40e694f5bf9`, SHA-256 `020b2ca771fc756e900c6a84bbe394823d6a0b04e8f029240bf8668a8f100e91` (same object at worker HEAD and integrated `6ff427d`).
- Contract review reused: `pi-baobab/docs/RUNTIME-INFERENCE-CONTRACT-REVIEW.md` git blob `9d658e102fc01250d2049027fe034d5166081bee`, SHA-256 `3c39b09d0147a082d614c5113f6c0e4c9c0bb53b8f104b8ae95a15f14b0f6fc5` (same object at worker HEAD and `6ff427d`).
- SRS requirements cited from integrated `6ff427d`: `pi-baobab/docs/SRS.md` git blob `634d4e6b2788102453b153f829f4c44e5300dfe7`, SHA-256 `9afe4bcf30afca517e3923fe94c6b3b571e2ccbfd245f740af904ee85f85a7ae`. Worker HEAD SRS blob `f9759dd7885ca3ecddfee0971e3561db41fb98f3` differs; do not cite worker SRS for these rows.
- Artifact owners: metrics ticket SHA-256 `2d37628b2966230fc216866131d871a2470c8823e0336f02c5263e1b02b298fc`; bench ticket `9b11950981f55b38c9edee6f809e5ebe325689771ee62e6b0f6fcf55a2ef5e4c`; train-ui `37f2614b3a54a08117b21c3ecc3d2bdd70451c607737dc271add9ecbe089fc0f`; production `d03eca3fd0c257c5619b804b36101b1b33efe17f8277411efce75d2efcd9be81`; `contracts.json` `e5e8e4474532a7d3a44decff437d1a98fbf8fd31b6600d9620a68f5842fad1cf`.

Evidence aliases resolve in the historical inventory at `36d9b75:pi-baobab/docs/RUNTIME-INVENTORY-EVIDENCE.md`:

| Alias | Artifact | SHA-256 | Role |
|---|---|---|---|
| `r4:summary-json` | `.../11-26-114131/summary.json` | `2EE836F35FB895B64FA00A99D9923D44ED6A728A93A32CF132D9AC2245C706C9` | Reported aggregates and percentile validity; authoritative for the reported P50 values used below. |
| `r4:performance-json` | `.../performance/serve_...json` | `B511B20388135B8DDF77FB90DBC1E87C1B808711202648A906B60CD676BB5BA0` | Underlying per-request timing/token samples; not raw prompts or generated text. |
| `r4:metadata-json` | `.../11-26-114131/metadata.json` | `95FACEC72D67AAECC6DF2AC605717CCC65732556DD87BE763045E18B8475BD44` | Run settings and partial provenance only. |
| `r4:report` | `AGENT_gbench-gemma2b-endpoint-20261126-r4_result.txt` | `213CA8FACB0F290C4C532BDD02380AE1AFEB2BDE5170FC856BE86AEFD99908F1` | Derived narrative report; never a raw result digest. |

Summary/report are derived outputs. The performance JSON retains samples but not prompts or generated responses. None of these artifacts proves a current RuntimeIdentity, loaded model digest, server tokenizer, engine build, rights, or a repeatable baseline.

## Measurement v1 producer shape

Contract register fields remain `operation`, `hardware`, `model`, `workload`, `metric`, `unit`, `baseline`, `threshold`. The producer shape below adds the minimum needed to distinguish measured, unavailable, and comparable measurement records: `measurementRef`, `runRef`, `runtimeIdentityRef`, `value`, `availability`, `unavailableReason`, `evidenceRef`, and `sampleEvidenceRef`.

| Field | Type / nullability | Lifetime and rule |
|---|---|---|
| `measurementRef` | opaque `string`, required | Immutable ID for this completed run/job-attempt measurement; referenced by reviewed comparison/policy records. |
| `operation` | stable `string`, required | Operation class, e.g. `inference`, `training`, `evaluation`. |
| `runRef` | opaque `string` or `null`, required key | Historical run/job-attempt reference. Immutable with the record; not a live identity. |
| `runtimeIdentityRef` | opaque `string` or `null`, required key | Live endpoint/server/config binding when one exists. Lifetime ends on restart or any capability-relevant config change; r4 has none. Historical measurement records remain valid after this binding expires; expiry limits live acceptance use, not record validity. |
| `hardware` | structured object, required | Recorded conditions only; unknown values stay `null`. |
| `model` | structured object, required | Recorded model/adapter/tokenizer/engine facts and binding strength; see binding values below. |
| `workload` | structured object, required | Planned protocol plus realized counts kept separate; see workload rules below. |
| `metric` | `string`, required | `<measure>[.<statistic>]`, e.g. `inter_chunk_latency.p50`. |
| `unit` | `string`, required | One of `ms`, `s`, `tokens/s`, `requests/s`, `bytes`, `steps`, `dimensionless`, `percent`, `percentage_point`, `ratio`. |
| `value` | finite `number` or `null`, required | `null` iff `availability` is `unavailable`. |
| `availability` | `"measured"` or `"unavailable"`, required | `measured` requires finite `value`, `runRef` or equivalent run/job evidence, and `evidenceRef`; `unavailable` requires `value:null` plus `unavailableReason`. |
| `unavailableReason` | `string` or `null`, required key | Required iff `availability:"unavailable"`; must name the evidence gap or invalid statistic. |
| `baseline` | `MeasurementRef` or `null`, required key | Optional reference to a baseline measurement for an explicitly declared comparison; immutable records do not each require non-null `baseline`/`threshold`. |
| `threshold` | `{operator:"<"|"<="|">"|">=", value:number, unit:Unit, target:"candidate_value"|"delta", policyRef:string}` or `null`, required key | Optional agreed threshold/policy reference; the reviewed policy declares whether it targets candidate value or delta. Never invented by the producer; not an acceptance decision by itself. |
| `evidenceRef` | `{ref:string, sha256:string}` or `null`, required key | Reported measurement evidence: for r4 reported P50/validity this is the summary digest. |
| `sampleEvidenceRef` | `{ref:string, sha256:string}` or `null`, required key | Metric-specific underlying samples when retained; otherwise `null`. The r4 performance JSON contains request timing/token arrays, not inter-chunk samples or raw conversation/output. |

Acceptance is not encoded by non-null `baseline`/`threshold` on immutable measurement records. A reviewed comparison/policy record references the exact `measurementRef` of the baseline and candidate, repeats the matched metric/unit/conditions, and declares the threshold `target` as `candidate_value` or `delta`. A baseline measurement does not need its own earlier baseline.

Binding values for `model.*Binding` are `server-attested`, `client-metadata`, `historical-evidence`, or `unknown`. Only `server-attested` can satisfy live acceptance evidence; `client-metadata`/`historical-evidence` are recorded conditions and block acceptance until attested. `model.adapter.status` must be explicit: `none` only when verified, `loaded` with revision, or `unknown`; `unknown` cannot enter an adapter-change comparison.

Workload rules: keep configured protocol fields (`suite`, `preset`, `kind`, `templateRef`, `contextTokens`, `requestedInputTokens`, `outputLimitTokens`, `seed`, `generation`, `concurrency`, `cachePolicy`, `plannedWarmupIterations`, `plannedRepetitions`, `profileId` when evidenced) separate from recorded outcomes (`templatedInputTokens`, `warmupRequestsObserved`, `warmupIterationsObserved`, `measuredRequests`, `measuredIterations`, `sampleCount`, `percentileMethod`, partial outcome). `preset:"quick"` is not a profile ID; set `profileId` to `null` unless a distinct exact profile ID is evidenced. Comparability requires the same input construction and planned lengths/protocol; realized templated token counts, warmup counts, and sample/iteration counts are outcomes and may differ, but each record must satisfy its statistic's adequacy/partial-outcome rule. Fields that are legitimately inapplicable to the metric kind must be the explicit string `"n/a"`, not `null` and not omitted; `null`/`unknown` in a required controlled field blocks comparison.

## Metric-specific required conditions

- Serving latency/throughput (`inter_chunk_latency`, `time_to_first_token`, `time_per_output_token`, `output_tokens_per_second`, `request_failure_rate`, `request_duration`, memory rates): require the serving workload protocol above (`preset` is the protocol identifier; `profileId` may be `null` unless a distinct exact profile ID is evidenced) plus statistic adequacy; `scoringVersion`, `taskIds`, and `datasetVersions` may be `"n/a"` only for serving-only measurement, while rights/provenance still apply.
- Capability scores: require `profileId`, `taskIds`, `datasetVersions`, `scoringVersion`, score denominator and correct/incorrect/failed/excluded/missing counts; serving latency fields may be `"n/a"`.
- Training measures (`training_duration`, `training_loss`, `reward`, `completed_steps`, GPU/system memory): require job/attempt, step/window, framework/precision/device and dataset/scope provenance; inference serving fields may be `"n/a"`.

The r4 examples below are serving-only. They reuse reported summary values and underlying performance samples; they do not assert server-attested model/tokenizer/engine binding.

## Valid examples

Proposed valid descriptive observation with `baseline`/`threshold` null. Train UI may display the value or its limits; Production must not treat it as acceptance evidence because there is no reviewed comparison/policy referencing an exact baseline/candidate and the run is one measured iteration:

```json
{
  "measurementRef": "r4:inter-chunk-latency-p50",
  "operation": "inference",
  "runRef": "r4-gbench-20261126",
  "runtimeIdentityRef": null,
  "hardware": { "os": "windows", "cpu": null, "devices": [{ "id": "cpu", "memoryBytes": null }], "systemMemoryBytes": null },
  "model": {
    "digest": null, "servedAlias": "google/gemma-2b", "quantization": null,
    "adapter": { "status": "unknown", "revision": null },
    "tokenizerRevision": "9cf48e52b224239de00d483ec8eb84fb8d0f3a3a", "tokenizerBinding": "client-metadata",
    "engineFramework": "llamacpp", "engineVersion": null, "engineBinding": "historical-evidence"
  },
  "workload": {
    "kind": "serving-performance", "suite": "gbench", "preset": "quick",
    "profileId": null, "taskIds": "n/a", "datasetVersions": "n/a", "scoringVersion": "n/a",
    "templateRef": "generic base-text; exact run provenance unavailable",
    "contextTokens": 512, "requestedInputTokens": 128, "outputLimitTokens": 16, "seed": null,
    "generation": {}, "concurrency": 1, "cachePolicy": null,
    "plannedWarmupIterations": 1, "plannedRepetitions": null,
    "templatedInputTokens": 167, "warmupRequestsObserved": 2, "warmupIterationsObserved": 1,
    "measuredRequests": 12, "measuredIterations": 1, "sampleCount": 180,
    "percentileMethod": "gbench-summary-validity", "partialOutcome": null,
    "rights": { "status": "unknown", "evidenceRef": null }
  },
  "metric": "inter_chunk_latency.p50",
  "unit": "ms",
  "value": 82.435,
  "availability": "measured",
  "unavailableReason": null,
  "baseline": null,
  "threshold": null,
  "evidenceRef": { "ref": "r4:summary-json", "sha256": "2EE836F35FB895B64FA00A99D9923D44ED6A728A93A32CF132D9AC2245C706C9" },
  "sampleEvidenceRef": null
}
```

The summary reports inter-chunk P50 and its validity; the retained performance JSON has no inter-chunk sample array, so that P50 cannot be independently recomputed from it. The exact observation time is unknown; launcher start and cleanup end are run bounds, not the metric observation timestamp.

Notes on this record: `128` is the planned requested input length and `167` is the realized templated input-token outcome; do not collapse them or treat the outcome as a planned control. `profileId` is `null` because no distinct exact profile ID is evidenced; `preset:"quick"` remains the preset. `plannedWarmupIterations:1` is configured protocol while `warmupRequestsObserved:2`/`warmupIterationsObserved:1` are recorded outcomes. `concurrency:1` and the single measured iteration are recorded r4 conditions, not a current capacity claim. `inter_chunk_latency` is the r4 inter-chunk metric; it is not verified inter-token latency.

Valid unavailable example for an invalid percentile. The summary reports TTFT P50 `299.913 ms` at n=12, below the summary's n=20 requirement, so the producer emits `unavailable` rather than a measured percentile:

```json
{
  "measurementRef": "r4:time-to-first-token-p50",
  "operation": "inference",
  "runRef": "r4-gbench-20261126",
  "runtimeIdentityRef": null,
  "hardware": { "os": "windows", "cpu": null, "devices": [{ "id": "cpu", "memoryBytes": null }], "systemMemoryBytes": null },
  "model": {
    "digest": null, "servedAlias": "google/gemma-2b", "quantization": null,
    "adapter": { "status": "unknown", "revision": null },
    "tokenizerRevision": "9cf48e52b224239de00d483ec8eb84fb8d0f3a3a", "tokenizerBinding": "client-metadata",
    "engineFramework": "llamacpp", "engineVersion": null, "engineBinding": "historical-evidence"
  },
  "workload": {
    "kind": "serving-performance", "suite": "gbench", "preset": "quick",
    "profileId": null, "taskIds": "n/a", "datasetVersions": "n/a", "scoringVersion": "n/a",
    "templateRef": "generic base-text; exact run provenance unavailable",
    "contextTokens": 512, "requestedInputTokens": 128, "outputLimitTokens": 16, "seed": null,
    "generation": {}, "concurrency": 1, "cachePolicy": null,
    "plannedWarmupIterations": 1, "plannedRepetitions": null,
    "templatedInputTokens": 167, "warmupRequestsObserved": 2, "warmupIterationsObserved": 1,
    "measuredRequests": 12, "measuredIterations": 1, "sampleCount": 12,
    "percentileMethod": "gbench-summary-validity", "partialOutcome": null,
    "rights": { "status": "unknown", "evidenceRef": null }
  },
  "metric": "time_to_first_token.p50",
  "unit": "ms",
  "value": null,
  "availability": "unavailable",
  "unavailableReason": "invalid_percentile: reported P50 299.913 ms at n=12; gBench summary requires n=20",
  "baseline": null,
  "threshold": null,
  "evidenceRef": { "ref": "r4:summary-json", "sha256": "2EE836F35FB895B64FA00A99D9923D44ED6A728A93A32CF132D9AC2245C706C9" },
  "sampleEvidenceRef": { "ref": "r4:performance-json", "sha256": "B511B20388135B8DDF77FB90DBC1E87C1B808711202648A906B60CD676BB5BA0" }
}
```

## Rejected examples

- Emit `time_to_first_token.p50 = 299.913 ms`, `time_per_output_token.p50`, end-to-end P50, or `inter_chunk_latency.p95` as `availability:"measured"`. Reject as `invalid_percentile_sample_size`: the r4 summary marks request-level P50 invalid at n=12 and P95 invalid at n=180. Emit `unavailable` with the reason or omit the statistic.
- Valid descriptive inter-chunk P50 or throughput may be recorded with null baseline and threshold. Reject invented baseline or threshold values. A comparison claim requires an exact pair that passes comparisonGate. An acceptance claim additionally requires the reviewed threshold policy and acceptanceGate. No comparable r4 pair or approved threshold exists.
- Treat `r4:report` or `r4:summary-json` as raw result provenance. Reject as `raw_provenance_mislabel`; use `r4:performance-json` only as underlying samples and keep raw-output completeness unknown.
- Compare r4 to a candidate that changes template, context, input/output limits, dataset/profile/task IDs where applicable, scoring where applicable, engine build, hardware allocation, concurrency, cache policy, warmup protocol, planned repetitions, or rights/scope. Reject as `incomparable`; report the mismatch and omit delta/threshold.
- Use `null` for `scoringVersion`/`taskIds`/`datasetVersions` on a serving-only record and then treat the pair as comparable. Reject as `inapplicable_field_not_explicit`; serving-only records must use `"n/a"` for inapplicable fields, while required fields may not be `null`/`unknown`.

## Comparison gate vs acceptance threshold gate

`comparisonGate(candidate, baseline, intent)` decides only whether a delta may be reported for an explicitly referenced baseline/candidate pair. It does not apply a release threshold.

- The pair must be explicitly referenced by `measurementRef`; both records must have `availability:"measured"`, the same `operation`, `metric`, `unit`, and measurement protocol/statistic (`percentileMethod`, timing definitions, unit semantics). Realized `templatedInputTokens`, `warmupRequestsObserved`/`warmupIterationsObserved`, `sampleCount`/`measuredIterations`/`measuredRequests` may differ; each record must independently satisfy its statistic's adequacy rule and partial-outcome marking.
- Controlled conditions must match: `hardware`; `model` digest/servedAlias/quantization/adapter/tokenizer/engine facts and binding strength; `workload` configured protocol fields (`suite`, `preset`, `kind`, `templateRef`, `contextTokens`, `requestedInputTokens`, `outputLimitTokens`, `seed`, `generation`, `concurrency`, `cachePolicy`, `plannedWarmupIterations`, `plannedRepetitions`, `profileId` where applicable) and rights/scope. Input construction and planned lengths must be comparable; realized templated token counts and warmup counts are outcomes, not equality controls. Inapplicable fields must be `"n/a"` on both sides; `null`/`unknown` in any required controlled field makes the pair `incomparable`.
- The only permitted difference is `model.adapter` when `intent:"adapter-change"` under EVL-017, and only when both sides state `adapter.status` explicitly (`none` verified or `loaded` revision). `unknown` adapter status cannot compare.
- A comparable pair may yield `delta` in the metric's unit (percentage-point semantics remain separate from `percent`) even when no release threshold exists.

`acceptanceGate` is a separate, stricter gate. It may report pass/fail only when `comparisonGate` passes AND a reviewed comparison/policy record references the exact baseline and candidate `measurementRef`s, repeats the matched metric/unit/conditions, and declares the threshold `target` explicitly as `candidate_value` or `delta` with operator/value/unit/policyRef. Immutable measurement records do not each need non-null `baseline`/`threshold`, and a baseline record does not need its own earlier baseline. Otherwise the result is descriptive delta or unavailable, never acceptance.

No comparable r4 pair is evidenced, hence no acceptance: model digest, server-attested tokenizer/engine binding, rights, dataset/profile/task/scoring provenance where applicable, repetitions, and raw-output completeness are missing or partial. The examples remain valid proposed descriptive sample observations only; historical measurement records remain valid after runtime binding expires.

## Consumer notes, pre-binding review, and deferred follow-up

Pre-binding consumer review (under review; no binding or field commitment):

- Train UI (`TrainingView v1` consumer): needs authoritative immutable scope plus `jobId`/`attempt`, stage or step window, observation timestamp or sequence join, trainer/config/precision/device/dataset/model/adapter provenance, coded reason plus sanitized detail, and separate progress/approval/rollback authorities. It may render `value` for `availability:"measured"` or `unavailableReason` for `availability:"unavailable"`; it must not infer acceptance, progress quality, or adapter improvement.
- Production (`AcceptanceRecord v1` consumer): needs exact pair+receipt digests, policy revision/release scope, signed candidate-minus-baseline delta vs relative change, percent vs percentage-point semantics, and pass/fail/unavailable outcomes. Acceptance still requires `acceptanceGate` with a reviewed comparison/policy referencing exact baseline/candidate `measurementRef`s, declared threshold target, evidence refs, and matched comparison conditions; r4 examples are descriptive/unavailable for acceptance. Historical per-run attestation survives `runtimeIdentityRef` expiry but never proves live readiness.
- No duplicate benchmark or threshold work is drafted here. Remaining baseline/threshold proof stays with the existing metrics ticket's performance-threshold decision and the existing bench ticket's benchmark-improvement-threshold decision.
