import { db, type ConversationEnrollmentAttempt, type ConversationEnrollmentProofStored } from './database';

const uuidV4Pattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const secretPattern = /^[A-Za-z0-9_-]{43}$/;

export interface EnrollmentChallengeReservation {
  attemptId: string;
  pairingId: string;
  pairEpoch: string;
  expiresAtMs: number;
}

export interface EnrollmentProofToStore extends EnrollmentChallengeReservation {
  resourceId: string;
  secret: string;
}

export type EnrollmentAttemptStoreResult =
  | 'stored'
  | 'stale-reservation'
  | 'conversation-missing'
  | 'credential-exists'
  | 'expired'
  | 'invalid';

export type EnrollmentAttemptPromotionResult =
  | 'promoted'
  | 'not-active'
  | 'stale-proof'
  | 'conversation-missing'
  | 'credential-exists'
  | 'invalid';

export type EnrollmentAttemptDiscardResult =
  | 'discarded'
  | 'not-terminal'
  | 'stale-reservation'
  | 'stale-proof'
  | 'conversation-missing'
  | 'credential-exists'
  | 'invalid';

function validConversationId(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function canonicalSecret(value: unknown): value is string {
  if (typeof value !== 'string' || !secretPattern.test(value)) return false;
  try {
    const decoded = atob(value.replace(/-/g, '+').replace(/_/g, '/') + '=');
    return decoded.length === 32 &&
      btoa(decoded).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '') === value;
  } catch {
    return false;
  }
}

function validProofIdentity(value: EnrollmentChallengeReservation): boolean {
  return uuidV4Pattern.test(value.attemptId) &&
    typeof value.pairingId === 'string' && value.pairingId.length > 0 && value.pairingId.length <= 64 &&
    uuidV4Pattern.test(value.pairEpoch) && Number.isSafeInteger(value.expiresAtMs) && value.expiresAtMs >= 0;
}

function validChallenge(value: EnrollmentChallengeReservation): boolean {
  return validProofIdentity(value) && value.expiresAtMs > Date.now();
}

export async function reserveConversationEnrollmentAttempt(
  conversationId: string,
  challenge: EnrollmentChallengeReservation,
): Promise<string | null> {
  if (!validConversationId(conversationId) || !validChallenge(challenge)) return null;
  const reservationToken = crypto.randomUUID();
  return db.transaction('rw', db.conversations, db.conversationResourceCredentials, db.conversationEnrollmentAttempts, async () => {
    const conversation = await db.conversations.get(conversationId);
    const credential = await db.conversationResourceCredentials.get(conversationId);
    const existing = await db.conversationEnrollmentAttempts.get(conversationId);
    const nowMs = Date.now();
    if (!conversation || credential || existing || !Number.isSafeInteger(nowMs) || challenge.expiresAtMs <= nowMs) return null;
    await db.conversationEnrollmentAttempts.add({
      conversationId,
      reservationToken,
      attemptId: challenge.attemptId,
      pairingId: challenge.pairingId,
      pairEpoch: challenge.pairEpoch,
      expiresAtMs: challenge.expiresAtMs,
      state: 'reserved',
    });
    return reservationToken;
  });
}

export async function getConversationEnrollmentAttempt(
  conversationId: string,
): Promise<ConversationEnrollmentAttempt | undefined> {
  if (!validConversationId(conversationId)) return undefined;
  return db.transaction('r', db.conversations, db.conversationEnrollmentAttempts, async () => {
    if (!await db.conversations.get(conversationId)) return undefined;
    return db.conversationEnrollmentAttempts.get(conversationId);
  });
}

