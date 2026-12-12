import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { Context } from "@earendil-works/pi-ai";
import {
  CONTEXT_CLASSES,
  SCOPE_PROJECTION_ACCESS_SCOPE,
  SCOPE_PROJECTION_CONSENT_VERSION,
  SCOPE_PROJECTION_DESTINATION_ID,
  serializeScopeProjectionForCallerValidatedGrant,
  type ScopeProjectionResult,
} from "./context-envelope.js";

const API_BASE = "http://127.0.0.1:3001/api/pi";
const PAIRING_LIFETIME_MS = 5 * 60_000;
const HEARTBEAT_INTERVAL_MS = 30_000;
const REQUEST_TIMEOUT_MS = 2_000;
const MAX_SNAPSHOT_ENTRIES = 200;
const MAX_SNAPSHOT_BYTES = 512 * 1024;
const MAX_QUEUE_EVENTS = 64;
const MAX_QUEUE_BYTES = 1024 * 1024;
const CANDIDATE_PROVIDER_ID = "baobab-local-llama-candidate";
const CANDIDATE_DISCOVERY_TIMEOUT_MS = 3_000;
const CANDIDATE_TIMEOUT_MS = 120_000;
const CANDIDATE_SET_TIMEOUT_MS = 240_000;
const CANDIDATE_STATUS_INTERVAL_MS = 500;
const SCOPE_PROJECTION_GRANT_LIFETIME_MS = 60_000;
const CANDIDATE_MAX_OUTPUT_TOKENS = 128;
const CANDIDATE_MAX_SET_OUTPUT_TOKENS = 256;
const CANDIDATE_MAX_OUTPUT_BYTES = 64 * 1024;
const CANDIDATE_MAX_DELTA_BYTES = 8 * 1024;
const CANDIDATE_MAX_EVENTS = 1024;
const CANDIDATE_INPUT_BYTES = 512 * 1024;
const CANDIDATE_HTTP_BODY_BYTES = CANDIDATE_INPUT_BYTES * 6 + 8 * 1024;
const CANDIDATE_INSTRUCTION = "Generate one alternative user-facing continuation to the visible Pi branch. Return only the candidate text.";
const CAPABILITY_REPORT_FORMAT_REVISION = 1;
const CANDIDATE_ADAPTER_INTERFACE_REVISION = 1;
const CANDIDATE_CAPABILITY_FACTS: readonly CandidateCapabilityFact[] = Object.freeze([
  Object.freeze({ name: "reasoning access", adapterExposure: "NOT EXPOSED", engineSupport: "UNKNOWN", evidence: "candidateModelConfig.reasoning=false" } as const),
  Object.freeze({ name: "streamed generation", adapterExposure: "EXPOSED", engineSupport: "UNKNOWN", evidence: "modelRegistry.streamSimple request path" } as const),
  Object.freeze({ name: "partial generation", adapterExposure: "NOT EXPOSED", engineSupport: "UNKNOWN", evidence: "streamed deltas are not a deliberate stop-before-completion or resumable checkpoint operation" } as const),
  Object.freeze({ name: "cancellation", adapterExposure: "ABORT SIGNAL ONLY", engineSupport: "UNKNOWN", evidence: "AbortSignal is passed; backend termination is unverified" } as const),
  Object.freeze({ name: "tool execution", adapterExposure: "NOT EXPOSED", engineSupport: "UNKNOWN", evidence: "toolChoice=none" } as const),
  Object.freeze({ name: "checkpoint/state restoration", adapterExposure: "NOT EXPOSED", engineSupport: "UNKNOWN", evidence: "no capture/restore operation in candidate path" } as const),
  Object.freeze({ name: "supplied-prefix continuation", adapterExposure: "NOT EXPOSED", engineSupport: "UNKNOWN", evidence: "no distinct prefix operation in candidate path" } as const),
  Object.freeze({ name: "guidance-in-context continuation", adapterExposure: "NOT EXPOSED", engineSupport: "UNKNOWN", evidence: "no distinct guidance operation in candidate path" } as const),
  Object.freeze({ name: "parallel generation", adapterExposure: "NOT EXPOSED", engineSupport: "UNKNOWN", evidence: "candidate branches run sequentially" } as const),
  Object.freeze({ name: "cache sharing", adapterExposure: "NOT EXPOSED", engineSupport: "UNKNOWN", evidence: "no cache-sharing operation in candidate path" } as const),
  Object.freeze({ name: "adapter loading", adapterExposure: "NOT EXPOSED", engineSupport: "UNKNOWN", evidence: "no trained-model adapter load in candidate path" } as const),
] as const);

type SessionState = "idle" | "running" | "sync_limited";
type PairStatus = "pending" | "approved" | "expired" | "revoked";
type PairPhase = "confirming" | "registering" | "pending" | "approved";
type CandidateBranchState = "queued" | "pending" | "streaming" | "completed" | "cancelled" | "error";
type CandidateState = Exclude<CandidateBranchState, "queued">;
type CandidateErrorCode = "endpoint_unavailable" | "model_unavailable" | "context_limit" | "capability_unavailable" | "provider_error" | "output_limit" | "request_timeout" | "branch_timeout" | "set_timeout" | "stale_session" | "user_cancelled";

interface SessionTextEntry {
  id: string;
  parentId: string | null;
  role: "user" | "assistant";
  text: string;
}

interface SessionSnapshot {
  protocolVersion: 1;
  pairingId: string;
  bridgeId: string;
  sessionId: string;
  pairEpoch: string;
  sequence: number;
  state: SessionState;
  entryCount: number;
  entries: SessionTextEntry[];
}

interface CandidateBranchRun {
  branchId: string;
  branchIndex: number;
  state: CandidateBranchState;
  sequence: number;
  eventCount: number;
  outputBytes: number;
  started: boolean;
  terminal: boolean;
  cancelRequested: boolean;
  controller: AbortController | null;
  deadlineAt: number;
  startedAt: number | null;
  errorCode?: CandidateErrorCode;
  terminalPromise: Promise<void> | null;
}

interface CandidateSetRun {
  setId: string;
  generation: number;
  createdAt: number;
  baseEntryId: string;
  snapshotSequence: number;
  deadlineAt: number;
  modelId: string;
  controller: AbortController;
  branches: CandidateBranchRun[];
  requestedTokensPerBranch: number;
  requestedTokensTotal: number;
  totalBytes: number;
  totalEvents: number;
  outputExpired: boolean;
  errorCode?: CandidateErrorCode;
  started: boolean;
  startAttempted: boolean;
  stopRequested: boolean;
  keepProvider: boolean;
  completion: Promise<void> | null;
}

interface CandidateSetStatus {
  setId: string;
  generation: number;
  state: "active" | "stopping" | "completed" | "stopped" | "error";
  stopRequested: boolean;
  errorCode?: CandidateErrorCode;
  deadlineAt: number;
  totalBytes: number;
  eventCount: number;
  outputExpired: boolean;
  branches: Array<{
    branchId: string;
    branchIndex: number;
    state: CandidateBranchState;
    sequence: number;
    eventCount: number;
    byteLength: number;
    startedAt: number | null;
    cancelRequested: boolean;
    errorCode?: CandidateErrorCode;
  }>;
}

interface CandidateRequest {
  origin: string;
  modelId: string;
  maxOutputTokens: number;
  branchCount: 1 | 2;
}

interface CandidateCapabilityTarget {
  readonly origin: string;
  readonly modelId: string;
  readonly pairingId: string;
  readonly sessionId: string;
  readonly pairEpoch: string;
  readonly adapterInterfaceRevision: number;
}

interface ScopeProjectionCaptureOperation {
  controller: AbortController;
  contextRevision: number;
  leafId: string;
  snapshotSequence: number;
  captureOrdinal: number;
  pairEpoch: string;
}

type CandidateCapabilityFact = Readonly<{
  name: string;
  adapterExposure: "EXPOSED" | "NOT EXPOSED" | "ABORT SIGNAL ONLY" | "UNKNOWN";
  engineSupport: "SUPPORTED" | "UNSUPPORTED" | "UNKNOWN";
  evidence: string;
}>;

interface PairSession {
  pairingId: string;
  bridgeId: string;
  sessionId: string;
  runtimeEpoch: number;
  bridgeToken: string;
  pairEpoch: string | null;
  expiresAt: number;
  controller: AbortController;
  phase: PairPhase;
  registrationPromise: Promise<void> | null;
  stopping: Promise<void> | null;
  approved: boolean;
  connected: boolean;
  sequence: number;
  latestSnapshot: SessionSnapshot | null;
  sentSnapshotSequence: number;
  queue: SessionSnapshot[];
  queueBytes: number;
  sending: boolean;
  needsSnapshot: boolean;
  heartbeatTimer: ReturnType<typeof setInterval> | null;
  candidateSetGeneration: number;
  candidateSet: CandidateSetRun | null;
  candidateTarget: CandidateCapabilityTarget | null;
  contextRevision: number;
  contextCaptureOperation: ScopeProjectionCaptureOperation | null;
}

