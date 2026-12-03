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

## Consumer handoff supplement (bounded review complete; formal binding open)

Main completed bounded Release/Production disposition review; Interactive and Runtime/Learning approved claim-relative semantics. Formal contract binding and retention policy remain open. The five-field register shape stays unchanged. Within those fields, identify the affected interface/source version, one consumer and one change/source pin; `verificationRef` resolves to exact evidence for an execution claim, including substitute execution, or an immutable not-run disposition locator. A producer fixture does not qualify every consumer.

| Consumer | Current disposition | Evidence pointer | Limit/next proof |
|---|---|---|---|
| Bridge producer `POST /sessions/candidates/status` | Substitute-tested pass for bounded response serialization | Mainline `1ca16149`; server source blob `cdde3d585aad00ed511254291c47f0e4265d4ecd`; fixture blob `6730df46bc4270528b9f6921b9336466bdbab724`; image `sha256:df80d46f3265a07506236060468312b85f32da29994f6f57a59fbbadbc438ed2`; second approved Docker invocation exit 0, ~3.1 s, no output; summary-linked only via `assurance-notes/maintenance-evidence-slice.md` because no raw fixture output digest/step receipt was preserved. | Synthetic bridge route only; not consumer binding, output resolver, REL-005 or retry exhaustion. |
| Pi extension reader `readCandidateSetStatus` / `applyCandidateSetStatus` | Compatible by source inspection; actual integration unrun | `pi-baobab/src/extension.ts` source blob `2a83a4816ab95fb49808220740f424731aba51be`; source inspection only. Not-run runtime disposition locator: this section in `assurance-notes/acceptance-reconciliation.md`; no execution receipt exists. | Add actual Pi/bridge consumer observation after Main authorizes runtime integration. |
| Browser SSE/parser | Unchanged by source inspection; runtime unrun | `candidatePayload` source blob `cdde3d585aad00ed511254291c47f0e4265d4ecd`; `src/api/piSessions.ts` parser source blob `a78323136ac43d26c6fad107e1933fa6cc2b6dbf`; source inspection only. Not-run browser disposition locator: this section in `assurance-notes/acceptance-reconciliation.md`; no browser execution receipt exists. | Bridge fixture does not exercise SSE or strict parser. Verify separately if browser payload/interface changes. |
| Terminal (`terminal-consumer-disposition`) | Not bound and unverified in this integration slice | Historical not-run disposition: commit `5e7b4f5a669b72c9dda4244064ff7a6bb6a4af83`, `assurance-notes/acceptance-reconciliation.md`, Consumer handoff supplement, row Terminal. Canonical disposition: this document at its integrated commit, row `terminal-consumer-disposition`. | No terminal consumer binding/evidence is present in this reviewed change; do not infer global absence or parity. |

The bounded Main Release/Production disposition review is complete; formal consumer contract binding remains open. Qualification consumes real-stack claims. No contract binding or retention approval is implied.

### VerificationScope claim rules and examples

Keep `realOrSubstitute` binary and claim-relative. If one run combines actual Pi with a synthetic provider, split the record into separate claims/steps: actual Pi transport/extension behavior may be classified real for those observations, while model/provider behavior remains substitute. `isolatedInputs: true` describes test isolation; it does not establish source provenance, device identity or model identity.

For every execution claim (real or substitute), link an immutable VerificationRecord/receipt ID or locator plus digest and exact step pointer. A not-run claim instead links an immutable planned/disposition locator and must not resemble an execution receipt. A separate linked execution record should preserve applicable configuration, tool/version, device, source pin, endpoint/model/tokenizer/adapter/template, training base/dataset/version/split, and evaluation held-out set/candidate/baseline/criteria. Existing SRS §21.4 narrative summaries without raw receipt digest and step pointer are summary-linked evidence, not schema-conforming VerificationRecords. This applies to the bridge exit-0 example and other summarized outcomes unless a matching immutable receipt is available. Omit only fields that do not apply and state why. A missing, detached, or pin-mismatched record cannot qualify the claim. `real` means the named real component was exercised; it does not mean pass. Real qualification additionally needs complete applicable source/config/model/device provenance. `not-run` links an immutable plan/disposition locator, never an execution receipt. Isolation does not establish provenance.

Illustrative claim classification only (not final conforming records): the summary-linked bridge status route result may be described as substitute evidence for serializer/authorization assertions, with limits excluding browser/Pi/model/retry/REL-005. Actual Pi 1.6.1 with a synthetic provider may support only the observed Pi protocol steps as real and provider/model steps as substitute. To become a conforming record, each execution claim still needs its own immutable receipt ID/locator, digest and step pointer; raw receipt linkage is absent for the summarized route result.

Rejected example: one scope record labels the mixed Pi/synthetic-provider run `real`, says `isolatedInputs: true`, and claims FV-049/model generation passed, while the linked record lacks provider/model/tokenizer/template pins. Reject: isolation does not establish provenance, and the real model claim has no matching execution evidence.

### Protected-read prerequisite update

The protected file-text design remains blocked before route implementation: Data has not approved credential transport/storage, authoritative policy/source of identity and scope, revocation ordering, or migration for existing callers and preview/fallback paths. Do not treat draft audit semantics as permission to modify the route or schema. Resolve those prerequisites with Data/Main before binding an AuditRecord or claiming protected-read coverage.
