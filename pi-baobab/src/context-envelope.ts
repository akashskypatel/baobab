export type ContextClass =
  | "system-instructions"
  | "conversation-messages"
  | "tool-definitions"
  | "compaction-summaries"
  | "multimodal-content"
  | "generation-metadata";

export interface ContextBinding {
  destinationId: string;
  pairingId: string;
  sessionId: string;
  pairEpoch: string;
  sourceLeafId: string;
  sourceSequence: number;
  adapterInterfaceRevision: number;
}

export interface CallerValidatedGrant {
  consentVersion: string;
  allowedClasses: readonly ContextClass[];
  expiresAtMs: number;
  revoked: boolean;
  binding: ContextBinding;
}

export type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };

export type ContextRecord =
  | { class: "system-instructions"; kind: "system"; sourceEntryId: null; contentIndex: number; text: string }
  | { class: "conversation-messages"; kind: "message"; sourceEntryId: string; contentIndex: number; role: "user" | "assistant"; text: string }
  | { class: "conversation-messages"; kind: "tool-call"; sourceEntryId: string; contentIndex: number; callId: string; name: string; arguments: JsonValue }
  | { class: "conversation-messages"; kind: "tool-result"; sourceEntryId: string; contentIndex: number; callId: string; name: string; isError: boolean; text: string }
  | { class: "tool-definitions"; kind: "tool-definition"; name: string; description: string; exposure: "direct" | "model-only" | "codemode" | "deferred" | "hidden"; parameters: JsonValue }
  | { class: "compaction-summaries"; kind: "summary"; sourceEntryId: string; contentIndex: number; firstKeptEntryId: string; text: string }
  | { class: "generation-metadata"; kind: "generation"; provider: string; modelId: string; thinkingLevel: string; maxOutputTokens: number };

export interface ContextEnvelopeRequest {
  currentBinding: ContextBinding;
  grant: CallerValidatedGrant;
  expectedConsentVersion: string;
  requestedClasses: readonly ContextClass[];
  nowMs: number;
  payload: unknown;
}

export type ContextEnvelopeResult =
  | { status: "not-authorized"; reason: "missing-grant" | "revoked" | "expired" | "scope-mismatch" }
  | { status: "stale"; reason: "binding-mismatch" }
  | { status: "incomplete"; reason: "unknown-applicability" | "unsupported-applicable-content" | "invalid-payload" | "limit-exceeded" }
  | { status: "serialized"; json: string; byteLength: number; scopeAccounted: true; applicableContextCoverage: "caller-asserted-complete"; targetGenerationReadiness: "not-established-by-codec" };

export const CONTEXT_ENVELOPE_VERSION = 1;
export const CONTEXT_ENVELOPE_LIMITS = Object.freeze({ maxBytes: 512 * 1024, maxRecords: 200, maxDepth: 16, maxNodes: 4096 });

type PlainRecord = Record<string, unknown>;
type ToolExposure = "direct" | "model-only" | "codemode" | "deferred" | "hidden";
type JsonBudget = { nodes: number; stringBytes: number };
const utf8 = new TextEncoder();

function isPlainRecord(value: unknown): value is PlainRecord {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function dataValue(record: PlainRecord, key: string): unknown {
  const descriptor = Object.getOwnPropertyDescriptor(record, key);
  return descriptor && descriptor.enumerable && "value" in descriptor ? descriptor.value : undefined;
}

function hasOnlyKeys(record: PlainRecord, keys: readonly string[]): boolean {
  return Reflect.ownKeys(record).every((key) => typeof key === "string" && keys.includes(key));
}

function nonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 4096;
}

function boundedString(value: unknown, budget: JsonBudget): string {
  if (typeof value !== "string" || value.length > CONTEXT_ENVELOPE_LIMITS.maxBytes) throw new RangeError("limit");
  budget.stringBytes += utf8.encode(value).byteLength;
  if (budget.stringBytes > CONTEXT_ENVELOPE_LIMITS.maxBytes) throw new RangeError("limit");
  return value;
}

