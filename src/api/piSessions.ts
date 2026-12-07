import { BACKEND_URL } from './backend';
import type { PiCandidateSetEvent, PiPairingClaim, PiSessionSnapshot, PiSessionStreamEvent } from '../types/piSession';

const PI_API_URL = `${BACKEND_URL}/api/pi`;
const MAX_SNAPSHOT_BYTES = 512 * 1024;
const MAX_SSE_EVENT_BYTES = MAX_SNAPSHOT_BYTES + 2 * 1024;
const MAX_CANDIDATE_BYTES = 64 * 1024;
const MAX_CANDIDATE_DELTA_BYTES = 8 * 1024;
const MAX_CANDIDATE_EVENTS = 1024;
const MAX_CANDIDATE_REQUESTED_TOKENS = 256;
const MAX_ENROLLMENT_RESPONSE_BYTES = 2 * 1024;
const UUID_V4_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const CANDIDATE_ERROR_CODES = new Set([
  'endpoint_unavailable',
  'model_unavailable',
  'context_limit',
  'capability_unavailable',
  'provider_error',
  'output_limit',
  'request_timeout',
  'branch_timeout',
  'set_timeout',
  'stale_session',
  'user_cancelled',
]);

function requestSignal(signal: AbortSignal | undefined, timeoutMs: number): AbortSignal {
  const timeout = AbortSignal.timeout(timeoutMs);
  return signal ? AbortSignal.any([signal, timeout]) : timeout;
}

export class PiSessionApiError extends Error {
  constructor(message: string, public readonly statusCode?: number) {
    super(message);
    this.name = 'PiSessionApiError';
  }
}

export interface PiConversationEnrollmentChallenge {
  attemptId: string;
  expiresAtMs: number;
}

export interface PiConversationEnrollmentIssueRequest {
  attemptId: string;
  enrollmentConsentVersion: 1;
}

export interface PiConversationResourceCredentialIssue {
  attemptId: string;
  resourceId: string;
  secret: string;
  expiresAtMs: number;
}

export type PiConversationEnrollmentActivationStatus = 'activated' | 'already-activated';
export type PiConversationEnrollmentStatus = 'pending' | 'active' | 'revoked' | 'expired';

export interface PiConversationEnrollmentStatusProof {
  attemptId: string;
  resourceId: string;
  secret: string;
}

export interface PiConversationResourceRevocationProof {
  resourceId: string;
  secret: string;
}

function isEnrollmentRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function hasExactKeys(value: Record<string, unknown>, keys: string[]): boolean {
  const actual = Object.keys(value).sort();
  const expected = [...keys].sort();
  return actual.length === expected.length && actual.every((key, index) => key === expected[index]);
}

function isSafeEnrollmentExpiry(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) >= 0;
}

function isCanonicalEnrollmentSecret(value: unknown): value is string {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(value)) return false;
  try {
    const decoded = atob(value.replace(/-/g, '+').replace(/_/g, '/') + '=');
    return decoded.length === 32 &&
      btoa(decoded).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '') === value;
  } catch {
    return false;
  }
}

async function enrollmentRequest(path: string, body: unknown, capability?: string): Promise<unknown> {
  let response: Response;
  try {
    const headers: Record<string, string> = { Accept: 'application/json', 'Content-Type': 'application/json' };
    if (capability !== undefined) headers.Authorization = `Bearer ${capability}`;
    response = await fetch(`${PI_API_URL}${path}`, {
      method: 'POST',
      headers,
      credentials: 'omit',
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(5_000),
      body: JSON.stringify(body),
    });
  } catch {
    throw new PiSessionApiError('Conversation enrollment request failed.');
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined);
    throw new PiSessionApiError('Conversation enrollment request failed.', response.status);
  }
  const reader = response.body?.getReader();
  if (!reader) throw new PiSessionApiError('Conversation enrollment response is invalid.', response.status);
  const chunks: Uint8Array[] = [];
  let responseBytes = 0;
  let exceededLimit = false;
  try {
    while (true) {
      const result = await reader.read();
      if (result.done) break;
      responseBytes += result.value.byteLength;
      if (responseBytes > MAX_ENROLLMENT_RESPONSE_BYTES) {
        exceededLimit = true;
        await reader.cancel().catch(() => undefined);
        break;
      }
      chunks.push(result.value);
    }
  } catch {
    await reader.cancel().catch(() => undefined);
    throw new PiSessionApiError('Conversation enrollment response is invalid.', response.status);
  } finally {
    reader.releaseLock();
  }
  if (exceededLimit) {
    throw new PiSessionApiError('Conversation enrollment response is invalid.', response.status);
  }
  const bytes = new Uint8Array(responseBytes);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) as unknown;
  } catch {
    throw new PiSessionApiError('Conversation enrollment response is invalid.', response.status);
  }
  return parsed;
}

