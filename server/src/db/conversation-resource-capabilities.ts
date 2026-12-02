import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import type Database from "better-sqlite3";

export const createConversationResourceSchema = `
  CREATE TABLE IF NOT EXISTS conversation_resource_capabilities_v1 (
    resource_id TEXT PRIMARY KEY NOT NULL,
    secret_verifier BLOB NOT NULL CHECK (typeof(secret_verifier) = 'blob' AND length(secret_verifier) = 32),
    state TEXT NOT NULL CHECK (state IN ('active', 'revoked'))
  )
`;

export type CapabilityCheck = { readonly status: "authorized" } | { readonly status: "denied" };
export type CapabilityRevocation = { readonly status: "revoked" } | { readonly status: "denied" };
export interface CreatedConversationResourceCapability {
  readonly resourceId: string;
  readonly secret: string;
}

type CapabilityRow = { secret_verifier: Buffer; state: "active" | "revoked" };
const dummyVerifier = Buffer.alloc(32);
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

function normalizeSql(sql: string): string {
  let result = "";
  let outside = "";
  let quoted = false;
  for (let index = 0; index < sql.length; index += 1) {
    const character = sql[index];
    if (character === "'") {
      if (quoted && sql[index + 1] === "'") {
        result += "''";
        index += 1;
      } else {
        result += outside.replace(/\bif\s+not\s+exists\b/gi, "").replace(/\s+/g, " ").toLowerCase();
        outside = "";
        result += character;
        quoted = !quoted;
      }
    } else if (quoted) result += character;
    else outside += character;
  }
  result += outside.replace(/\bif\s+not\s+exists\b/gi, "").replace(/\s+/g, " ").toLowerCase();
  return result.trim().replace(/;$/, "").trim();
}

export function initializeConversationResourceCapabilities(db: Database.Database): void {
  db.transaction(() => {
    db.exec(createConversationResourceSchema);
    const schema = db.prepare<[], { sql: string | null }>(
      "SELECT sql FROM sqlite_schema WHERE type = 'table' AND name = 'conversation_resource_capabilities_v1'",
    ).get();
    if (!schema?.sql || normalizeSql(schema.sql) !== normalizeSql(createConversationResourceSchema)) {
      throw new Error("incompatible-conversation-resource-capability-schema");
    }
  }).immediate();
}

function parseSecret(secret: unknown): Buffer | null {
  if (typeof secret !== "string" || secret.length !== 43 || !/^[A-Za-z0-9_-]{43}$/.test(secret)) return null;
  const bytes = Buffer.from(secret, "base64url");
  return bytes.length === 32 && bytes.toString("base64url") === secret ? bytes : null;
}

function verifierFor(secret: Buffer): Buffer {
  return createHash("sha256").update(secret).digest();
}

function matchesRowSecret(row: CapabilityRow | undefined, secret: unknown): boolean {
  const secretBytes = parseSecret(secret);
  if (!secretBytes) return false;
  const candidate = verifierFor(secretBytes);
  const storedIsValid = Buffer.isBuffer(row?.secret_verifier) && row.secret_verifier.length === 32;
  const matches = timingSafeEqual(storedIsValid ? row.secret_verifier : dummyVerifier, candidate);
  return !!row && storedIsValid && matches;
}

function checkRow(row: CapabilityRow | undefined, secret: unknown): boolean {
  const matches = matchesRowSecret(row, secret);
  return !!row && row.state === "active" && matches;
}

export function createConversationResourceCapability(
  db: Database.Database,
): CreatedConversationResourceCapability {
  const resourceId = randomUUID();
  const secret = randomBytes(32).toString("base64url");
  const secretVerifier = verifierFor(Buffer.from(secret, "base64url"));
  db.prepare(`INSERT INTO conversation_resource_capabilities_v1
    (resource_id, secret_verifier, state) VALUES (?, ?, 'active')`).run(resourceId, secretVerifier);
  return { resourceId, secret };
}

export function authorizeConversationResource(
  db: Database.Database,
  resourceId: unknown,
  secret: unknown,
): CapabilityCheck {
  if (typeof resourceId !== "string" || !uuidPattern.test(resourceId)) return { status: "denied" };
  try {
    const row = db.prepare<[string], CapabilityRow>(
      "SELECT secret_verifier, state FROM conversation_resource_capabilities_v1 WHERE resource_id = ?",
    ).get(resourceId);
    return checkRow(row, secret) ? { status: "authorized" } : { status: "denied" };
  } catch {
    return { status: "denied" };
  }
}

export function revokeConversationResourceCapability(
  db: Database.Database,
  resourceId: unknown,
  secret: unknown,
): CapabilityRevocation {
  if (typeof resourceId !== "string" || !uuidPattern.test(resourceId)) return { status: "denied" };
  if (db.inTransaction) return { status: "denied" };
  try {
    return db.transaction(() => {
      const row = db.prepare<[string], CapabilityRow>(
        "SELECT secret_verifier, state FROM conversation_resource_capabilities_v1 WHERE resource_id = ?",
      ).get(resourceId);
      if (!matchesRowSecret(row, secret)) return { status: "denied" } as const;
      if (row?.state === "revoked") return { status: "revoked" } as const;
      if (row?.state !== "active") return { status: "denied" } as const;
      const changed = db.prepare(`UPDATE conversation_resource_capabilities_v1 SET state = 'revoked'
        WHERE resource_id = ? AND state = 'active'`).run(resourceId).changes;
      return changed === 1 ? { status: "revoked" } as const : { status: "denied" } as const;
    }).immediate();
  } catch {
    return { status: "denied" };
  }
}