function validBinding(value: unknown): value is ContextBinding {
  if (!isPlainRecord(value) || !hasOnlyKeys(value, ["destinationId", "pairingId", "sessionId", "pairEpoch", "sourceLeafId", "sourceSequence", "adapterInterfaceRevision"])) return false;
  const sourceSequence = dataValue(value, "sourceSequence");
  const adapterInterfaceRevision = dataValue(value, "adapterInterfaceRevision");
  return nonEmptyString(dataValue(value, "pairingId")) &&
    nonEmptyString(dataValue(value, "destinationId")) &&
    nonEmptyString(dataValue(value, "sessionId")) &&
    nonEmptyString(dataValue(value, "pairEpoch")) &&
    nonEmptyString(dataValue(value, "sourceLeafId")) &&
    typeof sourceSequence === "number" && Number.isSafeInteger(sourceSequence) && sourceSequence >= 0 &&
    typeof adapterInterfaceRevision === "number" && Number.isSafeInteger(adapterInterfaceRevision) && adapterInterfaceRevision > 0;
}

function sameBinding(a: ContextBinding, b: ContextBinding): boolean {
  return a.destinationId === b.destinationId && a.pairingId === b.pairingId && a.sessionId === b.sessionId && a.pairEpoch === b.pairEpoch &&
    a.sourceLeafId === b.sourceLeafId && a.sourceSequence === b.sourceSequence &&
    a.adapterInterfaceRevision === b.adapterInterfaceRevision;
}

const contextClasses: readonly ContextClass[] = [
  "system-instructions", "conversation-messages", "tool-definitions",
  "compaction-summaries", "multimodal-content", "generation-metadata",
];
const toolExposures: readonly ToolExposure[] = ["direct", "model-only", "codemode", "deferred", "hidden"];

function classList(value: unknown): ContextClass[] | null {
  if (!Array.isArray(value) || value.length > contextClasses.length || Object.getPrototypeOf(value) !== Array.prototype) return null;
  if (Reflect.ownKeys(value).length !== value.length + 1) return null;
  const result: ContextClass[] = [];
  for (let i = 0; i < value.length; i++) {
    const item = Object.getOwnPropertyDescriptor(value, String(i));
    if (!item || !item.enumerable || !("value" in item) || typeof item.value !== "string" || !contextClasses.includes(item.value as ContextClass) || result.includes(item.value as ContextClass)) return null;
    result.push(item.value as ContextClass);
  }
  return result;
}

type GrantCheck =
  | { status: "invalid"; reason: "missing-grant" | "revoked" | "expired" | "binding-mismatch" }
  | { status: "valid"; classes: ContextClass[]; consentVersion: string };

function validGrant(value: unknown, nowMs: number, current: ContextBinding): GrantCheck {
  if (!isPlainRecord(value)) return { status: "invalid", reason: "missing-grant" };
  if (!hasOnlyKeys(value, ["consentVersion", "allowedClasses", "expiresAtMs", "revoked", "binding"])) return { status: "invalid", reason: "missing-grant" };
  const binding = dataValue(value, "binding");
  const classes = classList(dataValue(value, "allowedClasses"));
  const version = dataValue(value, "consentVersion");
  const expiresAtMs = dataValue(value, "expiresAtMs");
  const revoked = dataValue(value, "revoked");
  if (!validBinding(binding) || !classes || !nonEmptyString(version) || typeof expiresAtMs !== "number" || !Number.isFinite(expiresAtMs) || typeof revoked !== "boolean") return { status: "invalid", reason: "missing-grant" };
  if (revoked) return { status: "invalid", reason: "revoked" };
  if (expiresAtMs <= nowMs) return { status: "invalid", reason: "expired" };
  if (!sameBinding(binding, current)) return { status: "invalid", reason: "binding-mismatch" };
  return { status: "valid", classes, consentVersion: version };
}

