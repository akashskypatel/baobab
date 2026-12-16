import { strict as assert } from 'node:assert';
import { resolveAdapterSelectionConflict } from '../src/adapter-selection-conflict-guard.ts';

assert.deepEqual(resolveAdapterSelectionConflict({ candidateIds: [] }), { status: 'no-candidates' });
assert.deepEqual(resolveAdapterSelectionConflict({ candidateIds: ['adapter-a'] }), {
  status: 'candidate-unambiguous', candidateId: 'adapter-a',
});
assert.deepEqual(resolveAdapterSelectionConflict({ candidateIds: ['adapter-a'], explicitChoice: ' ' }), { status: 'invalid-input' });
assert.deepEqual(resolveAdapterSelectionConflict({ candidateIds: ['adapter-a', 'adapter-b'] }), {
  status: 'explicit-selection-required',
});
assert.deepEqual(resolveAdapterSelectionConflict({ candidateIds: ['adapter-a', 'adapter-b'], explicitChoice: 'adapter-b' }), {
  status: 'explicit-choice', candidateId: 'adapter-b',
});
assert.deepEqual(resolveAdapterSelectionConflict({ candidateIds: ['adapter-a', 'adapter-b'], explicitChoice: 'adapter-c' }), {
  status: 'selection-not-candidate',
});
assert.deepEqual(resolveAdapterSelectionConflict({ candidateIds: [], explicitChoice: 'adapter-a' }), {
  status: 'selection-not-candidate',
});
assert.deepEqual(resolveAdapterSelectionConflict({ candidateIds: ['adapter-a', 'adapter-a'] }), { status: 'invalid-input' });
assert.deepEqual(resolveAdapterSelectionConflict({ candidateIds: ['adapter-a', , 'adapter-b'] }), { status: 'invalid-input' });
