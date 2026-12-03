import { strict as assert } from 'node:assert';
import { resolve } from 'node:path';
import { JsonLineDecoder, TrainingWorkerDraftSession } from '../src/training-worker-transport-draft.ts';

const id = { sessionId: 'fixture-session', jobId: 'job-one', attempt: 1, nextSequence: 0 };
const frame = (sequence: number, kind: string) => new TextEncoder().encode(`${JSON.stringify({
  protocol: 'baobab-training-worker', version: 1, ...id, sequence, kind, payload: {},
})}\n`);
const join = (...parts: Uint8Array[]) => {
  const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let offset = 0;
  for (const part of parts) { all.set(part, offset); offset += part.length; }
  return all;
};

const decoder = new JsonLineDecoder();
const startFrame = frame(0, 'started');
assert.deepEqual(decoder.push(startFrame.subarray(0, 7)), []);
assert.equal(decoder.push(startFrame.subarray(7))?.length, 1);
assert.equal(decoder.push(join(frame(1, 'progress'), frame(2, 'progress')))?.length, 2);
assert.equal(decoder.end(), true);

const invalidInputs = [
  (s: TrainingWorkerDraftSession) => s.receive(new TextEncoder().encode('{bad}\n')),
  (s: TrainingWorkerDraftSession) => s.receive(frame(2, 'progress')),
  (s: TrainingWorkerDraftSession) => s.receive(frame(0, 'started')),
];
for (const invalid of invalidInputs) {
  const s = new TrainingWorkerDraftSession({ ...id }); s.command('start'); s.receive(frame(0, 'started'));
  assert.equal(invalid(s), null);
  assert.equal(s.lifecycle, 'invalid');
  assert.equal(s.receive(frame(1, 'progress')), null);
  assert.equal(s.end(), false);
}
const unexpectedEof = new TrainingWorkerDraftSession({ ...id });
unexpectedEof.command('start');
assert.equal(unexpectedEof.end(), false);
assert.equal(unexpectedEof.lifecycle, 'invalid');
const duplicateStarted = new TrainingWorkerDraftSession({ ...id });
duplicateStarted.command('start'); duplicateStarted.receive(frame(0, 'started'));
assert.equal(duplicateStarted.receive(frame(1, 'started')), null);
const cancelSession = new TrainingWorkerDraftSession({ ...id });
cancelSession.command('start'); cancelSession.receive(frame(0, 'started'));
assert.equal(cancelSession.command('cancel'), true);
assert.equal(cancelSession.command('cancel'), false);
assert.deepEqual(cancelSession.receive(frame(1, 'cancel-accepted')), ['cancel-accepted']);
assert.deepEqual(cancelSession.receive(frame(2, 'completed')), ['ignored-cancelled-result']);
assert.equal(cancelSession.lifecycle, 'cancelling');
assert.equal(cancelSession.end(), false);
const terminalSession = new TrainingWorkerDraftSession({ ...id });
terminalSession.command('start'); terminalSession.receive(frame(0, 'started'));
assert.deepEqual(terminalSession.receive(frame(1, 'completed')), ['completed']);
assert.equal(terminalSession.end(), true);

const cap = 1024 * 1024;
const exactFrame = new TextEncoder().encode(`${'{"pad":"'}${' '.repeat(cap - 11)}${'"}'}\n`);
assert.equal(exactFrame.length, cap);
const capDecoder = new JsonLineDecoder();
for (let i = 0; i < exactFrame.length; i += 113) assert.notEqual(capDecoder.push(exactFrame.subarray(i, i + 113)), null);
assert.equal(capDecoder.end(), true);
const overFrame = new Uint8Array(cap + 1); overFrame.fill(0x20); overFrame[0] = 0x7b; overFrame[1] = 0x7d; overFrame[overFrame.length - 1] = 0x0a;
const overDecoder = new JsonLineDecoder();
for (let i = 0; i < overFrame.length; i += 113) if (overDecoder.push(overFrame.subarray(i, i + 113)) === null) break;
assert.equal(overDecoder.invalid, true);

const childPath = resolve(import.meta.dir, 'fake-training-worker.mjs');
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
type FakeContext = {
  child: ReturnType<typeof Bun.spawn>;
  reader: ReadableStreamDefaultReader<Uint8Array>;
  send: (kind: string, sequence: number) => Promise<void>;
  exitSignal: Promise<number>;
  hasExited: () => boolean;
};

async function withFake(withholdStatus: boolean, run: (context: FakeContext) => Promise<void>) {
  const args = withholdStatus ? [process.execPath, childPath, '--withhold-status'] : [process.execPath, childPath];
  const child = Bun.spawn(args, { stdin: 'pipe', stdout: 'pipe', stderr: 'ignore' });
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  let childExited = false;
  const exitSignal = child.exited.then((code) => { childExited = true; return code; });
  try {
    reader = child.stdout.getReader();
    const send = async (kind: string, sequence: number) => {
      const text = `${JSON.stringify({ kind, sessionId: 'fake-child', jobId: 'job-child', attempt: 7, sequence })}\n`;
      assert.equal(child.stdin.write(text), new TextEncoder().encode(text).length);
      await child.stdin.flush();
    };
    await run({ child, reader, send, exitSignal, hasExited: () => childExited });
  } finally {
    await stopOwnedChild(child, reader, () => childExited, exitSignal);
  }
}

