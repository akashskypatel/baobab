import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

// Disposable synthetic facts only: this is not an admission API or authority.
const directory = mkdtempSync(join(tmpdir(), 'job-admission-ordering-'));
const path = join(directory, 'fixture.sqlite');
let a: Database.Database | undefined;
let b: Database.Database | undefined;
const binding = { scope: 'scope-a', actor: 'actor-a', operation: 'train', receipt: 'receipt-a',
  release: 'release-a', split: 'train', object: 'object-a', generation: 'generation-a', grant: 'grant-a', grantGeneration: 'grant-generation-a' };

function reset(db: Database.Database) {
  db.exec(`DELETE FROM events; DELETE FROM intents; DELETE FROM claims; DELETE FROM receipts;
    DELETE FROM jobs; DELETE FROM facts;
    INSERT INTO facts VALUES ('scope-a','actor-a','train','receipt-a','release-a','train','object-a','generation-a','grant-a','grant-generation-a',1,100);
    INSERT INTO jobs VALUES ('scope-a','job-a',0,0);`);
}

// Caller already holds BEGIN IMMEDIATE. All fixture facts are read through that handle.
function admit(db: Database.Database, op: string, expectedRevision: number, now: number): string {
  const facts = db.prepare('SELECT * FROM facts WHERE scope=?').get(binding.scope) as Record<string, unknown> | undefined;
  if (!facts || facts.allowed !== 1 || typeof facts.expires !== 'number' || now >= facts.expires ||
      Object.entries(binding).some(([key, value]) => facts[key] !== value)) return 'denied';
  const changed = db.prepare('UPDATE jobs SET revision=revision+1, attempt=attempt+1 WHERE scope=? AND job=? AND revision=?')
    .run(binding.scope, 'job-a', expectedRevision).changes;
  if (changed !== 1) return 'stale';
  const evidence = JSON.stringify({ ...binding, job: 'job-a', expectedRevision, nextRevision: expectedRevision + 1, attempt: expectedRevision + 1 });
  db.prepare('INSERT INTO claims VALUES (?, ?, ?, ?)').run(binding.scope, binding.grant, op, evidence);
  db.prepare('INSERT INTO intents VALUES (?, ?, ?, ?)').run(binding.scope, 'job-a', op, evidence);
  db.prepare('INSERT INTO events VALUES (?, ?, ?, ?)').run(binding.scope, op, 'admitted', evidence);
  db.prepare('INSERT INTO receipts VALUES (?, ?, ?)').run(binding.scope, op, evidence);
  return 'admitted';
}

