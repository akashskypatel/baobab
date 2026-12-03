# Runtime and inference contract review packet

**Status:** proposal for producer and consumer review; not a runtime claim or authorization to wire or execute.

**Source baseline:** `7ed316e8925bc643ac9b770143dff2639dda75a4`.

## First increment and blocker

The first safe increment is contract preparation for `boundaries` and `inventory`, with the downstream `engine` and `capacity` interfaces represented below for consumer review. There is also an existing narrow inventory/preflight check ready for separate approval, described under “Reference input preflight.” No live `RuntimeIdentity` producer exists in this checkout. A sound producer must bind the configured endpoint and live server instance to the actually loaded model, tokenizer, and active adapter/configuration. Source currently has no attestation source for those facts. A local path, configured model name, server `/v1/models` alias, or historical run cannot supply that binding. Implementing a producer or allowing an identity-shaped caller object to enable support would claim trust the source cannot establish.

This packet therefore proposes shapes and examples only. All values containing `fixture:` or `example.invalid` are synthetic. No model, server, endpoint, hardware, or provider was accessed. Existing sequential text behavior remains unchanged.

## ComponentBoundary v1 examples

The contract register lists `owner`, `operation`, `transport`, `version`, and `offlineBehavior`. Proposed source-level types: `owner` and `operation` are stable nonblank strings; `transport` is a discriminated object; `version` is a contract-version string; `offlineBehavior` is an explicit enum/string. All are required and non-null. They have no physical units. Contract version lifetime is until request/result/error/cancellation or offline behavior changes incompatibly; a worker implementation can change without changing the published contract.

Concrete **demonstrated transport** already documented in `INTERFACE.md`: the Pi extension posts registration metadata and code/token hashes to the local Fastify `POST /api/pi/pairings` boundary. It sends no session text in that request. The API route is required for pairing, but ordinary Pi operation continues if Baobab is unavailable. This is an existing TypeScript-to-TypeScript HTTP boundary, not the required TypeScript/Python worker interface. The record `version` below is a proposed ComponentBoundary contract version, not a claim that the existing route has a protocol version.

```json
{
  "owner": "pi-extension",
  "operation": "register-pairing",
  "transport": { "kind": "http", "method": "POST", "origin": "http://127.0.0.1:3001", "path": "/api/pi/pairings" },
  "version": "component-boundary:v1",
  "offlineBehavior": "pairing-unavailable; ordinary-pi-continues"
}
```

Rejected example: same operation with `transport.origin = "http://0.0.0.0:3001"` or an unrecognized `component-boundary:v1` record version. Reject before sending credentials or session content as `boundary_not_allowed` / `contract_version_mismatch`; the latter labels are proposed boundary errors, not observed route errors. A non-loopback origin violates the documented local-service boundary.

Proposed **TS/Python worker contract**, not demonstrated transport:

```json
{
  "owner": "training-worker",
  "operation": "train-job-lifecycle",
  "transport": { "kind": "local-process-jsonl", "request": "stdin", "response": "stdout" },
  "version": "TrainingWorker v1",
  "offlineBehavior": "local-worker-required; return-structured-unavailable-error"
}
```

JSON Lines over a local process is a minimal proposal for structured requests, results, errors, and cancellation. No worker executable, process protocol, or TS/Python exchange implementing it was found. Replacing this proposal with another local transport requires the same versioned request/result/error/cancel behavior. A rejected worker result with a different protocol version or malformed response is `worker_protocol_mismatch`; this is a proposed rejection, not a current runtime observation.

## Proposed RuntimeIdentity v1 producer shape

The ticket register lists six fields. The approved boundary and `LLAMA_CAPABILITIES.md` also require canonical endpoint, live server instance, selected served alias, actual loaded model, tokenizer, adapter, and configuration binding. Consumers cannot safely use only the six listed fields. Proposed producer record fields:

