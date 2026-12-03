import assert from "node:assert/strict";
import Database from "better-sqlite3";
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { createScope, readScopeCatalog, renameScope, initializeScopeCatalog } from "../src/db/scope-catalog.js";

type WorkerInput = { dbPath: string; scopeId: string; expectedRevision: string; name: string; barrier: SharedArrayBuffer };
type Result =
  | { status: "changed"; name: string; revision: string }
  | { status: "stale"; revision: string }
  | { status: "busy"; code: string }
  | { status: "error"; code: string };
type Message = { kind: "ready" } | { kind: "result"; result: Result };

if (!isMainThread) {
  const input = workerData as WorkerInput;
  const barrier = new Int32Array(input.barrier);
  const db = new Database(input.dbPath);
  db.pragma("busy_timeout = 1000");
  parentPort?.postMessage({ kind: "ready" } satisfies Message);
  try {
    if (Atomics.wait(barrier, 0, 0, 10000) === "timed-out") throw new Error("barrier-timeout");
    const mutation = renameScope(db, input.expectedRevision, input.scopeId, input.name);
    if (mutation.status === "changed") {
      parentPort?.postMessage({ kind: "result", result: {
        status: "changed", name: input.name, revision: mutation.catalog.revision,
      } } satisfies Message);
    } else if (mutation.status === "stale") {
      parentPort?.postMessage({ kind: "result", result: {
        status: "stale", revision: mutation.catalog.revision,
      } } satisfies Message);
    } else {
      parentPort?.postMessage({ kind: "result", result: {
        status: "error", code: `unexpected-${mutation.status}`,
      } } satisfies Message);
    }
  } catch (error) {
    const code = typeof error === "object" && error !== null && "code" in error
      ? String((error as { code: unknown }).code) : String(error);
    parentPort?.postMessage({ kind: "result", result: {
      status: code.includes("SQLITE_BUSY") ? "busy" : "error", code,
    } } satisfies Message);
  } finally {
    db.close();
  }
} else {
  const directory = mkdtempSync(join(tmpdir(), "baobab-scope-catalog-race-"));
  const dbPath = join(directory, "catalog.sqlite");
  let db: Database.Database | undefined;
  const workers: Worker[] = [];
  const startedAt = Date.now();
  let report: string | undefined;

  function launch(input: WorkerInput): { worker: Worker; ready: Promise<void>; result: Promise<Result> } {
    const worker = new Worker(pathToFileURL(process.argv[1]!), {
      workerData: input,
      execArgv: process.execArgv,
    });
    workers.push(worker);
    let readyResolve!: () => void;
    let resultResolve!: (value: Result) => void;
    let readyReject!: (error: Error) => void;
    let resultReject!: (error: Error) => void;
    const ready = new Promise<void>((resolve, reject) => { readyResolve = resolve; readyReject = reject; });
    const result = new Promise<Result>((resolve, reject) => { resultResolve = resolve; resultReject = reject; });
    void ready.catch(() => undefined);
    void result.catch(() => undefined);
    const fail = (error: Error) => { readyReject(error); resultReject(error); };
    const timer = setTimeout(() => fail(new Error("worker-timeout")), 15000);
    let gotResult = false;
    worker.on("message", (message: Message) => {
      if (message.kind === "ready") readyResolve();
      else { gotResult = true; clearTimeout(timer); resultResolve(message.result); }
    });
    worker.on("error", error => { clearTimeout(timer); fail(error); });
    worker.on("exit", code => {
      if (!gotResult) { clearTimeout(timer); fail(new Error(`worker-exit-before-result-${code}`)); }
    });
    return { worker, ready, result };
  }

  try {
    db = new Database(dbPath);
    const initial = initializeScopeCatalog(db);
    const created = createScope(db, initial.revision, "Race target");
    assert.equal(created.status, "changed");
    if (created.status !== "changed") throw new Error("fixture-scope-create-failed");

    const barrier = new SharedArrayBuffer(Int32Array.BYTES_PER_ELEMENT);
    const common = { dbPath, scopeId: created.scopeId, expectedRevision: created.catalog.revision };
    const first = launch({ ...common, name: "Writer A", barrier });
    const second = launch({ ...common, name: "Writer B", barrier });
    // Observe result rejections immediately, but do not await results before opening the barrier.
    const outcomesPromise = Promise.all([first.result, second.result]);
    void outcomesPromise.catch(() => undefined);
    await Promise.all([first.ready, second.ready]);
    Atomics.store(new Int32Array(barrier), 0, 1);
    Atomics.notify(new Int32Array(barrier), 0, 2);

    const outcomes = await outcomesPromise;
    const winners = outcomes.filter((result): result is Extract<Result, { status: "changed" }> => result.status === "changed");
    const losers = outcomes.filter((result): result is Extract<Result, { status: "stale" }> => result.status === "stale");
    assert.equal(winners.length, 1, JSON.stringify(outcomes));
    assert.equal(losers.length, 1, JSON.stringify(outcomes));
    assert.equal(outcomes.some(result => result.status === "busy"), false, JSON.stringify(outcomes));
    assert.equal(outcomes.some(result => result.status === "error"), false, JSON.stringify(outcomes));

    const final = readScopeCatalog(db);
    const winner = winners[0];
    const loser = losers[0];
    assert.equal(final.revision, winner.revision);
    assert.notEqual(final.revision, created.catalog.revision);
    assert.equal(loser.revision, winner.revision);
    assert.equal(db.prepare<[string], { display_name: string }>(
      "SELECT display_name FROM training_scopes WHERE scope_id = ?",
    ).get(created.scopeId)?.display_name, winner.name);
    assert.ok(Date.now() - startedAt < 30000, "overall fixture time bound");
    report = `PASS ScopeCatalogConcurrentWriteCheck ${JSON.stringify({ outcomes, finalRevision: final.revision, winner: winner.name })}\n`;
  } finally {
    const exits = await Promise.all(workers.map(worker => worker.terminate()));
    if (exits.some((code, index) => (code !== 0 && code !== 1) || workers[index].threadId !== -1)) {
      throw new Error(`worker-cleanup-exit:${exits.join(",")}`);
    }
    db?.close();
    rmSync(directory, { recursive: true, force: true });
  }
  if (report) process.stdout.write(report);
}
