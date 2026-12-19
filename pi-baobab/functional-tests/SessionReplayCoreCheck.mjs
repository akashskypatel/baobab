import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { compileFunction } from 'node:vm';
import ts from 'typescript';

const panelPath = new URL('../../src/components/pi/PiSessionPanel.tsx', import.meta.url);
const storePath = new URL('../../src/store/usePiSessionStore.ts', import.meta.url);
const panel = ts.createSourceFile('PiSessionPanel.tsx', readFileSync(panelPath, 'utf8'), ts.ScriptTarget.ES2020, true, ts.ScriptKind.TSX);

function one(items, label) {
  assert.equal(items.length, 1, label);
  return items[0];
}

function transpile(source) {
  const result = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
    reportDiagnostics: true,
  });
  assert.equal(result.diagnostics?.filter((item) => item.category === ts.DiagnosticCategory.Error).length, 0, 'source transpilation');
  return result.outputText;
}

const declarations = panel.statements.filter(ts.isFunctionDeclaration);
const snapshotComparator = one(declarations.filter((node) => node.name?.text === 'sameVisibleSnapshot'), 'snapshot comparator');
const component = one(declarations.filter((node) => node.name?.text === 'PiSessionPanel'), 'session panel');
const replayEffect = one(component.body.statements.flatMap((node) => {
  if (!ts.isExpressionStatement(node) || !ts.isCallExpression(node.expression) ||
      node.expression.expression.getText(panel) !== 'useEffect') return [];
  const callback = node.expression.arguments[0];
  return callback && ts.isArrowFunction(callback) && callback.getText(panel).includes('let replayAccepted = false') ? [callback] : [];
}), 'replay effect');

const storeExports = {};
compileFunction(transpile(readFileSync(storePath, 'utf8')), ['exports', 'require'])(storeExports, createRequire(storePath));
const { usePiSessionStore, sessionRevisionFromState } = storeExports;
assert.equal(typeof sessionRevisionFromState, 'function', 'session revision producer export');
const state = usePiSessionStore.getState;
const effectSource = transpile(`${snapshotComparator.getText(panel)}\nfunction invokeReplay() { return (${replayEffect.getText(panel)})(); }`);
let monotonicNow = 0;
const invokeReplay = compileFunction(`${effectSource}\nreturn invokeReplay();`, [
  'capability', 'pairingId', 'usePiSessionStore', 'streamAttempt', 'streamController', 'mounted',
  'setConnection', 'setSnapshot', 'clearPairing', 'readPiSessionStream', 'PiSessionApiError', 'wait', 'setCandidateError', 'performance',
]);
const startReplay = (...args) => invokeReplay(...args, { now: () => monotonicNow });

class SyntheticApiError extends Error {
  constructor(statusCode) {
    super('synthetic_auth_error');
    this.statusCode = statusCode;
  }
}

const pair = { pairingId: 'A', bridgeId: 'X', sessionId: 'S', pairEpoch: 'E1' };
const claim = { ...pair, capability: 'fixture-only', expiresAt: 100_000, scope: 'visible-branch-and-turn-text' };
const snapshot = { ...pair, protocolVersion: 1, sequence: 8, state: 'idle', entryCount: 1,
  entries: [{ id: 'V8', parentId: null, role: 'user', text: 'synthetic visible entry' }] };
assert.equal(sessionRevisionFromState(state()), null, 'revision absent before pairing and snapshot');
const candidate = { ...pair, type: 'candidate', setId: 'set', setGeneration: 1, baseEntryId: 'V8', snapshotSequence: 8,
  branchId: 'branch', branchIndex: 0, branchCount: 1, branchSequence: 0, setState: 'active', state: 'pending',
  setStopRequested: false, outputExpired: false, cancelRequested: false,
  modelId: 'fixture-model', requestedTokensPerBranch: 1, requestedTokensTotal: 1 };
