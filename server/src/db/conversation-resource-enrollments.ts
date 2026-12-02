import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import type Database from "better-sqlite3";

export const createConversationResourceEnrollmentSchema = `
  CREATE TABLE IF NOT EXISTS conversation_resource_enrollments_v1 (
    attempt_id TEXT PRIMARY KEY NOT NULL,
    resource_id TEXT NOT NULL UNIQUE,
    pairing_id TEXT NOT NULL,
    pair_epoch TEXT NOT NULL,
    secret_verifier BLOB NOT NULL CHECK (typeof(secret_verifier) = 'blob' AND length(secret_verifier) = 32),
    state TEXT NOT NULL CHECK (state IN ('pending', 'activated', 'revoked', 'expired')),
    created_at_ms INTEGER NOT NULL CHECK (typeof(created_at_ms) = 'integer' AND created_at_ms >= 0),
    expires_at_ms INTEGER NOT NULL CHECK (typeof(expires_at_ms) = 'integer' AND expires_at_ms > created_at_ms),
    activated_at_ms INTEGER,
    CHECK ((state = 'activated' AND activated_at_ms IS NOT NULL) OR
           (state <> 'activated' AND activated_at_ms IS NULL))
  )
`;

const MAX_PENDING_DELIVERY_MS = 60_000;
const MAX_PENDING_ENROLLMENTS = 8;
const dummyVerifier = Buffer.alloc(32);
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export interface CurrentEnrollmentPairFacts {
  readonly pairingId: string;
  readonly pairEpoch: string;
  readonly state: "active" | "revoked" | "missing";
  readonly leaseExpiresAtMs: number;
}

export interface PendingConversationResourceEnrollment {
  readonly attemptId: string;
  readonly resourceId: string;
  readonly secret: string;
  readonly expiresAtMs: number;
}

export type ConversationResourceEnrollmentActivation =
  | "activated"
  | "already-activated"
  | "denied"
  | "unknown";
export type ConversationResourceEnrollmentStatus =
  | "pending"
  | "active"
  | "revoked"
  | "expired"
  | "denied"
  | "unknown";

type EnrollmentRow = {
  attempt_id: string;
  resource_id: string;
  pairing_id: string;
  pair_epoch: string;
  secret_verifier: Buffer;
  state: "pending" | "activated" | "revoked" | "expired";
  created_at_ms: number;
  expires_at_ms: number;
  activated_at_ms: number | null;
};

type CapabilityRow = { secret_verifier: Buffer; state: "active" | "revoked" };

