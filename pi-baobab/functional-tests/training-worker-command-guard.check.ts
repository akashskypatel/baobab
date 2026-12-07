import { strict as assert } from 'node:assert';
import { TrainingWorkerDraftSession } from '../src/training-worker-transport-draft.ts';

const identity = { sessionId: 'fixture-session', jobId: 'fixture-job', attempt: 1, nextSequence: 0 };
const session = new TrainingWorkerDraftSession(identity);
assert.equal(session.command('start'), true);
const started = { protocol: 'baobab-training-worker', version: 1, sessionId: identity.sessionId,
  jobId: identity.jobId, attempt: identity.attempt, sequence: 0, kind: 'started', payload: {} };
assert.deepEqual(session.receive(new TextEncoder().encode(`${JSON.stringify(started)}\n`)), ['started']);
assert.equal(session.lifecycle, 'running');
assert.equal(session.command('bogus' as 'cancel'), false);
assert.equal(session.lifecycle, 'running');
assert.equal(session.command('cancel'), true);
assert.equal(session.lifecycle, 'cancelling');