const streams = [];
const ref = { current: 0 };
const controllerRef = { current: null };
const passed = [];
let candidateError;
const start = () => startReplay(
  state().capability, state().pairingId, usePiSessionStore, ref, controllerRef, { current: true },
  state().setConnection, state().setSnapshot, state().clearPairing,
  (_capability, signal, deliver) => new Promise((resolve, reject) => {
    if (streams.length >= 4) { reject(new Error('fixture_stream_count_exceeded')); return; }
    signal.addEventListener('abort', resolve, { once: true });
    streams.push({ deliver, resolve, reject });
  }), SyntheticApiError, async () => {}, (error) => { candidateError = error; },
);
const tick = () => new Promise((resolve) => setImmediate(resolve));
const receive = (stream, replay) => stream.deliver({ type: 'snapshot', snapshot: replay });

let stopA;
let stopB;
const originalNow = Date.now;
let now = 1_000;
Date.now = () => now;
try {
  state().setPairing(claim);
  assert.equal(sessionRevisionFromState(state()), null, 'revision absent before accepted replay snapshot');
  stopA = start();
  const first = streams[0];
  assert.equal(state().connection, 'connecting');
  receive(first, snapshot);
  assert.equal(state().lastReceivedAt, 1_000, 'initial accepted snapshot records sync time');
  assert.deepEqual(sessionRevisionFromState(state()), {
    sessionId: 'S', pairEpoch: 'E1', visibleEntryId: 'V8', sequence: 8, connectionState: 'connected',
  }, 'revision reflects accepted current replay');
  assert.equal(sessionRevisionFromState({ ...state(), capability: null }), null, 'revision requires active pairing capability');
  assert.equal(state().connection, 'connected');
  first.resolve();
  await tick();
  assert.equal(streams.length, 2);
  assert.equal(state().connection, 'disconnected');
  assert.deepEqual(sessionRevisionFromState(state()), {
    sessionId: 'S', pairEpoch: 'E1', visibleEntryId: 'V8', sequence: 8, connectionState: 'disconnected',
  }, 'same-pair retry retains cached revision as disconnected until replay');
  assert.ok(state().error);
  const retry = streams[1];
  const beforeReplay = state();
  now = 2_000;
  first.deliver({ type: 'revoked', pairingId: pair.pairingId });
  for (const invalid of [{ ...snapshot, pairEpoch: 'old', sequence: 10 }, { ...snapshot, sequence: 7 },
    { ...snapshot, entries: [{ ...snapshot.entries[0], text: 'conflicting' }] }]) {
    receive(retry, invalid);
    retry.deliver({ ...candidate, replay: true, text: '' });
    assert.equal(state(), beforeReplay);
    assert.equal(state().lastReceivedAt, 1_000, 'rejected replay does not refresh sync time');
  }
  passed.push('retired_stream_stale_conflict_and_early_candidate');

  receive(retry, structuredClone(snapshot));
  assert.equal(state().snapshot, snapshot);
  assert.equal(state().lastReceivedAt, 2_000, 'equivalent replay refreshes sync time');
  assert.equal(state().connection, 'connected');
  assert.equal(sessionRevisionFromState(state())?.connectionState, 'connected', 'equivalent replay restores connected revision');
  assert.equal(state().error, null);
  passed.push('equivalent_replay_clears_transport_warning');
  retry.deliver(candidate);
  candidateError = 'synthetic cancel failure';
  const beforeDuplicate = state();
  retry.deliver(candidate);
  assert.equal(state(), beforeDuplicate);
  assert.equal(candidateError, 'synthetic cancel failure');
  retry.deliver({ ...candidate, branchSequence: 1, state: 'streaming', delta: 'synthetic delta' });
  assert.equal(state().candidateSet?.branches[0]?.sequence, 1);
  assert.equal(candidateError, null);
  passed.push('candidate_warning_changes_only_on_accepted_event');

  receive(retry, { ...snapshot, sequence: 9, state: 'sync_limited', entryCount: 201, entries: [] });
  assert.equal(sessionRevisionFromState(state())?.visibleEntryId, null, 'sync-limited revision hides visible entry');
  assert.equal(state().error, 'This active branch exceeds the sync limit.');
  assert.equal(state().candidateSet, null);
  passed.push('newer_replay_updates_notice_and_invalidates_candidate');

  retry.resolve();
  await tick();
  assert.equal(streams.length, 3);
  const interrupted = streams[2];
  interrupted.deliver({ type: 'revoked', pairingId: pair.pairingId });
  assert.equal(state().connection, 'revoked');
  assert.equal(state().snapshot, null);
  assert.equal(state().capability, null);
  assert.equal(sessionRevisionFromState(state()), null, 'revoked pairing has no revision');
  const replacement = { ...claim, pairingId: 'B', pairEpoch: 'E2', capability: 'replacement-fixture' };
  state().setPairing(replacement);
  assert.equal(sessionRevisionFromState(state()), null, 'replacement clears revision before its replay');
  const pendingReplacement = state();
  receive(interrupted, { ...snapshot, sequence: 10 });
  interrupted.deliver(candidate);
  interrupted.deliver({ type: 'revoked', pairingId: pair.pairingId });
  assert.equal(state(), pendingReplacement);
  assert.equal(state().lastReceivedAt, null, 'retired stream cannot refresh replacement sync time');
  stopA();
  stopB = start();
  assert.equal(streams.length, 4);
  receive(streams[3], { ...snapshot, pairingId: replacement.pairingId, pairEpoch: replacement.pairEpoch });
  assert.equal(state().connection, 'connected');
  assert.equal(state().snapshot?.pairEpoch, 'E2');
  receive(streams[3], { ...snapshot, pairingId: replacement.pairingId, pairEpoch: replacement.pairEpoch,
    sequence: 9, entryCount: 0, entries: [] });
  assert.equal(sessionRevisionFromState(state())?.visibleEntryId, null, 'accepted empty snapshot has no visible entry');
  passed.push('revoke_during_replay_and_replace');

  streams[3].reject(new SyntheticApiError(410));
  await tick();
  assert.equal(state().connection, 'expired');
  assert.equal(state().snapshot, null);
  assert.equal(state().capability, null);
  assert.equal(state().lastReceivedAt, null, 'expired transport clears sync time');
  assert.equal(sessionRevisionFromState(state()), null, 'expired pairing has no revision');
  passed.push('expired_transport_clears_pairing');
} finally {
  stopB?.();
  stopA?.();
  state().clearPairing();
  Date.now = originalNow;
}

