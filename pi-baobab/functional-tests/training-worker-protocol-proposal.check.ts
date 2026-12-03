import { strict as assert } from 'node:assert';
import {
  acceptWorkerMessage, decodeWorkerLine, mayReleaseWorkerReservation,
  TRAINING_WORKER_PROTOCOL, TRAINING_WORKER_VERSION, MAX_TRAINING_WORKER_LINE_BYTES,
} from '../src/training-worker-protocol-proposal.ts';

const identity = { sessionId: 'launcher-session', jobId: 'job-a', attempt: 2, nextSequence: 0 };
const message = (kind: unknown, overrides: Record<string, unknown> = {}) => ({
  protocol: TRAINING_WORKER_PROTOCOL, version: TRAINING_WORKER_VERSION,
  sessionId: identity.sessionId, jobId: identity.jobId, attempt: identity.attempt,
  sequence: identity.nextSequence, kind, payload: {}, ...overrides,
});
const frame = (value: unknown) => new TextEncoder().encode(`${JSON.stringify(value)}\n`);
const accept = (value: unknown) => acceptWorkerMessage({ identity, message: decodeWorkerLine(frame(value)) });
assert.deepEqual(accept(message('started')), { status: 'accepted', kind: 'started' });
assert.deepEqual(accept(message('progress')), { status: 'accepted', kind: 'progress' });
assert.deepEqual(accept(message('cancel-accepted')), { status: 'accepted', kind: 'cancel-accepted' });
assert.equal(accept(message('completed', { attempt: 1 })).status, 'ignored-stale');
assert.equal(accept(message('unknown')).status, 'protocol-error');
assert.equal(accept(message(['completed'])).status, 'protocol-error');
assert.equal(accept(message('failed', { version: 9 })).status, 'protocol-error');
assert.equal(accept(message('failed', { sequence: 99 })).status, 'protocol-error');
assert.equal(accept(message('failed', { sequence: 2 })).status, 'protocol-error'); // replayed sequence
assert.equal(accept(message('failed', { attempt: 0 })).status, 'protocol-error');
const exhaustedIdentity = { ...identity, nextSequence: Number.MAX_SAFE_INTEGER };
assert.deepEqual(acceptWorkerMessage({ identity: exhaustedIdentity, message: message('failed', { sequence: Number.MAX_SAFE_INTEGER }) }), { status: 'protocol-error' });
assert.equal(exhaustedIdentity.nextSequence, Number.MAX_SAFE_INTEGER); // exhausted sequence is rejected without mutation
assert.equal(accept(message('failed', { sessionId: `é${'a'.repeat(127)}` })).status, 'protocol-error'); // 129 UTF-8 bytes
assert.equal(decodeWorkerLine(new TextEncoder().encode('{bad}\n')), null);
assert.equal(decodeWorkerLine(new TextEncoder().encode('{"kind":"progress"}')), null);
assert.equal(decodeWorkerLine(new TextEncoder().encode('{\n"kind":"progress"}\n')), null); // embedded LF
assert.equal(decodeWorkerLine(new Uint8Array([0xff, 0x0a])), null); // invalid UTF-8
const jsonPrefix = '{"pad":"';
const jsonSuffix = '"}';
const padForBytes = (totalBytes: number) => ' '.repeat(totalBytes - new TextEncoder().encode(`${jsonPrefix}${jsonSuffix}\n`).length);
const capFrame = new TextEncoder().encode(`${jsonPrefix}${padForBytes(MAX_TRAINING_WORKER_LINE_BYTES)}${jsonSuffix}\n`);
const overCapFrame = new TextEncoder().encode(`${jsonPrefix}${padForBytes(MAX_TRAINING_WORKER_LINE_BYTES + 1)}${jsonSuffix}\n`);
assert.equal(capFrame.length, MAX_TRAINING_WORKER_LINE_BYTES);
assert.notEqual(decodeWorkerLine(capFrame), null); // valid JSON exactly at cap, with final LF
assert.equal(overCapFrame.length, MAX_TRAINING_WORKER_LINE_BYTES + 1);
assert.equal(decodeWorkerLine(overCapFrame), null); // valid JSON over cap, with final LF

const evidence = { preStartFailure: false, sessionId: identity.sessionId, jobId: identity.jobId, attempt: identity.attempt, expected: identity, processTreeStopped: false };
assert.equal(mayReleaseWorkerReservation(evidence), false); // cancel acknowledgement alone is not stop evidence
assert.equal(mayReleaseWorkerReservation({ ...evidence, processTreeStopped: true }), true);
assert.equal(mayReleaseWorkerReservation({ ...evidence, attempt: 1, processTreeStopped: true }), false);
assert.equal(mayReleaseWorkerReservation({ ...evidence, preStartFailure: true, processTreeStopped: false }), true); // exact pre-start failure
assert.equal(mayReleaseWorkerReservation({ ...evidence, attempt: 1, preStartFailure: true, processTreeStopped: false }), false); // stale pre-start failure
assert.equal(mayReleaseWorkerReservation({ ...evidence, sessionId: 'other-session', processTreeStopped: true }), false); // stale stop evidence
