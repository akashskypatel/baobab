import { strict as assert } from 'node:assert';
import { checkpointMatches, matchesCurrentRunningAttempt, type CheckpointBinding } from '../src/training-job-guards.ts';

const current = { jobId: 'job-a', scope: 'scope-a', attempt: 2, state: 'running' as const };
const report = { jobId: 'job-a', scope: 'scope-a', attempt: 2 };
assert.equal(matchesCurrentRunningAttempt(current, report), true);
assert.equal(matchesCurrentRunningAttempt({ ...current, state: 'cancelled' }, report), false);
assert.equal(matchesCurrentRunningAttempt({ ...current, state: 'completed' }, report), false);
assert.equal(matchesCurrentRunningAttempt({ ...current, state: 'failed' }, report), false);
assert.equal(matchesCurrentRunningAttempt({ ...current, attempt: 3 }, report), false);
assert.equal(matchesCurrentRunningAttempt(current, { ...report, jobId: 'job-b' }), false);
assert.equal(matchesCurrentRunningAttempt(current, { ...report, scope: 'scope-b' }), false);

const checkpoint: CheckpointBinding = {
  scope: 'scope-a', baseDigest: 'base-sha', parentAdapter: null, datasetVersion: 'dataset-v1',
  method: 'sft', configurationDigest: 'config-sha',
};
assert.equal(checkpointMatches(checkpoint, { ...checkpoint }), true);
assert.equal(checkpointMatches(checkpoint, { ...checkpoint, datasetVersion: 'dataset-v2' }), false);
assert.equal(checkpointMatches(checkpoint, { ...checkpoint, parentAdapter: 'adapter-r2' }), false);
assert.equal(checkpointMatches(checkpoint, { ...checkpoint, scope: 'scope-b' }), false);
assert.equal(checkpointMatches(checkpoint, { ...checkpoint, baseDigest: 'other-base' }), false);
assert.equal(checkpointMatches(checkpoint, { ...checkpoint, method: 'other-method' }), false);
assert.equal(checkpointMatches(checkpoint, { ...checkpoint, configurationDigest: 'other-config' }), false);
// Matching metadata is necessary only; config digest does not itself prove tokenizer/trainer compatibility.
