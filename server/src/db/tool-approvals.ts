import { randomUUID } from "node:crypto";
import type Database from "better-sqlite3";
import type { ToolApprovalBinding, ToolIntent } from "./tool-receipt-contract.js";

export const createToolApprovalSchema = `
  CREATE TABLE IF NOT EXISTS tool_approvals_v1 (
    issuer_id TEXT NOT NULL,
    approval_id TEXT NOT NULL,
    confirmation_id TEXT NOT NULL,
    binding_json TEXT NOT NULL,
    created_at_ms INTEGER NOT NULL,
    expires_at_ms INTEGER NOT NULL,
    state TEXT NOT NULL CHECK (state IN ('issued', 'consumed', 'revoked', 'expired')),
    consumed_invocation_id TEXT UNIQUE,
    consumed_decision_id TEXT,
    PRIMARY KEY (issuer_id, approval_id),
    UNIQUE (issuer_id, confirmation_id),
    CHECK (expires_at_ms > created_at_ms),
    CHECK ((state = 'consumed' AND consumed_invocation_id IS NOT NULL AND consumed_decision_id IS NOT NULL) OR
           (state <> 'consumed' AND consumed_invocation_id IS NULL AND consumed_decision_id IS NULL))
  )
`;

const MAX_CONFIRMATION_VALIDITY_MS = 60_000;

export interface TrustedToolConfirmation {
  readonly kind: "tool-action-confirmation";
  readonly issuerId: string;
  readonly confirmationId: string;
  readonly pairEpoch: string;
  readonly binding: ToolApprovalBinding;
  readonly confirmedAtMs: number;
  readonly expiresAtMs: number;
}

export interface CurrentToolApprovalFacts {
  readonly issuerId: string;
  readonly pairEpoch: string;
  readonly state: "active" | "revoked" | "missing";
  readonly leaseExpiresAtMs: number;
  readonly binding: ToolApprovalBinding | null;
}

export interface ToolApprovalAuthority {
  issue(input: {
    readonly issuerId: string;
    readonly binding: ToolApprovalBinding;
    readonly expiresAtMs: number;
    readonly confirmation: TrustedToolConfirmation;
  }): string | null;
  compareAndConsume(input: ToolIntent & { binding: ToolApprovalBinding; expiresAtMs: number }): Promise<"consumed-for-this-call" | "denied" | "unknown">;
  reconcile(invocationId: string): Promise<"consumed" | "not-consumed" | "unknown">;
  revokeIssuer(issuerId: string): "revoked" | "no-unspent-approval" | "unknown";
}

type ApprovalRow = {
  issuer_id: string;
  approval_id: string;
  confirmation_id: string;
  binding_json: string;
  created_at_ms: number;
  expires_at_ms: number;
  state: "issued" | "consumed" | "revoked" | "expired";
  consumed_invocation_id: string | null;
  consumed_decision_id: string | null;
};

function bindingJson(binding: ToolApprovalBinding | null | undefined): string | null {
  if (!binding || !binding.sessionRevision) return null;
  const revision = binding.sessionRevision;
  const strings = [binding.actor, binding.scope, binding.resourceId, revision.pairingId, revision.sessionId,
    revision.pairEpoch, binding.branch, binding.scopeCatalogRevision, binding.toolRegistryRevision,
    binding.toolId, binding.operation, binding.argumentDigest];
  if (!strings.every(value => typeof value === "string" && value.trim().length > 0) ||
      !Number.isSafeInteger(revision?.acceptedSnapshotSequence) || revision.acceptedSnapshotSequence < 0 ||
      (binding.effectClass !== "read-only" && binding.effectClass !== "state-changing")) return null;
  return JSON.stringify([
    binding.actor, binding.scope, binding.resourceId,
    revision.pairingId, revision.sessionId, revision.pairEpoch, revision.acceptedSnapshotSequence,
    binding.branch, binding.scopeCatalogRevision, binding.toolRegistryRevision, binding.toolId,
    binding.operation, binding.argumentDigest, binding.effectClass,
  ]);
}

function durableWriteSettings(db: Database.Database): boolean {
  if (db.memory || db.readonly || db.inTransaction) return false;
  const journal = db.pragma("journal_mode", { simple: true });
  const synchronous = db.pragma("synchronous", { simple: true });
  return (journal === "wal" || journal === "delete") && (synchronous === 2 || synchronous === 3);
}