| Field | Proposed type | Units / nullability | Meaning and lifetime |
|---|---|---|---|
| `endpointIdentity` | opaque `string` | no units; required | Fresh binding key. Changes on server restart, endpoint reassignment, or any capability-relevant binding change. |
| `serverInstanceIdentity` | opaque `string` | no units; required | Identifies the live server instance; must not be inferred from URL or reusable PID alone. |
| `canonicalEndpoint` | normalized URL `string` | no units; required in producer-private record; do not expose to consumers by default | Producer retains the canonical URL (scheme, host, effective port, normalized base path) to compare the current target. Credentials, if any, are forbidden in this field. |
| `servedAlias` | nonblank `string` | no units; required in producer-private record; do not expose to consumers by default | Exact selected alias verified in the live server's served-model list. Alias is not model identity and cannot replace the loaded-model digest. |
| `engineVersion` | `string` | no units; required | Version/build of the server serving the bound endpoint. |
| `framework` | `string` | no units; required | Framework name, e.g. `llamacpp`. |
| `modelDigest` | lowercase SHA-256 `string` | 64 hex chars; required | Digest attested for the model actually loaded by this instance. |
| `tokenizerRevision` | `string` | no units; required | Revision attested for the tokenizer actually used by the bound server. |
| `activeAdapter` | discriminated union: `{state:"loaded", revision:string}` or `{state:"verified_absent"}` | no units; required | Unknown adapter state is not a valid active identity. |
| `configurationRevision` | opaque `string` | no units; required | Revision/fingerprint of capability-relevant launch, template, and active configuration. |
| `device` | `readonly string[]` | device identifiers; required, may be empty only if verified | Device assignment for the serving instance; not a capacity measurement. |
| `compatibilityEvidence` | `readonly string[]` | evidence references; required and nonempty for claims | Method/environment/outcome references for compatibility observations; freshness is scoped to this identity. |

These fields extend the ticket's existing list. The producer retains `canonicalEndpoint` and `servedAlias` in a trusted, private attestation record and compares both, plus server-instance/model/tokenizer/adapter/configuration evidence, whenever it refreshes identity. It emits a new opaque `endpointIdentity` if any binding changes. Consumer reports receive only the opaque identity and model digest; they do not need the endpoint URL or alias. The producer/contract owner must decide whether these fields are nested and versioned separately or added to RuntimeIdentity v1 before consumers bind. Unknown or unverifiable values should produce no usable identity, rather than a partially nullable identity.

### Synthetic producer examples

Valid **shape only**, not proof of a real runtime:

```json
{
  "endpointIdentity": "fixture:server-instance-17-config-4",
  "serverInstanceIdentity": "fixture:process-instance-17",
  "canonicalEndpoint": "http://127.0.0.1:9931/",
  "servedAlias": "fixture:gemma-2b-f16",
  "engineVersion": "fixture:llama.cpp-build-12753",
  "framework": "llamacpp",
  "modelDigest": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  "tokenizerRevision": "fixture:tokenizer-rev-3",
  "activeAdapter": { "state": "verified_absent" },
  "configurationRevision": "fixture:config-4",
  "device": ["fixture:cpu"],
  "compatibilityEvidence": ["fixture:evidence:loaded-model-binding-1"]
}
```

Rejected producer input: `{ "endpoint": "http://127.0.0.1:8080", "model": "google/gemma-2b" }`. Reject as proposed producer reason `identity_unattested`: configured URL and requested model do not attest the live server instance, selected served alias, loaded model digest, tokenizer, adapter, or configuration. Do not create an active identity or capability permission from it.

Rejected stale input: the preceding synthetic identity after restart, canonical endpoint change, served alias change, or adapter/template change. Reject as proposed producer reason `identity_stale`; mint a new endpoint identity only after the producer re-attests every required binding. Historical evidence remains historical.

## Existing CapabilityReport v1 producer examples

`src/llama-capabilities.ts` already defines this source-only shape. `operation` is a `LlamaOperation` enum string; `support` is `supported | unsupported | unknown`; identity and digest are strings for an observation and nullable for `unknown`; `evidenceRef` is a nonblank string for an observation and null for `unknown`. SHA-256 digests use 64 lowercase hex characters. These are in-process TypeScript types, not a wire or persistence schema.

Valid **fixture observation** for the exact synthetic identity above:

```json
{
  "endpointIdentity": "fixture:server-instance-17-config-4",
  "modelDigest": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  "operation": "prefix_continuation",
  "support": "supported",
  "evidenceRef": "fixture:evidence:prefix-continuation-1"
}
```

Rejected producer example: use that observation for `state_restoration`, or after server restart/configuration change. The producer may record internal proposed reason `operation_mismatch` or `identity_mismatch`, but these are not fields or return values of the evaluator. `evaluateLlamaCapability` returns its existing API shape. For an active binding whose identity changed to `fixture:server-instance-18-config-4` while the observation remains the old one, the complete actual-shaped result is:

```json
{
  "report": {
    "endpointIdentity": "fixture:server-instance-18-config-4",
    "modelDigest": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    "operation": "prefix_continuation",
    "support": "unknown",
    "evidenceRef": null
  },
  "allowed": false,
  "limitation": "There is no matching capability evidence for this operation on the active llama.cpp endpoint and model."
}
```

A measured unsupported observation must carry matching identity, operation, and nonblank evidence reference; a failed request by itself is not evidence of unsupported behavior.

