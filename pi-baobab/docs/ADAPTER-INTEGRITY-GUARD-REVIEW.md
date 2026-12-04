# Adapter integrity guard review packet

**Status:** Isolated pure comparison proposal. It does not define AdapterManifest v1, convert or load artifacts, register adapters, or authorize activation.

## Grounding and proposed behavior

SRS ADP-001–004 require adapter identity, provenance and lifecycle; ADP-012–014 require documented export, compatible inference conversion, and integrity checks before activation. ADP-005/006 separately require authorized approval and model/engine compatibility before activation. The registry ticket's acceptance asks to verify a converted artifact against declared base/source and reject tampered or incompatible exports.

`../src/adapter-integrity-guard.ts` computes SHA-256 over caller-supplied artifact bytes with Node `crypto` and compares it to the declared artifact digest; it also compares expected and declared base digests. The canonical representation is exactly 64 lowercase hexadecimal characters, matching the repository's `createHash("sha256").digest("hex")` use in `pi-baobab/src/extension.ts`. It rejects malformed encodings, artifact mismatch and base mismatch. A `matches` result means only these byte/digest and base strings agree; it is not producer attestation or activation eligibility.

## Trusted caller assumptions and gaps

The caller must supply the exact immutable artifact bytes being evaluated and obtain expected base identity from a trusted model identity source. The helper hashes the provided bytes but performs no file read and cannot prevent the caller from later replacing/reusing bytes; the caller must bind checked bytes to the subsequent operation to prevent TOCTOU. No adapter artifact, conversion, or production registry exists in this checkout; the SRS §21.4 Gemma GGUF smoke concerns a base model serving file and does not establish adapter integrity or compatibility.

This guard does not authenticate the manifest/producer, establish dataset or scope lineage, validate format or tensor structure, prove conversion equivalence, verify trainer/serving tokenizer or architecture compatibility, read storage, or enforce approval. Those require producer-backed CandidateAdapter/LineageChange, storage, runtime, compatibility and access/activation contracts. Do not treat caller-supplied synthetic digests as production evidence.

## Verification evidence

The fixture used fixed `abc` bytes and the independently known SHA-256 digest, then covered modified bytes, wrong base digest, malformed prefixed and uppercase digest encodings, and null base digest. It ran with Bun 1.4.0 using `bun pi-baobab/functional-tests/adapter-integrity-guard.check.ts`; exit code 0, no stdout or stderr. Source SHA-256: `06582743E81BB9A3B05AC80B7CAA938D4507DED55EF8EF84063F8A5C4F6DAE40`; fixture SHA-256: `68A099AF021BED5234F74537E1DF0C916C31648670634B474FA22C2BFE7D4A1C`. Evidence is limited to synthetic byte hashing/comparison only. No disk artifact, conversion, registry, compatibility, provenance, activation, or production integration was exercised.

Byte-view rerun: `bun pi-baobab/functional-tests/adapter-integrity-guard.check.ts` with Bun 1.4.0 exited 0 with no stdout or stderr. The synthetic fixture checks a nonzero-offset `abc` view of `xabcx` matches the known digest while the full backing bytes mismatch. Source SHA-256: `06582743E81BB9A3B05AC80B7CAA938D4507DED55EF8EF84063F8A5C4F6DAE40`; fixture SHA-256: `E32700DC87740FBBF51FEF454A052B4FE6C96DDFA7297A830A4EC231CD80FADC`.

The following PowerShell command, run once from the Learning worktree, exited 0 with no stdout or stderr. The local image was inspected as `sha256:7bf9743bd444c141c87450efb2cbc30d964e5ba93ead94b4e5e4e3ee3ff6cf12` (linux/amd64). Its preflight checked the compiler and Node declaration paths before the no-emit compiler invocation; only the two identified files were mounted read-only. This checks only that source/fixture pair under the stated compiler options, not the wider Learning codebase or production integration.

```powershell
docker run --rm --pull=never --network=none --read-only --mount "type=bind,source=$($PWD.Path)\pi-baobab\src\adapter-integrity-guard.ts,target=/work/pi-baobab/src/adapter-integrity-guard.ts,readonly" --mount "type=bind,source=$($PWD.Path)\pi-baobab\functional-tests\adapter-integrity-guard.check.ts,target=/work/pi-baobab/functional-tests/adapter-integrity-guard.check.ts,readonly" --entrypoint /bin/sh sha256:7bf9743bd444c141c87450efb2cbc30d964e5ba93ead94b4e5e4e3ee3ff6cf12 -c 'test -f /app/node_modules/typescript/bin/tsc && test -f /app/node_modules/@types/node/index.d.ts || { echo compiler-or-node-types-missing >&2; exit 2; }; exec node /app/node_modules/typescript/bin/tsc --noEmit --strict --skipLibCheck --target ES2022 --module ESNext --moduleResolution bundler --allowImportingTsExtensions --typeRoots /app/node_modules/@types --types node /work/pi-baobab/src/adapter-integrity-guard.ts /work/pi-baobab/functional-tests/adapter-integrity-guard.check.ts'
```
