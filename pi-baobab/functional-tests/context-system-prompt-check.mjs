import assert from "node:assert/strict";
import { CONTEXT_CLASSES, CONTEXT_ENVELOPE_LIMITS, SCOPE_PROJECTION_ACCESS_SCOPE, SCOPE_PROJECTION_CONSENT_VERSION, SCOPE_PROJECTION_DESTINATION_ID, serializeForCallerValidatedGrant, serializeScopeProjectionForCallerValidatedGrant } from "../src/context-envelope.ts";
import registerBaobabExtension from "../src/extension.ts";

let assertions = 0;
function eq(actual, expected, failureLabel = null) { try { assert.equal(actual, expected); } catch { if (failureLabel) throw new Error(failureLabel); throw new Error("assertion_failed"); } assertions++; }
function ok(value) { assert.ok(value); assertions++; }
function includes(value, part) { assert.ok(value.includes(part)); assertions++; }
function excludes(value, part) { assert.ok(!value.includes(part)); assertions++; }
function fixture(text = "approved synthetic text") {
  const compact = { role: "system", content: "stored compaction system text" };
  const summary = { role: "compactionSummary", summary: text, tokensBefore: 17, timestamp: 1234 };
  const branchSummary = { role: "branchSummary", summary: "branch summary", fromId: "entry-old", timestamp: 1235 };
  const call = { role: "assistant", content: [{ type: "toolCall", id: "reused-call-id", name: "synthetic-tool", arguments: { path: "fixture" } }] };
  const result = { role: "toolResult", toolCallId: "reused-call-id", toolName: "synthetic-tool", isError: false, content: "synthetic result" };
  const callAgain = { role: "assistant", content: [{ type: "toolCall", id: "reused-call-id", name: "synthetic-tool", arguments: {} }] };
  const resultAgain = { role: "toolResult", toolCallId: "reused-call-id", toolName: "synthetic-tool", isError: false, content: "second result" };
  const entries = [
    { sourceEntry: { id: "entry-user", type: "message", message: "not copied" }, messages: [{ role: "user", content: [{ type: "text", text: "first text" }, { type: "text", text }] }] },
    { sourceEntry: { id: "entry-compaction", type: "compaction", summary: "not copied" }, messages: [compact, summary] },
    { sourceEntry: { id: "entry-branch-summary", type: "branch_summary" }, messages: [branchSummary] },
    { sourceEntry: { id: "entry-call", type: "message" }, messages: [call] },
    { sourceEntry: { id: "entry-result", type: "message" }, messages: [result] },
    { sourceEntry: { id: "entry-call-2", type: "message" }, messages: [callAgain] },
    { sourceEntry: { id: "entry-result-2", type: "message" }, messages: [resultAgain] },
  ];
  return { entries, messages: entries.flatMap((entry) => entry.messages), thinkingLevel: "off", model: { provider: "synthetic", modelId: "fixture-model" }, text };
}
const binding = { destinationId: SCOPE_PROJECTION_DESTINATION_ID, pairingId: "pair-fixture", sessionId: "session-fixture", pairEpoch: "epoch-fixture", sourceLeafId: "leaf-fixture", sourceSequence: 4, adapterInterfaceRevision: 1 };
function typeBoxSchema(kind, fields, modifiers = {}) {
  const value = { ...fields };
  Object.defineProperty(value, "~kind", { value: kind, enumerable: false, configurable: true });
  if (modifiers.optional) Object.defineProperty(value, "~optional", { value: true, enumerable: false, configurable: true });
  if (modifiers.readonly) Object.defineProperty(value, "~readonly", { value: true, enumerable: false, configurable: true });
  return value;
}
function readToolTypeBoxSchema() {
  const properties = {
    path: typeBoxSchema("String", { type: "string", description: "Path to the synthetic fixture" }),
    offset: typeBoxSchema("Number", { type: "number", description: "Optional line offset" }, { optional: true }),
  };
  for (const propertyName of ["__proto__", "constructor", "prototype"]) {
    Object.defineProperty(properties, propertyName, { value: typeBoxSchema("String", { type: "string" }), enumerable: true, configurable: true });
  }
  return typeBoxSchema("Object", { type: "object", required: ["path"], properties });
}
function inventoryFixture(overrides = {}) {
  return {
    activeNames: ["active-synthetic-tool"],
    configuredTools: [
      { name: "active-synthetic-tool", description: "Synthetic active tool", exposure: "direct", parameters: readToolTypeBoxSchema(), promptGuidelines: ["Synthetic guideline"], sourceInfo: { path: "must-not-be-copied" }, reachesTools: () => "all" },
      { name: "inactive-secret-tool", description: "Inactive secret description", exposure: "hidden", parameters: { type: "object", properties: { token: { type: "string" } } }, sourceInfo: { path: "inactive-source" }, reachesTools: () => "all" },
    ],
    ...overrides,
  };
}
function projectionRequest(projection, overrides = {}) {
  const grant = { consentVersion: SCOPE_PROJECTION_CONSENT_VERSION, allowedClasses: [...CONTEXT_CLASSES], expiresAtMs: 5000, revoked: false, binding: { ...binding } };
  return { currentBinding: binding, grant, expectedConsentVersion: SCOPE_PROJECTION_CONSENT_VERSION, requestedClasses: [...CONTEXT_CLASSES], accessScope: SCOPE_PROJECTION_ACCESS_SCOPE, sourceSequenceKind: "extension-local-capture-ordinal", nowMs: 1000, projection, toolInventory: inventoryFixture(), currentSystemPrompt: "SYNTHETIC_CURRENT_EFFECTIVE_SYSTEM_PROMPT", ...overrides };
}
function deepFreeze(value) {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

let projectionDescriptorReads = 0;
let toolInventoryDescriptorReads = 0;
const trackedProjectionRequest = (request) => new Proxy(request, { getOwnPropertyDescriptor(target, key) { if (key === "projection") projectionDescriptorReads++; if (key === "toolInventory") toolInventoryDescriptorReads++; return Reflect.getOwnPropertyDescriptor(target, key); } });
const validProjection = fixture();
const validRequest = trackedProjectionRequest(projectionRequest(validProjection));
const frozenJson = JSON.stringify(validRequest);
deepFreeze(validRequest);
const positiveDescriptorStart = projectionDescriptorReads;
const positiveToolInventoryDescriptorStart = toolInventoryDescriptorReads;
const valid = serializeScopeProjectionForCallerValidatedGrant(validRequest);
ok(projectionDescriptorReads - positiveDescriptorStart > 0);
ok(toolInventoryDescriptorReads - positiveToolInventoryDescriptorStart > 0);
eq(valid.status, "scope-projection-serialized", "positive_projection_status");
if (valid.status !== "scope-projection-serialized") throw new Error("positive scope projection did not serialize");
eq(valid.sourceSequenceKind, "extension-local-capture-ordinal");
const decoded = JSON.parse(valid.json);
eq(decoded.scopeCoverage, "normalized-public-message-projection-plus-active-tool-inventory-plus-current-system-prompt");
eq(decoded.applicableContextCoverage, "unknown");
eq(decoded.version, 3);
eq(decoded.providerToolDeclarationsCoverage, "unknown");
eq(decoded.currentEffectiveSystemPrompt, "SYNTHETIC_CURRENT_EFFECTIVE_SYSTEM_PROMPT");
eq(decoded.currentEffectiveSystemPromptSource, "ExtensionContext.getSystemPrompt-current-effective");
eq(decoded.providerSystemPromptCoverage, "unknown");
excludes(JSON.stringify(decoded.messages), "SYNTHETIC_CURRENT_EFFECTIVE_SYSTEM_PROMPT");
eq(decoded.toolInventoryCoverage, "normalized-active-definitions-from-full-configured-inventory");
eq(decoded.activeToolDefinitions.length, 1);
eq(decoded.activeToolDefinitions[0].name, "active-synthetic-tool");
eq(decoded.activeToolDefinitions[0].promptGuidelines[0], "Synthetic guideline");
eq(decoded.activeToolDefinitions[0].parameters.properties.path.description, "Path to the synthetic fixture");
eq(decoded.activeToolDefinitions[0].parameters.properties.offset.type, "number");
for (const key of ["__proto__", "constructor", "prototype"]) ok(Object.hasOwn(decoded.activeToolDefinitions[0].parameters.properties, key));
eq(({}).polluted, undefined);
includes(JSON.stringify(decoded.activeToolDefinitions[0].parameters.required), "path");
excludes(JSON.stringify(decoded.activeToolDefinitions[0].parameters.required), "offset");
excludes(JSON.stringify(decoded.activeToolDefinitions[0].parameters), "~kind");
excludes(JSON.stringify(decoded.activeToolDefinitions[0].parameters), "~optional");
eq(valid.activeToolDefinitionCount, 1);
excludes(valid.json, "inactive-secret-tool");
excludes(valid.json, "must-not-be-copied");
excludes(valid.json, "reachesTools");
eq(decoded.targetGenerationReadiness, "not-established-by-codec");
eq(decoded.messages.length, 8);
eq(decoded.messages[1].sourceEntryId, "entry-compaction");
eq(decoded.messages[1].projectionEntryIndex, 1);
eq(decoded.messages[1].projectedMessageIndex, 1);
eq(decoded.messages[2].sourceEntryId, "entry-compaction");
eq(decoded.messages[2].projectedMessageIndex, 2);
eq(decoded.messages[2].role, "compactionSummary");
eq(decoded.messages[2].tokensBefore, 17);
ok(!("contentBlockIndex" in decoded.messages[2]));
eq(decoded.messages[3].role, "branchSummary");
eq(decoded.messages[3].fromId, "entry-old");
eq(decoded.messages[0].content[0].contentBlockIndex, 0);
eq(decoded.messages[0].content[1].contentBlockIndex, 1);
eq(decoded.messages[4].content[0].callId, "reused-call-id");
eq(decoded.messages[5].toolCallId, "reused-call-id");
eq(decoded.messages[6].content[0].callId, "reused-call-id");
eq(decoded.messages[7].toolCallId, "reused-call-id");
eq(decoded.sourceSequenceKind, "extension-local-capture-ordinal");
eq(decoded.binding.sourceSequence, 4);
eq(decoded.kind, "scope-projection");
eq(decoded.sessionProjectionMetadata.selectedSessionModel.modelId, "fixture-model");
eq(JSON.stringify(validRequest), frozenJson);
ok(valid.byteLength <= CONTEXT_ENVELOPE_LIMITS.maxBytes);
excludes(valid.json, "not copied");

const oldBindingRequest = {
  currentBinding: binding,
  grant: { consentVersion: "scope-v1", allowedClasses: ["conversation-messages"], expiresAtMs: 5000, revoked: false, binding },
  expectedConsentVersion: "scope-v1", requestedClasses: ["conversation-messages"], nowMs: 1000,
  payload: { applicability: "complete", applicableClasses: ["conversation-messages"], records: [{ class: "conversation-messages", kind: "message", sourceEntryId: "old-entry", contentIndex: 0, role: "user", text: "v1 unchanged" }] },
};
eq(serializeForCallerValidatedGrant(oldBindingRequest).status, "serialized");

let poisonGetterCalls = 0;
const poison = { role: "user" };
Object.defineProperty(poison, "content", { enumerable: true, get() { poisonGetterCalls++; throw new Error("content getter executed"); } });
const poisonResult = serializeScopeProjectionForCallerValidatedGrant(projectionRequest({ entries: [{ sourceEntry: { id: "poison", type: "message" }, messages: [poison] }], messages: [poison], thinkingLevel: "off", model: null }));
eq(poisonResult.status, "incomplete");
ok(!("json" in poisonResult));
eq(poisonGetterCalls, 0);
const duplicateSource = fixture();
duplicateSource.entries[1].sourceEntry.id = duplicateSource.entries[0].sourceEntry.id;
const duplicateSourceResult = serializeScopeProjectionForCallerValidatedGrant(projectionRequest(duplicateSource));
eq(duplicateSourceResult.status, "incomplete");
eq(duplicateSourceResult.reason, "invalid-payload");
ok(!("json" in duplicateSourceResult));
const unsupported = fixture();
unsupported.entries[0].messages[0].content = [{ type: "image", data: "synthetic-image" }];
unsupported.messages = unsupported.entries.flatMap((entry) => entry.messages);
const unsupportedResult = serializeScopeProjectionForCallerValidatedGrant(projectionRequest(unsupported));
eq(unsupportedResult.status, "incomplete");
ok(!("json" in unsupportedResult));
const oversizedPrompt = serializeScopeProjectionForCallerValidatedGrant(projectionRequest(fixture(), { currentSystemPrompt: "x".repeat(CONTEXT_ENVELOPE_LIMITS.maxBytes + 1) }));
eq(oversizedPrompt.status, "incomplete");
ok(!("json" in oversizedPrompt));
let schemaAccessorReads = 0;
const accessorSchema = typeBoxSchema("Object", { type: "object" });
Object.defineProperty(accessorSchema, "properties", { enumerable: true, get() { schemaAccessorReads++; throw new Error("schema accessor executed"); } });
let schemaFunctionCalls = 0;
const functionSchema = typeBoxSchema("Object", { type: "object", properties: { run: () => { schemaFunctionCalls++; return {}; } } });
const unknownMetadataSchema = typeBoxSchema("Object", { type: "object" });
Object.defineProperty(unknownMetadataSchema, "~pluginPrivate", { value: true, enumerable: false });
const unknownTypeBoxKindSchema = typeBoxSchema("PluginSchema", { type: "object" });
let schemaTypeGetterCalls = 0;
let schemaEveryCalls = 0;
const getterTypes = new Array(1);
Object.defineProperty(getterTypes, "0", { get() { schemaTypeGetterCalls++; return "string"; }, enumerable: true });
const overriddenTypes = ["string"];
Object.defineProperty(overriddenTypes, "every", { value() { schemaEveryCalls++; return true; }, enumerable: true });
const getterTypeSchema = typeBoxSchema("Object", { type: "object", properties: { nested: typeBoxSchema("String", { type: getterTypes }) } });
const overriddenTypeSchema = typeBoxSchema("Object", { type: "object", properties: { nested: typeBoxSchema("String", { type: overriddenTypes }) } });
let schemaToJsonCalls = 0;
const toJsonSchema = typeBoxSchema("Object", { type: "object" });
Object.defineProperty(toJsonSchema, "toJSON", { value() { schemaToJsonCalls++; return {}; }, enumerable: true });
for (const schema of [accessorSchema, functionSchema, unknownMetadataSchema, unknownTypeBoxKindSchema, getterTypeSchema, overriddenTypeSchema, toJsonSchema]) {
  const schemaResult = serializeScopeProjectionForCallerValidatedGrant(projectionRequest(fixture(), { toolInventory: inventoryFixture({ configuredTools: [{ name: "active-synthetic-tool", description: "x", exposure: "direct", parameters: schema }] }) }));
  eq(schemaResult.status, "incomplete");
  ok(!("json" in schemaResult));
}
eq(schemaAccessorReads, 0);
eq(schemaFunctionCalls, 0);
eq(schemaTypeGetterCalls, 0);
eq(schemaEveryCalls, 0);
eq(schemaToJsonCalls, 0);
for (const inventory of [
  inventoryFixture({ activeNames: ["missing-active-tool"] }),
  inventoryFixture({ configuredTools: [...inventoryFixture().configuredTools, inventoryFixture().configuredTools[0]] }),
  inventoryFixture({ activeNames: ["inactive-secret-tool"] }),
  inventoryFixture({ activeNames: ["active-synthetic-tool", "active-synthetic-tool"] }),
  inventoryFixture({ configuredTools: [{ name: "active-synthetic-tool", description: "x", exposure: "direct", parameters: { type: "object", properties: { apiKey: { type: "string" } } } }] }),
]) {
  const inventoryResult = serializeScopeProjectionForCallerValidatedGrant(projectionRequest(fixture(), { toolInventory: inventory }));
  eq(inventoryResult.status, "incomplete");
  ok(!("json" in inventoryResult));
}
for (const bindingField of ["destinationId", "pairingId", "sessionId", "pairEpoch", "sourceLeafId", "sourceSequence", "adapterInterfaceRevision"]) {
  const beforeDenied = projectionDescriptorReads;
  const beforeToolInventoryDenied = toolInventoryDescriptorReads;
  const staleGrant = { ...projectionRequest(fixture()).grant, binding: { ...binding, [bindingField]: bindingField === "sourceSequence" || bindingField === "adapterInterfaceRevision" ? binding[bindingField] + 1 : `stale-${bindingField}` } };
  const staleRequest = trackedProjectionRequest(projectionRequest(fixture(), { grant: staleGrant }));
  const staleResult = serializeScopeProjectionForCallerValidatedGrant(staleRequest);
  eq(staleResult.status, "stale");
  ok(!("json" in staleResult));
  eq(projectionDescriptorReads - beforeDenied, 0);
  eq(toolInventoryDescriptorReads - beforeToolInventoryDenied, 0);
}
const beforeRevoked = projectionDescriptorReads;
const beforeToolInventoryRevoked = toolInventoryDescriptorReads;
const revokedRequest = trackedProjectionRequest(projectionRequest(fixture(), { grant: { ...projectionRequest(fixture()).grant, revoked: true } }));
const revokedResult = serializeScopeProjectionForCallerValidatedGrant(revokedRequest);
eq(revokedResult.status, "not-authorized");
ok(!("json" in revokedResult));
eq(projectionDescriptorReads - beforeRevoked, 0);
eq(toolInventoryDescriptorReads - beforeToolInventoryRevoked, 0);
const beforeExpired = projectionDescriptorReads;
const beforeToolInventoryExpired = toolInventoryDescriptorReads;
const expiredRequest = trackedProjectionRequest(projectionRequest(fixture(), { nowMs: 5000 }));
const expiredResult = serializeScopeProjectionForCallerValidatedGrant(expiredRequest);
eq(expiredResult.status, "not-authorized");
ok(!("json" in expiredResult));
eq(projectionDescriptorReads - beforeExpired, 0);
eq(toolInventoryDescriptorReads - beforeToolInventoryExpired, 0);
for (const overrides of [{ accessScope: "other-scope" }, { sourceSequenceKind: "bridge-snapshot-sequence" }, { expectedConsentVersion: "other-version" }]) {
  const beforeScopeDenied = projectionDescriptorReads;
  const beforeToolInventoryScopeDenied = toolInventoryDescriptorReads;
  const deniedResult = serializeScopeProjectionForCallerValidatedGrant(trackedProjectionRequest(projectionRequest(fixture(), overrides)));
  eq(deniedResult.status, "not-authorized");
  ok(!("json" in deniedResult));
  eq(projectionDescriptorReads - beforeScopeDenied, 0);
  eq(toolInventoryDescriptorReads - beforeToolInventoryScopeDenied, 0);
}
let v1ProjectionReads = 0;
const v1GrantRequest = projectionRequest(fixture(), { grant: { ...projectionRequest(fixture()).grant, consentVersion: "visible-text-v1", allowedClasses: ["conversation-messages"] } });
const projectionDescriptor = Object.getOwnPropertyDescriptor(v1GrantRequest, "projection");
Object.defineProperty(v1GrantRequest, "projection", { configurable: true, enumerable: true, get() { v1ProjectionReads++; return projectionDescriptor.value; } });
const beforeV1Denied = projectionDescriptorReads;
const v1Result = serializeScopeProjectionForCallerValidatedGrant(trackedProjectionRequest(v1GrantRequest));
eq(v1Result.status, "not-authorized");
ok(!("json" in v1Result));
eq(v1ProjectionReads, 0);
eq(projectionDescriptorReads - beforeV1Denied, 0);
const trackedPositive = trackedProjectionRequest(projectionRequest(fixture()));
const positiveDescriptorResult = serializeScopeProjectionForCallerValidatedGrant(trackedPositive);
eq(positiveDescriptorResult.status, "scope-projection-serialized", "positive_descriptor_projection_status");
ok(projectionDescriptorReads > beforeV1Denied);
const benignToolPayload = fixture();
benignToolPayload.entries = [
  { sourceEntry: { id: "benign-call", type: "message" }, messages: [{ role: "assistant", content: [{ type: "toolCall", id: "benign-id", name: "tool", arguments: { path: "fixture" } }] }] },
  { sourceEntry: { id: "benign-result", type: "message" }, messages: [{ role: "toolResult", toolCallId: "benign-id", toolName: "tool", isError: false, content: "done" }] },
];
benignToolPayload.messages = benignToolPayload.entries.flatMap((entry) => entry.messages);
eq(serializeScopeProjectionForCallerValidatedGrant(projectionRequest(benignToolPayload)).status, "scope-projection-serialized", "positive_benign_tool_payload_status");
const secretPayload = fixture();
secretPayload.entries = [
  { sourceEntry: { id: "secret-tool", type: "message" }, messages: [{ role: "assistant", content: [{ type: "toolCall", id: "secret-call", name: "tool", arguments: { capabilityToken: "fixture-secret" } }] }] },
  { sourceEntry: { id: "secret-result", type: "message" }, messages: [{ role: "toolResult", toolCallId: "secret-call", toolName: "tool", isError: false, content: "done" }] },
];
secretPayload.messages = secretPayload.entries.flatMap((entry) => entry.messages);
const secretResult = serializeScopeProjectionForCallerValidatedGrant(projectionRequest(secretPayload));
eq(secretResult.status, "incomplete");
ok(!("json" in secretResult));
const mismatchProjection = fixture();
mismatchProjection.messages = [];
const mismatchResult = serializeScopeProjectionForCallerValidatedGrant(projectionRequest(mismatchProjection));
eq(mismatchResult.status, "incomplete");
ok(!("json" in mismatchResult));
const oversizedProjection = fixture();
oversizedProjection.entries[0].messages[0].content = "😀".repeat(131_073);
oversizedProjection.messages = oversizedProjection.entries.flatMap((entry) => entry.messages);
const oversizedResult = serializeScopeProjectionForCallerValidatedGrant(projectionRequest(oversizedProjection));
eq(oversizedResult.status, "incomplete");
ok(!("json" in oversizedResult));
const orphanResult = fixture();
orphanResult.entries = [{ sourceEntry: { id: "orphan", type: "message" }, messages: [{ role: "toolResult", toolCallId: "missing", toolName: "tool", isError: false, content: "orphan" }] }];
orphanResult.messages = orphanResult.entries.flatMap((entry) => entry.messages);
const orphanResultValue = serializeScopeProjectionForCallerValidatedGrant(projectionRequest(orphanResult));
eq(orphanResultValue.status, "incomplete");
ok(!("json" in orphanResultValue));
let nested = { leaf: true };
for (let i = 0; i < 18; i++) nested = { next: nested };
const tooDeep = fixture();
tooDeep.entries = [{ sourceEntry: { id: "deep", type: "message" }, messages: [{ role: "assistant", content: [{ type: "toolCall", id: "deep-call", name: "tool", arguments: nested }] }] }];
tooDeep.entries.push({ sourceEntry: { id: "deep-result", type: "message" }, messages: [{ role: "toolResult", toolCallId: "deep-call", toolName: "tool", isError: false, content: "done" }] });
tooDeep.messages = tooDeep.entries.flatMap((entry) => entry.messages);
const tooDeepResult = serializeScopeProjectionForCallerValidatedGrant(projectionRequest(tooDeep));
eq(tooDeepResult.status, "incomplete");
ok(!("json" in tooDeepResult));

const realNow = Date.now;
let fakeNow = 1_000_000;
Date.now = () => fakeNow;
const handlers = new Map();
const events = new Map();
let fetchCalls = [];
let snapshotPosts = 0;
let snapshotObserved = [];
let branchOverride = null;
let sessionId = "session-live-fixture";
let leafId = "leaf-live-fixture";
let projectionValue = fixture("fresh after consent");
let projectionReads = 0;
let projectionSuccesses = 0;
let getAllToolsReads = 0;
let getActiveToolsReads = 0;
let allowedToolAccess = false;
let allowedSystemPromptAccess = false;
let getSystemPromptReads = 0;
let deniedSystemPromptAttempts = 0;
let staleSystemPromptAttempts = 0;
let deniedToolAccessAttempts = 0;
let staleToolAccessAttempts = 0;
const toolAccessOrder = [];
const activeToolFixture = inventoryFixture();
let throwProjection = false;
let idle = true;
let captureHook = async () => true;
let captureConfirmCalls = 0;
const captureSignals = [];
const notifications = [];
const notificationLevels = [];
const fetchOriginal = globalThis.fetch;
globalThis.fetch = async (input, init = {}) => {
  const url = new URL(String(input));
  eq(url.origin, "http://127.0.0.1:3001");
  eq(url.pathname.startsWith("/api/pi/"), true);
  const method = init.method ?? "GET";
  const path = url.pathname.slice("/api/pi".length);
  fetchCalls.push({ method, path });
  if (path === "/pairings" && method === "POST") return new Response("{}", { status: 201, headers: { "content-type": "application/json" } });
  if (path === "/pairings/status" && method === "GET") return new Response(JSON.stringify({ status: "approved", pairEpoch: "epoch-live-fixture" }), { status: 200, headers: { "content-type": "application/json" } });
  if (path === "/sessions/snapshot" && method === "POST") { const body = JSON.parse(init.body); snapshotObserved.push({ state: body.state, entryCount: body.entryCount, entriesLength: body.entries.length, sequence: body.sequence }); snapshotPosts++; return new Response(null, { status: 204 }); }
  if (["/sessions/heartbeat", "/sessions/revoke", "/pairings/cancel-registration"].includes(path) && method === "POST") return new Response(null, { status: 204 });
  throw new Error(`unexpected mocked route ${method} ${path}`);
};
const sessionManager = {
  getSessionId: () => sessionId,
  getLeafId: () => leafId,
  getBranch: () => branchOverride ?? [{ id: leafId, parentId: null, type: "message", message: { role: "user", content: "only synthetic setup text" } }],
  buildSessionProjection: () => { projectionReads++; if (throwProjection) throw new Error("synthetic accessor failure"); projectionSuccesses++; return projectionValue; },
};
const ctx = {
  hasUI: true,
  isIdle: () => idle,
  sessionManager,
  getSystemPrompt: () => {
    if (!allowedSystemPromptAccess) { deniedSystemPromptAttempts++; throw new Error("system_prompt_access_before_consent"); }
    if (sessionId !== "session-live-fixture" || leafId !== "leaf-live-fixture" || !idle || captureSignals.at(-1)?.aborted) { staleSystemPromptAttempts++; throw new Error("system_prompt_access_without_fresh_identity"); }
    getSystemPromptReads++;
    toolAccessOrder.push("getSystemPrompt");
    allowedSystemPromptAccess = false;
    return "SYNTHETIC_CURRENT_EFFECTIVE_SYSTEM_PROMPT";
  },
  ui: {
    notify: (message, level) => { notifications.push(String(message)); notificationLevels.push(level); },
    confirm: async (title, message, options) => {
      if (title === "Pair this Pi session with Baobab") return true;
      if (title === "Allow one-time access to the public Pi projection, configured tools, and current system prompt?") {
        captureConfirmCalls++;
        allowedToolAccess = false;
        allowedSystemPromptAccess = false;
        captureSignals.push(options.signal);
        eq(options.timeout, 60_000);
        eq(options.blockedKind, "permission");
        includes(message, "getAllTools()");
        includes(message, "tool calls and results");
        includes(message, "system messages stored in compaction entries");
        includes(message, "multimodal blocks");
        includes(message, "inactive, hidden, deferred, and codemode");
        includes(message, "source metadata");
        includes(message, "each configured tool name");
        includes(message, "No model request, network transmission, tool execution, persistence, or Pi writeback");
        includes(message, "ctx.getSystemPrompt()");
        includes(message, "separate field from system messages");
        includes(message, "not the final provider request");
        const confirmed = await captureHook(title, message, options);
        allowedToolAccess = confirmed === true;
        allowedSystemPromptAccess = confirmed === true;
        return confirmed;
      }
      throw new Error("unexpected confirmation dialog");
    },
  },
};
const api = {
  registerCommand: (name, spec) => { eq(name, "baobab"); handlers.set(name, spec.handler); },
  on: (name, handler) => { events.set(name, handler); return () => {}; },
  getAllTools: () => { if (!allowedToolAccess) { deniedToolAccessAttempts++; throw new Error("tool_inventory_access_before_consent"); } if (sessionId !== "session-live-fixture" || leafId !== "leaf-live-fixture" || !idle || captureSignals.at(-1)?.aborted) { staleToolAccessAttempts++; throw new Error("tool_inventory_access_without_fresh_identity"); } getAllToolsReads++; toolAccessOrder.push("getAllTools"); return activeToolFixture.configuredTools; },
  getActiveTools: () => { if (!allowedToolAccess) { deniedToolAccessAttempts++; throw new Error("active_tool_names_before_consent"); } if (getAllToolsReads !== getActiveToolsReads + 1 || sessionId !== "session-live-fixture" || leafId !== "leaf-live-fixture" || !idle || captureSignals.at(-1)?.aborted) { staleToolAccessAttempts++; throw new Error("active_tool_names_before_full_inventory_or_fresh_identity"); } getActiveToolsReads++; toolAccessOrder.push("getActiveTools"); allowedToolAccess = false; return activeToolFixture.activeNames; },
};
let command;
async function waitForSnapshot(targetCount) {
  const deadline = realNow() + 1500;
  while (snapshotPosts < targetCount && realNow() < deadline) await new Promise((resolve) => setTimeout(resolve, 5));
  if (snapshotPosts < targetCount) throw new Error("synthetic pair did not sync its initial snapshot");
  await new Promise((resolve) => setTimeout(resolve, 10));
}
async function pair() {
  const priorSnapshots = snapshotPosts;
  await command("pair", ctx);
  await waitForSnapshot(priorSnapshots + 1);
}
function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}
async function captureWithHook(hook) {
  captureHook = hook;
  return command("capture-context", ctx);
}
async function assertCancelWithoutActiveSet(label) {
  const before = { requests: fetchCalls.length, notices: notifications.length };
  const previousRegister = api.registerProvider;
  const previousUnregister = api.unregisterProvider;
  let mutations = 0;
  api.registerProvider = () => { mutations++; };
  api.unregisterProvider = () => { mutations++; };
  try {
    await command("cancel", ctx);
    eq(fetchCalls.length, before.requests, `${label}_no_fetch`);
    eq(mutations, 0, `${label}_no_provider_mutation`);
    eq(notifications.length, before.notices + 1, `${label}_one_notice`);
    eq(notifications.at(-1), "There is no active candidate set to stop.", `${label}_notice`);
    eq(notificationLevels.at(-1), "info", `${label}_level`);
  } finally {
    if (previousRegister === undefined) delete api.registerProvider; else api.registerProvider = previousRegister;
    if (previousUnregister === undefined) delete api.unregisterProvider; else api.unregisterProvider = previousUnregister;
  }
}
try {
  registerBaobabExtension(api);
  command = handlers.get("baobab");
  await assertCancelWithoutActiveSet("cancel_unpaired");
  ctx.hasUI = false;
  await command("capture-context", ctx);
  eq(projectionReads, 0);
  ctx.hasUI = true;
  await command("capture-context", ctx);
  eq(projectionReads, 0);
  eq(getAllToolsReads, 0);
  eq(getActiveToolsReads, 0);
  await pair();
  await new Promise((resolve) => setTimeout(resolve, 0));
  await assertCancelWithoutActiveSet("cancel_paired_without_set");
  // Reject trailing arguments before command-specific side effects on a connected synthetic pair.
  const zeroArgBefore = { requests: fetchCalls.length, posts: snapshotPosts, confirms: captureConfirmCalls,
    projection: projectionReads, allTools: getAllToolsReads, activeTools: getActiveToolsReads, prompt: getSystemPromptReads };
  const priorRegister = api.registerProvider;
  const priorUnregister = api.unregisterProvider;
  let zeroArgProviderMutations = 0;
  api.registerProvider = () => { zeroArgProviderMutations++; };
  api.unregisterProvider = () => { zeroArgProviderMutations++; };
  try {
    for (const name of ["status", "capture-context", "disable"]) {
      const notices = notifications.length;
      await command(`${name} unexpected`, ctx);
      eq(notifications.length, notices + 1, `${name}_extra_one_notice`);
      eq(notifications.at(-1), `Usage: /baobab ${name}`, `${name}_extra_usage`);
      eq(notificationLevels.at(-1), "warning", `${name}_extra_level`);
      eq(fetchCalls.length, zeroArgBefore.requests, `${name}_extra_no_fetch`);
      eq(snapshotPosts, zeroArgBefore.posts, `${name}_extra_no_snapshot`);
      eq(captureConfirmCalls, zeroArgBefore.confirms, `${name}_extra_no_consent`);
      eq(projectionReads, zeroArgBefore.projection, `${name}_extra_no_projection`);
      eq(getAllToolsReads, zeroArgBefore.allTools, `${name}_extra_no_all_tools`);
      eq(getActiveToolsReads, zeroArgBefore.activeTools, `${name}_extra_no_active_tools`);
      eq(getSystemPromptReads, zeroArgBefore.prompt, `${name}_extra_no_prompt`);
      eq(zeroArgProviderMutations, 0, `${name}_extra_no_provider_mutation`);
    }
    const statusNotices = notifications.length;
    await command("  StAtUs   ", ctx);
    eq(notifications.length, statusNotices + 1, "zero_arg_valid_status_notice");
    ok(notifications.at(-1).startsWith("Baobab is connected to this Pi session."));
    eq(notificationLevels.at(-1), "info", "zero_arg_valid_status_level");
    eq(fetchCalls.length, zeroArgBefore.requests, "zero_arg_valid_status_no_fetch");
  } finally {
    if (priorRegister === undefined) delete api.registerProvider; else api.registerProvider = priorRegister;
    if (priorUnregister === undefined) delete api.unregisterProvider; else api.unregisterProvider = priorUnregister;
  }
  idle = false;
  const idleFalseBeforeConfirmCalls = captureConfirmCalls;
  await command("capture-context", ctx);
  eq(projectionReads, 0);
  eq(captureConfirmCalls, idleFalseBeforeConfirmCalls);
  idle = true;

  await captureWithHook(async () => false);
  eq(projectionReads, 0);
  await captureWithHook(async () => { throw new Error("synthetic dialog failure"); });
  eq(projectionReads, 0);

  // Consent returned exactly at expiry is refused before any context accessor.
  const equalityClock = fakeNow;
  const equalityBefore = { confirms: captureConfirmCalls, projection: projectionReads, allTools: getAllToolsReads,
    activeTools: getActiveToolsReads, prompt: getSystemPromptReads, requests: fetchCalls.length, notices: notifications.length };
  try {
    await captureWithHook(async () => { fakeNow += 60_000; return true; });
    eq(captureConfirmCalls, equalityBefore.confirms + 1, "expiry_equality_one_confirmation");
    eq(projectionReads, equalityBefore.projection, "expiry_equality_no_projection");
    eq(getAllToolsReads, equalityBefore.allTools, "expiry_equality_no_all_tools");
    eq(getActiveToolsReads, equalityBefore.activeTools, "expiry_equality_no_active_tools");
    eq(getSystemPromptReads, equalityBefore.prompt, "expiry_equality_no_prompt");
    eq(fetchCalls.length, equalityBefore.requests, "expiry_equality_no_fetch");
    eq(notifications.length, equalityBefore.notices + 1, "expiry_equality_one_notice");
    eq(notifications.at(-1), "Context capture was not performed because consent was declined, expired, or the session changed.");
    eq(notificationLevels.at(-1), "warning", "expiry_equality_warning_level");
  } finally { fakeNow = equalityClock; }
  await captureWithHook(async () => { fakeNow += 60_001; return true; });
  eq(projectionReads, 0);
  fakeNow = 1_000_000;

  const leafBefore = leafId;
  await captureWithHook(async () => { leafId = "leaf-changed-during-dialog"; return true; });
  eq(projectionReads, 0);
  leafId = leafBefore;

  await captureWithHook(async () => { idle = false; return true; });
  eq(projectionReads, 0);
  idle = true;

  const eventStartReads = projectionReads;
  const eventDialog = deferred();
  captureHook = () => eventDialog.promise;
  const pendingEventCapture = command("capture-context", ctx);
  await new Promise((resolve) => setTimeout(resolve, 0));
  events.get("context")?.({}, ctx);
  eq(captureSignals.at(-1).aborted, true);
  eventDialog.resolve(true);
  await pendingEventCapture;
  eq(projectionReads, eventStartReads);
  for (const eventName of ["session_before_tree", "session_before_compact"]) {
    const readsBeforeLifecycleEvent = projectionReads;
    const lifecycleDialog = deferred();
    captureHook = () => lifecycleDialog.promise;
    const pendingLifecycleCapture = command("capture-context", ctx);
    await new Promise((resolve) => setTimeout(resolve, 0));
    events.get(eventName)?.({}, ctx);
    eq(captureSignals.at(-1).aborted, true);
    lifecycleDialog.resolve(true);
    await pendingLifecycleCapture;
    eq(projectionReads, readsBeforeLifecycleEvent);
  }

  const duplicateResponse = deferred();
  const beforeDuplicateConfirms = captureConfirmCalls;
  captureHook = () => duplicateResponse.promise;
  const pendingDuplicate = command("capture-context", ctx);
  await new Promise((resolve) => setTimeout(resolve, 0));
  await command("capture-context", ctx);
  eq(captureConfirmCalls, beforeDuplicateConfirms + 1);
  duplicateResponse.resolve(false);
  await pendingDuplicate;
  eq(projectionReads, 0);

  const beforeSuccessfulCaptureFetches = fetchCalls.length;
  projectionValue = fixture("authorized current projection");
  await captureWithHook(async (_title, _message, options) => { ok(!options.signal.aborted); return true; });
  eq(projectionReads, 1);
  eq(getAllToolsReads, 1);
  eq(getActiveToolsReads, 1);
  eq(JSON.stringify(toolAccessOrder), JSON.stringify(["getAllTools", "getActiveTools", "getSystemPrompt"]));
  eq(fetchCalls.length, beforeSuccessfulCaptureFetches);
  includes(notifications.at(-1), "8 messages");
  includes(notifications.at(-1), "1 active tool definitions");
  excludes(notifications.at(-1), "SYNTHETIC_CURRENT_EFFECTIVE_SYSTEM_PROMPT");
  excludes(notifications.at(-1), "authorized current projection");
  excludes(notifications.at(-1), "entry-compaction");

  projectionValue = fixture("will be replaced before accessor");
  const latestHook = async () => {
    projectionValue = fixture("unsupported latest projection");
    projectionValue.entries[0].messages[0].content = [{ type: "image", data: "synthetic" }];
    projectionValue.messages = projectionValue.entries.flatMap((entry) => entry.messages);
    return true;
  };
  await captureWithHook(latestHook);
  eq(projectionReads, 2);
  includes(notifications.at(-1), "No partial capture was retained");

  throwProjection = true;
  await captureWithHook(async () => true);
  eq(projectionReads, 3);
  throwProjection = false;
  const afterAccessorExceptionConfirms = captureConfirmCalls;
  await captureWithHook(async () => false);
  eq(captureConfirmCalls, afterAccessorExceptionConfirms + 1);

  const oldResponse = deferred();
  captureHook = () => oldResponse.promise;
  const oldCapture = command("capture-context", ctx);
  await new Promise((resolve) => setTimeout(resolve, 0));
  await command("disable", ctx);
  await pair();
  const newResponse = deferred();
  captureHook = () => newResponse.promise;
  const newCapture = command("capture-context", ctx);
  await new Promise((resolve) => setTimeout(resolve, 0));
  const confirmsBeforeOldFinally = captureConfirmCalls;
  oldResponse.resolve(true);
  await oldCapture;
  await command("capture-context", ctx);
  eq(captureConfirmCalls, confirmsBeforeOldFinally);
  newResponse.resolve(true);
  await newCapture;
  eq(projectionReads, 4);
  eq(getAllToolsReads, projectionSuccesses);
  eq(getActiveToolsReads, getAllToolsReads);
  eq(getSystemPromptReads, projectionSuccesses);
  eq(deniedSystemPromptAttempts, 0);
  eq(staleSystemPromptAttempts, 0);
  eq(deniedToolAccessAttempts, 0);
  eq(staleToolAccessAttempts, 0);
  eq(fetchCalls.filter((call) => call.path.includes("candidate")).length, 0);
  ok(notifications.length > 0);
  // Synthetic successor: observe the extension-produced sync-limited snapshot before capture.
  await command("disable", ctx);
  branchOverride = Array.from({ length: 201 }, (_, index) => ({ id: index === 200 ? leafId : `limited-${index}`, parentId: index === 0 ? null : `limited-${index - 1}`, type: "message", message: { role: "user", content: "synthetic visible entry" } }));
  const previousPostCount = snapshotPosts;
  await pair();
  // The sole intercepted POST returns an immediate 204; its request/drain continuations are microtasks.
  let drainTaskBoundary = false;
  await new Promise((resolve) => setTimeout(() => { drainTaskBoundary = true; resolve(); }, 0));
  eq(drainTaskBoundary, true, "sync_limited_drain_task_boundary");
  eq(snapshotPosts, previousPostCount + 1, "sync_limited_one_snapshot");
  const observed = snapshotObserved.at(-1);
  eq(observed.state, "sync_limited", "sync_limited_state");
  eq(observed.entryCount, 201, "sync_limited_entry_count");
  eq(observed.entriesLength, 0, "sync_limited_no_entries");
  ok(Number.isSafeInteger(observed.sequence));
  const statusStart = notifications.length;
  await command("status", ctx);
  includes(notifications.slice(statusStart).join("\n"), "Baobab is connected to this Pi session.");
  const before = { confirm: captureConfirmCalls, projection: projectionReads, allTools: getAllToolsReads,
    activeTools: getActiveToolsReads, prompt: getSystemPromptReads, requests: fetchCalls.length, posts: snapshotPosts,
    notifications: notifications.length };
  await command("capture-context", ctx);
  eq(captureConfirmCalls, before.confirm);
  eq(projectionReads, before.projection);
  eq(getAllToolsReads, before.allTools);
  eq(getActiveToolsReads, before.activeTools);
  eq(getSystemPromptReads, before.prompt);
  eq(fetchCalls.length, before.requests);
  eq(snapshotPosts, before.posts);
  eq(notifications.length, before.notifications + 1);
  eq(notifications.at(-1), "Context capture requires an approved pair and a current idle session.");
  // Reset the limited fixture and establish a fresh connected idle synthetic pair.
  await command("disable", ctx);
  const previousBranchOverride = branchOverride;
  try {
    branchOverride = null;
    const targetPriorPosts = snapshotPosts;
    await pair();
    await new Promise((resolve) => setTimeout(resolve, 0));
    eq(snapshotPosts, targetPriorPosts + 1, "target_fresh_one_snapshot");
    eq(snapshotObserved.at(-1).state, "idle", "target_fresh_idle");
    const freshStatusRequests = fetchCalls.length;
    await command("status", ctx);
    eq(fetchCalls.length, freshStatusRequests, "target_fresh_status_no_fetch");
    ok(notifications.at(-1).startsWith("Baobab is connected to this Pi session."));
    // A provider collision binds request metadata without starting a model or changing a provider.
    const previousRegistry = ctx.modelRegistry;
    const previousRegister = api.registerProvider;
    const previousUnregister = api.unregisterProvider;
    let providerRegistrations = 0;
    api.registerProvider = () => { providerRegistrations++; throw new Error("unexpected provider registration"); };
    let registryReads = 0;
    let providerRemovals = 0;
    let modelCalls = 0;
    ctx.modelRegistry = {
      getProvider: () => { registryReads++; return {}; },
      streamSimple: () => { modelCalls++; throw new Error("unexpected synthetic model call"); },
    };
    api.unregisterProvider = () => { providerRemovals++; throw new Error("unexpected provider removal"); };
    try {
      const targetBefore = { requests: fetchCalls.length, providers: providerRegistrations, notices: notifications.length };
      await command("candidate http://127.0.0.1:9931 target-reset-model 8", ctx);
      eq(registryReads, 1, "target_collision_checked");
      eq(notifications.length, targetBefore.notices + 1, "target_collision_one_notice");
      eq(notifications.at(-1), "The Baobab candidate provider is already in use. No provider was replaced.");
      eq(notificationLevels.at(-1), "warning");
      eq(fetchCalls.length, targetBefore.requests, "target_candidate_no_fetch");
      eq(providerRegistrations, targetBefore.providers, "target_no_provider_registration");
      eq(providerRemovals, 0, "target_no_provider_removal");
      eq(modelCalls, 0, "target_no_model_call");
      const boundNotices = notifications.length;
      await command("status", ctx);
      eq(notifications.length, boundNotices + 1, "target_bound_one_status");
      eq(notificationLevels.at(-1), "info");
      includes(notifications.at(-1), 'Last requested origin/model: "http://127.0.0.1:9931" model "target-reset-model" (request metadata only)');
      includes(notifications.at(-1), "Actual endpoint/server/model identity: UNKNOWN");
      includes(notifications.at(-1), "Engine support: UNKNOWN for all 11 listed capabilities.");
      eq(fetchCalls.length, targetBefore.requests, "target_bound_status_no_fetch");
      const originalStatusSession = sessionId;
      const mismatchBefore = { requests: fetchCalls.length, posts: snapshotPosts, confirms: captureConfirmCalls,
        projection: projectionReads, allTools: getAllToolsReads, activeTools: getActiveToolsReads, prompt: getSystemPromptReads,
        providers: providerRegistrations, removals: providerRemovals, modelCalls, registryReads, notices: notifications.length };
      try {
        sessionId = "unrelated-status-session";
        await command("status", ctx);
        eq(notifications.length, mismatchBefore.notices + 1, "status_mismatch_one_notice");
        eq(notificationLevels.at(-1), "warning", "status_mismatch_warning_level");
        includes(notifications.at(-1), "Baobab is paired to a different Pi session.");
        includes(notifications.at(-1), "Last requested origin/model: UNKNOWN (No request target available for this pairing)");
        includes(notifications.at(-1), "Actual endpoint/server/model identity: UNKNOWN");
        excludes(notifications.at(-1), "127.0.0.1:9931");
        excludes(notifications.at(-1), "target-reset-model");
        excludes(notifications.at(-1), "session-live-fixture");
        eq(fetchCalls.length, mismatchBefore.requests, "status_mismatch_no_fetch");
        eq(snapshotPosts, mismatchBefore.posts, "status_mismatch_no_snapshot");
        eq(captureConfirmCalls, mismatchBefore.confirms, "status_mismatch_no_consent");
        eq(projectionReads, mismatchBefore.projection, "status_mismatch_no_projection");
        eq(getAllToolsReads, mismatchBefore.allTools, "status_mismatch_no_all_tools");
        eq(getActiveToolsReads, mismatchBefore.activeTools, "status_mismatch_no_active_tools");
        eq(getSystemPromptReads, mismatchBefore.prompt, "status_mismatch_no_prompt");
        eq(providerRegistrations, mismatchBefore.providers, "status_mismatch_no_provider_registration");
        eq(providerRemovals, mismatchBefore.removals, "status_mismatch_no_provider_removal");
        eq(modelCalls, mismatchBefore.modelCalls, "status_mismatch_no_model_call");
        eq(registryReads, mismatchBefore.registryReads, "status_mismatch_no_registry_read");
      } finally { sessionId = originalStatusSession; }
      const restoredStatusNotices = notifications.length;
      await command("status", ctx);
      eq(notifications.length, restoredStatusNotices + 1, "status_restored_one_notice");
      eq(notificationLevels.at(-1), "info", "status_restored_info_level");
      ok(notifications.at(-1).startsWith("Baobab is connected to this Pi session."));
      includes(notifications.at(-1), 'Last requested origin/model: "http://127.0.0.1:9931" model "target-reset-model" (request metadata only)');
      eq(fetchCalls.length, targetBefore.requests, "status_restored_no_fetch");
      const invalidNotices = notifications.length;
      await command("candidate malformed", ctx);
      eq(notifications.length, invalidNotices + 1, "target_invalid_one_notice");
      eq(notifications.at(-1), "Use /baobab candidate <local-server-url> <model-id> <output-tokens> [--branches 1|2].");
      eq(notificationLevels.at(-1), "warning");
      const resetNotices = notifications.length;
      await command("status", ctx);
      eq(notifications.length, resetNotices + 1, "target_reset_one_status");
      eq(notificationLevels.at(-1), "info");
      includes(notifications.at(-1), "Last requested origin/model: UNKNOWN (No request target available for this pairing)");
      includes(notifications.at(-1), "Actual endpoint/server/model identity: UNKNOWN");
      includes(notifications.at(-1), "Engine support: UNKNOWN for all 11 listed capabilities.");
      excludes(notifications.at(-1), "127.0.0.1:9931");
      excludes(notifications.at(-1), "target-reset-model");
      eq(fetchCalls.length, targetBefore.requests, "target_reset_no_fetch");
      eq(registryReads, 1, "target_invalid_no_registry_read");
      eq(providerRegistrations, targetBefore.providers, "target_reset_no_provider_registration");
      eq(providerRemovals, 0, "target_reset_no_provider_removal");
      eq(modelCalls, 0, "target_reset_no_model_call");
    } finally {
      if (previousRegister === undefined) delete api.registerProvider; else api.registerProvider = previousRegister;
      if (previousRegistry === undefined) delete ctx.modelRegistry; else ctx.modelRegistry = previousRegistry;
      if (previousUnregister === undefined) delete api.unregisterProvider; else api.unregisterProvider = previousUnregister;
    }
  } finally { branchOverride = previousBranchOverride; }
  console.log(JSON.stringify({ assertions, scope: "dynamic synthetic codec and registered-command checks with intercepted loopback API stubs; no live Pi session, provider, or generation" }));
} finally {
  try { await command("disable", ctx); } catch {}
  globalThis.fetch = fetchOriginal;
  Date.now = realNow;
}
