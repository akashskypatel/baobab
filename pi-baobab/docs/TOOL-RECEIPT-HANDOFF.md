# Tool execution receipt review

The store-neutral executor lives in `pi-baobab/src/tool-run.ts`. The SQLite repository and receipt types live in `server/src/db/tool-receipts.ts` and `tool-receipt-contract.d.ts`. The executor accepts the concrete ToolDecision v1 `allow-after-consumption` variant. Before calling any port it freezes its own copy of every binding field and the nested session revision, and captures approval ID and expiry from that same decision. Both consumption and dispatch receive the frozen binding. The caller owns authenticated issuer identity, decision and invocation IDs, normalized arguments, and current permission and readiness checks. These values cannot come from model output. Dispatch must use only normalized arguments matching the bound digest, with Pi and OS restrictions enforced at use time. The approval port must atomically check eligibility against the authoritative current binding, time, expiry and unspent approval, and durably record its consumption correlated to the invocation ID. A historical receipt or an idempotent lookup of a prior consume is insufficient for `consumed-for-this-call`.

## Receipt protocol

1. The original executor inserts the durable intent under unique invocation ID and unique issuer/approval pair. Losing either claim prevents consumption and dispatch.
2. Only the original successful claimant can request consumption. A denied, unknown or thrown consumption result prevents dispatch. The intent remains reserved for reconciliation.
3. Only after confirmed consumption, advance the exact intent through a committed compare-and-set to `dispatch-eligible`. A failed or unconfirmed write prevents dispatch.
4. Invoke the exact bound action once. Commit `dispatched` only after the dispatch callback acknowledges that submission occurred. That status says nothing about successful completion or external change. Failure or an unconfirmed final record leaves the dispatch-eligible receipt as a conservative record of possible dispatch.

The repository is server-owned. Its schema SQL is exposed for a separately reviewed migration and has no startup wiring. It requires a caller-owned file database using WAL or DELETE journaling with FULL or EXTRA synchronous writes. Writes inside an existing transaction are rejected because they could otherwise return before commit. Each claim or transition commits independently. The executor only advances the correlation it inserted. Repository write methods are trusted internal ports. Recovery has no callback or claim-resume path. No joint transaction with the grant authority is assumed.

An intent without the marker means dispatch could not have occurred through this protocol. Approval consumption can still be uncertain. Read-only grant reconciliation by invocation ID reports consumed, not consumed, or unknown independently of the receipt. A committed marker means dispatch may have occurred and requires reconciliation. Restart never replays a claim, even if the authority later reports no consumption. Independent external evidence can conditionally fill in a verified effect and its evidence reference once for a dispatch-eligible or dispatched receipt. A reported tool result alone is insufficient. Evidence reference inputs must be vetted and redacted. This slice stores correlation IDs and an evidence reference only. It leaves input/result retention and the real authority and evidence producers for later integration.

## Held acceptance cases

Use a fresh temporary file-backed SQLite database, initialize only the isolated receipt schema, set FULL synchrony and WAL or DELETE explicitly, and use a fake grant authority with a durable-state simulation. Close and reopen database connections to exercise receipt recovery. A dispatch spy counts calls and records synthetic invocation IDs. Verify cleanup of only the owned temporary directory. No verification has run.

`server/functional-tests/ToolReceiptSyntheticCheck.ts` uses two independent connections to one temporary file and overlapping executor calls. This demonstrates uniqueness across connections with overlapping attempts in one process. The restart cases close and reopen the receipt DB while retaining simulated grant state, and do not simulate abrupt process death or prove SQLite durability on every host filesystem.

