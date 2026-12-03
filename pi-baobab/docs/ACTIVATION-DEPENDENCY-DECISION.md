# Adapter activation dependency decision

**Status:** Deferred pending authoritative approval, deployment state and runtime operation-boundary contracts. This record does not change the shared dispatch register or SRS tracker.

## Decision and basis

Do not implement a standalone activation eligibility or rollback guard from caller-supplied booleans/IDs. The activation ticket's required observable result is to refuse missing/failed approval, preserve the last approved revision on failed replacement, and restore it on rollback. SRS ADP-005/006/016–018 and SCP-038/039 require authorized approval, compatibility, exact scope restrictions, preserving active inference operations across the change, switching only at a compatible operation boundary, retaining the previous valid configuration on failure, and scope-specific rollback.

The current `pi-baobab/src` has no adapter registry, approval producer, active-adapter state, inference operation-boundary hook, or activation transaction. Evaluation, selection, benchmark, and manifest contracts are proposed; the local evaluation guard returns `review-required`, not approval. The selection guard only detects ambiguity among a trusted supplied candidate list. The registry digest helper checks supplied bytes and base digest only; it does not establish compatibility, provenance, or approval. A synthetic caller-provided `approved: true` or `compatible: true` would not be authoritative evidence.

## Exact producer and consumer decisions required

| Owner | Required input or behavior before activation binding |
| --- | --- |
| train-worker / registry | CandidateAdapter and AdapterManifest identity, immutable artifact reference/checksum, scope, base, source datasets/training run, and conversion provenance. Bind integrity check to the exact bytes later activated to prevent TOCTOU. |
| eval / datasets / bench | EvaluationDecision backed by preserved actual results and authorized held-out DatasetVersion; required metrics must be present, passed and comparable against same-profile baselines. A local `review-required` result is not an approval. BenchmarkRun must bind model, adapter, tokenizer, hardware, settings and raw result. |
| scope-policy / access | Fresh actor-, operation-, exact-scope-, adapter- and policy-revision-bound approval and deployment authorization, checked at use. Parent scope does not grant implicit adapter access. |
| selection / runtime | Deterministic, reviewed selection/precedence and compatibility decision for the exact scope, model, engine and adapter set. Unsupported composition or unresolved conflict blocks activation. |
| activation (Learning) / storage / Runtime | One atomic or recoverable deployment transaction tying approval/evaluation/manifest/selection to previous and next active revisions. Define operation-boundary behavior so in-flight inference remains valid and new work sees only a compatible committed revision. On any failure retain previous active configuration; rollback restores a compatible earlier revision for that scope. |
| Main | Authorize actual shared runtime/resource scheduling if activation needs it; no shared resource is used by this record. |

Before a source slice can be reviewed, owners must settle trusted input shapes and freshness/lifetimes, who provides the active-revision compare-and-swap, when a deployment is considered committed, how crash/reopen recovery resolves partial activation, and how old in-flight operations bind to their original revision. The activation owner must then provide success and failure examples, including missing/failed approval, scope mismatch, incompatible manifest, failed replacement preserving previous active, and rollback.

## Evidence and limits

No activation source or fixture was added. No model, adapter, runtime, disk artifact, network, port, GPU, or shared host resource was accessed. Existing local synthetic guards do not satisfy activation inputs: the evaluation guard has no authentication/data provenance; the selection guard assumes a trusted candidate set and does not authorize; the integrity helper does not bind checked bytes to a later load. This is a producer-dependency finding, not evidence that activation is unsupported.

**Next safe step:** activation, registry, eval, selection, scope-policy/access, storage, Runtime, and Main owners review the decisions above and provide concrete success/rejection examples. Then implement the narrowest transaction guard at the authoritative active-revision boundary; do not build a duplicate local ledger or user-facing approval path first.
