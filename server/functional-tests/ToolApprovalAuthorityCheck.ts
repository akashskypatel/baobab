import assert from "node:assert/strict";
import Database from "better-sqlite3";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createToolApprovalAuthority, initializeToolApprovalAuthority, type CurrentToolApprovalFacts } from "../src/db/tool-approvals.js";
import { initializeToolReceiptSchema, openToolReceiptStore } from "../src/db/tool-receipts.js";
import type { ToolApprovalBinding, ToolIntent } from "../src/db/tool-receipt-contract.js";

async function withDatabase(check: (db: Database.Database, path: string) => void | Promise<void>): Promise<void> {
  const directory = mkdtempSync(join(tmpdir(), "baobab-tool-approval-"));
  const path = join(directory, "test.sqlite");
  let db: Database.Database | undefined;
  try {
    db = new Database(path);
    db.pragma("journal_mode = WAL");
    db.pragma("synchronous = FULL");
    initializeToolReceiptSchema(db);
    initializeToolApprovalAuthority(db);
    await check(db, path);
  } finally {
    try {
      db?.close();
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  }
}

const binding: ToolApprovalBinding = {
  actor: "actor-a",
  scope: "scope-a",
  resourceId: "resource-a",
  sessionRevision: { pairingId: "pair-a", sessionId: "session-a", pairEpoch: "epoch-a", acceptedSnapshotSequence: 8 },
  branch: "branch-a",
  scopeCatalogRevision: "scope-r1",
  toolRegistryRevision: "tools-r1",
  toolId: "tool-a",
  operation: "write",
  argumentDigest: "digest-a",
  effectClass: "state-changing",
};

function intent(approvalId: string, invocationId: string): ToolIntent {
  return { issuerId: "pair-a", approvalId, invocationId, decisionId: `decision-${invocationId}`, branchId: binding.branch };
}

function confirmation(confirmationId: string, expiresAtMs = 4000, confirmedAtMs = 900, bindingNow = binding) {
  return { kind: "tool-action-confirmation" as const, issuerId: "pair-a", confirmationId, pairEpoch: "epoch-a",
    binding: bindingNow, confirmedAtMs, expiresAtMs };
}

function currentFacts(bindingNow: ToolApprovalBinding = binding, state: CurrentToolApprovalFacts["state"] = "active"): CurrentToolApprovalFacts {
  return { issuerId: "pair-a", pairEpoch: bindingNow.sessionRevision.pairEpoch, state, leaseExpiresAtMs: 5000, binding: bindingNow };
}

await withDatabase(async (db, path) => {
  let now = 1000;
  const authority = createToolApprovalAuthority(db, issuerId => issuerId === "pair-a" ? currentFacts() : null, () => now);
  const approvalId = authority.issue({ issuerId: "pair-a", binding, expiresAtMs: 2000, confirmation: confirmation("confirm-1") });
  assert.ok(approvalId);
  assert.equal(authority.issue({ issuerId: "pair-a", binding, expiresAtMs: 2000, confirmation: confirmation("confirm-1") }), null);
  assert.equal(authority.issue({ issuerId: "pair-a", binding, expiresAtMs: 2000,
    confirmation: { ...confirmation("confirm-wrong-binding"), binding: { ...binding, operation: "delete" } } }), null);
  assert.equal(authority.issue({ issuerId: "pair-b", binding, expiresAtMs: 2000,
    confirmation: { ...confirmation("confirm-wrong-issuer"), issuerId: "pair-b" } }), null);
  assert.equal(db.prepare<[], { count: number }>("SELECT COUNT(*) AS count FROM tool_approvals_v1").get()?.count, 1);
  const store = openToolReceiptStore(db);
  const call = intent(approvalId, "call-1");
  assert.equal(store.claim(call), true);
  const second = new Database(path);
  try {
    second.pragma("synchronous = FULL");
    const otherAuthority = createToolApprovalAuthority(second, issuerId => issuerId === "pair-a" ? currentFacts() : null, () => now);
    const outcomes = await Promise.all([
      authority.compareAndConsume({ ...call, binding, expiresAtMs: 2000 }),
      otherAuthority.compareAndConsume({ ...call, binding, expiresAtMs: 2000 }),
    ]);
    assert.equal(outcomes.filter(outcome => outcome === "consumed-for-this-call").length, 1);
    assert.equal(outcomes.filter(outcome => outcome === "denied").length, 1);
  } finally {
    second.close();
  }
  assert.equal(await authority.reconcile("call-1"), "consumed");
  assert.equal(await authority.reconcile("missing-call"), "unknown");
});

await withDatabase(async db => {
  const facts = { ...currentFacts(), leaseExpiresAtMs: 70_000 };
  const authority = createToolApprovalAuthority(db, () => facts, () => 1000);
  const atWindow = authority.issue({ issuerId: "pair-a", binding, expiresAtMs: 61_000,
    confirmation: confirmation("confirm-window-boundary", 61_000, 1000) });
  assert.ok(atWindow);
  assert.equal(authority.issue({ issuerId: "pair-a", binding, expiresAtMs: 61_001,
    confirmation: confirmation("confirm-window-plus-one", 61_001, 1000) }), null);
  assert.equal(authority.issue({ issuerId: "pair-a", binding, expiresAtMs: 2000,
    confirmation: confirmation("confirm-already-expired", 1000, 900) }), null);
});

await withDatabase(async db => {
  const authority = createToolApprovalAuthority(db, () => currentFacts(), () => 1000.5);
  assert.equal(authority.issue({ issuerId: "pair-a", binding, expiresAtMs: 2000,
    confirmation: confirmation("confirm-fractional-clock") }), null);
});

await withDatabase(async db => {
  const authority = createToolApprovalAuthority(db, () => currentFacts(), () => -1);
  assert.equal(authority.issue({ issuerId: "pair-a", binding, expiresAtMs: 2000,
    confirmation: confirmation("confirm-negative-clock") }), null);
});

await withDatabase(async db => {
  const authority = createToolApprovalAuthority(db, issuerId => issuerId === "pair-a" ? currentFacts() : null, () => 1000);
  const approvalId = authority.issue({ issuerId: "pair-a", binding, expiresAtMs: 2000, confirmation: confirmation("confirm-mismatch") });
  assert.ok(approvalId);
  const call = intent(approvalId, "call-mismatch");
  assert.equal(openToolReceiptStore(db).claim(call), true);
  const mismatched = { ...binding, argumentDigest: "different-digest" };
  assert.equal(await authority.compareAndConsume({ ...call, binding: mismatched, expiresAtMs: 2000 }), "denied");
  assert.equal(await authority.reconcile(call.invocationId), "not-consumed");
});

await withDatabase(async db => {
  let now = 1000;
  const authority = createToolApprovalAuthority(db, () => currentFacts(), () => now);
  const approvalId = authority.issue({ issuerId: "pair-a", binding, expiresAtMs: 2000, confirmation: confirmation("confirm-expiry") });
  assert.ok(approvalId);
  const call = intent(approvalId, "call-expiry");
  assert.equal(openToolReceiptStore(db).claim(call), true);
  now = 2000;
  assert.equal(await authority.compareAndConsume({ ...call, binding, expiresAtMs: 2000 }), "denied");
  assert.equal(await authority.reconcile(call.invocationId), "not-consumed");
});

await withDatabase(async db => {
  let now = 1000;
  const authority = createToolApprovalAuthority(db, () => currentFacts(), () => now);
  const approvalId = authority.issue({ issuerId: "pair-a", binding, expiresAtMs: 2000, confirmation: confirmation("confirm-invalid-consume-clock") });
  assert.ok(approvalId);
  const call = intent(approvalId, "call-invalid-consume-clock");
  assert.equal(openToolReceiptStore(db).claim(call), true);
  now = 1000.5;
  assert.equal(await authority.compareAndConsume({ ...call, binding, expiresAtMs: 2000 }), "unknown");
  assert.equal(await authority.reconcile(call.invocationId), "not-consumed");
});

await withDatabase(async db => {
  let now = 1000;
  const authority = createToolApprovalAuthority(db, () => currentFacts(), () => now);
  const approvalId = authority.issue({ issuerId: "pair-a", binding, expiresAtMs: 2000, confirmation: confirmation("confirm-clock-rewind") });
  assert.ok(approvalId);
  const call = intent(approvalId, "call-clock-rewind");
  assert.equal(openToolReceiptStore(db).claim(call), true);
  now = 999;
  assert.equal(await authority.compareAndConsume({ ...call, binding, expiresAtMs: 2000 }), "unknown");
  assert.equal(await authority.reconcile(call.invocationId), "not-consumed");
});

await withDatabase(async db => {
  let now = 1000;
  let advanceDuringLookup = false;
  const authority = createToolApprovalAuthority(db, () => {
    if (advanceDuringLookup) now = 2000;
    return currentFacts();
  }, () => now);
  const approvalId = authority.issue({ issuerId: "pair-a", binding, expiresAtMs: 2000,
    confirmation: confirmation("confirm-expiry-during-lookup") });
  assert.ok(approvalId);
  const call = intent(approvalId, "call-expiry-during-lookup");
  assert.equal(openToolReceiptStore(db).claim(call), true);
  advanceDuringLookup = true;
  assert.equal(await authority.compareAndConsume({ ...call, binding, expiresAtMs: 2000 }), "denied");
  assert.equal(await authority.reconcile(call.invocationId), "not-consumed");
});

await withDatabase(async db => {
  let now = 1000;
  let leaseExpiresAtMs = 5000;
  const authority = createToolApprovalAuthority(db, () => ({ ...currentFacts(), leaseExpiresAtMs }), () => now);
  const approvalId = authority.issue({ issuerId: "pair-a", binding, expiresAtMs: 3000, confirmation: confirmation("confirm-lease-boundary") });
  assert.ok(approvalId);
  const call = intent(approvalId, "call-lease-boundary");
  assert.equal(openToolReceiptStore(db).claim(call), true);
  now = 2500;
  leaseExpiresAtMs = 2500;
  assert.equal(await authority.compareAndConsume({ ...call, binding, expiresAtMs: 3000 }), "denied");
  assert.equal(await authority.reconcile(call.invocationId), "not-consumed");
});

await withDatabase(async db => {
  const authority = createToolApprovalAuthority(db, () => currentFacts(), () => 1000);
  const approvalId = authority.issue({ issuerId: "pair-a", binding, expiresAtMs: 2000, confirmation: confirmation("confirm-revoke") });
  assert.ok(approvalId);
  const call = intent(approvalId, "call-revoke");
  assert.equal(openToolReceiptStore(db).claim(call), true);
  assert.equal(authority.revokeIssuer("pair-a"), "revoked");
  assert.equal(await authority.compareAndConsume({ ...call, binding, expiresAtMs: 2000 }), "denied");
  assert.equal(await authority.reconcile(call.invocationId), "not-consumed");
});

await withDatabase(async db => {
  db.pragma("synchronous = NORMAL");
  const authority = createToolApprovalAuthority(db, () => currentFacts(), () => 1000);
  assert.equal(authority.issue({ issuerId: "pair-a", binding, expiresAtMs: 2000, confirmation: confirmation("confirm-normal-sync") }), null);
  assert.equal(db.pragma("synchronous", { simple: true }), 1);
  assert.equal(db.prepare<[], { count: number }>("SELECT COUNT(*) AS count FROM tool_approvals_v1").get()?.count, 0);
});

for (const factsState of ["revoked", "missing", "replaced"] as const) {
  await withDatabase(async db => {
    let facts = currentFacts();
    const authority = createToolApprovalAuthority(db, () => facts, () => 1000);
    const approvalId = authority.issue({ issuerId: "pair-a", binding, expiresAtMs: 2000, confirmation: confirmation(`confirm-${factsState}`) });
    assert.ok(approvalId);
    const call = intent(approvalId, `call-${factsState}`);
    assert.equal(openToolReceiptStore(db).claim(call), true);
    facts = factsState === "replaced"
      ? currentFacts({ ...binding, sessionRevision: { ...binding.sessionRevision, pairEpoch: "epoch-replaced" } })
      : currentFacts(binding, factsState);
    assert.equal(await authority.compareAndConsume({ ...call, binding, expiresAtMs: 2000 }), "denied");
    assert.equal(await authority.reconcile(call.invocationId), "not-consumed");
  });
}

await withDatabase(async (db) => {
  let now = 1000;
  const store = openToolReceiptStore(db);
  let authority = createToolApprovalAuthority(db, () => currentFacts(), () => now);
  const consumedId = authority.issue({ issuerId: "pair-a", binding, expiresAtMs: 3000, confirmation: confirmation("confirm-consumed") });
  const pendingId = authority.issue({ issuerId: "pair-a", binding, expiresAtMs: 3000, confirmation: confirmation("confirm-pending") });
  assert.ok(consumedId && pendingId);
  const consumedCall = intent(consumedId, "call-consumed");
  const pendingCall = intent(pendingId, "call-pending");
  assert.equal(store.claim(consumedCall), true);
  assert.equal(store.claim(pendingCall), true);
  assert.equal(await authority.compareAndConsume({ ...consumedCall, binding, expiresAtMs: 3000 }), "consumed-for-this-call");
  now = 1500;
  assert.equal(initializeToolApprovalAuthority(db), 1);
  authority = createToolApprovalAuthority(db, () => currentFacts(), () => now);
  assert.equal(await authority.reconcile(consumedCall.invocationId), "consumed");
  assert.equal(await authority.reconcile(pendingCall.invocationId), "not-consumed");
  assert.equal(await authority.compareAndConsume({ ...pendingCall, binding, expiresAtMs: 3000 }), "denied");
  assert.equal(db.prepare<[], { count: number }>("SELECT COUNT(*) AS count FROM tool_approvals_v1 WHERE state = 'consumed' AND consumed_invocation_id = 'call-consumed'").get()?.count, 1);
});

process.stdout.write("PASS ToolApprovalAuthorityCheck\n");
