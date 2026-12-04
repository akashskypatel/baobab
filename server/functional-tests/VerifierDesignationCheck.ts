import assert from "node:assert/strict";
import Database from "better-sqlite3";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  canonicalVerifierBounds,
  designateVerifier,
  initializeVerifierDesignationSchema,
  reconcileVerifierDesignationOperation,
  replaceVerifierDesignation,
  revokeVerifierDesignation,
  verifierTransitionIntentFingerprint,
  type ResolveDesignationAuthority,
  type ResolveDesignationObservation,
  type VerifierEvidenceBounds,
} from "../src/db/verifier-designations.js";

// Fixture check for the REAL unconnected module server/src/db/verifier-designations.ts
// (pin AC069D2B…). Two/three disposable SQLite connections on one temp file;
// all authority/observation facts are synthetic fixture stubs — no production
// grant store, credential, route, or wiring is exercised or implied. The
// resolver stubs receive the module's authoritative in-transaction target so
// narrow-grant denial is tested against REAL resolved state, not claims.

const directory = mkdtempSync(join(tmpdir(), "baobab-verifier-designation-"));
const dbPath = join(directory, "designations.sqlite");
let db: Database.Database | undefined;
let db2: Database.Database | undefined;
let db3: Database.Database | undefined;
let assertions = 0;
let report: string | undefined;

function check(actual: unknown, expected: unknown, label: string): void {
  assertions += 1;
  assert.deepEqual(actual, expected, label);
}

const SCOPE = "dep-fixture";
const SERIES_A = "series-A";
const SERIES_C = "series-C";
const BOUNDS_A: VerifierEvidenceBounds = {
  kinds: ["extract"], scopes: ["scope-x"], operations: ["record.approve"], purposes: ["audit"],
};
const BOUNDS_B: VerifierEvidenceBounds = {
  kinds: ["extract", "view"], scopes: ["scope-x", "scope-y"],
  operations: ["record.approve", "record.withdraw"], purposes: ["audit", "review"],
};
const BOUNDS_C: VerifierEvidenceBounds = {
  kinds: ["extract"], scopes: ["scope-z"], operations: ["record.withdraw"], purposes: ["audit"],
};
const BOUNDS_D: VerifierEvidenceBounds = {
  kinds: ["extract"], scopes: ["scope-x"], operations: ["record.approve"], purposes: ["audit", "export"],
};

const allowAll: ResolveDesignationAuthority = () =>
  ({ status: "allow", authorizerRef: "authority-1", policyRevision: "policy-1" });
const denyAll: ResolveDesignationAuthority = () => ({ status: "deny" });
const unavailableAll: ResolveDesignationAuthority = () => ({ status: "unavailable" });
const allowPolicy2: ResolveDesignationAuthority = () =>
  ({ status: "allow", authorizerRef: "authority-1", policyRevision: "policy-2" });
// Narrow grant: verifier.replace allowed ONLY when the authoritative target is
// series-A — a request naming any other series must be denied before CAS.
const narrowReplaceSeriesA: ResolveDesignationAuthority = (input) =>
  input.operation === "verifier.replace" && input.target?.verifierSeriesId === SERIES_A
    ? { status: "allow", authorizerRef: "authority-narrow", policyRevision: "policy-1" }
    : { status: "deny" };

const allowObservation: ResolveDesignationObservation = () => ({ status: "allow" });
const denyObservation: ResolveDesignationObservation = () => ({ status: "deny" });
const unavailableObservation: ResolveDesignationObservation = () => ({ status: "unavailable" });

function counts(connection: Database.Database, scope: string = SCOPE): { designations: number; events: number } {
  const designations = connection.prepare<[string], { c: number }>(
    "SELECT COUNT(*) AS c FROM verifier_designations_v1 WHERE deployment_scope = ?",
  ).get(scope);
  const events = connection.prepare<[string], { c: number }>(
    "SELECT COUNT(*) AS c FROM verifier_transition_events_v1 WHERE deployment_scope = ?",
  ).get(scope);
  return { designations: designations?.c ?? 0, events: events?.c ?? 0 };
}

function activeRow(connection: Database.Database, scope: string = SCOPE) {
  return connection.prepare(
    `SELECT epoch, designation_id, verifier_series_id, state, bounds_json, credential_ref
     FROM verifier_designations_v1 WHERE deployment_scope = ? AND state = 'active'`,
  ).get(scope) as {
    epoch: number; designation_id: string; verifier_series_id: string; state: string;
    bounds_json: string; credential_ref: string | null;
  } | undefined;
}

