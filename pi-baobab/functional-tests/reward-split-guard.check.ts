import { strict as assert } from 'node:assert';
import { checkRewardSplitDisjointness } from '../src/reward-split-guard.ts';

assert.deepEqual(checkRewardSplitDisjointness({ trainingTaskIds: ['task-a'], evaluationTaskIds: ['task-b'] }), { status: 'disjoint' });
assert.deepEqual(checkRewardSplitDisjointness({ trainingTaskIds: ['task-a', 'task-b'], evaluationTaskIds: ['task-b', 'task-c'] }), {
  status: 'overlap', taskIds: ['task-b'],
});
assert.deepEqual(checkRewardSplitDisjointness({ trainingTaskIds: ['task-a', 'task-b'], evaluationTaskIds: ['task-a', 'task-b'] }), {
  status: 'overlap', taskIds: ['task-a', 'task-b'],
});
assert.deepEqual(checkRewardSplitDisjointness({ trainingTaskIds: ['task-a'], evaluationTaskIds: ['task-a'] }), {
  status: 'overlap', taskIds: ['task-a'],
});
assert.deepEqual(checkRewardSplitDisjointness({ trainingTaskIds: ['task-a', 'task-a'], evaluationTaskIds: ['task-b'] }), { status: 'invalid-input' });
assert.deepEqual(checkRewardSplitDisjointness({ trainingTaskIds: ['task-a', , 'task-b'], evaluationTaskIds: ['task-c'] }), { status: 'invalid-input' });
assert.deepEqual(checkRewardSplitDisjointness({ trainingTaskIds: ['task-a'], evaluationTaskIds: [' '] }), { status: 'invalid-input' });
assert.deepEqual(checkRewardSplitDisjointness({ trainingTaskIds: [], evaluationTaskIds: ['task-b'] }), { status: 'invalid-input' });
assert.deepEqual(checkRewardSplitDisjointness({ trainingTaskIds: ['task-a'], evaluationTaskIds: [] }), { status: 'invalid-input' });
