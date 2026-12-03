import type Database from "better-sqlite3";

export const createAccessAdminAuditSchema = `
  CREATE TABLE IF NOT EXISTS access_admin_events (
    event_id TEXT PRIMARY KEY NOT NULL CHECK (length(event_id) BETWEEN 1 AND 128),
    canonical_body TEXT NOT NULL CHECK (length(canonical_body) > 0)
  )
`;

/** Explicit initializer for disposable fixture or owner-approved migration only; not startup-wired. */
export function initializeAccessAdminAuditSchema(db: Database.Database): void {
  db.exec(createAccessAdminAuditSchema);
}

export type AdminAuditSubject =
  | {
      kind: "actor";
      ref: string;
      initialGrant: { projectRef: string; fileRef: string };
    }
  | { kind: "credential"; ref: string };

export interface AdminAuditEvent {
  eventId: string;
  correlationId: string;
  occurredAtMs: number;
  actor: { kind: "local-operator"; operatorRef: string };
  operation: "credential.bootstrap" | "credential.revoke";
  outcome: "allow";
  reason: "provisioned" | "revoked";
  scopeId: null;
  subject: AdminAuditSubject;
}

export type AdminAppendVisibility = "inserted_in_transaction" | "identical_existing_event" | "conflict";

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function hasExactKeys(value: Record<string, unknown>, keys: string[]): boolean {
  const actual = Object.keys(value).sort();
  const expected = [...keys].sort();
  return actual.length === expected.length && actual.every((key, index) => key === expected[index]);
}

function validRef(value: unknown): value is string {
  return typeof value === "string" && value.length >= 1 && value.length <= 128 && !/[\u0000-\u001f\u007f]/.test(value);
}

function canonicalize(value: unknown): { eventId: string; body: string } {
  if (!record(value) || !hasExactKeys(value, [
    "eventId", "correlationId", "occurredAtMs", "actor", "operation", "outcome", "reason", "scopeId", "subject",
  ])) throw new TypeError("invalid_admin_audit_event_shape");

  const eventId = value.eventId;
  const correlationId = value.correlationId;
  const occurredAtMs = value.occurredAtMs;
  const actorValue = value.actor;
  const operation = value.operation;
  const outcome = value.outcome;
  const reason = value.reason;
  const scopeId = value.scopeId;
  const subjectValue = value.subject;

  if (!validRef(eventId) || !validRef(correlationId) ||
      typeof occurredAtMs !== "number" || !Number.isSafeInteger(occurredAtMs) || occurredAtMs < 0 ||
      (operation !== "credential.bootstrap" && operation !== "credential.revoke") ||
      outcome !== "allow" || scopeId !== null) {
    throw new TypeError("invalid_admin_audit_event_value");
  }
  if (!record(actorValue) || !hasExactKeys(actorValue, ["kind", "operatorRef"]) ||
      actorValue.kind !== "local-operator" || !validRef(actorValue.operatorRef)) {
    throw new TypeError("invalid_admin_audit_operator");
  }

  let subject: AdminAuditSubject;
  if (operation === "credential.bootstrap" && reason === "provisioned" &&
      record(subjectValue) && hasExactKeys(subjectValue, ["kind", "ref", "initialGrant"]) &&
      subjectValue.kind === "actor" && validRef(subjectValue.ref) &&
      record(subjectValue.initialGrant) && hasExactKeys(subjectValue.initialGrant, ["projectRef", "fileRef"]) &&
      validRef(subjectValue.initialGrant.projectRef) && validRef(subjectValue.initialGrant.fileRef)) {
    subject = {
      kind: "actor",
      ref: subjectValue.ref,
      initialGrant: {
        projectRef: subjectValue.initialGrant.projectRef,
        fileRef: subjectValue.initialGrant.fileRef,
      },
    };
  } else if (operation === "credential.revoke" && reason === "revoked" &&
      record(subjectValue) && hasExactKeys(subjectValue, ["kind", "ref"]) &&
      subjectValue.kind === "credential" && validRef(subjectValue.ref)) {
    subject = { kind: "credential", ref: subjectValue.ref };
  } else {
    throw new TypeError("invalid_admin_audit_operation_subject_reason");
  }

  return {
    eventId,
    body: JSON.stringify({
      eventId,
      correlationId,
      occurredAtMs,
      actor: { kind: "local-operator", operatorRef: actorValue.operatorRef },
      operation,
      outcome: "allow",
      reason,
      scopeId: null,
      subject,
    } satisfies AdminAuditEvent),
  };
}

/** Append provisional visibility only; caller commit is required and this does not signal mutation success. */
export function appendAdminEvent(tx: Database.Database, event: AdminAuditEvent): AdminAppendVisibility {
  if (!tx.inTransaction) throw new Error("admin_audit_transaction_required");
  const canonical = canonicalize(event);
  const inserted = tx.prepare(`
    INSERT INTO access_admin_events (event_id, canonical_body)
    VALUES (?, ?)
    ON CONFLICT(event_id) DO NOTHING
  `).run(canonical.eventId, canonical.body);
  if (inserted.changes === 1) return "inserted_in_transaction";

  const existing = tx.prepare<[string], { canonical_body: string }>(
    "SELECT canonical_body FROM access_admin_events WHERE event_id = ?",
  ).get(canonical.eventId);
  if (!existing) throw new Error("admin_audit_event_conflict_without_existing_row");
  return existing.canonical_body === canonical.body ? "identical_existing_event" : "conflict";
}