const retryDelays = [];
const retryRef = { current: 0 };
const retryControllerRef = { current: null };
const retryPair = { ...claim, pairingId: 'C', pairEpoch: 'E3', capability: 'retry-fixture' };
let retryWaitResolve;
let retryStarted = 0;
const startRetry = () => startReplay(
  state().capability, state().pairingId, usePiSessionStore, retryRef, retryControllerRef, { current: true },
  state().setConnection, state().setSnapshot, state().clearPairing,
  (_capability, signal) => {
    retryStarted += 1;
    return Promise.reject(new Error('synthetic_transport_failure'));
  }, SyntheticApiError, (delay, signal) => new Promise((resolve, reject) => {
    retryDelays.push(delay);
    retryWaitResolve = resolve;
    const onAbort = () => reject(signal.reason ?? new Error('aborted'));
    signal.addEventListener('abort', onAbort, { once: true });
    retryWaitResolve = () => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    };
  }), () => {},
);
let stopRetry;
try {
  state().setPairing(retryPair);
  stopRetry = startRetry();
  const flush = () => new Promise((resolve) => setImmediate(resolve));
  for (const expectedDelay of [1_000, 2_000, 4_000, 8_000, 16_000, 30_000]) {
    await flush();
    assert.equal(retryDelays.at(-1), expectedDelay);
    retryWaitResolve();
  }
  await flush();
  assert.deepEqual(retryDelays, [1_000, 2_000, 4_000, 8_000, 16_000, 30_000, 30_000]);
  const startsBeforeAbort = retryStarted;
  assert.equal(startsBeforeAbort, retryDelays.length);
  stopRetry();
  await flush();
  assert.equal(retryStarted, startsBeforeAbort, 'abort during capped wait prevents another attempt');
  state().clearPairing();
  state().setPairing({ ...retryPair, pairingId: 'D', pairEpoch: 'E4', capability: 'retry-fixture-next' });
  const nextDelays = [];
  const nextRef = { current: 0 };
  const nextControllerRef = { current: null };
  let stopNext;
  try {
    stopNext = startReplay(
      state().capability, state().pairingId, usePiSessionStore, nextRef, nextControllerRef, { current: true },
      state().setConnection, state().setSnapshot, state().clearPairing,
      () => Promise.reject(new Error('synthetic_transport_failure')), SyntheticApiError,
      (delay, signal) => new Promise((_, reject) => {
        nextDelays.push(delay);
        signal.addEventListener('abort', () => reject(signal.reason ?? new Error('aborted')), { once: true });
      }), () => {},
    );
    await flush();
    assert.equal(nextDelays[0], 1_000, 'a fresh effect invocation resets backoff');
    passed.push('fresh_effect_invocation_resets_retry_backoff');
  } finally {
    stopNext?.();
    state().clearPairing();
  }
  passed.push('retry_backoff_caps_and_abort_stops_next_attempt');
} finally {
  stopRetry?.();
  state().clearPairing();
}
// Same-effect retry timing: only a current accepted replay starts the stability window.
const stabilityPair = { ...claim, pairingId: 'stable-pair', capability: 'stable-fixture' };
const stabilitySnapshot = { ...snapshot, pairingId: stabilityPair.pairingId };
const stabilityStreams = [];
const stabilityDelays = [];
let releaseStabilityWait;
let stopStability;
try {
  state().setPairing(stabilityPair);
  stopStability = startReplay(
    state().capability, state().pairingId, usePiSessionStore, { current: 0 }, { current: null }, { current: true },
    state().setConnection, state().setSnapshot, state().clearPairing,
    (_capability, signal, deliver) => new Promise((resolve) => {
      signal.addEventListener('abort', resolve, { once: true });
      stabilityStreams.push({ deliver, resolve });
    }),
    SyntheticApiError, (delay, signal) => new Promise((resolve, reject) => {
      stabilityDelays.push(delay);
      const abort = () => reject(signal.reason ?? new Error('aborted'));
      signal.addEventListener('abort', abort, { once: true });
      releaseStabilityWait = () => { signal.removeEventListener('abort', abort); resolve(); };
    }), () => {},
  );
  const flush = () => new Promise((resolve) => setImmediate(resolve));
  stabilityStreams[0].resolve(); await flush();
  assert.deepEqual(stabilityDelays, [1_000], 'initial no-frame attempt backs off');
  releaseStabilityWait(); await flush();
  stabilityStreams[1].deliver({ type: 'snapshot', snapshot: { ...stabilitySnapshot, pairEpoch: 'wrong' } });
  monotonicNow += 30_000;
  stabilityStreams[1].resolve(); await flush();
  assert.equal(stabilityDelays.at(-1), 2_000, 'rejected frame cannot reset accumulated backoff');
  releaseStabilityWait(); await flush();
  stabilityStreams[2].deliver({ type: 'snapshot', snapshot: stabilitySnapshot });
  monotonicNow += 29_999;
  stabilityStreams[2].resolve(); await flush();
  assert.equal(stabilityDelays.at(-1), 4_000, '29,999ms retains exponential backoff');
  releaseStabilityWait(); await flush();
  stabilityStreams[3].deliver({ type: 'snapshot', snapshot: stabilitySnapshot });
  monotonicNow += 29_999;
  stabilityStreams[3].deliver({ type: 'snapshot', snapshot: stabilitySnapshot });
  monotonicNow += 1;
  stabilityStreams[3].resolve(); await flush();
  assert.equal(stabilityDelays.at(-1), 1_000, '30,000ms from first accepted replay resets retry delay');
  releaseStabilityWait(); await flush();
  stabilityStreams[4].deliver({ type: 'snapshot', snapshot: stabilitySnapshot });
  stabilityStreams[4].resolve(); await flush();
  assert.equal(stabilityDelays.at(-1), 2_000, 'repeated flap grows after reset');
  passed.push('stable_replay_resets_backoff_at_monotonic_boundary');
} finally {
  stopStability?.();
  state().clearPairing();
}

