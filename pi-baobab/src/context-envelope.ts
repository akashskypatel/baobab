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

export interface ScopeProjectionRequest {
  currentBinding: ContextBinding;
  grant: CallerValidatedGrant;
  expectedConsentVersion: string;
  requestedClasses: readonly ContextClass[];
  accessScope: "public-session-projection-configured-tools-current-system-prompt-v4";
  sourceSequenceKind: "extension-local-capture-ordinal";
  nowMs: number;
  projection: unknown;
  toolInventory: { configuredTools: unknown; activeNames: unknown };
  currentSystemPrompt: unknown;
}

export interface ScopeProjectionToolDefinition {
  name: string;
  description: string;
  exposure: ToolExposure;
  parameters: JsonValue;
  promptGuidelines: string[];
}

export type ContextEnvelopeResult =
  | { status: "not-authorized"; reason: "missing-grant" | "revoked" | "expired" | "scope-mismatch" }
  | { status: "stale"; reason: "binding-mismatch" }
  | { status: "incomplete"; reason: "unknown-applicability" | "unsupported-applicable-content" | "invalid-payload" | "limit-exceeded" }
  | { status: "serialized"; json: string; byteLength: number; scopeAccounted: true; applicableContextCoverage: "caller-asserted-complete"; targetGenerationReadiness: "not-established-by-codec" };

type ProjectionEntryType = "message" | "thinking_level_change" | "model_change" | "usage" | "compaction" | "branch_summary" | "custom" | "custom_message" | "context_edit" | "label" | "session_info";
type ProjectionRole = "system" | "user" | "assistant" | "toolResult" | "branchSummary" | "compactionSummary";

export type ScopeProjectionBlock =
  | { kind: "text"; contentBlockIndex: number | null; text: string }
  | { kind: "tool-call"; contentBlockIndex: number; callId: string; name: string; arguments: JsonValue };

interface ScopeProjectionMessageBase {
  sourceEntryId: string;
  sourceEntryType: ProjectionEntryType;
  projectionEntryIndex: number;
  projectedMessageIndex: number;
}

export type ScopeProjectionMessage = ScopeProjectionMessageBase & (
  | { role: "system" | "user" | "assistant" | "toolResult"; content: ScopeProjectionBlock[]; toolCallId?: string; toolName?: string; isError?: boolean }
  | { role: "branchSummary"; summary: string; fromId: string | null; timestamp: number }
  | { role: "compactionSummary"; summary: string; tokensBefore: number; timestamp: number }
);

export type ScopeProjectionResult =
  | { status: "not-authorized"; reason: "missing-grant" | "revoked" | "expired" | "scope-mismatch" }
  | { status: "stale"; reason: "binding-mismatch" }
  | { status: "incomplete"; reason: "unknown-applicability" | "unsupported-applicable-content" | "invalid-payload" | "limit-exceeded" }
  | { status: "scope-projection-serialized"; json: string; byteLength: number; projectionEntryCount: number; projectedMessageCount: number; contentBlockCount: number; activeToolDefinitionCount: number; scopeCoverage: "normalized-public-message-projection-plus-active-tool-inventory-plus-current-system-prompt"; toolInventoryCoverage: "normalized-active-definitions-from-full-configured-inventory"; currentSystemPromptSource: "ExtensionContext.getSystemPrompt-current-effective"; sourceSequenceKind: "extension-local-capture-ordinal"; applicableContextCoverage: "unknown"; providerToolDeclarationsCoverage: "unknown"; providerSystemPromptCoverage: "unknown"; targetGenerationReadiness: "not-established-by-codec" };

export const CONTEXT_ENVELOPE_VERSION = 1;
export const CONTEXT_ENVELOPE_LIMITS = Object.freeze({ maxBytes: 512 * 1024, maxRecords: 200, maxDepth: 16, maxNodes: 4096 });
export const SCOPE_PROJECTION_CONSENT_VERSION = "session-projection-tools-system-prompt-v4";
export const SCOPE_PROJECTION_ACCESS_SCOPE = "public-session-projection-configured-tools-current-system-prompt-v4";
export const SCOPE_PROJECTION_DESTINATION_ID = "baobab-context-envelope-memory";