function normalizeSchema(sql: string): string {
  let normalized = "";
  let outside = "";
  let quoted = false;
  for (let index = 0; index < sql.length; index += 1) {
    const character = sql[index];
    if (character === "'") {
      if (quoted && sql[index + 1] === "'") {
        normalized += "''";
        index += 1;
      } else {
        normalized += outside.replace(/\bif\s+not\s+exists\b/gi, "").replace(/\s+/g, " ").toLowerCase();
        outside = "";
        normalized += character;
        quoted = !quoted;
      }
    } else if (quoted) normalized += character;
    else outside += character;
  }
  normalized += outside.replace(/\bif\s+not\s+exists\b/gi, "").replace(/\s+/g, " ").toLowerCase();
  return normalized.trim().replace(/;$/, "").trim();
}

export function initializeToolApprovalAuthority(db: Database.Database): number {
  if (!durableWriteSettings(db)) throw new Error("durable-tool-approval-settings-required");
  return db.transaction(() => {
    db.exec(createToolApprovalSchema);
    const schema = db.prepare<[], { sql: string | null }>(
      "SELECT sql FROM sqlite_schema WHERE type = 'table' AND name = 'tool_approvals_v1'",
    ).get();
    if (!schema?.sql || normalizeSchema(schema.sql) !== normalizeSchema(createToolApprovalSchema)) {
      throw new Error("incompatible-tool-approvals-v1-schema");
    }
    return db.prepare("UPDATE tool_approvals_v1 SET state = 'revoked' WHERE state = 'issued'").run().changes;
  }).immediate();
}