function parseSnapshot(value: unknown): PiSessionSnapshot {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new PiSessionApiError('Pi session snapshot is invalid.');
  }
  const snapshot = value as Partial<PiSessionSnapshot>;
  if (snapshot.protocolVersion !== 1 || typeof snapshot.pairingId !== 'string' ||
      typeof snapshot.bridgeId !== 'string' || typeof snapshot.sessionId !== 'string' ||
      typeof snapshot.pairEpoch !== 'string' || !Number.isSafeInteger(snapshot.sequence) ||
      (snapshot.sequence ?? -1) < 0 ||
      !['idle', 'running', 'sync_limited'].includes(String(snapshot.state)) ||
      !Number.isSafeInteger(snapshot.entryCount) || (snapshot.entryCount ?? -1) < 0 ||
      !Array.isArray(snapshot.entries) || snapshot.entries.length > 200) {
    throw new PiSessionApiError('Pi session snapshot is invalid.');
  }
  const validEntries = snapshot.entries.every((entry) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return false;
    return Object.keys(entry).every((key) => ['id', 'parentId', 'role', 'text'].includes(key)) &&
      typeof entry.id === 'string' && entry.id.length <= 128 &&
      (entry.parentId === null || (typeof entry.parentId === 'string' && entry.parentId.length <= 128)) &&
      (entry.role === 'user' || entry.role === 'assistant') &&
      typeof entry.text === 'string';
  });
  if (!validEntries || (snapshot.state === 'sync_limited'
      ? snapshot.entries.length !== 0
      : snapshot.entryCount !== snapshot.entries.length)) {
    throw new PiSessionApiError('Pi session snapshot is invalid.');
  }
  return snapshot as PiSessionSnapshot;
}

async function readSnapshotResponse(response: Response): Promise<PiSessionSnapshot> {
  const text = await response.text();
  if (new TextEncoder().encode(text).byteLength > MAX_SNAPSHOT_BYTES) {
    throw new PiSessionApiError('Pi session snapshot exceeded its size limit.');
  }
  try {
    return parseSnapshot(JSON.parse(text) as unknown);
  } catch (error) {
    if (error instanceof PiSessionApiError) throw error;
    throw new PiSessionApiError('Pi session snapshot is invalid.');
  }
}

async function readError(response: Response): Promise<PiSessionApiError> {
  const body = await response.json().catch(() => ({})) as { error?: string };
  const message = body.error || `Pi session request failed (${response.status})`;
  return new PiSessionApiError(message, response.status);
}

async function streamError(response: Response): Promise<PiSessionApiError> {
  await response.body?.cancel().catch(() => undefined);
  return new PiSessionApiError(`Pi session stream request failed (${response.status}).`, response.status);
}