## Proposed ResourceReservation v1 examples

The ticket lists `configId`, `requestedTokens`, `grantedTokens`, `devices`, `expiry`, and `denial`. Proposed types: opaque required string `configId`; nonnegative integer token counts in tokenizer tokens; required `devices` string array (empty on denial); UTC RFC 3339 `expiry` on grant and null on denial; null `denial` on grant and a nonblank stable reason on refusal; integer `grantedTokens` on grant and null on refusal. Add a `runtimeIdentityRef` to bind admission to the current RuntimeIdentity. A proposed opaque `reservationRef` is needed to release a grant safely; it is absent from the ticket's field list and remains pending owner review. These additions need the capacity contract owner's review. This contract is not implemented and measured capacity must come from the capacity owner, bound to the current RuntimeIdentity.

Valid **fixture shape only**:

```json
{
  "runtimeIdentityRef": "fixture:server-instance-17-config-4",
  "configId": "fixture:config-4",
  "requestedTokens": 1024,
  "grantedTokens": 1024,
  "devices": ["fixture:cpu"],
  "expiry": "2026-12-02T18:10:00Z",
  "denial": null,
  "reservationRef": "fixture:reservation-17"
}
```

Rejected fixture: with the same synthetic CPU runtime/config, request 8192 when the matching context limit is 4096. Full refusal:

```json
{
  "runtimeIdentityRef": "fixture:server-instance-17-config-4",
  "configId": "fixture:config-4",
  "requestedTokens": 8192,
  "grantedTokens": null,
  "devices": [],
  "expiry": null,
  "denial": "context_capacity_exceeded",
  "reservationRef": null
}
```

The refusal allocates nothing. Also reject if the config/runtime identity is stale or a requested device is unavailable. These denial strings are proposed ResourceReservation reasons, not current extension error codes.

Prompt/completion budget proposal: define `requestedTokens` for one branch as the tokenized, post-template prompt plus that branch's maximum requested completion tokens. The valid fixture represents 768 prompt tokens + 256 completion tokens = 1,024. This matches the current single-branch guard in `src/extension.ts`, which obtains `n_ctx`, sends prompt content through `/apply-template` then `/tokenize`, and rejects when `inputTokens + maxOutputTokens > contextTokens`. This is context admission, not measured GPU/RAM capacity. For multiple branches, the context requirement remains per branch, while aggregate possible output work is the sum across branches. The extension currently queues branch 2 behind branch 1, so the aggregate token-work cap is not simultaneous context occupancy. `ResourceReservation v1` has no branch count or aggregate-work field, so its multi-branch semantics need owner agreement. Device assignment is a separate dimension: `devices` names exact selected devices, and each device's available memory/compute must be assessed against measured requirements and configured concurrency; device memory is not interchangeable or continuous across GPUs.

Ownership reviewed by Main: Runtime owns the application grant, expiry, release, and job/attempt binding to the actual runtime/model/config; Main owns shared host reservations; Learning owns trainer identity, compatibility, and conversion evidence; Interactive owns capability and exact destination/context consent before prompt-bearing templating, followed by authoritative token count and current grant before inference; Data owns underlying access decisions. The app must not create a second host-level reservation ledger.

Remaining reviewable lifecycle details: the registered fields have no unique reservation ID or release outcome. A proposed opaque `reservationRef` is needed so Runtime can release idempotently after dispatch failure, cancellation, or completion, and reject a stale reference without affecting a replacement grant/job/attempt. Operator-facing telemetry must omit the release reference. Resolve these details with Runtime and operator UI before binding. Do not invent or acquire shared devices, ports, processes, or reservations in this increment.

## Reference input preflight

This is an independent inventory slice; the RuntimeIdentity trust blocker does not block path/file preflight. `functional-tests/ReferenceInputPreflight.ps1` defines `Assert-UsableReferenceInputFile`. `PiCandidateBoundary.ps1` dot-sources it at line 17 and, in full-model mode, checks the selected `-LlamaServerPath` and `-ModelPath` before hash validation and before starting the server. It separately tests the selected `-ChatTemplatePath` and pinned hash. These CLI parameters are the existing configurable inventory/preflight surface for that test runner; they do not supply product lifecycle configuration. Its no-model modes skip those model inputs. `ReferenceInputPreflightCheck.ps1` dot-sources the helper and has no other repository caller; no execution result for this focused check was found in the reviewed SRS evidence.

