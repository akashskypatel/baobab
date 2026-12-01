export interface ToolSessionRevision {
  readonly pairingId: string;
  readonly sessionId: string;
  readonly pairEpoch: string;
  readonly acceptedSnapshotSequence: number;
}

export interface ToolRequestBinding {
  readonly actor: string;
  readonly scope: string;
  readonly resourceId: string;
  readonly sessionRevision: ToolSessionRevision;
  readonly branch: string;
  readonly scopeCatalogRevision: string;
  readonly toolRegistryRevision: string;
  readonly toolId: string;
  readonly operation: string;
  readonly argumentDigest: string;
  readonly effectClass: "read-only" | "state-changing";
}

export interface HumanToolApproval {
  readonly id: string;
  readonly authority: "human";
  readonly binding: ToolRequestBinding;
  readonly expiresAtMs: number;
}

export interface ToolPermissionFacts {
  readonly binding: ToolRequestBinding;
  readonly scopeSelection: "selected" | "ambiguous" | "unassigned";
  readonly sessionReadiness: "connected-reconciled" | "disconnected" | "unreconciled" | "unknown";
  readonly piPermission: "allowed" | "denied" | "unknown";
  readonly osRestriction: "allowed" | "denied" | "unknown";
  readonly readOnlyPolicy: "allowed" | "denied" | "unknown";
}

export type ToolDecision =
  | { readonly version: 1; readonly outcome: "deny"; readonly reason: "invalid-input" | "permission-denied" | "read-policy-denied" | "approval-required" | "approval-mismatch" | "approval-expired" }
  | { readonly version: 1; readonly outcome: "allow"; readonly binding: ToolRequestBinding; readonly approval: null; readonly expiresAtMs: null }
  | { readonly version: 1; readonly outcome: "allow-after-consumption"; readonly binding: ToolRequestBinding; readonly approval: string; readonly expiresAtMs: number };

function opaqueId(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function sameBinding(left: ToolRequestBinding | null | undefined, right: ToolRequestBinding): boolean {
  return !!left?.sessionRevision && left.actor === right.actor && left.scope === right.scope &&
    left.resourceId === right.resourceId &&
    left.sessionRevision.pairingId === right.sessionRevision.pairingId &&
    left.sessionRevision.sessionId === right.sessionRevision.sessionId &&
    left.sessionRevision.pairEpoch === right.sessionRevision.pairEpoch &&
    left.sessionRevision.acceptedSnapshotSequence === right.sessionRevision.acceptedSnapshotSequence &&
    left.branch === right.branch && left.scopeCatalogRevision === right.scopeCatalogRevision &&
    left.toolRegistryRevision === right.toolRegistryRevision && left.toolId === right.toolId &&
    left.operation === right.operation &&
    left.argumentDigest === right.argumentDigest && left.effectClass === right.effectClass;
}

export function decideToolAction(
  request: ToolRequestBinding | null,
  trustedFacts: ToolPermissionFacts | null,
  trustedApproval: HumanToolApproval | null,
  nowMs: number,
): ToolDecision {
  const deny = (reason: Extract<ToolDecision, { outcome: "deny" }>["reason"]): ToolDecision =>
    ({ version: 1, outcome: "deny", reason });
  const revision = request?.sessionRevision;
  if (!request || !revision || !Number.isSafeInteger(nowMs) || nowMs < 0 ||
      !Number.isSafeInteger(revision.acceptedSnapshotSequence) || revision.acceptedSnapshotSequence < 0 ||
      ![request.actor, request.scope, request.resourceId, revision.pairingId, revision.sessionId, revision.pairEpoch,
        request.branch, request.scopeCatalogRevision, request.toolRegistryRevision, request.toolId,
        request.operation, request.argumentDigest].every(opaqueId) ||
      (request.effectClass !== "read-only" && request.effectClass !== "state-changing")) {
    return deny("invalid-input");
  }
  if (trustedFacts?.scopeSelection !== "selected" || trustedFacts.sessionReadiness !== "connected-reconciled" ||
      !sameBinding(trustedFacts.binding, request) ||
      trustedFacts.piPermission !== "allowed" || trustedFacts.osRestriction !== "allowed") {
    return deny("permission-denied");
  }
  const binding = {
    actor: request.actor,
    scope: request.scope,
    resourceId: request.resourceId,
    sessionRevision: {
      pairingId: revision.pairingId,
      sessionId: revision.sessionId,
      pairEpoch: revision.pairEpoch,
      acceptedSnapshotSequence: revision.acceptedSnapshotSequence,
    },
    branch: request.branch,
    scopeCatalogRevision: request.scopeCatalogRevision,
    toolRegistryRevision: request.toolRegistryRevision,
    toolId: request.toolId,
    operation: request.operation,
    argumentDigest: request.argumentDigest,
    effectClass: request.effectClass,
  };
  if (binding.effectClass === "read-only") {
    return trustedFacts.readOnlyPolicy === "allowed"
      ? { version: 1, outcome: "allow", binding, approval: null, expiresAtMs: null }
      : deny("read-policy-denied");
  }
  if (!trustedApproval || trustedApproval.authority !== "human" || !opaqueId(trustedApproval.id)) {
    return deny("approval-required");
  }
  if (!sameBinding(trustedApproval.binding, binding)) return deny("approval-mismatch");
  if (!Number.isSafeInteger(trustedApproval.expiresAtMs) || nowMs >= trustedApproval.expiresAtMs) {
    return deny("approval-expired");
  }
  return { version: 1, outcome: "allow-after-consumption", binding,
    approval: trustedApproval.id, expiresAtMs: trustedApproval.expiresAtMs };
}
