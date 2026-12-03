import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import type Database from "better-sqlite3";

export const accessAuthoritySchema = `
  CREATE TABLE IF NOT EXISTS access_actors_v1 (
    actor_id TEXT PRIMARY KEY NOT NULL,
    created_at_ms INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS access_credentials_v1 (
    credential_id TEXT PRIMARY KEY NOT NULL,
    actor_id TEXT NOT NULL REFERENCES access_actors_v1(actor_id),
    verifier BLOB NOT NULL CHECK (typeof(verifier) = 'blob' AND length(verifier) = 32),
    issued_at_ms INTEGER NOT NULL,
    expires_at_ms INTEGER NOT NULL,
    revoked_at_ms INTEGER,
    CHECK (expires_at_ms > issued_at_ms)
  );
  CREATE TABLE IF NOT EXISTS access_policy_meta_v1 (
    singleton_id INTEGER PRIMARY KEY CHECK (singleton_id = 1),
    revision TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS access_grants_v1 (
    actor_id TEXT NOT NULL REFERENCES access_actors_v1(actor_id),
    operation TEXT NOT NULL,
    project_id TEXT NOT NULL,
    subject_id TEXT NOT NULL,
    destination TEXT NOT NULL,
    created_at_ms INTEGER NOT NULL,
    revoked_at_ms INTEGER,
    PRIMARY KEY (actor_id, operation, project_id, subject_id, destination)
  );
`;

export type AccessAuditEvent = {
  eventId: string;
  correlationId: string;
  operatorId: string | null;
  targetActorId: string | null;
  scopeId: string | null;
  projectId: string | null;
  subjectType: "actor" | "credential" | "file" | null;
  subjectId: string | null;
  operation: "credential.bootstrap" | "credential.revoke" | "file.read-text";
  outcome: "allow" | "deny";
  reason: "provisioned" | "revoked" | "credential-invalid" | "policy-denied";
  occurredAtMs: number;
};

/** Synchronous same-connection append only. Caller owns the enclosing transaction and commit. */
export type AppendAccessEvent = (tx: Database.Database, event: AccessAuditEvent) =>
  "inserted_in_transaction" | "identical_existing_event" | "conflict";

export type TrustedOperatorContext = {
  // Trusted input from the future OS-authorized CLI adapter; this module does not authenticate it.
  readonly operatorId: string;
  readonly authorizationSource: "os-acl";
};

export type AccessCredential = {
  readonly credentialId: string;
  readonly actorId: string;
  readonly token: string;
  readonly expiresAtMs: number;
};

export type MutationResult<T> =
  | { readonly status: "committed"; readonly value: T }
  | { readonly status: "invalid"; readonly reason: string }
  | { readonly status: "denied" }
  | { readonly status: "conflict" }
  | { readonly status: "rolled-back" }
  | { readonly status: "unknown" };

export type AccessCheck =
  | { readonly status: "allow"; readonly actorId: string; readonly projectId: string; readonly subjectId: string; readonly policyRevision: string; readonly expiresAtMs: number }
  | { readonly status: "deny" }
  | { readonly status: "unavailable" }
  | { readonly status: "invalid" };

const MIN_TTL_SECONDS = 300;
const MAX_TTL_SECONDS = 86400;
const nonempty = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0;
const safeTime = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0;

class DomainConflict extends Error {}

function verifier(token: string): Buffer {
  return createHash("sha256").update(token, "ascii").digest();
}

function isCanonicalCredentialToken(value: unknown): value is string {
  if (typeof value !== "string" || value.length !== 43 || !/^[A-Za-z0-9_-]+$/.test(value)) return false;
  const decoded = Buffer.from(value, "base64url");
  return decoded.length === 32 && decoded.toString("base64url") === value;
}

function validOperator(operator: TrustedOperatorContext): boolean {
  return !!operator && nonempty(operator.operatorId) && operator.authorizationSource === "os-acl";
}

function appendMutationEvent(
  tx: Database.Database,
  append: AppendAccessEvent,
  event: AccessAuditEvent,
): void {
  if (!tx.inTransaction) throw new Error("audit-appender-requires-active-transaction");
  const result = append(tx, event);
  if (!tx.inTransaction) throw new Error("audit-appender-ended-transaction");
  if (result === "inserted_in_transaction") return;
  throw new DomainConflict(result === "identical_existing_event" ? "access-event-duplicate" : "access-event-conflict");
}

