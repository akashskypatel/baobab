import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { OutgoingHttpHeaders, ServerResponse } from 'node:http';
import type Database from 'better-sqlite3';
import type { FastifyInstance, FastifyPluginOptions, FastifyReply, FastifyRequest } from 'fastify';
import { getDb } from '../db/index.js';
import { revokeConversationResourceCapability } from '../db/conversation-resource-capabilities.js';
import { createConversationResourceEnrollmentRepository } from '../db/conversation-resource-enrollments.js';
import type { CurrentEnrollmentPairFacts } from '../db/conversation-resource-enrollments.js';
import { createConversationEnrollmentChallengeStore } from '../services/conversation-enrollment-challenges.js';

type PairState = 'pending' | 'approved';
type SessionState = 'idle' | 'running' | 'sync_limited';
type SessionRole = 'user' | 'assistant';
type CandidateBranchState = 'queued' | 'pending' | 'streaming' | 'completed' | 'cancelled' | 'error';
type CandidateSetState = 'active' | 'stopping' | 'completed' | 'stopped' | 'error';
type CandidateState = Exclude<CandidateBranchState, 'queued'>;
type CandidateErrorCode = 'endpoint_unavailable' | 'model_unavailable' | 'context_limit' | 'capability_unavailable' | 'provider_error' | 'output_limit' | 'request_timeout' | 'branch_timeout' | 'set_timeout' | 'stale_session' | 'user_cancelled';

interface PairRegistration {
  protocolVersion: 1;
  pairingId: string;
  bridgeId: string;
  sessionId: string;
  pairingCodeHash: string;
  bridgeTokenHash: string;
}

interface SessionEntry {
  id: string;
  parentId: string | null;
  role: SessionRole;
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
  entries: SessionEntry[];
}

interface PairRecord {
  pairingId: string;
  bridgeId: string;
  sessionId: string;
  state: PairState;
  pairingCodeHash: string;
  cancellationCodeHash?: string;
  bridgeTokenHash: string;
  browserCapabilityHash?: string;
  browserCapabilityExpiresAt?: number;
  pairEpoch: string;
  pairingExpiresAt: number;
  bridgeLeaseExpiresAt: number;
  browserLeaseExpiresAt: number;
  lastSequence: number;
  candidateSetGeneration: number;
  snapshot?: SessionSnapshot;
  candidateSet?: CandidateSetRecord;
  subscribers: Set<ServerResponse>;
}

interface CandidateSetRecord {
  setId: string;
  generation: number;
  baseEntryId: string;
  snapshotSequence: number;
  modelId: string;
  branchCount: 1 | 2;
  requestedTokensPerBranch: number;
  requestedTokensTotal: number;
  state: CandidateSetState;
  stopRequested: boolean;
  outputExpired: boolean;
  deadlineAt: number;
  totalBytes: number;
  eventCount: number;
  branches: CandidateBranchRecord[];
  errorCode?: CandidateErrorCode;
}

interface CandidateBranchRecord {
  branchId: string;
  branchIndex: number;
  state: CandidateBranchState;
  sequence: number;
  text: string;
  byteLength: number;
  eventCount: number;
  startedAt: number | null;
  cancelRequested: boolean;
  errorCode?: CandidateErrorCode;
}

interface CandidateTombstone {
  pairingId: string;
  expiresAt: number;
}

interface RequestBucket {
  start: number;
  count: number;
}

interface CancelledPairingCode {
  pairingId?: string;
  expiresAt: number;
}

const PAIRING_TTL_MS = 5 * 60_000;
const BROWSER_CAPABILITY_TTL_MS = 15 * 60_000;
const PAIR_LEASE_TTL_MS = 90_000;
const SWEEP_INTERVAL_MS = 10_000;
const MAX_PENDING_PAIRS = 8;
const MAX_CANCELLED_PAIRING_CODES = 32;
const MAX_SNAPSHOT_BYTES = 512 * 1024;
const MAX_SNAPSHOT_ENTRIES = 200;
const MAX_SSE_BUFFER_BYTES = 1024 * 1024;
const MAX_CANDIDATE_BYTES = 64 * 1024;
const MAX_CANDIDATE_SET_BYTES = 128 * 1024;
const MAX_CANDIDATE_DELTA_BYTES = 8 * 1024;
const MAX_CANDIDATE_EVENTS = 1024;
const MAX_CANDIDATE_SET_EVENTS = 2048;
const MAX_CANDIDATE_BRANCH_DURATION_MS = 120_000;
const MAX_CANDIDATE_SET_DURATION_MS = 240_000;
const MAX_CANDIDATE_BRANCHES = 2;
const MAX_CANDIDATE_OUTPUT_TOKENS = 128;
const MAX_CANDIDATE_REQUESTED_TOKENS = 256;
const MAX_CANDIDATE_STARTS_PER_MINUTE = 6;
const MAX_CANDIDATE_STATUS_REQUESTS_PER_MINUTE = 180;
const MAX_CANDIDATE_CANCELS_PER_MINUTE = 12;
const CANDIDATE_ERROR_CODES = new Set<CandidateErrorCode>([
  'endpoint_unavailable', 'model_unavailable', 'context_limit', 'capability_unavailable',
  'provider_error', 'output_limit', 'request_timeout', 'branch_timeout', 'set_timeout',
  'stale_session', 'user_cancelled',
]);
const MAX_CANCELLED_CANDIDATES = 256;
const MAX_REGISTER_REQUESTS_PER_MINUTE = 5;
const MAX_CLAIM_ATTEMPTS_PER_MINUTE = 5;
const allowedHosts = new Set(['localhost:3001', '127.0.0.1:3001']);

const pairs = new Map<string, PairRecord>();
const pairingByCodeHash = new Map<string, string>();
const pairingByCancelHash = new Map<string, string>();
const pairingByBridgeHash = new Map<string, string>();
const pairingByBrowserHash = new Map<string, string>();
const requestBuckets = new Map<string, RequestBucket>();
const cancelledPairingCodes = new Map<string, CancelledPairingCode>();
const cancelledBridgeTokens = new Map<string, CancelledPairingCode>();
const cancelledCandidates = new Map<string, CandidateTombstone>();

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function normalizeCode(value: string): string {
  return value.replaceAll('-', '').trim().toUpperCase();
}

function isHex(value: unknown, length: number): value is string {
  return typeof value === 'string' && value.length === length && /^[0-9a-f]+$/i.test(value);
}

function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function hasOnlyKeys(value: Record<string, unknown>, keys: string[]): boolean {
  return Object.keys(value).every((key) => keys.includes(key));
}

function allowRequest(key: string, limit: number): boolean {
  const now = Date.now();
  const bucket = requestBuckets.get(key);
  if (!bucket || now - bucket.start >= 60_000) {
    requestBuckets.set(key, { start: now, count: 1 });
    return true;
  }
  if (bucket.count >= limit) return false;
  bucket.count += 1;
  return true;
}

function bearer(request: FastifyRequest): string | null {
  const header = request.headers.authorization;
  if (!header?.startsWith('Bearer ')) return null;
  const value = header.slice(7).trim();
  return value.length >= 32 && value.length <= 128 ? value : null;
}

function lookupByBridgeToken(token: string): PairRecord | undefined {
  const pairingId = pairingByBridgeHash.get(sha256(token));
  return pairingId ? pairs.get(pairingId) : undefined;
}

function lookupByBrowserToken(token: string): PairRecord | undefined {
  const pairingId = pairingByBrowserHash.get(sha256(token));
  return pairingId ? pairs.get(pairingId) : undefined;
}

function rejectNonLocalHost(request: FastifyRequest, reply: FastifyReply): boolean {
  const host = request.headers.host?.toLowerCase();
  if (host && allowedHosts.has(host)) return false;
  reply.code(403).send({ error: 'local_host_required' });
  return true;
}

