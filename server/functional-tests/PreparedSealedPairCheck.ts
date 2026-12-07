import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { writeVersion, verifyVersion } from "../src/storage/local-sealed-object.js";
import { initializeCatalog, beginIntent, recordSealedPair, commitExactReference,
  inventoryFingerprintV1, publicationFingerprintV1, type Inventory, type Seal, type Resolver } from "../src/db/sealed-object-catalog.js";

// Synthetic only: exclusive disposable root and no mutation between verification
// and commit are fixture assumptions, not production custody or crash guarantees.
const root = mkdtempSync(join(tmpdir(), "baobab-prepared-pair-"));
let writer: Database.Database | undefined;
let observer: Database.Database | undefined;
try {
  const path = join(root, "fixture.sqlite");
  writer = new Database(path, { timeout: 0 });
  observer = new Database(path, { timeout: 0 });
  for (const db of [writer, observer]) {
    db.pragma("journal_mode = WAL"); db.pragma("synchronous = FULL"); db.pragma("foreign_keys = ON");
    initializeCatalog(db);
  }
  const allow: Resolver = () => ({ status: "allow", authorizerRef: "fixture-authority", policyRevision: "fixture-policy" });
  const bytes = Buffer.from("same synthetic bytes\n", "utf8");
  const digest = createHash("sha256").update(bytes).digest("hex");
  const sourceId = "a".repeat(32), extractId = "b".repeat(32), wrongId = "c".repeat(32);
  const inventory: Inventory = { scope: "scope-a", opId: "op-1", kind: "dataset.publish", datasetId: "dataset",
    releaseId: "release", releaseVersionId: "release-v1", splitRole: "train", splitVersionId: "split-v1",
    lineageId: "lineage", sourceVersionId: sourceId, extractVersionId: extractId, successorRef: "successor", receiptId: "receipt" };
  const source: Seal = { version: "seal-v1", role: "source", versionId: sourceId, digestProfile: "sha256-raw-v1",
    digest, length: bytes.length, sealId: "source-seal", sealerRef: "fixture-sealer" };
  const extract: Seal = { ...source, role: "extract", versionId: extractId, sealId: "extract-seal" };
  const ih = inventoryFingerprintV1(inventory);
  assert.equal(beginIntent({ db: writer, inventory, resolveAuthority: allow }).status, "committed");
  for (const versionId of [sourceId, extractId, wrongId]) assert.equal(writeVersion({ root, versionId, bytes }).status, "sealed");

  function prepareAndRecord(expected: Inventory, s: Seal, e: Seal): "rejected" | "committed" {
    assert.equal(writer!.inTransaction, false, "byte verification is outside SQLite reservation");
    if (s.role !== "source" || e.role !== "extract" || s.versionId !== expected.sourceVersionId ||
        e.versionId !== expected.extractVersionId) return "rejected";
    const verify = (value: Seal) => verifyVersion({ root, versionId: value.versionId, digest: value.digest, byteLength: value.length });
    if (verify(s).status !== "verified" || verify(e).status !== "verified") return "rejected";
    const verifiedSource = Object.freeze({ ...s });
    const verifiedExtract = Object.freeze({ ...e });
    const exactInventory = Object.freeze({ ...expected });
    const pair = recordSealedPair({ db: writer!, scope: expected.scope, opId: expected.opId,
      inventoryFingerprint: inventoryFingerprintV1(expected), expectedRevision: 0,
      sourceSeal: verifiedSource, extractSeal: verifiedExtract, resolveAuthority: allow,
      verifySeals: ({ db, inventory: actual, source: actualSource, extract: actualExtract }) => {
        assert.equal(db.inTransaction, true);
        assert.deepEqual(actual, exactInventory, "scope, operation and versions match prepared intent");
        assert.deepEqual(actualSource, verifiedSource);
        assert.deepEqual(actualExtract, verifiedExtract);
        return true;
      } });
    return pair.status === "committed" ? "committed" : "rejected";
  }
  function stagingUnchanged(expected: Inventory): void {
    assert.deepEqual(observer!.prepare("SELECT state,revision FROM sealed_catalog_ops_v1 WHERE scope=? AND op_id=?")
      .get(expected.scope, expected.opId), { state: "staging", revision: 0 });
    assert.deepEqual(observer!.prepare("SELECT COUNT(*) AS n FROM sealed_catalog_pins_v1 WHERE scope=? AND op_id=?")
      .get(expected.scope, expected.opId), { n: 0 });
    assert.deepEqual(observer!.prepare("SELECT COUNT(*) AS n FROM sealed_catalog_receipts_v1 WHERE scope=? AND op_id=?")
      .get(expected.scope, expected.opId), { n: 0 });
  }
  for (const [s, e] of [
    [{ ...source, versionId: wrongId }, extract],
    [{ ...source, digest: "0".repeat(64) }, extract],
    [source, { ...extract, length: bytes.length + 1 }],
    [source, { ...extract, versionId: "d".repeat(32) }],
    [extract, source],
  ] as Array<[Seal, Seal]>) {
    assert.equal(prepareAndRecord(inventory, s, e), "rejected", "mismatched pair cannot reach publication");
    stagingUnchanged(inventory);
  }
  const missingId = "d".repeat(32);
  const missingInventory = { ...inventory, scope: "scope-missing", extractVersionId: missingId };
  assert.equal(beginIntent({ db: writer, inventory: missingInventory, resolveAuthority: allow }).status, "committed");
  assert.equal(prepareAndRecord(missingInventory, source, { ...extract, versionId: missingId }), "rejected");
  stagingUnchanged(missingInventory);
  assert.equal(prepareAndRecord(inventory, source, extract), "committed");
  const fh = publicationFingerprintV1(inventory, source, extract);
  const beforeRollback = {
    operation: observer.prepare("SELECT * FROM sealed_catalog_ops_v1 WHERE scope=? AND op_id=?").get(inventory.scope, inventory.opId),
    pins: observer.prepare("SELECT * FROM sealed_catalog_pins_v1 WHERE scope=? AND op_id=? ORDER BY role").all(inventory.scope, inventory.opId),
    receipts: observer.prepare("SELECT * FROM sealed_catalog_receipts_v1 WHERE scope=? AND op_id=?").all(inventory.scope, inventory.opId),
    audit: observer.prepare("SELECT * FROM sealed_catalog_audit_v1 WHERE scope=? AND op_id=? ORDER BY phase").all(inventory.scope, inventory.opId),
  };
  assert.deepEqual(observer.prepare("SELECT state,revision FROM sealed_catalog_ops_v1 WHERE scope=? AND op_id=?")
    .get(inventory.scope, inventory.opId), { state: "sealed", revision: 1 });
  assert.deepEqual(observer.prepare("SELECT state FROM sealed_catalog_pins_v1 WHERE scope=? AND op_id=? ORDER BY role")
    .all(inventory.scope, inventory.opId), [{ state: "held" }, { state: "held" }]);
  assert.deepEqual(beforeRollback.receipts, []);
  writer.exec("CREATE TRIGGER prepared_fail_publish BEFORE INSERT ON sealed_catalog_audit_v1 WHEN NEW.phase='publish' AND NEW.scope='scope-a' AND NEW.op_id='op-1' BEGIN SELECT RAISE(ABORT,'fixture'); END");
  assert.deepEqual(commitExactReference({ db: writer, scope: inventory.scope, opId: inventory.opId,
    inventoryFingerprint: ih, finalFingerprint: fh, expectedRevision: 1, resolveAuthority: allow }), { status: "rolled-back" });
  assert.deepEqual({
    operation: observer.prepare("SELECT * FROM sealed_catalog_ops_v1 WHERE scope=? AND op_id=?").get(inventory.scope, inventory.opId),
    pins: observer.prepare("SELECT * FROM sealed_catalog_pins_v1 WHERE scope=? AND op_id=? ORDER BY role").all(inventory.scope, inventory.opId),
    receipts: observer.prepare("SELECT * FROM sealed_catalog_receipts_v1 WHERE scope=? AND op_id=?").all(inventory.scope, inventory.opId),
    audit: observer.prepare("SELECT * FROM sealed_catalog_audit_v1 WHERE scope=? AND op_id=? ORDER BY phase").all(inventory.scope, inventory.opId),
  }, beforeRollback, "failed metadata handoff leaves exact independent state unchanged");
  assert.equal(writer.inTransaction, false);
  assert.deepEqual(verifyVersion({ root, versionId: sourceId, digest, byteLength: bytes.length }),
    { status: "verified", versionId: sourceId, digestProfile: "sha256-raw-v1", digest, byteLength: bytes.length });
  assert.deepEqual(verifyVersion({ root, versionId: extractId, digest, byteLength: bytes.length }),
    { status: "verified", versionId: extractId, digestProfile: "sha256-raw-v1", digest, byteLength: bytes.length });
  writer.exec("DROP TRIGGER prepared_fail_publish");
  assert.equal(commitExactReference({ db: writer, scope: inventory.scope, opId: inventory.opId,
    inventoryFingerprint: ih, finalFingerprint: fh, expectedRevision: 1, resolveAuthority: allow }).status, "committed");
  assert.deepEqual(observer.prepare("SELECT state,revision FROM sealed_catalog_ops_v1 WHERE scope=? AND op_id=?")
    .get(inventory.scope, inventory.opId), { state: "published", revision: 2 });
  assert.deepEqual(observer.prepare("SELECT role,version_id,digest,byte_length,state FROM sealed_catalog_pins_v1 ORDER BY role").all(), [
    { role: "extract", version_id: extractId, digest, byte_length: bytes.length, state: "successor" },
    { role: "source", version_id: sourceId, digest, byte_length: bytes.length, state: "successor" },
  ]);
  assert.deepEqual(observer.prepare("SELECT successor_ref,receipt_id,source_version_id,source_digest,source_length,extract_version_id,extract_digest,extract_length FROM sealed_catalog_receipts_v1").get(),
    { successor_ref: "successor", receipt_id: "receipt", source_version_id: sourceId, source_digest: digest,
      source_length: bytes.length, extract_version_id: extractId, extract_digest: digest, extract_length: bytes.length });
  console.log("PASS PreparedSealedPairCheck");
} finally {
  writer?.close(); observer?.close(); rmSync(root, { recursive: true, force: true });
}
