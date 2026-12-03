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