type PlainRecord = Record<string, unknown>;
type ToolExposure = "direct" | "model-only" | "codemode" | "deferred" | "hidden";
type JsonBudget = { nodes: number; stringBytes: number };
const utf8 = new TextEncoder();

function isPlainRecord(value: unknown): value is PlainRecord {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function ownArrayLength(value: unknown): number | null {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) return null;
  const descriptor = Object.getOwnPropertyDescriptor(value, "length");
  if (!descriptor || !("value" in descriptor) || !Number.isSafeInteger(descriptor.value) || descriptor.value < 0 ||
      descriptor.value > CONTEXT_ENVELOPE_LIMITS.maxRecords || Reflect.ownKeys(value).length !== descriptor.value + 1) return null;
  return descriptor.value;
}

function normalizeToolSchemaData(value: unknown, budget: JsonBudget, depth: number): JsonValue {
  if (depth > CONTEXT_ENVELOPE_LIMITS.maxDepth) throw new RangeError("limit");
  if (value === null || typeof value === "string" || typeof value === "boolean" || typeof value === "number") {
    return safeJson(value, depth, budget);
  }
  const arrayLength = ownArrayLength(value);
  if (arrayLength !== null) {
    budget.nodes++;
    if (budget.nodes > CONTEXT_ENVELOPE_LIMITS.maxNodes) throw new RangeError("limit");
    const array: JsonValue[] = [];
    for (let index = 0; index < arrayLength; index++) {
      const descriptor = Object.getOwnPropertyDescriptor(value as unknown[], String(index));
      if (!descriptor || !descriptor.enumerable || !("value" in descriptor)) throw new TypeError("invalid");
      array.push(normalizeToolSchemaData(descriptor.value, budget, depth + 1));
    }
    return array;
  }
  if (!isPlainRecord(value)) throw new TypeError("invalid");
  budget.nodes++;
  if (budget.nodes > CONTEXT_ENVELOPE_LIMITS.maxNodes) throw new RangeError("limit");
  const record: Record<string, JsonValue> = Object.create(null) as Record<string, JsonValue>;
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key !== "string") throw new TypeError("invalid");
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor || !descriptor.enumerable || !("value" in descriptor) ||
        /^(?:api[-_]?key|authorization|auth|credential|credentials|access[-_]?token|refresh[-_]?token|bridge[-_]?token|pair(?:ing)?[-_]?code|capability(?:[-_]?token)?|client[-_]?secret|private[-_]?key|bearer|password|secret)$/i.test(key)) throw new TypeError("invalid");
    record[boundedString(key, budget)] = normalizeToolSchemaData(descriptor.value, budget, depth + 1);
  }
  return record;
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

const contextClasses: readonly ContextClass[] = Object.freeze<ContextClass[]>([
  "system-instructions", "conversation-messages", "tool-definitions",
  "compaction-summaries", "multimodal-content", "generation-metadata",
]);
export const CONTEXT_CLASSES: readonly ContextClass[] = contextClasses;
const toolExposures: readonly ToolExposure[] = ["direct", "model-only", "codemode", "deferred", "hidden"];
const typeBoxSchemaKinds = new Set(["Object", "String", "Number", "Boolean", "Integer", "Array", "Tuple", "Union", "Intersect", "Literal", "Record", "Ref", "This", "Cyclic", "Null", "Any", "Unknown", "Never"]);
const toolSchemaTypes = new Set(["object", "array", "string", "number", "integer", "boolean", "null"]);
const toolSchemaKeywords = new Set([
  "$schema", "$id", "$ref", "$anchor", "$defs", "definitions", "$comment", "title", "description", "default", "deprecated", "readOnly", "writeOnly", "examples", "type", "enum", "const", "multipleOf", "maximum", "exclusiveMaximum", "minimum", "exclusiveMinimum", "maxLength", "minLength", "pattern", "format", "contentEncoding", "contentMediaType", "contentSchema", "maxItems", "minItems", "uniqueItems", "maxContains", "minContains", "items", "prefixItems", "contains", "maxProperties", "minProperties", "required", "properties", "patternProperties", "additionalProperties", "unevaluatedItems", "unevaluatedProperties", "propertyNames", "dependentRequired", "dependentSchemas", "if", "then", "else", "allOf", "anyOf", "oneOf", "not", "nullable"
]);
const toolSchemaMapKeywords = new Set(["properties", "patternProperties", "$defs", "definitions", "dependentSchemas"]);
const toolSchemaListKeywords = new Set(["prefixItems", "allOf", "anyOf", "oneOf"]);
const toolSchemaSingleKeywords = new Set(["items", "contains", "not", "if", "then", "else", "additionalProperties", "unevaluatedItems", "unevaluatedProperties", "propertyNames", "contentSchema"]);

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

