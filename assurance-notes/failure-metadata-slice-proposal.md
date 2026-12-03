# Producer-only failure metadata slice (review proposal)

Base: 7ed316e. Contract remains proposed; REL-005 partial-result preservation and retry exhaustion remain open.

## Proposed mapping

Scope is only the per-branch serializer inside bridge-only `POST /sessions/candidates/status` in `server/src/routes/piSessions.ts`. No `CandidateSetRecord`, `CandidateBranchRecord`, `terminalizeCandidateBranch`, or `candidatePayload` mutation is proposed. Include a nested record only when an admitted branch (`startedAt !== null`, an accepted pending transition that does not prove provider execution) has `state: 'error'` and an existing controlled `errorCode`.

- `operationId`: `sha256("baobab.failure-record.v1:" + pairEpoch + ":" + generation + ":" + branchId)`, using existing `sha256` helper. The fixed domain prefix identifies the record purpose; inputs are existing IDs, never output/token/model text. It is emitted only in bridge status, not browser SSE.
- `attempt`: literal `1`; this slice represents one admitted branch only. No retries/counter changes.
- `class`: controlled category mapped from existing `CandidateErrorCode`; retain existing `errorCode` and `state` unchanged. Mapping table must be finalized before code; no arbitrary provider error string.
- `retryable`: `false`, because automatic retry is not configured by this slice.
- `terminalReason`: controlled `no_automatic_retry`, not `retry_budget_exhausted`. This says no automatic retry is configured; it does not assert retries were attempted.
- `partialRef`: `null`. Existing branch text in memory or SSE replay is an observation, not a safe resolver guarantee. Bridge status remains metadata-only.

Emit no set-level record, and no record for queued/pre-start cancellation, success, or a transition without an existing controlled error code. Do not modify auth, timeout, expiry, retention, consumers, extension, retries, counters, or timestamps. Do not alter browser SSE live/replay payload. Request-bound `pairingId` and `pairEpoch`, plus response `setId`, generation, `branchId`, and `sequence`, supply subject/order context; preserve those bindings and do not create a new read-side counter.

## Envelope/consumer caveat

The bridge status request is strict about allowed request keys; its response is currently constructed inline with additive metadata fields. The response itself does not echo pairingId/pairEpoch: they are bound to the authorized request. It includes setId/generation and per-branch ID/sequence. Same-attempt freshness uses the existing branch sequence and terminal state; `readCandidateSetStatus`/`applyCandidateSetStatus` read known fields and do not require exact response keys. The browser API `parseCandidateEvent` has an exact key allowlist and would reject extra fields, so `candidatePayload` and live/replay SSE must remain unchanged. The web store parses browser SSE separately and preserves `errorCode`; it does not consume bridge status. Thus this producer metadata is not yet a shared consumer contract. No consumer binding or contract readiness is claimed.

## Minimum review fixture scope

Proposed new fixture: `server/functional-tests/CandidateFailureRecordStatusCheck.ts`, using the established Fastify `inject` route fixture pattern in `server/functional-tests/ConversationEnrollmentRoutesCheck.ts`, importing `piSessionRoutes` with an isolated temporary/test database and challenge store. Expected command after review: workdir `server`, `npx tsx functional-tests/CandidateFailureRecordStatusCheck.ts`. Dependencies: existing `fastify`, `tsx`, `better-sqlite3` dev/runtime packages in `server/package.json`; verify install availability before execution. It should exercise synthetic route inputs only, preserve bridge authorization, and not launch Pi, llama.cpp, Docker, external services, or modify shared data. Expected mutations: test creates and removes its isolated temporary database/files; no persistent repository data. Coverage: started branch terminal error emits all six controlled fields; duplicate terminal/status preserves identity and branch sequence; pre-start cancellation and non-error branch emit none; replacement generation produces a new ID; bridge response contains no text/bearer/output-derived values. No test file is authored or run yet. Browser live/replay stays on its existing authorized SSE path and is outside this bridge fixture.

This metadata-only producer does not verify REL-005. It also does not demonstrate automatic retry or retry exhaustion. Candidate mapping is not authorization to edit; Data, Interactive and Main reviews remain prerequisites.
