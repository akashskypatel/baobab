import { strict as assert } from 'node:assert';
import { validateTrainingConfigPreflight } from '../src/training-config-preflight.ts';

const valid = {
  method: 'prm', baseModel: 'base-ref', targetScope: 'scope-ref', datasetVersion: 'dataset-ref',
  sequenceLength: 512,
};
assert.deepEqual(validateTrainingConfigPreflight(valid), { status: 'shape-valid' });
assert.deepEqual(validateTrainingConfigPreflight(null), { status: 'invalid-request' });
assert.deepEqual(validateTrainingConfigPreflight([]), { status: 'invalid-request' });
assert.deepEqual(validateTrainingConfigPreflight({ ...valid, sequenceLength: 2.5 }), {
  status: 'invalid-fields', fields: ['sequenceLength'],
});
assert.deepEqual(validateTrainingConfigPreflight({
  ...valid, method: null, targetScope: 42, targetModules: 'q_proj', devices: [null],
}), { status: 'invalid-fields', fields: ['method', 'targetScope', 'targetModules', 'devices'] });
assert.deepEqual(validateTrainingConfigPreflight({ ...valid, targetModules: Array(1) }), {
  status: 'invalid-fields', fields: ['targetModules'],
});
assert.deepEqual(validateTrainingConfigPreflight({ ...valid, devices: Array(1) }), {
  status: 'invalid-fields', fields: ['devices'],
});
const inheritedDevice = Array(1);
Object.setPrototypeOf(inheritedDevice, Object.assign(Object.create(Array.prototype), { 0: 'cuda:0' }));
assert.deepEqual(validateTrainingConfigPreflight({ ...valid, devices: inheritedDevice }), {
  status: 'invalid-fields', fields: ['devices'],
});
const earlyGapWithLargeLength: unknown[] = [];
earlyGapWithLargeLength.length = 100;
earlyGapWithLargeLength[99] = 'cuda:0';
assert.deepEqual(validateTrainingConfigPreflight({ ...valid, devices: earlyGapWithLargeLength }), {
  status: 'invalid-fields', fields: ['devices'],
});
assert.deepEqual(validateTrainingConfigPreflight({
  ...valid, method: undefined, baseModel: 7, targetScope: null, datasetVersion: {},
}), { status: 'invalid-fields', fields: ['method', 'baseModel', 'targetScope', 'datasetVersion'] });
assert.deepEqual(validateTrainingConfigPreflight({ ...valid, randomSeed: 0 }), { status: 'shape-valid' });
assert.deepEqual(validateTrainingConfigPreflight({ ...valid, randomSeed: undefined }), { status: 'shape-valid' });
assert.deepEqual(validateTrainingConfigPreflight({ ...valid, randomSeed: -1 }), {
  status: 'invalid-fields', fields: ['randomSeed'],
});
assert.deepEqual(validateTrainingConfigPreflight({ ...valid, randomSeed: '0' }), {
  status: 'invalid-fields', fields: ['randomSeed'],
});
// Valid integer form does not claim the trainer supports this sequence length.
assert.deepEqual(validateTrainingConfigPreflight({ ...valid, sequenceLength: 262144 }), { status: 'shape-valid' });
assert.deepEqual(validateTrainingConfigPreflight({ ...valid, sequenceLength: 0 }), { status: 'invalid-fields', fields: ['sequenceLength'] });
assert.deepEqual(validateTrainingConfigPreflight({ ...valid, sequenceLength: Number.MAX_SAFE_INTEGER }), { status: 'shape-valid' });
assert.deepEqual(validateTrainingConfigPreflight({ ...valid, sequenceLength: Number.MAX_SAFE_INTEGER + 1 }), { status: 'invalid-fields', fields: ['sequenceLength'] });
