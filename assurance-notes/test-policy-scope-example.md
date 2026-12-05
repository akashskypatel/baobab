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

## Required gates and nonqualifying observations

A scope claim is relative to the named operation and component: `real` means that component was actually exercised, while `substitute` covers a simulated component. Neither isolation nor a success marker establishes provenance, authorization, or the broader claimed behavior. Preserve the existing `pass|partial|fail|not-run` result terms; rejection is an assessment of a claim, not a new execution status.

Before a dependent navigation, transmission, or dispatch, require every applicable reviewed gate to pass for the exact operation and resource. If a required gate is absent, stale, mismatched, or unresolved, stop before that dependent phase and record it as `not-run`; perform separately authorized cleanup and record its outcome independently. A phase that actually ran despite an unresolved prerequisite is an observed execution, but its output is nonqualifying for the gated claim. Do not relabel it `not-run` or infer a pass from cleanup, and do not retry automatically.

Example: the intercepted synthetic rendered refocus attempt recorded `PASS RejectedCandidateRefocusPanelCheck`, but the required pre-navigation listener-ownership CIM query returned no matching process row. Navigation proceeded; that marker is observed but **nonqualifying**, not an accepted rendered-case pass. The later independently checked PID/port absence and separately reported browser/shell closure do not retroactively satisfy the pre-navigation gate. Receipt `C:/Users/Akash/.traycer/epics/0887bc7c-c427-4510-a2c6-c04aa784edb2/scratch/rejected-refocus-ffb069a-r1/render-result-r1.json`, SHA-256 `40F56A8D1239CE5FCA01E016E2E680C92F7C2DA72B21D642E672910488CBA113`. The earlier offline compile/bundle receipt is a separate phase, not proof of this gate.

An accepted bounded example would require a passing exact ownership gate before navigation, matching pinned inputs and a digest-verified immutable receipt with the applicable step; a synthetic intercepted fixture could then support only its observed rendered interaction. Reject any claim that this substitute proves live backend, Pi, or model behavior. A present, hash-verified temporary receipt may support bounded historical review; its temporary location alone does not mean the result is unavailable or that the gate failed. Long-term archive custody, access, retention and deletion remain separately owner-gated; an inaccessible or digest-mismatched receipt cannot support the affected claim while unavailable.
