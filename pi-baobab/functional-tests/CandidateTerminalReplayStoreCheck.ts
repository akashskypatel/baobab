import assert from 'node:assert/strict';
import type { PiCandidateSetEvent, PiSessionSnapshot } from '../../src/types/piSession';
import { usePiSessionStore } from '../../src/store/usePiSessionStore';

const identity = {
  pairingId: 'fixture-pair',
  bridgeId: 'fixture-bridge',
  sessionId: 'fixture-session',
  pairEpoch: 'fixture-epoch',
};
const snapshot: PiSessionSnapshot = {
  protocolVersion: 1,
  ...identity,
  sequence: 8,
  state: 'idle',
  entryCount: 1,
  entries: [{ id: 'V8', parentId: null, role: 'user', text: 'synthetic source' }],
};
const base: PiCandidateSetEvent = {
  type: 'candidate',
  ...identity,
  setId: 'fixture-set',
  setGeneration: 1,
  baseEntryId: 'V8',
  snapshotSequence: 8,
  branchId: 'fixture-branch',
  branchIndex: 0,
  branchCount: 1,
  branchSequence: 0,
  setState: 'active',
  state: 'pending',
  setStopRequested: false,
  outputExpired: false,
  cancelRequested: false,
  modelId: 'fixture-model',
  requestedTokensPerBranch: 8,
  requestedTokensTotal: 8,
};

function branch() {
  const result = usePiSessionStore.getState().candidateSet?.branches[0];
  assert.ok(result, 'candidate branch should exist');
  return result;
}

const store = usePiSessionStore;
assert.equal(store.getState().connection, 'unpaired');
store.getState().setPairing({
  ...identity,
  capability: 'synthetic-only',
  expiresAt: Date.now() + 60_000,
  scope: 'visible-branch-and-turn-text',
});
store.getState().setSnapshot(snapshot);

const streamingText = 'delta-one delta-two';
store.getState().setCandidateEvent(base);
store.getState().setCandidateEvent({ ...base, branchSequence: 1, state: 'streaming', delta: streamingText });
assert.deepEqual(
  { state: branch().state, sequence: branch().sequence, text: branch().text },
  { state: 'streaming', sequence: 1, text: streamingText },
);

const terminalError: PiCandidateSetEvent = {
  ...base,
  branchSequence: 2,
  setState: 'error',
  state: 'error',
  errorCode: 'provider_error',
};
store.getState().setCandidateEvent(terminalError);
assert.deepEqual(
  { setState: store.getState().candidateSet?.setState, state: branch().state, sequence: branch().sequence,
    text: branch().text, errorCode: branch().errorCode },
  { setState: 'error', state: 'error', sequence: 2, text: streamingText, errorCode: 'provider_error' },
);

const terminalReplay: PiCandidateSetEvent = { ...terminalError, replay: true, text: streamingText };
store.getState().setCandidateEvent(terminalReplay);
assert.deepEqual(
  { setState: store.getState().candidateSet?.setState, state: branch().state, sequence: branch().sequence,
    text: branch().text, errorCode: branch().errorCode },
  { setState: 'error', state: 'error', sequence: 2, text: streamingText, errorCode: 'provider_error' },
  'same-sequence matching terminal replay preserves the accumulated text and terminal evidence',
);

const beforeRejectedReplay = store.getState().candidateSet;
store.getState().setCandidateEvent({ ...terminalError, replay: false, text: 'must-not-replace' });
assert.equal(store.getState().candidateSet, beforeRejectedReplay, 'same-sequence non-replay is ignored');
store.getState().setCandidateEvent({ ...terminalError, replay: true, state: 'streaming', text: 'must-not-replace' });
assert.equal(store.getState().candidateSet, beforeRejectedReplay, 'same-sequence mismatched-state replay is ignored');
assert.equal(branch().text, streamingText);
assert.equal(branch().sequence, 2);

store.getState().clearPairing();
assert.equal(store.getState().candidateSet, null, 'fixture teardown clears candidate state');
console.log('PASS CandidateTerminalReplayStoreCheck');
