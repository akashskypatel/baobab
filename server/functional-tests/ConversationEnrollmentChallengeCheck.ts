import assert from "node:assert/strict";
import {
  createConversationEnrollmentChallengeStore,
  type CurrentBrowserPairBinding,
} from "../src/services/conversation-enrollment-challenges.js";

let nowMs = 1_000;
const store = createConversationEnrollmentChallengeStore(() => nowMs);
const pair: CurrentBrowserPairBinding = {
  pairingId: "pair-a",
  pairEpoch: "epoch-a",
  state: "approved",
  browserCapabilityExpiresAt: 50_000,
  bridgeLeaseExpiresAt: 7_000,
  browserLeaseExpiresAt: 8_000,
};

const challenge = store.issue(pair);
assert.equal(!!challenge, true, "an approved live pair may issue a challenge");
if (!challenge) throw new Error("challenge_missing");
assert.match(challenge.attemptId, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
assert.equal(challenge.expiresAtMs, pair.bridgeLeaseExpiresAt, "challenge expires at the shortest pair lease");

assert.equal(store.consume(challenge.attemptId, { ...pair, pairingId: "pair-b" }), null);
assert.equal(store.outstandingCount, 1, "wrong pairing ID does not mutate the challenge");
assert.equal(store.consume(challenge.attemptId, { ...pair, pairEpoch: "epoch-b" }), null);
assert.equal(store.outstandingCount, 1, "wrong epoch does not mutate the challenge");
assert.equal(store.consume(challenge.attemptId, pair), challenge.attemptId);
assert.equal(store.consume(challenge.attemptId, pair), null, "challenge is consumed once");
assert.equal(store.outstandingCount, 0);

const expiring = store.issue(pair);
assert.equal(!!expiring, true);
if (!expiring) throw new Error("expiring_challenge_missing");
nowMs = expiring.expiresAtMs;
assert.equal(store.consume(expiring.attemptId, pair), null, "expiry equality is rejected");
assert.equal(store.outstandingCount, 0, "expired challenge is discarded");

nowMs = 10_000;
const bounded = createConversationEnrollmentChallengeStore(() => nowMs);
const longLeasePair = { ...pair, browserCapabilityExpiresAt: 200_000, bridgeLeaseExpiresAt: 150_000, browserLeaseExpiresAt: 160_000 };
const outstanding = Array.from({ length: 8 }, () => bounded.issue(longLeasePair));
assert.equal(outstanding.every(Boolean), true, "challenge count reaches its bound");
assert.equal(bounded.issue(longLeasePair), null, "challenge count is bounded");
nowMs = 70_000;
assert.equal(bounded.expire(), 8, "expiry sweep discards outstanding challenges");
assert.equal(bounded.outstandingCount, 0);

nowMs = 80_000;
const restartPair = { ...pair, browserCapabilityExpiresAt: 100_000,
  bridgeLeaseExpiresAt: 90_000, browserLeaseExpiresAt: 90_000 };
const beforeRestart = store.issue(restartPair);
assert.equal(!!beforeRestart, true);
if (!beforeRestart) throw new Error("restart_challenge_missing");
const restartedStore = createConversationEnrollmentChallengeStore(() => nowMs);
assert.equal(restartedStore.outstandingCount, 0, "process restart begins with an empty store");
assert.equal(restartedStore.consume(beforeRestart.attemptId, restartPair), null, "pre-restart challenge is unavailable");

const liveAtNow: CurrentBrowserPairBinding = { ...pair, browserCapabilityExpiresAt: 100_000,
  bridgeLeaseExpiresAt: 100_000, browserLeaseExpiresAt: 100_000 };
assert.equal(store.issue({ ...liveAtNow, state: "pending" }), null, "pending pair cannot issue");
assert.equal(store.issue({ ...liveAtNow, browserLeaseExpiresAt: nowMs }), null, "expired browser lease cannot issue");
assert.equal(store.outstandingCount, 1, "denied issuance does not add challenge state");

process.stdout.write("PASS ConversationEnrollmentChallengeCheck\n");
