# Runtime and reference-model evidence

This record separates installed-tool metadata, observations from completed runs, and fields still needed to construct a live RuntimeIdentity. It does not certify an active llama.cpp server or operation support.

## Installed llama.cpp reference

| Item | Recorded value | Evidence and scope |
| --- | --- | --- |
| Server executable | `D:\llama.cpp\llama-server.exe` | Direct `--version` invocation used `System.Diagnostics.ProcessStartInfo` with shell execution disabled. This verifies the recorded executable launch only. |
| Version/build | `1.1.0-dev`, build `12753`, commit `679d8677b` | Version diagnostic dated 2026-11-26. The executable was unsigned and carried ZoneId 3 metadata. No claim of publisher verification is made. |
| Version evidence | `C:\Users\Akash\.codex\evidence\AGENT_llama-server-version-diagnostic-20261126.txt` SHA-256 `FF428BBCD191D76F397D539FC3323190BC221B2BC90F210569AE231E344BCD90` | Launch/version evidence. No model load or server request occurred in that diagnostic. |
| Separate checkout | `D:\Projects\llama.cpp`, revision `b1b770d90d94cad9e9ea5b993bdbc383a522fb28` | The checkout differed from the installed binary and had an unrelated server edit. Its documentation and source are not exact evidence for installed binary support. |

## Reference model and tokenizer metadata

| Item | Recorded value | Evidence and scope |
| --- | --- | --- |
| Accepted local GGUF | `C:\Users\Akash\.codex\evidence\AGENT_gemma-2b-f16.gguf`, 5,018,535,424 bytes | Separate converted F16 file. The originally cached GGUF had an upstream hash mismatch and was not used. |
| GGUF digest record | SHA-256 `865C522D53F5E84C0A79B39789F43E829023F3D6DEA9D92F5DAD7451CBAC7E5A`, computed 2026-11-26 | `AGENT_gemma2b-f16-sha256.txt`, SHA-256 `4EBD9103A0BB1A71E600BE0906FBF2C307BE46D990D21A95FDA6ABFA7B1E1067`. This identifies the file on disk. It does not establish which model a future running server has loaded. |
| Local HF snapshot | `google/gemma-2b`, snapshot `9cf48e52b224239de00d483ec8eb84fb8d0f3a3a` | The gBench r4 metadata names this cached revision as client metadata/tokenizer input. It is not a server-loaded model digest or proof of tokenizer identity in a later process. |
| Training compatibility | Unknown | Local F16 inference evidence does not establish Unsloth training compatibility, adapter conversion/loading, or rollback. |

## Completed run observations

The r4 model-only smoke ran one CPU loopback server at `127.0.0.1:9931`, one strict model-list probe and one raw completion. The model list returned alias `google/gemma-2b`; the response reported HTTP 200 and eight predicted tokens. The server log records the separate F16 model and a stop-token override warning. The process exited and the port was reported closed. A later listener check also found no listener. The original post-port CSV is missing because of a launcher variable-name collision, so the status flag and later check are separate evidence.

Evidence references:

- `AGENT_pi-baobab-gemma2b-smoke-20261126-r4_status.json` SHA-256 `C935245478AF61ED5E974B974E6848EF0307F4ADA68B63030CCAB325ACD50FBD`.
- `AGENT_pi-baobab-gemma2b-smoke-20261126-r4_models.json` SHA-256 `92C75A4900AE72ECE0153DF14D2C9AED554E19EE2A1D5B619BAF025DAF6BD9EE`.
- `AGENT_pi-baobab-gemma2b-smoke-20261126-r4_completion.json` SHA-256 `78F74C4FC400BAE056639BC2A5B8D15414B8E597BD643CF5489E5E232E7C1746`.
- `AGENT_pi-baobab-gemma2b-smoke-20261126-r4_server.log` SHA-256 `DDE29C7DB9AE95C07131C562BC8C7B1F7AA0F45FB51FD454F10936E76927DAE0`.
- `AGENT_pi-baobab-gemma2b-smoke-20261126-r4_result.txt` SHA-256 `31A3C9E3A53B40DD5E4855257257D8C7071F4553066040ABA952A63FAA1371EE`.

These records prove one bounded model load, alias listing and raw completion for that run. They do not prove native Gemma chat-template behavior, quality, reasoning access, prefix continuation, state restoration, parallel generation, cache sharing, adapter loading or reliable cancellation.

The gBench r4 run used the same historical loopback endpoint, one slot, context 512, alias `google/gemma-2b`, CPU execution, and generic base-text template. gBench used the local HF snapshot above for tokenizer/client metadata. The server was not started by gBench and its parser/launch settings were not known to the client metadata. The run recorded 12/12 measured requests, 192 measured output tokens, plus two warmups. It is a serving-compatibility sample, not a performance baseline or live RuntimeIdentity. See `AGENT_gbench-gemma2b-endpoint-20261126-r4_result.txt` SHA-256 `213CA8FACB0F290C4C532BDD02380AE1AFEB2BDE5170FC856BE86AEFD99908F1`.

## RuntimeIdentity v1 required before live capability evaluation

RuntimeIdentity v1 proposes `engineVersion`, `modelDigest`, `tokenizerRevision`, `framework`, `device`, and `compatibilityEvidence`. The trusted producer must bind these fields to a canonical endpoint and live server instance, actual loaded model, tokenizer and active adapter/configuration. `endpointIdentity` changes when the server restarts, even at the same URL with the same model, and when adapter, template or other capability-relevant configuration changes. A selected path, a requested alias, `/v1/models`, a local file digest, or historical evidence alone cannot establish the active binding.

| Identity field | Available record | Missing live evidence |
| --- | --- | --- |
| `engineVersion` | Version/build/commit from the installed binary diagnostic | Version/build of a currently bound server process |
| `modelDigest` | SHA-256 of accepted GGUF file on disk | Trusted proof that the running server loaded this exact file |
| `tokenizerRevision` | Local HF cache snapshot revision used by prior gBench metadata | Tokenizer revision actually used by a currently bound server |
| `framework` | Historical server identifies `llamacpp`; gBench version recorded in its run metadata | Framework binding for the current endpoint and process |
| `device` | Historical smoke/r4 records CPU execution | Device of the current loaded server |
| `compatibilityEvidence` | Run-specific smoke and serving records above | Fresh method, environment and operation evidence tied to the current runtime identity |

The latest recorded process exited and loopback port 9931 was closed. Therefore no current endpoint, server-instance identity, loaded model, tokenizer, adapter/configuration or device binding is available in this record. Consumers must keep support unknown or unavailable until the trusted RuntimeIdentity producer supplies a fresh binding and operation-specific evidence. This is an evidence gap, not a claim that the engine lacks the capability.

Deferred checks include a fresh runtime binding, actual served-file association, tokenizer/server association, active adapter identity or verified absence, adapter conversion and training compatibility, template/configuration identity, operation-specific checks for cancellation termination, prefix continuation, state restoration, concurrency, cache sharing and adapter loading. No model/hash sweep, download, probe or runtime action was performed for this documentation slice.
