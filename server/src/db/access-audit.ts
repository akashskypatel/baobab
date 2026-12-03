import type Database from "better-sqlite3";

export const createAccessAuditSchema = `
  CREATE TABLE IF NOT EXISTS access_audit_events (
    event_id TEXT PRIMARY KEY NOT NULL CHECK (length(event_id) BETWEEN 1 AND 128),
    canonical_body TEXT NOT NULL CHECK (length(canonical_body) > 0)
  )
`;

export function initializeAccessAuditSchema(db: Database.Database): void {
  db.exec(createAccessAuditSchema);
}

export type AccessAuditActor =
  | { kind: "preauth"; principalRef: null }
  | { kind: "application-principal"; principalRef: string };

export type AccessAuditSubject = null | {
  kind: "file";
  fileRef: string;
  projectRef: string | null;
};

export interface AccessAuditEvent {
  eventId: string;
  correlationId: string;
  occurredAtMs: number;
  operation: "read-file-text";
  actor: AccessAuditActor;
  subject: AccessAuditSubject;
  scopeRef: null;
  decision: "allow" | "deny";
  reasonCode: AccessAuditReasonCode;
}

export type AccessAuditReasonCode =
  | "authorized"
  | "authentication_required"
  | "credential_invalid"
  | "credential_expired"
  | "credential_revoked"
  | "policy_denied"
  | "policy_unavailable"
  | "resource_unavailable";

export type AppendVisibility = "inserted_in_transaction" | "identical_existing_event" | "conflict";

const preauthReasons = new Set<AccessAuditReasonCode>([
  "authentication_required",
  "credential_invalid",
  "credential_expired",
  "credential_revoked",
]);
const deniedReasons = new Set<AccessAuditReasonCode>(["policy_denied", "policy_unavailable", "resource_unavailable"]);
const reasonCodes = new Set<AccessAuditReasonCode>([
  "authorized", ...preauthReasons, ...deniedReasons,
]);

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function hasExactKeys(value: Record<string, unknown>, keys: string[]): boolean {
  const actual = Object.keys(value).sort();
  const expected = [...keys].sort();
  return actual.length === expected.length && actual.every((key, index) => key === expected[index]);
}

function isOpaqueRef(value: unknown): value is string {
  return typeof value === "string" && value.length >= 1 && value.length <= 128 && !/[\u0000-\u001f\u007f]/.test(value);
}

function isReasonCode(value: unknown): value is AccessAuditReasonCode {
  return typeof value === "string" && reasonCodes.has(value as AccessAuditReasonCode);
}

function canonicalize(value: unknown): { eventId: string; body: string } {
  if (!record(value) || !hasExactKeys(value, [
    "eventId", "correlationId", "occurredAtMs", "operation", "actor", "subject", "scopeRef", "decision", "reasonCode",
  ])) throw new TypeError("invalid_access_audit_event_shape");

  const eventId = value.eventId;
  const correlationId = value.correlationId;
  const occurredAtMs = value.occurredAtMs;
  const operation = value.operation;
  const actorValue = value.actor;
  const subjectValue = value.subject;
  const scopeRef = value.scopeRef;
  const decision = value.decision;
  const reasonCode = value.reasonCode;

  if (!isOpaqueRef(eventId) || !isOpaqueRef(correlationId) ||
      typeof occurredAtMs !== "number" || !Number.isSafeInteger(occurredAtMs) || occurredAtMs < 0 ||
      operation !== "read-file-text" || scopeRef !== null ||
      (decision !== "allow" && decision !== "deny") || !isReasonCode(reasonCode)) {
    throw new TypeError("invalid_access_audit_event_value");
  }

  let actor: AccessAuditActor;
  if (record(actorValue) && hasExactKeys(actorValue, ["kind", "principalRef"]) &&
      actorValue.kind === "preauth" && actorValue.principalRef === null) {
    actor = { kind: "preauth", principalRef: null };
  } else if (record(actorValue) && hasExactKeys(actorValue, ["kind", "principalRef"]) &&
      actorValue.kind === "application-principal" && isOpaqueRef(actorValue.principalRef)) {
    actor = { kind: "application-principal", principalRef: actorValue.principalRef };
  } else {
    throw new TypeError("invalid_access_audit_actor");
  }

  let subject: AccessAuditSubject;
  if (subjectValue === null) {
    subject = null;
  } else if (record(subjectValue) && hasExactKeys(subjectValue, ["kind", "fileRef", "projectRef"]) &&
      subjectValue.kind === "file" && isOpaqueRef(subjectValue.fileRef) &&
      (subjectValue.projectRef === null || isOpaqueRef(subjectValue.projectRef))) {
    subject = {
      kind: "file",
      fileRef: subjectValue.fileRef,
      projectRef: subjectValue.projectRef,
    };
  } else {
    throw new TypeError("invalid_access_audit_subject");
  }

  if (actor.kind === "preauth") {
    if (decision !== "deny" || subject !== null || !preauthReasons.has(reasonCode)) {
      throw new TypeError("invalid_preauth_access_audit_combination");
    }
  } else if (decision === "allow") {
    if (reasonCode !== "authorized" || subject === null || subject.projectRef === null) {
      throw new TypeError("invalid_allow_access_audit_combination");
    }
  } else if (!deniedReasons.has(reasonCode)) {
    throw new TypeError("invalid_authenticated_deny_access_audit_combination");
  }

  const body = JSON.stringify({
    eventId,
    correlationId,
    occurredAtMs,
    operation,
    actor,
    subject,
    scopeRef,
    decision,
    reasonCode,
  } satisfies AccessAuditEvent);
  return { eventId, body };
}

/** Append a pre-minimized event within the caller's active SQLite transaction. */
export function append(tx: Database.Database, event: AccessAuditEvent): AppendVisibility {
  if (!tx.inTransaction) throw new Error("access_audit_transaction_required");
  const canonical = canonicalize(event);
  const insert = tx.prepare(`
    INSERT INTO access_audit_events (event_id, canonical_body)
    VALUES (?, ?)
    ON CONFLICT(event_id) DO NOTHING
  `).run(canonical.eventId, canonical.body);
  if (insert.changes === 1) return "inserted_in_transaction";

  const existing = tx.prepare<[string], { canonical_body: string }>(
    "SELECT canonical_body FROM access_audit_events WHERE event_id = ?",
  ).get(canonical.eventId);
  if (!existing) throw new Error("access_audit_event_conflict_without_existing_row");
  return existing.canonical_body === canonical.body ? "identical_existing_event" : "conflict";
}