export function formatCandidateCapabilityReport(pair: Pick<PairSession,
  "pairingId" | "sessionId" | "pairEpoch" | "candidateTarget"> | null): string {
  const target = pair?.candidateTarget;
  const targetIsCurrent = !!pair && !!target && target.pairingId === pair.pairingId &&
    target.sessionId === pair.sessionId && target.pairEpoch === pair.pairEpoch &&
    target.adapterInterfaceRevision === CANDIDATE_ADAPTER_INTERFACE_REVISION;
  const requestTarget = targetIsCurrent && target
    ? `${JSON.stringify(target.origin)} model ${JSON.stringify(target.modelId)} (request metadata only)`
    : "UNKNOWN (No request target available for this pairing)";
  const adapterExposure = CANDIDATE_CAPABILITY_FACTS.map((fact) => `${fact.name}=${fact.adapterExposure}`).join("; ");
  const evidence = CANDIDATE_CAPABILITY_FACTS.map((fact) => `${fact.name}: ${fact.evidence}`).join("; ");
  const engineSupport = `UNKNOWN for all ${CANDIDATE_CAPABILITY_FACTS.length} listed capabilities`;
  return [
    `Capability report format v${CAPABILITY_REPORT_FORMAT_REVISION}; adapter interface revision v${CANDIDATE_ADAPTER_INTERFACE_REVISION}; adapter source revision NOT EMBEDDED.`,
    `Last requested origin/model: ${requestTarget}. Actual endpoint/server/model identity: UNKNOWN; engine support is UNKNOWN without identity-bound evidence.`,
    `Adapter exposure: ${adapterExposure}.`,
    `Engine support: ${engineSupport}.`,
    `Evidence scope: current candidate-adapter source only. ${evidence}.`,
  ].join(" ");
}

class PairingError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

class CandidateFailure extends Error {
  constructor(readonly code: CandidateErrorCode) {
    super(code);
    this.name = "CandidateFailure";
  }
}

let activePair: PairSession | null = null;
let runtimeEpoch = 0;
let scopeProjectionCaptureOrdinal = 0;

function invalidateScopeProjectionCapture(pair: PairSession | null): void {
  if (!pair) return;
  pair.contextRevision++;
  pair.contextCaptureOperation?.controller.abort("session_context_changed");
}

function isCurrentPair(pair: PairSession, ctx: ExtensionContext): boolean {
  return activePair === pair && pair.runtimeEpoch === runtimeEpoch &&
    !pair.controller.signal.aborted && ctx.sessionManager.getSessionId() === pair.sessionId;
}

function hashSecret(secret: string): string {
  return createHash("sha256").update(secret).digest("hex");
}

function formatPairingCode(hex: string): string {
  return hex.match(/.{1,8}/g)?.join("-") ?? hex;
}

function responseError(status: number): string {
  if (status === 401 || status === 403) return "The pairing capability is no longer valid.";
  if (status === 409) return "This pairing is no longer current.";
  if (status === 410) return "This pairing expired. Start a new pairing.";
  if (status === 413) return "This session is too large to sync.";
  return "Baobab is not available on this device.";
}

