import { strict as assert } from 'node:assert';
import { TrainingWorkerDraftSession } from '../src/training-worker-transport-draft.ts';

const identity = { sessionId: 'fixture-session', jobId: 'fixture-job', attempt: 2, nextSequence: 0 };
const frame = (attempt: number, sequence: number, kind: string) => new TextEncoder().encode(`${JSON.stringify({
  protocol: 'baobab-training-worker', version: 1, sessionId: identity.sessionId,
  jobId: identity.jobId, attempt, sequence, kind, payload: {},
})}\n`);
const running = (attempt: number) => {
  const session = new TrainingWorkerDraftSession({ ...identity, attempt });
  assert.equal(session.command('start'), true);
  assert.deepEqual(session.receive(frame(attempt, 0, 'started')), ['started']);
  return session;
};

// The old completion is valid when it belongs to the current attempt.
const control = running(1);
assert.deepEqual(control.receive(frame(1, 1, 'completed')), ['completed']);

const session = running(2);
assert.deepEqual(session.receive(frame(1, 1, 'completed')), []);
assert.equal(session.lifecycle, 'running');
assert.equal(session.decoder.invalid, false);
assert.equal(session.identity.nextSequence, 1);
assert.deepEqual(session.receive(frame(2, 1, 'progress')), ['progress']);
assert.equal(session.lifecycle, 'running');
assert.equal(session.decoder.invalid, false);
assert.equal(session.identity.nextSequence, 2);
