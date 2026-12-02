import {
  activateConversationResourceCredential,
  getConversationEnrollmentStatus,
  issueConversationResourceCredential,
  requestConversationEnrollmentChallenge,
  type PiConversationEnrollmentChallenge,
  type PiConversationResourceCredentialIssue,
  type PiConversationEnrollmentStatus,
} from './piSessions';
import {
  discardConversationEnrollmentAttempt,
  getConversationEnrollmentAttempt,
  promoteConversationEnrollmentAttempt,
  reserveConversationEnrollmentAttempt,
  storeConversationEnrollmentProof,
  type EnrollmentProofToStore,
  type EnrollmentAttemptStoreResult,
} from '../db/conversationEnrollmentAttempts';
import { getConversationResourceCredential } from '../db/conversationResourceCredentials';
import type { ConversationEnrollmentAttempt, ConversationEnrollmentProofStored, ConversationResourceCredential } from '../db/database';
import { usePiSessionStore } from '../store/usePiSessionStore';
import { useTreeStore } from '../store/useTreeStore';

export interface ConversationEnrollmentAction {
  conversationId: string;
  enrollmentConsentVersion: 1;
}

export type ConversationEnrollmentResult =
  | { kind: 'active' }
  | { kind: 'operation-in-progress' }
  | { kind: 'invalid-action' }
  | { kind: 'conversation-not-current' }
  | { kind: 'pair-not-connected' }
  | { kind: 'local-state-unavailable' }
  | { kind: 'already-enrolled' }
  | { kind: 'attempt-already-exists'; state: 'reserved' | 'proof-stored' }
  | { kind: 'context-changed' }
  | { kind: 'challenge-unknown' }
  | { kind: 'reservation-unavailable' }
  | { kind: 'reserved-context-changed' }
  | { kind: 'issuance-unknown' }
  | { kind: 'proof-storage-unknown' }
  | { kind: 'proof-storage-failed' }
  | { kind: 'proof-stored-awaiting-activation' }
  | { kind: 'activation-unknown' }
  | { kind: 'promotion-unknown' }
  | { kind: 'promotion-conflict' };

export type ConversationEnrollmentReconciliationResult =
  | { kind: 'active' }
  | { kind: 'operation-in-progress' }
  | { kind: 'no-local-attempt' }
  | { kind: 'reserved-without-proof' }
  | { kind: 'status-unknown' }
  | { kind: 'pending'; retryAvailable: boolean }
  | { kind: 'terminal-awaiting-explicit-discard'; status: 'revoked' | 'expired' }
  | { kind: 'promotion-unknown' }
  | { kind: 'promotion-conflict' };

export type ConversationEnrollmentDiscardResult =
  | { kind: 'reserved-discarded' }
  | { kind: 'no-local-attempt' }
  | { kind: 'invalid-action' }
  | { kind: 'operation-in-progress' }
  | { kind: 'local-state-unknown' }
  | { kind: 'pending-preserved' }
  | { kind: 'active-preserved' }
  | { kind: 'terminal-discarded'; status: 'revoked' | 'expired' }
  | { kind: 'status-unknown' }
  | { kind: 'discard-conflict' };

export type PendingEnrollmentActivationRetryResult =
  | { kind: 'active' }
  | { kind: 'operation-in-progress' }
  | { kind: 'invalid-action' }
  | { kind: 'local-state-unknown' }
  | { kind: 'no-pending-proof' }
  | { kind: 'pair-not-current' }
  | { kind: 'status-unknown' }
  | { kind: 'terminal-preserved'; status: 'revoked' | 'expired' }
  | { kind: 'activation-unknown' }
  | { kind: 'promotion-unknown' }
  | { kind: 'promotion-conflict' };

interface PairingContext {
  capability: string;
  pairingId: string;
  pairEpoch: string;
}

const enrollmentActionsInFlight = new Set<string>();

function currentPairingContext(conversationId: string): PairingContext | null {
  const pair = usePiSessionStore.getState();
  if (useTreeStore.getState().currentConversation?.id !== conversationId) return null;
  if (pair.connection !== 'connected' || !pair.capability || !pair.pairingId || !pair.pairEpoch) return null;
  return { capability: pair.capability, pairingId: pair.pairingId, pairEpoch: pair.pairEpoch };
}

function contextStillCurrent(conversationId: string, expected: PairingContext): boolean {
  const current = currentPairingContext(conversationId);
  return !!current && current.capability === expected.capability &&
    current.pairingId === expected.pairingId && current.pairEpoch === expected.pairEpoch;
}

function proofFromAttempt(attempt: ConversationEnrollmentProofStored): EnrollmentProofToStore {
  return {
    attemptId: attempt.attemptId,
    pairingId: attempt.pairingId,
    pairEpoch: attempt.pairEpoch,
    expiresAtMs: attempt.expiresAtMs,
    resourceId: attempt.resourceId,
    secret: attempt.secret,
  };
}

