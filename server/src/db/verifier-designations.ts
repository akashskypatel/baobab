import { createHash, randomUUID } from "node:crypto";
import type Database from "better-sqlite3";

/**
 * Verifier designation lifecycle — designate/replace/revoke with deployment
 * epoch CAS. UNCONNECTED MODULE: not wired into initDatabase, routes, CLI, or
 * any production path. The designation-authority grant check and the
 * observation authorization are injected callbacks; this module never
 * authenticates callers itself and never reuses file-read, OS-operator, or
 * Traycer authority. operationId is supplied by a TRUSTED SERVER CALLER as an
 * idempotency key — it is never a caller-controlled client API field.
 * Evidence issuance/resolve is a later slice.
 */

const verifierDesignationsTableSchema = `
  CREATE TABLE IF NOT EXISTS verifier_designations_v1 (
    deployment_scope TEXT NOT NULL,
    epoch INTEGER NOT NULL CHECK (epoch >= 1),
    designation_id TEXT NOT NULL,
    verifier_series_id TEXT NOT NULL,
    state TEXT NOT NULL CHECK (state IN ('active', 'superseded', 'revoked')),
    bounds_json TEXT NOT NULL,
    credential_ref TEXT,
    created_at_ms INTEGER NOT NULL,
    superseded_at_ms INTEGER,
    revoked_at_ms INTEGER,
    PRIMARY KEY (deployment_scope, epoch),
    UNIQUE (deployment_scope, designation_id)
  )
`;

const verifierTransitionEventsTableSchema = `
  CREATE TABLE IF NOT EXISTS verifier_transition_events_v1 (
    deployment_scope TEXT NOT NULL,
    operation_id TEXT NOT NULL,
    verifier_series_id TEXT NOT NULL,
    transition TEXT NOT NULL CHECK (transition IN ('designate', 'replace', 'revoke')),
    reason TEXT NOT NULL,
    authorizer_ref TEXT NOT NULL,
    prior_designation_id TEXT,
    prior_epoch INTEGER,
    new_designation_id TEXT,
    new_epoch INTEGER,
    policy_revision TEXT NOT NULL,
    effective_at_ms INTEGER NOT NULL,
    intent_fingerprint TEXT NOT NULL,
    PRIMARY KEY (deployment_scope, operation_id)
  )
`;

// One active designation per DEPLOYMENT, irrespective of verifier series.
const verifierDesignationsIndexSchema = `
  CREATE UNIQUE INDEX IF NOT EXISTS verifier_designations_one_active
    ON verifier_designations_v1 (deployment_scope)
    WHERE state = 'active'
`;

export const verifierDesignationSchema =
  verifierDesignationsTableSchema + ";\n" + verifierDesignationsIndexSchema + ";\n" + verifierTransitionEventsTableSchema;

export type VerifierTransition = "designate" | "replace" | "revoke";
export type VerifierOperation =
  | "verifier.designate"
  | "verifier.replace"
  | "verifier.revoke";

const TRANSITION_OPERATION: Record<VerifierTransition, VerifierOperation> = {
  designate: "verifier.designate",
  replace: "verifier.replace",
  revoke: "verifier.revoke",
};

// Closed transition/reason pairs. re-designation is the ONLY path back to
// active after revoke: it requires the verifier.designate grant plus CAS
// against the latest revoked ref+epoch and allocates a fresh epoch+ref —
// a revoked designation_id can never reactivate. Re-designation may carry a
// NEW verifier_series_id (the recovered verifier identity); replace/revoke
// enforce series equality with the authoritative target instead.
const TRANSITION_REASONS: Record<VerifierTransition, readonly string[]> = {
  designate: ["initial", "re-designation"],
  replace: ["rotation"],
  revoke: ["compromise", "retired"],
};

const INTENT_VERSION = "verifier-designation-intent-v2";
const MAX_OPAQUE = 512;
const MAX_BOUNDS_ITEMS = 16;
const MAX_BOUNDS_STRING = 128;
const BOUND_OPERATIONS = ["record.approve", "record.withdraw"] as const;

const nonempty = (value: unknown): value is string =>
  typeof value === "string" && value.trim().length > 0 && value.length <= MAX_OPAQUE;
const safeTime = (value: unknown): value is number =>
  Number.isSafeInteger(value) && (value as number) >= 0;

