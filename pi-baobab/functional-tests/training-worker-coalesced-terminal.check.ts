import { strict as assert } from 'node:assert';
import { TrainingWorkerDraftSession } from '../src/training-worker-transport-draft.ts';

const identity = { sessionId: 'fixture-session', jobId: 'fixture-job', attempt: 1, nextSequence: 0 };
const frame = (sequence: number, kind: string) => new TextEncoder().encode(`${JSON.stringify({
  protocol: 'baobab-training-worker', version: 1, ...identity, sequence, kind, payload: {},
})}\n`);
const running = () => {
  const session = new TrainingWorkerDraftSession({ ...identity });
  assert.equal(session.command('start'), true);
  assert.deepEqual(session.receive(frame(0, 'started')), ['started']);
  return session;
};

// Controls show the same completed and later progress frames are valid in sequence.
const completionControl = running();
assert.deepEqual(completionControl.receive(frame(1, 'completed')), ['completed']);
const progressControl = running();
assert.deepEqual(progressControl.receive(frame(1, 'progress')), ['progress']);
assert.deepEqual(progressControl.receive(frame(2, 'progress')), ['progress']);

const session = running();
const completed = frame(1, 'completed');
const progress = frame(2, 'progress');
const combined = new Uint8Array(completed.length + progress.length);
combined.set(completed); combined.set(progress, completed.length);
assert.equal(session.receive(combined), null);
assert.equal(session.lifecycle, 'invalid');
assert.equal(session.decoder.invalid, true);
assert.equal(session.end(), false);
assert.equal(session.receive(frame(3, 'progress')), null);