function safeJson(value: unknown, depth: number, budget: JsonBudget): JsonValue | null {
  budget.nodes++;
  if (budget.nodes > CONTEXT_ENVELOPE_LIMITS.maxNodes || depth > CONTEXT_ENVELOPE_LIMITS.maxDepth) throw new RangeError("limit");
  if (value === null || typeof value === "boolean") return value;
  if (typeof value === "string") return boundedString(value, budget);
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new TypeError("invalid");
    return value;
  }
  if (Array.isArray(value)) {
    if (Object.getPrototypeOf(value) !== Array.prototype) throw new TypeError("invalid");
    if (Reflect.ownKeys(value).length !== value.length + 1) throw new TypeError("invalid");
    const copy: JsonValue[] = [];
    for (let i = 0; i < value.length; i++) {
      const descriptor = Object.getOwnPropertyDescriptor(value, String(i));
      if (!descriptor || !descriptor.enumerable || !("value" in descriptor)) throw new TypeError("invalid");
      copy.push(safeJson(descriptor.value, depth + 1, budget));
    }
    return copy;
  }
  if (!isPlainRecord(value)) throw new TypeError("invalid");
  const copy: { [key: string]: JsonValue } = Object.create(null) as { [key: string]: JsonValue };
  for (const ownKey of Reflect.ownKeys(value)) {
    if (typeof ownKey !== "string") throw new TypeError("invalid");
    const key = ownKey;
    if (/^(?:api[-_]?key|authorization|auth|credential|credentials|access[-_]?token|refresh[-_]?token|bridge[-_]?token|pair(?:ing)?[-_]?code|capability(?:[-_]?token)?|client[-_]?secret|private[-_]?key|bearer|password|secret)$/i.test(key)) throw new TypeError("invalid");
    boundedString(key, budget);
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor || !descriptor.enumerable || !("value" in descriptor)) throw new TypeError("invalid");
    copy[key] = safeJson(descriptor.value, depth + 1, budget);
  }
  return copy;
}

function normalizeRecord(value: unknown, budget: JsonBudget): ContextRecord {
  if (!isPlainRecord(value)) throw new TypeError("invalid");
  const kind = dataValue(value, "kind");
  const c = (key: string): unknown => dataValue(value, key);
  const text = (key: string): string => {
    const found = c(key);
    return boundedString(found, budget);
  };
  const id = (key: string): string => {
    const found = text(key);
    if (found.length === 0) throw new TypeError("invalid");
    return found;
  };
  const index = (): number => {
    const found = c("contentIndex");
    if (typeof found !== "number" || !Number.isSafeInteger(found) || found < 0) throw new TypeError("invalid");
    return found;
  };
  if (kind === "system") {
    if (!hasOnlyKeys(value, ["class", "kind", "sourceEntryId", "contentIndex", "text"]) || c("class") !== "system-instructions" || c("sourceEntryId") !== null) throw new TypeError("invalid");
    return { class: "system-instructions", kind, sourceEntryId: null, contentIndex: index(), text: text("text") };
  }
  if (kind === "message") {
    const role = c("role");
    if (!hasOnlyKeys(value, ["class", "kind", "sourceEntryId", "contentIndex", "role", "text"]) || c("class") !== "conversation-messages" || (role !== "user" && role !== "assistant")) throw new TypeError("invalid");
    return { class: "conversation-messages", kind, sourceEntryId: id("sourceEntryId"), contentIndex: index(), role, text: text("text") };
  }
  if (kind === "tool-call") {
    if (!hasOnlyKeys(value, ["class", "kind", "sourceEntryId", "contentIndex", "callId", "name", "arguments"]) || c("class") !== "conversation-messages") throw new TypeError("invalid");
    return { class: "conversation-messages", kind, sourceEntryId: id("sourceEntryId"), contentIndex: index(), callId: id("callId"), name: id("name"), arguments: safeJson(c("arguments"), 0, budget) };
  }
  if (kind === "tool-result") {
    const isError = c("isError");
    if (!hasOnlyKeys(value, ["class", "kind", "sourceEntryId", "contentIndex", "callId", "name", "isError", "text"]) || c("class") !== "conversation-messages" || typeof isError !== "boolean") throw new TypeError("invalid");
    return { class: "conversation-messages", kind, sourceEntryId: id("sourceEntryId"), contentIndex: index(), callId: id("callId"), name: id("name"), isError, text: text("text") };
  }
  if (kind === "tool-definition") {
    const exposure = c("exposure");
    if (!hasOnlyKeys(value, ["class", "kind", "name", "description", "exposure", "parameters"]) || c("class") !== "tool-definitions" || typeof exposure !== "string" || !toolExposures.includes(exposure as ToolExposure)) throw new TypeError("invalid");
    return { class: "tool-definitions", kind, name: id("name"), description: text("description"), exposure: exposure as ToolExposure, parameters: safeJson(c("parameters"), 0, budget) };
  }
  if (kind === "summary") {
    if (!hasOnlyKeys(value, ["class", "kind", "sourceEntryId", "contentIndex", "firstKeptEntryId", "text"]) || c("class") !== "compaction-summaries") throw new TypeError("invalid");
    return { class: "compaction-summaries", kind, sourceEntryId: id("sourceEntryId"), contentIndex: index(), firstKeptEntryId: id("firstKeptEntryId"), text: text("text") };
  }
  if (kind === "generation") {
    const maxOutputTokens = c("maxOutputTokens");
    if (!hasOnlyKeys(value, ["class", "kind", "provider", "modelId", "thinkingLevel", "maxOutputTokens"]) || c("class") !== "generation-metadata" || typeof maxOutputTokens !== "number" || !Number.isSafeInteger(maxOutputTokens) || maxOutputTokens <= 0) throw new TypeError("invalid");
    return { class: "generation-metadata", kind, provider: text("provider"), modelId: text("modelId"), thinkingLevel: text("thinkingLevel"), maxOutputTokens: maxOutputTokens as number };
  }
  throw new TypeError("invalid");
}

