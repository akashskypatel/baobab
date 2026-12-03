# Training worker boundary review packet

**Status:** Boundary proposal only. No worker protocol, JobTransition schema, process, or trainer integration is selected or implemented.

## Requirements and current limits

TRN-009/031 require the installed Unsloth environment and actual method/model-format execution before support claims. TRN-024 requires cancellation; TRN-025 compatible checkpoint recovery; TRN-026 failure visibility; TRN-027 completion provenance; TRN-028 failed/cancelled runs must not modify the active adapter; TRN-029 completed output is a candidate, not automatically active; TRN-030 preserves reproducibility inputs. ARC-012 requires a TypeScript/Python interface only where the verified foundation supports it.

The current source has no worker or controller. Existing Unsloth evidence is import/device-only; no model loaded or training ran. Runtime's prior JSON Lines sketch is illustrative only. No production protocol, trainer capability, confirmed stop semantics, or capacity release contract exists.

## Learning recommendation: local JSON Lines over stdio (not approved or frozen)

Prefer one local child process with JSON Lines over stdio over a network service: it is the smallest existing local TS/Python-compatible mechanism, needs no port or service discovery, and can keep all model/data traffic on the host. Runtime must review this choice before any shared contract or real process launcher is implemented. Proposed safety bounds for owner review: session/job IDs at most 128 UTF-8 bytes, positive safe-integer attempt, nonnegative safe-integer sequence starting at zero; `Number.MAX_SAFE_INTEGER` is reserved as exhausted and rejected before increment; protocol name plus integer version, one JSON object per LF-terminated line, 1 MiB maximum raw frame enforced before decode/parse, strict UTF-8, no embedded CR/LF, unknown version/kind or malformed line fails closed. Stdout is protocol only; stderr is diagnostic only. Do not concatenate stdout/stderr into protocol input.

Proposed request/result message set:

- Controller → worker `start`: session/job/attempt, method, base/model/tokenizer identity, config/dataset references, scope, and requested device/resource description. Launcher, not worker, owns the session/job/attempt identity and binds it to the process tree.
- Controller → worker `status`: exact session/job/attempt and request sequence; worker may report progress/active state only.
- Controller → worker `cancel`: exact attempt identity and command sequence.
- Worker → controller `started` / `progress`: matching versioned envelope and next sequence; progress is diagnostic and cannot publish artifacts.
- Worker → controller `cancel-accepted`: acknowledges receipt only. Job remains cancelling and reservation remains held.
- Worker → controller `completed` / `failed`: terminal report for the exact attempt. It is not a stop proof and cannot publish on its own. Completion still requires verified immutable artifact/result and atomic current-attempt transition; failure may retain diagnostics/checkpoint references but not modify the active adapter.

The draft `training-worker-protocol-proposal.ts` implements only bounded LF-frame decode, envelope/identity/sequence validation, and a reservation-release eligibility predicate. It is not a child-process transport or complete lifecycle state machine. The fixture drives encoded synthetic lines in memory only.

## Smallest boundary to review (not frozen)

- **Controller (Learning):** owns authenticated job request, exact job/scope/attempt identity, authorization recheck, idempotent start/status/cancel requests, current transition, and candidate publication. A retry must not create an untracked duplicate attempt.
- **Launcher/supervisor (Learning):** creates a fresh attempt identity, binds it to the launched worker process and its descendants, records the trainer/model/tokenizer/config/device identity, and reports process/descendant stop evidence. The worker cannot choose or impersonate its attempt identity.
- **Worker:** consumes a versioned request and emits progress, structured terminal success/failure, and cancellation acknowledgement. Stdout may carry protocol messages and stderr diagnostics only if the reviewed protocol chooses that framing. Unknown versions/messages, malformed envelopes, mismatched job/attempt, EOF, or lost contact fail closed. These are requirements for owner discussion, not selected wire schema.
- **Artifact publication:** only a verified successful terminal result for the exact current attempt may proceed to immutable candidate materialization. Cancellation acknowledgement or a result message by itself is insufficient; controller/storage must atomically fence against cancel/restart while persisting state and artifact reference.

## Cancellation and resource accounting

Cancellation ordering proposal: Runtime atomically claims the current application grant immediately before use; its internal grant reference stays out of worker stdout/stderr. Start once for the exact attempt. Persist/fence cancel intent durably and idempotently; cancel dominates later results for that attempt. Retain the grant on worker acknowledgement. Only trusted Learning launcher/supervisor evidence that the exact attempt's process tree stopped or was fenced makes release eligible; uncertain spawn/timeout is not proven pre-start failure. Stale stop/pre-start-failure evidence cannot release a replacement. Timeout, EOF, lost contact, a worker terminal message, or a process exit alone does not prove all descendants stopped. If evidence is uncertain, keep/quarantine the grant and report uncertain stop. Candidate publication atomically checks the exact current attempt/revision. Runtime owns grant claim/use/release; Learning owns launch/process-tree containment and supervisor evidence; Main owns shared host-resource scheduling/accounting. These are separate controls. No helper or fake process can claim actual GPU/device release. On restart, do not adopt old frames or reclaim capacity until old work is reconciled or fenced.

## Decisions needed before choosing a transport