function normalizeProjectionContent(value: unknown, budget: JsonBudget): ScopeProjectionBlock[] {
  const addNode = (): void => {
    budget.nodes++;
    if (budget.nodes > CONTEXT_ENVELOPE_LIMITS.maxNodes) throw new RangeError("limit");
  };
  if (typeof value === "string") {
    addNode();
    return [{ kind: "text", contentBlockIndex: null, text: boundedString(value, budget) }];
  }
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype ||
      Reflect.ownKeys(value).length !== value.length + 1) throw new TypeError("invalid");
  addNode();
  const blocks: ScopeProjectionBlock[] = [];
  for (let i = 0; i < value.length; i++) {
    const itemDescriptor = Object.getOwnPropertyDescriptor(value, String(i));
    if (!itemDescriptor || !itemDescriptor.enumerable || !("value" in itemDescriptor)) throw new TypeError("invalid");
    const item = itemDescriptor.value;
    if (!isPlainRecord(item)) throw new TypeError("invalid");
    addNode();
    const type = dataValue(item, "type");
    if (type === "text") {
      if (!hasOnlyKeys(item, ["type", "text"])) throw new TypeError("invalid");
      const text = dataValue(item, "text");
      if (typeof text !== "string") throw new TypeError("invalid");
      blocks.push({ kind: "text", contentBlockIndex: i, text: boundedString(text, budget) });
    } else if (type === "toolCall") {
      if (!hasOnlyKeys(item, ["type", "id", "name", "arguments"])) throw new TypeError("invalid");
      const id = dataValue(item, "id");
      const name = dataValue(item, "name");
      if (!nonEmptyString(id) || !nonEmptyString(name)) throw new TypeError("invalid");
      blocks.push({ kind: "tool-call", contentBlockIndex: i, callId: boundedString(id, budget), name: boundedString(name, budget), arguments: safeJson(dataValue(item, "arguments"), 0, budget) });
    } else {
      throw new TypeError("invalid");
    }
  }
  return blocks;
}

