import { strict as assert } from 'node:assert';
import { checkAdapterIntegrity } from '../src/adapter-integrity-guard.ts';

const valid = {
  artifactBytes: new TextEncoder().encode('abc'),
  declaredArtifactDigest: 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
  expectedBaseDigest: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
  declaredBaseDigest: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
};
const padded = new TextEncoder().encode('xabcx');
assert.equal(checkAdapterIntegrity({ ...valid, artifactBytes: padded.subarray(1, 4) }), 'matches');
assert.equal(checkAdapterIntegrity({ ...valid, artifactBytes: padded }), 'artifact-mismatch');
assert.equal(checkAdapterIntegrity(valid), 'matches');
assert.equal(checkAdapterIntegrity({ ...valid, artifactBytes: new TextEncoder().encode('abd') }), 'artifact-mismatch');
assert.equal(checkAdapterIntegrity({ ...valid, declaredBaseDigest: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' }), 'base-mismatch');
assert.equal(checkAdapterIntegrity({ ...valid, declaredArtifactDigest: 'sha256:bad' }), 'invalid-input');
assert.equal(checkAdapterIntegrity({ ...valid, expectedBaseDigest: valid.declaredArtifactDigest.toUpperCase(), declaredBaseDigest: valid.declaredArtifactDigest.toUpperCase() }), 'invalid-input');
assert.equal(checkAdapterIntegrity({ ...valid, declaredBaseDigest: null }), 'invalid-input');