1. Runtime/worker owners specify launch ownership, identity, version/framing, stdout/stderr roles, pre-decode frame cap, ordering, and malformed/unknown-message handling.
2. Learning and Runtime bind attempt identity to PID/process tree and trainer/model/tokenizer/config/device identity across retries. Runtime owns atomic current-grant claim/use/release and keeps grant reference off worker streams; Learning owns process containment and trusted stop evidence.
3. Define cancel-intent durability/idempotency and precedence over results. Gap/replay/malformed frame/EOF permanently invalidates the transport; none releases the grant. On restart, reconcile or fence old work before reclaiming capacity.
4. Define progress, partial checkpoint, terminal result and candidate schemas; candidate publication atomically checks exact current attempt/revision.
5. Storage defines durable job transition plus checkpoint/artifact reference, expected revision, reopen recovery and integrity/scope binding. Main separately owns host scheduling/accounting.

JSON Lines remains one possible framing only; do not implement or advertise it as selected before Runtime and Learning review these decisions.

## Bounded fake-worker verification candidate

The current bounded fixture ran with Bun 1.4.0 using `bun pi-baobab/functional-tests/training-worker-protocol-proposal.check.ts`; exit code 0, no stdout or stderr. Source SHA-256: `38DDAF8EA76C9426F242D5907B85788176E18B5B386BD3745ECD27E2BCBF4610`; fixture SHA-256: `44DD765B1C2DE70A28B11E314FE77D5DCEAC3CDBC5E87FC1E33991FACAC81D69`.

It exercised encoded synthetic lines in memory: envelope/attempt/sequence checks, stale/replayed/unknown messages, malformed UTF-8/JSON, embedded LF, missing LF, exact-cap valid padded JSON and over-cap valid padded JSON, sequence exhaustion without state mutation, exact versus stale pre-start/stop supervisor evidence, and cancel acknowledgement without release. It did not start a launcher or child process, verify process-tree containment/stop, perform a Runtime grant claim/release, train, or establish device release. This is framing and pure eligibility evidence only, not fake-worker lifecycle integration or an approved shared protocol.

## Current blockers

No live scope/access decision, job persistence/recovery, selected protocol, process-tree ownership, confirmed-stop attestation, Runtime application grant wiring, Main scheduler integration, compatible Unsloth model/method execution, or artifact materializer exists. Keep production training qualification separate from protocol fixture acceptance.

## Owned fake-child transport verification

`training-worker-transport-draft.ts` uses one fixed 1 MiB buffer, appends fragmented chunks in linear time, splits coalesced frames, and invalidates on malformed frame, gap/replay, oversize, or incomplete EOF. Lifecycle distinguishes `new`, `start-sent`, `running`, `cancelling`, `terminal`, and `invalid`; start is once-only, status requires a `started` event, cancel is allowed only after start and repeated cancel is not resent, duplicate acknowledgements invalidate, cancellation dominates terminal output, and unexpected EOF invalidates based on current lifecycle.

The task-owned fake child receives only the explicit argv and stdio specified by the harness; no environment scrubbing or isolation claim is made. Stderr is ignored because this exact fake emits no diagnostics. The fixture incrementally reads arbitrary stdout chunks under one absolute deadline, rejects unexpected/coalesced events, and covers start/status/cancel acknowledgement with the child still alive, a distinct withheld-status timeout outcome (asserting the child remains alive), and a clean terminal+EOF path. EOF and child-exit waits each have cleared two-second timers; the terminal case asserts exit code 0. Cleanup begins immediately in `finally`, kills only the exact `Bun.Subprocess` handle before nonblocking reader cancellation/stdin close, waits up to two seconds, then escalates SIGKILL on that same handle and waits another two seconds. Failure to confirm exact-child exit fails the check. The fake has no descendants. This can confirm exact fake-child exit only; it cannot prove descendant containment, trainer cancellation, grant release, or device/resource release.

The approved fixture ran with Bun 1.4.0 using `bun pi-baobab/functional-tests/training-worker-transport-draft.check.ts`; exit code 0, no stdout/stderr, duration 265 ms. It created three task-owned fake children sequentially. Source SHA-256: `B639448B31F8B110D3B27F1D83C4E0AF6C4E4CC11033C6427848FE5900895673`; fixture SHA-256: `289C0871E6FD16913695BA8D8A7CEECFAB540F586941A3C20F7177DC5646386D`; fake child SHA-256: `46A900A801CC2D481A6E4503123A80F3E2F1AC45699AF67A30799C8036E28B0D`.

The first approved attempt exited 1 after 184 ms during exact-child cleanup: Bun's `exited` promise resolved within the bound, but `child.exitCode` remained null after a signal, so the fixture's postcondition incorrectly failed. That attempt reached only the normal cancel-ack/child-still-alive scenario before cleanup; it did not complete the timeout or terminal scenarios. The assertion was corrected to use bounded settlement of the exact handle's `exited` promise for termination, while the clean terminal scenario still requires exit code 0. The corrected run above passed all three scenarios. Evidence covers only synthetic protocol framing/lifecycle and exact fake-child exit; no real worker, descendant, trainer, grant, device/resource, or production integration behavior was tested.