/**
 * Structured evidence bounds — the only bounds shape this module accepts.
 * Arbitrary JSON strings are rejected; arrays are deduplicated and sorted
 * into a canonical form before storage and fingerprinting.
 */
export type VerifierEvidenceBounds = {
  readonly kinds: readonly string[];
  readonly scopes: readonly string[];
  readonly operations: readonly string[];
  readonly purposes: readonly string[];
};

function boundList(value: unknown, closed?: readonly string[]): string[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_BOUNDS_ITEMS) return null;
  const out = new Set<string>();
  for (const item of value) {
    if (typeof item !== "string" || item.trim().length === 0 || item.length > MAX_BOUNDS_STRING) return null;
    if (closed && !closed.includes(item)) return null;
    out.add(item);
  }
  return [...out].sort();
}

/** Returns canonical bounds JSON, or null when the input is not valid bounds. */
export function canonicalVerifierBounds(bounds: VerifierEvidenceBounds): string | null {
  if (!bounds || typeof bounds !== "object") return null;
  const kinds = boundList(bounds.kinds);
  const scopes = boundList(bounds.scopes);
  const operations = boundList(bounds.operations, BOUND_OPERATIONS);
  const purposes = boundList(bounds.purposes);
  if (!kinds || !scopes || !operations || !purposes) return null;
  return JSON.stringify({ kinds, operations, purposes, scopes });
}

export type DesignationAuthorityResolution =
  | { readonly status: "allow"; readonly authorizerRef: string; readonly policyRevision: string }
  | { readonly status: "deny" }
  | { readonly status: "unavailable" };

/** The authoritative row a CAS will hit, resolved inside the write reservation. */
export type DesignationTarget = {
  readonly designationId: string;
  readonly epoch: number;
  readonly verifierSeriesId: string;
  readonly state: "active" | "superseded" | "revoked";
  readonly boundsJson: string;
};

/**
 * Injected deployment-governance authorization. MUST be resolved inside the
 * write reservation on every mutation, BEFORE any replay/outcome lookup, so
 * denied callers learn nothing about prior operations. target is the
 * authoritative current row resolved under the same reservation (null only
 * for designate/initial) — narrower grants can bind the exact intended CAS
 * ref+epoch and the target's real series/bounds, so a benign-looking request
 * cannot slip a revoke/replace onto a different active designation.
 * proposedBounds is the canonical bounds the mutation would write.
 * proposedCredentialRef is the exact proposed binding; null means no binding
 * and is never inherited. Revoke accepts no supplied credential.
 * The returned authorizerRef/policyRevision are the VERIFIED values recorded
 * in the transition event and bound into the intent fingerprint;
 * caller-supplied claims are never authority.
 */
export type ResolveDesignationAuthority = (input: {
  readonly db: Database.Database;
  readonly deploymentScope: string;
  readonly operation: VerifierOperation;
  readonly verifierSeriesId: string;
  readonly target: DesignationTarget | null;
  readonly proposedBounds: string | null;
  readonly proposedCredentialRef: string | null;
  readonly claimedAuthorizerRef: string;
  readonly nowEpochMs: number;
}) => DesignationAuthorityResolution;

/** Independently authorized fresh observation for read-only reconcile. */
export type ResolveDesignationObservation = (input: {
  readonly db: Database.Database;
  readonly deploymentScope: string;
  readonly operationId: string;
  readonly expectedIntentFingerprint: string;
  readonly nowEpochMs: number;
}) => { readonly status: "allow" } | { readonly status: "deny" } | { readonly status: "unavailable" };

export type DesignationRecord = {
  readonly deploymentScope: string;
  readonly epoch: number;
  readonly designationId: string;
  readonly verifierSeriesId: string;
  readonly state: "active" | "superseded" | "revoked";
  readonly boundsJson: string;
  readonly credentialRef: string | null;
  readonly createdAtMs: number;
  readonly supersededAtMs: number | null;
  readonly revokedAtMs: number | null;
};

export type TransitionEventRecord = {
  readonly deploymentScope: string;
  readonly operationId: string;
  readonly verifierSeriesId: string;
  readonly transition: VerifierTransition;
  readonly reason: string;
  readonly authorizerRef: string;
  readonly priorDesignationId: string | null;
  readonly priorEpoch: number | null;
  readonly newDesignationId: string | null;
  readonly newEpoch: number | null;
  readonly policyRevision: string;
  readonly effectiveAtMs: number;
  readonly intentFingerprint: string;
};

