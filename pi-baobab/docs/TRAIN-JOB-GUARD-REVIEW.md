# Train-job guard review packet

**Status:** Provisional pure guard proposal for owner review. It does not define JobTransition v1, choose a worker protocol, or claim durable job behavior.

## Proposed observable behavior

- The local `matchesCurrentRunningAttempt` helper is only an identity/state fence: it returns true when job, scope, and attempt match a trusted current snapshot whose state is running. It does not validate that the report is complete, successful, or publishable.
- If cancel or restart has changed the authoritative snapshot to cancelled or a newer attempt, an old worker completion fails this fence. It must not publish a candidate or overwrite the newer state. A late report can be retained as diagnostic evidence by a future controller, but this helper does not persist it.
- A checkpoint may resume only when the requested scope, base digest, parent adapter identity, dataset version, method, and configuration digest exactly match the checkpoint binding. A mismatch rejects resume before worker startup. This compares caller-provided metadata; it does not verify checkpoint bytes, provenance, or trainer compatibility. The configuration digest does not prove tokenizer or trainer-version compatibility unless an authoritative, integrity-checked config record explicitly binds them; those remain separate required compatibility facts.
- Partial output remains non-publishable. The worker/controller integration must distinguish an incomplete checkpoint or partial artifact from a successful completed candidate. Cancellation/failure must leave the active adapter unchanged (TRN-028); only successful completion may be registered as a candidate (TRN-029), pending approval before activation.

The source in `../src/training-job-guards.ts` and fixture in `../functional-tests/training-job-guards.check.ts` are an isolated proposal. Names and field groupings are local helper inputs, not a published JobTransition schema. Candidate publication still requires a verified successful terminal result, an immutable candidate artifact, and the same atomic conditional update that fences concurrent cancellation/restart while committing state and artifact reference. No helper here provides that transaction or establishes publication eligibility.

## Trusted facts assumed at the helper boundary

The caller supplies an authenticated, current job snapshot read from the authoritative controller; the report's job/scope/attempt identity is attached by a trusted worker supervisor rather than trusted from arbitrary worker payload. The caller supplies expected and stored checkpoint binding fields from integrity-checked records. No producer in the current source establishes these facts. The pure helper is unsafe to wire until those trust boundaries exist.

## Ownership and unresolved integration

- **Job controller (Learning):** owns attempt allocation, cancel/restart state, current snapshot, completion fencing, checkpoint compatibility policy, and candidate-publication decision.
- **Worker (Learning):** reports progress/completion and materializes checkpoint/output. It cannot authorize its own attempt or publish a candidate after cancellation.
- **Data/access owners:** must supply a fresh authoritative operation-specific decision at start and resume. A read grant is insufficient.
- **Storage owner:** must provide durable atomic state transition plus artifact/reference persistence, reopen recovery, integrity/scope/entity binding, and concurrency behavior. A pure guard cannot prevent races or crashes.
- **Main:** owns shared host resource scheduling; no resource is allocated by this proposal.

Before any producer-backed resume/complete acceptance, evidence must establish current access authorization at use; durable state and checkpoint references survive restart; old-attempt reports are fenced after cancel/restart; checkpoint bytes and metadata match scope/base/parent/dataset/method/config and compatible trainer state; cancellation leaves active adapter unchanged; partial artifacts are distinguishable and not publishable; and worker cancellation/termination is observed. None of that is verified by the synthetic fixture.

## Verification evidence

The synthetic fixture `../functional-tests/training-job-guards.check.ts` ran with Bun 1.4.0 using `bun pi-baobab/functional-tests/training-job-guards.check.ts`; exit code 0, no stdout or stderr. It checks only matching/mismatching attempt identity and checkpoint metadata equality. It is not a worker, storage, scheduler, authorization, crash-recovery, or training test. Source SHA-256: `78F508CDA31CE7B68AA67FF72652A256A43CED7A1043981D7CCCBB337C24E1AA`; fixture SHA-256: `39DE74EBEC027E32964829136E6D2FAD31B451C8A2BA1E2D913C5FAF23AEB34E`. No product integration claim is made.
