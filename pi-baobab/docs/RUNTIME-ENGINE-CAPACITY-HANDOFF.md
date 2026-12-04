# Runtime engine→capacity handoff: owned local llama.cpp instance

**Status:** source-only owner handoff for review. Worker HEAD `95dced1388b199083c4bae8d276691546e829b0b`; inspected source revision `15c74da4f4ed23fe0c51bcd2a21941553f81e5f1`. No live binding, benchmark, trainer, probe, hash rerun, resource request, policy change, staging, or integration. This note preserves all existing untracked drafts and does not edit shared contracts or consumer-owned routes.

## Inspected source pins

| Path | Inspected revision | Git blob / digest | Role |
|---|---|---|---|
| `pi-baobab/functional-tests/PiCandidateBoundary.ps1` | `15c74da4f4ed23fe0c51bcd2a21941553f81e5f1` | `15581f0e95a8f7f0493b800858d2301835f76f16` | Exact-source owned llama.cpp launcher lifecycle and cleanup evidence. |
| `pi-baobab/functional-tests/ReferenceInputPreflight.ps1` | `15c74da4f4ed23fe0c51bcd2a21941553f81e5f1` | `b3800db347dbf561c40bf3c6e48c31bcb3710ed2` | Selected input readability plus approved model/template digest pins. |
| `pi-baobab/src/llama-capabilities.ts` | `15c74da4f4ed23fe0c51bcd2a21941553f81e5f1` | `3305af7b0aee59841bd9da7048905203d33b42d0` | Pure CapabilityReport evaluator; consumes identity, does not produce it. |
| `pi-baobab/functional-tests/llama-capabilities.check.ts` | `15c74da4f4ed23fe0c51bcd2a21941553f81e5f1` | `72b751df1d6c6b0c89e40f27103fbf69c1e6930d` | Synthetic decision-only checks for stale/mismatched identity and operation evidence. |
| `pi-baobab/src/extension.ts` | `15c74da4f4ed23fe0c51bcd2a21941553f81e5f1` | `2a83a4816ab95fb49808220740f424731aba51be` | Candidate endpoint discovery, `/props`, `/apply-template`, `/tokenize`, and `streamSimple` client path. |
| `pi-baobab/docs/RUNTIME-INVENTORY-EVIDENCE.md` | `15c74da4f4ed23fe0c51bcd2a21941553f81e5f1` | `5d9c838a296320be24cf2ed49d08c40e694f5bf9` | Historical file/run evidence and explicit RuntimeIdentity gaps. |
| `pi-baobab/docs/LLAMA_CAPABILITIES.md` | `15c74da4f4ed23fe0c51bcd2a21941553f81e5f1` | `62d252aaaf5e0be87e91812f49322ca74bd5b74c` | Consumer trust/lifetime rules for CapabilityReport. |
| `pi-baobab/docs/RUNTIME-INFERENCE-CONTRACT-REVIEW.md` | `15c74da4f4ed23fe0c51bcd2a21941553f81e5f1` | `9d658e102fc01250d2049027fe034d5166081bee` | Proposed RuntimeIdentity/ResourceReservation shapes and rejection examples. |
| `pi-baobab/docs/SRS.md` | `15c74da4f4ed23fe0c51bcd2a21941553f81e5f1` | `47fc2fb68ebf08ee4af1caa3b6238286514bbf32` | Inspected source-revision SRS evidence rows; worker SRS blob `f9759dd7885ca3ecddfee0971e3561db41fb98f3` differs and is not cited for these rows. |

## Launch-record inputs from existing source

For a **managed local launcher bridge** only, the existing `PiCandidateBoundary.ps1` full-model path is the closest exact-source lifecycle evidence. It records launch inputs and observations; it does not by itself prove the HTTP responder is that handle because listener/socket provenance and remap race remain. Treat these as launch-record inputs, not a bound endpoint generation.