function eventRow(connection: Database.Database, operationId: string, scope: string = SCOPE) {
  return connection.prepare(
    `SELECT deployment_scope, operation_id, verifier_series_id, transition, reason,
            authorizer_ref, prior_designation_id, prior_epoch, new_designation_id,
            new_epoch, policy_revision, effective_at_ms, intent_fingerprint
     FROM verifier_transition_events_v1 WHERE deployment_scope = ? AND operation_id = ?`,
  ).get(scope, operationId) as Record<string, unknown> | undefined;
}

const fingerprintFor = (input: {
  verifierSeriesId: string; transition: "designate" | "replace" | "revoke"; reason: string;
  expectedEpoch?: number; expectedDesignationId?: string;
  boundsJson?: string | null; credentialRef?: string | null;
  authorizerRef?: string; policyRevision?: string;
}) => verifierTransitionIntentFingerprint({
  deploymentScope: SCOPE,
  verifierSeriesId: input.verifierSeriesId,
  transition: input.transition,
  reason: input.reason,
  verifiedAuthorizerRef: input.authorizerRef ?? "authority-1",
  policyRevision: input.policyRevision ?? "policy-1",
  expectedEpoch: input.expectedEpoch ?? null,
  expectedDesignationId: input.expectedDesignationId ?? null,
  boundsJson: input.boundsJson ?? null,
  credentialRef: input.credentialRef ?? null,
});

