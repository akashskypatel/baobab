import type Database from "better-sqlite3";
import type { ToolIntent, ToolReceipt, ToolReceiptStore } from "./tool-receipt-contract.js";

export const createToolReceiptSchema = `
  CREATE TABLE IF NOT EXISTS tool_receipts_v1 (
    invocation_id TEXT PRIMARY KEY NOT NULL,
    issuer_id TEXT NOT NULL,
    approval_id TEXT NOT NULL,
    decision_id TEXT NOT NULL,
    branch_id TEXT NOT NULL,
    state TEXT NOT NULL CHECK (state IN ('intent', 'dispatch-eligible', 'dispatched')),
    external_effect TEXT NOT NULL CHECK (external_effect IN ('unknown', 'verified-change', 'verified-no-change')),
    evidence_ref TEXT,
    UNIQUE (issuer_id, approval_id),
    CHECK ((external_effect = 'unknown' AND evidence_ref IS NULL) OR
           (external_effect <> 'unknown' AND evidence_ref IS NOT NULL AND state <> 'intent'))
  )
`;

function normalizeReceiptSchema(sql: string): string {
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
    } else if (quoted) {
      normalized += character;
    } else {
      outside += character;
    }
  }
  normalized += outside.replace(/\bif\s+not\s+exists\b/gi, "").replace(/\s+/g, " ").toLowerCase();
  return normalized.trim().replace(/;$/, "").trim();
}

export function initializeToolReceiptSchema(db: Database.Database): ToolReceiptStore {
  return db.transaction(() => {
    db.exec(createToolReceiptSchema);
    const existing = db.prepare<[string], { sql: string | null }>(
      "SELECT sql FROM sqlite_schema WHERE type = 'table' AND name = ?",
    ).get("tool_receipts_v1");
    if (!existing?.sql || normalizeReceiptSchema(existing.sql) !== normalizeReceiptSchema(createToolReceiptSchema)) {
      throw new Error("incompatible-tool-receipts-v1-schema");
    }
    return openToolReceiptStore(db);
  }).immediate();
}

export function openToolReceiptStore(db: Database.Database): ToolReceiptStore {
  if (db.memory || db.readonly) throw new Error("durable-writable-receipt-db-required");
  const claim = db.prepare(`
    INSERT INTO tool_receipts_v1
      (invocation_id, issuer_id, approval_id, decision_id, branch_id, state, external_effect)
    VALUES (@invocationId, @issuerId, @approvalId, @decisionId, @branchId, 'intent', 'unknown')
    ON CONFLICT DO NOTHING
  `);
  const advance = db.prepare(`
    UPDATE tool_receipts_v1 SET state = @next
    WHERE invocation_id = @invocationId AND issuer_id = @issuerId AND approval_id = @approvalId
      AND decision_id = @decisionId AND branch_id = @branchId AND state = @previous
  `);
  const find = db.prepare<[string], ToolReceipt>(`
    SELECT invocation_id AS invocationId, issuer_id AS issuerId, approval_id AS approvalId,
           decision_id AS decisionId, branch_id AS branchId, state,
           external_effect AS externalEffect, evidence_ref AS evidenceRef
    FROM tool_receipts_v1 WHERE invocation_id = ?
  `);
  const verifyEffect = db.prepare(`
    UPDATE tool_receipts_v1 SET external_effect = ?, evidence_ref = ?
    WHERE invocation_id = ? AND state IN ('dispatch-eligible', 'dispatched') AND external_effect = 'unknown'
  `);
  function requireDurableAutocommit(): void {
    if (db.inTransaction) throw new Error("receipt-write-in-outer-transaction");
    const journal = db.pragma("journal_mode", { simple: true });
    const synchronous = db.pragma("synchronous", { simple: true });
    if ((journal !== "wal" && journal !== "delete") || (synchronous !== 2 && synchronous !== 3)) {
      throw new Error("durable-receipt-settings-required");
    }
  }
  function transition(intent: ToolIntent, previous: ToolReceipt["state"], next: ToolReceipt["state"]): boolean {
    requireDurableAutocommit();
    return advance.run({ ...intent, previous, next }).changes === 1;
  }
  return {
    claim(intent) {
      requireDurableAutocommit();
      return claim.run(intent).changes === 1;
    },
    markDispatchEligible: intent => transition(intent, "intent", "dispatch-eligible"),
    markDispatched: intent => transition(intent, "dispatch-eligible", "dispatched"),
    find: invocationId => find.get(invocationId) ?? null,
    recordVerifiedEffect(invocationId, effect, evidenceRef) {
      if ((effect !== "verified-change" && effect !== "verified-no-change") || !evidenceRef.trim()) return false;
      requireDurableAutocommit();
      return verifyEffect.run(effect, evidenceRef, invocationId).changes === 1;
    },
  };
}