function sendSse(response: ServerResponse, event: string, payload: unknown, sequence?: number): boolean {
  if (response.destroyed || response.writableEnded) return false;
  const data = JSON.stringify(payload);
  const message = (sequence === undefined ? '' : `id: ${sequence}\n`) + `event: ${event}\ndata: ${data}\n\n`;
  if (response.writableLength + Buffer.byteLength(message) > MAX_SSE_BUFFER_BYTES) {
    response.end();
    return false;
  }
  response.write(message);
  return true;
}

function publish(pair: PairRecord, event: string, payload: unknown, sequence?: number): void {
  for (const subscriber of pair.subscribers) {
    if (!sendSse(subscriber, event, payload, sequence)) pair.subscribers.delete(subscriber);
  }
}

function candidatePayload(pair: PairRecord, set: CandidateSetRecord, branch: CandidateBranchRecord, options?: {
  delta?: string;
  replay?: boolean;
}): Record<string, unknown> {
  return {
    type: 'candidate',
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
    branchCount: set.branchCount,
    branchSequence: branch.sequence,
    setState: set.state,
    state: branch.state,
    setStopRequested: set.stopRequested,
    outputExpired: set.outputExpired,
    cancelRequested: branch.cancelRequested,
    modelId: set.modelId,
    requestedTokensPerBranch: set.requestedTokensPerBranch,
    requestedTokensTotal: set.requestedTokensTotal,
    ...(options?.delta !== undefined ? { delta: options.delta } : {}),
    ...(options?.replay ? { text: branch.text, replay: true } : {}),
    ...(branch.errorCode ? { errorCode: branch.errorCode } : {}),
  };
}

function isActiveCandidate(branch: CandidateBranchRecord): boolean {
  return branch.state === 'pending' || branch.state === 'streaming';
}

function isTerminalCandidate(branch: CandidateBranchRecord): boolean {
  return branch.state === 'completed' || branch.state === 'cancelled' || branch.state === 'error';
}

function reservedCandidateSetEvents(set: CandidateSetRecord, startingBranchId?: string): number {
  return set.branches.reduce((total, branch) => {
    if (isTerminalCandidate(branch)) return total;
    return total + (branch.branchId === startingBranchId || isActiveCandidate(branch) ? 2 : 1);
  }, 0);
}

function candidateSetKey(pairingId: string, setId: string): string {
  return pairingId + ':' + setId;
}

function rememberCandidateTerminal(pairingId: string, setId: string): boolean {
  const key = candidateSetKey(pairingId, setId);
  if (cancelledCandidates.size >= MAX_CANCELLED_CANDIDATES && !cancelledCandidates.has(key)) return false;
  cancelledCandidates.set(key, { pairingId, expiresAt: Date.now() + PAIRING_TTL_MS });
  return true;
}

function refreshCandidateSetState(set: CandidateSetRecord): void {
  if (set.errorCode && set.branches.every(isTerminalCandidate)) {
    set.state = 'error';
    return;
  }
  if (set.errorCode) {
    set.state = 'stopping';
    return;
  }
  if (set.branches.every(isTerminalCandidate)) {
    set.state = set.stopRequested ? 'stopped' : 'completed';
  } else {
    set.state = set.stopRequested ? 'stopping' : 'active';
  }
}

function publishCandidateBranch(
  pair: PairRecord,
  set: CandidateSetRecord,
  branch: CandidateBranchRecord,
  options?: { delta?: string; replay?: boolean },
): void {
  publish(pair, 'candidate', candidatePayload(pair, set, branch, options));
}

function terminalizeCandidateBranch(
  pair: PairRecord,
  set: CandidateSetRecord,
  branch: CandidateBranchRecord,
  state: 'completed' | 'cancelled' | 'error',
  errorCode?: CandidateErrorCode,
): void {
  if (isTerminalCandidate(branch)) return;
  branch.state = state;
  branch.sequence += 1;
  branch.eventCount += 1;
  set.eventCount += 1;
  branch.cancelRequested = false;
  branch.errorCode = errorCode;
  refreshCandidateSetState(set);
  publishCandidateBranch(pair, set, branch);
  if (set.state !== 'active' && set.state !== 'stopping') rememberCandidateTerminal(pair.pairingId, set.setId);
}

function clearCandidateSetOutput(pair: PairRecord, set: CandidateSetRecord): void {
  if (set.outputExpired) return;
  set.outputExpired = true;
  set.totalBytes = 0;
  for (const branch of set.branches) {
    branch.text = '';
    branch.byteLength = 0;
  }
  rememberCandidateTerminal(pair.pairingId, set.setId);
  for (const branch of set.branches) publishCandidateBranch(pair, set, branch, { replay: true });
}

function failCandidateSet(pair: PairRecord, set: CandidateSetRecord, errorCode: CandidateErrorCode): void {
  set.stopRequested = true;
  set.errorCode = errorCode;
  for (const branch of set.branches) {
    if (isActiveCandidate(branch)) {
      terminalizeCandidateBranch(pair, set, branch, 'error', errorCode);
    } else if (branch.state === 'queued') {
      terminalizeCandidateBranch(pair, set, branch, 'cancelled', errorCode);
    }
  }
  refreshCandidateSetState(set);
  rememberCandidateTerminal(pair.pairingId, set.setId);
}

function stopCandidateSet(pair: PairRecord, set: CandidateSetRecord, errorCode: CandidateErrorCode): void {
  if (set.state === 'completed' || set.state === 'stopped' || set.state === 'error') return;
  set.stopRequested = true;
  for (const branch of set.branches) {
    if (isActiveCandidate(branch) && !branch.cancelRequested) {
      branch.cancelRequested = true;
      branch.sequence += 1;
      branch.eventCount += 1;
      set.eventCount += 1;
      publishCandidateBranch(pair, set, branch);
    } else if (branch.state === 'queued') {
      terminalizeCandidateBranch(pair, set, branch, 'cancelled', errorCode);
    }
  }
  refreshCandidateSetState(set);
}

function expireCandidateSet(pair: PairRecord, set: CandidateSetRecord): void {
  if (!set.outputExpired && (set.state === 'active' || set.state === 'stopping')) {
    failCandidateSet(pair, set, 'set_timeout');
  }
  clearCandidateSetOutput(pair, set);
}

function revokePair(pair: PairRecord, reason: string): void {
  if (pair.candidateSet) {
    const candidateSet = pair.candidateSet;
    stopCandidateSet(pair, candidateSet, 'stale_session');
    clearCandidateSetOutput(pair, candidateSet);
  }
  publish(pair, 'revoked', { pairingId: pair.pairingId, reason });
  for (const subscriber of pair.subscribers) subscriber.end();
  pairingByCodeHash.delete(pair.pairingCodeHash);
  const codeHash = pair.cancellationCodeHash || pair.pairingCodeHash;
  if (codeHash) {
    pairingByCodeHash.delete(codeHash);
    pairingByCancelHash.delete(codeHash);
    cancelledPairingCodes.set(codeHash, { pairingId: pair.pairingId, expiresAt: Date.now() + PAIRING_TTL_MS });
  }
  pairingByBridgeHash.delete(pair.bridgeTokenHash);
  cancelledBridgeTokens.set(pair.bridgeTokenHash, { pairingId: pair.pairingId, expiresAt: Date.now() + PAIRING_TTL_MS });
  if (pair.browserCapabilityHash) pairingByBrowserHash.delete(pair.browserCapabilityHash);
  pair.snapshot = undefined;
  pair.candidateSet = undefined;
  for (const [key, tombstone] of cancelledCandidates) {
    if (tombstone.pairingId === pair.pairingId) cancelledCandidates.delete(key);
  }
  pair.subscribers.clear();
  pairs.delete(pair.pairingId);
}