export async function enrollConversationResource(
  action: ConversationEnrollmentAction,
): Promise<ConversationEnrollmentResult> {
  if (!action || typeof action.conversationId !== 'string' || action.conversationId.trim().length === 0 ||
      action.enrollmentConsentVersion !== 1) return { kind: 'invalid-action' };
  const conversationId = action.conversationId;
  const consentVersion = action.enrollmentConsentVersion;
  if (enrollmentActionsInFlight.has(conversationId)) return { kind: 'operation-in-progress' };
  enrollmentActionsInFlight.add(conversationId);
  try {
    return await enrollConversationResourceLocked({ conversationId, enrollmentConsentVersion: consentVersion });
  } finally {
    enrollmentActionsInFlight.delete(conversationId);
  }
}

async function enrollConversationResourceLocked(
  action: ConversationEnrollmentAction,
): Promise<ConversationEnrollmentResult> {
  const { conversationId, enrollmentConsentVersion: consentVersion } = action;
  const context = currentPairingContext(conversationId);
  if (!context) {
    return useTreeStore.getState().currentConversation?.id === conversationId
      ? { kind: 'pair-not-connected' }
      : { kind: 'conversation-not-current' };
  }

  let existingAttempt: ConversationEnrollmentAttempt | undefined;
  let existingCredential: ConversationResourceCredential | undefined;
  try {
    existingAttempt = await getConversationEnrollmentAttempt(conversationId);
    existingCredential = await getConversationResourceCredential(conversationId);
  } catch {
    return { kind: 'local-state-unavailable' };
  }
  if (existingAttempt) return { kind: 'attempt-already-exists', state: existingAttempt.state };
  if (existingCredential) return { kind: 'already-enrolled' };
  if (!contextStillCurrent(conversationId, context)) return { kind: 'context-changed' };

  let challenge: PiConversationEnrollmentChallenge;
  try {
    challenge = await requestConversationEnrollmentChallenge(context.capability);
  } catch {
    return { kind: 'challenge-unknown' };
  }
  if (!contextStillCurrent(conversationId, context)) return { kind: 'context-changed' };

  let reservationToken: string | null;
  try {
    reservationToken = await reserveConversationEnrollmentAttempt(conversationId, {
      attemptId: challenge.attemptId,
      pairingId: context.pairingId,
      pairEpoch: context.pairEpoch,
      expiresAtMs: challenge.expiresAtMs,
    });
  } catch {
    return { kind: 'reservation-unavailable' };
  }
  if (!reservationToken) return { kind: 'reservation-unavailable' };
  if (!contextStillCurrent(conversationId, context)) return { kind: 'reserved-context-changed' };

  let issued: PiConversationResourceCredentialIssue;
  try {
    issued = await issueConversationResourceCredential(context.capability, {
      attemptId: challenge.attemptId,
      enrollmentConsentVersion: consentVersion,
    });
  } catch {
    // Issuance may have committed before the response was lost. Keep the reservation and never retry here.
    return { kind: 'issuance-unknown' };
  }

  const proof: EnrollmentProofToStore = {
    attemptId: issued.attemptId,
    pairingId: context.pairingId,
    pairEpoch: context.pairEpoch,
    expiresAtMs: issued.expiresAtMs,
    resourceId: issued.resourceId,
    secret: issued.secret,
  };
  let stored: EnrollmentAttemptStoreResult;
  try {
    stored = await storeConversationEnrollmentProof(conversationId, reservationToken, proof);
  } catch {
    return { kind: 'proof-storage-unknown' };
  }
  if (stored !== 'stored') return { kind: 'proof-storage-failed' };
  if (!contextStillCurrent(conversationId, context)) return { kind: 'proof-stored-awaiting-activation' };

  try {
    await activateConversationResourceCredential(context.capability, proof);
  } catch {
    // The activation may have committed even if its response was lost. Preserve the proof for explicit reconciliation.
    return { kind: 'activation-unknown' };
  }
  try {
    const promoted = await promoteConversationEnrollmentAttempt(conversationId, reservationToken, proof, 'active');
    return promoted === 'promoted' ? { kind: 'active' } : { kind: 'promotion-conflict' };
  } catch {
    return { kind: 'promotion-unknown' };
  }
}

export async function reconcileConversationEnrollment(
  conversationId: string,
): Promise<ConversationEnrollmentReconciliationResult> {
  if (enrollmentActionsInFlight.has(conversationId)) return { kind: 'operation-in-progress' };
  enrollmentActionsInFlight.add(conversationId);
  try {
    return await reconcileConversationEnrollmentLocked(conversationId);
  } finally {
    enrollmentActionsInFlight.delete(conversationId);
  }
}