export type VerifierMutationValue = {
  readonly operationId: string;
  readonly transition: VerifierTransition;
  readonly designationId: string | null;
  readonly epoch: number | null;
  readonly replayed: boolean;
};

export type VerifierMutationResult =
  | { readonly status: "committed"; readonly value: VerifierMutationValue }
  | { readonly status: "invalid"; readonly reason: string }
  | { readonly status: "denied" }
  | { readonly status: "conflict" }
  | { readonly status: "busy" }
  | { readonly status: "rolled-back" }
  | { readonly status: "unknown" };

/**
 * Reconcile is historical observation only — it confirms or denies the
 * durable transition event for (scope, operationId, fingerprint) and grants
 * no mutation authority. "absent" is returned ONLY when the caller asserts
 * trusted terminal settlement of the originating writer
 * (originatingWriterSettled) on a fresh non-transactional connection;
 * otherwise the outcome is "unresolved".
 */
export type VerifierReconcileResult =
  | { readonly status: "confirmed"; readonly event: TransitionEventRecord }
  | { readonly status: "conflict" }
  | { readonly status: "absent" }
  | { readonly status: "unresolved" }
  | { readonly status: "denied" }
  | { readonly status: "unavailable" };

class DomainConflict extends Error {}
class AuthorityDenied extends Error {}
class AuthorityUnavailable extends Error {}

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

export function initializeVerifierDesignationSchema(db: Database.Database): void {
  if (!durableWriteSettings(db)) throw new Error("durable-verifier-designation-settings-required");
  db.transaction(() => {
    db.exec(verifierDesignationSchema);
    const expectedTables: Record<string, string> = {
      verifier_designations_v1: verifierDesignationsTableSchema,
      verifier_transition_events_v1: verifierTransitionEventsTableSchema,
    };
    for (const [table, expected] of Object.entries(expectedTables)) {
      const schema = db.prepare<[string], { sql: string | null }>(
        "SELECT sql FROM sqlite_schema WHERE type = 'table' AND name = ?",
      ).get(table);
      if (!schema?.sql || normalizeSchema(schema.sql) !== normalizeSchema(expected)) {
        throw new Error(`incompatible-${table}-schema`);
      }
    }
    const index = db.prepare<[string], { sql: string | null }>(
      "SELECT sql FROM sqlite_schema WHERE type = 'index' AND name = ?",
    ).get("verifier_designations_one_active");
    if (!index?.sql || normalizeSchema(index.sql) !== normalizeSchema(verifierDesignationsIndexSchema)) {
      throw new Error("incompatible-verifier-designations_one_active-index");
    }
  }).immediate();
}

/**
 * Versioned canonical intent encoding v2 — exported so a trusted
 * authority-scoped request holder can derive the SAME fingerprint before a
 * mutation (e.g., for later reconcile of an unknown outcome) by feeding the
 * VERIFIED authorizerRef/policyRevision obtained from the authority
 * resolver. Never derive it from caller claims; it retains no credential
 * material — the fingerprint itself is a sha256 over canonical fields.
 * Binds scope, series, transition, reason, verified authorizer ref, policy
 * revision, expected epoch/ref CAS fields, and exact mutation fields
 * (canonical bounds, credential ref). Trusted observed time (nowEpochMs →
 * effective_at_ms) is deliberately NOT bound: it is server observation, not
 * caller request material. Same operation key + different intent conflicts;
 * recorded history is immutable.
 */
export function verifierTransitionIntentFingerprint(input: {
  deploymentScope: string;
  verifierSeriesId: string;
  transition: VerifierTransition;
  reason: string;
  verifiedAuthorizerRef: string;
  policyRevision: string;
  expectedEpoch: number | null;
  expectedDesignationId: string | null;
  boundsJson: string | null;
  credentialRef: string | null;
}): string {
  const canonical = JSON.stringify([
    INTENT_VERSION,
    input.deploymentScope,
    input.verifierSeriesId,
    input.transition,
    input.reason,
    input.verifiedAuthorizerRef,
    input.policyRevision,
    input.expectedEpoch,
    input.expectedDesignationId,
    input.boundsJson,
    input.credentialRef,
  ]);
  return createHash("sha256").update(canonical, "utf8").digest("hex");
}