try {
  db = new Database(dbPath);
  db2 = new Database(dbPath);
  db3 = new Database(dbPath, { timeout: 0 });
  for (const connection of [db!, db2!, db3!]) {
    connection.pragma("journal_mode = WAL");
    connection.pragma("synchronous = FULL");
  }
  initializeVerifierDesignationSchema(db);

  // --- V1: initial designate commits epoch 1 with exact minimum audit event ---
  const d1 = designateVerifier({
    db, deploymentScope: SCOPE, verifierSeriesId: SERIES_A, reason: "initial",
    operationId: "op-d1", claimedAuthorizerRef: "gov-claim-1",
    bounds: BOUNDS_A, credentialRef: "cred-1", nowEpochMs: 1000,
    resolveAuthority: allowAll,
  });
  check(d1.status, "committed", "V1 designate commits");
  if (d1.status !== "committed") throw new Error("unreachable");
  check(d1.value.replayed, false, "V1 fresh commit not replay");
  check(d1.value.epoch, 1, "V1 epoch 1");
  const id1 = d1.value.designationId!;
  check(typeof id1, "string", "V1 designation id allocated");
  const row1 = activeRow(db);
  check(row1?.epoch, 1, "V1 active epoch 1");
  check(row1?.verifier_series_id, SERIES_A, "V1 active series A");
  check(row1?.bounds_json, canonicalVerifierBounds(BOUNDS_A), "V1 canonical bounds stored");
  check(row1?.credential_ref, "cred-1", "V1 credential ref stored");
  const ev1 = eventRow(db, "op-d1") as Record<string, unknown>;
  check(Object.keys(ev1).sort(),
    ["authorizer_ref", "deployment_scope", "effective_at_ms", "intent_fingerprint",
     "new_designation_id", "new_epoch", "operation_id", "policy_revision",
     "prior_designation_id", "prior_epoch", "reason", "transition", "verifier_series_id"].sort(),
    "V1 event has exactly the 13 audit columns");
  check({
    transition: ev1.transition, reason: ev1.reason, authorizer_ref: ev1.authorizer_ref,
    policy_revision: ev1.policy_revision, effective_at_ms: ev1.effective_at_ms,
    prior_designation_id: ev1.prior_designation_id, prior_epoch: ev1.prior_epoch,
    new_designation_id: ev1.new_designation_id, new_epoch: ev1.new_epoch,
    verifier_series_id: ev1.verifier_series_id,
  }, {
    transition: "designate", reason: "initial", authorizer_ref: "authority-1",
    policy_revision: "policy-1", effective_at_ms: 1000,
    prior_designation_id: null, prior_epoch: null,
    new_designation_id: id1, new_epoch: 1, verifier_series_id: SERIES_A,
  }, "V1 event exact field values (verified principal, not claim)");
  check(ev1.intent_fingerprint, fingerprintFor({
    verifierSeriesId: SERIES_A, transition: "designate", reason: "initial",
    boundsJson: canonicalVerifierBounds(BOUNDS_A), credentialRef: "cred-1",
  }), "V1 fingerprint derivable via exported pure function");
  check(counts(db), { designations: 1, events: 1 }, "V1 exact minimum audit: 1+1 rows");

  const d1again = designateVerifier({
    db, deploymentScope: SCOPE, verifierSeriesId: SERIES_A, reason: "initial",
    operationId: "op-d1b", claimedAuthorizerRef: "gov-claim-1",
    bounds: BOUNDS_A, nowEpochMs: 1010, resolveAuthority: allowAll,
  });
  check(d1again.status, "conflict", "V1 second initial designate conflicts (deployment occupied)");

  // --- V2: replay, changed intent, rotated policy, denied-caller non-disclosure ---
  const d1replay = designateVerifier({
    db, deploymentScope: SCOPE, verifierSeriesId: SERIES_A, reason: "initial",
    operationId: "op-d1", claimedAuthorizerRef: "gov-claim-1",
    bounds: BOUNDS_A, credentialRef: "cred-1", nowEpochMs: 1020,
    resolveAuthority: allowAll,
  });
  check(d1replay, { status: "conflict" }, "V2 existing key has no historic outcome");
  check(counts(db).events, 1, "V2 replay adds no event");

  const d1changed = designateVerifier({
    db, deploymentScope: SCOPE, verifierSeriesId: SERIES_A, reason: "initial",
    operationId: "op-d1", claimedAuthorizerRef: "gov-claim-1",
    bounds: BOUNDS_B, credentialRef: "cred-1", nowEpochMs: 1030,
    resolveAuthority: allowAll,
  });
  check(d1changed.status, "conflict", "V2 same op key + changed intent conflicts");

  const d1policy2 = designateVerifier({
    db, deploymentScope: SCOPE, verifierSeriesId: SERIES_A, reason: "initial",
    operationId: "op-d1", claimedAuthorizerRef: "gov-claim-1",
    bounds: BOUNDS_A, credentialRef: "cred-1", nowEpochMs: 1040,
    resolveAuthority: allowPolicy2,
  });
  check(d1policy2.status, "conflict", "V2 rotated policy revision + same op key conflicts (stale intent)");

  const deniedReplay = designateVerifier({
    db, deploymentScope: SCOPE, verifierSeriesId: SERIES_A, reason: "initial",
    operationId: "op-d1", claimedAuthorizerRef: "mallory",
    bounds: BOUNDS_A, credentialRef: "cred-1", nowEpochMs: 1050,
    resolveAuthority: denyAll,
  });
  check(deniedReplay.status, "denied", "V2 denied caller replaying committed opId gets denied — no disclosure");
  const deniedFresh = designateVerifier({
    db, deploymentScope: SCOPE, verifierSeriesId: "series-denied", reason: "initial",
    operationId: "op-denied", claimedAuthorizerRef: "mallory",
    bounds: BOUNDS_A, nowEpochMs: 1060, resolveAuthority: denyAll,
  });
  check(deniedFresh.status, "denied", "V2 denied fresh designate");
  check(counts(db), { designations: 1, events: 1 }, "V2 denials write nothing");
  const unavail = designateVerifier({
    db, deploymentScope: SCOPE, verifierSeriesId: "series-unavail", reason: "initial",
    operationId: "op-unavail", claimedAuthorizerRef: "gov-claim-1",
    bounds: BOUNDS_A, nowEpochMs: 1070, resolveAuthority: unavailableAll,
  });
  check(unavail.status, "unknown", "V2 authority unavailable → unknown, no success/ref");
  check(counts(db).events, 1, "V2 unavailable writes nothing");

  // --- V3: replace/rotate with CAS, stale CAS, series binding ---
  const r1 = replaceVerifierDesignation({
    db, deploymentScope: SCOPE, verifierSeriesId: SERIES_A,
    operationId: "op-r1", claimedAuthorizerRef: "gov-claim-1",
    expectedEpoch: 1, expectedDesignationId: id1,
    bounds: BOUNDS_B, credentialRef: "cred-2", nowEpochMs: 1100,
    resolveAuthority: allowAll,
  });
  check(r1.status, "committed", "V3 replace commits");
  if (r1.status !== "committed") throw new Error("unreachable");
  check(r1.value.epoch, 2, "V3 epoch 2");
  const id2 = r1.value.designationId!;
  const states = db.prepare(
    "SELECT epoch, state FROM verifier_designations_v1 WHERE deployment_scope = ? ORDER BY epoch",
  ).all(SCOPE) as { epoch: number; state: string }[];
  check(states, [{ epoch: 1, state: "superseded" }, { epoch: 2, state: "active" }],
    "V3 epoch1 superseded, epoch2 active");
  const evR1 = eventRow(db, "op-r1") as Record<string, unknown>;
  check({ prior_designation_id: evR1.prior_designation_id, prior_epoch: evR1.prior_epoch,
    new_designation_id: evR1.new_designation_id, new_epoch: evR1.new_epoch,
    transition: evR1.transition, reason: evR1.reason },
    { prior_designation_id: id1, prior_epoch: 1, new_designation_id: id2,
      new_epoch: 2, transition: "replace", reason: "rotation" },
    "V3 event prior/new refs+epochs exact");

  const rStale = replaceVerifierDesignation({
    db, deploymentScope: SCOPE, verifierSeriesId: SERIES_A,
    operationId: "op-r-stale", claimedAuthorizerRef: "gov-claim-1",
    expectedEpoch: 1, expectedDesignationId: id1,
    bounds: BOUNDS_B, nowEpochMs: 1110, resolveAuthority: allowAll,
  });
  check(rStale.status, "conflict", "V3 stale epoch CAS conflicts");

  const rWrongSeries = replaceVerifierDesignation({
    db, deploymentScope: SCOPE, verifierSeriesId: "series-B",
    operationId: "op-r-series", claimedAuthorizerRef: "gov-claim-1",
    expectedEpoch: 2, expectedDesignationId: id2,
    bounds: BOUNDS_B, nowEpochMs: 1120, resolveAuthority: allowAll,
  });
  check(rWrongSeries.status, "conflict", "V3 series mismatch vs authoritative target conflicts");
  check(activeRow(db)?.verifier_series_id, SERIES_A, "V3 active series unchanged after mismatches");

  // --- V4: revoke, bounded re-designation, old ref never reactivates ---
  const v1 = revokeVerifierDesignation({
    db, deploymentScope: SCOPE, verifierSeriesId: SERIES_A,
    operationId: "op-v1", claimedAuthorizerRef: "gov-claim-1",
    expectedEpoch: 2, expectedDesignationId: id2, reason: "compromise",
    nowEpochMs: 1200, resolveAuthority: allowAll,
  });
  check(v1.status, "committed", "V4 revoke commits");
  const evV1 = eventRow(db, "op-v1") as Record<string, unknown>;
  check({ new_designation_id: evV1.new_designation_id, new_epoch: evV1.new_epoch,
    prior_designation_id: evV1.prior_designation_id, prior_epoch: evV1.prior_epoch,
    reason: evV1.reason, transition: evV1.transition },
    { new_designation_id: null, new_epoch: null, prior_designation_id: id2,
      prior_epoch: 2, reason: "compromise", transition: "revoke" },
    "V4 revoke event: prior set, new_* explicit NULL");
  check(activeRow(db), undefined, "V4 no active designation after revoke");

  const vStray = revokeVerifierDesignation({
    db, deploymentScope: SCOPE, verifierSeriesId: SERIES_A,
    operationId: "op-v-stray", claimedAuthorizerRef: "gov-claim-1",
    expectedEpoch: 2, expectedDesignationId: id2,
    bounds: BOUNDS_A, nowEpochMs: 1210, resolveAuthority: allowAll,
  });
  check(vStray.status, "invalid", "V4 revoke with stray bounds rejected");

  const rdNoCas = designateVerifier({
    db, deploymentScope: SCOPE, verifierSeriesId: SERIES_C, reason: "re-designation",
    operationId: "op-rd-nocas", claimedAuthorizerRef: "gov-claim-1",
    bounds: BOUNDS_C, nowEpochMs: 1220, resolveAuthority: allowAll,
  });
  check(rdNoCas.status, "invalid", "V4 re-designation without CAS fields invalid");

  const rd1 = designateVerifier({
    db, deploymentScope: SCOPE, verifierSeriesId: SERIES_C, reason: "re-designation",
    operationId: "op-rd1", claimedAuthorizerRef: "gov-claim-1",
    expectedEpoch: 2, expectedDesignationId: id2,
    bounds: BOUNDS_C, credentialRef: "cred-3", nowEpochMs: 1230,
    resolveAuthority: allowAll,
  });
  check(rd1.status, "committed", "V4 bounded re-designation commits");
  if (rd1.status !== "committed") throw new Error("unreachable");
  check(rd1.value.epoch, 3, "V4 re-designation epoch 3 (monotonic)");
  const id3 = rd1.value.designationId!;
  const evRd = eventRow(db, "op-rd1") as Record<string, unknown>;
  check({ transition: evRd.transition, reason: evRd.reason,
    prior_designation_id: evRd.prior_designation_id, prior_epoch: evRd.prior_epoch,
    new_designation_id: evRd.new_designation_id, new_epoch: evRd.new_epoch,
    verifier_series_id: evRd.verifier_series_id },
    { transition: "designate", reason: "re-designation", prior_designation_id: id2,
      prior_epoch: 2, new_designation_id: id3, new_epoch: 3, verifier_series_id: SERIES_C },
    "V4 re-designation event: new series, prior revoked ref/epoch");
  const stateRows = db.prepare(
    "SELECT designation_id, epoch, state FROM verifier_designations_v1 WHERE deployment_scope = ? ORDER BY epoch",
  ).all(SCOPE) as { designation_id: string; epoch: number; state: string }[];
  check(stateRows.map((r) => r.state), ["superseded", "revoked", "active"],
    "V4 old refs stay superseded/revoked — never reactivated");

  const oldRefReplace = replaceVerifierDesignation({
    db, deploymentScope: SCOPE, verifierSeriesId: SERIES_A,
    operationId: "op-oldref", claimedAuthorizerRef: "gov-claim-1",
    expectedEpoch: 2, expectedDesignationId: id2,
    bounds: BOUNDS_B, nowEpochMs: 1240, resolveAuthority: allowAll,
  });
  check(oldRefReplace.status, "conflict", "V4 CAS on old revoked ref conflicts — no reactivation");
  const rdStaleCas = designateVerifier({
    db, deploymentScope: SCOPE, verifierSeriesId: SERIES_C, reason: "re-designation",
    operationId: "op-rd-stale", claimedAuthorizerRef: "gov-claim-1",
    expectedEpoch: 2, expectedDesignationId: id2,
    bounds: BOUNDS_C, nowEpochMs: 1250, resolveAuthority: allowAll,
  });
  check(rdStaleCas.status, "conflict", "V4 re-designation CAS on non-latest revoked ref conflicts");

  // --- V5: event-insert failure → full rollback, retry commits ---
  db.exec(`CREATE TRIGGER test_fail_event BEFORE INSERT ON verifier_transition_events_v1
           WHEN NEW.operation_id = 'op-fail' BEGIN SELECT RAISE(ABORT, 'injected'); END`);
  const beforeFail = counts(db);
  const failOp = replaceVerifierDesignation({
    db, deploymentScope: SCOPE, verifierSeriesId: SERIES_C,
    operationId: "op-fail", claimedAuthorizerRef: "gov-claim-1",
    expectedEpoch: 3, expectedDesignationId: id3,
    bounds: BOUNDS_D, credentialRef: "cred-4", nowEpochMs: 1300,
    resolveAuthority: allowAll,
  });
  check(failOp.status, "rolled-back", "V5 event insert failure → rolled-back (not committed/unknown)");
  check(counts(db), beforeFail, "V5 rollback leaves designations+events counts unchanged");
  check(activeRow(db)?.epoch, 3, "V5 epoch3 still active after rollback");
  db.exec("DROP TRIGGER test_fail_event");
  const failRetry = replaceVerifierDesignation({
    db, deploymentScope: SCOPE, verifierSeriesId: SERIES_C,
    operationId: "op-fail", claimedAuthorizerRef: "gov-claim-1",
    expectedEpoch: 3, expectedDesignationId: id3,
    bounds: BOUNDS_D, credentialRef: "cred-4", nowEpochMs: 1310,
    resolveAuthority: allowAll,
  });
  check(failRetry.status, "committed", "V5 same opId retries clean after rollback");
  if (failRetry.status === "committed") check(failRetry.value.epoch, 4, "V5 retry commits epoch4");
  const id4 = activeRow(db)!.designation_id;

  // --- V6: narrow-grant denial against real target ---
  const narrowDenied = replaceVerifierDesignation({
    db, deploymentScope: SCOPE, verifierSeriesId: SERIES_C,
    operationId: "op-narrow", claimedAuthorizerRef: "gov-claim-1",
    expectedEpoch: 4, expectedDesignationId: id4,
    bounds: BOUNDS_D, nowEpochMs: 1400,
    resolveAuthority: narrowReplaceSeriesA,
  });
  check(narrowDenied.status, "denied", "V6 narrow grant denies replace when target series != series-A");
  check(activeRow(db)?.epoch, 4, "V6 active epoch unchanged after narrow denial");

  // --- V7: timeout:0 contention — real held writer, 'busy', unchanged counts ---
  const CONTEND = "dep-contend";
  const contendInput = {
    db: db3!, deploymentScope: CONTEND, verifierSeriesId: "series-X", reason: "initial" as const,
    operationId: "op-contend", claimedAuthorizerRef: "gov-claim-1",
    bounds: BOUNDS_A, nowEpochMs: 1500, resolveAuthority: allowAll,
  };
  db2!.exec("BEGIN IMMEDIATE"); // real held writer on second connection
  check(db2!.inTransaction, true, "V7 second connection genuinely holds write transaction");
  const busyResult = designateVerifier(contendInput);
  check(busyResult.status, "busy", "V7 real held writer → SQLITE_BUSY at BEGIN IMMEDIATE → 'busy' (provably no write)");
  check(counts(db3!, CONTEND), { designations: 0, events: 0 }, "V7 busy writes nothing");
  db2!.exec("ROLLBACK");
  const afterRelease = designateVerifier(contendInput);
  check(afterRelease.status, "committed", "V7 retry after release commits");

  // --- V8: reconcile — unresolved in-flight vs settled absence, snapshot pinning ---
  const ghostFingerprint = "0".repeat(64);
  const recInTx = (() => {
    db2!.exec("BEGIN");
    try {
      return reconcileVerifierDesignationOperation({
        db: db2!, deploymentScope: SCOPE, operationId: "op-ghost",
        expectedIntentFingerprint: ghostFingerprint,
        originatingWriterSettled: true, nowEpochMs: 1600,
        resolveObservation: allowObservation,
      });
    } finally {
      db2!.exec("ROLLBACK");
    }
  })();
  check(recInTx.status, "unresolved", "V8 reconcile on caller's open transaction → unresolved");

  const recGhostInflight = reconcileVerifierDesignationOperation({
    db: db2!, deploymentScope: SCOPE, operationId: "op-ghost",
    expectedIntentFingerprint: ghostFingerprint,
    originatingWriterSettled: false, nowEpochMs: 1610,
    resolveObservation: allowObservation,
  });
  check(recGhostInflight.status, "unresolved", "V8 absent row + originatingWriterSettled=false → unresolved (settlement unproven — in-flight not asserted, only not ruled out)");
  const recGhostSettled = reconcileVerifierDesignationOperation({
    db: db2!, deploymentScope: SCOPE, operationId: "op-ghost",
    expectedIntentFingerprint: ghostFingerprint,
    originatingWriterSettled: true, nowEpochMs: 1620,
    resolveObservation: allowObservation,
  });
  check(recGhostSettled.status, "absent", "V8 absent + trusted settlement → absent");

  const fpD1 = fingerprintFor({
    verifierSeriesId: SERIES_A, transition: "designate", reason: "initial",
    boundsJson: canonicalVerifierBounds(BOUNDS_A), credentialRef: "cred-1",
  });
  const recD1 = reconcileVerifierDesignationOperation({
    db: db2!, deploymentScope: SCOPE, operationId: "op-d1",
    expectedIntentFingerprint: fpD1,
    originatingWriterSettled: true, nowEpochMs: 1630,
    resolveObservation: allowObservation,
  });
  check(recD1.status, "confirmed", "V8 reconcile confirms committed op");
  if (recD1.status === "confirmed") {
    check(recD1.event.operationId, "op-d1", "V8 confirmed event identity");
    check(recD1.event.authorizerRef, "authority-1", "V8 confirmed event verified authorizer");
  }
  const recConflict = reconcileVerifierDesignationOperation({
    db: db2!, deploymentScope: SCOPE, operationId: "op-d1",
    expectedIntentFingerprint: "f".repeat(64),
    originatingWriterSettled: true, nowEpochMs: 1640,
    resolveObservation: allowObservation,
  });
  check(recConflict.status, "conflict", "V8 wrong fingerprint → conflict");
  const recDenied = reconcileVerifierDesignationOperation({
    db: db2!, deploymentScope: SCOPE, operationId: "op-d1",
    expectedIntentFingerprint: fpD1,
    originatingWriterSettled: true, nowEpochMs: 1650,
    resolveObservation: denyObservation,
  });
  check(recDenied.status, "denied", "V8 observation denied");
  const recUnavail = reconcileVerifierDesignationOperation({
    db: db2!, deploymentScope: SCOPE, operationId: "op-d1",
    expectedIntentFingerprint: fpD1,
    originatingWriterSettled: true, nowEpochMs: 1660,
    resolveObservation: unavailableObservation,
  });
  check(recUnavail.status, "unavailable", "V8 observation unavailable");

  // Credential authorization, explicit null clearing, and historical observation.
  const CRED_SCOPE = "dep-credential";
  const credentialAuthority: ResolveDesignationAuthority = (input) =>
    input.proposedCredentialRef === "allowed-credential"
      ? { status: "allow", authorizerRef: "authority-1", policyRevision: "policy-1" }
      : { status: "deny" };
  const credentialBase = { db, deploymentScope: CRED_SCOPE, verifierSeriesId: SERIES_A,
    claimedAuthorizerRef: "gov-claim-1", bounds: BOUNDS_A, nowEpochMs: 1680,
    resolveAuthority: credentialAuthority };
  check(designateVerifier({ ...credentialBase, operationId: "cred-wrong", credentialRef: "wrong" }),
    { status: "denied" }, "credential grant denies wrong reference");
  check(designateVerifier({ ...credentialBase, operationId: "cred-null", credentialRef: null }),
    { status: "denied" }, "credential grant denies null");
  check(designateVerifier({ ...credentialBase, operationId: "cred-omitted" }),
    { status: "denied" }, "credential grant denies omitted reference");
  check(counts(db, CRED_SCOPE), { designations: 0, events: 0 }, "credential denials write no rows");
  const credentialInitial = designateVerifier({ ...credentialBase, operationId: "cred-initial",
    credentialRef: "allowed-credential" });
  check(credentialInitial.status, "committed", "authorized credential designated");
  if (credentialInitial.status !== "committed") throw new Error("unreachable");
  const credentialId = credentialInitial.value.designationId!;
  check(activeRow(db, CRED_SCOPE)?.credential_ref, "allowed-credential", "authorized ref persisted");
  let seenNull = false;
  const allowNull: ResolveDesignationAuthority = (input) => {
    seenNull = input.proposedCredentialRef === null && input.operation === "verifier.replace" &&
      input.target?.designationId === credentialId && input.proposedBounds === canonicalVerifierBounds(BOUNDS_B);
    return seenNull ? { status: "allow", authorizerRef: "authority-1", policyRevision: "policy-1" } : { status: "deny" };
  };
  const credentialRotation = replaceVerifierDesignation({ db, deploymentScope: CRED_SCOPE,
    verifierSeriesId: SERIES_A, operationId: "cred-rotation", claimedAuthorizerRef: "gov-claim-1",
    expectedEpoch: 1, expectedDesignationId: credentialId, bounds: BOUNDS_B, credentialRef: null,
    nowEpochMs: 1690, resolveAuthority: allowNull });
  check(credentialRotation.status, "committed", "authorized null rotation commits");
  check(seenNull, true, "resolver sees exact null, operation, target and bounds");
  check(activeRow(db, CRED_SCOPE)?.credential_ref, null, "rotation clears previous binding");
  const rotatedId = credentialRotation.status === "committed" ? credentialRotation.value.designationId! : "";
  const rejectedNullRevoke = revokeVerifierDesignation({ db, deploymentScope: CRED_SCOPE,
    verifierSeriesId: SERIES_A, operationId: "cred-revoke-null", claimedAuthorizerRef: "gov-claim-1",
    expectedEpoch: 2, expectedDesignationId: rotatedId, credentialRef: null,
    nowEpochMs: 1691, resolveAuthority: allowAll });
  check(rejectedNullRevoke.status, "invalid", "revoke rejects supplied null credential");
  const beforeCredentialReplay = counts(db, CRED_SCOPE);
  const replayAfterRotation = designateVerifier({ ...credentialBase, operationId: "cred-initial",
    credentialRef: "allowed-credential" });
  check(replayAfterRotation, { status: "conflict" }, "replay after target change reveals no historical result");
  check(counts(db, CRED_SCOPE), beforeCredentialReplay, "replay adds no rows");
  const credentialFingerprint = verifierTransitionIntentFingerprint({ deploymentScope: CRED_SCOPE,
    verifierSeriesId: SERIES_A, transition: "designate", reason: "initial",
    verifiedAuthorizerRef: "authority-1", policyRevision: "policy-1", expectedEpoch: null,
    expectedDesignationId: null, boundsJson: canonicalVerifierBounds(BOUNDS_A), credentialRef: "allowed-credential" });
  const observation = { db: db2!, deploymentScope: CRED_SCOPE, operationId: "cred-initial",
    expectedIntentFingerprint: credentialFingerprint, originatingWriterSettled: true, nowEpochMs: 1695 };
  check(reconcileVerifierDesignationOperation({ ...observation, resolveObservation: denyObservation }),
    { status: "denied" }, "mutation grant does not authorize observation");
  const historic = reconcileVerifierDesignationOperation({ ...observation, resolveObservation: allowObservation });
  check(historic.status, "confirmed", "authorized historical observation succeeds");
  if (historic.status === "confirmed") {
    check(historic.event.newDesignationId, credentialId, "historic reference is original");
    check(historic.event.newEpoch, 1, "historic epoch is original");
    check(historic.event.intentFingerprint, credentialFingerprint, "historic fingerprint matches authorized ref");
  }

  // --- V9: WAL snapshot pinning — resolver read pins pre-commit view ---
  const SNAP = "dep-snap";
  let snapPreReadCount = -1;
  let snapWriterStatus = "";
  const pinningObservation: ResolveDesignationObservation = (input) => {
    // First read inside the deferred tx pins the committed snapshot BEFORE
    // the independent writer commits below — captured, asserted after.
    const pre = input.db.prepare(
      "SELECT COUNT(*) AS c FROM verifier_transition_events_v1 WHERE deployment_scope = ?",
    ).get(SNAP) as { c: number };
    snapPreReadCount = pre.c;
    // Independent writer commits the very event being reconciled, mid-observation.
    snapWriterStatus = designateVerifier({
      db: db2!, deploymentScope: SNAP, verifierSeriesId: "series-snap",
      reason: "initial", operationId: "op-snap", claimedAuthorizerRef: "gov-claim-1",
      bounds: BOUNDS_A, nowEpochMs: 1700, resolveAuthority: allowAll,
    }).status;
    return { status: "allow" };
  };
  const fpSnap = verifierTransitionIntentFingerprint({
    deploymentScope: SNAP, verifierSeriesId: "series-snap", transition: "designate",
    reason: "initial", verifiedAuthorizerRef: "authority-1", policyRevision: "policy-1",
    expectedEpoch: null, expectedDesignationId: null,
    boundsJson: canonicalVerifierBounds(BOUNDS_A), credentialRef: null,
  });
  const recSnapPinned = reconcileVerifierDesignationOperation({
    db: db!, deploymentScope: SNAP, operationId: "op-snap",
    expectedIntentFingerprint: fpSnap,
    originatingWriterSettled: false, nowEpochMs: 1710,
    resolveObservation: pinningObservation,
  });
  check(snapPreReadCount, 0, "V9 pinned pre-read observed 0 committed events (snapshot taken pre-commit)");
  check(snapWriterStatus, "committed", "V9 independent writer committed mid-observation");
  check(recSnapPinned.status, "unresolved", "V9 pinned snapshot retains pre-commit row view → absent → unresolved");
  const recSnapFresh = reconcileVerifierDesignationOperation({
    db: db!, deploymentScope: SNAP, operationId: "op-snap",
    expectedIntentFingerprint: fpSnap,
    originatingWriterSettled: true, nowEpochMs: 1720,
    resolveObservation: allowObservation,
  });
  check(recSnapFresh.status, "confirmed", "V9 fresh observation sees committed event");
  if (recSnapFresh.status === "confirmed") {
    check(recSnapFresh.event.operationId, "op-snap", "V9 fresh confirmed identity");
  }

  report = `PASS VerifierDesignationCheck (${assertions} assertions)\n`;
} finally {
  try { db3?.exec("ROLLBACK"); } catch { /* not in transaction */ }
  db3?.close();
  db2?.close();
  db?.close();
  rmSync(directory, { recursive: true, force: true });
}
if (report) process.stdout.write(report);