async function reconcileConversationEnrollmentLocked(
  conversationId: string,
): Promise<ConversationEnrollmentReconciliationResult> {
  let attempt: ConversationEnrollmentAttempt | undefined;
  try {
    attempt = await getConversationEnrollmentAttempt(conversationId);
  } catch {
    return { kind: 'status-unknown' };
  }
  if (!attempt) return { kind: 'no-local-attempt' };
  if (attempt.state === 'reserved') return { kind: 'reserved-without-proof' };

  const proof = proofFromAttempt(attempt);
  let status: PiConversationEnrollmentStatus;
  try {
    status = await getConversationEnrollmentStatus(proof);
  } catch {
    return { kind: 'status-unknown' };
  }
  if (status === 'pending') {
    const context = currentPairingContext(conversationId);
    return {
      kind: 'pending',
      retryAvailable: !!context && context.pairingId === attempt.pairingId && context.pairEpoch === attempt.pairEpoch,
    };
  }
  if (status === 'revoked' || status === 'expired') {
    return { kind: 'terminal-awaiting-explicit-discard', status };
  }
  try {
    const promoted = await promoteConversationEnrollmentAttempt(
      conversationId,
      attempt.reservationToken,
      proof,
      'active',
    );
    return promoted === 'promoted' ? { kind: 'active' } : { kind: 'promotion-conflict' };
  } catch {
    return { kind: 'promotion-unknown' };
  }
}

export async function discardConversationEnrollment(
  conversationId: string,
): Promise<ConversationEnrollmentDiscardResult> {
  if (typeof conversationId !== 'string' || conversationId.trim().length === 0) return { kind: 'invalid-action' };
  if (enrollmentActionsInFlight.has(conversationId)) return { kind: 'operation-in-progress' };
  enrollmentActionsInFlight.add(conversationId);
  try {
    let attempt: ConversationEnrollmentAttempt | undefined;
    try {
      attempt = await getConversationEnrollmentAttempt(conversationId);
    } catch {
      return { kind: 'local-state-unknown' };
    }
    if (!attempt) return { kind: 'no-local-attempt' };
    if (attempt.state === 'reserved') {
      try {
        const result = await discardConversationEnrollmentAttempt(conversationId, attempt.reservationToken);
        return result === 'discarded' ? { kind: 'reserved-discarded' } : { kind: 'discard-conflict' };
      } catch {
        return { kind: 'local-state-unknown' };
      }
    }

    const proof = proofFromAttempt(attempt);
    let status: PiConversationEnrollmentStatus;
    try {
      status = await getConversationEnrollmentStatus(proof);
    } catch {
      return { kind: 'status-unknown' };
    }
    if (status === 'pending') return { kind: 'pending-preserved' };
    if (status === 'active') return { kind: 'active-preserved' };
    try {
      const result = await discardConversationEnrollmentAttempt(conversationId, attempt.reservationToken, proof, status);
      return result === 'discarded' ? { kind: 'terminal-discarded', status } : { kind: 'discard-conflict' };
    } catch {
      return { kind: 'local-state-unknown' };
    }
  } finally {
    enrollmentActionsInFlight.delete(conversationId);
  }
}

export async function retryPendingConversationEnrollmentActivation(
  conversationId: string,
): Promise<PendingEnrollmentActivationRetryResult> {
  if (typeof conversationId !== 'string' || conversationId.trim().length === 0) return { kind: 'invalid-action' };
  if (enrollmentActionsInFlight.has(conversationId)) return { kind: 'operation-in-progress' };
  enrollmentActionsInFlight.add(conversationId);
  try {
    const context = currentPairingContext(conversationId);
    if (!context) return { kind: 'pair-not-current' };
    let attempt: ConversationEnrollmentAttempt | undefined;
    try {
      attempt = await getConversationEnrollmentAttempt(conversationId);
    } catch {
      return { kind: 'local-state-unknown' };
    }
    if (!attempt || attempt.state !== 'proof-stored') return { kind: 'no-pending-proof' };
    if (attempt.pairingId !== context.pairingId || attempt.pairEpoch !== context.pairEpoch) return { kind: 'pair-not-current' };

    const proof = proofFromAttempt(attempt);
    let status: PiConversationEnrollmentStatus;
    try {
      status = await getConversationEnrollmentStatus(proof);
    } catch {
      return { kind: 'status-unknown' };
    }
    if (status === 'revoked' || status === 'expired') return { kind: 'terminal-preserved', status };
    if (status === 'active') {
      try {
        const promoted = await promoteConversationEnrollmentAttempt(conversationId, attempt.reservationToken, proof, 'active');
        return promoted === 'promoted' ? { kind: 'active' } : { kind: 'promotion-conflict' };
      } catch {
        return { kind: 'promotion-unknown' };
      }
    }
    if (!contextStillCurrent(conversationId, context)) return { kind: 'pair-not-current' };
    try {
      await activateConversationResourceCredential(context.capability, proof);
    } catch {
      return { kind: 'activation-unknown' };
    }
    try {
      const promoted = await promoteConversationEnrollmentAttempt(conversationId, attempt.reservationToken, proof, 'active');
      return promoted === 'promoted' ? { kind: 'active' } : { kind: 'promotion-conflict' };
    } catch {
      return { kind: 'promotion-unknown' };
    }
  } finally {
    enrollmentActionsInFlight.delete(conversationId);
  }
}
