import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { dispatchApprovedTool, inspectToolRecovery, type HumanApprovalPort } from "../../pi-baobab/src/tool-run.js";
import { createToolReceiptSchema, openToolReceiptStore } from "../src/db/tool-receipts.js";
import type { ToolIntent } from "../src/db/tool-receipt-contract.js";

const root = mkdtempSync(join(tmpdir(), "baobab-receipt-fixture-"));
const path = join(root, "receipts.sqlite");
const connections: Database.Database[] = [];
function connect(): Database.Database {
  const db = new Database(path);
  connections.push(db);
  db.pragma("journal_mode = WAL");
  db.pragma("synchronous = FULL");
  return db;
}

function request(id: string, grant = id, issuerId = "issuer-a") {
  return {
    issuerId, invocationId: id, decisionId: "decision-" + id, branchId: "branch-a",
    decision: {
      version: 1, outcome: "allow-after-consumption", approval: grant, expiresAtMs: 2000,
      binding: {
        actor: "actor-a", scope: "scope-a", resourceId: "resource-a", branch: "branch-a",
        sessionRevision: { pairingId: "pair-a", sessionId: "session-a", pairEpoch: "epoch-a", acceptedSnapshotSequence: 0 },
        scopeCatalogRevision: "scopes-a", toolRegistryRevision: "tools-a", toolId: "tool-a",
        operation: "action-a", argumentDigest: "digest-a", effectClass: "state-changing",
      },
    },
  } satisfies Parameters<typeof dispatchApprovedTool>[0];
}

function intent(id: string): ToolIntent {
  const { issuerId, invocationId, decisionId, branchId, decision } = request(id);
  return { issuerId, invocationId, decisionId, branchId, approvalId: decision.approval };
}