// Reused branch IDs cannot let captured actions from an older set change its replacement.
const selectionPair = { ...claim, pairingId: 'selection-pair', pairEpoch: 'selection-epoch', capability: 'selection-fixture' };
const selectionSnapshot = { ...snapshot, pairingId: selectionPair.pairingId, pairEpoch: selectionPair.pairEpoch };
const reusedBranchId = 'reused-branch';
const selectionEvent = (setId, setGeneration, branchSequence, branchState, setState, delta) => ({
  ...candidate, pairingId: selectionPair.pairingId, bridgeId: selectionPair.bridgeId,
  sessionId: selectionPair.sessionId, pairEpoch: selectionPair.pairEpoch,
  setId, setGeneration, baseEntryId: 'V8', snapshotSequence: selectionSnapshot.sequence,
  branchId: reusedBranchId, branchIndex: 0, branchCount: 1, requestedTokensTotal: 1,
  branchSequence, state: branchState, setState, ...(delta === undefined ? {} : { delta }),
});
const oldSetId = 'selection-set-old';
const newSetId = 'selection-set-new';
const replacementText = 'replacement branch output';
state().setPairing(selectionPair);
state().setSnapshot(selectionSnapshot);
state().setConnection('connected', null, selectionPair.pairingId);
assert.equal(sessionRevisionFromState(state())?.sessionId, selectionPair.sessionId, 'replacement fixture has current session revision');
state().setCandidateEvent(selectionEvent(oldSetId, 1, 0, 'pending', 'active'));
state().setCandidateEvent(selectionEvent(oldSetId, 1, 1, 'streaming', 'active', 'old branch output'));
state().setCandidateEvent(selectionEvent(oldSetId, 1, 2, 'completed', 'completed'));
assert.equal(state().candidateSet?.branches[0]?.text, 'old branch output');
state().setCandidateEvent(selectionEvent(newSetId, 2, 0, 'pending', 'active'));
state().setCandidateEvent(selectionEvent(newSetId, 2, 1, 'streaming', 'active', replacementText));
state().setCandidateEvent(selectionEvent(newSetId, 2, 2, 'completed', 'completed'));
const replacementSet = state().candidateSet;
const replacementSnapshot = state().snapshot;
assert.ok(replacementSet);
assert.equal(replacementSet?.setId, newSetId);
assert.equal(replacementSet?.generation, 2);
assert.equal(replacementSet?.branches[0]?.branchId, reusedBranchId);
assert.equal(replacementSet?.branches[0]?.text, replacementText);
assert.equal(replacementSet?.reviewFocusBranchId, null);
assert.deepEqual(replacementSet?.rejectedBranchIds, []);

