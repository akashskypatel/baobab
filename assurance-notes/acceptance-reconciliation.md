# Assurance parent-ticket acceptance reconciliation (review draft)

Baseline: SRS `1ca16149`, §21.1/§21.2/§21.4. Counts are baseline only and are not promoted here. No shared interfaces, SRS rows or ticket artifacts were changed.

## Verification parent

**Acceptance:** trace workflows to observable outcomes; record requirements, setup, environment, expected/actual, result, evidence, and limits. Distinguish actual, substitute, partial, failed, and unrun evidence; reuse valid evidence.

- **FV-001:** SRS §21.2 PI-001 row cites `pi-baobab/functional-tests/PiSessionBoundary.ps1` and receipt `C:\Users\Akash\.codex\evidence\AGENT_pi-session-boundary-95a49317c8dd4b089e560998dfcecf79\result.txt`: actual Pi 1.6.1 installed package locally and loaded extension, supporting installation. The same script exercises pairing, authenticated snapshots/SSE, revoke, session switching, then the approved pairing is cancelled by code before `/baobab disable` is invoked. This is not evidence of disable on an active pairing. Separately, SRS §21.4 `SyntheticStreamingOnly attempt 1` used actual Pi 1.6.1 with a synthetic loopback provider; generation 9 disabled an active set, aborted its request and prevented the queued branch from starting. `pi-baobab/functional-tests/PiCandidateBoundary.ps1:Test-SyntheticCandidateSetDisable` checks that authenticated snapshot access returns 401 after disable. The named receipt and SHA-256 are in that §21.4 row. This supports bounded active-sync disable behavior, not package-level extension enable/disable/re-enable or normal Pi/model behavior. Those remain unproven; Pi/Verification own any further proof.
- **FV-049–051:** requirements are detailed in SRS §20 lines 2741–2743 and initial gates in §23.7. ARC-016/021, R23/R24 and this assurance fixture are partial/supporting only; none is the complete real reference workflow. See gate-by-gate state in `assurance-notes/release-gate-inventory.md`; Release/Qualification own missing actual receipts.

Proposed VerificationRecord v1 typed examples (producer-owned draft, no consumer binding):

```json
{"requirementIds":["PI-001"],"scenario":"FV-001 install/load support (partial: enable/disable)","initialState":"Pi 1.6.1 installed; extension absent","environment":"Pi 1.6.1 on owner Windows system","expected":"Pi installs/loads extension; FV-001 also requires enable and disable behavior","actual":"install/load verified; the approved pairing had already been cancelled by code before the disable command; active-pairing disable effect and extension enable/re-enable are not proven","status":"partial","evidenceRef":"SRS §21.2 PI-001: AGENT_pi-session-boundary-95a49317c8dd4b089e560998dfcecf79/result.txt"}
```

```json
{"requirementIds":["FV-049"],"scenario":"claim full local integration acceptance from candidate status route fixture","initialState":"synthetic pairing and candidate rows","environment":"offline Fastify route fixture; no Pi/provider/model","expected":"actual llama.cpp/Unsloth generation, training, adapter load, evaluation and rollback","actual":"only bridge failure metadata route assertions passed","status":"pass","evidenceRef":"server/functional-tests/CandidateFailureRecordStatusCheck.ts; source cdde3d5; fixture 6730df4; image sha256:df80d46f3265a07506236060468312b85f32da29994f6f57a59fbbadbc438ed2; second Docker exit 0, ~3.1 s"}
```

Rejected example: the VerificationRecord above is invalid for the claimed FV-049 pass. The fixture has no Pi, provider, model, training, adapter conversion/load, evaluation or rollback; its passing result is limited to bridge status serialization and must not be associated as an FV-049 pass.

Proposed VerificationRecord fields: `requirementIds` nonempty string array; `scenario`, `initialState`, `environment`, `expected`, `actual`, `status`, `evidenceRef` required strings; `status` controlled `pass|partial|fail|not-run`. Evidence ref identifies a stable receipt/document locator for that run and is immutable for the recorded result; expiry/retention policy is unassigned. Rejection is an assessment about whether a result supports a proposed claim, not itself a verification status. A substitute-only pass must not support a real-stack claim. Consumers: Release and Production review it; Qualification supplies actual stack receipts; handoff through SRS §21.3 record and FV scenario.

## Maintenance parent

**Acceptance:** trace one changed shared behavior through consumers; record compatibility change, verification and unchanged acceptance criteria. Existing ChangeImpact v1 fields are `affectedInterface`, `consumer`, `compatibilityChange`, `verificationRef`, `decision`.

Proposed ChangeImpact v1 example: `affectedInterface` (required string, bridge response field set), `consumer` (required string, Pi extension `readCandidateSetStatus`/`applyCandidateSetStatus`), `compatibilityChange` (required string, additive nested failureRecord, state/errorCode unchanged), `verificationRef` (required immutable receipt locator), `decision` (required controlled text describing bounded outcome). Evidence pins: mainline `1ca16149`; server source `cdde3d5`; fixture `6730df4`; exact second-run receipt was pinned image Docker exit 0, approximately 3.1 seconds, no output. Record is one change/consumer evaluation; retention/identity semantics still need contract owner review. Review consumers: Main, Interactive, Release and Production. §21.3 evidence handoff records scenario, environment, expected/actual and gaps. Browser `candidatePayload`/`parseCandidateEvent` were unchanged by inspection only, not exercised in that fixture. No consumer binding, REL-005 or retry exhaustion claim.

## Test-policy parent

**Acceptance:** justify isolated checks; keep substitute limits explicit; do not use line coverage alone; protect data/resources; reserve resource-intensive workloads for separately approved configuration.

Proposed VerificationScope v1 example: `operation` required string; `realOrSubstitute` required enum `real|substitute`; `isolatedInputs` required boolean; `justification` required string; `claimLimit` required string. All fields non-null. One record covers one named operation and execution; identity/retention policy is not yet defined. Review consumers are Verification and Qualification; Release consumes the resulting scope/claim limit through §21.3 evidence records.

```json
{"operation":"candidate-failure-status-route","realOrSubstitute":"substitute","isolatedInputs":true,"justification":"Synthetic Fastify route fixture covers bridge auth and response metadata.","claimLimit":"No browser SSE, provider/model, retry exhaustion, partial resolver, REL-005 or release qualification claim."}
```

Rejected claim example: “This fixture verifies real llama.cpp retry exhaustion.” Reject: generated synthetic candidate input and the bridge route contain no llama.cpp/provider execution or configured retry policy. No consumer is bound to VerificationScope v1 yet.

## Owners and blockers

Verification owner owns FV-001 completion and scenario/evidence ledger. Pi owner supplies enable/disable workflow. Release/Qualification own FV-049–051 actual reference results; Main allocates model/hardware/gBench resources. Maintenance owner and relevant producer/consumer approve ChangeImpact semantics. Test-policy owner finalizes VerificationScope. All SRS statuses remain unchanged.
