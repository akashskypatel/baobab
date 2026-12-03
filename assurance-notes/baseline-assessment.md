# Assurance baseline assessment (7ed316e)

Read-only evidence assessment for the assigned categories. Existing SRS statuses are preserved; this note does not promote tracker status. Actionable category rows cite the current ticket plan/contracts and baseline sources.

| Category | Baseline evidence and exact limits | Disposition |
|---|---|---|
| Faults | Faults ticket lists REL-005–008 as Not assessed. SRS §21.4 records bounded failure/retry evidence, but no shared FailureRecord. `pi-baobab/src/extension.ts` defines candidate error/status types; `server/src/routes/piSessions.ts` serializes current candidate status. | Priority 1: contract proposal/examples only pending producer/consumer review. |
| Audit | `contracts.json` proposes AuditRecord v1. SRS §19 requires independent evidence and §21.4 records evidence refs/limits; no end-to-end actor/scope/action audit record found in this inspection. | Separate attribution/sanitization ticket; inspect actual audit-producing paths before implementation. |
| Recovery | `contracts.json` proposes RecoveryReport v1. SRS §24, condition 9 requires failed operations not corrupt persistent data. §21.4 has bounded restart/persistence checks, not general backup, restore, or interrupted migration recovery. | Separate recovery ticket; depends on storage and transfer owners. |
| Docs | `contracts.json` proposes DocumentationRecord v1. SRS §25 names unresolved licensing, compatibility, local tools, model/training and benchmark conditions; §21.4 carefully records limits. | Separate claim/link/license reconciliation ticket. |
| Verification | `contracts.json` proposes VerificationRecord v1. SRS §19 specifies observable, independent actual execution evidence; §21.4 includes executed, partial, failed, synthetic and unrun records. Tracker retains 401 Not Assessed. | Maintain scope distinctions; separate traceability/evidence ticket. |
| Release | `contracts.json` proposes ReleaseDecision v1. §23.7 requires llama.cpp/Unsloth generation, training, conversion/load, independent evaluation, approval/rollback and FV-049–051 evidence; §25 leaves material conditions open. | Separate release-gate ticket; additional engines remain deferred. |
| Maintenance | `contracts.json` proposes ChangeImpact v1. No complete change-to-consumer impact record located in the inspected assurance evidence. | Separate interface impact inspection ticket. |
| Test-policy | `contracts.json` proposes VerificationScope v1. §19 defines verification methods and restrictions; §21.4 distinguishes simulated/substitute evidence from actual integration claims. | Separate substitute-policy adherence ticket; no evidence promotion. |
| Qualification | `contracts.json` proposes QualificationResult v1. SRS §21.2 ARC-017 references real local llama.cpp serving evidence; the detailed gBench endpoint attempts are recorded as ARC-021 in §21.4, described below; it does not qualify the complete reference workflow. | Separate qualification ticket; allocate resources through Main before real workloads. |
| Production | `contracts.json` proposes AcceptanceRecord v1. §24 defines release acceptance; §21.4 and §25 document outstanding requirements and conditions. | Separate acceptance ticket after category evidence; no release readiness claim. |

## Scoped real serving evidence and qualification limits

SRS §21.4 ARC-021 records an executed local Windows CPU llama.cpp endpoint path using gBench R4: one configuration, 12/12 measured requests completed, zero failed/empty responses, 16 tokens each, with saved performance JSON. Earlier R1 failed before requests (missing `fcntl`), R2 rejected a local path, R3 generated but failed saving performance output. R4 is one serving path, not a benchmark baseline: one iteration, low confidence, invalid TTFT/TPOT P50/P99, ITL n=180, throughput repeatability unassessed; five Windows-locking tests and one quality test failed, cross-process locking/broader benchmark functions/model quality/instruction following remain unverified, and no full gBench suite passed. This does not satisfy §23.7: no Unsloth training, adapter conversion/load, independent candidate evaluation/approval/rollback, or FV-049–051 qualification is established here.

## First faults increment proposal

The docs proposal is in `assurance-notes/failure-record-v1-proposal.md`. It is for producer/consumer review only, not ready-to-bind. REL-005–008 remain Not assessed. Existing candidate source facts and candidate next implementation symbols are documented there; no shared SRS, runtime, store, or replay-check edits were made. The separate uncommitted recovery worktree edit is described as a duplicate appendix after the specification; it was not accessed or ported.

No runtime, test/build, external service, hardware workload, or qualification run was performed for this assessment.
