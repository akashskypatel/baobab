import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compileFunction } from 'node:vm';
import ts from 'typescript';

const source = readFileSync(new URL('../../src/api/piSessions.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
});
const exports = {};
compileFunction(compiled.outputText, ['exports', 'require'])(exports, (name) => {
  assert.equal(name, './backend');
  return { BACKEND_URL: 'http://fixture.invalid' };
});

const encoder = new TextEncoder();
const snapshot = (sequence, text) => ({
  protocolVersion: 1, pairingId: 'pair', bridgeId: 'bridge', sessionId: 'session', pairEpoch: 'epoch',
  sequence, state: 'idle', entryCount: 1, entries: [{ id: 'entry', parentId: null, role: 'user', text }],
});
const frame = (value) => `event: snapshot\r\ndata: ${JSON.stringify(value)}\r\n\r\n`;
const first = snapshot(1, 'a'.repeat(270_000));
const second = snapshot(2, 'b'.repeat(270_000));
const third = snapshot(3, 'split \u00e9');
const coalesced = encoder.encode(frame(first) + frame(second));
const split = encoder.encode(frame(third));
const multibyte = split.indexOf(0xc3);
assert.ok(coalesced.byteLength > 512 * 1024 + 2 * 1024);
assert.ok(multibyte >= 0);

const originalFetch = globalThis.fetch;
try {
  globalThis.fetch = async () => new Response(new ReadableStream({
    start(controller) {
      controller.enqueue(coalesced);
      controller.enqueue(split.slice(0, multibyte + 1));
      controller.enqueue(split.slice(multibyte + 1));
      controller.close();
    },
  }));
  const events = [];
  await exports.readPiSessionStream('fixture', new AbortController().signal, (event) => events.push(event));
  assert.deepEqual(events.map((event) => event.snapshot), [first, second, third]);
  const base = {
    type: 'candidate', pairingId: 'pair', bridgeId: 'bridge', sessionId: 'session', pairEpoch: 'epoch',
    setId: 'set', setGeneration: 1, baseEntryId: 'entry', snapshotSequence: 3,
    branchId: 'branch', branchIndex: 0, branchCount: 1, branchSequence: 0,
    setState: 'active', state: 'pending', setStopRequested: false, outputExpired: false,
    cancelRequested: false, modelId: 'model', requestedTokensPerBranch: 8, requestedTokensTotal: 8,
  };
  const pending = base;
  const streaming = { ...base, branchSequence: 1, state: 'streaming', delta: 'synthetic é' };
  const terminal = { ...base, branchSequence: 2, setState: 'error', state: 'error', errorCode: 'provider_error' };
  const candidateFrame = (value) => `event: candidate\r\ndata: ${JSON.stringify(value)}\r\n\r\n`;
  const candidateBytes = encoder.encode(candidateFrame(pending) + candidateFrame(streaming) + candidateFrame(terminal));
  const splitCandidate = candidateBytes.indexOf(0xc3);
  assert.ok(splitCandidate > encoder.encode(candidateFrame(pending)).length);
  globalThis.fetch = async () => new Response(new ReadableStream({
    start(controller) {
      controller.enqueue(candidateBytes.slice(0, splitCandidate + 1));
      controller.enqueue(candidateBytes.slice(splitCandidate + 1));
      controller.close();
    },
  }));
  const candidateEvents = [];
  await exports.readPiSessionStream('fixture', new AbortController().signal, (event) => candidateEvents.push(event));
  assert.deepEqual(candidateEvents, [pending, streaming, terminal]);
  const distinctReasons = { ...terminal, errorCode: 'user_cancelled', state: 'cancelled', setErrorCode: 'set_timeout' };
  globalThis.fetch = async () => new Response(candidateFrame(distinctReasons));
  const distinctEvents = [];
  await exports.readPiSessionStream('fixture', new AbortController().signal, (event) => distinctEvents.push(event));
  assert.deepEqual(distinctEvents, [distinctReasons]);
  assert.equal(Object.hasOwn(candidateEvents[2], 'setErrorCode'), false, 'legacy omission preserved');
  for (const invalid of [
    { ...terminal, setErrorCode: null },
    { ...terminal, setErrorCode: 'unknown_reason' },
    { ...terminal, unrelatedKey: 'invalid' },
  ]) {
    globalThis.fetch = async () => new Response(candidateFrame(invalid));
    const rejectedEvents = [];
    await assert.rejects(exports.readPiSessionStream('fixture', new AbortController().signal, (event) => rejectedEvents.push(event)), /Pi candidate event is invalid/);
    assert.deepEqual(rejectedEvents, []);
  }
  process.stdout.write('PASS valid coalesced and split SSE frames\n');
} finally {
  globalThis.fetch = originalFetch;
}