The helper rejects blank/missing paths, directories, empty files, and files that cannot be opened/read. It opens with read access and shared-read, reads one byte, then closes. The caller separately verifies exact model/template SHA-256. This does not validate PE executable format, GGUF structure, tokenizer compatibility, or a live server's actually loaded inputs. It is test-runner preparation, not product configuration support. No configurable path setting or consumer of such a setting was found in the application source. SRS ARC-018 also records that the specified directory differs from the installed executable path and remains in progress.

Narrow inventory verification surface: use the existing configurable runner parameters to check each selected server/model/template path before the runner starts a server; the full runner also checks model/template digests. Keep ARC-018 product path configuration and persistent/user-facing lifecycle support open until an actual application consumer and config owner exist. The helper alone does not validate tokenizer path/identity, model format, executable format, active server association, or training input compatibility.

The focused functional check is source-ready for approval as a **synthetic helper check only**. Exact command (not run):

```powershell
& 'C:\Program Files\PowerShell\7\pwsh.exe' -NoProfile -File .\pi-baobab\functional-tests\ReferenceInputPreflightCheck.ps1
```

It creates a GUID-named `AGENT-reference-input-check-*` directory under `$env:TEMP`, writes tiny synthetic files, checks valid/missing/directory/empty/blank/locked cases, and removes the files and directory in `finally`. One PowerShell process exits after the check. It uses no model, network, port, GPU, or shared host reservation. Expected duration is one short local process; no measured duration is claimed. Evidence would be source-backed synthetic helper behavior only, not ARC-018 configured-path acceptance or actual model/executable compatibility. The command requires explicit execution approval.

Reviewed-source SHA-256 pins: `ReferenceInputPreflight.ps1` `D6666D1C70ADC409C6E3359FD7D5032919EA6B2D42CEB88EDB3F835DBFCF45A4`; `ReferenceInputPreflightCheck.ps1` `03B65E21A75E407308686E1BBE01DC05CC491DFA95CE22FD51431AE1C4C98B17`; `PiCandidateBoundary.ps1` `C4C32356E85B79768DD1E84BD9B6EE919289C7F6ECE6DAD72C8C7182484D8F39`; `src/extension.ts` `2F7B472BAE19F76445AC7CFFC046EC670230368F55EE0C62F9145B11805C8392`; `docs/INTERFACE.md` `EA011646022B88D221AA23439930CE270645CEF9300298975CE678F884B2FCEF`.

## Consumer handoff and unresolved semantics

Requested consumers for RuntimeIdentity: engine, capacity, train-config, bench, metrics, release, and Learning Sol. Requested consumers for ResourceReservation: generate, train-config, operator-ui, and Learning Sol. Learning Sol is a requested addition; this worktree does not edit the shared epic `contracts.json`.

Ownership decisions circulated by Main: Runtime owns the application grant/expiry/release and inference job/attempt binding to actual runtime/model/config; Main owns shared host reservations; Learning owns training identity, compatibility, and adapter conversion evidence; Interactive owns capability and exact destination/context consent before prompt-bearing `/apply-template`, then authoritative post-template token count and current grant before inference; Data owns underlying access decisions. These ownership assignments are recorded for review and do not establish implementation readiness.

Resolve before wiring:

- How the trusted producer proves actual loaded model/tokenizer, active adapter or verified absence, live instance, canonical endpoint, selected served alias, and configuration, and how operation-specific evidence is obtained/refreshed. CapabilityReport already has an `operation` field and its evaluator requires a matching observation; the open issue is the trusted evidence source and refresh lifecycle, not operation specificity.
- Whether RuntimeIdentity's six registered fields stay top-level or gain a separately versioned binding section; whether missing identity is represented by no identity or a nullable failure record.
- Expiry clock/unit and whether equality at expiry means expired.
- Whether grants can be reduced, how a reduced amount is disclosed before dispatch, or whether grants are all-or-nothing.
- Exact use-time RuntimeIdentity/config revalidation and invalidation after runtime/config changes.
- Idempotent release on dispatch failure, cancel, and completion; a stale release reference must not affect a replacement job/attempt grant. Omit release refs from operator telemetry.
- Whether per-branch `requestedTokens` plus an aggregate multi-branch work field is accepted, and how counts use the bound tokenizer. Current candidate guard counts post-template prompt plus requested completion per branch; sequential branch scheduling makes aggregate work distinct from simultaneous context occupancy.
- Training-specific limits: sequence-token budget; framework-supported GPU and system-memory limits with units and exact device grants; bind each grant to the actual training runtime/model/config and consuming job/attempt; distinguish expiry before start from renewal/expiry in use; idempotently release after completion/failure/cancel.
- A serving GGUF does not establish trainer weights or tokenizer identity. Learning supplies explicit trainer identity and adapter conversion/compatibility evidence; inference identity cannot substitute.
- Device identifiers and capacity accounting across inference and training. Main owns shared host reservation orchestration. Do not treat multiple device memories as one continuous device.
- Before any prompt-bearing `/apply-template`, Interactive must verify capability plus exact destination/context consent; after templating, use authoritative token count and current grant before inference. Data owns the underlying access decision. This sequence is proposed future behavior, not current behavior.
- Whether `reservationRef` is returned only to its Runtime consumer and omitted from logs/operator telemetry; how expiry differs from release in any safe operator-visible status.

