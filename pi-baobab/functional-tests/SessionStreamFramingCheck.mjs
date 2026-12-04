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
  process.stdout.write('PASS valid coalesced and split SSE frames\n');
} finally {
  globalThis.fetch = originalFetch;
}
