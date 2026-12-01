import assert from "node:assert/strict";
import { evaluateLlamaCapability, type CapabilityReport } from "../src/llama-capabilities.js";

export function checkLlamaCapabilityDecisions(): void {
  const active = {
    endpointIdentity: "fixture-server-1-base-template-1",
    modelDigest: "a".repeat(64),
  };
  const prefix = {
    ...active,
    operation: "prefix_continuation",
    support: "supported",
    evidenceRef: "fixture:prefix-1",
  } satisfies CapabilityReport;

  assert.deepEqual(evaluateLlamaCapability("prefix_continuation", active, prefix), {
    report: prefix,
    allowed: true,
    limitation: null,
  });

  for (const [change, endpointIdentity] of [
    ["same URL and model after restart", "fixture-server-2-base-template-1"],
    ["adapter change on the same instance", "fixture-server-1-adapter-2-template-1"],
    ["template change on the same instance", "fixture-server-1-base-template-2"],
  ]) {
    const current = { ...active, endpointIdentity };
    const decision = evaluateLlamaCapability("prefix_continuation", current, prefix);
    assert.equal(decision.allowed, false, change);
    assert.deepEqual(decision.report, {
      ...current,
      operation: "prefix_continuation",
      support: "unknown",
      evidenceRef: null,
    }, change);
    assert.match(decision.limitation ?? "", /no matching capability evidence/, change);
  }

  const wrongOperation = evaluateLlamaCapability("state_restoration", active, prefix);
  assert.equal(wrongOperation.allowed, false);
  assert.deepEqual(wrongOperation.report, {
    ...active,
    operation: "state_restoration",
    support: "unknown",
    evidenceRef: null,
  });
  assert.match(wrongOperation.limitation ?? "", /no matching capability evidence/);

  for (const observation of [null, { ...prefix, evidenceRef: " " }]) {
    const missingEvidence = evaluateLlamaCapability("prefix_continuation", active, observation);
    assert.equal(missingEvidence.allowed, false);
    assert.equal(missingEvidence.report.support, "unknown");
    assert.equal(missingEvidence.report.evidenceRef, null);
    assert.match(missingEvidence.limitation ?? "", /no matching capability evidence/);
  }

  const negative = {
    ...active,
    operation: "state_restoration",
    support: "unsupported",
    evidenceRef: "fixture:restore-rejection-1",
  } satisfies CapabilityReport;
  const denied = evaluateLlamaCapability("state_restoration", active, negative);
  assert.equal(denied.allowed, false);
  assert.deepEqual(denied.report, negative);
  assert.match(denied.limitation ?? "", /unsupported by the active llama\.cpp configuration/);
}