export async function storeConversationEnrollmentProof(
  conversationId: string,
  reservationToken: string,
  proof: EnrollmentProofToStore,
): Promise<EnrollmentAttemptStoreResult> {
  if (!validConversationId(conversationId) || !uuidV4Pattern.test(reservationToken) ||
      !validChallenge(proof) || !uuidV4Pattern.test(proof.resourceId) || !canonicalSecret(proof.secret)) return 'invalid';
  return db.transaction('rw', db.conversations, db.conversationResourceCredentials, db.conversationEnrollmentAttempts, async () => {
    if (!await db.conversations.get(conversationId)) return 'conversation-missing';
    if (await db.conversationResourceCredentials.get(conversationId)) return 'credential-exists';
    const existing = await db.conversationEnrollmentAttempts.get(conversationId);
    if (!existing || existing.state !== 'reserved' || existing.reservationToken !== reservationToken ||
        existing.attemptId !== proof.attemptId || existing.pairingId !== proof.pairingId ||
        existing.pairEpoch !== proof.pairEpoch) return 'stale-reservation';
    if (proof.expiresAtMs <= Date.now()) return 'expired';
    const stored: ConversationEnrollmentProofStored = {
      conversationId,
      reservationToken,
      attemptId: proof.attemptId,
      pairingId: proof.pairingId,
      pairEpoch: proof.pairEpoch,
      resourceId: proof.resourceId,
      secret: proof.secret,
      expiresAtMs: proof.expiresAtMs,
      state: 'proof-stored',
    };
    await db.conversationEnrollmentAttempts.put(stored);
    return 'stored';
  });
}

export async function promoteConversationEnrollmentAttempt(
  conversationId: string,
  reservationToken: string,
  proof: EnrollmentProofToStore,
  verifiedStatus: unknown,
): Promise<EnrollmentAttemptPromotionResult> {
  if (verifiedStatus !== 'active') return 'not-active';
  if (!validConversationId(conversationId) || !uuidV4Pattern.test(reservationToken) ||
      !validProofIdentity(proof) || !uuidV4Pattern.test(proof.resourceId) || !canonicalSecret(proof.secret)) return 'invalid';
  return db.transaction('rw', db.conversations, db.conversationResourceCredentials, db.conversationEnrollmentAttempts, async () => {
    if (!await db.conversations.get(conversationId)) return 'conversation-missing';
    if (await db.conversationResourceCredentials.get(conversationId)) return 'credential-exists';
    const existing = await db.conversationEnrollmentAttempts.get(conversationId);
    if (!existing || existing.state !== 'proof-stored' || existing.reservationToken !== reservationToken ||
        existing.attemptId !== proof.attemptId || existing.pairingId !== proof.pairingId ||
        existing.pairEpoch !== proof.pairEpoch || existing.resourceId !== proof.resourceId ||
        existing.secret !== proof.secret || existing.expiresAtMs !== proof.expiresAtMs) return 'stale-proof';
    await db.conversationResourceCredentials.add({
      conversationId,
      resourceId: existing.resourceId,
      secret: existing.secret,
    });
    await db.conversationEnrollmentAttempts.delete(conversationId);
    return 'promoted';
  });
}

export async function discardConversationEnrollmentAttempt(
  conversationId: string,
  reservationToken: string,
  proof?: EnrollmentProofToStore,
  verifiedStatus?: unknown,
): Promise<EnrollmentAttemptDiscardResult> {
  if (!validConversationId(conversationId) || !uuidV4Pattern.test(reservationToken) ||
      (proof !== undefined && (!validProofIdentity(proof) || !uuidV4Pattern.test(proof.resourceId) || !canonicalSecret(proof.secret)))) return 'invalid';
  return db.transaction('rw', db.conversations, db.conversationResourceCredentials, db.conversationEnrollmentAttempts, async () => {
    if (!await db.conversations.get(conversationId)) return 'conversation-missing';
    if (await db.conversationResourceCredentials.get(conversationId)) return 'credential-exists';
    const existing = await db.conversationEnrollmentAttempts.get(conversationId);
    if (!existing || existing.reservationToken !== reservationToken) return 'stale-reservation';
    if (existing.state === 'reserved') {
      await db.conversationEnrollmentAttempts.delete(conversationId);
      return 'discarded';
    }
    if (verifiedStatus !== 'revoked' && verifiedStatus !== 'expired') return 'not-terminal';
    if (!proof || existing.state !== 'proof-stored' ||
        existing.attemptId !== proof.attemptId || existing.pairingId !== proof.pairingId ||
        existing.pairEpoch !== proof.pairEpoch || existing.resourceId !== proof.resourceId ||
        existing.secret !== proof.secret || existing.expiresAtMs !== proof.expiresAtMs) return 'stale-proof';
    await db.conversationEnrollmentAttempts.delete(conversationId);
    return 'discarded';
  });
}