function runOwnedMutation<T>(db: Database.Database, action: () => T): MutationResult<T> {
  if (db.inTransaction) return { status: "invalid", reason: "transaction-already-active" };
  let begun = false;
  try {
    db.exec("BEGIN IMMEDIATE");
    begun = true;
    const value = action();
    if (!db.inTransaction) return { status: "unknown" };
    try {
      db.exec("COMMIT");
    } catch {
      try { if (db.inTransaction) db.exec("ROLLBACK"); } catch { /* transaction outcome remains unknown */ }
      return { status: "unknown" };
    }
    return { status: "committed", value };
  } catch (error) {
    if (!begun) return { status: "unknown" };
    if (!db.inTransaction) return { status: "unknown" };
    try { if (db.inTransaction) db.exec("ROLLBACK"); }
    catch { return { status: "unknown" }; }
    if (error instanceof DomainConflict) return { status: "conflict" };
    return { status: "rolled-back" };
  }
}

export function initializeAccessAuthority(db: Database.Database, nowEpochMs: number): void {
  if (!safeTime(nowEpochMs)) throw new Error("invalid-time");
  db.transaction(() => {
    db.exec(accessAuthoritySchema);
    db.prepare(`INSERT OR IGNORE INTO access_policy_meta_v1 (singleton_id, revision)
      VALUES (1, ?)` ).run(randomUUID());
  }).immediate();
}

export function bootstrapOperatorCredential(input: {
  db: Database.Database;
  operator: TrustedOperatorContext;
  actorId: string;
  projectId: string;
  subjectId: string;
  destination: string;
  ttlSeconds: number;
  nowEpochMs: number;
  append: AppendAccessEvent;
}): MutationResult<AccessCredential> {
  const { db, operator, actorId, projectId, subjectId, destination, ttlSeconds, nowEpochMs, append } = input;
  if (!validOperator(operator)) return { status: "denied" };
  if (!nonempty(actorId) || !nonempty(projectId) || !nonempty(subjectId) ||
      !nonempty(destination) || destination !== "baobab.files.read-text" ||
      !Number.isSafeInteger(ttlSeconds) || ttlSeconds < MIN_TTL_SECONDS || ttlSeconds > MAX_TTL_SECONDS ||
      !safeTime(nowEpochMs) || !db || typeof append !== "function") return { status: "invalid", reason: "invalid-provision-input" };

  const credentialId = randomUUID();
  const token = randomBytes(32).toString("base64url");
  const expiresAtMs = nowEpochMs + ttlSeconds * 1000;
  if (!safeTime(expiresAtMs)) return { status: "invalid", reason: "expiry-overflow" };
  const event: AccessAuditEvent = {
    eventId: randomUUID(), correlationId: randomUUID(), operatorId: operator.operatorId, targetActorId: actorId,
    scopeId: null, projectId, subjectType: "actor", subjectId: actorId, operation: "credential.bootstrap", outcome: "allow",
    reason: "provisioned", occurredAtMs: nowEpochMs,
  };
  return runOwnedMutation(db, () => {
      const actorCount = db.prepare<[], { count: number }>("SELECT COUNT(*) AS count FROM access_actors_v1").get()?.count ?? 0;
      if (actorCount !== 0) throw new DomainConflict("bootstrap-already-completed");
      db.prepare("INSERT INTO access_actors_v1 (actor_id, created_at_ms) VALUES (?, ?)").run(actorId, nowEpochMs);
      db.prepare(`INSERT INTO access_credentials_v1
        (credential_id, actor_id, verifier, issued_at_ms, expires_at_ms, revoked_at_ms)
        VALUES (?, ?, ?, ?, ?, NULL)`).run(credentialId, actorId, verifier(token), nowEpochMs, expiresAtMs);
      const grant = db.prepare(`INSERT INTO access_grants_v1
        (actor_id, operation, project_id, subject_id, destination, created_at_ms, revoked_at_ms)
        VALUES (?, ?, ?, ?, ?, ?, NULL)`)
        .run(actorId, "read-file-text", projectId, subjectId, destination, nowEpochMs);
      if (grant.changes !== 1) throw new Error("grant-write-failed");
      db.prepare("UPDATE access_policy_meta_v1 SET revision = ? WHERE singleton_id = 1").run(randomUUID());
      appendMutationEvent(db, append, event);
      return { credentialId, actorId, token, expiresAtMs } satisfies AccessCredential;
    });
}