function counts(db: Database.Database) {
  return ['claims', 'intents', 'events', 'receipts'].map(table =>
    (db.prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n);
}
function locked(db: Database.Database) {
  assert.throws(() => db.exec('BEGIN IMMEDIATE'), (error: unknown) =>
    typeof error === 'object' && error !== null && 'code' in error && error.code === 'SQLITE_BUSY');
  assert.equal(db.inTransaction, false);
}

try {
  a = new Database(path, { timeout: 0 });
  b = new Database(path, { timeout: 0 });
  assert.notEqual(a, b);
  a.exec(`CREATE TABLE facts(scope TEXT PRIMARY KEY, actor TEXT, operation TEXT, receipt TEXT, release TEXT, split TEXT, object TEXT, generation TEXT, grant TEXT, grantGeneration TEXT, allowed INTEGER, expires INTEGER);
    CREATE TABLE jobs(scope TEXT, job TEXT, revision INTEGER, attempt INTEGER, PRIMARY KEY(scope,job));
    CREATE TABLE claims(scope TEXT, grant TEXT, op TEXT, binding TEXT, PRIMARY KEY(scope,grant));
    CREATE TABLE intents(scope TEXT, job TEXT, op TEXT, binding TEXT, PRIMARY KEY(scope,op));
    CREATE TABLE events(scope TEXT, op TEXT, kind TEXT, binding TEXT, PRIMARY KEY(scope,op));
    CREATE TABLE receipts(scope TEXT, op TEXT, binding TEXT, PRIMARY KEY(scope,op));`);

  // Revocation owns the writer lock first; admission cannot write, then re-reads.
  reset(a); a.exec('BEGIN IMMEDIATE');
  a.prepare('UPDATE facts SET allowed=0 WHERE scope=?').run(binding.scope);
  locked(b); assert.deepEqual(counts(b), [0, 0, 0, 0]);
  a.exec('COMMIT'); b.exec('BEGIN IMMEDIATE');
  assert.equal(admit(b, 'op-revoked', 0, 99), 'denied'); b.exec('ROLLBACK');
  assert.deepEqual(counts(b), [0, 0, 0, 0]);

  // Claim first: revocation is busy while admission holds the writer lock.
  reset(a); a.exec('BEGIN IMMEDIATE');
  assert.equal(admit(a, 'op-claim', 0, 99), 'admitted');
  locked(b); assert.deepEqual(counts(b), [0, 0, 0, 0]);
  a.exec('COMMIT');
  assert.deepEqual(counts(b), [1, 1, 1, 1]);
  const expectedEvidence = JSON.stringify({ ...binding, job: 'job-a', expectedRevision: 0, nextRevision: 1, attempt: 1 });
  for (const table of ['claims', 'intents', 'events', 'receipts']) {
    assert.deepEqual(b.prepare(`SELECT op,binding FROM ${table}`).get(), { op: 'op-claim', binding: expectedEvidence });
  }
  assert.deepEqual(b.prepare('SELECT scope,job,revision,attempt FROM jobs').get(), { scope: binding.scope, job: 'job-a', revision: 1, attempt: 1 });
  b.exec('BEGIN IMMEDIATE'); b.prepare('UPDATE facts SET allowed=0 WHERE scope=?').run(binding.scope); b.exec('COMMIT');
  // A later fresh pre-dispatch read must reject; no launch is simulated.
  a.exec('BEGIN IMMEDIATE');
  assert.equal((a.prepare('SELECT allowed FROM facts WHERE scope=?').get(binding.scope) as { allowed: number }).allowed, 0);
  assert.equal(admit(a, 'op-fresh-gate', 1, 99), 'denied');
  a.exec('ROLLBACK');
  b.exec('BEGIN IMMEDIATE'); assert.equal(admit(b, 'op-stale', 0, 99), 'denied'); b.exec('ROLLBACK');

  // A stale contender with otherwise current facts cannot create another event.
  reset(a); a.exec('BEGIN IMMEDIATE'); assert.equal(admit(a, 'op-first', 0, 99), 'admitted');
  locked(b); a.exec('COMMIT'); b.exec('BEGIN IMMEDIATE');
  assert.equal(admit(b, 'op-second', 0, 99), 'stale'); b.exec('ROLLBACK');
  assert.deepEqual(counts(b), [1, 1, 1, 1]);

  // A late failure after CAS, claim, intent and event rolls all writes back.
  reset(a); a.exec("CREATE TRIGGER fail_receipt BEFORE INSERT ON receipts BEGIN SELECT RAISE(ABORT, 'fixture'); END");
  a.exec('BEGIN IMMEDIATE'); assert.throws(() => admit(a!, 'op-rollback', 0, 99), /fixture/); a.exec('ROLLBACK');
  assert.deepEqual(counts(b), [0, 0, 0, 0]);
  assert.deepEqual(b.prepare('SELECT revision,attempt FROM jobs').get(), { revision: 0, attempt: 0 });

  for (const field of ['generation', 'grantGeneration']) {
    reset(a); a.prepare(`UPDATE facts SET ${field}=?`).run('different-generation');
    a.exec('BEGIN IMMEDIATE'); assert.equal(admit(a, 'op-mismatch', 0, 99), 'denied'); a.exec('ROLLBACK');
    assert.deepEqual(counts(b), [0, 0, 0, 0]);
    assert.deepEqual(b.prepare('SELECT revision,attempt FROM jobs').get(), { revision: 0, attempt: 0 });
  }
  a.exec('DROP TRIGGER fail_receipt');

  reset(a); a.exec('BEGIN IMMEDIATE'); assert.equal(admit(a, 'op-expired', 0, 100), 'denied'); a.exec('ROLLBACK');
  a.prepare('DELETE FROM facts').run(); a.exec('BEGIN IMMEDIATE'); assert.equal(admit(a, 'op-missing', 0, 99), 'denied'); a.exec('ROLLBACK');
  assert.deepEqual(counts(b), [0, 0, 0, 0]);

  // Simulate acknowledgement loss after a real commit, then inspect after reopen.
  reset(a);
  const commitWithLostAck = (db: Database.Database): 'unknown' => {
    db.exec('BEGIN IMMEDIATE'); assert.equal(admit(db, 'op-lost-ack', 0, 99), 'admitted');
    try { db.exec('COMMIT'); throw new Error('fixture-lost-ack'); } catch (error) {
      assert.match(String(error), /fixture-lost-ack/); assert.equal(db.inTransaction, false); return 'unknown';
    }
  };
  assert.equal(commitWithLostAck(a), 'unknown');
  a.close(); a = undefined; b.close(); b = undefined;
  a = new Database(path, { timeout: 0 });
  const exact = a.prepare('SELECT scope,op,binding FROM receipts WHERE scope=? AND op=? AND binding=?')
    .get(binding.scope, 'op-lost-ack', expectedEvidence);
  assert.deepEqual(exact, { scope: binding.scope, op: 'op-lost-ack', binding: expectedEvidence });
  assert.equal(a.prepare('SELECT 1 FROM receipts WHERE scope=? AND op=? AND binding=?')
    .get(binding.scope, 'op-lost-ack', JSON.stringify({ ...binding, generation: 'other-generation', job: 'job-a', expectedRevision: 0, nextRevision: 1, attempt: 1 })), undefined);
  for (const table of ['claims', 'intents', 'events', 'receipts']) {
    assert.deepEqual(a.prepare(`SELECT op,binding FROM ${table}`).get(), { op: 'op-lost-ack', binding: expectedEvidence });
  }
  assert.deepEqual(counts(a), [1, 1, 1, 1]);
  assert.deepEqual(a.prepare('SELECT revision,attempt FROM jobs').get(), { revision: 1, attempt: 1 });
} finally {
  if (a?.inTransaction) a.exec('ROLLBACK');
  if (b?.inTransaction) b.exec('ROLLBACK');
  a?.close(); b?.close();
  rmSync(directory, { recursive: true, force: true });
}
