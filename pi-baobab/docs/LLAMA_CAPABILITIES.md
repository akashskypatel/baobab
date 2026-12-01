# Consuming CapabilityReport v1

[`CapabilityReport`](../src/llama-capabilities.ts) is the TypeScript contract for one llama.cpp operation on one runtime binding. **v1** identifies this source contract. The type has no wire discriminator and defines no JSON, persistence, or API compatibility contract. A future wire format needs its own version and validation at the decoding boundary.

| Field | Type and meaning |
| --- | --- |
| `endpointIdentity` | Opaque string supplied by the trusted RuntimeIdentity producer. The value is null if the producer cannot bind the active runtime. |
| `modelDigest` | SHA-256 of the actual loaded GGUF, encoded as 64 lowercase hexadecimal characters. The value is null if the loaded model cannot be verified. |
| `operation` | One `LlamaOperation` value. Prefix continuation, guidance in context, and state restoration are separate operations. |
| `support` | `supported`, `unsupported`, or `unknown`. |
| `evidenceRef` | Nonblank opaque reference to the method, environment, and outcome for a supported or unsupported observation. The value is null for unknown support. |

## Trust and lifetime

The RuntimeIdentity producer must bind the canonical endpoint, live server instance, engine build, selected served alias and loaded model digest, tokenizer revision, active adapter revision or verified absence, and capability-relevant configuration such as the launch and template settings. **The producer must change `endpointIdentity` whenever this binding changes**, including after a restart at the same URL with the same model, or after an adapter or template change on the same instance. The URL, model alias, and a file digest on disk do not establish this binding.

Pass only the current verified binding and a current operation observation from the trusted evidence owner. If the producer cannot establish freshness, pass a null binding or observation as appropriate. Resolve conflicting observations before calling. The evaluator compares keys and checks the presence of a reference. The trusted producer and evidence owner establish provenance, freshness, and what the observation proves. Historical observations from a stopped server cannot enable a new runtime. A failed request alone is insufficient evidence to mark an operation unsupported.

`evaluateLlamaCapability` permits a matching supported observation. A matching unsupported observation preserves its reference and returns a limitation. Missing or mismatched inputs deny with `unknown` and a limitation. Use the decision for the exact binding only. Resolve that binding again before dispatch and discard the decision if the runtime changes.

## Proposed session integration

The session owner can present the result in the existing [`reportStatus`](../src/extension.ts#L658) and [`formatCandidateCapabilityReport`](../src/extension.ts#L201) path. Continue to show adapter exposure separately from engine support.

For a future capability-gated command, resolve the operation and fresh binding at its dispatch boundary. In the current candidate flow the first model-directed request that carries prompt content is `candidateInputTokenCount`, which posts to `/apply-template` before tokenization and `streamSimple`. A gated path must surface the limitation and return before sending context or starting inference. A supported result still requires the relevant adapter path and permission and consent checks. The established sequential text candidate continues under its existing checks.

The [synthetic checks](../functional-tests/llama-capabilities.check.ts) exercise the evaluator with fixture identities and evidence references. They cover the decision only. Runtime identity production and status or dispatch wiring require separate integration evidence.
