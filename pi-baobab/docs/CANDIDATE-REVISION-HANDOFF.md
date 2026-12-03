# CandidateEvent v1 and BranchRevision v1 handoff

Status: consumer proposal for Data, graph and continuation owners. This does not change the current event transport, authorize continuation, or modify generation.

## CandidateEvent v1 proposal

Reuse the existing `PiCandidateSetEvent` binding as the source shape. Retain full pair/bridge/session/epoch/set-generation/base-leaf/snapshot binding. Context provenance is future work and must not be fabricated from the current snapshot binding.

| Field | Proposed meaning |
|---|---|
| `setId`, `branchId` | Opaque IDs, stable for the set/branch lifetime. |
| `sequence` | Nonnegative safe integer per branch, scoped to the full binding. |
| `sourceRevision` | Proposed envelope over pairing, bridge, session, epoch, set generation, base leaf and snapshot sequence; future ContextSnapshot/content revision may be added only by reviewed contract evolution. |
| `state` | Existing branch states: queued, pending, streaming, completed, cancelled, error. |
| `delta` | Optional UTF-8 text for a live contiguous update; absent on non-text state changes. |
| `terminalReason` | Optional stable reason for terminal failure/cancel; mapping from current `errorCode` and cancellation causes needs producer review. |

For live deltas on an established branch, each update increments sequence by exactly one. Replay is represented by the existing replay envelope/flag and its cumulative `text`, not by interpreting `delta` as cumulative. A replay checkpoint may repeat the same sequence and same state, or advance to a newer sequence in eligible cases; it is not governed by live-delta contiguity. An identity-matched output-expiry update is a distinct clearing update: it clears text while retaining terminal/status identity and must not be confused with empty generated output. Preserve the current complete set binding and reject events for another pair/bridge/session/epoch/generation/base leaf/snapshot. A failed branch does not invalidate a valid sibling; sequential execution remains the current supported behavior. Do not advertise concurrency without engine capability evidence.

### Synthetic examples

- **Accept live update:** same current binding, branch B sequence 4 streaming; next live delta sequence 5. Apply only to B.
- **Accept replay checkpoint:** same full current binding, the replay envelope carries cumulative text at sequence 5 with same branch state; retain/replace cumulative text according to replay rules. A newer eligible checkpoint may advance further. Replay checkpoints can be newer and do not require every intermediate live delta.
- **Reject stale/mismatched:** old epoch, different set generation/base leaf/snapshot, or lower sequence; leave current branch and sibling unchanged.
- **Reject live gap/duplicate:** live delta sequence 7 after sequence 5 is rejected; live duplicate sequence 5 is rejected. Same-sequence replay is accepted only with the allowed same-state checkpoint semantics.
- **Accept expiry clear:** an identity-matched output-expiry update clears retained text and review metadata while keeping the set/branch identity and terminal status.
- **Reject terminal regression:** a live delta after completed/cancelled/error, or a replay that contradicts terminal state, is rejected.

These are consumer contract examples, not new test results. Existing implementation has stricter concrete validation in `usePiSessionStore`; contract owners should review whether its replay rules exactly match this proposal before publishing v1.

## BranchRevision v1 proposal

Retain the review ticket's field names: `branchId`, `parentRevision`, `originalRef`, `editRef`, `guidance`, `decision`, and `actor`. Additive proposal: a stable `revisionId` and an immutable envelope/key that binds these fields to the exact source CandidateEvent revision. `parentRevision` identifies the parent revision; `originalRef` preserves the original output; `editRef` identifies exact edited content; `guidance` records applicable user guidance. Define types, nullability, and whether refs are immutable content digests or opaque durable record IDs before consumers persist them. Never overwrite the original output.

Focus, Keep draft, Reject/Undo, and retention are UI disposition/display operations. None is approval, training eligibility, or continuation authorization. Display/retention policy and access control are separate from eligibility. At decision time, authorize the actor against the exact selected revision and current source binding.

- **Valid synthetic revision:** original branch B at revision r0 remains immutable. User edits create r1 with `parentRevision:r0`, the same original/source binding, exact `editRef:edit-A`, actor U, and decision pending. A current authorized decision explicitly approving r1 can make only r1 eligible, subject to future continuation policy.
- **Reject stale target:** an approval request submitted for r1 that names r0 or a changed content ref is rejected. This does not prohibit a separately and explicitly selected historical revision under a future valid policy.
- **Reject unauthorized/mismatched:** decision by an unauthorized actor, source binding changed since selection, rejected decision, or parent/original binding mismatch cannot authorize continuation.

Current UI stores focus and rejection metadata in memory and keeps a transient draft separate from original candidate text. That is not a BranchRevision lineage store, durable retention contract, actor authorization, or continuation gate. Do not claim RSN-014 or continuation behavior from it.

## Upstream prerequisites and ownership

- **Session:** Pi-side current session/epoch and use-time readiness authority. Browser SessionRevision is a UI projection, not the Pi-side authority.
- **Context:** exact applicable context and content/transformation revision; current capture coverage is unknown for provider system prompt/tool declarations and complete applicable context.
- **Runtime/engine/capacity:** actual endpoint/model/config, operation capability evidence, post-template count and resource grant. Not present as authoritative candidate event provenance.
- **Generate owner:** CandidateEvent producer/store/stream contract, replay and failure semantics.
- **Review owner:** BranchRevision identity, immutable edit/source lineage, disposition and actor decision boundary.
- **Continuation owner:** consume only the exact approved BranchRevision under a separately authorized current policy.

No SSE/API/store change is proposed here. Consumer teams can use these examples for interface review only; live integration waits on the upstream authority and provenance contracts.