const assertStaleSelectionNoOp = (label, expectedRoot, expectedFocus, expectedRejected, action) => {
  const before = state();
  assert.equal(before, expectedRoot, `${label} starts at expected replacement state`);
  action();
  assert.equal(state(), before, `${label} preserves exact store state`);
  assert.equal(state().candidateSet, expectedRoot.candidateSet, `${label} preserves replacement set reference`);
  assert.equal(state().pairingId, selectionPair.pairingId, `${label} preserves pairing`);
  assert.equal(state().bridgeId, selectionPair.bridgeId, `${label} preserves bridge`);
  assert.equal(state().sessionId, selectionPair.sessionId, `${label} preserves session`);
  assert.equal(state().pairEpoch, selectionPair.pairEpoch, `${label} preserves epoch`);
  assert.equal(state().snapshot, replacementSnapshot, `${label} preserves source snapshot`);
  assert.equal(state().candidateSet?.setId, newSetId, `${label} preserves replacement set ID`);
  assert.equal(state().candidateSet?.generation, 2, `${label} preserves replacement generation`);
  assert.equal(state().candidateSet?.baseEntryId, candidate.baseEntryId, `${label} preserves source entry`);
  assert.equal(state().candidateSet?.snapshotSequence, candidate.snapshotSequence, `${label} preserves source sequence`);
  assert.equal(state().candidateSet?.branches[0]?.branchId, reusedBranchId, `${label} preserves reused branch ID`);
  assert.equal(state().candidateSet?.branches[0]?.state, 'completed', `${label} preserves terminal state`);
  assert.equal(state().candidateSet?.branches[0]?.text, replacementText, `${label} preserves output`);
  assert.equal(state().candidateSet?.reviewFocusBranchId ?? null, expectedFocus, `${label} preserves focus metadata`);
  assert.deepEqual(state().candidateSet?.rejectedBranchIds, expectedRejected, `${label} preserves rejection metadata`);
};
const replacementBeforeStaleActions = state();
assert.equal(replacementBeforeStaleActions.candidateSet?.reviewFocusBranchId, null);
assert.deepEqual(replacementBeforeStaleActions.candidateSet?.rejectedBranchIds, []);
for (const [label, staleSetId, staleGeneration] of [
  ['stale_set_id', oldSetId, 2],
  ['stale_generation', newSetId, 1],
]) {
  assertStaleSelectionNoOp(`${label}_focus`, replacementBeforeStaleActions, null, [],
    () => state().focusCandidateBranch(staleSetId, staleGeneration, reusedBranchId));
  assertStaleSelectionNoOp(`${label}_reject`, replacementBeforeStaleActions, null, [],
    () => state().setCandidateBranchRejected(staleSetId, staleGeneration, reusedBranchId, true));
}
state().focusCandidateBranch(newSetId, 2, reusedBranchId);
assert.equal(state().candidateSet?.reviewFocusBranchId, reusedBranchId, 'matching focus action is applied');
state().setCandidateBranchRejected(newSetId, 2, reusedBranchId, true);
assert.deepEqual(state().candidateSet?.rejectedBranchIds, [reusedBranchId], 'matching reject action is applied');
const replacementAfterCurrentActions = state();
for (const [label, staleSetId, staleGeneration] of [
  ['stale_set_id', oldSetId, 2],
  ['stale_generation', newSetId, 1],
]) {
  assertStaleSelectionNoOp(`${label}_unreject`, replacementAfterCurrentActions, reusedBranchId, [reusedBranchId],
    () => state().setCandidateBranchRejected(staleSetId, staleGeneration, reusedBranchId, false));
}
state().setCandidateBranchRejected(newSetId, 2, reusedBranchId, false);
assert.deepEqual(state().candidateSet?.rejectedBranchIds, [], 'matching unreject action is applied');
assert.equal(state().candidateSet?.reviewFocusBranchId, reusedBranchId, 'matching unreject preserves focus');
assert.equal(state().candidateSet?.branches[0]?.text, replacementText, 'matching unreject preserves output');
passed.push('stale_selection_actions_cannot_change_replacement_with_reused_branch_id');
state().clearPairing();
console.log(JSON.stringify({ passed, streams: streams.length, retryStreams: retryStarted }));