function normalizeToolSchema(value: unknown, budget: JsonBudget, depth = 0, mode: "schema" | "schema-map" | "schema-list" = "schema"): JsonValue {
  if (depth > CONTEXT_ENVELOPE_LIMITS.maxDepth) throw new RangeError("limit");
  if (mode === "schema-list") {
    const listLength = ownArrayLength(value);
    if (listLength === null) throw new TypeError("invalid");
    budget.nodes++;
    if (budget.nodes > CONTEXT_ENVELOPE_LIMITS.maxNodes) throw new RangeError("limit");
    const result: JsonValue[] = [];
    for (let index = 0; index < listLength; index++) {
      const descriptor = Object.getOwnPropertyDescriptor(value as unknown[], String(index));
      if (!descriptor || !descriptor.enumerable || !("value" in descriptor)) throw new TypeError("invalid");
      result.push(normalizeToolSchema(descriptor.value, budget, depth + 1));
    }
    return result;
  }
  if (!isPlainRecord(value)) throw new TypeError("invalid");
  budget.nodes++;
  if (budget.nodes > CONTEXT_ENVELOPE_LIMITS.maxNodes) throw new RangeError("limit");
  const result: Record<string, JsonValue> = Object.create(null) as Record<string, JsonValue>;
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key !== "string") throw new TypeError("invalid");
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor || !("value" in descriptor)) throw new TypeError("invalid");
    if (mode === "schema-map") {
      if (!descriptor.enumerable || /^(?:api[-_]?key|authorization|auth|credential|credentials|access[-_]?token|refresh[-_]?token|bridge[-_]?token|pair(?:ing)?[-_]?code|capability(?:[-_]?token)?|client[-_]?secret|private[-_]?key|bearer|password|secret)$/i.test(key)) throw new TypeError("invalid");
      result[boundedString(key, budget)] = normalizeToolSchema(descriptor.value, budget, depth + 1);
      continue;
    }
    if (key === "~kind") {
      if (descriptor.enumerable || typeof descriptor.value !== "string" || !typeBoxSchemaKinds.has(descriptor.value)) throw new TypeError("invalid");
      continue;
    }
    if (key === "~optional" || key === "~readonly") {
      if (descriptor.enumerable || descriptor.value !== true) throw new TypeError("invalid");
      continue;
    }
    if (!descriptor.enumerable) throw new TypeError("invalid");
    if (!toolSchemaKeywords.has(key)) throw new TypeError("invalid");
    if (key === "type") {
      const normalizedType = normalizeToolSchemaData(descriptor.value, budget, depth + 1);
      const typeCount = Array.isArray(normalizedType) ? normalizedType.length : 1;
      if (typeCount === 0) throw new TypeError("invalid");
      for (let index = 0; index < typeCount; index++) {
        const type = Array.isArray(normalizedType) ? normalizedType[index] : normalizedType;
        if (typeof type !== "string" || !toolSchemaTypes.has(type)) throw new TypeError("invalid");
      }
      result[boundedString(key, budget)] = normalizedType;
      continue;
    }
    if (toolSchemaMapKeywords.has(key)) result[boundedString(key, budget)] = normalizeToolSchema(descriptor.value, budget, depth + 1, "schema-map");
    else if (toolSchemaListKeywords.has(key)) result[boundedString(key, budget)] = normalizeToolSchema(descriptor.value, budget, depth + 1, "schema-list");
    else if (toolSchemaSingleKeywords.has(key) && typeof descriptor.value !== "boolean") result[boundedString(key, budget)] = normalizeToolSchema(descriptor.value, budget, depth + 1);
    else result[boundedString(key, budget)] = normalizeToolSchemaData(descriptor.value, budget, depth + 1);
  }
  return result;
}

function projectionRole(value: unknown): value is ProjectionRole {
  return value === "system" || value === "user" || value === "assistant" || value === "toolResult" ||
    value === "branchSummary" || value === "compactionSummary";
}

function projectionEntryType(value: unknown): value is ProjectionEntryType {
  return value === "message" || value === "thinking_level_change" || value === "model_change" || value === "usage" ||
    value === "compaction" || value === "branch_summary" || value === "custom" || value === "custom_message" ||
    value === "context_edit" || value === "label" || value === "session_info";
}