function runOwnedMutation(db: Database.Database, action: () => VerifierMutationValue): VerifierMutationResult {
  if (db.inTransaction) return { status: "unknown" };
  let begun = false;
  try {
    try {
      db.exec("BEGIN IMMEDIATE");
    } catch (error) {
      // SQLITE_BUSY before any write: provably no mutation occurred, so this
      // is a distinct "busy" outcome — not the ambiguous "unknown" that a
      // failed COMMIT would produce.
      const code = (error as { code?: string; errcode?: number }).code;
      const errcode = (error as { errcode?: number }).errcode;
      if (code === "SQLITE_BUSY" || errcode === 5) return { status: "busy" };
      return { status: "unknown" };
    }
    begun = true;
    const value = action();
    if (!db.inTransaction) return { status: "unknown" };
    try {
      db.exec("COMMIT");
    } catch {
      try { if (db.inTransaction) db.exec("ROLLBACK"); } catch { /* outcome unknown */ }
      return { status: "unknown" };
    }
    return { status: "committed", value };
  } catch (error) {
    if (!begun) return { status: "unknown" };
    if (!db.inTransaction) return { status: "unknown" };
    try { if (db.inTransaction) db.exec("ROLLBACK"); }
    catch { return { status: "unknown" }; }
    if (error instanceof DomainConflict) return { status: "conflict" };
    if (error instanceof AuthorityDenied) return { status: "denied" };
    if (error instanceof AuthorityUnavailable) return { status: "unknown" };
    return { status: "rolled-back" };
  }
}

function eventFromRow(row: {
  deployment_scope: string; operation_id: string; verifier_series_id: string;
  transition: VerifierTransition; reason: string; authorizer_ref: string;
  prior_designation_id: string | null; prior_epoch: number | null;
  new_designation_id: string | null; new_epoch: number | null;
  policy_revision: string; effective_at_ms: number; intent_fingerprint: string;
}): TransitionEventRecord {
  return {
    deploymentScope: row.deployment_scope,
    operationId: row.operation_id,
    verifierSeriesId: row.verifier_series_id,
    transition: row.transition,
    reason: row.reason,
    authorizerRef: row.authorizer_ref,
    priorDesignationId: row.prior_designation_id,
    priorEpoch: row.prior_epoch,
    newDesignationId: row.new_designation_id,
    newEpoch: row.new_epoch,
    policyRevision: row.policy_revision,
    effectiveAtMs: row.effective_at_ms,
    intentFingerprint: row.intent_fingerprint,
  };
}

export type VerifierTransitionInput = {
  readonly db: Database.Database;
  readonly deploymentScope: string;
  readonly verifierSeriesId: string;
  readonly transition: VerifierTransition;
  readonly reason: string;
  readonly operationId: string;
  readonly claimedAuthorizerRef: string;
  readonly expectedEpoch?: number;
  readonly expectedDesignationId?: string;
  readonly bounds?: VerifierEvidenceBounds;
  readonly credentialRef?: string | null;
  readonly nowEpochMs: number;
  readonly resolveAuthority: ResolveDesignationAuthority;
};

