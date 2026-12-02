export interface ToolIntent {
  readonly issuerId: string;
  readonly approvalId: string;
  readonly invocationId: string;
  readonly decisionId: string;
  readonly branchId: string;
}

export interface ToolApprovalBinding {
  readonly actor: string;
  readonly scope: string;
  readonly resourceId: string;
  readonly sessionRevision: {
    readonly pairingId: string;
    readonly sessionId: string;
    readonly pairEpoch: string;
    readonly acceptedSnapshotSequence: number;
  };
  readonly branch: string;
  readonly scopeCatalogRevision: string;
  readonly toolRegistryRevision: string;
  readonly toolId: string;
  readonly operation: string;
  readonly argumentDigest: string;
  readonly effectClass: "read-only" | "state-changing";
}

export type ToolReceipt = ToolIntent & {
  readonly state: "intent" | "dispatch-eligible" | "dispatched";
  readonly externalEffect: "unknown" | "verified-change" | "verified-no-change";
  readonly evidenceRef: string | null;
};

export interface ToolReceiptStore {
  claim(intent: ToolIntent): boolean;
  markDispatchEligible(intent: ToolIntent): boolean;
  markDispatched(intent: ToolIntent): boolean;
  find(invocationId: string): ToolReceipt | null;
  recordVerifiedEffect(invocationId: string, effect: "verified-change" | "verified-no-change", evidenceRef: string): boolean;
}
