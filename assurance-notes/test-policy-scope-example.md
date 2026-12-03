# Test-policy verification-scope example (review draft)

Proposed **VerificationScope v1** example, not an approved shared contract:

```json
{
  "operation": "candidate-failure-status-route",
  "realOrSubstitute": "substitute",
  "isolatedInputs": true,
  "justification": "Synthetic controlled state exercises bridge route authorization, status serialization and privacy limits without a live provider.",
  "claimLimit": "Supports only the synthetic bridge status route assertions; does not establish browser SSE, live Pi/provider/model behavior, retry, REL-005, or release qualification."
}
```

Rejected claim example: “This fixture verifies real llama.cpp retry exhaustion.” Reject because the fixture uses synthetic requests and contains no provider or llama.cpp call; retry is not configured and retry exhaustion is not represented. The approved second run ran in the Assurance worktree before integration; it used source pins later integrated into mainline `1ca16149`, including server source pin `cdde3d585aad00ed511254291c47f0e4265d4ecd`, fixture pin `6730df46bc4270528b9f6921b9336466bdbab724`, image `sha256:df80d46f3265a07506236060468312b85f32da29994f6f57a59fbbadbc438ed2`, Docker exit 0, approximately 3.1 seconds, no stdout/stderr. First invocation remains indeterminate, not a pass. Inputs were generated synthetic pairing/snapshot/candidate text and temporary SQLite data; isolated tmpfs/container, read-only reviewed mounts, no network/published ports/pull. This is a proposed example tied to actual evidence, not a new SRS status.