| Case | Observable result |
| --- | --- |
| Two concurrent attempts with the same issuer and approval but distinct invocation IDs | Exactly one intent commits. Only its original claimant calls the grant port and the spy once |
| Same approval ID issued by two trusted issuers | Each namespace can claim independently with distinct invocation IDs |
| Different approval keys with the same invocation ID | Second claim loses before consumption |
| Replay a prior invocation or reuse approval against another branch | No second dispatch. A first attempt with a mismatched branch is also rejected before claiming |
| Claim storage error, or claim inside outer transaction | No grant or dispatch call |
| Consume throws after simulated grant commit | Receipt remains intent. Reopened receipt lookup shows pre-marker state and grant lookup reports consumed independently. No replay |
| Crash after intent and before consumption | Reopened receipt shows intent, fake grant lookup reports not consumed, spy count unchanged |
| Marker write fails following confirmed consumption | Grant stays spent. Spy remains untouched even if the marker commit is ambiguous |
| Crash after committed marker and before callback, or while callback is in flight | Reopened receipt shows possible dispatch with unknown external effect. Recovery never invokes spy |
| Callback acknowledges dispatch, final write fails | Dispatch remains potentially recorded as eligible. Replay is rejected. Spy count remains one |
| Reconciliation supplies independent evidence | Verified effect and reference survive reopen. A replacement evidence write is rejected |
| Caller mutates decision, argument digest and nested epoch during consume | Port and dispatch only see the original frozen binding. Approval ID and expiry remain tied to that decision |

## Held offline invocation

Use Git Bash on the Windows Docker host, with the bound worktree as cwd and a 60-second remote cap. The image ID is from the recorded API-only synthetic streaming run, `AGENT_baobab-synthetic-streaming-faae0b7f3cb240879c84484b4d4d567a/result.json`. Before separate release, verify the image is still present by ID and the exact name and task label are absent. This uses the image's installed Node, tsx and better-sqlite3. Availability of those dependencies in the exact image is a preflight requirement. No install, pull, service startup, network access or host DB mount. The only data writes are in container tmpfs.

```bash
MSYS_NO_PATHCONV=1 MSYS2_ARG_CONV_EXCL='*' docker --context desktop-linux run --rm --pull=never --network=none --read-only --tmpfs /tmp:rw,noexec,nosuid,size=16m --name AGENT_baobab_tool_receipt_fixture --label com.baobab.task=AGENT_BAOBAB_TOOL_RECEIPT_FIXTURE --env TSX_DISABLE_CACHE=1 --mount "type=bind,source=C:/Users/Akash/.traycer/worktrees/akashskypatel__baobab/parallel-tool-authorization/server/src,target=/app/src,readonly" --mount "type=bind,source=C:/Users/Akash/.traycer/worktrees/akashskypatel__baobab/parallel-tool-authorization/server/functional-tests,target=/app/functional-tests,readonly" --mount "type=bind,source=C:/Users/Akash/.traycer/worktrees/akashskypatel__baobab/parallel-tool-authorization/pi-baobab,target=/pi-baobab,readonly" --workdir /app sha256:df80d46f3265a07506236060468312b85f32da29994f6f57a59fbbadbc438ed2 node /app/node_modules/tsx/dist/cli.mjs /app/functional-tests/ToolReceiptSyntheticCheck.ts
```

Expected exit 0 and fixed stdout `PASS ToolReceiptSyntheticCheck`. Stop at the first failure. Retain actual tool status and verify exact container name and task label absence after exit. A leftover requires separate review and exact ownership verification before removal.

For a separately released strict source check, use the same command through the image ID, changing the exact name to `AGENT_baobab_tool_receipt_tsc` and the task label value to `AGENT_BAOBAB_TOOL_RECEIPT_TSC`. Add the following read-only mount before the image ID so the Pi source's type-only import resolves. The source check has a separate 60-second cap and uses the same ownership preflight and cleanup.

```bash
--mount "type=bind,source=C:/Users/Akash/.traycer/worktrees/akashskypatel__baobab/parallel-tool-authorization/server/src,target=/server/src,readonly"
```

Replace the command after the image ID with:

```bash
/app/node_modules/.bin/tsc --noEmit --strict --target ES2022 --module ESNext --moduleResolution bundler --esModuleInterop --skipLibCheck --types node --typeRoots /app/node_modules/@types /app/functional-tests/ToolReceiptSyntheticCheck.ts /app/src/db/tool-receipts.ts /pi-baobab/src/tool-run.ts
```

The check covers the fixture and imported source under the supplied compiler options. Installed dependency declaration diagnostics are outside its scope.