export function createToolApprovalAuthority(
  db: Database.Database,
  currentFacts: (issuerId: string) => CurrentToolApprovalFacts | null,
  now: () => number = Date.now,
): ToolApprovalAuthority {
  const insert = db.prepare(`
    INSERT INTO tool_approvals_v1
      (issuer_id, approval_id, confirmation_id, binding_json, created_at_ms, expires_at_ms, state)
    VALUES (@issuerId, @approvalId, @confirmationId, @bindingJson, @createdAtMs, @expiresAtMs, 'issued')
    ON CONFLICT DO NOTHING
  `);
  const receipt = db.prepare<[string], { issuer_id: string; approval_id: string; decision_id: string; branch_id: string; state: string }>(`
    SELECT issuer_id, approval_id, decision_id, branch_id, state FROM tool_receipts_v1 WHERE invocation_id = ?
  `);
  const find = db.prepare<[string, string], ApprovalRow>(`
    SELECT issuer_id, approval_id, confirmation_id, binding_json, created_at_ms, expires_at_ms, state,
           consumed_invocation_id, consumed_decision_id
    FROM tool_approvals_v1 WHERE issuer_id = ? AND approval_id = ?
  `);

  function requireDurableWrite(): void {
    if (!durableWriteSettings(db)) throw new Error("durable-tool-approval-settings-required");
  }

  function invalidateIssuer(issuerId: string): number {
    requireDurableWrite();
    return db.transaction(() => db.prepare(
      "UPDATE tool_approvals_v1 SET state = 'revoked' WHERE issuer_id = ? AND state = 'issued'",
    ).run(issuerId).changes).immediate();
  }

  return {
    issue(input) {
      const binding = bindingJson(input.binding);
      try {
        if (!durableWriteSettings(db) || !binding || input.binding.effectClass !== "state-changing" ||
            input.issuerId !== input.binding.sessionRevision.pairingId || !input.confirmation ||
            input.confirmation.kind !== "tool-action-confirmation" || input.confirmation.issuerId !== input.issuerId ||
            typeof input.confirmation.confirmationId !== "string" || !input.confirmation.confirmationId.trim() ||
            !Number.isSafeInteger(input.confirmation.confirmedAtMs) || input.confirmation.confirmedAtMs < 0 ||
            !Number.isSafeInteger(input.confirmation.expiresAtMs) ||
            input.confirmation.expiresAtMs <= input.confirmation.confirmedAtMs ||
            input.confirmation.expiresAtMs - input.confirmation.confirmedAtMs > MAX_CONFIRMATION_VALIDITY_MS ||
            bindingJson(input.confirmation.binding) !== binding || !Number.isSafeInteger(input.expiresAtMs)) return null;
        return db.transaction(() => {
          const facts = currentFacts(input.issuerId);
          const createdAtMs = now();
          if (!Number.isSafeInteger(createdAtMs) || createdAtMs < 0 ||
              input.confirmation.confirmedAtMs > createdAtMs || createdAtMs >= input.confirmation.expiresAtMs ||
              input.issuerId !== facts?.issuerId || facts.state !== "active" ||
              facts.pairEpoch !== input.binding.sessionRevision.pairEpoch || input.confirmation.pairEpoch !== facts.pairEpoch ||
              !Number.isSafeInteger(facts.leaseExpiresAtMs) || facts.leaseExpiresAtMs <= createdAtMs ||
              bindingJson(facts.binding) !== binding || input.expiresAtMs <= createdAtMs ||
              input.expiresAtMs > input.confirmation.expiresAtMs || input.expiresAtMs > facts.leaseExpiresAtMs) return null;
          const approvalId = randomUUID();
          return insert.run({ issuerId: input.issuerId, approvalId, confirmationId: input.confirmation.confirmationId,
            bindingJson: binding, createdAtMs, expiresAtMs: input.expiresAtMs }).changes === 1 ? approvalId : null;
        }).immediate();
      } catch {
        return null;
      }
    },
    async compareAndConsume(input) {
      try {
        const inputBinding = bindingJson(input.binding);
        if (!inputBinding || input.issuerId !== input.binding.sessionRevision.pairingId ||
            input.branchId !== input.binding.branch || input.binding.effectClass !== "state-changing") return "denied";
        requireDurableWrite();
        return db.transaction(() => {
          const receiptRow = receipt.get(input.invocationId);
          if (!receiptRow || receiptRow.state !== "intent" || receiptRow.issuer_id !== input.issuerId ||
              receiptRow.approval_id !== input.approvalId || receiptRow.decision_id !== input.decisionId ||
              receiptRow.branch_id !== input.branchId) return "denied" as const;
          const approval = find.get(input.issuerId, input.approvalId);
          if (!approval || approval.state !== "issued" || approval.binding_json !== inputBinding ||
              approval.expires_at_ms !== input.expiresAtMs) {
            return "denied" as const;
          }
          const facts = currentFacts(input.issuerId);
          const stamp = now();
          if (!Number.isSafeInteger(stamp) || stamp < 0 || stamp < approval.created_at_ms) return "unknown" as const;
          if (facts && facts.issuerId !== input.issuerId) return "unknown" as const;
          if (!facts || facts.state !== "active" || facts.pairEpoch !== input.binding.sessionRevision.pairEpoch ||
              !Number.isSafeInteger(facts.leaseExpiresAtMs) || facts.leaseExpiresAtMs <= stamp) {
            db.prepare("UPDATE tool_approvals_v1 SET state = 'revoked' WHERE issuer_id = ? AND state = 'issued'")
              .run(input.issuerId);
            return "denied" as const;
          }
          if (bindingJson(facts.binding) !== inputBinding) {
            db.prepare("UPDATE tool_approvals_v1 SET state = 'revoked' WHERE issuer_id = ? AND approval_id = ? AND state = 'issued'")
              .run(input.issuerId, input.approvalId);
            return "denied" as const;
          }
          if (stamp >= approval.expires_at_ms) {
            db.prepare("UPDATE tool_approvals_v1 SET state = 'expired' WHERE issuer_id = ? AND approval_id = ? AND state = 'issued'")
              .run(input.issuerId, input.approvalId);
            return "denied" as const;
          }
          const changed = db.prepare(`
            UPDATE tool_approvals_v1 SET state = 'consumed', consumed_invocation_id = ?, consumed_decision_id = ?
            WHERE issuer_id = ? AND approval_id = ? AND state = 'issued' AND binding_json = ? AND expires_at_ms > ?
          `).run(input.invocationId, input.decisionId, input.issuerId, input.approvalId, inputBinding, stamp).changes;
          return changed === 1 ? "consumed-for-this-call" as const : "denied" as const;
        }).immediate();
      } catch {
        return "unknown";
      }
    },
    async reconcile(invocationId) {
      try {
        const receiptRow = receipt.get(invocationId);
        if (!receiptRow) return "unknown";
        const approval = find.get(receiptRow.issuer_id, receiptRow.approval_id);
        if (!approval || approval.consumed_decision_id && approval.consumed_decision_id !== receiptRow.decision_id) return "unknown";
        if (approval.state === "consumed" && approval.consumed_invocation_id === invocationId &&
            approval.consumed_decision_id === receiptRow.decision_id) return "consumed";
        if (approval.state !== "consumed" && approval.consumed_invocation_id === null &&
            approval.consumed_decision_id === null && receiptRow.state === "intent") return "not-consumed";
        return "unknown";
      } catch {
        return "unknown";
      }
    },
    revokeIssuer(issuerId) {
      try {
        return invalidateIssuer(issuerId) > 0 ? "revoked" : "no-unspent-approval";
      } catch {
        return "unknown";
      }
    },
  };
}