function parseCandidateEvent(value: unknown): PiCandidateSetEvent {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new PiSessionApiError('Pi candidate event is invalid.');
  }
  const event = value as Partial<PiCandidateSetEvent>;
  const isStreamingControlUpdate = event.state === 'streaming' &&
    (event.cancelRequested === true || event.setStopRequested === true);
  const allowedKeys = ['type', 'pairingId', 'bridgeId', 'sessionId', 'pairEpoch', 'setId', 'setGeneration',
    'baseEntryId', 'snapshotSequence', 'branchId', 'branchIndex', 'branchCount', 'branchSequence',
    'setState', 'state', 'setStopRequested', 'outputExpired', 'cancelRequested', 'modelId', 'requestedTokensPerBranch',
    'requestedTokensTotal', 'delta', 'text', 'errorCode', 'setErrorCode', 'replay'];
  if (event.type !== 'candidate' || typeof event.pairingId !== 'string' ||
      typeof event.bridgeId !== 'string' || typeof event.sessionId !== 'string' ||
      typeof event.pairEpoch !== 'string' || typeof event.setId !== 'string' ||
      !Number.isSafeInteger(event.setGeneration) || (event.setGeneration ?? 0) < 1 ||
      typeof event.branchId !== 'string' ||
      typeof event.baseEntryId !== 'string' || typeof event.modelId !== 'string' ||
      !Number.isSafeInteger(event.snapshotSequence) || (event.snapshotSequence ?? -1) < 0 ||
      !Number.isSafeInteger(event.branchIndex) || (event.branchIndex ?? -1) < 0 || (event.branchIndex ?? 2) > 1 ||
      (event.branchCount !== 1 && event.branchCount !== 2) || (event.branchIndex ?? 2) >= (event.branchCount ?? 0) ||
      !Number.isSafeInteger(event.branchSequence) || (event.branchSequence ?? -1) < 0 ||
      (event.branchSequence ?? MAX_CANDIDATE_EVENTS) >= MAX_CANDIDATE_EVENTS ||
      !['active', 'stopping', 'completed', 'stopped', 'error'].includes(String(event.setState)) ||
      !['queued', 'pending', 'streaming', 'completed', 'cancelled', 'error'].includes(String(event.state)) ||
      typeof event.setStopRequested !== 'boolean' || typeof event.outputExpired !== 'boolean' ||
      typeof event.cancelRequested !== 'boolean' ||
      !Number.isSafeInteger(event.requestedTokensPerBranch) || (event.requestedTokensPerBranch ?? 0) < 1 ||
      (event.requestedTokensPerBranch ?? 129) > 128 ||
      !Number.isSafeInteger(event.requestedTokensTotal) ||
      event.requestedTokensTotal !== (event.requestedTokensPerBranch ?? 0) * (event.branchCount ?? 0) ||
      (event.requestedTokensTotal ?? MAX_CANDIDATE_REQUESTED_TOKENS + 1) > MAX_CANDIDATE_REQUESTED_TOKENS ||
      (event.delta !== undefined && typeof event.delta !== 'string') ||
      (event.text !== undefined && typeof event.text !== 'string') ||
      (event.replay !== undefined && typeof event.replay !== 'boolean') ||
      Object.keys(value).some((key) => !allowedKeys.includes(key)) ||
      (event.errorCode !== undefined && !CANDIDATE_ERROR_CODES.has(event.errorCode)) ||
      (event.setErrorCode !== undefined && !CANDIDATE_ERROR_CODES.has(event.setErrorCode)) ||
      (event.replay ? (typeof event.text !== 'string' || event.delta !== undefined) : event.text !== undefined) ||
      (event.state !== 'streaming' && event.delta !== undefined) ||
      (event.state === 'queued' && (event.branchSequence !== 0 || event.delta !== undefined || event.errorCode !== undefined)) ||
      (event.state === 'pending' && (event.delta !== undefined || event.errorCode !== undefined)) ||
      (event.state === 'streaming' &&
        (event.errorCode !== undefined ||
          (isStreamingControlUpdate
            ? (event.cancelRequested !== true || event.delta !== undefined)
            : (!event.replay && (typeof event.delta !== 'string' || event.delta.length === 0))))) ||
      (event.state === 'error' && event.errorCode === undefined) ||
      (event.state === 'completed' && event.errorCode !== undefined) ||
      (event.outputExpired && (!event.replay || event.delta !== undefined || event.text !== ''))) {
    throw new PiSessionApiError('Pi candidate event is invalid.');
  }
  const eventBytes = new TextEncoder().encode(JSON.stringify(event)).byteLength;
  if (eventBytes > MAX_CANDIDATE_BYTES * 6 + 4 * 1024 ||
      (event.delta !== undefined && new TextEncoder().encode(event.delta).byteLength > MAX_CANDIDATE_DELTA_BYTES) ||
      (event.text !== undefined && new TextEncoder().encode(event.text).byteLength > MAX_CANDIDATE_BYTES)) {
    throw new PiSessionApiError('Pi candidate event exceeded its size limit.');
  }
  return event as PiCandidateSetEvent;
}

