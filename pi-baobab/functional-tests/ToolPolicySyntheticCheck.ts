import assert from "node:assert/strict";
import { decideToolAction, type HumanToolApproval, type ToolPermissionFacts, type ToolRequestBinding } from "../src/tool-policy.ts";

const request: ToolRequestBinding = {
  actor: "actor-a", scope: "scope-a", resourceId: "resource-a", branch: "branch-a",
  sessionRevision: { pairingId: "pair-a", sessionId: "session-a", pairEpoch: "epoch-a", acceptedSnapshotSequence: 0 },
  scopeCatalogRevision: "scope-r1", toolRegistryRevision: "tools-r1", toolId: "tool-a",
  operation: "action-a", argumentDigest: "digest-a", effectClass: "state-changing",
};
const facts: ToolPermissionFacts = {
  binding: request, scopeSelection: "selected", sessionReadiness: "connected-reconciled",
  piPermission: "allowed", osRestriction: "allowed", readOnlyPolicy: "allowed",
};
const approval: HumanToolApproval = { id: "approval-a", authority: "human", binding: request, expiresAtMs: 2000 };
const permissionDenied = { version: 1, outcome: "deny", reason: "permission-denied" };

assert.deepEqual(decideToolAction(request, facts, approval, 1000),
  { version: 1, outcome: "allow-after-consumption", binding: request, approval: "approval-a", expiresAtMs: 2000 },
  "accepted connected sequence zero");
assert.deepEqual(decideToolAction(request, { ...facts, sessionReadiness: "unreconciled" }, approval, 1000),
  permissionDenied, "unreconciled sequence zero");
assert.deepEqual(decideToolAction(request, facts, approval, 2000),
  { version: 1, outcome: "deny", reason: "approval-expired" }, "expiry boundary");
assert.deepEqual(decideToolAction(request, { ...facts, piPermission: "denied" }, approval, 1000),
  permissionDenied, "independent Pi denial");
assert.deepEqual(decideToolAction(request, { ...facts, osRestriction: "denied" }, approval, 1000),
  permissionDenied, "independent OS denial");
assert.deepEqual(decideToolAction(request, null, approval, 1000), permissionDenied, "unknown current binding");

const read: ToolRequestBinding = { ...request, effectClass: "read-only" };
assert.deepEqual(decideToolAction(read, { ...facts, binding: read }, null, 1000),
  { version: 1, outcome: "allow", binding: read, approval: null, expiresAtMs: null }, "authorized read");
for (const readOnlyPolicy of ["denied", "unknown"] as const) {
  assert.deepEqual(decideToolAction(read, { ...facts, binding: read, readOnlyPolicy }, null, 1000),
    { version: 1, outcome: "deny", reason: "read-policy-denied" }, `read policy ${readOnlyPolicy}`);
}
assert.deepEqual(decideToolAction(request, { ...facts, piPermission: "unknown" }, approval, 1000),
  permissionDenied, "unknown Pi permission");
assert.deepEqual(decideToolAction(request, { ...facts, osRestriction: "unknown" }, approval, 1000),
  permissionDenied, "unknown OS restriction");
assert.deepEqual(decideToolAction(request, facts, null, 1000),
  { version: 1, outcome: "deny", reason: "approval-required" }, "missing approval");

const movedBranch = { ...request, branch: "branch-b" };
assert.deepEqual(decideToolAction(movedBranch, { ...facts, binding: movedBranch }, approval, 1000),
  { version: 1, outcome: "deny", reason: "approval-mismatch" }, "changed branch invalidates old approval");
for (const replacement of [
  { ...request, sessionRevision: { ...request.sessionRevision, acceptedSnapshotSequence: 1 } },
  { ...request, sessionRevision: { ...request.sessionRevision, pairEpoch: "epoch-b" } },
  { ...request, resourceId: "resource-b" },
  { ...request, argumentDigest: "digest-b" },
  { ...request, scopeCatalogRevision: "scope-r2" },
  { ...request, toolRegistryRevision: "tools-r2" },
]) {
  assert.deepEqual(decideToolAction(replacement, { ...facts, binding: replacement }, approval, 1000),
    { version: 1, outcome: "deny", reason: "approval-mismatch" }, "replaced binding invalidates old approval");
}
for (const sequence of [-1, 0.5, Number.MAX_SAFE_INTEGER + 1]) {
  const invalid = { ...request, sessionRevision: { ...request.sessionRevision, acceptedSnapshotSequence: sequence } };
  assert.deepEqual(decideToolAction(invalid, { ...facts, binding: invalid }, { ...approval, binding: invalid }, 1000),
    { version: 1, outcome: "deny", reason: "invalid-input" }, "invalid sequence");
}

console.log("PASS ToolPolicySyntheticCheck");
