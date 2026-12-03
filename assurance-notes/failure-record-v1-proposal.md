# FailureRecord v1 proposal (review required; not contract-ready)

Status: proposal only. No consumer may bind until the interface owner reviews and Main serializes any shared contract change. Grounding: `pi-baobab/src/extension.ts` has `CandidateBranchRun.errorCode`, `CandidateSetRun.errorCode`, and `CandidateSetStatus` (`active|stopping|completed|stopped|error`), with controlled `CandidateErrorCode` values and branch/set identity. `src/store/usePiSessionStore.ts` consumes candidate status; `src/components/pi/PiSessionPanel.tsx` displays branch output/status. These are plausible generation/status surfaces, not evidence that a shared FailureRecord exists. Existing compatible FailureRecord type was not found in the inspected Pi source.

## Proposed serialized fields

All six fields are required in serialized v1 records; nullable means the key is present with JSON `null`, never omitted. Object identity is scoped to one logical operation; a separately initiated rerun receives a new `operationId`, even if it uses the same inputs. Automatic retries within that operation retain the same `operationId` and advance `attempt` monotonically by one from 1. No attempt reset or reuse is allowed within an operation.

| Field | JSON type | Nullability | Meaning |
|---|---|---|---|
| `operationId` | string | required, non-null | Opaque identifier for one logical operation and its automatic retry sequence. New user/system initiated rerun = new ID. |
| `attempt` | integer | required, non-null; positive safe integer (`Number.isSafeInteger` and >=1) | 1-based attempt number; increases by one for each automatic retry. |
| `class` | controlled string enum | required, non-null | Failure category (what failed), e.g. `provider_error`, `context_limit`, `model_unavailable`, `capability_unavailable`, grounded in `CandidateErrorCode`. Final enum needs owner review. |
| `retryable` | boolean | required, non-null | Whether applicable policy and remaining retry/time/resource budget permit another automatic attempt now. Does not promise success or authorize a manual rerun. |
| `partialRef` | opaque string or null | required key; nullable | Reference to retained partial output. Resolve only after authorization checks; expiry/retention is independent of operation identity. Presence never means success/completion. |
| `terminalReason` | controlled string enum or null | required key; nullable | Why the automatic retry sequence stopped, distinct from `class`. Controlled values map to fixed display copy; no arbitrary provider/user text. Null means this record does not state that automatic retries stopped (e.g. retryable attempt). |

Invariant: `terminalReason != null` implies `retryable == false`. `terminalReason == null` does not imply retryable; policy may prohibit retry and the operation may still be awaiting terminalization. Category says what failed; terminal reason says why no next automatic attempt will occur (e.g. `retry_budget_exhausted`, `policy_denied`, `cancelled`, `deadline_reached`). Exact enum is pending owner review.

## Examples

Retryable provider failure with partial text retained:

```json
{"operationId":"op-7","attempt":1,"class":"provider_error","retryable":true,"partialRef":"partial:opaque-91","terminalReason":null}
```

Same operation, retry exhausted; partial output remains addressable but is not successful completion:

```json
{"operationId":"op-7","attempt":2,"class":"provider_error","retryable":false,"partialRef":"partial:opaque-91","terminalReason":"retry_budget_exhausted"}
```

Rejected: `{"operationId":"op-7","attempt":0,"class":"provider_error","retryable":true,"partialRef":null,"terminalReason":null}` — attempt is not positive 1-based.

Rejected: `{"operationId":"op-7","attempt":2,"class":"provider_error","retryable":true,"partialRef":"partial:opaque-91","terminalReason":"retry_budget_exhausted"}` — violates terminalReason/retryable invariant.

## Candidate next implementation slice

After contract review and Main serialization, generation ownership candidate is `pi-baobab/src/extension.ts`, mapping existing controlled `CandidateErrorCode` and operation/set/branch identity into the agreed failure record. Status/display consumers are `src/store/usePiSessionStore.ts` and `src/components/pi/PiSessionPanel.tsx`. Dependencies: reviewed contract, Main serialization of shared interface, and coordination with candidate runtime owner. Do not edit these paths in this proposal. Operator-ui and terminal reviewers should validate the valid/rejected examples before binding.

## Review clarifications and source ownership

The current producer/consumer is not a shared FailureRecord. In `server/src/routes/piSessions.ts`, `/sessions/candidates/status` serializes set and branch state/errorCode; `pi-baobab/src/extension.ts` owns the candidate generation-side set/branch mapping and reports status; `PiSessionPanel.tsx` renders `candidateErrorText` and branch/set alerts from `usePiSessionStore.ts`. The extension also follows `registerBaobabExtension` -> `/baobab status` -> `reportStatus` -> `ctx.ui.notify`. `usePiSessionStore.ts` and its replay check are Interactive-owned; no edits to either are proposed. The terminal path currently reports pairing/capability only, and candidateSet clears in `finally`; terminal parity therefore needs an authorized retained source after completion/cancel. This remains a separate integration dependency, not a proposed behavior to implement here.

The six proposed fields do not replace producer-owned scope. Producer mapping must bind set/branch identity and current pairing plus subject revision outside the six-field record, and define freshness ordering when status changes within one attempt. A stale late attempt-1 status must never regress an attempt-2 exhausted status. `retryable` means another automatic attempt is permitted by applicable policy and remaining budget; it never means an attempt is scheduled, and never authorizes manual rerun. Consumers must not infer retry permission from `errorCode` alone.

Additional valid semantic cases for review:

- `retryable=false`, `terminalReason=null`, `partialRef=null`: no automatic retry is currently available, but terminal outcome has not yet been reported. This is distinct from a terminal failure record; it may represent an in-progress cancellation/decision transition.
- A previously retained output may expire or become unauthorized. Resolution must be denied; the opaque reference must not be exposed in UI or imply that output remains available.
- A separately authorized manual rerun is a new logical operation with a fresh `operationId` and `attempt: 1`; it is outside the previous operation's automatic retry sequence.
- After attempt 2 reaches exhausted terminal state, a late attempt-1 update is stale and cannot replace that state.

Automatic provider retries are explicitly outside this docs proposal. Existing deadline/cancellation behavior does not establish safe retry support. Any implementation must first demonstrate bounded applicability, duplicate-side-effect safety, retained partial-output semantics, and monotonic status freshness. For `partialRef`, the retry example retains the same artifact produced by attempt 1 through attempt 2; if a later attempt produces distinct partial output, the producer must issue a distinct opaque reference with explicit attempt association outside this six-field proposal. No current retention/reference integration was verified.

Candidate implementation scope after owner review: producer-side symbols are the candidate set/branch record mapping and `/sessions/candidates/status` response serializer in `server/src/routes/piSessions.ts`, plus mapping from `CandidateBranchRun`/`CandidateSetRun` in `pi-baobab/src/extension.ts` and the existing `registerBaobabExtension` status/reportStatus/notify path. Dependencies: finalized FailureRecord enum/types and serialization by Main; producer-side pairing/subject revision and freshness contract; coordination with Interactive on `usePiSessionStore.ts` and PiSessionPanel; coordination with Data on route access middleware; authorized retained-output resolution for terminal parity. No source edits are authorized by this proposal.