async function stopOwnedChild(child: ReturnType<typeof Bun.spawn>, reader: ReadableStreamDefaultReader<Uint8Array> | undefined,
  hasExited: () => boolean, exitSignal: Promise<number>) {
  if (!hasExited()) child.kill(); // exact owned handle before pipe cleanup
  if (reader) void reader.cancel().catch(() => {});
  try { child.stdin.end(); } catch { /* child termination already started */ }
  const exitedWithin = async (ms: number) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([exitSignal.then(() => true), new Promise<false>((resolve) => { timer = setTimeout(() => resolve(false), ms); })]);
    } finally { if (timer) clearTimeout(timer); }
  };
  if (!await exitedWithin(2000)) {
    child.kill('SIGKILL'); // escalation uses the same exact handle
    if (!await exitedWithin(2000)) throw new Error('owned fake child did not exit after exact-handle termination');
  }
  // Successful resolution of the exact child's exited promise confirms only that child exited.
}

async function readExpected(reader: ReadableStreamDefaultReader<Uint8Array>, session: TrainingWorkerDraftSession, expected: string, timeoutMs = 2000): Promise<'timeout' | string[]> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let result: ReadableStreamReadResult<Uint8Array> | 'timeout';
    try {
      result = await Promise.race([
        reader.read(),
        new Promise<'timeout'>((resolve) => { timer = setTimeout(() => resolve('timeout'), Math.max(1, deadline - Date.now())); }),
      ]);
    } finally { if (timer) clearTimeout(timer); }
    if (result === 'timeout') return 'timeout';
    if (result.done) { session.end(); throw new Error('unexpected fake-child EOF'); }
    const events = session.receive(result.value);
    if (!events) throw new Error('transport invalidated');
    if (events.length) {
      if (events.length !== 1 || events[0] !== expected) throw new Error(`unexpected/coalesced worker event: ${events.join(',')}`);
      return events;
    }
  }
  return 'timeout';
}

async function expectEof(reader: ReadableStreamDefaultReader<Uint8Array>, session: TrainingWorkerDraftSession) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const result = await Promise.race([
      reader.read(),
      new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), 2000); }),
    ]);
    if (result === null) throw new Error('terminal EOF wait exceeded 2s');
    if (!result.done) throw new Error('unexpected bytes after terminal event');
    return session.end();
  } finally { if (timer) clearTimeout(timer); }
}

async function exitCodeWithin(exitSignal: Promise<number>, ms: number): Promise<number | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const code = await Promise.race([
      exitSignal,
      new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), ms); }),
    ]);
    return code;
  } finally { if (timer) clearTimeout(timer); }
}

// Normal lifecycle: cancellation ack leaves this exact fake child alive.
await withFake(false, async ({ child, reader, send, hasExited }) => {
  const session = new TrainingWorkerDraftSession({ sessionId: 'fake-child', jobId: 'job-child', attempt: 7, nextSequence: 0 });
  assert.equal(session.command('start'), true); await send('start', 0);
  assert.deepEqual(await readExpected(reader, session, 'started'), ['started']);
  assert.equal(session.command('status'), true); await send('status', 1);
  assert.deepEqual(await readExpected(reader, session, 'progress'), ['progress']);
  assert.equal(session.command('cancel'), true); await send('cancel', 2);
  assert.deepEqual(await readExpected(reader, session, 'cancel-accepted'), ['cancel-accepted']);
  assert.equal(session.command('cancel'), false);
  await pause(20);
  assert.equal(child.exitCode, null);
  assert.equal(hasExited(), false);
  assert.equal(session.lifecycle, 'cancelling'); // no synthetic EOF while child is still alive
});

// Separate timeout outcome: no other exception counts as timeout; exact child is still alive before cleanup.
await withFake(true, async ({ child, reader, send, hasExited }) => {
  const session = new TrainingWorkerDraftSession({ sessionId: 'fake-child', jobId: 'job-child', attempt: 7, nextSequence: 0 });
  session.command('start'); await send('start', 0);
  assert.deepEqual(await readExpected(reader, session, 'started'), ['started']);
  session.command('status'); await send('status', 1);
  assert.equal(await readExpected(reader, session, 'progress', 100), 'timeout');
  assert.equal(child.exitCode, null);
  assert.equal(hasExited(), false);
  assert.equal(session.lifecycle, 'running');
});

// Clean terminal result and EOF are a separate path; they still do not prove resource release.
await withFake(false, async ({ reader, send, exitSignal }) => {
  const session = new TrainingWorkerDraftSession({ sessionId: 'fake-child', jobId: 'job-child', attempt: 7, nextSequence: 0 });
  session.command('start'); await send('start', 0);
  assert.deepEqual(await readExpected(reader, session, 'started'), ['started']);
  await send('finish', 1);
  assert.deepEqual(await readExpected(reader, session, 'completed'), ['completed']);
  assert.equal(session.lifecycle, 'terminal');
  assert.equal(await expectEof(reader, session), true);
  assert.equal(await exitCodeWithin(exitSignal, 2000), 0);
});