- Preflight checks executable readability and validates model/template pins before exiting without launching a server: the `-PreflightOnly` switch is in `PiCandidateBoundary.ps1` and calls `Assert-ApprovedCandidateInputs` in `ReferenceInputPreflight.ps1`; the synthetic preflight check verifies no full-run temp/evidence paths are created. Only the non-preflight full-run path proceeds to launch.
- The full-run path launches an owned `llama-server.exe` with explicit loopback args: `--host 127.0.0.1`, `--port`, `--ctx-size 512`, `--parallel 1`, `--n-gpu-layers 0`, `--alias`, `--jinja`, `--chat-template-file`, and `--log-file`, under a task-owned temp working directory and `AGENT_WORKSTREAM` tag.
- The full-run path records process/descendant inventory, waits for `/health` readiness within a bounded deadline, reads `/props` and asserts `default_generation_settings.n_ctx == 512`, then in `finally` kills only the owned process tree, saves stdout/stderr/log evidence, verifies the listener closed, and verifies owned processes exited. These observations are launch-record inputs for a future binding; they still need proof that the HTTP responder is the owned handle.

That evidence can supply launch-record inputs for a managed instance: launch ID, owned process instance, configured loopback endpoint, configured alias, launch args, template digest, observed `/health` and `/props` values, and cleanup status. It cannot by itself prove the loaded model digest, server tokenizer revision, active adapter state, full engine build/version, real device capacity, or responder identity.

The candidate client path in `extension.ts` is weaker evidence: `parseCandidateRequest`/`localOriginFetch` restrict requests to a loopback origin with no credentials/query/redirect, `listCandidateModels` requires exactly one `/v1/models` entry matching the configured model id and reads `/props` `n_ctx`, and `candidateInputTokenCount` uses `/apply-template` then `/tokenize` before `streamSimple`. These are client observations for dispatch safety; they are not authoritative RuntimeIdentity attestation.

`llama-capabilities.ts` only evaluates whether a supplied `endpointIdentity`/`modelDigest` pair matches a current operation observation. Its synthetic check proves decision behavior for stale endpoint identities after restart/adapter/template change; it does not mint identity or authorize live operations.

## Fields still needing authoritative attestation

| RuntimeIdentity field | Existing evidence that helps | Still missing authoritative attestation |
|---|---|---|
| `endpointIdentity` / launch generation | Launch-record inputs: owned process instance, args, health/props, cleanup | Owner-approved rotation rule, proof the HTTP responder is that handle despite listener/socket provenance and remap race, and use-time revalidation before dispatch/grant use. |
| `serverInstanceIdentity` | Owned PID/process tree and launch record | Stable process identity that survives PID reuse plus independent socket/responder binding; unavailable for current unowned endpoints. |
| `canonicalEndpoint`, `servedAlias` | Launcher-configured loopback origin and alias; `/v1/models` alias check | Producer-private canonicalization and proof the endpoint is the owned instance/responder. |
| `engineVersion` / `framework` | Installed binary diagnostic `1.1.0-dev` build `12753` commit `679d8677b`; historical framework `llamacpp` | Version/build/commit of the currently bound server process. |
| `modelDigest` | Approved F16 GGUF SHA-256 `865C522D53F5E84C0A79B39789F43E829023F3D6DEA9D92F5DAD7451CBAC7E5A` | Proof the running server loaded that exact file, not merely that the file exists. |
| `tokenizerRevision` | HF snapshot `9cf48e52b224239de00d483ec8eb84fb8d0f3a3a` as client metadata | Tokenizer revision actually used by the bound server. |
| `activeAdapter` | Current launch args show no adapter flag | Verified loaded adapter revision or verified absence bound to the same instance/config. |
| `configurationRevision` | Launch args, template digest, `/props` `n_ctx`, env tag | Canonical fingerprint of all capability-relevant launch/template/config values. |
| `device` | `--n-gpu-layers 0` indicates CPU intent for the historical/owned launch shape | Actual device assignment and measured capacity from Main/host evidence. |
| `compatibilityEvidence` | Historical smoke/r4/gBench run records | Fresh operation-specific evidence bound to the current `endpointIdentity`. |

