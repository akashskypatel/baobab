import { strict as assert } from 'node:assert';
import { observeFixture } from '../src/measurement-observation-proposal.ts';

const measured = { operation: 'inference', source: 'fixture:source', sequence: 0,
  observedAt: '2026-01-02T03:04:05.123Z', metric: 'output_throughput', unit: 'tokens/s',
  availability: 'measured', value: 10 };
assert.deepEqual(observeFixture(measured), { status: 'recorded', observation: measured });
assert.deepEqual(observeFixture({ ...measured, sequence: 1_000_000, value: 0 }),
  { status: 'recorded', observation: { ...measured, sequence: 1_000_000, value: 0 } });
const absent = { ...measured, availability: 'unavailable', value: null, reason: 'absent' };
assert.deepEqual(observeFixture(absent), { status: 'recorded', observation: absent });
for (const bad of [
  { ...measured, observedAt: '2026-02-30T03:04:05.123Z' },
  { ...measured, observedAt: '2026-01-02T03:04:05Z' },
  { ...measured, observedAt: '2026-01-02T03:04:05.123+00:00' },
  { ...measured, observedAt: null }, { ...measured, sequence: -1 },
  { ...measured, sequence: 1_000_001 }, { ...measured, sequence: 0.5 },
  { ...measured, source: 'unknown' }, { ...measured, unit: 'ms' },
  { ...measured, value: NaN }, { ...measured, value: Infinity }, { ...measured, value: -1 },
  { ...measured, value: null }, { ...absent, value: 0 }, { ...absent, reason: 'invalid' },
]) assert.equal(observeFixture(bad).status, 'invalid');
