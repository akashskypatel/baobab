import type { ToolIntent, ToolReceipt, ToolReceiptStore } from "../../server/src/db/tool-receipt-contract.js";
import type { ToolDecision, ToolRequestBinding } from "./tool-policy.js";

type ApprovedDecision = Extract<ToolDecision, { outcome: "allow-after-consumption" }>;

export interface HumanApprovalPort {
  compareAndConsume(request: Readonly<ToolIntent & { binding: ToolRequestBinding; expiresAtMs: number }>): Promise<"consumed-for-this-call" | "denied" | "unknown">;
  reconcile(invocationId: string): Promise<"consumed" | "not-consumed" | "unknown">;
}

export type ToolRunOutcome =
  | "claim-rejected" | "intent-storage-unknown" | "approval-denied" | "consumption-unknown"
  | "dispatch-marker-unconfirmed" | "dispatch-outcome-unknown" | "dispatch-record-unconfirmed" | "dispatched";

export async function dispatchApprovedTool(
  request: Omit<ToolIntent, "approvalId"> & { readonly decision: ApprovedDecision },
  receipts: ToolReceiptStore,
  authority: HumanApprovalPort,
  dispatch: (binding: ToolRequestBinding, invocationId: string) => Promise<void>,
): Promise<ToolRunOutcome> {
  const { decision } = request;
  if (decision?.version !== 1 || decision.outcome !== "allow-after-consumption" ||
      decision.binding?.effectClass !== "state-changing" || !decision.binding.sessionRevision) return "claim-rejected";
  const source = decision.binding;
  const revision = source.sessionRevision;
  const binding: ToolRequestBinding = Object.freeze({
    actor: source.actor, scope: source.scope, resourceId: source.resourceId, branch: source.branch,
    sessionRevision: Object.freeze({
      pairingId: revision.pairingId, sessionId: revision.sessionId, pairEpoch: revision.pairEpoch,
      acceptedSnapshotSequence: revision.acceptedSnapshotSequence,
    }),
    scopeCatalogRevision: source.scopeCatalogRevision, toolRegistryRevision: source.toolRegistryRevision,
    toolId: source.toolId, operation: source.operation, argumentDigest: source.argumentDigest,
    effectClass: source.effectClass,
  });
  const intent: ToolIntent = Object.freeze({
    issuerId: request.issuerId, approvalId: decision.approval, invocationId: request.invocationId,
    decisionId: request.decisionId, branchId: request.branchId,
  });
  const { expiresAtMs } = decision;
  if (intent.branchId !== binding.branch ||
      !Object.values(intent).every(value => typeof value === "string" && value.trim().length > 0) ||
      !Number.isSafeInteger(expiresAtMs) || expiresAtMs < 0) return "claim-rejected";
  try {
    if (!receipts.claim(intent)) return "claim-rejected";
  } catch {
    return "intent-storage-unknown";
  }
  try {
    const result = await authority.compareAndConsume(Object.freeze({ ...intent, binding, expiresAtMs }));
    if (result === "denied") return "approval-denied";
    if (result !== "consumed-for-this-call") return "consumption-unknown";
  } catch {
    return "consumption-unknown";
  }
  try {
    if (!receipts.markDispatchEligible(intent)) return "dispatch-marker-unconfirmed";
  } catch {
    return "dispatch-marker-unconfirmed";
  }
  try {
    await dispatch(binding, intent.invocationId);
  } catch {
    return "dispatch-outcome-unknown";
  }
  try {
    return receipts.markDispatched(intent) ? "dispatched" : "dispatch-record-unconfirmed";
  } catch {
    return "dispatch-record-unconfirmed";
  }
}

export async function inspectToolRecovery(
  invocationId: string,
  receipts: ToolReceiptStore,
  authority: Pick<HumanApprovalPort, "reconcile">,
): Promise<{ receipt: ToolReceipt; consumption: "consumed" | "not-consumed" | "unknown" } | null> {
  const receipt = receipts.find(invocationId);
  if (!receipt) return null;
  try {
    return { receipt, consumption: await authority.reconcile(invocationId) };
  } catch {
    return { receipt, consumption: "unknown" };
  }
}
