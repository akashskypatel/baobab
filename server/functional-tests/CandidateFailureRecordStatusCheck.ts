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
  } finally {
    await app.close();
    db.close();
    rmSync(directory, { recursive: true, force: true });
  }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