export async function claimPiPairingCode(code: string, signal?: AbortSignal): Promise<PiPairingClaim> {
  const response = await fetch(`${PI_API_URL}/pairings/claim`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    credentials: 'omit',
    cache: 'no-store',
    signal: requestSignal(signal, 5_000),
    body: JSON.stringify({ code, consentToVisibleText: true, consentVersion: 1 }),
  });
  if (!response.ok) throw await readError(response);
  const value = await response.json() as unknown;
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new PiSessionApiError('Pairing response is invalid.');
  }
  const claim = value as Partial<PiPairingClaim>;
  if (typeof claim.capability !== 'string' || !/^[0-9a-f]{64}$/.test(claim.capability) ||
      !Number.isSafeInteger(claim.expiresAt) || typeof claim.pairingId !== 'string' ||
      typeof claim.bridgeId !== 'string' || typeof claim.sessionId !== 'string' ||
      typeof claim.pairEpoch !== 'string' ||
      claim.scope !== 'visible-branch-and-turn-text') {
    throw new PiSessionApiError('Pairing response is invalid.');
  }
  return claim as PiPairingClaim;
}

export async function cancelPiPairingCode(code: string): Promise<void> {
  const response = await fetch(`${PI_API_URL}/pairings/cancel`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    credentials: 'omit',
    cache: 'no-store',
    signal: AbortSignal.timeout(3_000),
    body: JSON.stringify({ code }),
  });
  if (!response.ok) throw await readError(response);
}

export async function requestConversationEnrollmentChallenge(
  capability: string,
): Promise<PiConversationEnrollmentChallenge> {
  const value = await enrollmentRequest('/conversation-enrollment/challenges', {}, capability);
  if (!isEnrollmentRecord(value) || !hasExactKeys(value, ['attemptId', 'expiresAtMs']) ||
      typeof value.attemptId !== 'string' || !UUID_V4_PATTERN.test(value.attemptId) ||
      !isSafeEnrollmentExpiry(value.expiresAtMs)) {
    throw new PiSessionApiError('Conversation enrollment response is invalid.');
  }
  return { attemptId: value.attemptId, expiresAtMs: value.expiresAtMs };
}

export async function issueConversationResourceCredential(
  capability: string,
  confirmation: PiConversationEnrollmentIssueRequest,
): Promise<PiConversationResourceCredentialIssue> {
  if (!isEnrollmentRecord(confirmation) || typeof confirmation.attemptId !== 'string' ||
      !UUID_V4_PATTERN.test(confirmation.attemptId) || confirmation.enrollmentConsentVersion !== 1) {
    throw new PiSessionApiError('Conversation enrollment confirmation is invalid.');
  }
  const value = await enrollmentRequest('/conversation-enrollment/issue', {
    attemptId: confirmation.attemptId,
    enrollmentConsentVersion: confirmation.enrollmentConsentVersion,
  }, capability);
  if (!isEnrollmentRecord(value) || !hasExactKeys(value, ['attemptId', 'resourceId', 'secret', 'expiresAtMs']) ||
      value.attemptId !== confirmation.attemptId || typeof value.resourceId !== 'string' ||
      !UUID_V4_PATTERN.test(value.resourceId) || !isCanonicalEnrollmentSecret(value.secret) ||
      !isSafeEnrollmentExpiry(value.expiresAtMs)) {
    throw new PiSessionApiError('Conversation enrollment response is invalid.');
  }
  return {
    attemptId: value.attemptId,
    resourceId: value.resourceId,
    secret: value.secret,
    expiresAtMs: value.expiresAtMs,
  };
}

