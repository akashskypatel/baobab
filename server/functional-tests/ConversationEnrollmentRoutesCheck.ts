import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import Database from "better-sqlite3";
import Fastify from "fastify";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { authorizeConversationResource, initializeConversationResourceCapabilities } from "../src/db/conversation-resource-capabilities.js";
import { initializeConversationResourceEnrollmentSchema } from "../src/db/conversation-resource-enrollments.js";
import { createConversationEnrollmentChallengeStore } from "../src/services/conversation-enrollment-challenges.js";
import { piSessionRoutes } from "../src/routes/piSessions.js";

function digest(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

async function run(): Promise<void> {
  const directory = mkdtempSync(join(tmpdir(), "baobab-enrollment-routes-"));
  const db = new Database(join(directory, "test.sqlite"));
  const app = Fastify({ logger: false });
  let challengeNow = Date.now();
  const challenges = createConversationEnrollmentChallengeStore(() => challengeNow);
  const host = { host: "127.0.0.1:3001" };
  try {
    initializeConversationResourceCapabilities(db);
    initializeConversationResourceEnrollmentSchema(db);
    await app.register(async instance => {
      await piSessionRoutes(instance, undefined, { database: db, enrollmentChallenges: challenges });
    }, { prefix: "/api/pi" });
    await app.ready();

    const anonymousChallenge = await app.inject({ method: "POST", url: "/api/pi/conversation-enrollment/challenges", headers: host, payload: {} });
    assert.equal(anonymousChallenge.statusCode, 401);
    assert.equal(anonymousChallenge.headers["cache-control"], "no-store");

    async function pair(label: string): Promise<{ capability: string; bridgeToken: string; pairingId: string; bridgeId: string; sessionId: string; pairEpoch: string }> {
      const code = randomBytes(16).toString("hex").toUpperCase();
      const bridgeToken = randomBytes(32).toString("hex");
      const pairingId = randomUUID();
      const bridgeId = `bridge-${label}`;
      const sessionId = `session-${label}`;
      const registration = await app.inject({
        method: "POST",
        url: "/api/pi/pairings",
        headers: host,
        payload: {
          protocolVersion: 1,
          pairingId,
          bridgeId,
          sessionId,
          pairingCodeHash: digest(code),
          bridgeTokenHash: digest(bridgeToken),
        },
      });
      assert.equal(registration.statusCode, 201, "synthetic pairing register");
      const claim = await app.inject({
        method: "POST",
        url: "/api/pi/pairings/claim",
        headers: host,
        payload: { code, consentToVisibleText: true, consentVersion: 1 },
      });
      assert.equal(claim.statusCode, 200, "existing Pi-visible-text pairing claim");
      assert.equal(claim.headers["cache-control"], "no-store");
      const body = claim.json();
      assert.equal(typeof body.capability, "string");
      assert.equal(typeof body.pairEpoch, "string");
      return { capability: body.capability as string, bridgeToken, pairingId, bridgeId, sessionId, pairEpoch: body.pairEpoch as string };
    }

    const pairA = await pair("a");
    const pairB = await pair("b");
    const authA = { ...host, authorization: `Bearer ${pairA.capability}` };
    const authB = { ...host, authorization: `Bearer ${pairB.capability}` };

    const bridgeA = { ...host, authorization: `Bearer ${pairA.bridgeToken}` };
    const snapshot8 = { protocolVersion: 1, pairingId: pairA.pairingId, bridgeId: pairA.bridgeId,
      sessionId: pairA.sessionId, pairEpoch: pairA.pairEpoch, sequence: 8, state: "idle", entryCount: 1,
      entries: [{ id: "entry-8", parentId: null, role: "user", text: "synthetic eight" }] };
    const postSnapshot = (payload: typeof snapshot8) => app.inject({ method: "POST", url: "/api/pi/sessions/snapshot", headers: bridgeA, payload });
    const getSnapshot = () => app.inject({ method: "GET", url: "/api/pi/sessions/snapshot", headers: authA });
    assert.equal((await postSnapshot(snapshot8)).statusCode, 204, "accept snapshot 8");
    const accepted8 = await getSnapshot();
    assert.equal(accepted8.statusCode, 200);
    assert.deepEqual(accepted8.json(), snapshot8);
    for (const rejected of [snapshot8, { ...snapshot8, entries: [{ ...snapshot8.entries[0], text: "synthetic conflict" }] },
      { ...snapshot8, sequence: 7 }, { ...snapshot8, sequence: 9, pairEpoch: "other-epoch" }]) {
      const response = await postSnapshot(rejected);
      assert.equal(response.statusCode, 400, "reject noncurrent snapshot");
      assert.deepEqual(response.json(), { error: "invalid_session_snapshot" });
      const retained = await getSnapshot();
      assert.equal(retained.statusCode, 200);
      assert.deepEqual(retained.json(), snapshot8, "retain accepted snapshot after rejection");
    }
    const snapshot9 = { ...snapshot8, sequence: 9, entries: [{ ...snapshot8.entries[0], text: "synthetic nine" }] };
    assert.equal((await postSnapshot(snapshot9)).statusCode, 204, "accept snapshot 9");
    const accepted9 = await getSnapshot();
    assert.equal(accepted9.statusCode, 200);
    assert.deepEqual(accepted9.json(), snapshot9);

    const oversizedMarker = "SYNTHETIC_ENROLLMENT_INPUT_MUST_NOT_ECHO";
    const oversized = await app.inject({
      method: "POST",
      url: "/api/pi/conversation-enrollment/challenges",
      headers: { ...authA, "content-type": "application/json" },
      payload: JSON.stringify({ value: oversizedMarker + "x".repeat(1_500) }),
    });
    assert.equal(oversized.statusCode, 413);
    assert.equal(oversized.headers["cache-control"], "no-store");
    assert.deepEqual(oversized.json(), { error: "enrollment_request_too_large" });
    assert.equal(oversized.body.includes(oversizedMarker), false, "parser error does not echo submitted data");

    const extraLocalIdentity = await app.inject({
      method: "POST",
      url: "/api/pi/conversation-enrollment/challenges",
      headers: authA,
      payload: { conversationId: "client-controlled", projectId: "not-authority" },
    });
    assert.equal(extraLocalIdentity.statusCode, 400, "local IDs are not accepted as enrollment authority");

    const challenge = await app.inject({
      method: "POST",
      url: "/api/pi/conversation-enrollment/challenges",
      headers: authA,
      payload: {},
    });
    assert.equal(challenge.statusCode, 201);
    assert.equal(challenge.headers["cache-control"], "no-store");
    const challengeBody = challenge.json();
    assert.deepEqual(Object.keys(challengeBody).sort(), ["attemptId", "expiresAtMs"]);
    assert.equal(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(challengeBody.attemptId), true);

    const unconfirmed = await app.inject({
      method: "POST",
      url: "/api/pi/conversation-enrollment/issue",
      headers: authA,
      payload: { attemptId: challengeBody.attemptId, enrollmentConsentVersion: 2 },
    });
    assert.equal(unconfirmed.statusCode, 400, "enrollment consent version is separate and exact");
    assert.equal(unconfirmed.headers["cache-control"], "no-store");
    assert.equal(challenges.outstandingCount, 1, "unconfirmed issue does not consume the challenge");

    const wrongPairIssue = await app.inject({
      method: "POST",
      url: "/api/pi/conversation-enrollment/issue",
      headers: authB,
      payload: { attemptId: challengeBody.attemptId, enrollmentConsentVersion: 1 },
    });
    assert.equal(wrongPairIssue.statusCode, 409, "challenge is bound to its original pair and epoch");
    assert.equal(wrongPairIssue.headers["cache-control"], "no-store");
    assert.equal(challenges.outstandingCount, 1, "mismatched pair does not consume the challenge");

    const issued = await app.inject({
      method: "POST",
      url: "/api/pi/conversation-enrollment/issue",
      headers: authA,
      payload: { attemptId: challengeBody.attemptId, enrollmentConsentVersion: 1 },
    });
    assert.equal(issued.statusCode, 201);
    assert.equal(issued.headers["cache-control"], "no-store");
    const issuedBody = issued.json();
    assert.deepEqual(Object.keys(issuedBody).sort(), ["attemptId", "expiresAtMs", "resourceId", "secret"].sort());
    assert.equal(/^[A-Za-z0-9_-]{43}$/.test(issuedBody.secret), true);
    assert.equal(challenges.outstandingCount, 0);
    assert.equal(authorizeConversationResource(db, issuedBody.resourceId, issuedBody.secret).status, "denied",
      "pending resource cannot pass the existing v1 authorizer");

    const pendingStatus = await app.inject({
      method: "POST",
      url: "/api/pi/conversation-enrollment/status",
      headers: host,
      payload: { attemptId: issuedBody.attemptId, resourceId: issuedBody.resourceId, secret: issuedBody.secret },
    });
    assert.equal(pendingStatus.statusCode, 200);
    assert.equal(pendingStatus.headers["cache-control"], "no-store");
    assert.deepEqual(pendingStatus.json(), { status: "pending" });
    const wrongSecretBytes = Buffer.from(issuedBody.secret, "base64url");
    wrongSecretBytes[0] ^= 1;
    const deniedStatus = await app.inject({
      method: "POST",
      url: "/api/pi/conversation-enrollment/status",
      headers: host,
      payload: { attemptId: issuedBody.attemptId, resourceId: issuedBody.resourceId,
        secret: wrongSecretBytes.toString("base64url") },
    });
    assert.equal(deniedStatus.statusCode, 401);
    assert.equal(deniedStatus.headers["cache-control"], "no-store");
    assert.deepEqual(deniedStatus.json(), { error: "enrollment_status_denied" });
    assert.equal(db.prepare<[string], { state: string }>(
      "SELECT state FROM conversation_resource_enrollments_v1 WHERE attempt_id = ?",
    ).get(issuedBody.attemptId)?.state, "pending", "status lookup does not mutate pending attempts");

    const replayIssue = await app.inject({
      method: "POST",
      url: "/api/pi/conversation-enrollment/issue",
      headers: authA,
      payload: { attemptId: challengeBody.attemptId, enrollmentConsentVersion: 1 },
    });
    assert.equal(replayIssue.statusCode, 409, "consumed challenge cannot issue a second credential");
    assert.equal(replayIssue.headers["cache-control"], "no-store");
    assert.equal(replayIssue.body.includes(issuedBody.secret), false, "error response does not disclose the secret");

    const mismatchedActivation = await app.inject({
      method: "POST",
      url: "/api/pi/conversation-enrollment/activate",
      headers: authB,
      payload: { attemptId: issuedBody.attemptId, resourceId: issuedBody.resourceId, secret: issuedBody.secret },
    });
    assert.equal(mismatchedActivation.statusCode, 409);
    assert.equal(mismatchedActivation.headers["cache-control"], "no-store");
    assert.equal(authorizeConversationResource(db, issuedBody.resourceId, issuedBody.secret).status, "denied");

    const activated = await app.inject({
      method: "POST",
      url: "/api/pi/conversation-enrollment/activate",
      headers: authA,
      payload: { attemptId: issuedBody.attemptId, resourceId: issuedBody.resourceId, secret: issuedBody.secret },
    });
    assert.equal(activated.statusCode, 200, "activation after client storage confirmation");
    assert.equal(activated.headers["cache-control"], "no-store");
    assert.deepEqual(activated.json(), { status: "activated" });
    assert.deepEqual(authorizeConversationResource(db, issuedBody.resourceId, issuedBody.secret), { status: "authorized" });

    const replayActivation = await app.inject({
      method: "POST",
      url: "/api/pi/conversation-enrollment/activate",
      headers: authA,
      payload: { attemptId: issuedBody.attemptId, resourceId: issuedBody.resourceId, secret: issuedBody.secret },
    });
    assert.equal(replayActivation.statusCode, 200);
    assert.deepEqual(replayActivation.json(), { status: "already-activated" });

    const expiringChallenge = await app.inject({
      method: "POST",
      url: "/api/pi/conversation-enrollment/challenges",
      headers: authA,
      payload: {},
    });
    assert.equal(expiringChallenge.statusCode, 201);
    const expiringBody = expiringChallenge.json();
    challengeNow = expiringBody.expiresAtMs;
    const expiredIssue = await app.inject({
      method: "POST",
      url: "/api/pi/conversation-enrollment/issue",
      headers: authA,
      payload: { attemptId: expiringBody.attemptId, enrollmentConsentVersion: 1 },
    });
    assert.equal(expiredIssue.statusCode, 409, "expired challenge cannot issue a resource");
    assert.equal(expiredIssue.headers["cache-control"], "no-store");

    const revoked = await app.inject({ method: "POST", url: "/api/pi/sessions/revoke", headers: authA });
    assert.equal(revoked.statusCode, 204);
    assert.deepEqual(authorizeConversationResource(db, issuedBody.resourceId, issuedBody.secret), { status: "authorized" },
      "activated resource stays independent of later pair revocation");
    const statusAfterPairRevoke = await app.inject({
      method: "POST",
      url: "/api/pi/conversation-enrollment/status",
      headers: host,
      payload: { attemptId: issuedBody.attemptId, resourceId: issuedBody.resourceId, secret: issuedBody.secret },
    });
    assert.equal(statusAfterPairRevoke.statusCode, 200);
    assert.equal(statusAfterPairRevoke.headers["cache-control"], "no-store");
    assert.deepEqual(statusAfterPairRevoke.json(), { status: "active" });
    const activationAfterRevoke = await app.inject({
      method: "POST",
      url: "/api/pi/conversation-enrollment/activate",
      headers: authA,
      payload: { attemptId: issuedBody.attemptId, resourceId: issuedBody.resourceId, secret: issuedBody.secret },
    });
    assert.equal(activationAfterRevoke.statusCode, 401, "revoked pair cannot reauthorize an enrollment request");

    const resourceRevocation = await app.inject({
      method: "POST",
      url: "/api/pi/conversation-enrollment/revoke",
      headers: host,
      payload: { resourceId: issuedBody.resourceId, secret: issuedBody.secret },
    });
    assert.equal(resourceRevocation.statusCode, 200, "resource proof revokes after its pairing is gone");
    assert.equal(resourceRevocation.headers["cache-control"], "no-store");
    assert.deepEqual(resourceRevocation.json(), { status: "revoked" });
    assert.deepEqual(authorizeConversationResource(db, issuedBody.resourceId, issuedBody.secret), { status: "denied" });
    const statusAfterResourceRevoke = await app.inject({
      method: "POST",
      url: "/api/pi/conversation-enrollment/status",
      headers: host,
      payload: { attemptId: issuedBody.attemptId, resourceId: issuedBody.resourceId, secret: issuedBody.secret },
    });
    assert.equal(statusAfterResourceRevoke.statusCode, 200);
    assert.deepEqual(statusAfterResourceRevoke.json(), { status: "revoked" });
    const replayResourceRevocation = await app.inject({
      method: "POST",
      url: "/api/pi/conversation-enrollment/revoke",
      headers: host,
      payload: { resourceId: issuedBody.resourceId, secret: issuedBody.secret },
    });
    assert.equal(replayResourceRevocation.statusCode, 200, "valid revocation replay is idempotent");
    assert.equal(replayResourceRevocation.headers["cache-control"], "no-store");
    assert.deepEqual(replayResourceRevocation.json(), { status: "revoked" });
    const invalidResourceRevocation = await app.inject({
      method: "POST",
      url: "/api/pi/conversation-enrollment/revoke",
      headers: host,
      payload: { resourceId: issuedBody.resourceId, secret: wrongSecretBytes.toString("base64url") },
    });
    assert.equal(invalidResourceRevocation.statusCode, 401);
    assert.equal(invalidResourceRevocation.headers["cache-control"], "no-store");
    assert.deepEqual(invalidResourceRevocation.json(), { error: "enrollment_revocation_denied" });

    const stalePairChallenge = await app.inject({
      method: "POST",
      url: "/api/pi/conversation-enrollment/challenges",
      headers: authA,
      payload: {},
    });
    assert.equal(stalePairChallenge.statusCode, 401);
    assert.equal(challenges.outstandingCount, 0, "expired challenge was discarded at activation");

    const uninitializedDb = new Database(join(directory, "uninitialized.sqlite"));
    const uninitializedApp = Fastify({ logger: false });
    const uninitializedChallenges = createConversationEnrollmentChallengeStore();
    try {
      await uninitializedApp.register(async instance => {
        await piSessionRoutes(instance, undefined, { database: uninitializedDb, enrollmentChallenges: uninitializedChallenges });
      }, { prefix: "/api/pi" });
      await uninitializedApp.ready();
      const codeC = randomBytes(16).toString("hex").toUpperCase();
      const bridgeTokenC = randomBytes(32).toString("hex");
      const registrationC = await uninitializedApp.inject({
        method: "POST",
        url: "/api/pi/pairings",
        headers: host,
        remoteAddress: "127.0.0.2",
        payload: {
          protocolVersion: 1,
          pairingId: randomUUID(),
          bridgeId: "bridge-uninitialized-db",
          sessionId: "session-uninitialized-db",
          pairingCodeHash: digest(codeC),
          bridgeTokenHash: digest(bridgeTokenC),
        },
      });
      assert.equal(registrationC.statusCode, 201, "unrelated pairing routes do not open the injected DB");
      const claimC = await uninitializedApp.inject({
        method: "POST",
        url: "/api/pi/pairings/claim",
        headers: host,
        remoteAddress: "127.0.0.2",
        payload: { code: codeC, consentToVisibleText: true, consentVersion: 1 },
      });
      assert.equal(claimC.statusCode, 200);
      const capabilityC = claimC.json().capability as string;
      const authC = { ...host, authorization: `Bearer ${capabilityC}` };
      const challengeC = await uninitializedApp.inject({
        method: "POST",
        url: "/api/pi/conversation-enrollment/challenges",
        headers: authC,
        remoteAddress: "127.0.0.2",
        payload: {},
      });
      assert.equal(challengeC.statusCode, 201, "challenge storage is independent of enrollment DB setup");
      const challengeCBody = challengeC.json();
      const setupFailure = await uninitializedApp.inject({
        method: "POST",
        url: "/api/pi/conversation-enrollment/issue",
        headers: authC,
        remoteAddress: "127.0.0.2",
        payload: { attemptId: challengeCBody.attemptId, enrollmentConsentVersion: 1 },
      });
      assert.equal(setupFailure.statusCode, 503, "repository setup failure is generic");
      assert.equal(setupFailure.headers["cache-control"], "no-store");
      assert.deepEqual(setupFailure.json(), { error: "enrollment_unavailable" });
      assert.equal(uninitializedChallenges.outstandingCount, 1, "repository setup failure leaves challenge unconsumed");
    } finally {
      try {
        await uninitializedApp.close();
      } finally {
        uninitializedDb.close();
      }
    }
  } finally {
    try {
      await app.close();
    } finally {
      try {
        db.close();
      } finally {
        rmSync(directory, { recursive: true, force: true });
      }
    }
  }
}

run().then(() => process.stdout.write("PASS ConversationEnrollmentRoutesCheck\n"));
