import { randomUUID } from "node:crypto";

const MAX_CHALLENGES = 8;
const CHALLENGE_TTL_MS = 60_000;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export interface CurrentBrowserPairBinding {
  readonly pairingId: string;
  readonly pairEpoch: string;
  readonly state: "pending" | "approved";
  readonly browserCapabilityExpiresAt?: number;
  readonly bridgeLeaseExpiresAt: number;
  readonly browserLeaseExpiresAt: number;
}

export interface ConversationEnrollmentChallenge {
  readonly attemptId: string;
  readonly expiresAtMs: number;
}

type StoredChallenge = ConversationEnrollmentChallenge & {
  readonly pairingId: string;
  readonly pairEpoch: string;
};

function validBinding(pair: CurrentBrowserPairBinding, nowMs: number): boolean {
  return typeof pair.pairingId === "string" && pair.pairingId.length > 0 && pair.pairingId.length <= 64 &&
    typeof pair.pairEpoch === "string" && pair.pairEpoch.length > 0 && pair.pairEpoch.length <= 128 &&
    pair.state === "approved" && Number.isSafeInteger(pair.browserCapabilityExpiresAt) &&
    Number.isSafeInteger(pair.bridgeLeaseExpiresAt) && Number.isSafeInteger(pair.browserLeaseExpiresAt) &&
    (pair.browserCapabilityExpiresAt as number) > nowMs && pair.bridgeLeaseExpiresAt > nowMs &&
    pair.browserLeaseExpiresAt > nowMs;
}

export function createConversationEnrollmentChallengeStore(now: () => number = Date.now) {
  const challenges = new Map<string, StoredChallenge>();

  function discardExpired(nowMs: number): number {
    let discarded = 0;
    for (const [attemptId, challenge] of challenges) {
      if (challenge.expiresAtMs <= nowMs) {
        challenges.delete(attemptId);
        discarded += 1;
      }
    }
    return discarded;
  }

  return {
    issue(pair: CurrentBrowserPairBinding): ConversationEnrollmentChallenge | null {
      const stamp = now();
      if (!Number.isSafeInteger(stamp) || stamp < 0 || !validBinding(pair, stamp)) return null;
      discardExpired(stamp);
      if (challenges.size >= MAX_CHALLENGES) return null;
      const expiresAtMs = Math.min(
        stamp + CHALLENGE_TTL_MS,
        pair.browserCapabilityExpiresAt as number,
        pair.bridgeLeaseExpiresAt,
        pair.browserLeaseExpiresAt,
      );
      if (!Number.isSafeInteger(expiresAtMs) || expiresAtMs <= stamp) return null;
      const attemptId = randomUUID();
      challenges.set(attemptId, { attemptId, pairingId: pair.pairingId, pairEpoch: pair.pairEpoch, expiresAtMs });
      return { attemptId, expiresAtMs };
    },

    consume(attemptId: unknown, pair: CurrentBrowserPairBinding): string | null {
      if (typeof attemptId !== "string" || !uuidPattern.test(attemptId)) return null;
      const challenge = challenges.get(attemptId);
      if (!challenge) return null;
      if (challenge.pairingId !== pair.pairingId || challenge.pairEpoch !== pair.pairEpoch) return null;
      const stamp = now();
      if (!Number.isSafeInteger(stamp) || stamp < 0) return null;
      if (challenge.expiresAtMs <= stamp || !validBinding(pair, stamp)) {
        challenges.delete(attemptId);
        return null;
      }
      challenges.delete(attemptId);
      return attemptId;
    },

    expire(): number | null {
      const stamp = now();
      if (!Number.isSafeInteger(stamp) || stamp < 0) return null;
      return discardExpired(stamp);
    },

    get outstandingCount(): number {
      return challenges.size;
    },
  };
}