async function request<T>(
  path: string,
  method: "GET" | "POST",
  body?: unknown,
  bearer?: string,
  parentSignal?: AbortSignal,
): Promise<T> {
  const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
  const signal = parentSignal ? AbortSignal.any([parentSignal, timeout]) : timeout;
  const headers = new Headers({ accept: "application/json" });
  if (body !== undefined) headers.set("content-type", "application/json");
  if (bearer) headers.set("authorization", `Bearer ${bearer}`);
  const response = await fetch(`${API_BASE}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal,
  });
  if (!response.ok) throw new PairingError(responseError(response.status), response.status);
  if (response.status === 204) return undefined as T;
  return await response.json() as T;
}

function delay(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(signal.reason);
      return;
    }
    const timer = setTimeout(done, ms);
    function done() {
      signal.removeEventListener("abort", abort);
      resolve();
    }
    function abort() {
      clearTimeout(timer);
      signal.removeEventListener("abort", abort);
      reject(signal.reason);
    }
    signal.addEventListener("abort", abort, { once: true });
  });
}

function messageText(message: Record<string, unknown>): string {
  if (Array.isArray(message.toolCalls) && message.toolCalls.length > 0) return "";
  const content = message.content;
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .filter((part): part is { type: "text"; text: string } =>
      !!part && typeof part === "object" &&
      (part as { type?: unknown }).type === "text" &&
      typeof (part as { text?: unknown }).text === "string")
    .map((part) => part.text)
    .join("");
}

function currentVisibleEntryId(ctx: ExtensionContext): string | null {
  const branch = ctx.sessionManager.getBranch();
  for (let index = branch.length - 1; index >= 0; index -= 1) {
    const entry = branch[index];
    if (entry.type !== "message") continue;
    const message = (entry as { message?: unknown }).message;
    if (!message || typeof message !== "object") continue;
    const value = message as Record<string, unknown>;
    if ((value.role === "user" || value.role === "assistant") && messageText(value)) return entry.id;
  }
  return null;
}

function createSnapshot(ctx: ExtensionContext, pair: PairSession, state: SessionState): SessionSnapshot {
  const branch = ctx.sessionManager.getBranch();
  const visibleEntries: SessionTextEntry[] = [];
  const sequence = pair.sequence + 1;
  const limitedSnapshot = (entryCount: number): SessionSnapshot => {
    pair.sequence = sequence;
    return {
      protocolVersion: 1,
      pairingId: pair.pairingId,
      bridgeId: pair.bridgeId,
      sessionId: pair.sessionId,
      pairEpoch: pair.pairEpoch ?? "",
      sequence,
      state: "sync_limited",
      entryCount,
      entries: [],
    };
  };
  for (const entry of branch) {
    if (entry.type !== "message") continue;
    const message = (entry as { message?: unknown }).message;
    if (!message || typeof message !== "object") continue;
    const data = message as Record<string, unknown>;
    const role = data.role;
    if (role !== "user" && role !== "assistant") continue;
    const text = messageText(data);
    if (!text) continue;
    const visibleEntry: SessionTextEntry = {
      id: entry.id,
      parentId: entry.parentId,
      role,
      text,
    };
    if (visibleEntries.length >= MAX_SNAPSHOT_ENTRIES) {
      return limitedSnapshot(visibleEntries.length + 1);
    }
    visibleEntries.push(visibleEntry);
    const candidate: SessionSnapshot = {
      protocolVersion: 1,
      pairingId: pair.pairingId,
      bridgeId: pair.bridgeId,
      sessionId: pair.sessionId,
      pairEpoch: pair.pairEpoch ?? "",
      sequence,
      state,
      entryCount: visibleEntries.length,
      entries: visibleEntries,
    };
    if (new TextEncoder().encode(JSON.stringify(candidate)).byteLength > MAX_SNAPSHOT_BYTES) {
      return limitedSnapshot(visibleEntries.length);
    }
  }
  const snapshot: SessionSnapshot = {
    protocolVersion: 1,
    pairingId: pair.pairingId,
    bridgeId: pair.bridgeId,
    sessionId: pair.sessionId,
    pairEpoch: pair.pairEpoch ?? "",
    sequence,
    state,
    entryCount: visibleEntries.length,
    entries: visibleEntries,
  };
  pair.sequence = sequence;
  return snapshot;
}

function enqueue(pair: PairSession, snapshot: SessionSnapshot): void {
  if (activePair !== pair || !pair.approved) return;
  const bytes = new TextEncoder().encode(JSON.stringify(snapshot)).byteLength;
  if (pair.queue.length >= MAX_QUEUE_EVENTS || pair.queueBytes + bytes > MAX_QUEUE_BYTES) {
    pair.queue = [];
    pair.queueBytes = 0;
    pair.needsSnapshot = true;
    return;
  }
  pair.queue.push(snapshot);
  pair.queueBytes += bytes;
  void drain(pair);
}

async function drain(pair: PairSession): Promise<void> {
  if (pair.sending) return;
  pair.sending = true;
  try {
    while (activePair === pair && pair.approved && pair.queue.length > 0) {
      const outbound = pair.queue.shift()!;
      pair.queueBytes -= new TextEncoder().encode(JSON.stringify(outbound)).byteLength;
      try {
        await request("/sessions/snapshot", "POST", outbound, pair.bridgeToken, pair.controller.signal);
        pair.connected = true;
        pair.sentSnapshotSequence = outbound.sequence;
      } catch (error) {
        pair.connected = false;
        pair.queue = [];
        pair.queueBytes = 0;
        pair.needsSnapshot = true;
        if (error instanceof PairingError && (error.status === 401 || error.status === 403 || error.status === 410)) {
          await stopPair("revoked", false);
        }
        return;
      }
    }
  } finally {
    pair.sending = false;
  }
}

function queueSnapshot(pair: PairSession, ctx: ExtensionContext, state: SessionState): void {
  if (!pair.pairEpoch) return;
  if (ctx.sessionManager.getSessionId() !== pair.sessionId) {
    void stopPair("session_changed", true);
    return;
  }
  const value = createSnapshot(ctx, pair, state);
  pair.latestSnapshot = value;
  enqueue(pair, value);
}

async function revoke(pair: PairSession): Promise<void> {
  try {
    await request("/sessions/revoke", "POST", { pairId: pair.pairingId, pairEpoch: pair.pairEpoch }, pair.bridgeToken);
  } catch {
    return;
  }
}

async function cancelRegistration(pair: PairSession): Promise<void> {
  try {
    await request("/pairings/cancel-registration", "POST", { pairingId: pair.pairingId }, pair.bridgeToken);
  } catch {
    return;
  }
}

async function stopSpecificPair(pair: PairSession, reason: string, notifyServer: boolean): Promise<void> {
  if (pair.stopping) return pair.stopping;
  invalidateScopeProjectionCapture(pair);
  if (activePair === pair) {
    activePair = null;
    runtimeEpoch += 1;
  }
  pair.approved = false;
  pair.connected = false;
  pair.candidateTarget = null;
  pair.queue = [];
  pair.queueBytes = 0;
  pair.needsSnapshot = false;
  if (pair.heartbeatTimer) clearInterval(pair.heartbeatTimer);
  pair.heartbeatTimer = null;
  pair.controller.abort(reason);
  pair.stopping = (async () => {
    await cancelCandidateSet(pair, "stale_session");
    if (pair.registrationPromise) await pair.registrationPromise.catch(() => undefined);
    if (notifyServer && pair.registrationPromise) {
      await cancelRegistration(pair);
      await revoke(pair);
    }
  })();
  await pair.stopping;
}

async function stopPair(reason: string, notifyServer: boolean): Promise<void> {
  const pair = activePair;
  if (pair) await stopSpecificPair(pair, reason, notifyServer);
}

async function startHeartbeat(pair: PairSession, ctx: ExtensionContext): Promise<void> {
  const pulse = async () => {
    if (activePair !== pair || !pair.approved) return;
    try {
      await request("/sessions/heartbeat", "POST", {
        pairId: pair.pairingId,
        bridgeId: pair.bridgeId,
        sessionId: pair.sessionId,
        pairEpoch: pair.pairEpoch,
      }, pair.bridgeToken, pair.controller.signal);
      if (activePair !== pair || !pair.approved) return;
      pair.connected = true;
      if (pair.needsSnapshot) {
        pair.needsSnapshot = false;
        queueSnapshot(pair, ctx, "idle");
      }
    } catch (error) {
      pair.connected = false;
      if (error instanceof PairingError && (error.status === 401 || error.status === 403 || error.status === 410)) {
        await stopPair("lease_expired", false);
      }
    }
  };
  await pulse();
  if (activePair === pair && pair.approved && !pair.heartbeatTimer) {
    pair.heartbeatTimer = setInterval(() => void pulse(), HEARTBEAT_INTERVAL_MS);
  }
}

async function monitorPair(pair: PairSession, ctx: ExtensionContext): Promise<void> {
  while (activePair === pair && !pair.controller.signal.aborted && Date.now() < pair.expiresAt) {
    try {
      const status = await request<{ status: PairStatus; pairEpoch?: string }>(
        "/pairings/status", "GET", undefined, pair.bridgeToken, pair.controller.signal);
      if (!isCurrentPair(pair, ctx)) {
        await stopSpecificPair(pair, "stale_pair_attempt", true);
        return;
      }
      if (status.status === "approved" && status.pairEpoch) {
        if (pair.pairEpoch !== status.pairEpoch) pair.candidateTarget = null;
        pair.approved = true;
        pair.phase = "approved";
        pair.pairEpoch = status.pairEpoch;
        await startHeartbeat(pair, ctx);
        if (!isCurrentPair(pair, ctx)) return;
        queueSnapshot(pair, ctx, "idle");
        ctx.ui.notify("Baobab pairing is active for this Pi session.", "info");
        return;
      }
      if (status.status === "expired" || status.status === "revoked") {
        await stopPair(status.status, false);
        ctx.ui.notify("The Pi pairing expired or was revoked.", "warning");
        return;
      }
    } catch (error) {
      if (error instanceof PairingError && (error.status === 401 || error.status === 403 || error.status === 410)) {
        await stopPair("pairing_rejected", false);
        ctx.ui.notify(error.message, "warning");
        return;
      }
    }
    try {
      await delay(1_000, pair.controller.signal);
    } catch {
      return;
    }
  }
  if (activePair === pair) {
    await stopPair("pairing_timeout", true);
    ctx.ui.notify("The Pi pairing code expired. Start a new pairing.", "warning");
  }
}

async function pairSession(ctx: ExtensionContext): Promise<void> {
  if (!ctx.hasUI) {
    ctx.ui.notify("Pairing requires an interactive Pi client.", "warning");
    return;
  }
  if (activePair) {
    ctx.ui.notify("Disable the current Baobab pairing before starting another.", "warning");
    return;
  }
  const pairingCode = randomBytes(16).toString("hex").toUpperCase();
  const pairingId = randomUUID();
  const bridgeId = randomUUID();
  const bridgeToken = randomBytes(32).toString("hex");
  const sessionId = ctx.sessionManager.getSessionId();
  const pair: PairSession = {
    pairingId,
    bridgeId,
    sessionId,
    runtimeEpoch,
    bridgeToken,
    pairEpoch: null,
    expiresAt: 0,
    controller: new AbortController(),
    phase: "confirming",
    registrationPromise: null,
    stopping: null,
    approved: false,
    connected: false,
    sequence: 0,
    latestSnapshot: null,
    sentSnapshotSequence: 0,
    queue: [],
    queueBytes: 0,
    sending: false,
    needsSnapshot: false,
    heartbeatTimer: null,
    candidateSetGeneration: 0,
    candidateSet: null,
    candidateTarget: null,
    contextRevision: 0,
    contextCaptureOperation: null,
  };
  activePair = pair;
  try {
    const confirmed = await ctx.ui.confirm(
      "Pair this Pi session with Baobab",
      `One-time code: ${formatPairingCode(pairingCode)}\nEnter this code in local Baobab. No session text moves until you approve there. The code expires in five minutes.`,
    );
    if (!confirmed) {
      await stopSpecificPair(pair, "pairing_cancelled", false);
      return;
    }
    if (!isCurrentPair(pair, ctx)) {
      await stopSpecificPair(pair, "session_changed_before_registration", false);
      return;
    }
    pair.expiresAt = Date.now() + PAIRING_LIFETIME_MS;
    pair.phase = "registering";
    const registration: Promise<void> = request<{ pairingId: string; expiresAt: number }>("/pairings", "POST", {
      protocolVersion: 1,
      pairingId,
      bridgeId,
      sessionId,
      pairingCodeHash: hashSecret(pairingCode),
      bridgeTokenHash: hashSecret(bridgeToken),
    }, undefined, pair.controller.signal).then(() => undefined);
    pair.registrationPromise = registration;
    await registration;
    if (!isCurrentPair(pair, ctx)) {
      await stopSpecificPair(pair, "stale_registration", true);
      return;
    }
    pair.phase = "pending";
    ctx.ui.notify("Pair request is ready. Enter the code in Baobab to approve session sharing.", "info");
    void monitorPair(pair, ctx);
  } catch {
    const reportFailure = activePair === pair && !pair.controller.signal.aborted;
    await stopSpecificPair(pair, "registration_failed", true);
    if (reportFailure) ctx.ui.notify("Baobab is not available on this device.", "warning");
  }
}

function reportStatus(ctx: ExtensionContext): void {
  const pair = activePair;
  const pairMatchesSession = !pair || ctx.sessionManager.getSessionId() === pair.sessionId;
  let message: string;
  let level: "info" | "warning" = "info";
  if (!pair) {
    message = "Baobab pairing is disabled.";
  } else if (!pairMatchesSession) {
    message = "Baobab is paired to a different Pi session.";
    level = "warning";
  } else if (pair.approved) {
    message = pair.connected ? "Baobab is connected to this Pi session." : "Baobab is disconnected. The next sync will replace the snapshot.";
    if (!pair.connected) level = "warning";
  } else {
    message = "Baobab pairing is waiting for the local code exchange.";
  }
  ctx.ui.notify(`${message}\n${formatCandidateCapabilityReport(pairMatchesSession ? pair : null)}`, level);
}

function scopeProjectionCaptureIsCurrent(
  pair: PairSession,
  operation: ScopeProjectionCaptureOperation,
  ctx: ExtensionContext,
): boolean {
  const snapshot = pair.latestSnapshot;
  return pair.contextCaptureOperation === operation && pair.contextRevision === operation.contextRevision &&
    activePair === pair && pair.runtimeEpoch === runtimeEpoch && !pair.controller.signal.aborted &&
    pair.approved && pair.connected && pair.pairEpoch === operation.pairEpoch && !pair.candidateSet &&
    ctx.sessionManager.getSessionId() === pair.sessionId && ctx.sessionManager.getLeafId() === operation.leafId &&
    !!snapshot && snapshot.state === "idle" && snapshot.sequence === operation.snapshotSequence && pair.sequence === operation.snapshotSequence &&
    pair.sentSnapshotSequence === operation.snapshotSequence && pair.queue.length === 0 && !pair.sending && !pair.needsSnapshot && ctx.hasUI &&
    ctx.isIdle() && !operation.controller.signal.aborted;
}

async function captureScopeProjection(pi: ExtensionAPI, ctx: ExtensionContext): Promise<void> {
  if (!ctx.hasUI) {
    ctx.ui.notify("Context capture requires an interactive Pi client.", "warning");
    return;
  }
  const pair = activePair;
  const snapshot = pair?.latestSnapshot;
  const sessionId = ctx.sessionManager.getSessionId();
  const leafId = ctx.sessionManager.getLeafId();
  if (!pair || !pair.approved || !pair.connected || !pair.pairEpoch || pair.candidateSet || pair.contextCaptureOperation ||
      !snapshot || snapshot.state !== "idle" || pair.sequence !== snapshot.sequence || pair.sentSnapshotSequence !== snapshot.sequence ||
      pair.queue.length !== 0 || pair.sending || pair.needsSnapshot || sessionId !== pair.sessionId || !leafId || !ctx.isIdle()) {
    ctx.ui.notify("Context capture requires an approved pair and a current idle session.", "warning");
    return;
  }

  const expiresAtMs = Date.now() + SCOPE_PROJECTION_GRANT_LIFETIME_MS;
  const operation: ScopeProjectionCaptureOperation = {
    controller: new AbortController(),
    contextRevision: pair.contextRevision,
    leafId,
    snapshotSequence: snapshot.sequence,
    captureOrdinal: ++scopeProjectionCaptureOrdinal,
    pairEpoch: pair.pairEpoch,
  };
  pair.contextCaptureOperation = operation;
  let projection: unknown;
  let result: ScopeProjectionResult | null = null;
  try {
    const confirmed = await ctx.ui.confirm(
      "Allow one-time access to the public Pi projection, configured tools, and current system prompt?",
      "After you confirm, Baobab will read the entire public session projection returned by Pi's read-only projection API. It may include user/assistant messages, tool calls and results, context edits, compaction summaries, system messages stored in compaction entries, custom blocks, and multimodal blocks. Baobab will also call Pi's getAllTools() API. Pi materializes every configured tool definition and source metadata there, including inactive, hidden, deferred, and codemode tools. Baobab reads each configured tool name to join that inventory with the active names from getActiveTools(), then retains only normalized active definitions: name, description, exposure, parameter schema, and prompt guidelines. Source metadata and inactive tool fields are not serialized into the result. Baobab also reads the current effective system prompt from ctx.getSystemPrompt(), which may include prompt text assembled from current Pi configuration, context files, skills, and active tool guidance. That prompt is serialized as a separate field from system messages in the session projection; it is not the final provider request. Tool descriptions, schemas, guidelines, and prompt text may contain secrets; recognized credential-shaped JSON keys are refused, but arbitrary text is not scanned. The projection, selected definitions, and prompt stay in extension memory for this command and are discarded after fixed counts/status. No model request, network transmission, tool execution, persistence, or Pi writeback occurs. Applicable-context completeness, provider-final tools/prompt, and generation readiness remain unknown. Unsupported or inconsistent metadata discards the entire capture. Consent is one-use and all content access follows confirmation and a fresh session/idle check.",
      { timeout: SCOPE_PROJECTION_GRANT_LIFETIME_MS, signal: operation.controller.signal, blockedKind: "permission" },
    );
    if (!confirmed || Date.now() >= expiresAtMs || !scopeProjectionCaptureIsCurrent(pair, operation, ctx)) {
      ctx.ui.notify("Context capture was not performed because consent was declined, expired, or the session changed.", "warning");
      return;
    }

    const currentBinding = {
      destinationId: SCOPE_PROJECTION_DESTINATION_ID,
      pairingId: pair.pairingId,
      sessionId: pair.sessionId,
      pairEpoch: operation.pairEpoch,
      sourceLeafId: operation.leafId,
      sourceSequence: operation.captureOrdinal,
      adapterInterfaceRevision: CANDIDATE_ADAPTER_INTERFACE_REVISION,
    };
    const grant = {
      consentVersion: SCOPE_PROJECTION_CONSENT_VERSION,
      allowedClasses: CONTEXT_CLASSES,
      expiresAtMs,
      revoked: false,
      binding: currentBinding,
    };
    projection = ctx.sessionManager.buildSessionProjection();
    const configuredTools = pi.getAllTools();
    const activeToolNames = pi.getActiveTools();
    const currentSystemPrompt = ctx.getSystemPrompt();
    result = serializeScopeProjectionForCallerValidatedGrant({
      currentBinding,
      grant,
      expectedConsentVersion: SCOPE_PROJECTION_CONSENT_VERSION,
      requestedClasses: CONTEXT_CLASSES,
      accessScope: SCOPE_PROJECTION_ACCESS_SCOPE,
      sourceSequenceKind: "extension-local-capture-ordinal",
      nowMs: Date.now(),
      projection,
      toolInventory: { configuredTools, activeNames: activeToolNames },
      currentSystemPrompt,
    });
    if (!scopeProjectionCaptureIsCurrent(pair, operation, ctx)) {
      ctx.ui.notify("Context capture was discarded because the Pi session changed during capture.", "warning");
      return;
    }
    if (result.status === "scope-projection-serialized") {
      ctx.ui.notify(
        `In-memory context projection, active-tool inventory, and current system prompt normalized and discarded: ${result.projectedMessageCount} messages, ${result.contentBlockCount} supported content blocks, ${result.activeToolDefinitionCount} active tool definitions. Applicable context coverage, provider tool/prompt declarations, and generation readiness remain unknown.`,
        "info",
      );
    } else {
      ctx.ui.notify(`Context projection was discarded (${result.status}${"reason" in result ? `: ${result.reason}` : ""}). No partial capture was retained.`, "warning");
    }
  } catch {
    ctx.ui.notify("Context capture failed. No capture was retained.", "warning");
  } finally {
    projection = undefined;
    result = null;
    operation.controller.abort("capture_finished");
    if (pair.contextCaptureOperation === operation) pair.contextCaptureOperation = null;
  }
}

function parseCandidateRequest(args: string): CandidateRequest {
  const parts = args.trim().split(/\s+/);
  let branchCount: 1 | 2 = 1;
  if (parts.length === 5 && parts[3] === "--branches" && (parts[4] === "1" || parts[4] === "2")) {
    branchCount = Number(parts[4]) as 1 | 2;
    parts.splice(3);
  }
  if (parts.length !== 3) throw new CandidateFailure("capability_unavailable");
  let endpoint: URL;
  try {
    endpoint = new URL(parts[0]);
  } catch {
    throw new CandidateFailure("endpoint_unavailable");
  }
  const hostname = endpoint.hostname.toLowerCase();
  if ((endpoint.protocol !== "http:" && endpoint.protocol !== "https:") ||
      !["localhost", "127.0.0.1", "[::1]", "::1"].includes(hostname) ||
      endpoint.username || endpoint.password || endpoint.search || endpoint.hash ||
      (endpoint.pathname !== "" && endpoint.pathname !== "/")) {
    throw new CandidateFailure("endpoint_unavailable");
  }
  if (!/^\d+$/.test(parts[2])) throw new CandidateFailure("capability_unavailable");
  const maxOutputTokens = Number(parts[2]);
  if (!/^[^\s]{1,128}$/.test(parts[1]) || !Number.isSafeInteger(maxOutputTokens) || maxOutputTokens < 1 ||
      maxOutputTokens > CANDIDATE_MAX_OUTPUT_TOKENS ||
      maxOutputTokens * branchCount > CANDIDATE_MAX_SET_OUTPUT_TOKENS) {
    throw new CandidateFailure("capability_unavailable");
  }
  return { origin: endpoint.origin, modelId: parts[1], maxOutputTokens, branchCount };
}

function candidateSignal(pair: PairSession, set: CandidateSetRun, branch?: CandidateBranchRun): AbortSignal {
  const signals = [
    pair.controller.signal,
    set.controller.signal,
    AbortSignal.timeout(Math.max(1, set.deadlineAt - Date.now())),
  ];
  if (branch?.controller) signals.push(branch.controller.signal);
  if (branch?.deadlineAt) signals.push(AbortSignal.timeout(Math.max(1, branch.deadlineAt - Date.now())));
  return AbortSignal.any(signals);
}

function localOriginFetch(origin: string): typeof fetch {
  const localOrigin = new URL(origin);
  if ((localOrigin.protocol !== "http:" && localOrigin.protocol !== "https:") ||
      !["localhost", "127.0.0.1", "[::1]", "::1"].includes(localOrigin.hostname.toLowerCase()) ||
      localOrigin.username || localOrigin.password || localOrigin.search || localOrigin.hash ||
      (localOrigin.pathname !== "" && localOrigin.pathname !== "/")) {
    throw new CandidateFailure("endpoint_unavailable");
  }
  const expectedOrigin = localOrigin.origin;
  return async (input, init) => {
    const inputUrl = input instanceof Request ? input.url : input instanceof URL ? input.href : input;
    let requestUrl: URL;
    try {
      requestUrl = new URL(inputUrl, expectedOrigin);
    } catch {
      throw new CandidateFailure("endpoint_unavailable");
    }
    if (requestUrl.origin !== expectedOrigin || requestUrl.username || requestUrl.password) {
      throw new CandidateFailure("endpoint_unavailable");
    }
    const response = await globalThis.fetch(input, { ...init, redirect: "error" });
    if (response.redirected || (response.url && new URL(response.url).origin !== expectedOrigin)) {
      await response.body?.cancel().catch(() => undefined);
      throw new CandidateFailure("endpoint_unavailable");
    }
    return response;
  };
}

function assertCandidateSetCurrent(pair: PairSession, set: CandidateSetRun, ctx: ExtensionContext, branch?: CandidateBranchRun): void {
  if (activePair !== pair || pair.candidateSet !== set || !pair.approved || pair.controller.signal.aborted ||
      set.controller.signal.aborted || ctx.sessionManager.getSessionId() !== pair.sessionId ||
      pair.latestSnapshot?.sequence !== set.snapshotSequence ||
      pair.latestSnapshot.entries.at(-1)?.id !== set.baseEntryId ||
      currentVisibleEntryId(ctx) !== set.baseEntryId) {
    throw new CandidateFailure("stale_session");
  }
  if (Date.now() >= set.deadlineAt) throw new CandidateFailure("set_timeout");
  if (branch && branch.deadlineAt > 0 && Date.now() >= branch.deadlineAt) {
    throw new CandidateFailure("branch_timeout");
  }
}

async function candidateJson<T>(origin: string, url: string, method: "GET" | "POST", body: unknown, signal: AbortSignal): Promise<T> {
  const bodyText = body === undefined ? undefined : JSON.stringify(body);
  if (bodyText !== undefined && new TextEncoder().encode(bodyText).byteLength > CANDIDATE_HTTP_BODY_BYTES) {
    throw new CandidateFailure("context_limit");
  }
  let response: Response;
  try {
    response = await localOriginFetch(origin)(url, {
      method,
      headers: body === undefined ? { accept: "application/json" } : { accept: "application/json", "content-type": "application/json" },
      body: bodyText,
      signal: AbortSignal.any([signal, AbortSignal.timeout(CANDIDATE_DISCOVERY_TIMEOUT_MS)]),
      redirect: "error",
    });
  } catch {
    if (signal.aborted) throw signal.reason;
    throw new CandidateFailure("endpoint_unavailable");
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined);
    throw new CandidateFailure("capability_unavailable");
  }
  const contentLength = Number(response.headers.get("content-length") ?? 0);
  if (Number.isFinite(contentLength) && contentLength > CANDIDATE_HTTP_BODY_BYTES) {
    await response.body?.cancel().catch(() => undefined);
    throw new CandidateFailure("context_limit");
  }
  const reader = response.body?.getReader();
  if (!reader) throw new CandidateFailure("capability_unavailable");
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  try {
    while (true) {
      const result = await reader.read();
      if (result.done) break;
      totalBytes += result.value.byteLength;
      if (totalBytes > CANDIDATE_HTTP_BODY_BYTES) throw new CandidateFailure("context_limit");
      chunks.push(result.value);
    }
  } catch (error) {
    await reader.cancel(error).catch(() => undefined);
    if (error instanceof CandidateFailure) throw error;
    if (signal.aborted) throw signal.reason;
    throw new CandidateFailure("capability_unavailable");
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    return JSON.parse(new TextDecoder().decode(bytes)) as T;
  } catch {
    throw new CandidateFailure("capability_unavailable");
  }
}

function buildCandidatePrompt(snapshot: SessionSnapshot): string {
  const visible = snapshot.entries.map((entry) => {
    const role = entry.role === "user" ? "Pi user" : "Pi assistant";
    return role + ":\n" + entry.text;
  }).join("\n\n");
  const prompt = CANDIDATE_INSTRUCTION + "\n\nVisible Pi branch text:\n" + visible;
  if (new TextEncoder().encode(prompt).byteLength > CANDIDATE_INPUT_BYTES) {
    throw new CandidateFailure("context_limit");
  }
  return prompt;
}

function splitCandidateDelta(value: string): string[] {
  const parts: string[] = [];
  let current = "";
  let currentBytes = 0;
  for (const character of value) {
    const characterBytes = new TextEncoder().encode(character).byteLength;
    if (currentBytes + characterBytes > CANDIDATE_MAX_DELTA_BYTES && current) {
      parts.push(current);
      current = "";
      currentBytes = 0;
    }
    current += character;
    currentBytes += characterBytes;
  }
  if (current) parts.push(current);
  return parts;
}

async function postCandidateSetStart(pair: PairSession, set: CandidateSetRun): Promise<void> {
  const first = set.branches[0];
  set.startAttempted = true;
  const body = {
    protocolVersion: 1,
    pairingId: pair.pairingId,
    bridgeId: pair.bridgeId,
    sessionId: pair.sessionId,
    pairEpoch: pair.pairEpoch,
    setId: set.setId,
    setGeneration: set.generation,
    baseEntryId: set.baseEntryId,
    snapshotSequence: set.snapshotSequence,
    branchId: first.branchId,
    branchIndex: first.branchIndex,
    branchCount: set.branches.length,
    branchSequence: 0,
    state: "pending",
    modelId: set.modelId,
    requestedTokensPerBranch: set.requestedTokensPerBranch,
    requestedTokensTotal: set.requestedTokensTotal,
    branchIds: set.branches.map((branch) => branch.branchId),
  };
  await request("/sessions/candidates/events", "POST", body, pair.bridgeToken, candidateSignal(pair, set));
  set.started = true;
}

async function postCandidateBranchEvent(
  pair: PairSession,
  set: CandidateSetRun,
  branch: CandidateBranchRun,
  state: CandidateState,
  delta?: string,
  errorCode?: CandidateErrorCode,
  stopSet = false,
): Promise<void> {
  const terminal = state === "completed" || state === "cancelled" || state === "error";
  if (branch.terminal && !terminal) return;
  if (state === "streaming" && (!branch.started || branch.cancelRequested || set.stopRequested)) {
    throw new CandidateFailure("stale_session");
  }
  if (branch.eventCount >= CANDIDATE_MAX_EVENTS ||
      (state === "streaming" && branch.eventCount >= CANDIDATE_MAX_EVENTS - 2)) {
    throw new CandidateFailure("output_limit");
  }
  if (state === "pending" && branch.state === "queued") {
    const reservedSetEvents = set.branches.reduce((total, item) => {
      if (item.terminal) return total;
      return total + (item === branch || item.state === "pending" || item.state === "streaming" ? 2 : 1);
    }, 0);
    if (set.totalEvents + 1 + reservedSetEvents > CANDIDATE_MAX_EVENTS * 2) {
      set.stopRequested = true;
      set.errorCode = "output_limit";
      set.controller.abort("output_limit");
      throw new CandidateFailure("output_limit");
    }
  }
  const deltaBytes = delta === undefined ? 0 : new TextEncoder().encode(delta).byteLength;
  if (deltaBytes > CANDIDATE_MAX_DELTA_BYTES || branch.outputBytes + deltaBytes > CANDIDATE_MAX_OUTPUT_BYTES) {
    throw new CandidateFailure("output_limit");
  }
  const liveBranches = set.branches.filter((item) => !item.terminal);
  const reservedSetEvents = liveBranches.reduce((total, item) => total + (item.state === "queued" ? 1 : 2), 0);
  if (state === "streaming" && set.totalEvents + 1 + reservedSetEvents > CANDIDATE_MAX_EVENTS * 2) {
    set.stopRequested = true;
    set.errorCode = "output_limit";
    set.controller.abort("output_limit");
    throw new CandidateFailure("output_limit");
  }
  if (set.totalBytes + deltaBytes > CANDIDATE_MAX_OUTPUT_BYTES * 2) {
    set.stopRequested = true;
    set.errorCode = "output_limit";
    set.controller.abort("output_limit");
    throw new CandidateFailure("output_limit");
  }
  if (!set.started && !(set.startAttempted && branch.branchIndex === 0 && terminal)) {
    throw new CandidateFailure("stale_session");
  }
  let eventState = state;
  let eventErrorCode = errorCode;
  let eventStopSet = stopSet;
  let sequence = branch.sequence + 1;
  const bodyFor = (branchSequence: number) => ({
    protocolVersion: 1,
    pairingId: pair.pairingId,
    bridgeId: pair.bridgeId,
    sessionId: pair.sessionId,
    pairEpoch: pair.pairEpoch,
    setId: set.setId,
    setGeneration: set.generation,
    baseEntryId: set.baseEntryId,
    snapshotSequence: set.snapshotSequence,
    branchId: branch.branchId,
    branchIndex: branch.branchIndex,
    branchCount: set.branches.length,
    branchSequence,
    state: eventState,
    modelId: set.modelId,
    requestedTokensPerBranch: set.requestedTokensPerBranch,
    requestedTokensTotal: set.requestedTokensTotal,
    ...(!set.started && set.startAttempted ? { branchIds: set.branches.map((item) => item.branchId) } : {}),
    ...(eventStopSet ? { stopSet: true } : {}),
    ...(delta === undefined ? {} : { delta }),
    ...(eventErrorCode === undefined ? {} : { errorCode: eventErrorCode }),
  });
  const send = (body: ReturnType<typeof bodyFor>) => request(
    "/sessions/candidates/events",
    "POST",
    body,
    pair.bridgeToken,
    terminal ? AbortSignal.timeout(REQUEST_TIMEOUT_MS) : candidateSignal(pair, set, branch),
  );
  try {
    await send(bodyFor(sequence));
  } catch (error) {
    if (!terminal || !(error instanceof PairingError) || error.status !== 409) throw error;
    let status: CandidateSetStatus;
    try {
      status = await readCandidateSetStatus(pair, set, undefined, true);
      applyCandidateSetStatus(set, status);
    } catch {
      throw error;
    }
    const current = status.branches.find((item) => item.branchId === branch.branchId);
    if (!current) throw error;
    if (current.state === "completed" || current.state === "cancelled" || current.state === "error") return;
    if (current.sequence < sequence && !current.cancelRequested && !status.stopRequested) throw error;
    if (current.cancelRequested || status.stopRequested) {
      eventState = "cancelled";
      eventErrorCode = set.errorCode ?? current.errorCode ?? branch.errorCode ?? "user_cancelled";
      eventStopSet = eventStopSet || status.stopRequested;
    }
    sequence = branch.sequence + 1;
    await send(bodyFor(sequence));
  }
  applyCandidateBranchAcknowledgment(set, branch, sequence, eventState, deltaBytes, eventErrorCode);
}

export function applyCandidateBranchAcknowledgment(
  set: CandidateSetRun,
  branch: CandidateBranchRun,
  sequence: number,
  state: CandidateState,
  deltaBytes: number,
  errorCode?: CandidateErrorCode,
): void {
  if (branch.sequence < sequence) {
    branch.sequence = sequence;
    branch.eventCount += 1;
    branch.outputBytes += deltaBytes;
    branch.started = true;
    branch.state = state;
    if (state === "pending") {
      branch.startedAt = branch.startedAt ?? Date.now();
      const localDeadline = Math.min(set.deadlineAt, branch.startedAt + CANDIDATE_TIMEOUT_MS);
      branch.deadlineAt = branch.deadlineAt === 0 ? localDeadline : Math.min(branch.deadlineAt, localDeadline);
    }
    if (deltaBytes > 0) set.totalBytes += deltaBytes;
    set.totalEvents += 1;
    if (state === "completed" || state === "cancelled" || state === "error") {
      branch.terminal = true;
      branch.errorCode = errorCode;
      branch.cancelRequested = false;
      branch.controller?.abort(state);
    }
  }
}

async function finishCandidateBranch(
  pair: PairSession,
  set: CandidateSetRun,
  branch: CandidateBranchRun,
  state: "completed" | "cancelled" | "error",
  errorCode?: CandidateErrorCode,
  stopSet = false,
): Promise<void> {
  if (branch.terminalPromise) return branch.terminalPromise;
  if (branch.terminal) return;
  branch.controller?.abort(state);
  branch.terminalPromise = (async () => {
    if (set.started) {
      try {
        applyCandidateSetStatus(set, await readCandidateSetStatus(pair, set, undefined, true));
      } catch {
        if (pair.controller.signal.aborted) return;
      }
    }
    if (branch.terminal) return;
    let finalState = state;
    let finalErrorCode = errorCode;
    let finalStopSet = stopSet || set.stopRequested;
    if (branch.cancelRequested && !set.errorCode) {
      finalState = "cancelled";
      finalErrorCode = "user_cancelled";
    }
    branch.terminal = true;
    branch.state = finalState;
    branch.errorCode = finalErrorCode;
    branch.controller?.abort(finalState);
    await postCandidateBranchEvent(pair, set, branch, finalState, undefined, finalErrorCode, finalStopSet)
      .catch(() => undefined);
  })();
  await branch.terminalPromise;
}

async function cancelCandidateSet(pair: PairSession, errorCode: CandidateErrorCode = "stale_session"): Promise<boolean> {
  const set = pair.candidateSet;
  if (!set) return false;
  if (set.branches.every((branch) => branch.terminal)) {
    if (set.completion) await set.completion;
    return false;
  }
  set.stopRequested = true;
  set.controller.abort(errorCode);
  for (const branch of set.branches) {
    if (!branch.terminal) {
      await finishCandidateBranch(pair, set, branch, "cancelled", errorCode, true);
    }
  }
  if (set.completion) await set.completion;
  return true;
}

async function readCandidateSetStatus(
  pair: PairSession,
  set: CandidateSetRun,
  branch?: CandidateBranchRun,
  ignoreSignal = false,
): Promise<CandidateSetStatus> {
  return request<CandidateSetStatus>(
    "/sessions/candidates/status",
    "POST",
    { pairingId: pair.pairingId, setId: set.setId, setGeneration: set.generation, pairEpoch: pair.pairEpoch },
    pair.bridgeToken,
    ignoreSignal ? undefined : candidateSignal(pair, set, branch),
  );
}

export function applyCandidateSetStatus(
  set: CandidateSetRun,
  status: CandidateSetStatus,
): void {
  if (status.setId !== set.setId || status.generation !== set.generation) {
    throw new CandidateFailure("stale_session");
  }
  set.stopRequested = set.stopRequested || status.stopRequested;
  set.errorCode = set.errorCode ?? status.errorCode;
  set.outputExpired = set.outputExpired || status.outputExpired;
  set.totalBytes = set.outputExpired ? 0 : Math.max(set.totalBytes, status.totalBytes);
  set.totalEvents = Math.max(set.totalEvents, status.eventCount);
  for (const value of status.branches) {
    const branch = set.branches.find((item) => item.branchId === value.branchId);
    if (!branch || branch.branchIndex !== value.branchIndex) throw new CandidateFailure("stale_session");
    const terminalStatus = value.state === "completed" || value.state === "cancelled" || value.state === "error";
    if (value.sequence < branch.sequence) continue;
    if (branch.terminal && !terminalStatus) {
      branch.sequence = Math.max(branch.sequence, value.sequence);
      branch.eventCount = Math.max(branch.eventCount, value.eventCount);
      branch.outputBytes = set.outputExpired ? 0 : Math.max(branch.outputBytes, value.byteLength);
      branch.started = branch.started || value.startedAt !== null;
      branch.startedAt = branch.startedAt ?? value.startedAt;
      branch.cancelRequested = branch.cancelRequested || value.cancelRequested;
      branch.errorCode = branch.errorCode ?? value.errorCode;
      continue;
    }
    branch.state = value.state;
    branch.sequence = Math.max(branch.sequence, value.sequence);
    branch.eventCount = Math.max(branch.eventCount, value.eventCount);
    branch.outputBytes = set.outputExpired ? 0 : Math.max(branch.outputBytes, value.byteLength);
    branch.started = branch.started || value.startedAt !== null;
    branch.startedAt = branch.startedAt ?? value.startedAt;
    if (branch.startedAt !== null) {
      const serverDeadline = Math.min(set.deadlineAt, branch.startedAt + CANDIDATE_TIMEOUT_MS);
      branch.deadlineAt = branch.deadlineAt === 0 ? serverDeadline : Math.min(branch.deadlineAt, serverDeadline);
    }
    branch.cancelRequested = terminalStatus ? false : branch.cancelRequested || value.cancelRequested;
    branch.errorCode = value.errorCode ?? branch.errorCode;
    if (terminalStatus) {
      branch.terminal = true;
      branch.controller?.abort(value.errorCode ?? value.state);
    }
  }
}

async function isQueuedBranchCancelled(pair: PairSession, set: CandidateSetRun, branch: CandidateBranchRun): Promise<boolean> {
  if (branch.branchIndex === 0 || set.stopRequested || pair.controller.signal.aborted) return false;
  try {
    applyCandidateSetStatus(set, await readCandidateSetStatus(pair, set));
    return branch.state === "cancelled" && branch.errorCode === "user_cancelled" && !set.stopRequested;
  } catch {
    return false;
  }
}

async function monitorCandidateSet(pair: PairSession, set: CandidateSetRun, branch: CandidateBranchRun): Promise<void> {
  let consecutiveFailures = 0;
  while (!branch.terminal && !set.stopRequested && !pair.controller.signal.aborted) {
    if (Date.now() >= set.deadlineAt) {
      set.stopRequested = true;
      set.errorCode = "set_timeout";
      set.controller.abort("set_timeout");
      return;
    }
    if (Date.now() >= branch.deadlineAt) {
      branch.errorCode = "branch_timeout";
      branch.controller?.abort("branch_timeout");
      return;
    }
    try {
      const status = await readCandidateSetStatus(pair, set, branch);
      if (branch.terminal || branch.controller?.signal.aborted || set.controller.signal.aborted || pair.controller.signal.aborted) return;
      consecutiveFailures = 0;
      applyCandidateSetStatus(set, status);
      const current = set.branches.find((item) => item.branchId === branch.branchId);
      if (status.state === "error" || status.stopRequested || current?.cancelRequested ||
          branch.terminal) {
        if (status.stopRequested || status.state === "error") {
          set.stopRequested = true;
          set.errorCode = status.errorCode;
          set.controller.abort(status.errorCode ?? "user_cancelled");
        }
        if (!branch.terminal) {
          branch.cancelRequested = current?.cancelRequested ?? false;
          branch.errorCode = current?.errorCode ?? (branch.cancelRequested ? "user_cancelled" : undefined);
          branch.controller?.abort(branch.errorCode ?? "user_cancelled");
        }
        return;
      }
    } catch (error) {
      if (branch.controller?.signal.aborted || set.controller.signal.aborted || pair.controller.signal.aborted) return;
      consecutiveFailures += 1;
      if (Date.now() >= set.deadlineAt) {
        set.stopRequested = true;
        set.errorCode = "set_timeout";
        set.controller.abort("set_timeout");
        return;
      }
      if (Date.now() >= branch.deadlineAt) {
        branch.errorCode = "branch_timeout";
        branch.controller?.abort("branch_timeout");
        return;
      }
      if (error instanceof PairingError && [401, 403, 404, 409, 410].includes(error.status)) {
        set.stopRequested = true;
        branch.errorCode = "stale_session";
        set.controller.abort("stale_session");
        branch.controller?.abort("stale_session");
        return;
      }
      if (consecutiveFailures >= 2) {
        branch.errorCode = "endpoint_unavailable";
        branch.controller?.abort("endpoint_unavailable");
        return;
      }
    }
    try {
      await delay(CANDIDATE_STATUS_INTERVAL_MS, candidateSignal(pair, set, branch));
    } catch {
      return;
    }
  }
}

async function listCandidateModels(config: CandidateRequest, signal: AbortSignal): Promise<number> {
  const result = await candidateJson<{ data?: unknown }>(config.origin, config.origin + "/v1/models", "GET", undefined, signal);
  if (!Array.isArray(result.data) || result.data.length !== 1 || !result.data.some((entry) =>
    !!entry && typeof entry === "object" && (entry as { id?: unknown }).id === config.modelId)) {
    throw new CandidateFailure("model_unavailable");
  }
  const properties = await candidateJson<{ default_generation_settings?: { n_ctx?: unknown } }>(
    config.origin, config.origin + "/props", "GET", undefined, signal);
  const contextTokens = properties.default_generation_settings?.n_ctx;
  if (!Number.isSafeInteger(contextTokens) || (contextTokens as number) < 2) {
    throw new CandidateFailure("capability_unavailable");
  }
  return contextTokens as number;
}

async function candidateInputTokenCount(config: CandidateRequest, prompt: string, signal: AbortSignal): Promise<number> {
  const messages = [{ role: "user", content: prompt }];
  const templated = await candidateJson<{ prompt?: unknown }>(
    config.origin, config.origin + "/apply-template", "POST", { messages }, signal);
  if (typeof templated.prompt !== "string") throw new CandidateFailure("capability_unavailable");
  if (new TextEncoder().encode(templated.prompt).byteLength > CANDIDATE_INPUT_BYTES) {
    throw new CandidateFailure("context_limit");
  }
  const tokenized = await candidateJson<{ tokens?: unknown }>(
    config.origin, config.origin + "/tokenize", "POST", { content: templated.prompt, add_special: false, parse_special: true, with_pieces: false }, signal);
  if (!Array.isArray(tokenized.tokens) || !tokenized.tokens.every(Number.isSafeInteger)) {
    throw new CandidateFailure("capability_unavailable");
  }
  return tokenized.tokens.length;
}

function candidateModelConfig(config: CandidateRequest, contextTokens: number) {
  return {
    name: "Baobab local llama.cpp candidate",
    baseUrl: config.origin + "/v1",
    apiKey: "local",
    api: "openai-completions" as const,
    models: [{
      id: config.modelId,
      name: config.modelId,
      reasoning: false,
      input: ["text" as const],
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
      contextWindow: contextTokens,
      maxTokens: config.maxOutputTokens,
    }],
  };
}

async function startCandidate(pi: ExtensionAPI, rawArgs: string, ctx: ExtensionContext): Promise<void> {
  const pair = activePair;
  if (!pair || !pair.approved || !pair.connected || !pair.pairEpoch) {
    ctx.ui.notify("Pair this Pi session before starting a candidate.", "warning");
    return;
  }
  if (pair.contextCaptureOperation) {
    ctx.ui.notify("A context capture is awaiting completion for this Pi session.", "warning");
    return;
  }
  if (pair.candidateSet) {
    ctx.ui.notify("A candidate set is already active for this Pi session.", "warning");
    return;
  }
  pair.candidateTarget = null;
  let config: CandidateRequest;
  try {
    config = parseCandidateRequest(rawArgs);
  } catch {
    ctx.ui.notify("Use /baobab candidate <local-server-url> <model-id> <output-tokens> [--branches 1|2].", "warning");
    return;
  }
  pair.candidateTarget = Object.freeze({
    origin: config.origin,
    modelId: config.modelId,
    pairingId: pair.pairingId,
    sessionId: pair.sessionId,
    pairEpoch: pair.pairEpoch!,
    adapterInterfaceRevision: CANDIDATE_ADAPTER_INTERFACE_REVISION,
  });
  if (ctx.modelRegistry.getProvider(CANDIDATE_PROVIDER_ID) || ctx.model?.provider === CANDIDATE_PROVIDER_ID) {
    ctx.ui.notify("The Baobab candidate provider is already in use. No provider was replaced.", "warning");
    return;
  }
  const snapshot = pair.latestSnapshot;
  if (!snapshot || snapshot.state !== "idle" || pair.sentSnapshotSequence !== snapshot.sequence ||
      pair.queue.length > 0 || pair.sending || ctx.sessionManager.getSessionId() !== pair.sessionId) {
    ctx.ui.notify("Wait for an idle, current Pi snapshot before starting a candidate.", "warning");
    return;
  }
  const baseEntryId = snapshot.entries[snapshot.entries.length - 1]?.id;
  if (!baseEntryId) {
    ctx.ui.notify("A candidate requires at least one visible Pi entry.", "warning");
    return;
  }
  if (currentVisibleEntryId(ctx) !== baseEntryId) {
    ctx.ui.notify("The Pi branch changed. Wait for Baobab to receive the current snapshot, then try again.", "warning");
    return;
  }
  const now = Date.now();
  const branches: CandidateBranchRun[] = Array.from({ length: config.branchCount }, (_, branchIndex) => ({
    branchId: randomUUID(),
    branchIndex,
    state: branchIndex === 0 ? "pending" : "queued",
    sequence: 0,
    eventCount: 1,
    outputBytes: 0,
    started: branchIndex === 0,
    terminal: false,
    cancelRequested: false,
    controller: branchIndex === 0 ? new AbortController() : null,
    deadlineAt: branchIndex === 0 ? now + CANDIDATE_TIMEOUT_MS : 0,
    startedAt: branchIndex === 0 ? now : null,
    terminalPromise: null,
  }));
  const set: CandidateSetRun = {
    setId: randomUUID(),
    generation: pair.candidateSetGeneration + 1,
    createdAt: now,
    baseEntryId,
    snapshotSequence: snapshot.sequence,
    deadlineAt: now + CANDIDATE_SET_TIMEOUT_MS,
    modelId: config.modelId,
    controller: new AbortController(),
    branches,
    requestedTokensPerBranch: config.maxOutputTokens,
    requestedTokensTotal: config.maxOutputTokens * config.branchCount,
    totalBytes: 0,
    totalEvents: config.branchCount,
    started: false,
    startAttempted: false,
    stopRequested: false,
    keepProvider: false,
    outputExpired: false,
    completion: null,
  };
  pair.candidateSetGeneration = set.generation;
  pair.candidateSet = set;
  let registeredProviderConfig: unknown = null;
  const snapshotForSet = snapshot;
  let firstPoll: Promise<void> = Promise.resolve();
  try {
    await postCandidateSetStart(pair, set);
    firstPoll = monitorCandidateSet(pair, set, branches[0]);
    assertCandidateSetCurrent(pair, set, ctx, branches[0]);
    const setupSignal = candidateSignal(pair, set);
    const contextTokens = await listCandidateModels(config, setupSignal);
    assertCandidateSetCurrent(pair, set, ctx);
    const prompt = buildCandidatePrompt(snapshotForSet);
    const inputTokens = await candidateInputTokenCount(config, prompt, setupSignal);
    assertCandidateSetCurrent(pair, set, ctx);
    if (inputTokens + config.maxOutputTokens > contextTokens) {
      throw new CandidateFailure("context_limit");
    }
    if (ctx.modelRegistry.getProvider(CANDIDATE_PROVIDER_ID) || ctx.model?.provider === CANDIDATE_PROVIDER_ID) {
      throw new CandidateFailure("model_unavailable");
    }
    try {
      pi.registerProvider(CANDIDATE_PROVIDER_ID, candidateModelConfig(config, contextTokens));
    } catch {
      throw new CandidateFailure("model_unavailable");
    }
    registeredProviderConfig = ctx.modelRegistry.getRegisteredProviderConfig(CANDIDATE_PROVIDER_ID) ?? null;
    if (!registeredProviderConfig) throw new CandidateFailure("model_unavailable");
    assertCandidateSetCurrent(pair, set, ctx);
    const model = ctx.modelRegistry.find(CANDIDATE_PROVIDER_ID, config.modelId);
    if (!model) throw new CandidateFailure("model_unavailable");
    const candidateContext: Context = {
      messages: [{ role: "user", content: prompt, timestamp: set.createdAt }],
    };
    for (const branch of set.branches) {
      if (set.stopRequested || set.controller.signal.aborted || branch.terminal || pair.controller.signal.aborted) break;
      let poll = branch.branchIndex === 0 ? firstPoll : Promise.resolve();
      try {
        if (branch.branchIndex > 0) {
          applyCandidateSetStatus(set, await readCandidateSetStatus(pair, set));
          if (set.stopRequested || branch.terminal || branch.state !== "queued") continue;
          assertCandidateSetCurrent(pair, set, ctx);
          branch.controller = new AbortController();
          branch.startedAt = Date.now();
          branch.deadlineAt = Math.min(set.deadlineAt, branch.startedAt + CANDIDATE_TIMEOUT_MS);
          await postCandidateBranchEvent(pair, set, branch, "pending");
          poll = monitorCandidateSet(pair, set, branch);
        }
        if (branch.cancelRequested) {
          await finishCandidateBranch(pair, set, branch, "cancelled", "user_cancelled");
          continue;
        }
        if (branch.controller?.signal.aborted) {
          const code = branch.errorCode ?? "provider_error";
          await finishCandidateBranch(pair, set, branch,
            code === "user_cancelled" || code === "stale_session" ? "cancelled" : "error", code, set.stopRequested);
          continue;
        }
        assertCandidateSetCurrent(pair, set, ctx, branch);
        const branchSignal = candidateSignal(pair, set, branch);
        const stream = ctx.modelRegistry.streamSimple(model, candidateContext, {
          signal: branchSignal,
          timeoutMs: Math.max(1, Math.min(set.deadlineAt, branch.deadlineAt) - Date.now()),
          maxRetries: 0,
          maxTokens: config.maxOutputTokens,
          toolChoice: "none",
          fetch: localOriginFetch(config.origin),
        });
        let receivedText = false;
        for await (const event of stream) {
          assertCandidateSetCurrent(pair, set, ctx, branch);
          if (branch.controller?.signal.aborted || set.controller.signal.aborted || pair.controller.signal.aborted) {
            throw branchSignal.reason;
          }
          if (event.type === "error") throw new CandidateFailure("provider_error");
          if (event.type === "toolcall_start" || event.type === "toolcall_delta" || event.type === "toolcall_end") {
            throw new CandidateFailure("provider_error");
          }
          if (event.type !== "text_delta" || !event.delta) continue;
          receivedText = true;
          for (const piece of splitCandidateDelta(event.delta)) {
            assertCandidateSetCurrent(pair, set, ctx, branch);
            await postCandidateBranchEvent(pair, set, branch, "streaming", piece);
          }
        }
        if (!receivedText) throw new CandidateFailure("provider_error");
        await finishCandidateBranch(pair, set, branch, "completed");
        ctx.ui.notify("Candidate branch " + (branch.branchIndex + 1) + " is ready in Baobab. It was not written to the Pi session.", "info");
      } catch (error) {
        if (error instanceof PairingError && error.status === 409 &&
            await isQueuedBranchCancelled(pair, set, branch)) continue;
        const code: CandidateErrorCode = Date.now() >= set.deadlineAt ? "set_timeout" :
          branch.deadlineAt > 0 && Date.now() >= branch.deadlineAt ? "branch_timeout" :
          set.errorCode ? set.errorCode :
          branch.errorCode ? branch.errorCode :
            set.stopRequested ? "user_cancelled" :
              branch.cancelRequested ? "user_cancelled" :
                error instanceof CandidateFailure ? error.code :
                  error instanceof PairingError && [401, 403, 409, 410].includes(error.status) ? "stale_session" :
                    error instanceof PairingError && error.status === 413 ? "output_limit" :
                      error instanceof PairingError ? "endpoint_unavailable" :
                        branch.controller?.signal.aborted ? "request_timeout" : "provider_error";
        if (code === "set_timeout" || code === "stale_session") {
          set.stopRequested = true;
          set.errorCode = code;
          set.controller.abort(code);
        }
        if (!branch.terminal) {
          await finishCandidateBranch(pair, set, branch, code === "user_cancelled" || code === "stale_session" ? "cancelled" : "error",
            code, set.stopRequested || pair.controller.signal.aborted);
        }
        if (set.stopRequested || pair.controller.signal.aborted) break;
      } finally {
        branch.controller?.abort("branch_finished");
        await poll.catch(() => undefined);
      }
    }
    if (set.stopRequested && set.started) {
      for (const branch of set.branches) {
        if (branch.state === "queued" && !branch.terminal) {
          await finishCandidateBranch(pair, set, branch, "cancelled", "user_cancelled", true);
        }
      }
    }
  } catch (error) {
    const code: CandidateErrorCode = Date.now() >= set.deadlineAt ? "set_timeout" :
      error instanceof CandidateFailure ? error.code :
        error instanceof PairingError && [401, 403, 409, 410].includes(error.status) ? "stale_session" :
          error instanceof PairingError && error.status === 413 ? "output_limit" :
            error instanceof PairingError ? "endpoint_unavailable" : "provider_error";
    set.stopRequested = true;
    set.errorCode = code;
    set.controller.abort(code);
    if (!set.started) {
      await finishCandidateBranch(pair, set, branches[0], "error", code, true);
    } else {
      for (const branch of set.branches) {
        if (!branch.terminal) {
          await finishCandidateBranch(pair, set, branch,
            branch.state === "queued" ? "cancelled" : "error",
            code,
            true);
        }
      }
    }
    if (!pair.controller.signal.aborted) ctx.ui.notify("Candidate set ended. Check Baobab for branch status.", "warning");
  } finally {
    set.controller.abort("candidate_set_finished");
    for (const branch of set.branches) branch.controller?.abort("candidate_set_finished");
    if (registeredProviderConfig && !set.keepProvider && ctx.model?.provider !== CANDIDATE_PROVIDER_ID &&
        ctx.modelRegistry.getRegisteredProviderConfig(CANDIDATE_PROVIDER_ID) === registeredProviderConfig) {
      try {
        pi.unregisterProvider(CANDIDATE_PROVIDER_ID);
      } catch {
        ctx.ui.notify("Pi kept the temporary candidate provider registered. It was not selected by this command.", "warning");
      }
    }
    await firstPoll.catch(() => undefined);
    if (pair.candidateSet === set) pair.candidateSet = null;
  }
}

export default function registerBaobabExtension(pi: ExtensionAPI): void {
  pi.registerCommand("baobab", {
    description: "Pair, inspect, capture Pi context once, generate a local candidate, or disable Baobab session sync",
    handler: async (args, ctx) => {
      const trimmed = args.trim();
      const separator = trimmed.search(/\s/);
      const command = (separator < 0 ? trimmed : trimmed.slice(0, separator)).toLowerCase();
      const commandArgs = separator < 0 ? "" : trimmed.slice(separator + 1).trim();
      if (commandArgs && (command === "status" || command === "capture-context" || command === "disable")) {
        ctx.ui.notify(`Usage: /baobab ${command}`, "warning");
        return;
      }
      if (command === "pair") await pairSession(ctx);
      else if (command === "status") reportStatus(ctx);
      else if (command === "capture-context") await captureScopeProjection(pi, ctx);
      else if (command === "candidate") {
        const pairBefore = activePair;
        const candidateSetBefore = pairBefore?.candidateSet ?? null;
        const operation = startCandidate(pi, commandArgs, ctx);
        const candidateSetAfter = pairBefore?.candidateSet ?? null;
        if (!candidateSetBefore && candidateSetAfter && activePair === pairBefore && candidateSetAfter.completion === null) {
          candidateSetAfter.completion = operation;
        }
        void operation.catch(() => undefined);
      }
      else if (command === "cancel") {
        const stopped = activePair ? await cancelCandidateSet(activePair, "user_cancelled") : false;
        ctx.ui.notify(stopped ? "The candidate set was stopped." : "There is no active candidate set to stop.", "info");
      }
      else if (command === "disable") {
        await stopPair("user_disabled", true);
        ctx.ui.notify("Baobab session sync is disabled.", "info");
      } else {
        ctx.ui.notify("Use /baobab pair, /baobab status, /baobab capture-context, /baobab candidate, /baobab cancel, or /baobab disable.", "info");
      }
    },
  });

  pi.on("session_start", async (_event, ctx) => {
    invalidateScopeProjectionCapture(activePair);
    if (activePair && ctx.sessionManager.getSessionId() !== activePair.sessionId) {
      await stopPair("session_changed", true);
    }
  });

  pi.on("session_before_switch", async (_event, ctx) => {
    invalidateScopeProjectionCapture(activePair);
    if (activePair && ctx.sessionManager.getSessionId() === activePair.sessionId) {
      await stopPair("session_switch", true);
    }
  });

  pi.on("session_before_fork", async (_event, ctx) => {
    invalidateScopeProjectionCapture(activePair);
    if (activePair && ctx.sessionManager.getSessionId() === activePair.sessionId) {
      await stopPair("session_fork", true);
    }
  });

  pi.on("session_tree", async (_event, ctx) => {
    if (activePair) {
      invalidateScopeProjectionCapture(activePair);
      await cancelCandidateSet(activePair, "stale_session");
      queueSnapshot(activePair, ctx, "idle");
    }
  });

  pi.on("turn_start", async (_event, ctx) => {
    invalidateScopeProjectionCapture(activePair);
    if (activePair?.approved) {
      await cancelCandidateSet(activePair, "stale_session");
      queueSnapshot(activePair, ctx, "running");
    }
  });

  pi.on("turn_end", async (_event, ctx) => {
    invalidateScopeProjectionCapture(activePair);
    if (activePair) queueSnapshot(activePair, ctx, "idle");
  });

  pi.on("agent_settled", async (_event, ctx) => {
    invalidateScopeProjectionCapture(activePair);
    if (activePair) queueSnapshot(activePair, ctx, "idle");
  });

  pi.on("session_compact", async (_event, ctx) => {
    if (activePair) {
      invalidateScopeProjectionCapture(activePair);
      await cancelCandidateSet(activePair, "stale_session");
      queueSnapshot(activePair, ctx, "idle");
    }
  });

  pi.on("model_select", (event) => {
    invalidateScopeProjectionCapture(activePair);
    if (activePair?.candidateSet) {
      activePair.candidateSet.keepProvider = event.model.provider === CANDIDATE_PROVIDER_ID;
    }
  });

  pi.on("session_before_tree", () => invalidateScopeProjectionCapture(activePair));
  pi.on("session_before_compact", () => invalidateScopeProjectionCapture(activePair));
  pi.on("context", () => invalidateScopeProjectionCapture(activePair));
  pi.on("context_with_system", () => invalidateScopeProjectionCapture(activePair));
  pi.on("before_provider_request", () => invalidateScopeProjectionCapture(activePair));
  pi.on("message_start", () => invalidateScopeProjectionCapture(activePair));
  pi.on("message_update", () => invalidateScopeProjectionCapture(activePair));
  pi.on("message_end", () => invalidateScopeProjectionCapture(activePair));
  pi.on("tool_execution_start", () => invalidateScopeProjectionCapture(activePair));
  pi.on("tool_execution_end", () => invalidateScopeProjectionCapture(activePair));
  pi.on("thinking_level_select", () => invalidateScopeProjectionCapture(activePair));
  pi.on("agent_start", () => invalidateScopeProjectionCapture(activePair));
  pi.on("agent_end", () => invalidateScopeProjectionCapture(activePair));
  pi.on("agent_before_settle", () => invalidateScopeProjectionCapture(activePair));
  pi.on("input", () => invalidateScopeProjectionCapture(activePair));

  pi.on("session_shutdown", async () => {
    await stopPair("session_shutdown", true);
  });
}