function normalizeProjectedMessage(
  value: unknown,
  sourceEntryId: string,
  sourceEntryType: ProjectionEntryType,
  projectionEntryIndex: number,
  projectedMessageIndex: number,
  budget: JsonBudget,
): ScopeProjectionMessage {
  if (!isPlainRecord(value)) throw new TypeError("invalid");
  budget.nodes++;
  if (budget.nodes > CONTEXT_ENVELOPE_LIMITS.maxNodes) throw new RangeError("limit");
  const role = dataValue(value, "role");
  if (!projectionRole(role)) throw new TypeError("invalid");
  if (role === "branchSummary") {
    const summary = dataValue(value, "summary");
    const fromId = dataValue(value, "fromId");
    const timestamp = dataValue(value, "timestamp");
    if (typeof summary !== "string" || (fromId !== null && !nonEmptyString(fromId)) || typeof timestamp !== "number" || !Number.isFinite(timestamp)) throw new TypeError("invalid");
    return { sourceEntryId, sourceEntryType, projectionEntryIndex, projectedMessageIndex, role,
      summary: boundedString(summary, budget), fromId: fromId === null ? null : boundedString(fromId, budget), timestamp };
  }
  if (role === "compactionSummary") {
    const summary = dataValue(value, "summary");
    const tokensBefore = dataValue(value, "tokensBefore");
    const timestamp = dataValue(value, "timestamp");
    if (typeof summary !== "string" || typeof tokensBefore !== "number" || !Number.isSafeInteger(tokensBefore) || tokensBefore < 0 ||
        typeof timestamp !== "number" || !Number.isFinite(timestamp)) throw new TypeError("invalid");
    return { sourceEntryId, sourceEntryType, projectionEntryIndex, projectedMessageIndex, role,
      summary: boundedString(summary, budget), tokensBefore, timestamp };
  }
  const content = normalizeProjectionContent(dataValue(value, "content"), budget);
  if (role !== "assistant" && content.some((block) => block.kind === "tool-call")) throw new TypeError("invalid");
  if (role === "toolResult") {
    const toolCallId = dataValue(value, "toolCallId");
    const toolName = dataValue(value, "toolName");
    const isError = dataValue(value, "isError");
    if (!nonEmptyString(toolCallId) || !nonEmptyString(toolName) || typeof isError !== "boolean") throw new TypeError("invalid");
    return { sourceEntryId, sourceEntryType, projectionEntryIndex, projectedMessageIndex, role, content,
      toolCallId: boundedString(toolCallId, budget), toolName: boundedString(toolName, budget), isError };
  }
  return { sourceEntryId, sourceEntryType, projectionEntryIndex, projectedMessageIndex, role, content };
}

function normalizeActiveToolInventory(value: unknown, budget: JsonBudget): ScopeProjectionToolDefinition[] {
  if (!isPlainRecord(value) || !hasOnlyKeys(value, ["configuredTools", "activeNames"])) throw new TypeError("invalid");
  const configuredTools = dataValue(value, "configuredTools");
  const activeNames = dataValue(value, "activeNames");
  const validArray = (items: unknown): items is unknown[] => Array.isArray(items) &&
    Object.getPrototypeOf(items) === Array.prototype && Reflect.ownKeys(items).length === items.length + 1 &&
    items.length <= CONTEXT_ENVELOPE_LIMITS.maxRecords;
  if (!validArray(configuredTools) || !validArray(activeNames)) throw new TypeError("invalid");

  const configuredByName = new Map<string, PlainRecord>();
  for (let i = 0; i < configuredTools.length; i++) {
    const itemDescriptor = Object.getOwnPropertyDescriptor(configuredTools, String(i));
    if (!itemDescriptor || !itemDescriptor.enumerable || !("value" in itemDescriptor) || !isPlainRecord(itemDescriptor.value)) throw new TypeError("invalid");
    const name = dataValue(itemDescriptor.value, "name");
    if (!nonEmptyString(name) || configuredByName.has(name)) throw new TypeError("invalid");
    budget.nodes++;
    if (budget.nodes > CONTEXT_ENVELOPE_LIMITS.maxNodes) throw new RangeError("limit");
    configuredByName.set(boundedString(name, budget), itemDescriptor.value);
  }

  const definitions: ScopeProjectionToolDefinition[] = [];
  const activeSeen = new Set<string>();
  for (let i = 0; i < activeNames.length; i++) {
    const nameDescriptor = Object.getOwnPropertyDescriptor(activeNames, String(i));
    if (!nameDescriptor || !nameDescriptor.enumerable || !("value" in nameDescriptor) || !nonEmptyString(nameDescriptor.value)) throw new TypeError("invalid");
    const name = nameDescriptor.value;
    if (activeSeen.has(name)) throw new TypeError("invalid");
    activeSeen.add(name);
    const definition = configuredByName.get(name);
    if (!definition) throw new TypeError("invalid");
    const description = dataValue(definition, "description");
    const exposure = dataValue(definition, "exposure");
    const parameters = dataValue(definition, "parameters");
    const guidelinesDescriptor = Object.getOwnPropertyDescriptor(definition, "promptGuidelines");
    if (guidelinesDescriptor && (!guidelinesDescriptor.enumerable || !("value" in guidelinesDescriptor))) throw new TypeError("invalid");
    const rawGuidelines = guidelinesDescriptor?.value;
    if (typeof description !== "string" || typeof exposure !== "string" || !toolExposures.includes(exposure as ToolExposure) || exposure === "hidden" ||
        !isPlainRecord(parameters) || (rawGuidelines !== undefined && !validArray(rawGuidelines))) throw new TypeError("invalid");
    const safeParameters = normalizeToolSchema(parameters, budget);
    if (safeParameters === null || Array.isArray(safeParameters) || typeof safeParameters !== "object") throw new TypeError("invalid");
    const promptGuidelines: string[] = [];
    if (rawGuidelines !== undefined) {
      for (let guidelineIndex = 0; guidelineIndex < rawGuidelines.length; guidelineIndex++) {
        const guidelineDescriptor = Object.getOwnPropertyDescriptor(rawGuidelines, String(guidelineIndex));
        if (!guidelineDescriptor || !guidelineDescriptor.enumerable || !("value" in guidelineDescriptor) || typeof guidelineDescriptor.value !== "string") throw new TypeError("invalid");
        promptGuidelines.push(boundedString(guidelineDescriptor.value, budget));
      }
    }
    definitions.push({
      name: boundedString(name, budget),
      description: boundedString(description, budget),
      exposure: exposure as ToolExposure,
      parameters: safeParameters,
      promptGuidelines,
    });
  }
  return definitions;
}