## Freshness and use-time invalidation

Proposed rule for review: mint a new `endpointIdentity`/launch generation whenever the owned process instance, canonical endpoint, served alias, loaded model, tokenizer, adapter state, or capability-relevant configuration changes. Re-resolve the binding immediately before capability-gated dispatch and again before grant use. If RuntimeIdentity/config/destination changes after prompt-bearing `/apply-template`, invalidate the templated prompt, consent binding, token count, and grant when they depend on that binding; recheck capability, re-consent if destination/context changed, re-template and retokenize under the current binding, and obtain a fresh grant or deny before inference.

For new capability-gated paths only, negative examples that must stay denied; existing sequential candidate behavior is unchanged:

- **Before restart:** identity `launch-A` at `http://127.0.0.1:9931` is valid only for process instance A. After A exits and a different process listens on the same URL with the same alias/model args, `launch-A` evidence and any `launch-A` grant are stale; same URL is not identity.
- **After restart, same URL:** a new owned launch `launch-B` requires fresh attestation. Historical r4/gBench/smoke evidence remains historical and cannot enable operations on `launch-B`.
- **Same URL, unowned endpoint with no trusted attestation:** an endpoint not launched/owned by the managed bridge and lacking trusted attestation cannot mint RuntimeIdentity even if `/v1/models` and `/props` match. Missing launch-generation/process ownership keeps support `unknown` and denies prompt-bearing operations on new capability-gated paths for that endpoint.
- **Grant while work may still run:** expiry or owner restart invalidates authority for new work but does not free capacity. Keep the reservation quarantined/in-use until stop/idle is confirmed or an external fence proves the old operation cannot continue; a stale `reservationRef` cannot release a replacement grant, and cancel request alone does not release.

No synthetic state may permit new live operations. Fixture identities in `llama-capabilities.check.ts` and labeled examples in docs are decision-shape evidence only; they cannot create RuntimeIdentity, a grant, or dispatch permission.

## Managed bridge vs external endpoints

A managed local launch may be necessary for the proposed narrow design, but it is not a universal prerequisite if a future independent trusted external attester exists. Such a bridge is a Runtime-owned process supervisor that starts/stops an owned llama.cpp instance and records launch-generation inputs: process tree, canonical loopback endpoint, args/digests, health/props, and cleanup. Even with those inputs, it still needs authoritative server evidence for loaded model/tokenizer/adapter/build and proof that the HTTP responder is the owned handle before those fields leave `unknown`.

External arbitrary endpoints, including the current user-supplied loopback candidate path, have no launch generation or process ownership. Without managed attestation or a future trusted external attester they remain descriptive client observations only; they must not be upgraded into RuntimeIdentity by URL, alias, `/v1/models`, file digest, or historical run evidence. This scope note preserves existing sequential candidate behavior: external-unknown denial applies only to new capability-gated paths.

## Code-increment assessment

No minimal independent code increment is justified yet. The blocker is authoritative attestation evidence and owner agreement on RuntimeIdentity/ResourceReservation fields, not missing evaluator logic. A later minimal increment could be a pure launch-record type plus fixture checks for generation invalidation, but only after owners approve the fields and evidence sources; it would not touch shared contracts or consumer-owned routes and would not start processes or contact endpoints.

## Dependencies for review

- Inventory owner: RuntimeIdentity v1 field/version shape and private canonical endpoint/alias handling.
- Engine owner: CapabilityReport operation evidence and enforcement boundary.
- Capacity owner plus Main: ResourceReservation v1, host reservation accounting, quarantine/fence semantics.
- Runtime: managed launcher bridge scope, launch-record inputs, responder-identity proof, use-time revalidation, grant binding.
- Interactive: capability and exact destination/context consent before prompt-bearing template application.
- Learning: separate training runtime/model/tokenizer/adapter identity; serving GGUF evidence is not trainer evidence.
