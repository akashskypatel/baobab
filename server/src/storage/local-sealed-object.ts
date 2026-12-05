import { createHash } from "node:crypto";
import { closeSync, constants, fstatSync, fsyncSync, lstatSync, openSync, readSync, realpathSync, writeSync } from "node:fs";
import { isAbsolute, join, parse, resolve, sep } from "node:path";

// Offline seam only. Caller must exclusively control the existing root and its
// stable ancestors. Path checks do not defend against concurrent root replacement.
const MAX_BYTES = 64 * 1024 * 1024;
const versionPattern = /^[0-9a-f]{32}$/;
const digestPattern = /^[0-9a-f]{64}$/;
export type LocalSealResult =
  | { readonly status: "sealed" | "verified"; readonly versionId: string; readonly digestProfile: "sha256-raw-v1"; readonly digest: string; readonly byteLength: number }
  | { readonly status: "invalid" | "unavailable" | "conflict" | "unknown" };

function rootPath(root: string): string | null {
  if (typeof root !== "string" || !isAbsolute(root) || resolve(root) !== root) return null;
  try {
    let current = parse(root).root;
    for (const component of root.slice(current.length).split(sep).filter(Boolean)) {
      current = join(current, component);
      const stat = lstatSync(current);
      if (stat.isSymbolicLink() || !stat.isDirectory()) return null;
    }
    return realpathSync(root) === root ? root : null;
  } catch { return null; }
}

function supported(versionId: unknown): versionId is string {
  return process.platform === "linux" && typeof versionId === "string" && versionPattern.test(versionId) &&
    typeof constants.O_NOFOLLOW === "number" && typeof constants.O_NONBLOCK === "number";
}

/** Caller retains protection until separately confirmed metadata handoff. */
export function writeVersion(input: { readonly root: string; readonly versionId: string; readonly bytes: Uint8Array }): LocalSealResult {
  if (!input || !supported(input.versionId) || !(input.bytes instanceof Uint8Array) || input.bytes.byteLength > MAX_BYTES) return { status: "invalid" };
  const bytes = Buffer.from(input.bytes);
  const root = rootPath(input.root);
  if (!root) return { status: "unavailable" };
  const digest = createHash("sha256").update(bytes).digest("hex");
  let file: number | undefined;
  try {
    file = openSync(join(root, `${input.versionId}.blob`), constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY | constants.O_NOFOLLOW, 0o600);
  } catch (error) {
    return { status: (error as NodeJS.ErrnoException).code === "EEXIST" ? "conflict" : "unavailable" };
  }
  try {
    let offset = 0;
    while (offset < bytes.length) {
      const written = writeSync(file, bytes, offset, bytes.length - offset);
      if (written <= 0) throw new Error("short-write");
      offset += written;
    }
    fsyncSync(file);
    const closing = file;
    file = undefined;
    closeSync(closing);
  } catch {
    if (file !== undefined) { try { closeSync(file); } catch { /* outcome remains unknown */ } }
    return { status: "unknown" };
  }
  let directory: number | undefined;
  try {
    directory = openSync(root, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
    fsyncSync(directory);
    const closing = directory;
    directory = undefined;
    closeSync(closing);
  } catch {
    if (directory !== undefined) { try { closeSync(directory); } catch { /* outcome remains unknown */ } }
    return { status: "unknown" };
  }
  return { status: "sealed", versionId: input.versionId, digestProfile: "sha256-raw-v1", digest, byteLength: bytes.length };
}

/** Read and hash the same no-follow descriptor; bytes never leave this function. */
export function verifyVersion(input: { readonly root: string; readonly versionId: string; readonly digest: string; readonly byteLength: number }): LocalSealResult {
  if (!input || !supported(input.versionId) || typeof input.digest !== "string" || !digestPattern.test(input.digest) ||
      !Number.isSafeInteger(input.byteLength) || input.byteLength < 0 || input.byteLength > MAX_BYTES) return { status: "invalid" };
  const root = rootPath(input.root);
  if (!root) return { status: "unavailable" };
  let file: number | undefined;
  try {
    file = openSync(join(root, `${input.versionId}.blob`), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    const before = fstatSync(file);
    if (!before.isFile() || before.size !== input.byteLength) throw new Error("not-exact-file");
    const hasher = createHash("sha256");
    const chunk = Buffer.alloc(65536);
    let total = 0;
    for (;;) {
      const count = readSync(file, chunk, 0, Math.min(chunk.length, input.byteLength - total + 1), null);
      if (count === 0) break;
      total += count;
      if (total > input.byteLength) throw new Error("file-grew");
      hasher.update(chunk.subarray(0, count));
    }
    const after = fstatSync(file);
    const digest = hasher.digest("hex");
    if (total !== input.byteLength || after.size !== before.size || after.mtimeMs !== before.mtimeMs ||
        after.ctimeMs !== before.ctimeMs || digest !== input.digest) throw new Error("file-mismatch");
    const closing = file;
    file = undefined;
    closeSync(closing);
    return { status: "verified", versionId: input.versionId, digestProfile: "sha256-raw-v1", digest, byteLength: total };
  } catch {
    if (file !== undefined) { try { closeSync(file); } catch { /* unavailable */ } }
    return { status: "unavailable" };
  }
}
