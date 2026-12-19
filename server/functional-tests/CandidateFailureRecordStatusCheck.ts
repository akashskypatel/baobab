import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import Database from "better-sqlite3";
import Fastify from "fastify";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { initializeConversationResourceCapabilities } from "../src/db/conversation-resource-capabilities.js";
import { initializeConversationResourceEnrollmentSchema } from "../src/db/conversation-resource-enrollments.js";
import { createConversationEnrollmentChallengeStore } from "../src/services/conversation-enrollment-challenges.js";
import { piSessionRoutes } from "../src/routes/piSessions.js";

const digest = (value: string) => createHash("sha256").update(value).digest("hex");

async function run(): Promise<void> {
  const directory = mkdtempSync(join(tmpdir(), "baobab-failure-record-"));
  const db = new Database(join(directory, "test.sqlite"));
  const app = Fastify({ logger: false });
  const host = { host: "127.0.0.1:3001" };
  try {
    initializeConversationResourceCapabilities(db);
    initializeConversationResourceEnrollmentSchema(db);
    await app.register(async instance => {
      await piSessionRoutes(instance, undefined, {
        database: db,
        enrollmentChallenges: createConversationEnrollmentChallengeStore(),
      });
    }, { prefix: "/api/pi" });
    await app.ready();

    const pairingId = randomUUID();
    const bridgeId = `synthetic-${randomUUID()}`;
    const sessionId = `synthetic-${randomUUID()}`;
    const code = randomBytes(16).toString("hex").toUpperCase();
    const bridgeToken = randomBytes(32).toString("hex");
    const registration = await app.inject({
      method: "POST", url: "/api/pi/pairings", headers: host,
      payload: {
        protocolVersion: 1, pairingId, bridgeId, sessionId,
        pairingCodeHash: digest(code), bridgeTokenHash: digest(bridgeToken),
      },
    });
    assert.equal(registration.statusCode, 201);
    const claim = await app.inject({
      method: "POST", url: "/api/pi/pairings/claim", headers: host,
      payload: { code, consentToVisibleText: true, consentVersion: 1 },
    });
    assert.equal(claim.statusCode, 200);
    const claimBody = claim.json();
    const pairEpoch = claimBody.pairEpoch as string;
    const browserCapability = claimBody.capability as string;
    const bridge = { ...host, authorization: `Bearer ${bridgeToken}` };
    const browser = { ...host, authorization: `Bearer ${browserCapability}` };

    const snapshot = await app.inject({
      method: "POST", url: "/api/pi/sessions/snapshot", headers: bridge,
      payload: {
        protocolVersion: 1, pairingId, bridgeId, sessionId, pairEpoch,
        sequence: 1, state: "idle", entryCount: 1,
        entries: [{ id: "base-entry", parentId: null, role: "user", text: "SYNTHETIC_SNAPSHOT_SECRET_SENTINEL" }],
      },
    });
    assert.equal(snapshot.statusCode, 204);

    function event(setId: string, generation: number, branchId: string, state: "pending" | "streaming" | "error", branchSequence: number, branchIds: string[], delta?: string, errorCode = "provider_error") {
      return {
        protocolVersion: 1, pairingId, bridgeId, sessionId, pairEpoch,
        setId, setGeneration: generation, baseEntryId: "base-entry", snapshotSequence: 1,
        branchId, branchIndex: 0, branchCount: branchIds.length, branchSequence, state,
        modelId: "test-model", requestedTokensPerBranch: 1,
        requestedTokensTotal: branchIds.length, branchIds,
        ...(delta === undefined ? {} : { delta }),
        ...(state === "error" ? { errorCode } : {}),
      };
    }

    const setId = randomUUID();
    const branchId = randomUUID();
    const queuedId = randomUUID();
    const initial = event(setId, 1, branchId, "pending", 0, [branchId, queuedId]);
    assert.equal((await app.inject({ method: "POST", url: "/api/pi/sessions/candidates/events", headers: bridge, payload: initial })).statusCode, 204);
    const statusPayload = { pairingId, pairEpoch, setId, setGeneration: 1 };
    const status = async () => app.inject({ method: "POST", url: "/api/pi/sessions/candidates/status", headers: bridge, payload: statusPayload });
    const pendingResponse = await status();
    assert.equal(pendingResponse.statusCode, 200);
    const pending = pendingResponse.json();
    assert.equal(pending.branches.find((branch: { branchId: string }) => branch.branchId === branchId).failureRecord, undefined);
    const sentinel = "SYNTHETIC_PARTIAL_SECRET_SENTINEL";
    assert.equal((await app.inject({ method: "POST", url: "/api/pi/sessions/candidates/events", headers: bridge, payload: event(setId, 1, branchId, "streaming", 1, [branchId, queuedId], sentinel) })).statusCode, 204);
    const streamingResponse = await status();
    assert.equal(streamingResponse.statusCode, 200);
    const streaming = streamingResponse.json();
    assert.equal(streaming.branches.find((branch: { branchId: string }) => branch.branchId === branchId).byteLength, Buffer.byteLength(sentinel));
    assert.equal(streaming.branches.find((branch: { branchId: string }) => branch.branchId === branchId).failureRecord, undefined);
    const failed = event(setId, 1, branchId, "error", 2, [branchId, queuedId]);
    assert.equal((await app.inject({ method: "POST", url: "/api/pi/sessions/candidates/events", headers: bridge, payload: failed })).statusCode, 204);
    assert.equal((await app.inject({ method: "POST", url: "/api/pi/sessions/candidates/events", headers: bridge, payload: failed })).statusCode, 204);
    // A conflicting error class at the same terminal sequence is not an identical replay.
    assert.equal((await app.inject({ method: "POST", url: "/api/pi/sessions/candidates/events", headers: bridge, payload: { ...failed, errorCode: "branch_timeout" } })).statusCode, 409);
    const { errorCode: _omittedErrorCode, ...omittedCode } = failed;
    assert.equal((await app.inject({ method: "POST", url: "/api/pi/sessions/candidates/events", headers: bridge, payload: omittedCode })).statusCode, 400);

    const firstResponse = await status();
    assert.equal(firstResponse.statusCode, 200);
    const first = firstResponse.json();
    const failedBranch = first.branches.find((branch: { branchId: string }) => branch.branchId === branchId);
    assert.equal(failedBranch.state, "error");
    assert.equal(failedBranch.byteLength, Buffer.byteLength(sentinel));
    assert.deepEqual(failedBranch.failureRecord, {
      operationId: createHash("sha256").update(`baobab.failure-record.v1:${pairEpoch}:1:${branchId}`).digest("hex"),
      attempt: 1, class: "provider_error", retryable: false, partialRef: null,
      terminalReason: "no_automatic_retry",
    });
    assert.equal(first.branches.find((branch: { branchId: string }) => branch.branchId === queuedId).failureRecord, undefined);
    assert.equal(JSON.stringify(first).includes("SYNTHETIC_SNAPSHOT_SECRET_SENTINEL"), false, "status must not expose snapshot text");
    assert.equal(JSON.stringify(first).includes(sentinel), false, "status must not expose candidate output");
    assert.equal(JSON.stringify(first).includes(bridgeToken), false);
    assert.equal((await app.inject({ method: "POST", url: "/api/pi/sessions/candidates/status", headers: browser, payload: statusPayload })).statusCode, 401, "browser capability cannot authorize bridge status");
    const duplicateResponse = await status();
    assert.equal(duplicateResponse.statusCode, 200);
    const duplicate = duplicateResponse.json();
    assert.equal(duplicate.branches[0].sequence, first.branches[0].sequence);
    assert.equal(duplicate.branches[0].failureRecord?.operationId, failedBranch.failureRecord.operationId);
    assert.equal((await app.inject({
      method: "POST", url: "/api/pi/sessions/candidates/cancel", headers: browser,
      payload: { pairingId, pairEpoch, setId, setGeneration: 1, branchId: queuedId },
    })).statusCode, 204);
    const afterQueuedCancelResponse = await status();
    assert.equal(afterQueuedCancelResponse.statusCode, 200);
    const afterQueuedCancel = afterQueuedCancelResponse.json();
    const queued = afterQueuedCancel.branches.find((branch: { branchId: string }) => branch.branchId === queuedId);
    assert.equal(queued.state, "cancelled");
    assert.equal(queued.startedAt, null);
    assert.equal(queued.failureRecord, undefined);

    const nextSetId = randomUUID();
    const nextBranchId = branchId;
    const next = event(nextSetId, 2, nextBranchId, "pending", 0, [nextBranchId]);
    assert.equal((await app.inject({ method: "POST", url: "/api/pi/sessions/candidates/events", headers: bridge, payload: next })).statusCode, 204);
    assert.equal((await app.inject({
      method: "POST", url: "/api/pi/sessions/candidates/events", headers: bridge,
      payload: event(nextSetId, 2, nextBranchId, "streaming", 1, [nextBranchId], "second-generation synthetic"),
    })).statusCode, 204);
    const nextStatusPayload = { pairingId, pairEpoch, setId: nextSetId, setGeneration: 2 };
    const beforeLate = await app.inject({ method: "POST", url: "/api/pi/sessions/candidates/status", headers: bridge, payload: nextStatusPayload });
    assert.equal(beforeLate.statusCode, 200);
    const beforeState = beforeLate.json();
    const late = await app.inject({
      method: "POST", url: "/api/pi/sessions/candidates/events", headers: bridge,
      payload: event(setId, 1, branchId, "streaming", 3, [branchId, queuedId], "synthetic old generation"),
    });
    assert.equal(late.statusCode, 410);
    assert.deepEqual(late.json(), { error: "candidate_set_retired" });
    const afterLate = await app.inject({ method: "POST", url: "/api/pi/sessions/candidates/status", headers: bridge, payload: nextStatusPayload });
    assert.equal(afterLate.statusCode, 200);
    const afterState = afterLate.json();
    const selected = (value: typeof beforeState) => ({
      setId: value.setId, generation: value.generation, state: value.state, totalBytes: value.totalBytes,
      eventCount: value.eventCount, branchId: value.branches[0].branchId, branchState: value.branches[0].state,
      sequence: value.branches[0].sequence, byteLength: value.branches[0].byteLength, branchEvents: value.branches[0].eventCount,
    });
    assert.deepEqual(selected(beforeState), {
      setId: nextSetId, generation: 2, state: "active", totalBytes: Buffer.byteLength("second-generation synthetic"),
      eventCount: 2, branchId: nextBranchId, branchState: "streaming", sequence: 1,
      byteLength: Buffer.byteLength("second-generation synthetic"), branchEvents: 2,
    });
    assert.deepEqual(selected(afterState), selected(beforeState));
    assert.equal((await app.inject({
      method: "POST", url: "/api/pi/sessions/candidates/events", headers: bridge,
      payload: event(nextSetId, 2, nextBranchId, "error", 2, [nextBranchId], undefined, "branch_timeout"),
    })).statusCode, 204);
    const nextStatusResponse = await app.inject({
      method: "POST", url: "/api/pi/sessions/candidates/status", headers: bridge,
      payload: { pairingId, pairEpoch, setId: nextSetId, setGeneration: 2 },
    });
    assert.equal(nextStatusResponse.statusCode, 200);
    const nextStatus = nextStatusResponse.json();
    assert.deepEqual(nextStatus.branches[0].failureRecord, {
      operationId: createHash("sha256").update(`baobab.failure-record.v1:${pairEpoch}:2:${nextBranchId}`).digest("hex"),
      attempt: 1, class: "branch_timeout", retryable: false, partialRef: null,
      terminalReason: "no_automatic_retry",
    });
    assert.notEqual(nextStatus.branches[0].failureRecord.operationId, failedBranch.failureRecord.operationId, "new generation has a new operation identity");
    const thirdSetId = randomUUID();
    const thirdBranchId = randomUUID();
    const thirdQueuedId = randomUUID();
    const thirdIds = [thirdBranchId, thirdQueuedId];
    assert.equal((await app.inject({ method: "POST", url: "/api/pi/sessions/candidates/events", headers: bridge,
      payload: event(thirdSetId, 3, thirdBranchId, "pending", 0, thirdIds) })).statusCode, 204);
    const thirdDelta = "synthetic first";
    assert.equal((await app.inject({ method: "POST", url: "/api/pi/sessions/candidates/events", headers: bridge,
      payload: event(thirdSetId, 3, thirdBranchId, "streaming", 1, thirdIds, thirdDelta) })).statusCode, 204);
    const thirdPayload = { pairingId, pairEpoch, setId: thirdSetId, setGeneration: 3 };
    const thirdStatus = async () => app.inject({ method: "POST", url: "/api/pi/sessions/candidates/status", headers: bridge, payload: thirdPayload });
    const beforeCancelResponse = await thirdStatus();
    assert.equal(beforeCancelResponse.statusCode, 200);
    const beforeCancel = beforeCancelResponse.json();
    const activeBefore = beforeCancel.branches.find((branch: { branchId: string }) => branch.branchId === thirdBranchId);
    assert.equal(activeBefore.state, "streaming");
    assert.equal(activeBefore.sequence, 1);
    assert.equal(activeBefore.eventCount, 2);
    assert.equal(activeBefore.byteLength, Buffer.byteLength(thirdDelta));
    assert.equal(beforeCancel.state, "active");
    assert.equal(beforeCancel.eventCount, 3);
    assert.equal(beforeCancel.totalBytes, Buffer.byteLength(thirdDelta));
    const thirdNextDelta = " continued";
    const wrongModel = await app.inject({ method: "POST", url: "/api/pi/sessions/candidates/events", headers: bridge,
      payload: { ...event(thirdSetId, 3, thirdBranchId, "streaming", 2, thirdIds, thirdNextDelta), modelId: "other-model" } });
    assert.equal(wrongModel.statusCode, 409);
    assert.deepEqual(wrongModel.json(), { error: "candidate_set_identity_mismatch" });
    const afterWrongModelResponse = await thirdStatus();
    assert.equal(afterWrongModelResponse.statusCode, 200);
    assert.deepEqual(afterWrongModelResponse.json(), beforeCancel);
    assert.equal(beforeCancel.stopRequested, false);
    const queuedBeforeStart = beforeCancel.branches.find((branch: { branchId: string }) => branch.branchId === thirdQueuedId);
    assert.equal(queuedBeforeStart.state, "queued");
    assert.equal(queuedBeforeStart.sequence, 0);
    assert.equal(queuedBeforeStart.startedAt, null);
    assert.equal(queuedBeforeStart.cancelRequested, false);
    const { branchIds: _branchIds, ...queuedStart } = event(thirdSetId, 3, thirdQueuedId, "pending", 1, thirdIds);
    const earlyStart = await app.inject({ method: "POST", url: "/api/pi/sessions/candidates/events", headers: bridge,
      payload: { ...queuedStart, branchIndex: 1 } });
    assert.equal(earlyStart.statusCode, 409);
    assert.deepEqual(earlyStart.json(), { error: "candidate_branch_cannot_start" });
    const afterEarlyStartResponse = await thirdStatus();
    assert.equal(afterEarlyStartResponse.statusCode, 200);
    assert.deepEqual(afterEarlyStartResponse.json(), beforeCancel);
    assert.equal((await app.inject({ method: "POST", url: "/api/pi/sessions/candidates/cancel", headers: browser,
      payload: { pairingId, pairEpoch, setId: thirdSetId, setGeneration: 3, branchId: thirdQueuedId } })).statusCode, 204);
    const afterCancelResponse = await thirdStatus();
    assert.equal(afterCancelResponse.statusCode, 200);
    const afterCancel = afterCancelResponse.json();
    const queuedAfter = afterCancel.branches.find((branch: { branchId: string }) => branch.branchId === thirdQueuedId);
    assert.equal(queuedAfter.state, "cancelled");
    assert.equal(queuedAfter.sequence, 1);
    assert.equal(queuedAfter.eventCount, 2);
    assert.equal(queuedAfter.startedAt, null);
    assert.deepEqual(afterCancel.branches.find((branch: { branchId: string }) => branch.branchId === thirdBranchId), activeBefore);
    assert.equal(afterCancel.state, "active");
    assert.equal(afterCancel.eventCount, 4);
    assert.equal(afterCancel.totalBytes, beforeCancel.totalBytes);
    assert.equal((await app.inject({ method: "POST", url: "/api/pi/sessions/candidates/events", headers: bridge,
      payload: event(thirdSetId, 3, thirdBranchId, "streaming", 2, thirdIds, thirdNextDelta) })).statusCode, 204);
    const continuedResponse = await thirdStatus();
    assert.equal(continuedResponse.statusCode, 200);
    const continued = continuedResponse.json();
    const activeContinued = continued.branches.find((branch: { branchId: string }) => branch.branchId === thirdBranchId);
    assert.equal(continued.state, "active");
    assert.equal(continued.eventCount, 5);
    assert.equal(continued.totalBytes, Buffer.byteLength(thirdDelta + thirdNextDelta));
    assert.equal(activeContinued.state, "streaming");
    assert.equal(activeContinued.sequence, 2);
    assert.equal(activeContinued.eventCount, 3);
    assert.equal(activeContinued.byteLength, Buffer.byteLength(thirdDelta + thirdNextDelta));
    assert.deepEqual(continued.branches.find((branch: { branchId: string }) => branch.branchId === thirdQueuedId), queuedAfter);
    // Separate pairing keeps this cap case independent of generations 1–3.
    const capPairingId = randomUUID();
    const capBridgeId = `synthetic-${randomUUID()}`;
    const capSessionId = `synthetic-${randomUUID()}`;
    const capCode = randomBytes(16).toString("hex").toUpperCase();
    const capToken = randomBytes(32).toString("hex");
    assert.equal((await app.inject({ method: "POST", url: "/api/pi/pairings", headers: host,
      payload: { protocolVersion: 1, pairingId: capPairingId, bridgeId: capBridgeId, sessionId: capSessionId,
        pairingCodeHash: digest(capCode), bridgeTokenHash: digest(capToken) } })).statusCode, 201);
    const capClaim = await app.inject({ method: "POST", url: "/api/pi/pairings/claim", headers: host,
      payload: { code: capCode, consentToVisibleText: true, consentVersion: 1 } });
    assert.equal(capClaim.statusCode, 200);
    const capEpoch = capClaim.json().pairEpoch as string;
    const capBridge = { ...host, authorization: `Bearer ${capToken}` };
    assert.equal((await app.inject({ method: "POST", url: "/api/pi/sessions/snapshot", headers: capBridge,
      payload: { protocolVersion: 1, pairingId: capPairingId, bridgeId: capBridgeId, sessionId: capSessionId,
        pairEpoch: capEpoch, sequence: 1, state: "idle", entryCount: 1,
        entries: [{ id: "base-entry", parentId: null, role: "user", text: "synthetic cap input" }] } })).statusCode, 204);
    const capSetId = randomUUID();
    const capBranchId = randomUUID();
    const capQueuedId = randomUUID();
    const capIds = [capBranchId, capQueuedId];
    const capEvent = (state: "pending" | "streaming", sequence: number, delta?: string) => ({
      ...event(capSetId, 1, capBranchId, state, sequence, capIds, delta),
      pairingId: capPairingId, bridgeId: capBridgeId, sessionId: capSessionId, pairEpoch: capEpoch,
    });
    assert.equal((await app.inject({ method: "POST", url: "/api/pi/sessions/candidates/events", headers: capBridge,
      payload: capEvent("pending", 0) })).statusCode, 204);
    const retained = "synthetic retained";
    assert.equal((await app.inject({ method: "POST", url: "/api/pi/sessions/candidates/events", headers: capBridge,
      payload: capEvent("streaming", 1, retained) })).statusCode, 204);
    const capStatus = async () => app.inject({ method: "POST", url: "/api/pi/sessions/candidates/status", headers: capBridge,
      payload: { pairingId: capPairingId, pairEpoch: capEpoch, setId: capSetId, setGeneration: 1 } });
    const capBeforeResponse = await capStatus();
    assert.equal(capBeforeResponse.statusCode, 200);
    const capBefore = capBeforeResponse.json();
    const capBeforeBranch = capBefore.branches.find((branch: { branchId: string }) => branch.branchId === capBranchId);
    const capQueuedBefore = capBefore.branches.find((branch: { branchId: string }) => branch.branchId === capQueuedId);
    assert.equal(capBeforeBranch.state, "streaming");
    assert.equal(capBeforeBranch.byteLength, Buffer.byteLength(retained));
    assert.equal(capQueuedBefore.state, "queued");
    const oversized = "x".repeat(8193);
    assert.equal(Buffer.byteLength(oversized), 8193);
    const rejected = await app.inject({ method: "POST", url: "/api/pi/sessions/candidates/events", headers: capBridge,
      payload: capEvent("streaming", 2, oversized) });
    assert.equal(rejected.statusCode, 413);
    assert.deepEqual(rejected.json(), { error: "candidate_branch_output_limit" });
    const capAfterResponse = await capStatus();
    assert.equal(capAfterResponse.statusCode, 200);
    const capAfter = capAfterResponse.json();
    const capAfterBranch = capAfter.branches.find((branch: { branchId: string }) => branch.branchId === capBranchId);
    assert.equal(capAfter.totalBytes, capBefore.totalBytes);
    assert.equal(capAfterBranch.byteLength, capBeforeBranch.byteLength);
    assert.deepEqual(capAfter.branches.find((branch: { branchId: string }) => branch.branchId === capQueuedId), capQueuedBefore);
    assert.deepEqual(capAfterBranch.failureRecord, {
      operationId: createHash("sha256").update(`baobab.failure-record.v1:${capEpoch}:1:${capBranchId}`).digest("hex"),
      attempt: 1, class: "output_limit", retryable: false, partialRef: null, terminalReason: "no_automatic_retry",
    });
  } finally {
    await app.close();
    db.close();
    rmSync(directory, { recursive: true, force: true });
  }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
