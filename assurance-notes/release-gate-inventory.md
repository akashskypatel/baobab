# Release gate inventory against SRS §§23.7, 24 and 26 (review draft)

Evidence baseline is pinned to SRS §§21.1–21.2/§21.4 at mainline `1ca16149`: 425 requirements, 3 Verified, 19 In Progress, 0 Blocked, 2 Not Started, 401 Not Assessed. These are the recorded pilot-scope baseline counts, not a current assessment. No release scope has been selected. No acceptance is established under §23.7, §24 or §26; this inventory does not change SRS status.

## §23.7 initial integration gates

| Gate | Baseline evidence/state | Owner / next proof |
|---|---|---|
| Installed Pi loads extension | PI-001 verified installation at baseline; exact receipt locator is recorded in SRS §21.2 PI-001 row. Extension reports format v1 and adapter-interface revision v1 from `pi-baobab/src/extension.ts`; actual endpoint/model support remains UNKNOWN. | Release + Pi owner: preserve pinned install/load receipt for selected Pi version; verify in declared stack. |
| llama.cpp generates student output through controller | ARC-017/ARC-021 establish one local endpoint serving path; not full controller workflow. | Qualification + Inference: actual reference workflow showing generate, select, correct, continue through controller. |
| Selects/corrects/continues output | R23/R24 synthetic-provider UI flows support selected cancellation/completion only; no actual model continuation/correction. | Verification + Inference: real llama.cpp scenario with source checkpoint, selected/corrected output and actual continuation. |
| Approved scope-specific training data prepared | No approval-to-dataset qualification established by listed receipts. | Data + Training: trace approved source records to scoped training dataset, with exclusion/authorization evidence. |
| Unsloth trains compatible Gemma 2B LoRA | ARC-016 (§21.2/§21.4) import/callable checks only; receipt paths and limits are listed in the ARC-016 tracker row. No model load/training. | Qualification + Training: allocated compatible environment and actual training/export receipt. |
| Adapter conversion when necessary and load in llama.cpp | No adapter conversion/load evidence. | Inference + Qualification: actual artifact conversion and load on pinned model/engine, preserve base model digest. |
| Independent evaluation | No candidate adapter independent evaluation receipt. | Evaluation + Qualification: held-out independent evaluation with exact model/adapter/data pins. |
| Approval and rollback | No trained adapter approval/rollback proof. | Release + Training: authorized activation then rollback to prior approved adapter, verify scope and artifact identity. |
| gBench base and candidate benchmarks | ARC-021 §21.4 R4: one local base serving run, not repeatable baseline; detailed receipt path/hash and run outcomes appear in the ARC-021 evidence row. No candidate adapter benchmark. | Metrics + Main: repeatable comparable base/candidate run, preserve raw outputs and configs. |
| Apply benchmark acceptance criteria | No comparable candidate result or accepted threshold. | Metrics + Release: define threshold from comparable baseline; demonstrate failed/missing/noncomparable result blocks approval. |
| FV-049 | Partial/unmet: actual Pi load has bounded PI-001 evidence; actual llama.cpp generation/training/conversion/load/evaluation/rollback not demonstrated together. | Verification/Qualification: execute FV-049 on declared stack, record every component and limitation. |
| FV-050 | Partial/unmet: ARC-021 R4 is one base endpoint run; no before/after candidate comparison. | Verification/Metrics: actual comparable base/candidate benchmark with preserved results. |
| FV-051 | Unrun: no evidence that missing/failed/noncomparable scores block auto-approval and scope/data isolation together. | Verification/Release: test failure/missing/noncomparable gates, unauthorized scope and evaluation-data exclusion; preserve prior adapter. |
| Additional engines | Explicitly deferred by §23.7; no authorization to begin before initial gates pass. | Release owner: keep deferred; open separate authorized scope only after all initial gates satisfied. |

## §24 declared release scope

No declared pilot or production release scope is selected. A future release record must check: applicable workflows; security and scope isolation; actual verification results; unsupported configurations; unresolved compatibility; performance; adapter activation/rollback; base-model preservation; failed-operation data safety; documentation accuracy; no mandatory acceptance defect; and, if autonomous teaching is included, teacher control/scope/evaluation/stop conditions. It must list each deferred requirement explicitly and enforce §23.7 before additional engines. Owners: Release coordinates; Security/Scope, Verification, Metrics, Training, Docs and Teacher Control provide evidence for their gates. Next proof: a scope declaration with applicability matrix plus evidence-backed result/deferral for every condition. No scope/deferral decision is made here.

## §26 full completion operations

Grouped map preserves all 14 operations and current evidence limits:

1. Generate branches through Pi — PI-001 confirms load only; full branch behavior partial/unverified.
2–3. Examine, select/correct/reject branches — R23/R24 synthetic provider flows support selected panel behavior; real model path incomplete.
4. Continue from approved checkpoint — no complete inference-state continuation proof.
5–6. Execute authorized tools and record feedback/evidence — tool approval/receipt components exist; end-to-end authorized workflow and complete audit trail not qualified.
7–8. Associate approved data with independent scope and train compatible adapter — scope catalog and bounded CAS exist; approved dataset-to-real-training chain unproven.
9–11. Independently evaluate, activate in scope, restore earlier adapter — no full trained candidate evaluation/activation/rollback cycle receipt.
12. Repeat improvement cycle without changing base model — not demonstrated end-to-end; base-file identity must be evidenced.
13–14. Separate teacher guidance and authorized autonomous scoped cycle with independent evaluation/human override — no complete independent teacher integration/qualification receipt.

§26 also requires documented and independently verified behavior. Current §21.1/§21.2 recorded pilot-scope counts remain the pinned baseline above; no status or completion promotion is implied by this grouping.