export function revokeOperatorCredential(input: {
  db: Database.Database;
  operator: TrustedOperatorContext;
  credentialId: string;
  nowEpochMs: number;
  append: AppendAccessEvent;
}): MutationResult<null> {
  const { db, operator, credentialId, nowEpochMs, append } = input;
  if (!validOperator(operator)) return { status: "denied" };
  if (!nonempty(credentialId) || !safeTime(nowEpochMs) || !db || typeof append !== "function") {
    return { status: "invalid", reason: "invalid-revoke-input" };
  }
  const event: AccessAuditEvent = {
    eventId: randomUUID(), correlationId: randomUUID(), operatorId: operator.operatorId, targetActorId: null,
    scopeId: null, projectId: null, subjectType: "credential", subjectId: credentialId,
    operation: "credential.revoke", outcome: "allow",
    reason: "revoked", occurredAtMs: nowEpochMs,
  };
  const result = runOwnedMutation(db, () => {
      const row = db.prepare<[string], { actor_id: string; revoked_at_ms: number | null }>(
        "SELECT actor_id, revoked_at_ms FROM access_credentials_v1 WHERE credential_id = ?",
      ).get(credentialId);
      if (!row) throw new DomainConflict("credential-missing");
      if (row.revoked_at_ms !== null) throw new DomainConflict("credential-already-revoked");
      const result = db.prepare(`UPDATE access_credentials_v1 SET revoked_at_ms = ?
        WHERE credential_id = ? AND revoked_at_ms IS NULL`).run(nowEpochMs, credentialId);
      if (result.changes !== 1) throw new DomainConflict("credential-revoke-conflict");
      db.prepare("UPDATE access_policy_meta_v1 SET revision = ? WHERE singleton_id = 1").run(randomUUID());
      appendMutationEvent(db, append, { ...event, targetActorId: row.actor_id });
      return null;
    });
  return result;
}

/**
 * Evaluates current credential and exact file-read grant facts. This result alone must not release content.
 * The consumer must keep its outer immediate transaction open through the exact content read, audit append,
 * and confirmed commit before it sends response bytes. projectId must come from the authoritative file row
 * read in that same caller-owned transaction; this helper does not resolve the file/project relationship.
 */
export function checkCurrentFileRead(input: {
  db: Database.Database;
  credentialId: string;
  token: string;
  projectId: string;
  subjectId: string;
  destination: string;
  nowEpochMs: number;
}): AccessCheck {
  const { db, credentialId, token, projectId, subjectId, destination, nowEpochMs } = input;
  if (!db || !nonempty(credentialId) || !isCanonicalCredentialToken(token) || !nonempty(projectId) || !nonempty(subjectId) ||
      destination !== "baobab.files.read-text" || !safeTime(nowEpochMs)) return { status: "invalid" };
  try {
      if (!db.inTransaction) return { status: "invalid" };
      const credential = db.prepare<[string], { actor_id: string; verifier: Buffer; expires_at_ms: number; revoked_at_ms: number | null }>(
        `SELECT actor_id, verifier, expires_at_ms, revoked_at_ms FROM access_credentials_v1
         WHERE credential_id = ?`,
      ).get(credentialId);
      if (!credential || credential.revoked_at_ms !== null || nowEpochMs >= credential.expires_at_ms ||
          !Buffer.isBuffer(credential.verifier) || credential.verifier.length !== 32 ||
          !timingSafeEqual(verifier(token), credential.verifier)) return { status: "deny" } as const;
      const grant = db.prepare<[string, string, string, string], { revision: string }>(
        `SELECT p.revision FROM access_grants_v1 g CROSS JOIN access_policy_meta_v1 p
         WHERE g.actor_id = ? AND g.operation = 'read-file-text' AND g.project_id = ? AND g.subject_id = ?
           AND g.destination = ? AND g.revoked_at_ms IS NULL AND p.singleton_id = 1`,
      ).get(credential.actor_id, projectId, subjectId, destination);
      return grant ? { status: "allow", actorId: credential.actor_id, projectId, subjectId,
        policyRevision: grant.revision, expiresAtMs: credential.expires_at_ms } as const : { status: "deny" } as const;
  } catch {
    return { status: "unavailable" };
  }
}