export function transitionVerifierDesignation(input: VerifierTransitionInput): VerifierMutationResult {
  const { db, deploymentScope, verifierSeriesId, transition, reason, operationId,
    claimedAuthorizerRef, expectedEpoch, expectedDesignationId, bounds,
    credentialRef, nowEpochMs, resolveAuthority } = input;

  if (!db || !nonempty(deploymentScope) || !nonempty(verifierSeriesId) ||
      !nonempty(operationId) || !nonempty(claimedAuthorizerRef) ||
      !safeTime(nowEpochMs) || typeof resolveAuthority !== "function" ||
      !TRANSITION_REASONS[transition]?.includes(reason)) {
    return { status: "invalid", reason: "invalid-transition-input" };
  }
  const wantsCas = transition !== "designate" || reason === "re-designation";
  if (wantsCas && (!safeTime(expectedEpoch) || !nonempty(expectedDesignationId))) {
    return { status: "invalid", reason: "invalid-transition-input" };
  }
  if (!wantsCas && (expectedEpoch !== undefined || expectedDesignationId !== undefined)) {
    return { status: "invalid", reason: "invalid-transition-input" };
  }
  // Revoke carries no mutation fields — stray bounds/credential are rejected
  // rather than silently ignored.
  if (transition === "revoke" && (bounds !== undefined || credentialRef !== undefined)) {
    return { status: "invalid", reason: "invalid-transition-input" };
  }
  const canonicalBounds = transition === "revoke" ? null : canonicalVerifierBounds(bounds as VerifierEvidenceBounds);
  if (transition !== "revoke" && canonicalBounds === null) {
    return { status: "invalid", reason: "invalid-transition-input" };
  }
  if (credentialRef !== undefined && credentialRef !== null && !nonempty(credentialRef)) {
    return { status: "invalid", reason: "invalid-transition-input" };
  }
  const proposedCredentialRef = credentialRef ?? null;
  if (!durableWriteSettings(db)) return { status: "invalid", reason: "durable-settings-required" };

  return runOwnedMutation(db, () => {
      // 1. Resolve the authoritative CAS target under this reservation —
      //    before authorization — so narrower grants see the exact row the
      //    mutation would hit (real series/bounds/ref/epoch). This is state
      //    resolution inside the tx, not outcome disclosure to the caller.
      const findActive = db.prepare<[string], {
        designation_id: string; epoch: number; state: string;
        verifier_series_id: string; bounds_json: string;
      }>(
        `SELECT designation_id, epoch, state, verifier_series_id, bounds_json
         FROM verifier_designations_v1
         WHERE deployment_scope = ? AND state = 'active'`,
      ).get(deploymentScope);
      const latest = db.prepare<[string], {
        designation_id: string; epoch: number; state: string;
        verifier_series_id: string; bounds_json: string;
      }>(
        `SELECT designation_id, epoch, state, verifier_series_id, bounds_json
         FROM verifier_designations_v1
         WHERE deployment_scope = ? ORDER BY epoch DESC LIMIT 1`,
      ).get(deploymentScope);
      const asTarget = (row: {
        designation_id: string; epoch: number; state: string;
        verifier_series_id: string; bounds_json: string;
      } | undefined): DesignationTarget | null =>
        row ? {
          designationId: row.designation_id, epoch: row.epoch,
          verifierSeriesId: row.verifier_series_id,
          state: row.state as DesignationTarget["state"], boundsJson: row.bounds_json,
        } : null;
      const target = transition === "designate"
        ? (reason === "re-designation" ? asTarget(latest) : null)
        : asTarget(findActive);

      let priorRef: string | null = null;
      let priorEpoch: number | null = null;
      let newRef: string | null = null;
      let newEpoch: number | null = null;

      // 2. Trusted current authorization BEFORE any replay/outcome lookup —
      //    denied callers cannot probe replay/conflict state.
      const authority = resolveAuthority({
        db, deploymentScope, operation: TRANSITION_OPERATION[transition],
        verifierSeriesId, target, proposedBounds: canonicalBounds, proposedCredentialRef,
        claimedAuthorizerRef, nowEpochMs,
      });
      if (!authority || authority.status === "unavailable") throw new AuthorityUnavailable("authority-unavailable");
      if (authority.status !== "allow" || !nonempty(authority.authorizerRef) ||
          !nonempty(authority.policyRevision)) {
        throw new AuthorityDenied("authority-denied");
      }

      // 3. Intent fingerprint binds the VERIFIED principal + policy revision,
      //    never the caller's claim; a replay under a rotated actor/policy is
      //    a different intent and conflicts rather than disclosing history.
      const fingerprint = verifierTransitionIntentFingerprint({
        deploymentScope, verifierSeriesId, transition, reason,
        verifiedAuthorizerRef: authority.authorizerRef,
        policyRevision: authority.policyRevision,
        expectedEpoch: wantsCas ? expectedEpoch ?? null : null,
        expectedDesignationId: wantsCas ? expectedDesignationId ?? null : null,
        boundsJson: canonicalBounds,
        credentialRef: proposedCredentialRef,
      });

      // 4. Mutation authority does not grant historical observation. Any
      //    existing key conflicts; authorized reconciliation supplies history.
      const prior = db.prepare<[string, string], { present: number }>(
        `SELECT 1 AS present FROM verifier_transition_events_v1
         WHERE deployment_scope = ? AND operation_id = ?`,
      ).get(deploymentScope, operationId);
      if (prior) throw new DomainConflict("operation-key-exists");

      // 5. Series binding + deployment-wide CAS. replace/revoke must name the
      //    authoritative target's own series — a request cannot claim a benign
      //    series while the CAS hits a different active designation.
      //    Re-designation legitimately introduces a NEW series (the recovered
      //    verifier identity) and is exempt. Epoch is monotonic per
      //    deployment regardless of series.
      if (transition !== "designate" && verifierSeriesId !== target?.verifierSeriesId) {
        throw new DomainConflict("series-mismatch");
      }
      const casMatch = (row: { designation_id: string; epoch: number } | undefined) =>
        !!row && row.epoch === expectedEpoch && row.designation_id === expectedDesignationId;

      if (transition === "designate" && reason === "initial") {
        if (latest) throw new DomainConflict("deployment-already-designated");
        newRef = randomUUID();
        newEpoch = 1;
        const inserted = db.prepare(
          `INSERT INTO verifier_designations_v1
             (deployment_scope, epoch, designation_id, verifier_series_id, state,
              bounds_json, credential_ref, created_at_ms, superseded_at_ms, revoked_at_ms)
           VALUES (?, ?, ?, ?, 'active', ?, ?, ?, NULL, NULL)`,
        ).run(deploymentScope, newEpoch, newRef, verifierSeriesId, canonicalBounds, proposedCredentialRef, nowEpochMs);
        if (inserted.changes !== 1) throw new DomainConflict("designation-write-failed");
      } else if (transition === "designate" && reason === "re-designation") {
        // Bounded recovery: only from the latest REVOKED row, under the same
        // verifier.designate grant, with CAS on its exact ref+epoch.
        if (!casMatch(latest) || latest!.state !== "revoked") {
          throw new DomainConflict("epoch-cas-mismatch");
        }
        priorRef = latest!.designation_id;
        priorEpoch = latest!.epoch;
        newRef = randomUUID();
        newEpoch = priorEpoch + 1;
        const inserted = db.prepare(
          `INSERT INTO verifier_designations_v1
             (deployment_scope, epoch, designation_id, verifier_series_id, state,
              bounds_json, credential_ref, created_at_ms, superseded_at_ms, revoked_at_ms)
           VALUES (?, ?, ?, ?, 'active', ?, ?, ?, NULL, NULL)`,
        ).run(deploymentScope, newEpoch, newRef, verifierSeriesId, canonicalBounds, proposedCredentialRef, nowEpochMs);
        if (inserted.changes !== 1) throw new DomainConflict("designation-write-failed");
      } else if (transition === "replace") {
        if (!casMatch(findActive)) throw new DomainConflict("epoch-cas-mismatch");
        priorRef = findActive!.designation_id;
        priorEpoch = findActive!.epoch;
        newRef = randomUUID();
        newEpoch = priorEpoch + 1;
        const retired = db.prepare(
          `UPDATE verifier_designations_v1 SET state = 'superseded', superseded_at_ms = ?
           WHERE deployment_scope = ? AND designation_id = ? AND epoch = ? AND state = 'active'`,
        ).run(nowEpochMs, deploymentScope, priorRef, priorEpoch);
        if (retired.changes !== 1) throw new DomainConflict("epoch-cas-mismatch");
        const inserted = db.prepare(
          `INSERT INTO verifier_designations_v1
             (deployment_scope, epoch, designation_id, verifier_series_id, state,
              bounds_json, credential_ref, created_at_ms, superseded_at_ms, revoked_at_ms)
           VALUES (?, ?, ?, ?, 'active', ?, ?, ?, NULL, NULL)`,
        ).run(deploymentScope, newEpoch, newRef, verifierSeriesId, canonicalBounds, proposedCredentialRef, nowEpochMs);
        if (inserted.changes !== 1) throw new DomainConflict("designation-write-failed");
      } else {
        // revoke — CAS against the single active row; new_* stay NULL.
        if (!casMatch(findActive)) throw new DomainConflict("epoch-cas-mismatch");
        priorRef = findActive!.designation_id;
        priorEpoch = findActive!.epoch;
        const revoked = db.prepare(
          `UPDATE verifier_designations_v1 SET state = 'revoked', revoked_at_ms = ?
           WHERE deployment_scope = ? AND designation_id = ? AND epoch = ? AND state = 'active'`,
        ).run(nowEpochMs, deploymentScope, priorRef, priorEpoch);
        if (revoked.changes !== 1) throw new DomainConflict("epoch-cas-mismatch");
      }

      // 6. Same-tx minimal append-only transition event (designation-owned
      //    audit); confirmed commit is the only success path.
      const eventInserted = db.prepare(
        `INSERT INTO verifier_transition_events_v1
           (deployment_scope, operation_id, verifier_series_id, transition, reason,
            authorizer_ref, prior_designation_id, prior_epoch, new_designation_id,
            new_epoch, policy_revision, effective_at_ms, intent_fingerprint)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(deploymentScope, operationId, verifierSeriesId, transition, reason,
        authority.authorizerRef, priorRef, priorEpoch, newRef, newEpoch,
        authority.policyRevision, nowEpochMs, fingerprint);
      if (eventInserted.changes !== 1) throw new DomainConflict("transition-event-write-failed");

      return {
        operationId, transition, designationId: newRef, epoch: newEpoch, replayed: false,
      } satisfies VerifierMutationValue;
    });
}

export function designateVerifier(input: Omit<VerifierTransitionInput, "transition" | "reason"> & { readonly reason?: "initial" | "re-designation" }): VerifierMutationResult {
  return transitionVerifierDesignation({ ...input, transition: "designate", reason: input.reason ?? "initial" });
}

export function replaceVerifierDesignation(input: Omit<VerifierTransitionInput, "transition" | "reason">): VerifierMutationResult {
  return transitionVerifierDesignation({ ...input, transition: "replace", reason: "rotation" });
}

export function revokeVerifierDesignation(input: Omit<VerifierTransitionInput, "transition" | "reason"> & { readonly reason?: "compromise" | "retired" }): VerifierMutationResult {
  return transitionVerifierDesignation({ ...input, transition: "revoke", reason: input.reason ?? "compromise" });
}

const EVENT_COLUMNS = `deployment_scope, operation_id, verifier_series_id, transition, reason,
  authorizer_ref, prior_designation_id, prior_epoch, new_designation_id, new_epoch,
  policy_revision, effective_at_ms, intent_fingerprint`;

/**
 * Read-only reconcile by (deploymentScope, operationId, expected fingerprint).
 * Requires: a non-transactional connection (callers holding an open
 * transaction/snapshot get "unresolved" — the module never reads inside a
 * caller's uncommitted view), observation authorization AND the event read
 * observed inside ONE deferred-transaction snapshot of committed state, and
 * — for "absent" only — the caller's explicit trusted assertion that the
 * originating writer reached terminal settlement (originatingWriterSettled).
 * Historical record only; never grants current rights or mutation authority.
 */
export function reconcileVerifierDesignationOperation(input: {
  readonly db: Database.Database;
  readonly deploymentScope: string;
  readonly operationId: string;
  readonly expectedIntentFingerprint: string;
  readonly originatingWriterSettled: boolean;
  readonly nowEpochMs: number;
  readonly resolveObservation: ResolveDesignationObservation;
}): VerifierReconcileResult {
  const { db, deploymentScope, operationId, expectedIntentFingerprint,
    originatingWriterSettled, nowEpochMs, resolveObservation } = input;
  if (!db || db.inTransaction) return { status: "unresolved" };
  if (!nonempty(deploymentScope) || !nonempty(operationId) ||
      typeof expectedIntentFingerprint !== "string" || expectedIntentFingerprint.length !== 64 ||
      !safeTime(nowEpochMs) || typeof resolveObservation !== "function") {
    return { status: "denied" };
  }
  try {
    // Observation authorization and the event read share ONE deferred-tx
    // snapshot of committed state — the authorizer and the row read can never
    // straddle a concurrent commit.
    const snapshot = db.transaction(() => {
      const observation = resolveObservation({
        db, deploymentScope, operationId, expectedIntentFingerprint, nowEpochMs,
      });
      if (!observation || observation.status === "unavailable") return { kind: "unavailable" as const };
      if (observation.status !== "allow") return { kind: "denied" as const };
      const row = db.prepare<[string, string], Parameters<typeof eventFromRow>[0]>(
        `SELECT ${EVENT_COLUMNS} FROM verifier_transition_events_v1
         WHERE deployment_scope = ? AND operation_id = ?`,
      ).get(deploymentScope, operationId);
      return { kind: "row" as const, row };
    });
    const out = snapshot.deferred();
    if (out.kind === "unavailable") return { status: "unavailable" };
    if (out.kind === "denied") return { status: "denied" };
    const row = out.row;
    if (!row) {
      // Absent is authoritative only under trusted terminal settlement;
      // an in-flight or unproven writer makes the outcome unresolved.
      return originatingWriterSettled === true ? { status: "absent" } : { status: "unresolved" };
    }
    if (row.intent_fingerprint !== expectedIntentFingerprint) return { status: "conflict" };
    return { status: "confirmed", event: eventFromRow(row) };
  } catch {
    return { status: "unavailable" };
  }
}