export async function activateConversationResourceCredential(
  capability: string,
  input: Pick<PiConversationResourceCredentialIssue, 'attemptId' | 'resourceId' | 'secret'>,
): Promise<PiConversationEnrollmentActivationStatus> {
  if (!isEnrollmentRecord(input) || typeof input.attemptId !== 'string' || typeof input.resourceId !== 'string' ||
      !UUID_V4_PATTERN.test(input.attemptId) || !UUID_V4_PATTERN.test(input.resourceId) ||
      !isCanonicalEnrollmentSecret(input.secret)) {
    throw new PiSessionApiError('Conversation enrollment activation is invalid.');
  }
  const value = await enrollmentRequest('/conversation-enrollment/activate', {
    attemptId: input.attemptId,
    resourceId: input.resourceId,
    secret: input.secret,
  }, capability);
  if (!isEnrollmentRecord(value) || !hasExactKeys(value, ['status']) ||
      (value.status !== 'activated' && value.status !== 'already-activated')) {
    throw new PiSessionApiError('Conversation enrollment response is invalid.');
  }
  return value.status;
}

export async function getConversationEnrollmentStatus(
  proof: PiConversationEnrollmentStatusProof,
): Promise<PiConversationEnrollmentStatus> {
  if (!isEnrollmentRecord(proof) || typeof proof.attemptId !== 'string' || typeof proof.resourceId !== 'string' ||
      !UUID_V4_PATTERN.test(proof.attemptId) || !UUID_V4_PATTERN.test(proof.resourceId) ||
      !isCanonicalEnrollmentSecret(proof.secret)) {
    throw new PiSessionApiError('Conversation enrollment status proof is invalid.');
  }
  const value = await enrollmentRequest('/conversation-enrollment/status', {
    attemptId: proof.attemptId,
    resourceId: proof.resourceId,
    secret: proof.secret,
  });
  if (!isEnrollmentRecord(value) || !hasExactKeys(value, ['status']) ||
      (value.status !== 'pending' && value.status !== 'active' && value.status !== 'revoked' && value.status !== 'expired')) {
    throw new PiSessionApiError('Conversation enrollment response is invalid.');
  }
  return value.status;
}

export async function revokeConversationResourceCredential(
  proof: PiConversationResourceRevocationProof,
): Promise<'revoked'> {
  if (!isEnrollmentRecord(proof) || typeof proof.resourceId !== 'string' ||
      !UUID_V4_PATTERN.test(proof.resourceId) || !isCanonicalEnrollmentSecret(proof.secret)) {
    throw new PiSessionApiError('Conversation resource revocation proof is invalid.');
  }
  const value = await enrollmentRequest('/conversation-enrollment/revoke', {
    resourceId: proof.resourceId,
    secret: proof.secret,
  });
  if (!isEnrollmentRecord(value) || !hasExactKeys(value, ['status']) || value.status !== 'revoked') {
    throw new PiSessionApiError('Conversation enrollment response is invalid.');
  }
  return 'revoked';
}

export async function getPiSessionSnapshot(capability: string, signal?: AbortSignal): Promise<PiSessionSnapshot | null> {
  const response = await fetch(`${PI_API_URL}/sessions/snapshot`, {
    headers: { Accept: 'application/json', Authorization: `Bearer ${capability}` },
    credentials: 'omit',
    cache: 'no-store',
    signal: requestSignal(signal, 5_000),
  });
  if (response.status === 204) return null;
  if (!response.ok) throw await readError(response);
  return await readSnapshotResponse(response);
}

export async function revokePiSession(capability: string): Promise<void> {
  const response = await fetch(`${PI_API_URL}/sessions/revoke`, {
    method: 'POST',
    headers: { Accept: 'application/json', Authorization: `Bearer ${capability}` },
    credentials: 'omit',
    cache: 'no-store',
    signal: AbortSignal.timeout(3_000),
  });
  if (!response.ok && response.status !== 410) throw await readError(response);
}

export async function cancelPiCandidate(
  capability: string,
  pairingId: string,
  setId: string,
  setGeneration: number,
  pairEpoch: string,
  branchId?: string,
  stopSet = false,
): Promise<void> {
  const response = await fetch(`${PI_API_URL}/sessions/candidates/cancel`, {
    method: 'POST',
    headers: { Accept: 'application/json', Authorization: `Bearer ${capability}`, 'Content-Type': 'application/json' },
    credentials: 'omit',
    cache: 'no-store',
    signal: AbortSignal.timeout(3_000),
    body: JSON.stringify({ pairingId, setId, setGeneration, pairEpoch, ...(branchId ? { branchId } : {}), ...(stopSet ? { stopSet: true } : {}) }),
  });
  if (!response.ok && response.status !== 410) throw await readError(response);
}