export function serializeScopeProjectionForCallerValidatedGrant(input: ScopeProjectionRequest): ScopeProjectionResult {
  if (!isPlainRecord(input) || !hasOnlyKeys(input, ["currentBinding", "grant", "expectedConsentVersion", "requestedClasses", "accessScope", "sourceSequenceKind", "nowMs", "projection", "toolInventory", "currentSystemPrompt"])) {
    return { status: "not-authorized", reason: "missing-grant" };
  }
  const current = dataValue(input, "currentBinding");
  const grant = dataValue(input, "grant");
  const expectedConsentVersion = dataValue(input, "expectedConsentVersion");
  const requested = classList(dataValue(input, "requestedClasses"));
  const nowMs = dataValue(input, "nowMs");
  if (!validBinding(current) || !requested || !nonEmptyString(expectedConsentVersion) || typeof nowMs !== "number" || !Number.isFinite(nowMs)) {
    return { status: "not-authorized", reason: "missing-grant" };
  }
  if (dataValue(input, "accessScope") !== SCOPE_PROJECTION_ACCESS_SCOPE ||
      dataValue(input, "sourceSequenceKind") !== "extension-local-capture-ordinal" ||
      expectedConsentVersion !== SCOPE_PROJECTION_CONSENT_VERSION ||
      contextClasses.some((item) => !requested.includes(item)) || requested.length !== contextClasses.length) {
    return { status: "not-authorized", reason: "scope-mismatch" };
  }
  const currentSnapshot: ContextBinding = {
    destinationId: current.destinationId,
    pairingId: current.pairingId,
    sessionId: current.sessionId,
    pairEpoch: current.pairEpoch,
    sourceLeafId: current.sourceLeafId,
    sourceSequence: current.sourceSequence,
    adapterInterfaceRevision: current.adapterInterfaceRevision,
  };
  const checked = validGrant(grant, nowMs, currentSnapshot);
  if (checked.status === "invalid") {
    if (checked.reason === "binding-mismatch") return { status: "stale", reason: checked.reason };
    return { status: "not-authorized", reason: checked.reason };
  }
  if (checked.consentVersion !== expectedConsentVersion || contextClasses.some((item) => !checked.classes.includes(item))) {
    return { status: "not-authorized", reason: "scope-mismatch" };
  }

  try {
    const budget: JsonBudget = { nodes: 0, stringBytes: 0 };
    const projection = dataValue(input, "projection");
    const toolDefinitions = normalizeActiveToolInventory(dataValue(input, "toolInventory"), budget);
    const currentSystemPromptValue = dataValue(input, "currentSystemPrompt");
    if (typeof currentSystemPromptValue !== "string") return { status: "incomplete", reason: "invalid-payload" };
    const currentEffectiveSystemPrompt = boundedString(currentSystemPromptValue, budget);
    if (!isPlainRecord(projection)) return { status: "incomplete", reason: "invalid-payload" };
    const rawEntries = dataValue(projection, "entries");
    const rawProjectionMessages = dataValue(projection, "messages");
    const rawThinkingLevel = dataValue(projection, "thinkingLevel");
    const rawModel = dataValue(projection, "model");
    if (!Array.isArray(rawEntries) || Object.getPrototypeOf(rawEntries) !== Array.prototype ||
        Reflect.ownKeys(rawEntries).length !== rawEntries.length + 1 || rawEntries.length > CONTEXT_ENVELOPE_LIMITS.maxRecords ||
        !Array.isArray(rawProjectionMessages) || Object.getPrototypeOf(rawProjectionMessages) !== Array.prototype ||
        Reflect.ownKeys(rawProjectionMessages).length !== rawProjectionMessages.length + 1 ||
        rawProjectionMessages.length > CONTEXT_ENVELOPE_LIMITS.maxRecords || typeof rawThinkingLevel !== "string") {
      return { status: "incomplete", reason: "limit-exceeded" };
    }

    const messages: ScopeProjectionMessage[] = [];
    const sourceIds = new Set<string>();
    const pendingCalls = new Map<string, string>();
    let projectedMessageCount = 0;
    let contentBlockCount = 0;
    for (let entryIndex = 0; entryIndex < rawEntries.length; entryIndex++) {
      const entryDescriptor = Object.getOwnPropertyDescriptor(rawEntries, String(entryIndex));
      if (!entryDescriptor || !entryDescriptor.enumerable || !("value" in entryDescriptor) || !isPlainRecord(entryDescriptor.value)) throw new TypeError("invalid");
      const projectedEntry = entryDescriptor.value;
      const sourceEntry = dataValue(projectedEntry, "sourceEntry");
      const rawMessages = dataValue(projectedEntry, "messages");
      if (!isPlainRecord(sourceEntry) || !Array.isArray(rawMessages) || Object.getPrototypeOf(rawMessages) !== Array.prototype ||
          Reflect.ownKeys(rawMessages).length !== rawMessages.length + 1 || !projectionEntryType(dataValue(sourceEntry, "type"))) throw new TypeError("invalid");
      const rawSourceEntryId = dataValue(sourceEntry, "id");
      if (!nonEmptyString(rawSourceEntryId)) throw new TypeError("invalid");
      const sourceEntryId = boundedString(rawSourceEntryId, budget);
      if (sourceIds.has(sourceEntryId)) throw new TypeError("invalid");
      sourceIds.add(sourceEntryId);
      const sourceEntryType = dataValue(sourceEntry, "type") as ProjectionEntryType;
      if (projectedMessageCount + rawMessages.length > CONTEXT_ENVELOPE_LIMITS.maxRecords) throw new RangeError("limit");
      for (let entryMessageIndex = 0; entryMessageIndex < rawMessages.length; entryMessageIndex++) {
        const messageDescriptor = Object.getOwnPropertyDescriptor(rawMessages, String(entryMessageIndex));
        if (!messageDescriptor || !messageDescriptor.enumerable || !("value" in messageDescriptor)) throw new TypeError("invalid");
        const projectionMessageDescriptor = Object.getOwnPropertyDescriptor(rawProjectionMessages, String(projectedMessageCount));
        if (!projectionMessageDescriptor || !projectionMessageDescriptor.enumerable || !("value" in projectionMessageDescriptor) ||
            projectionMessageDescriptor.value !== messageDescriptor.value) throw new TypeError("invalid");
        const message = normalizeProjectedMessage(messageDescriptor.value, sourceEntryId, sourceEntryType, entryIndex,
          projectedMessageCount, budget);
        if ("content" in message) {
          for (const block of message.content) {
            if (block.kind !== "tool-call") continue;
            if (pendingCalls.has(block.callId)) throw new TypeError("invalid");
            pendingCalls.set(block.callId, block.name);
          }
        }
        if (message.role === "toolResult") {
          const expectedName = pendingCalls.get(message.toolCallId!);
          if (expectedName !== message.toolName) throw new TypeError("invalid");
          pendingCalls.delete(message.toolCallId!);
        }
        if ("content" in message) contentBlockCount += message.content.length;
        messages.push(message);
        projectedMessageCount++;
      }
    }
    if (pendingCalls.size > 0 || projectedMessageCount !== rawProjectionMessages.length) throw new TypeError("invalid");
    if (rawEntries.length + projectedMessageCount + toolDefinitions.length > CONTEXT_ENVELOPE_LIMITS.maxRecords) return { status: "incomplete", reason: "limit-exceeded" };

    let sessionModel: { provider: string; modelId: string } | null = null;
    if (rawModel !== null) {
      if (!isPlainRecord(rawModel)) throw new TypeError("invalid");
      const provider = dataValue(rawModel, "provider");
      const modelId = dataValue(rawModel, "modelId");
      if (!nonEmptyString(provider) || !nonEmptyString(modelId)) throw new TypeError("invalid");
      sessionModel = { provider: boundedString(provider, budget), modelId: boundedString(modelId, budget) };
    }
    const projectionEnvelope = {
      kind: "scope-projection",
      version: 3,
      consentVersion: checked.consentVersion,
      accessScope: SCOPE_PROJECTION_ACCESS_SCOPE,
      destinationId: currentSnapshot.destinationId,
      binding: currentSnapshot,
      sourceSequenceKind: "extension-local-capture-ordinal",
      scopeCoverage: "normalized-public-message-projection-plus-active-tool-inventory-plus-current-system-prompt",
      toolInventoryCoverage: "normalized-active-definitions-from-full-configured-inventory",
      currentEffectiveSystemPromptSource: "ExtensionContext.getSystemPrompt-current-effective",
      applicableContextCoverage: "unknown",
      providerToolDeclarationsCoverage: "unknown",
      providerSystemPromptCoverage: "unknown",
      targetGenerationReadiness: "not-established-by-codec",
      sessionProjectionMetadata: { thinkingLevel: boundedString(rawThinkingLevel, budget), selectedSessionModel: sessionModel },
      currentEffectiveSystemPrompt,
      messages,
      activeToolDefinitions: toolDefinitions,
    };
    const json = JSON.stringify(projectionEnvelope);
    const byteLength = utf8.encode(json).byteLength;
    if (byteLength > CONTEXT_ENVELOPE_LIMITS.maxBytes) return { status: "incomplete", reason: "limit-exceeded" };
    return { status: "scope-projection-serialized", json, byteLength, projectionEntryCount: rawEntries.length,
      projectedMessageCount, contentBlockCount, activeToolDefinitionCount: toolDefinitions.length, scopeCoverage: "normalized-public-message-projection-plus-active-tool-inventory-plus-current-system-prompt", toolInventoryCoverage: "normalized-active-definitions-from-full-configured-inventory", currentSystemPromptSource: "ExtensionContext.getSystemPrompt-current-effective", sourceSequenceKind: "extension-local-capture-ordinal", applicableContextCoverage: "unknown", providerToolDeclarationsCoverage: "unknown", providerSystemPromptCoverage: "unknown",
      targetGenerationReadiness: "not-established-by-codec" };
  } catch (error) {
    return { status: "incomplete", reason: error instanceof RangeError ? "limit-exceeded" : "invalid-payload" };
  }
}