function expirePairs(): void {
  const now = Date.now();
  for (const pair of pairs.values()) {
    const set = pair.candidateSet;
    if (set && !set.outputExpired) {
      if (set.deadlineAt <= now) {
        expireCandidateSet(pair, set);
      } else if (set.state === 'active' || set.state === 'stopping') {
        const active = set.branches.find(isActiveCandidate);
        if (active?.startedAt !== null && active?.startedAt !== undefined &&
            now - active.startedAt >= MAX_CANDIDATE_BRANCH_DURATION_MS) {
          terminalizeCandidateBranch(pair, set, active, 'error', 'branch_timeout');
        }
      }
    }
    if (pair.state === 'pending' && pair.pairingExpiresAt <= now) {
      revokePair(pair, 'pairing_expired');
    } else if (pair.state === 'approved' && (
      pair.bridgeLeaseExpiresAt <= now ||
      pair.browserLeaseExpiresAt <= now ||
      !pair.browserCapabilityExpiresAt ||
      pair.browserCapabilityExpiresAt <= now
    )) {
      revokePair(pair, 'capability_expired');
    }
  }
  for (const [key, bucket] of requestBuckets) {
    if (now - bucket.start >= 60_000) requestBuckets.delete(key);
  }
  for (const [hash, cancellation] of cancelledBridgeTokens) {
    if (cancellation.expiresAt <= now) cancelledBridgeTokens.delete(hash);
  }
  for (const [hash, cancellation] of cancelledPairingCodes) {
    if (cancellation.expiresAt <= now) cancelledPairingCodes.delete(hash);
  }
  for (const [key, tombstone] of cancelledCandidates) {
    if (tombstone.expiresAt <= now) cancelledCandidates.delete(key);
  }
}

function validateEntries(value: unknown): value is SessionEntry[] {
  if (!Array.isArray(value) || value.length > MAX_SNAPSHOT_ENTRIES) return false;
  return value.every((entry) => {
    if (!isObject(entry) || !hasOnlyKeys(entry, ['id', 'parentId', 'role', 'text'])) return false;
    return typeof entry.id === 'string' && entry.id.length <= 128 &&
      (entry.parentId === null || (typeof entry.parentId === 'string' && entry.parentId.length <= 128)) &&
      (entry.role === 'user' || entry.role === 'assistant') &&
      typeof entry.text === 'string';
  });
}

function findBridgePair(request: FastifyRequest, reply: FastifyReply): PairRecord | undefined {
  const token = bearer(request);
  if (!token) {
    reply.code(401).send({ error: 'bridge_capability_required' });
    return undefined;
  }
  const pair = lookupByBridgeToken(token);
  if (!pair) {
    reply.code(401).send({ error: 'bridge_capability_invalid' });
    return undefined;
  }
  if (pair.state === 'pending' && pair.pairingExpiresAt <= Date.now()) {
    revokePair(pair, 'lease_expired');
    reply.code(410).send({ error: 'pair_expired' });
    return undefined;
  }
  return pair;
}

function authorizeBridge(request: FastifyRequest, reply: FastifyReply): PairRecord | undefined {
  const pair = findBridgePair(request, reply);
  if (!pair) return undefined;
  if (pair.state !== 'approved' || pair.bridgeLeaseExpiresAt <= Date.now() ||
      pair.browserLeaseExpiresAt <= Date.now() ||
      !pair.browserCapabilityExpiresAt || pair.browserCapabilityExpiresAt <= Date.now()) {
    if (pair.state === 'approved') revokePair(pair, 'lease_expired');
    reply.code(pair.state === 'pending' ? 409 : 410).send({ error: 'pair_not_active' });
    return undefined;
  }
  return pair;
}

function authorizeBrowser(request: FastifyRequest, reply: FastifyReply): PairRecord | undefined {
  const token = bearer(request);
  if (!token) {
    reply.code(401).send({ error: 'session_capability_required' });
    return undefined;
  }
  const pair = lookupByBrowserToken(token);
  if (!pair) {
    reply.code(401).send({ error: 'session_capability_invalid' });
    return undefined;
  }
  if (pair.state !== 'approved' ||
      !pair.browserCapabilityExpiresAt ||
      pair.browserCapabilityExpiresAt <= Date.now() ||
      pair.bridgeLeaseExpiresAt <= Date.now() ||
      pair.browserLeaseExpiresAt <= Date.now()) {
    revokePair(pair, 'capability_expired');
    reply.code(410).send({ error: 'pair_expired' });
    return undefined;
  }
  return pair;
}

function requestKey(request: FastifyRequest, type: string): string {
  return `${request.ip}:${type}`;
}

interface PiSessionRouteDependencies {
  readonly database?: Database.Database;
  readonly enrollmentChallenges?: ReturnType<typeof createConversationEnrollmentChallengeStore>;
}

function enrollmentPairFacts(pair: PairRecord): CurrentEnrollmentPairFacts {
  return {
    pairingId: pair.pairingId,
    pairEpoch: pair.pairEpoch,
    state: pair.state === 'approved' ? 'active' : 'missing',
    leaseExpiresAtMs: Math.min(pair.browserCapabilityExpiresAt ?? 0, pair.bridgeLeaseExpiresAt, pair.browserLeaseExpiresAt),
  };
}

