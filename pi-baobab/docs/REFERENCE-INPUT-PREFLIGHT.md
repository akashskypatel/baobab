# Reference input preflight

## Purpose

`PiCandidateBoundary.ps1 -PreflightOnly` checks selected runner inputs before the full candidate runner setup. It uses the same `Assert-ApprovedCandidateInputs` function as full-model mode, so the file checks and approved model/template pins do not diverge.

Run this command from the repository root; its relative script path is resolved from the current directory.

Example invocation (not run against installed files):

```powershell
& 'C:\Program Files\PowerShell\7\pwsh.exe' -NoProfile -NonInteractive -File .\pi-baobab\functional-tests\PiCandidateBoundary.ps1 -PreflightOnly -LlamaServerPath '<path-to-llama-server.exe>' -ModelPath '<path-to-approved-gemma-f16.gguf>' -ChatTemplatePath '<path-to-reviewed-template.jinja>'
```

Supply `-LlamaServerPath` and `-ModelPath` explicitly. `-ChatTemplatePath` defaults to the reviewed generic base-text template path shown in the runner; pass it explicitly when using a different selection. The preflight returns an actionable missing, unreadable, empty-file, or digest error. It rejects `-PreflightOnly` combined with `-ControlsOnly`, `-SyntheticStreamingOnly`, or `-PartialOutputFailureOnly`.

This runner has no separate tokenizer-path input and does not validate a GGUF tokenizer. The historical gBench HF snapshot was client metadata; it does not establish the tokenizer loaded by a server.

## What it checks and reads

- The selected server file must be a readable, nonempty file. The preflight reads a byte; it does not hash, execute, or verify the publisher or PE format.
- The selected model must be a readable, nonempty file. The preflight computes SHA-256 and requires `865C522D53F5E84C0A79B39789F43E829023F3D6DEA9D92F5DAD7451CBAC7E5A`.
- The selected template must be a readable, nonempty file. The preflight computes SHA-256 and requires `AD5F8CB5867ACAB6983E73AA1E4CB14272D43ECF81F8B69B32A2483FEA15C05B`.
- On success, stdout reports the observed model and template digests from those same hash passes. Consumers do not need an additional model read to compare the pins.

The successful preflight hashes the full model file. The approved Gemma F16 file is recorded as 5,018,535,424 bytes. This check does not load the model, start llama-server or Pi, contact the Baobab API, enumerate host processes, check free memory, inspect ports/devices, or create runner temp/evidence paths. This is runner-level input readiness only; it does not establish active RuntimeIdentity, server-loaded model/tokenizer identity, product path persistence, or compatibility beyond the pinned file hashes.

## Verification evidence and limits

The helper-only synthetic check ran once on 2026-12-02. It covered a valid file, missing path, directory, empty file, blank path, and locked file. Exit 0; output `Reference input preflight synthetic checks passed.`; elapsed 2.4292575 seconds. Its `finally` block disposed the locked-file handle and removed its fixture files and GUID temp root. No separate post-run filesystem probe was made. This verifies only `Assert-UsableReferenceInputFile`, not selected-path wiring or installed inputs.

Runner-level CLI attempt 1 failed in cleanup: PowerShell could not prompt in `-NonInteractive` mode while removing a nonempty fixture child directory. Exit 1; elapsed 3.598 seconds; no pass line. The checker-owned GUID temp root was then resolved under `$env:TEMP`, removed, and verified absent. The inspection saw `child-profile\AppData` and `child-profile\AppData\Local`; deeper names were truncated, so their exact names and whether they came from PowerShell startup or runner activity are unknown.

Runner-level CLI attempt 2 failed in the checker wrapper while binding an array containing an empty string. The child runner did not receive the explicit blank path, the digest-mismatch case did not run, and the checker produced no pass line. Exit 1; elapsed 3.886 seconds; no cleanup error was reported, and no separate post-run filesystem probe was made.

After the checker was corrected to allow and assert explicit empty-string argv forwarding, one four-case synthetic CLI run passed. It covered conflicting run mode, omitted path, explicit empty path, and a synthetic model digest mismatch. Exit 0; output `Preflight-only synthetic CLI checks passed (mode conflict, omitted path, explicit empty argument, digest mismatch).`; elapsed 3.944 seconds. The checker preflight-read all three one-byte synthetic server/model/template fixtures; the model fixture's SHA-256 was checked and intentionally rejected, so no template hash was computed. It did not read any installed executable, actual model, or actual template. The checker verified no runner temp/evidence paths were created and removed its exact fixture files/directories in `finally`, then asserted its GUID root was absent. No separate post-run filesystem probe was made. No model load, server, Pi, API, port, memory, or device was accessed.

The positive pinned-file check was initially withdrawn. A later single approved preflight-only invocation exited 0, and its stdout receipt reported model/template digests matching the recorded pins. The receipt also reported `sourcePinsMatch: true`, but its helper source digest was malformed and inconsistent with the approved helper pin. Therefore, this run's input-digest result is recorded, but its positive acceptance remains provenance-unresolved. It did not start llama-server, load the model, or establish compatibility, RuntimeIdentity, tokenizer association, or model behavior. It was not repeated.

Product-level configurable path settings remain open until an application consumer and configuration owner are established.

## Source and synthetic check pins

Reviewed baseline: `a49dded1a9bf0fd36b1d503e56f4fd9bb251042c`.

| Source | SHA-256 |
|---|---|
| `functional-tests/PiCandidateBoundary.ps1` | `998926B248F05D01A1756B6B5C4C6BFC55F1A42ED89B863349BA969F4FEEFF18` |
| `functional-tests/ReferenceInputPreflight.ps1` | `B0C6BE7623068E81C620DB34C24059728B6F58D464204571A85D2961E0E41B9C` |
| `functional-tests/PiCandidatePreflightOnlyCheck.ps1` | `4BD75C9208BD8F552C6D4CD1BBDFFD5C447709691F9F02C05CA184010F693D3B` |

The successful four-case synthetic CLI check used this command:

```powershell
& 'C:\Program Files\PowerShell\7\pwsh.exe' -NoProfile -NonInteractive -File .\pi-baobab\functional-tests\PiCandidatePreflightOnlyCheck.ps1
```

The earlier helper-only six-case pass is recorded in the runtime contract review (historical `36d9b75:pi-baobab/docs/RUNTIME-INFERENCE-CONTRACT-REVIEW.md`).