try {
  const first = connect();
  first.exec(createToolReceiptSchema);
  const a = openToolReceiptStore(first);
  const second = connect();
  const b = openToolReceiptStore(second);
  const consumed = new Set<string>();
  let consumeCalls = 0;
  const authority: HumanApprovalPort = {
    async compareAndConsume(input) {
      consumeCalls++;
      consumed.add(input.invocationId);
      return "consumed-for-this-call";
    },
    async reconcile(id) { return consumed.has(id) ? "consumed" : "not-consumed"; },
  };
  let dispatches = 0;
  const spy = async () => { dispatches++; };

  const wrongEffect = request("wrong-effect");
  wrongEffect.decision.binding.effectClass = "read-only" as "state-changing";
  let wrongEffectClaims = 0;
  const consumesBeforeWrongEffect = consumeCalls;
  const dispatchesBeforeWrongEffect = dispatches;
  assert.equal(await dispatchApprovedTool(wrongEffect, { ...a, claim() { wrongEffectClaims++; return true; } }, authority, spy), "claim-rejected");
  assert.equal(wrongEffectClaims, 0);
  assert.equal(consumeCalls, consumesBeforeWrongEffect);
  assert.equal(dispatches, dispatchesBeforeWrongEffect);
  assert.equal(a.find("wrong-effect"), null);
  const winner = request("race-a", "shared-grant");
  const outcomes = await Promise.all([
    dispatchApprovedTool(winner, a, authority, spy),
    dispatchApprovedTool(request("race-b", "shared-grant"), b, authority, spy),
  ]);
  assert.deepEqual(outcomes, ["dispatched", "claim-rejected"]);
  assert.equal(consumeCalls, 1);
  assert.equal(dispatches, 1);
  assert.equal(await dispatchApprovedTool(request("race-a", "another-grant"), b, authority, spy), "claim-rejected");
  assert.equal(await dispatchApprovedTool({ ...request("wrong-branch"), branchId: "branch-b" }, b, authority, spy), "claim-rejected");
  assert.equal(consumeCalls, 1);
  assert.equal(await dispatchApprovedTool(request("other-issuer", "shared-grant", "issuer-b"), b, authority, spy), "dispatched");

  const mutable = request("mutation");
  const before = structuredClone(mutable);
  const mutatingAuthority: HumanApprovalPort = {
    ...authority,
    async compareAndConsume(input) {
      assert.ok(Object.isFrozen(input) && Object.isFrozen(input.binding) && Object.isFrozen(input.binding.sessionRevision));
      await Promise.resolve();
      mutable.decision.binding.argumentDigest = "changed";
      mutable.decision.binding.sessionRevision.pairEpoch = "changed";
      mutable.decision.approval = "changed";
      mutable.decision.expiresAtMs = 0;
      assert.deepEqual(input.binding, before.decision.binding);
      assert.equal(input.approvalId, before.decision.approval);
      assert.equal(input.expiresAtMs, before.decision.expiresAtMs);
      return authority.compareAndConsume(input);
    },
  };
  assert.equal(await dispatchApprovedTool(mutable, a, mutatingAuthority, async (binding, id) => {
    assert.deepEqual(binding, before.decision.binding);
    assert.equal(id, before.invocationId);
    await spy();
  }), "dispatched");

  const callsBeforeFailures = consumeCalls;
  const beforeFailures = dispatches;
  assert.equal(await dispatchApprovedTool(request("claim-error"), { ...a, claim() { throw new Error("fixture"); } }, authority, spy), "intent-storage-unknown");
  first.exec("BEGIN");
  try {
    assert.equal(await dispatchApprovedTool(request("outer"), a, authority, spy), "intent-storage-unknown");
  } finally { first.exec("ROLLBACK"); }
  assert.equal(consumeCalls, callsBeforeFailures);
  assert.equal(dispatches, beforeFailures);
  assert.ok(a.claim(intent("pre-consume")));

  const unknownAuthority: HumanApprovalPort = { ...authority, async compareAndConsume(input) {
    await authority.compareAndConsume(input);
    throw new Error("fixture");
  } };
  assert.equal(await dispatchApprovedTool(request("consume-error"), a, unknownAuthority, spy), "consumption-unknown");
  assert.equal(await dispatchApprovedTool(request("marker-error"), { ...a, markDispatchEligible() { throw new Error("fixture"); } }, authority, spy), "dispatch-marker-unconfirmed");
  assert.equal(dispatches, beforeFailures);

  const marker = intent("marker-restart");
  assert.ok(a.claim(marker));
  assert.equal(await authority.compareAndConsume({ ...marker, binding: request(marker.invocationId).decision.binding, expiresAtMs: 2000 }), "consumed-for-this-call");
  assert.ok(a.markDispatchEligible(marker));
  assert.equal(await dispatchApprovedTool(request("callback-error"), a, authority, async () => { await spy(); throw new Error("fixture"); }), "dispatch-outcome-unknown");
  assert.equal(await dispatchApprovedTool(request("final-write-error"), a, authority, async () => {
    await spy();
    first.close();
  }), "dispatch-record-unconfirmed");
  second.close();

  const reopened = connect();
  const recovered = openToolReceiptStore(reopened);
  for (const [id, state, consumption] of [
    ["pre-consume", "intent", "not-consumed"], ["consume-error", "intent", "consumed"],
    ["marker-error", "intent", "consumed"], ["marker-restart", "dispatch-eligible", "consumed"],
    ["callback-error", "dispatch-eligible", "consumed"], ["final-write-error", "dispatch-eligible", "consumed"],
    ["race-a", "dispatched", "consumed"],
  ]) {
    const found = await inspectToolRecovery(id, recovered, authority);
    assert.equal(found?.receipt.state, state);
    assert.equal(found?.receipt.externalEffect, "unknown");
    assert.equal(found?.consumption, consumption);
  }
  const completedBeforeReplay = recovered.find("race-a");
  assert.equal(completedBeforeReplay?.state, "dispatched");
  const dispatchesBeforeReplay = dispatches;
  const consumesBeforeReplay = consumeCalls;
  assert.equal(await dispatchApprovedTool(winner, recovered, authority, spy), "claim-rejected");
  assert.equal(dispatches, dispatchesBeforeReplay);
  assert.equal(consumeCalls, consumesBeforeReplay);
  assert.deepEqual(recovered.find("race-a"), completedBeforeReplay);
  const receiptBeforeReconcileFailure = recovered.find("marker-restart");
  assert.ok(receiptBeforeReconcileFailure);
  let failedReconcileCalls = 0;
  const failingReconciler = { async reconcile(_id: string): Promise<"unknown"> {
    failedReconcileCalls++;
    throw new Error("synthetic reconcile failure");
  } };
  const uncertain = await inspectToolRecovery("marker-restart", recovered, failingReconciler);
  assert.deepEqual(uncertain, { receipt: receiptBeforeReconcileFailure, consumption: "unknown" });
  assert.deepEqual(recovered.find("marker-restart"), receiptBeforeReconcileFailure, "reconcile failure does not mutate receipt");
  assert.equal(failedReconcileCalls, 1);
  assert.equal(await inspectToolRecovery("missing-invocation", recovered, failingReconciler), null);
  assert.equal(failedReconcileCalls, 1, "missing receipt does not call authority");
  assert.equal(dispatches, beforeFailures + 2);
  assert.equal(await dispatchApprovedTool(request("marker-restart"), recovered, authority, spy), "claim-rejected");
  assert.equal(dispatches, beforeFailures + 2);
  assert.equal(recovered.recordVerifiedEffect("pre-consume", "verified-change", "fixture-ref"), false);
  assert.equal(recovered.recordVerifiedEffect("marker-restart", "verified-no-change", "fixture-ref"), true);
  assert.equal(recovered.recordVerifiedEffect("marker-restart", "verified-change", "replacement-ref"), false);
  reopened.close();
  assert.equal(openToolReceiptStore(connect()).find("marker-restart")?.evidenceRef, "fixture-ref");
  console.log("PASS ToolReceiptSyntheticCheck");
} finally {
  for (const db of connections) if (db.open) db.close();
  rmSync(root, { recursive: true, force: true });
}