export async function piSessionRoutes(
  fastify: FastifyInstance,
  _options?: FastifyPluginOptions,
  dependencies: PiSessionRouteDependencies = {},
): Promise<void> {
  const enrollmentChallenges = dependencies.enrollmentChallenges ?? createConversationEnrollmentChallengeStore();
  let enrollmentRepository: ReturnType<typeof createConversationResourceEnrollmentRepository> | undefined;
  function getEnrollmentRepository(): ReturnType<typeof createConversationResourceEnrollmentRepository> | null {
    if (enrollmentRepository) return enrollmentRepository;
    try {
      enrollmentRepository = createConversationResourceEnrollmentRepository(dependencies.database ?? getDb());
      return enrollmentRepository;
    } catch {
      return null;
    }
  }
  const sweep = setInterval(expirePairs, SWEEP_INTERVAL_MS);
  sweep.unref();
  fastify.addHook('onClose', async () => {
    clearInterval(sweep);
    for (const pair of pairs.values()) revokePair(pair, 'server_shutdown');
    pairs.clear();
    pairingByCodeHash.clear();
    pairingByCancelHash.clear();
    pairingByBridgeHash.clear();
    pairingByBrowserHash.clear();
    cancelledPairingCodes.clear();
    cancelledBridgeTokens.clear();
    cancelledCandidates.clear();
  });
  fastify.addHook('preHandler', async (request, reply) => {
    if (rejectNonLocalHost(request, reply)) return reply;
  });

  fastify.post<{ Body: PairRegistration }>('/pairings', { bodyLimit: 8 * 1024 }, async (request, reply) => {
    expirePairs();
    if (!allowRequest(requestKey(request, 'register'), MAX_REGISTER_REQUESTS_PER_MINUTE)) {
      return reply.code(429).send({ error: 'pairing_rate_limited' });
    }
    const body = request.body as unknown;
    if (!isObject(body) || !hasOnlyKeys(body, ['protocolVersion', 'pairingId', 'bridgeId', 'sessionId', 'pairingCodeHash', 'bridgeTokenHash']) ||
        body.protocolVersion !== 1 ||
        typeof body.pairingId !== 'string' || body.pairingId.length > 64 ||
        typeof body.bridgeId !== 'string' || body.bridgeId.length > 64 ||
        typeof body.sessionId !== 'string' || body.sessionId.length > 128 ||
        !isHex(body.pairingCodeHash, 64) || !isHex(body.bridgeTokenHash, 64)) {
      return reply.code(400).send({ error: 'invalid_pairing_request' });
    }
    const registrationCodeHash = body.pairingCodeHash.toLowerCase();
    const cancelledCode = cancelledPairingCodes.get(registrationCodeHash);
    if (cancelledCode) {
      return reply.code(410).send({ error: 'pairing_cancelled' });
    }
    const bridgeTokenHash = body.bridgeTokenHash.toLowerCase();
    const cancellation = cancelledBridgeTokens.get(bridgeTokenHash);
    if (cancellation) {
      return reply.code(410).send({ error: 'pairing_cancelled' });
    }
    if (cancelledPairingCodes.size + pairs.size >= MAX_CANCELLED_PAIRING_CODES ||
        cancelledBridgeTokens.size + pairs.size >= MAX_CANCELLED_PAIRING_CODES) {
      return reply.code(429).send({ error: 'pairing_capacity_reached' });
    }
    if (pairs.size >= MAX_PENDING_PAIRS) return reply.code(429).send({ error: 'pairing_capacity_reached' });
    if (pairs.has(body.pairingId) || pairingByCodeHash.has(registrationCodeHash) ||
        pairingByBridgeHash.has(body.bridgeTokenHash.toLowerCase())) {
      return reply.code(409).send({ error: 'pairing_already_registered' });
    }
    const now = Date.now();
    const pair: PairRecord = {
      pairingId: body.pairingId,
      bridgeId: body.bridgeId,
      sessionId: body.sessionId,
      state: 'pending',
      pairingCodeHash: registrationCodeHash,
      bridgeTokenHash: body.bridgeTokenHash.toLowerCase(),
      pairEpoch: randomUUID(),
      pairingExpiresAt: now + PAIRING_TTL_MS,
      bridgeLeaseExpiresAt: now + PAIRING_TTL_MS,
      browserLeaseExpiresAt: now + PAIRING_TTL_MS,
      lastSequence: 0,
      candidateSetGeneration: 0,
      subscribers: new Set(),
    };
    pairs.set(pair.pairingId, pair);
    pairingByCodeHash.set(pair.pairingCodeHash, pair.pairingId);
    pairingByBridgeHash.set(pair.bridgeTokenHash, pair.pairingId);
    return reply.code(201).send({ pairingId: pair.pairingId, expiresAt: pair.pairingExpiresAt });
  });

  fastify.post<{ Body: { code: string; consentToVisibleText: boolean; consentVersion: 1 } }>(
    '/pairings/claim', { bodyLimit: 2 * 1024 }, async (request, reply) => {
    expirePairs();
    if (!allowRequest(requestKey(request, 'claim'), MAX_CLAIM_ATTEMPTS_PER_MINUTE)) {
      return reply.code(429).send({ error: 'pairing_claim_rate_limited' });
    }
    const body = request.body as unknown;
    if (!isObject(body) || !hasOnlyKeys(body, ['code', 'consentToVisibleText', 'consentVersion']) ||
        typeof body.code !== 'string' || body.code.length > 64 ||
        body.consentToVisibleText !== true || body.consentVersion !== 1) {
      return reply.code(400).send({ error: 'invalid_pairing_code' });
    }
    const code = normalizeCode(body.code);
    if (!/^[0-9A-F]{32}$/.test(code)) return reply.code(401).send({ error: 'pairing_not_found' });
    const codeHash = sha256(code);
    const pairingId = pairingByCodeHash.get(codeHash);
    const pair = pairingId ? pairs.get(pairingId) : undefined;
    if (!pair || pair.state !== 'pending' || pair.pairingExpiresAt <= Date.now()) {
      return reply.code(401).send({ error: 'pairing_not_found' });
    }
    pairingByCodeHash.delete(pair.pairingCodeHash);
    pair.cancellationCodeHash = pair.pairingCodeHash;
    pairingByCancelHash.set(pair.cancellationCodeHash, pair.pairingId);
    pair.state = 'approved';
    pair.pairingCodeHash = '';
    const capability = randomBytes(32).toString('hex');
    pair.browserCapabilityHash = sha256(capability);
    pair.browserCapabilityExpiresAt = Date.now() + BROWSER_CAPABILITY_TTL_MS;
    pair.bridgeLeaseExpiresAt = Date.now() + PAIR_LEASE_TTL_MS;
    pair.browserLeaseExpiresAt = Date.now() + PAIR_LEASE_TTL_MS;
    pairingByBrowserHash.set(pair.browserCapabilityHash, pair.pairingId);
    reply.header('cache-control', 'no-store');
    return reply.send({
      capability,
      expiresAt: pair.browserCapabilityExpiresAt,
      pairingId: pair.pairingId,
      bridgeId: pair.bridgeId,
      sessionId: pair.sessionId,
      pairEpoch: pair.pairEpoch,
      scope: 'visible-branch-and-turn-text',
    });
  });

  fastify.register(async enrollmentRoutes => {
    enrollmentRoutes.addHook('onRequest', async (_request, reply) => {
      reply.header('cache-control', 'no-store');
    });
    enrollmentRoutes.setErrorHandler((error, _request, reply) => {
      const statusCode = isObject(error) && typeof error.statusCode === 'number' ? error.statusCode : undefined;
      const status = statusCode === 413 ? 413 : statusCode === 400 ? 400 : 500;
      const code = status === 413 ? 'enrollment_request_too_large' :
        status === 400 ? 'invalid_enrollment_request' : 'enrollment_request_failed';
      return reply.code(status).send({ error: code });
    });

    enrollmentRoutes.post('/conversation-enrollment/challenges', { bodyLimit: 1024 }, async (request, reply) => {
      expirePairs();
      if (!allowRequest(requestKey(request, 'enrollment_challenge'), MAX_CLAIM_ATTEMPTS_PER_MINUTE)) {
        return reply.code(429).send({ error: 'enrollment_rate_limited' });
      }
      const pair = authorizeBrowser(request, reply);
      if (!pair) return;
      const body = request.body as unknown;
      if (!isObject(body) || !hasOnlyKeys(body, [])) return reply.code(400).send({ error: 'invalid_enrollment_challenge' });
      const challenge = enrollmentChallenges.issue(pair);
      if (!challenge) return reply.code(429).send({ error: 'enrollment_capacity_reached' });
      return reply.code(201).send(challenge);
    });

    enrollmentRoutes.post('/conversation-enrollment/issue', { bodyLimit: 2 * 1024 }, async (request, reply) => {
      expirePairs();
      if (!allowRequest(requestKey(request, 'enrollment_issue'), MAX_CLAIM_ATTEMPTS_PER_MINUTE)) {
        return reply.code(429).send({ error: 'enrollment_rate_limited' });
      }
      const pair = authorizeBrowser(request, reply);
      if (!pair) return;
      const body = request.body as unknown;
      if (!isObject(body) || !hasOnlyKeys(body, ['attemptId', 'enrollmentConsentVersion']) ||
          typeof body.attemptId !== 'string' || body.attemptId.length > 36 || body.enrollmentConsentVersion !== 1) {
        return reply.code(400).send({ error: 'invalid_enrollment_confirmation' });
      }
      const repository = getEnrollmentRepository();
      if (!repository) return reply.code(503).send({ error: 'enrollment_unavailable' });
      const attemptId = enrollmentChallenges.consume(body.attemptId, pair);
      if (!attemptId) return reply.code(409).send({ error: 'enrollment_challenge_unavailable' });
      const pending = repository.issue({ attemptId, currentPair: () => enrollmentPairFacts(pair) });
      if (!pending) return reply.code(409).send({ error: 'enrollment_unavailable' });
      return reply.code(201).send(pending);
    });

    enrollmentRoutes.post('/conversation-enrollment/activate', { bodyLimit: 2 * 1024 }, async (request, reply) => {
      expirePairs();
      if (!allowRequest(requestKey(request, 'enrollment_activate'), MAX_CLAIM_ATTEMPTS_PER_MINUTE)) {
        return reply.code(429).send({ error: 'enrollment_rate_limited' });
      }
      const pair = authorizeBrowser(request, reply);
      if (!pair) return;
      const body = request.body as unknown;
      if (!isObject(body) || !hasOnlyKeys(body, ['attemptId', 'resourceId', 'secret']) ||
          typeof body.attemptId !== 'string' || body.attemptId.length > 36 ||
          typeof body.resourceId !== 'string' || body.resourceId.length > 36 ||
          typeof body.secret !== 'string' || body.secret.length > 43) {
        return reply.code(400).send({ error: 'invalid_enrollment_activation' });
      }
      const repository = getEnrollmentRepository();
      if (!repository) return reply.code(503).send({ error: 'enrollment_unavailable' });
      const result = repository.activate({
        attemptId: body.attemptId,
        resourceId: body.resourceId,
        secret: body.secret,
        currentPair: () => enrollmentPairFacts(pair),
      });
      if (result === 'denied') return reply.code(409).send({ error: 'enrollment_not_activatable' });
      if (result === 'unknown') return reply.code(503).send({ error: 'enrollment_unavailable' });
      return reply.send({ status: result });
    });

    enrollmentRoutes.post('/conversation-enrollment/status', { bodyLimit: 2 * 1024 }, async (request, reply) => {
      if (!allowRequest(requestKey(request, 'enrollment_status'), MAX_CLAIM_ATTEMPTS_PER_MINUTE)) {
        return reply.code(429).send({ error: 'enrollment_rate_limited' });
      }
      const body = request.body as unknown;
      if (!isObject(body) || !hasOnlyKeys(body, ['attemptId', 'resourceId', 'secret']) ||
          typeof body.attemptId !== 'string' || body.attemptId.length > 36 ||
          typeof body.resourceId !== 'string' || body.resourceId.length > 36 ||
          typeof body.secret !== 'string' || body.secret.length > 43) {
        return reply.code(400).send({ error: 'invalid_enrollment_status' });
      }
      const repository = getEnrollmentRepository();
      if (!repository) return reply.code(503).send({ error: 'enrollment_status_unavailable' });
      const status = repository.status({
        attemptId: body.attemptId,
        resourceId: body.resourceId,
        secret: body.secret,
      });
      if (status === 'denied') return reply.code(401).send({ error: 'enrollment_status_denied' });
      if (status === 'unknown') return reply.code(503).send({ error: 'enrollment_status_unavailable' });
      return reply.send({ status });
    });

    enrollmentRoutes.post('/conversation-enrollment/revoke', { bodyLimit: 2 * 1024 }, async (request, reply) => {
      if (!allowRequest(requestKey(request, 'enrollment_revoke'), MAX_CLAIM_ATTEMPTS_PER_MINUTE)) {
        return reply.code(429).send({ error: 'enrollment_rate_limited' });
      }
      const body = request.body as unknown;
      if (!isObject(body) || !hasOnlyKeys(body, ['resourceId', 'secret']) ||
          typeof body.resourceId !== 'string' || body.resourceId.length > 36 ||
          typeof body.secret !== 'string' || body.secret.length > 43) {
        return reply.code(400).send({ error: 'invalid_enrollment_revocation' });
      }
      let result: ReturnType<typeof revokeConversationResourceCapability>;
      try {
        result = revokeConversationResourceCapability(dependencies.database ?? getDb(), body.resourceId, body.secret);
      } catch {
        return reply.code(503).send({ error: 'enrollment_revocation_unavailable' });
      }
      if (result.status === 'denied') return reply.code(401).send({ error: 'enrollment_revocation_denied' });
      return reply.send({ status: result.status });
    });
  });

  fastify.post<{ Body: { code: string } }>('/pairings/cancel', { bodyLimit: 2 * 1024 }, async (request, reply) => {
    expirePairs();
    if (!allowRequest(requestKey(request, 'cancel'), MAX_CLAIM_ATTEMPTS_PER_MINUTE)) {
      return reply.code(429).send({ error: 'pairing_cancel_rate_limited' });
    }
    const body = request.body as unknown;
    if (!isObject(body) || !hasOnlyKeys(body, ['code']) || typeof body.code !== 'string' || body.code.length > 64) {
      return reply.code(204).send();
    }
    const code = normalizeCode(body.code);
    if (!/^[0-9A-F]{32}$/.test(code)) return reply.code(204).send();
    const codeHash = sha256(code);
    const pairingId = pairingByCodeHash.get(codeHash) ?? pairingByCancelHash.get(codeHash);
    const pair = pairingId ? pairs.get(pairingId) : undefined;
    if (pair) revokePair(pair, 'owner_cancelled');
    else {
      if (cancelledPairingCodes.size >= MAX_CANCELLED_PAIRING_CODES) {
        return reply.code(429).send({ error: 'pairing_cancel_capacity_reached' });
      }
      cancelledPairingCodes.set(codeHash, { expiresAt: Date.now() + PAIRING_TTL_MS });
    }
    return reply.code(204).send();
  });

  fastify.post<{ Body: { pairingId: string } }>(
    '/pairings/cancel-registration', { bodyLimit: 2 * 1024 }, async (request, reply) => {
      expirePairs();
      if (!allowRequest(requestKey(request, 'cancel-registration'), MAX_REGISTER_REQUESTS_PER_MINUTE)) {
        return reply.code(429).send({ error: 'pairing_cancel_rate_limited' });
      }
      const body = request.body as unknown;
      const token = bearer(request);
      if (!token || !isHex(token, 64) || !isObject(body) || !hasOnlyKeys(body, ['pairingId']) ||
          typeof body.pairingId !== 'string' || body.pairingId.length > 64) {
        return reply.code(400).send({ error: 'invalid_pairing_cancellation' });
      }
      const bridgeHash = sha256(token);
      const pair = lookupByBridgeToken(token);
      if (pair && pair.pairingId === body.pairingId) {
        revokePair(pair, 'owner_cancelled');
        return reply.code(204).send();
      }
      if (pair) return reply.code(204).send();
      if (cancelledBridgeTokens.size >= MAX_CANCELLED_PAIRING_CODES) {
        return reply.code(429).send({ error: 'pairing_cancel_capacity_reached' });
      }
      cancelledBridgeTokens.set(bridgeHash, { pairingId: body.pairingId, expiresAt: Date.now() + PAIRING_TTL_MS });
      return reply.code(204).send();
    });

  fastify.get('/pairings/status', async (request, reply) => {
    const pair = findBridgePair(request, reply);
    if (!pair) return;
    if (pair.state === 'pending') return reply.send({ status: 'pending', expiresAt: pair.pairingExpiresAt });
    if (pair.bridgeLeaseExpiresAt <= Date.now() || pair.browserLeaseExpiresAt <= Date.now()) {
      revokePair(pair, 'lease_expired');
      return reply.code(410).send({ error: 'pair_expired' });
    }
    return reply.send({ status: 'approved', pairEpoch: pair.pairEpoch, expiresAt: pair.browserCapabilityExpiresAt });
  });

  fastify.post<{ Body: { pairId: string; bridgeId: string; sessionId: string; pairEpoch: string } }>(
    '/sessions/heartbeat', { bodyLimit: 2 * 1024 }, async (request, reply) => {
      const pair = authorizeBridge(request, reply);
      if (!pair) return;
      const body = request.body as unknown;
      if (!isObject(body) || !hasOnlyKeys(body, ['pairId', 'bridgeId', 'sessionId', 'pairEpoch']) ||
          body.pairId !== pair.pairingId || body.bridgeId !== pair.bridgeId ||
          body.sessionId !== pair.sessionId || body.pairEpoch !== pair.pairEpoch) {
        return reply.code(409).send({ error: 'pair_epoch_mismatch' });
      }
      pair.bridgeLeaseExpiresAt = Date.now() + PAIR_LEASE_TTL_MS;
      return reply.code(204).send();
    });

  fastify.post('/sessions/client-heartbeat', async (request, reply) => {
    const pair = authorizeBrowser(request, reply);
    if (!pair) return;
    pair.browserLeaseExpiresAt = Date.now() + PAIR_LEASE_TTL_MS;
    return reply.code(204).send();
  });

  fastify.post<{ Body: SessionSnapshot }>('/sessions/snapshot', { bodyLimit: MAX_SNAPSHOT_BYTES }, async (request, reply) => {
    const pair = authorizeBridge(request, reply);
    if (!pair) return;
    const body = request.body as unknown;
    if (!isObject(body) || !hasOnlyKeys(body, [
      'protocolVersion', 'pairingId', 'bridgeId', 'sessionId', 'pairEpoch', 'sequence', 'state', 'entryCount', 'entries',
    ]) || body.protocolVersion !== 1 || body.pairingId !== pair.pairingId ||
        body.bridgeId !== pair.bridgeId || body.sessionId !== pair.sessionId || body.pairEpoch !== pair.pairEpoch ||
        !Number.isSafeInteger(body.sequence) || (body.sequence as number) <= pair.lastSequence ||
        !['idle', 'running', 'sync_limited'].includes(String(body.state)) ||
        !Number.isSafeInteger(body.entryCount) || (body.entryCount as number) < 0 || !validateEntries(body.entries) ||
        (body.state === 'sync_limited' ? body.entries.length !== 0 : body.entryCount !== body.entries.length)) {
      return reply.code(400).send({ error: 'invalid_session_snapshot' });
    }
    const byteLength = Buffer.byteLength(JSON.stringify(body));
    if (byteLength > MAX_SNAPSHOT_BYTES) return reply.code(413).send({ error: 'snapshot_too_large' });
    const candidateSet = pair.candidateSet;
    if (candidateSet && (body.sequence !== candidateSet.snapshotSequence || body.state !== 'idle' ||
        body.entries.at(-1)?.id !== candidateSet.baseEntryId)) {
      if (candidateSet.state === 'active' || candidateSet.state === 'stopping') {
        stopCandidateSet(pair, candidateSet, 'stale_session');
      }
      clearCandidateSetOutput(pair, candidateSet);
      pair.candidateSet = undefined;
    }
    pair.lastSequence = body.sequence as number;
    pair.snapshot = body as unknown as SessionSnapshot;
    pair.bridgeLeaseExpiresAt = Date.now() + PAIR_LEASE_TTL_MS;
    publish(pair, 'snapshot', pair.snapshot, pair.lastSequence);
    return reply.code(204).send();
  });

  fastify.post('/sessions/candidates/events', { bodyLimit: MAX_CANDIDATE_DELTA_BYTES * 6 + 8 * 1024 }, async (request, reply) => {
    const pair = authorizeBridge(request, reply);
    if (!pair) return;
    const body = request.body as unknown;
    if (!isObject(body)) return reply.code(400).send({ error: 'invalid_candidate_event' });
    const rawBranchIds = body.branchIds;
    const branchIdsValid = rawBranchIds === undefined || (Array.isArray(rawBranchIds) &&
      rawBranchIds.length <= MAX_CANDIDATE_BRANCHES &&
      rawBranchIds.every((id) => typeof id === 'string' && id.length >= 16 && id.length <= 64) &&
      new Set(rawBranchIds).size === rawBranchIds.length);
    const branchIds = rawBranchIds as string[] | undefined;
    const keys = ['protocolVersion', 'pairingId', 'bridgeId', 'sessionId', 'pairEpoch', 'setId', 'setGeneration',
      'baseEntryId', 'snapshotSequence', 'branchId', 'branchIndex', 'branchCount', 'branchSequence', 'state',
      'modelId', 'requestedTokensPerBranch', 'requestedTokensTotal', 'branchIds', 'delta', 'errorCode', 'stopSet'];
    if (body.protocolVersion !== 1 || body.pairingId !== pair.pairingId ||
        body.bridgeId !== pair.bridgeId || body.sessionId !== pair.sessionId || body.pairEpoch !== pair.pairEpoch ||
        typeof body.setId !== 'string' || body.setId.length < 16 || body.setId.length > 64 ||
        !Number.isSafeInteger(body.setGeneration) || (body.setGeneration as number) < 1 ||
        typeof body.baseEntryId !== 'string' || body.baseEntryId.length === 0 || body.baseEntryId.length > 128 ||
        !Number.isSafeInteger(body.snapshotSequence) || (body.snapshotSequence as number) < 0 ||
        typeof body.branchId !== 'string' || body.branchId.length < 16 || body.branchId.length > 64 ||
        !Number.isSafeInteger(body.branchIndex) || (body.branchIndex as number) < 0 || (body.branchIndex as number) > 1 ||
        (body.branchCount !== 1 && body.branchCount !== 2) || (body.branchIndex as number) >= (body.branchCount as number) ||
        !Number.isSafeInteger(body.branchSequence) || (body.branchSequence as number) < 0 ||
        (body.branchSequence as number) >= MAX_CANDIDATE_EVENTS ||
        !['pending', 'streaming', 'completed', 'cancelled', 'error'].includes(String(body.state)) ||
        typeof body.modelId !== 'string' || body.modelId.length === 0 || body.modelId.length > 128 ||
        !Number.isSafeInteger(body.requestedTokensPerBranch) || (body.requestedTokensPerBranch as number) < 1 ||
        (body.requestedTokensPerBranch as number) > MAX_CANDIDATE_OUTPUT_TOKENS ||
        !Number.isSafeInteger(body.requestedTokensTotal) ||
        body.requestedTokensTotal !== (body.requestedTokensPerBranch as number) * (body.branchCount as number) ||
        (body.requestedTokensTotal as number) > MAX_CANDIDATE_REQUESTED_TOKENS ||
        (body.stopSet !== undefined && typeof body.stopSet !== 'boolean') ||
        (body.state === 'error' && body.errorCode === undefined) ||
        (body.state === 'completed' && body.errorCode !== undefined) ||
        (body.state !== 'streaming' && body.delta !== undefined) ||
        (body.state === 'streaming' && body.errorCode !== undefined) ||
        !branchIdsValid ||
        (body.errorCode !== undefined && (typeof body.errorCode !== 'string' || !CANDIDATE_ERROR_CODES.has(body.errorCode as CandidateErrorCode))) ||
        !hasOnlyKeys(body, keys)) {
      return reply.code(400).send({ error: 'invalid_candidate_event' });
    }
    const state = body.state as CandidateState;
    const generation = body.setGeneration as number;
    const tombstoneKey = candidateSetKey(pair.pairingId, body.setId);
    if (cancelledCandidates.has(tombstoneKey)) return reply.code(410).send({ error: 'candidate_set_retired' });
    let set = pair.candidateSet;
    if (!set || set.setId !== body.setId || set.generation !== generation) {
      const initial = state === 'pending' && body.branchIndex === 0 && body.branchSequence === 0 &&
        Array.isArray(branchIds) && branchIds.length === body.branchCount &&
        branchIds[0] === body.branchId && body.stopSet !== true &&
        body.delta === undefined && body.errorCode === undefined;
      if (initial) {
        if (generation <= pair.candidateSetGeneration) return reply.code(409).send({ error: 'candidate_set_generation_mismatch' });
        if (set && (set.state === 'active' || set.state === 'stopping') && generation <= set.generation) {
          return reply.code(409).send({ error: 'candidate_set_already_active' });
        }
        if (cancelledCandidates.size >= MAX_CANCELLED_CANDIDATES - MAX_PENDING_PAIRS) {
          return reply.code(429).send({ error: 'candidate_tombstone_capacity_reached' });
        }
        if (!allowRequest(requestKey(request, 'candidate_start'), MAX_CANDIDATE_STARTS_PER_MINUTE)) {
          return reply.code(429).send({ error: 'candidate_rate_limited' });
        }
        const snapshot = pair.snapshot;
        if (!snapshot || snapshot.state !== 'idle' || snapshot.sequence !== body.snapshotSequence ||
            snapshot.entries.at(-1)?.id !== body.baseEntryId) {
          return reply.code(409).send({ error: 'candidate_base_is_stale' });
        }
        if (set && (set.state === 'active' || set.state === 'stopping')) {
          stopCandidateSet(pair, set, 'stale_session');
          if (!rememberCandidateTerminal(pair.pairingId, set.setId)) {
            return reply.code(429).send({ error: 'candidate_tombstone_capacity_reached' });
          }
          clearCandidateSetOutput(pair, set);
          pair.candidateSet = undefined;
        }
        const now = Date.now();
        const branchIdList = branchIds as string[];
        set = {
          setId: body.setId,
          generation,
          baseEntryId: body.baseEntryId,
          snapshotSequence: body.snapshotSequence as number,
          modelId: body.modelId,
          branchCount: body.branchCount as 1 | 2,
          requestedTokensPerBranch: body.requestedTokensPerBranch as number,
          requestedTokensTotal: body.requestedTokensTotal as number,
          state: 'active',
          stopRequested: false,
          outputExpired: false,
          deadlineAt: now + MAX_CANDIDATE_SET_DURATION_MS,
          totalBytes: 0,
          eventCount: body.branchCount as number,
          branches: branchIdList.map((branchId, branchIndex): CandidateBranchRecord => ({
            branchId: branchId as string,
            branchIndex,
            state: branchIndex === 0 ? 'pending' : 'queued',
            sequence: 0,
            text: '',
            byteLength: 0,
            eventCount: 1,
            startedAt: branchIndex === 0 ? now : null,
            cancelRequested: false,
          })),
        };
        pair.candidateSetGeneration = generation;
        pair.candidateSet = set;
        for (const branch of set.branches) publishCandidateBranch(pair, set, branch);
        return reply.code(204).send();
      }
      if (set && (set.state === 'active' || set.state === 'stopping')) {
        return reply.code(409).send({ error: 'candidate_set_already_active' });
      }
      const failedStart = (state === 'cancelled' || state === 'error') && body.branchIndex === 0 &&
        body.branchSequence === 1 && generation > pair.candidateSetGeneration &&
        Array.isArray(branchIds) && branchIds.length === body.branchCount && branchIds[0] === body.branchId;
      if (failedStart) {
        if (!allowRequest(requestKey(request, 'candidate_cancel'), MAX_CANDIDATE_CANCELS_PER_MINUTE)) {
          return reply.code(429).send({ error: 'candidate_cancel_rate_limited' });
        }
        if (!rememberCandidateTerminal(pair.pairingId, body.setId)) {
          return reply.code(429).send({ error: 'candidate_tombstone_capacity_reached' });
        }
        pair.candidateSetGeneration = generation;
        pair.candidateSet = undefined;
        return reply.code(204).send();
      }
      if (generation <= pair.candidateSetGeneration) return reply.code(409).send({ error: 'candidate_set_generation_mismatch' });
      return reply.code(409).send({ error: 'candidate_set_not_found' });
    }
    if (set.baseEntryId !== body.baseEntryId || set.snapshotSequence !== body.snapshotSequence ||
        set.modelId !== body.modelId || set.branchCount !== body.branchCount ||
        set.requestedTokensPerBranch !== body.requestedTokensPerBranch ||
        set.requestedTokensTotal !== body.requestedTokensTotal ||
        (branchIds !== undefined && (branchIds.length !== set.branchCount ||
          branchIds.some((id, index) => id !== set.branches[index]?.branchId)))) {
      return reply.code(409).send({ error: 'candidate_set_identity_mismatch' });
    }
    if (set.outputExpired) return reply.code(410).send({ error: 'candidate_set_output_expired' });
    if (set.deadlineAt <= Date.now()) {
      expireCandidateSet(pair, set);
      return reply.code(410).send({ error: 'candidate_set_timed_out' });
    }
    const branch = set.branches.find((item) => item.branchId === body.branchId);
    if (!branch || branch.branchIndex !== body.branchIndex) return reply.code(409).send({ error: 'candidate_branch_not_found' });
    if (isTerminalCandidate(branch)) {
      if (branch.state === state && branch.sequence === body.branchSequence &&
          (state !== 'error' || branch.errorCode === body.errorCode)) return reply.code(204).send();
      return reply.code(409).send({ error: 'candidate_branch_is_terminal' });
    }
    if (branch.startedAt !== null && Date.now() - branch.startedAt >= MAX_CANDIDATE_BRANCH_DURATION_MS) {
      terminalizeCandidateBranch(pair, set, branch, 'error', 'branch_timeout');
      return reply.code(410).send({ error: 'candidate_branch_timed_out' });
    }
    if (state === 'pending') {
      if (set.stopRequested || branch.state !== 'queued' || body.branchIds !== undefined ||
          body.branchSequence !== branch.sequence + 1 || branch.cancelRequested ||
          set.branches.some((item) => item !== branch && isActiveCandidate(item))) {
        return reply.code(409).send({ error: 'candidate_branch_cannot_start' });
      }
      if (set.eventCount + 1 + reservedCandidateSetEvents(set, branch.branchId) > MAX_CANDIDATE_SET_EVENTS) {
        failCandidateSet(pair, set, 'output_limit');
        return reply.code(413).send({ error: 'candidate_set_event_limit' });
      }
      if (!allowRequest(requestKey(request, 'candidate_start'), MAX_CANDIDATE_STARTS_PER_MINUTE)) {
        return reply.code(429).send({ error: 'candidate_rate_limited' });
      }
      branch.state = 'pending';
      branch.startedAt = Date.now();
      branch.sequence = body.branchSequence as number;
      branch.eventCount += 1;
      set.eventCount += 1;
      publishCandidateBranch(pair, set, branch);
      return reply.code(204).send();
    }
    const canFinishQueued = branch.state === 'queued' &&
      (state === 'cancelled' || state === 'error');
    if ((!isActiveCandidate(branch) && !canFinishQueued) || body.branchSequence !== branch.sequence + 1) {
      return reply.code(409).send({ error: 'candidate_branch_sequence_mismatch' });
    }
    if (state === 'streaming') {
      if (set.stopRequested || branch.cancelRequested || typeof body.delta !== 'string' ||
          body.delta.length === 0 || body.errorCode !== undefined) {
        return reply.code(409).send({ error: 'candidate_branch_not_streaming' });
      }
      if (branch.eventCount >= MAX_CANDIDATE_EVENTS - 2) {
        terminalizeCandidateBranch(pair, set, branch, 'error', 'output_limit');
        return reply.code(413).send({ error: 'candidate_branch_event_limit' });
      }
      const deltaBytes = Buffer.byteLength(body.delta, 'utf8');
      const reservedSetEvents = reservedCandidateSetEvents(set);
      if (deltaBytes > MAX_CANDIDATE_DELTA_BYTES || branch.byteLength + deltaBytes > MAX_CANDIDATE_BYTES) {
        terminalizeCandidateBranch(pair, set, branch, 'error', 'output_limit');
        return reply.code(413).send({ error: 'candidate_branch_output_limit' });
      }
      if (set.totalBytes + deltaBytes > MAX_CANDIDATE_SET_BYTES ||
          set.eventCount + 1 + reservedSetEvents > MAX_CANDIDATE_SET_EVENTS) {
        failCandidateSet(pair, set, 'output_limit');
        return reply.code(413).send({ error: 'candidate_set_output_limit' });
      }
      branch.state = 'streaming';
      branch.sequence = body.branchSequence as number;
      branch.text += body.delta;
      branch.byteLength += deltaBytes;
      branch.eventCount += 1;
      set.totalBytes += deltaBytes;
      set.eventCount += 1;
      publishCandidateBranch(pair, set, branch, { delta: body.delta });
      return reply.code(204).send();
    }
    if (body.delta !== undefined || (state === 'error' && body.errorCode === undefined) ||
        (state === 'completed' && body.errorCode !== undefined)) {
      return reply.code(400).send({ error: 'invalid_candidate_terminal_event' });
    }
    if (body.stopSet === true) {
      set.stopRequested = true;
      if (state === 'error') set.errorCode = body.errorCode as CandidateErrorCode;
      set.state = 'stopping';
      for (const queued of set.branches) {
        if (queued !== branch && queued.state === 'queued') {
          terminalizeCandidateBranch(pair, set, queued, 'cancelled', 'user_cancelled');
        }
      }
    }
    terminalizeCandidateBranch(pair, set, branch, state as 'completed' | 'cancelled' | 'error',
      body.errorCode as CandidateErrorCode | undefined);
    return reply.code(204).send();
  });

  fastify.post('/sessions/candidates/status', { bodyLimit: 2 * 1024 }, async (request, reply) => {
    const pair = authorizeBridge(request, reply);
    if (!pair) return;
    if (!allowRequest(requestKey(request, 'candidate_status'), MAX_CANDIDATE_STATUS_REQUESTS_PER_MINUTE)) {
      return reply.code(429).send({ error: 'candidate_status_rate_limited' });
    }
    const body = request.body as unknown;
    if (!isObject(body) || !hasOnlyKeys(body, ['pairingId', 'setId', 'setGeneration', 'pairEpoch']) ||
        body.pairingId !== pair.pairingId || body.pairEpoch !== pair.pairEpoch ||
        typeof body.setId !== 'string' || body.setId.length < 16 || body.setId.length > 64 ||
        !Number.isSafeInteger(body.setGeneration) || (body.setGeneration as number) < 1) {
      return reply.code(400).send({ error: 'invalid_candidate_status_request' });
    }
    const set = pair.candidateSet;
    if (!set || set.setId !== body.setId || set.generation !== body.setGeneration) {
      return reply.code(404).send({ error: 'candidate_set_not_found' });
    }
    if (!set.outputExpired && set.deadlineAt <= Date.now()) {
      expireCandidateSet(pair, set);
    } else if (set.state === 'active' || set.state === 'stopping') {
      if (!set.outputExpired) {
        const active = set.branches.find(isActiveCandidate);
        if (active?.startedAt !== null && active?.startedAt !== undefined &&
            Date.now() - active.startedAt >= MAX_CANDIDATE_BRANCH_DURATION_MS) {
          terminalizeCandidateBranch(pair, set, active, 'error', 'branch_timeout');
        }
      }
    }
    return reply.send({
      setId: set.setId,
      generation: set.generation,
      state: set.state,
      stopRequested: set.stopRequested,
      errorCode: set.errorCode,
      outputExpired: set.outputExpired,
      deadlineAt: set.deadlineAt,
      totalBytes: set.totalBytes,
      eventCount: set.eventCount,
      branches: set.branches.map((branch) => ({
        branchId: branch.branchId,
        branchIndex: branch.branchIndex,
        state: branch.state,
        sequence: branch.sequence,
        eventCount: branch.eventCount,
        byteLength: branch.byteLength,
        startedAt: branch.startedAt,
        cancelRequested: branch.cancelRequested,
        errorCode: branch.errorCode,
        ...(branch.state === 'error' && branch.startedAt !== null && branch.errorCode ? {
          failureRecord: {
            operationId: sha256(`baobab.failure-record.v1:${pair.pairEpoch}:${set.generation}:${branch.branchId}`),
            attempt: 1,
            class: branch.errorCode,
            retryable: false,
            partialRef: null,
            terminalReason: 'no_automatic_retry',
          },
        } : {}),
      })),
    });
  });

  fastify.post('/sessions/candidates/cancel', { bodyLimit: 2 * 1024 }, async (request, reply) => {
    const pair = authorizeBrowser(request, reply);
    if (!pair) return;
    const body = request.body as unknown;
    if (!isObject(body) || !hasOnlyKeys(body, ['pairingId', 'setId', 'setGeneration', 'pairEpoch', 'branchId', 'stopSet']) ||
        body.pairingId !== pair.pairingId || body.pairEpoch !== pair.pairEpoch ||
        typeof body.setId !== 'string' || body.setId.length < 16 || body.setId.length > 64 ||
        !Number.isSafeInteger(body.setGeneration) || (body.setGeneration as number) < 1 ||
        (body.branchId !== undefined && (typeof body.branchId !== 'string' || body.branchId.length < 16 || body.branchId.length > 64)) ||
        (body.stopSet !== undefined && body.stopSet !== true) ||
        ((body.stopSet === true) === (body.branchId !== undefined))) {
      return reply.code(400).send({ error: 'invalid_candidate_cancellation' });
    }
    if (!allowRequest(requestKey(request, 'candidate_cancel'), MAX_CANDIDATE_CANCELS_PER_MINUTE)) {
      return reply.code(429).send({ error: 'candidate_cancel_rate_limited' });
    }
    const set = pair.candidateSet;
    if (!set || set.setId !== body.setId || set.generation !== body.setGeneration) return reply.code(204).send();
    if (!set.outputExpired && set.deadlineAt <= Date.now()) {
      expireCandidateSet(pair, set);
      return reply.code(204).send();
    }
    if (set.state !== 'active' && set.state !== 'stopping') return reply.code(204).send();
    if (body.stopSet === true) {
      stopCandidateSet(pair, set, 'user_cancelled');
      return reply.code(204).send();
    }
    const branch = set.branches.find((item) => item.branchId === body.branchId);
    if (!branch || isTerminalCandidate(branch)) return reply.code(204).send();
    if (branch.state === 'queued') {
      terminalizeCandidateBranch(pair, set, branch, 'cancelled', 'user_cancelled');
    } else if (!branch.cancelRequested) {
      branch.cancelRequested = true;
      branch.sequence += 1;
      branch.eventCount += 1;
      set.eventCount += 1;
      publishCandidateBranch(pair, set, branch);
    }
    return reply.code(204).send();
  });

  fastify.get('/sessions/snapshot', async (request, reply) => {
    const pair = authorizeBrowser(request, reply);
    if (!pair) return;
    if (!pair.snapshot) return reply.code(204).send();
    reply.header('cache-control', 'no-store');
    return reply.send(pair.snapshot);
  });

  fastify.get('/sessions/stream', async (request, reply) => {
    const pair = authorizeBrowser(request, reply);
    if (!pair) return;
    if (pair.candidateSet && !pair.candidateSet.outputExpired && pair.candidateSet.deadlineAt <= Date.now()) {
      expireCandidateSet(pair, pair.candidateSet);
    }
    for (const subscriber of pair.subscribers) subscriber.end();
    pair.subscribers.clear();
    const corsHeaders = Object.fromEntries(
      Object.entries(reply.getHeaders()).filter((entry): entry is [string, string | number | string[]] => entry[1] !== undefined),
    ) as OutgoingHttpHeaders;
    reply.hijack();
    const response = reply.raw;
    response.writeHead(200, {
      ...corsHeaders,
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-store, no-cache, must-revalidate',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    });
    response.write(': connected\n\n');
    pair.subscribers.add(response);
    const keepAlive = setInterval(() => {
      const keepAliveMessage = ': keepalive\n\n';
      if (response.writableLength + Buffer.byteLength(keepAliveMessage) > MAX_SSE_BUFFER_BYTES) {
        response.end();
        pair.subscribers.delete(response);
        clearInterval(keepAlive);
        return;
      }
      response.write(keepAliveMessage);
    }, 15_000);
    response.on('close', () => {
      clearInterval(keepAlive);
      pair.subscribers.delete(response);
    });
    if (pair.snapshot) sendSse(response, 'snapshot', pair.snapshot, pair.lastSequence);
    const candidateSet = pair.candidateSet;
    if (candidateSet) {
      for (const branch of candidateSet.branches) {
        sendSse(response, 'candidate', candidatePayload(pair, candidateSet, branch, { replay: true }));
      }
    }
  });

  fastify.post('/sessions/revoke', async (request, reply) => {
    const token = bearer(request);
    if (!token) return reply.code(401).send({ error: 'session_capability_required' });
    const bridgePair = lookupByBridgeToken(token);
    const browserPair = lookupByBrowserToken(token);
    const pair = bridgePair ?? browserPair;
    if (!pair) return reply.code(401).send({ error: 'session_capability_invalid' });
    revokePair(pair, 'user_revoked');
    return reply.code(204).send();
  });
}