export async function sendPiSessionHeartbeat(capability: string, signal?: AbortSignal): Promise<void> {
  const response = await fetch(`${PI_API_URL}/sessions/client-heartbeat`, {
    method: 'POST',
    headers: { Accept: 'application/json', Authorization: `Bearer ${capability}` },
    credentials: 'omit',
    cache: 'no-store',
    signal: requestSignal(signal, 5_000),
  });
  if (!response.ok) throw await readError(response);
}

export async function readPiSessionStream(
  capability: string,
  signal: AbortSignal,
  onEvent: (event: PiSessionStreamEvent) => void,
): Promise<void> {
  const connectController = new AbortController();
  const connectTimeout = setTimeout(() => connectController.abort(), 5_000);
  let response: Response;
  try {
    response = await fetch(`${PI_API_URL}/sessions/stream`, {
      headers: { Accept: 'text/event-stream', Authorization: `Bearer ${capability}` },
      credentials: 'omit',
      cache: 'no-store',
      signal: AbortSignal.any([signal, connectController.signal]),
    });
  } finally {
    clearTimeout(connectTimeout);
  }
  if (!response.ok) throw await streamError(response);
  if (!response.body) throw new PiSessionApiError('Pi session stream is not available.');

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let eventName = '';
  let dataLines: string[] = [];
  let eventBytes = 0;

  const dispatch = () => {
    if (dataLines.length === 0) {
      eventName = '';
      eventBytes = 0;
      return;
    }
    const eventData = dataLines.join('\n');
    if (new TextEncoder().encode(eventData).byteLength > MAX_SNAPSHOT_BYTES) {
      throw new PiSessionApiError('Pi session event exceeded its size limit.');
    }
    const payload = JSON.parse(eventData) as unknown;
    if (eventName === 'snapshot') onEvent({ type: 'snapshot', snapshot: parseSnapshot(payload) });
    else if (eventName === 'candidate') onEvent(parseCandidateEvent(payload));
    else if (eventName === 'revoked' && payload && typeof payload === 'object') {
      const revoked = payload as { pairingId?: unknown; reason?: unknown };
      if (typeof revoked.pairingId === 'string') {
        onEvent({
          type: 'revoked',
          pairingId: revoked.pairingId,
          reason: typeof revoked.reason === 'string' ? revoked.reason : 'revoked',
        });
      }
    }
    eventName = '';
    dataLines = [];
    eventBytes = 0;
  };

  let terminalError: unknown;
  try {
    while (!signal.aborted) {
      const result = await reader.read();
      if (result.done) break;
      buffer += decoder.decode(result.value, { stream: true });
      let lineEnd = buffer.indexOf('\n');
      while (lineEnd >= 0) {
        const line = buffer.slice(0, lineEnd).replace(/\r$/, '');
        buffer = buffer.slice(lineEnd + 1);
        if (line.length === 0) dispatch();
        else {
          eventBytes += new TextEncoder().encode(line).byteLength + 1;
          if (eventBytes > MAX_SSE_EVENT_BYTES) {
            throw new PiSessionApiError('Pi session event exceeded its size limit.');
          }
          if (line.startsWith('event:')) eventName = line.slice(6).trim();
          else if (line.startsWith('data:')) dataLines.push(line.slice(5).trimStart());
        }
        lineEnd = buffer.indexOf('\n');
      }
      if (new TextEncoder().encode(buffer).byteLength > MAX_SSE_EVENT_BYTES) {
        throw new PiSessionApiError('Pi session event exceeded its size limit.');
      }
    }
  } catch (error) {
    terminalError = error;
    throw error;
  } finally {
    if (signal.aborted || terminalError) await reader.cancel(terminalError).catch(() => undefined);
    reader.releaseLock();
  }
}