function recordClass(value: unknown): ContextClass | null {
  if (!isPlainRecord(value)) return null;
  const candidate = dataValue(value, "class");
  return typeof candidate === "string" && contextClasses.includes(candidate as ContextClass) ? candidate as ContextClass : null;
}

export function serializeForCallerValidatedGrant(input: ContextEnvelopeRequest): ContextEnvelopeResult {
  if (!isPlainRecord(input) || !hasOnlyKeys(input, ["currentBinding", "grant", "expectedConsentVersion", "requestedClasses", "nowMs", "payload"])) return { status: "not-authorized", reason: "missing-grant" };
  const current = dataValue(input, "currentBinding");
  const grant = dataValue(input, "grant");
  const expectedConsentVersion = dataValue(input, "expectedConsentVersion");
  const requested = classList(dataValue(input, "requestedClasses"));
  const nowMs = dataValue(input, "nowMs");
  if (!validBinding(current) || !requested || !nonEmptyString(expectedConsentVersion) || typeof nowMs !== "number" || !Number.isFinite(nowMs)) return { status: "not-authorized", reason: "missing-grant" };
  const currentSnapshot: ContextBinding = {
    destinationId: current.destinationId,
    pairingId: current.pairingId,
    sessionId: current.sessionId,
    pairEpoch: current.pairEpoch,
    sourceLeafId: current.sourceLeafId,
    sourceSequence: current.sourceSequence,
    adapterInterfaceRevision: current.adapterInterfaceRevision,
  };
  const checked = validGrant(grant, nowMs as number, currentSnapshot);
  if (checked.status === "invalid") {
    if (checked.reason === "binding-mismatch") return { status: "stale", reason: checked.reason };
    return { status: "not-authorized", reason: checked.reason };
  }
  if (checked.consentVersion !== expectedConsentVersion) return { status: "not-authorized", reason: "scope-mismatch" };
  if (requested.some((item) => !checked.classes.includes(item))) return { status: "not-authorized", reason: "scope-mismatch" };

  const payload = dataValue(input, "payload");
  if (!isPlainRecord(payload) || !hasOnlyKeys(payload, ["applicability", "applicableClasses", "records"])) return { status: "incomplete", reason: "invalid-payload" };
  const coverage = dataValue(payload, "applicability");
  if (coverage === "unknown") return { status: "incomplete", reason: "unknown-applicability" };
  if (coverage !== "complete") return { status: "incomplete", reason: "unsupported-applicable-content" };
  const applicable = classList(dataValue(payload, "applicableClasses"));
  if (!applicable || applicable.some((item) => !requested.includes(item))) return { status: "incomplete", reason: "unsupported-applicable-content" };
  const recordsValue = dataValue(payload, "records");
  if (!Array.isArray(recordsValue) || recordsValue.length > CONTEXT_ENVELOPE_LIMITS.maxRecords || Object.getPrototypeOf(recordsValue) !== Array.prototype || Reflect.ownKeys(recordsValue).length !== recordsValue.length + 1) return { status: "incomplete", reason: "limit-exceeded" };

  try {
    const budget: JsonBudget = { nodes: 0, stringBytes: 0 };
    const records: ContextRecord[] = [];
    const represented: ContextClass[] = [];
    const sourceSlots = new Set<string>();
    const toolDefinitions = new Set<string>();
    const pendingToolCalls = new Map<string, string>();
    for (let i = 0; i < recordsValue.length; i++) {
      const descriptor = Object.getOwnPropertyDescriptor(recordsValue, String(i));
      if (!descriptor || !descriptor.enumerable || !("value" in descriptor)) throw new TypeError("invalid");
      const rawRecordClass = recordClass(descriptor.value);
      if (!rawRecordClass) return { status: "incomplete", reason: "unsupported-applicable-content" };
      if (!checked.classes.includes(rawRecordClass) || !requested.includes(rawRecordClass)) return { status: "not-authorized", reason: "scope-mismatch" };
      if (!applicable.includes(rawRecordClass)) return { status: "incomplete", reason: "unsupported-applicable-content" };
      const record = normalizeRecord(descriptor.value, budget);
      if ("contentIndex" in record) {
        const source = record.sourceEntryId === null ? "system-context" : `entry:${record.sourceEntryId}`;
        const slot = `${source}:${record.contentIndex}`;
        if (sourceSlots.has(slot)) return { status: "incomplete", reason: "invalid-payload" };
        sourceSlots.add(slot);
      }
      if (record.kind === "tool-definition") {
        if (toolDefinitions.has(record.name)) return { status: "incomplete", reason: "invalid-payload" };
        toolDefinitions.add(record.name);
      }
      if (record.kind === "tool-call") {
        if (pendingToolCalls.has(record.callId)) return { status: "incomplete", reason: "invalid-payload" };
        pendingToolCalls.set(record.callId, record.name);
      }
      if (record.kind === "tool-result") {
        if (pendingToolCalls.get(record.callId) !== record.name) return { status: "incomplete", reason: "invalid-payload" };
        pendingToolCalls.delete(record.callId);
      }
      records.push(record);
      if (!represented.includes(record.class)) represented.push(record.class);
    }
    if (pendingToolCalls.size > 0) return { status: "incomplete", reason: "invalid-payload" };
    if (applicable.some((item) => !represented.includes(item))) return { status: "incomplete", reason: "unsupported-applicable-content" };
    const envelope = {
      version: CONTEXT_ENVELOPE_VERSION,
      consentVersion: checked.consentVersion,
      binding: currentSnapshot,
      scopeAccounted: true,
      applicableContextCoverage: "caller-asserted-complete",
      targetGenerationReadiness: "not-established-by-codec",
      applicableClasses: applicable,
      records,
    };
    const json = JSON.stringify(envelope);
    const byteLength = utf8.encode(json).byteLength;
    if (byteLength > CONTEXT_ENVELOPE_LIMITS.maxBytes) return { status: "incomplete", reason: "limit-exceeded" };
    return { status: "serialized", json, byteLength, scopeAccounted: true, applicableContextCoverage: "caller-asserted-complete", targetGenerationReadiness: "not-established-by-codec" };
  } catch (error) {
    return { status: "incomplete", reason: error instanceof RangeError ? "limit-exceeded" : "invalid-payload" };
  }
}