## Evidence classification and execution gate

- **Real runtime evidence:** none. No model/server/provider/device was used.
- **Partial source evidence:** source inspection confirms the pure CapabilityReport evaluator, existing synthetic decision fixture, and preflight callers described above. The earlier capability check was not rerun.
- **Executed substitute evidence:** the single owner-approved `ReferenceInputPreflightCheck.ps1` run passed on baseline `7ed316e8925bc643ac9b770143dff2639dda75a4`, using helper SHA-256 `D6666D1C70ADC409C6E3359FD7D5032919EA6B2D42CEB88EDB3F835DBFCF45A4` and checker SHA-256 `03B65E21A75E407308686E1BBE01DC05CC491DFA95CE22FD51431AE1C4C98B17`. Exit `0`; output: `Reference input preflight synthetic checks passed.`; elapsed `2.4292575` seconds. It covered only the helper's generated valid/missing/directory/empty/blank/locked file cases. Its `finally` block disposes the locked-file handle and removes fixture files/directory; no separate post-run filesystem probe was made. This is not configured installed-input, product lifecycle, ARC-018, model-format, or compatibility evidence.
- **Unexecuted:** runtime identity production, product configured-path acceptance, model/tokenizer/adapter attestation, capability enforcement against a live endpoint, reservation admission/release, builds, integration tests, benchmarks, and runtime probes.

Only the one approved focused helper-check command was executed. No build, integration, model, server, benchmark, or shared-resource command was run or is proposed.

## Source-only work that can advance without live RuntimeIdentity

- **Inventory:** use the existing configurable `PiCandidateBoundary.ps1` inputs as the narrow runner-level preflight surface. Keep product path settings and lifecycle support open until a real application consumer/config owner exists. The currently proposed synthetic helper check is not actual installed-input verification.
- **Bench:** map existing gBench r4 records to a proposed `BenchmarkRun` source contract, compare recorded conditions against EVL-017/018, and classify r4 as a serving sample rather than a baseline. Do not rerun gBench or synthesize a baseline.
- **Metrics:** draft `Measurement v1` units/nullability for PRF-001–012; distinguish observed values from unavailable values and model capability from serving performance. Keep thresholds open until matched repeat measurements exist.

These are source/document review proposals only. No code, benchmark, or live inventory run is authorized by this packet.

## Conditions for a credible live RuntimeIdentity producer

1. Obtain the canonical endpoint from a trusted configuration owner, normalize it, and exclude credentials from identity/evidence records.
2. Bind that endpoint to a non-reusable live server-instance identity; detect restart/replacement rather than relying on URL or PID alone.
3. Attest the selected served alias and associate it with the actual loaded model digest; neither a local file hash nor `/v1/models` alias alone suffices.
4. Attest the tokenizer actually used by the server and distinguish it from client-side cached metadata.
5. Attest active adapter revision or verified absence and the capability-relevant launch/template/configuration revision.
6. Retain endpoint and served alias privately, compare all binding components on refresh, rotate the opaque identity on any change, and fail closed for incomplete/conflicting/stale evidence.
7. Attach operation-specific evidence with method, environment, outcome, source/runtime binding, and freshness; re-resolve the binding immediately before gated dispatch.
8. Invalidate on server restart, endpoint remap, model/tokenizer/adapter/config change, and expose only the minimum opaque identity consumers require.

These are prerequisites, not claims that the current stack can meet them without more source and runtime evidence.

## Local review candidate scope

No staging or commit occurred. If Main approves a local documentation commit after review, the exact candidate is this packet only:

```powershell
git add -- pi-baobab/docs/RUNTIME-INFERENCE-CONTRACT-REVIEW.md
git commit -m "docs: clarify runtime and inference contract review"
```

Keep `RUNTIME-INFERENCE-TODO.md` outside the merge candidate. No shared epic artifact, ticket, source code, SRS tracker, or test file is in this candidate.

## Additional-engine deferral

The existing `engines` ticket already covers INF-002 and TRN-010, §23.7 initial-stack acceptance, and separate authorization. No duplicate deferred ticket is warranted. No additional engine, adapter, or test was added.
