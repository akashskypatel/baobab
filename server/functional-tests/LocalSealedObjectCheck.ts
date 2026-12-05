import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { verifyVersion, writeVersion } from "../src/storage/local-sealed-object.js";

const root = mkdtempSync(join(tmpdir(), "baobab-local-seal-"));
try {
  const first = "a".repeat(32);
  const second = "b".repeat(32);
  const bytes = Buffer.from("synthetic fixture\n", "utf8");
  const digest = createHash("sha256").update(bytes).digest("hex");
  const expected = { root, versionId: first, digest, byteLength: bytes.length };
  assert.deepEqual(writeVersion({ root, versionId: first, bytes }),
    { status: "sealed", versionId: first, digestProfile: "sha256-raw-v1", digest, byteLength: bytes.length });
  assert.deepEqual(verifyVersion(expected),
    { status: "verified", versionId: first, digestProfile: "sha256-raw-v1", digest, byteLength: bytes.length });
  assert.deepEqual(writeVersion({ root, versionId: first, bytes: Buffer.from("replacement") }), { status: "conflict" });
  assert.deepEqual(readFileSync(join(root, `${first}.blob`)), bytes, "exclusive create preserves bytes");
  assert.equal(writeVersion({ root, versionId: second, bytes }).status, "sealed", "equal bytes permit distinct versions");
  assert.equal(verifyVersion({ ...expected, versionId: second }).status, "verified");
  assert.deepEqual(verifyVersion({ ...expected, versionId: "c".repeat(32) }), { status: "unavailable" });
  assert.deepEqual(verifyVersion({ ...expected, digest: "0".repeat(64) }), { status: "unavailable" });
  assert.deepEqual(verifyVersion({ ...expected, byteLength: bytes.length + 1 }), { status: "unavailable" });
  assert.deepEqual(writeVersion({ root, versionId: "../invalid", bytes }), { status: "invalid" });
  const linkId = "d".repeat(32);
  symlinkSync(join(root, `${first}.blob`), join(root, `${linkId}.blob`));
  assert.equal(verifyVersion({ ...expected, versionId: linkId }).status, "unavailable");
  assert.equal(writeVersion({ root, versionId: linkId, bytes }).status, "conflict");
  const directoryId = "e".repeat(32);
  mkdirSync(join(root, `${directoryId}.blob`));
  assert.equal(verifyVersion({ ...expected, versionId: directoryId }).status, "unavailable");
  const rootLink = `${root}-link`;
  symlinkSync(root, rootLink);
  try { assert.equal(verifyVersion({ ...expected, root: rootLink }).status, "unavailable"); }
  finally { rmSync(rootLink); }
  console.log("PASS LocalSealedObjectCheck");
} finally { rmSync(root, { recursive: true, force: true }); }