function normalizeSql(sql: string): string {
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

function parseSecret(secret: unknown): Buffer | null {
  if (typeof secret !== "string" || secret.length !== 43 || !/^[A-Za-z0-9_-]{43}$/.test(secret)) return null;
  const bytes = Buffer.from(secret, "base64url");
  return bytes.length === 32 && bytes.toString("base64url") === secret ? bytes : null;
}

function verifierFor(secret: Buffer): Buffer {
  return createHash("sha256").update(secret).digest();
}

function matchesSecret(row: { secret_verifier: Buffer } | undefined, secret: unknown): boolean {
  const bytes = parseSecret(secret);
  if (!bytes) return false;
  const storedIsValid = Buffer.isBuffer(row?.secret_verifier) && row.secret_verifier.length === 32;
  const matches = timingSafeEqual(storedIsValid ? row.secret_verifier : dummyVerifier, verifierFor(bytes));
  return !!row && storedIsValid && matches;
}

function validPairFacts(facts: CurrentEnrollmentPairFacts): boolean {
  return typeof facts.pairingId === "string" && facts.pairingId.length > 0 && facts.pairingId.length <= 64 &&
    typeof facts.pairEpoch === "string" && facts.pairEpoch.length > 0 && facts.pairEpoch.length <= 128 &&
    (facts.state === "active" || facts.state === "revoked" || facts.state === "missing");
}

export function initializeConversationResourceEnrollmentSchema(db: Database.Database): void {
  if (db.inTransaction) throw new Error("conversation-resource-enrollment-init-requires-top-level-transaction");
  db.transaction(() => {
    db.exec(createConversationResourceEnrollmentSchema);
    const existing = db.prepare<[], { sql: string | null }>(
      "SELECT sql FROM sqlite_schema WHERE type = 'table' AND name = 'conversation_resource_enrollments_v1'",
    ).get();
    if (!existing?.sql || normalizeSql(existing.sql) !== normalizeSql(createConversationResourceEnrollmentSchema)) {
      throw new Error("incompatible-conversation-resource-enrollment-v1-schema");
    }
  }).immediate();
}

export function createConversationResourceEnrollmentRepository(
  db: Database.Database,
  now: () => number = Date.now,
) {
  const insertPending = db.prepare(`
    INSERT INTO conversation_resource_enrollments_v1
      (attempt_id, resource_id, pairing_id, pair_epoch, secret_verifier, state, created_at_ms, expires_at_ms)
    VALUES (?, ?, ?, ?, ?, 'pending', ?, ?)
  `);
  const findEnrollment = db.prepare<[string], EnrollmentRow>(`
    SELECT attempt_id, resource_id, pairing_id, pair_epoch, secret_verifier, state,
           created_at_ms, expires_at_ms, activated_at_ms
    FROM conversation_resource_enrollments_v1 WHERE attempt_id = ?
  `);
  const updateState = db.prepare(`
    UPDATE conversation_resource_enrollments_v1 SET state = ?, activated_at_ms = ?
    WHERE attempt_id = ? AND state = 'pending'
  `);
  const expirePendingBefore = db.prepare(`
    UPDATE conversation_resource_enrollments_v1 SET state = 'expired'
    WHERE state = 'pending' AND expires_at_ms <= ?
  `);
  const countPending = db.prepare<[], { count: number }>(`
    SELECT COUNT(*) AS count FROM conversation_resource_enrollments_v1 WHERE state = 'pending'
  `);
  const insertCapability = db.prepare(`
    INSERT INTO conversation_resource_capabilities_v1 (resource_id, secret_verifier, state)
    VALUES (?, ?, 'active')
  `);
  const findCapability = db.prepare<[string], CapabilityRow>(
    "SELECT secret_verifier, state FROM conversation_resource_capabilities_v1 WHERE resource_id = ?",
  );
  return {
    issue(input: {
      readonly attemptId: string;
      readonly currentPair: () => CurrentEnrollmentPairFacts;
    }): PendingConversationResourceEnrollment | null {
      if (db.inTransaction || typeof input.attemptId !== "string" || !uuidPattern.test(input.attemptId)) return null;
      try {
        return db.transaction(() => {
          const pair = input.currentPair();
          const createdAtMs = now();
          if (!validPairFacts(pair) || pair.state !== "active" || !Number.isSafeInteger(createdAtMs) || createdAtMs < 0 ||
              !Number.isSafeInteger(pair.leaseExpiresAtMs) || pair.leaseExpiresAtMs <= createdAtMs) return null;
          const expiresAtMs = Math.min(createdAtMs + MAX_PENDING_DELIVERY_MS, pair.leaseExpiresAtMs);
          if (!Number.isSafeInteger(expiresAtMs) || expiresAtMs <= createdAtMs) return null;
          expirePendingBefore.run(createdAtMs);
          const pendingCount = countPending.get()?.count;
          if (!Number.isSafeInteger(pendingCount) || pendingCount === undefined || pendingCount >= MAX_PENDING_ENROLLMENTS) return null;
          const resourceId = randomUUID();
          const secret = randomBytes(32).toString("base64url");
          const secretVerifier = verifierFor(Buffer.from(secret, "base64url"));
          const changed = insertPending.run(input.attemptId, resourceId, pair.pairingId, pair.pairEpoch,
            secretVerifier, createdAtMs, expiresAtMs).changes;
          return changed === 1 ? { attemptId: input.attemptId, resourceId, secret, expiresAtMs } : null;
        }).immediate();
      } catch {
        return null;
      }
    },

    activate(input: {
      readonly attemptId: unknown;
      readonly resourceId: unknown;
      readonly secret: unknown;
      readonly currentPair: () => CurrentEnrollmentPairFacts;
    }): ConversationResourceEnrollmentActivation {
      if (db.inTransaction || typeof input.attemptId !== "string" || !uuidPattern.test(input.attemptId) ||
          typeof input.resourceId !== "string" || !uuidPattern.test(input.resourceId)) return "denied";
      try {
        return db.transaction(() => {
          const enrollment = findEnrollment.get(input.attemptId as string);
          if (!enrollment || enrollment.resource_id !== input.resourceId) return "denied" as const;
          const pair = input.currentPair();
          const stamp = now();
          if (!validPairFacts(pair) || !Number.isSafeInteger(stamp) || stamp < 0) return "unknown" as const;
          const pairMatches = pair.state === "active" && pair.pairingId === enrollment.pairing_id &&
            pair.pairEpoch === enrollment.pair_epoch && Number.isSafeInteger(pair.leaseExpiresAtMs) &&
            pair.leaseExpiresAtMs > stamp;

          if (enrollment.state === "activated") {
            const capability = findCapability.get(enrollment.resource_id);
            return pairMatches && capability?.state === "active" && matchesSecret(capability, input.secret)
              ? "already-activated" as const : "denied" as const;
          }
          if (enrollment.state !== "pending") return "denied" as const;
          if (stamp < enrollment.created_at_ms) return "unknown" as const;
          if (stamp >= enrollment.expires_at_ms || !pairMatches) return "denied" as const;
          if (!matchesSecret(enrollment, input.secret)) return "denied" as const;

          const capabilityChanges = insertCapability.run(enrollment.resource_id, enrollment.secret_verifier).changes;
          if (capabilityChanges !== 1) throw new Error("conversation-resource-capability-promotion-failed");
          const activationChanges = updateState.run("activated", stamp, enrollment.attempt_id).changes;
          if (activationChanges !== 1) throw new Error("conversation-resource-enrollment-activation-failed");
          return "activated" as const;
        }).immediate();
      } catch {
        return "unknown";
      }
    },

    status(input: unknown): ConversationResourceEnrollmentStatus {
      try {
        if (!input || typeof input !== "object" || Array.isArray(input) ||
            Object.keys(input).sort().join("|") !== "attemptId|resourceId|secret") return "denied";
        const proof = input as { attemptId?: unknown; resourceId?: unknown; secret?: unknown };
        if (typeof proof.attemptId !== "string" || !uuidPattern.test(proof.attemptId) ||
            typeof proof.resourceId !== "string" || !uuidPattern.test(proof.resourceId)) return "denied";
        return db.transaction((): ConversationResourceEnrollmentStatus => {
          const enrollment = findEnrollment.get(proof.attemptId as string);
          if (!enrollment || enrollment.resource_id !== proof.resourceId || !matchesSecret(enrollment, proof.secret)) {
            return "denied";
          }
          if (enrollment.state === "pending") {
            const stamp = now();
            if (!Number.isSafeInteger(stamp) || stamp < 0 || stamp < enrollment.created_at_ms) return "unknown";
            return enrollment.expires_at_ms <= stamp ? "expired" : "pending";
          }
          if (enrollment.state === "revoked") return "revoked";
          if (enrollment.state === "expired") return "expired";
          const capability = findCapability.get(enrollment.resource_id);
          const validVerifiers = Buffer.isBuffer(enrollment.secret_verifier) && enrollment.secret_verifier.length === 32 &&
            Buffer.isBuffer(capability?.secret_verifier) && capability.secret_verifier.length === 32;
          if (!capability || !validVerifiers || !timingSafeEqual(enrollment.secret_verifier, capability.secret_verifier)) {
            return "unknown";
          }
          if (capability.state === "active") return "active";
          if (capability.state === "revoked") return "revoked";
          return "unknown";
        }).deferred();
      } catch {
        return "unknown";
      }
    },

    expirePending(): number | null {
      if (db.inTransaction) return null;
      try {
        return db.transaction(() => {
          const stamp = now();
          if (!Number.isSafeInteger(stamp) || stamp < 0) return null;
          return expirePendingBefore.run(stamp).changes;
        }).immediate();
      } catch {
        return null;
      }
    },

    invalidatePendingOnRestart(): number | null {
      if (db.inTransaction) return null;
      try {
        return db.transaction(() => db.prepare(
          "UPDATE conversation_resource_enrollments_v1 SET state = 'revoked' WHERE state = 'pending'",
        ).run().changes).immediate();
      } catch {
        return null;
      }
    },
  };
}
