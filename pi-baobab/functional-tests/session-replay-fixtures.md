# Session replay fixtures

The released offline core check passed six cases across four synthetic streams at `53e5014047af6c71904932403dfd3f84dbdc1701`, with exit 0 and exact container absence after execution. This covers the extracted reconnect callback and actual Zustand store. The released offline strict typecheck below used the updated baseline `48a3c34fbc1d3e5f1cd921c943b993586e30f00a` and the reviewed recovery files. It exited 0 with empty stdout and stderr, no timeout, and exact container absence after execution. The rendered check remains held and unverified. Its first preflight stopped before app startup with zero browser cases.

## SessionRevision v1 proposal

```ts
interface SessionRevision {
  sessionId: string;
  pairEpoch: string;
  visibleEntryId: string | null;
  sequence: number;
  connectionState: 'connecting' | 'connected' | 'disconnected';
}
```

`sessionId` and `pairEpoch` are opaque and compared for equality. The approved pairing epoch bounds the identity lifetime. `sequence` is a nonnegative safe integer counting snapshots within that epoch. `visibleEntryId` is the last approved visible entry ID, or null for an empty or `sync_limited` snapshot. The actual Pi leaf stays private. There is no revision before a snapshot is accepted for a fresh pairing, or after the pairing moves to `unpaired`, `expired`, or `revoked`. A disconnected revision can represent the last accepted snapshot for display. Candidate replay can advance only after reconciliation on the current stream. Any independent scope revision is an opaque equality token.

For example, session `S`, epoch `E1`, visible entry `V8`, sequence 8 can accept the same revision with equivalent visible entries or advance to sequence 9. Session `S`, epoch `E2` rejects a delayed event from `E1` even if the event has sequence 10.

## Synthetic panel transport

Use a paired panel with synthetic session `S`, pairing `A`, bridge `X`, and epoch `E1`. Seed the cached snapshot at sequence 8 through a successfully reconciled stream. Its one approved entry is `{ id: "V8", parentId: null, role: "user", text: "synthetic eight" }`. Unless a case says otherwise, a retry uses the same identity. Use valid synthetic candidate events that match the current snapshot and would be accepted by the store if forwarded. An equivalent replay uses a freshly decoded snapshot with the same fields and ordered entry contents.

| Case | Input | Expected panel and store observations |
| --- | --- | --- |
| Stream pending or no snapshot | Disconnect A, then hold the SSE handshake or return HTTP 200 with comments only. In a separate retry return an empty 204. | The cached sequence 8 remains available as stale data. The panel never reports connected from the HTTP status alone. |
| Replay checkpoint | Disconnect A. Deliver a valid replay candidate before the snapshot, then the equivalent sequence 8 snapshot, then a valid replay candidate. | The first candidate has no effect. Equivalent replay restores connected without replacing the cached snapshot. The following candidate is eligible for normal store validation. |
| Transport warning after recovery | Reconnect after a transport failure using equivalent and newer snapshots. Include idle and `sync_limited` snapshots. | Accepted idle replay clears the old transport warning. Accepted `sync_limited` replay shows the sync limit notice. Neither replay displays a stale transport error while connected. |
| Candidate control warning | Make an active candidate's cancel request return 500. Deliver a duplicate non-replay event for that candidate, then the next valid streaming event. | The store rejects the duplicate and the panel keeps the cancel warning. The accepted next event advances the branch and clears the warning. |
| Stale or conflicting snapshot | On a fresh retry, deliver a prior epoch at sequence 10, current epoch at sequence 7, and current epoch at sequence 8 with altered entry text. Deliver a valid current candidate after each. Then deliver the current epoch at sequence 9 with `V9` and matching candidate replay. | The first three snapshots leave sequence 8 and the disconnected state intact. None opens candidate replay. Sequence 9 restores connected and the matching candidate can apply. |
| Revoke or replace during replay | Start retrying A and capture its pending callback. Revoke A and bind B, epoch `E2`. Deliver A's delayed snapshot, candidate and revoke callback, then B's own valid snapshot. | Revocation clears A's capability, snapshot and candidates. The delayed callbacks leave B unchanged. B becomes connected only on its own snapshot. |
| Retry isolation within one pairing | Reconcile A on one stream, end that stream, and start a new retry. Deliver a candidate before the new stream's snapshot and simulate a previously retained callback from the ended stream. | Replay eligibility resets per stream. Neither candidate affects the active set before the new replay checkpoint. |
| Authorization lost on retry | Return 410 from SSE with a cached sequence 8. | The panel shows the existing expired state and clears capability, snapshot and candidates. |
| Visible revision boundary | Replay an approved empty snapshot, then a newer `sync_limited` snapshot with `entries: []` and positive `entryCount`. | Both can reconcile for the current pairing. In each case `visibleEntryId` is null. The fixture contains no actual Pi leaf ID. |

## Executable browser check proposal

After review and runtime release, use the app-only launch below. From the isolated same-origin fixture page, invoke this once in the page:

```js
const { runSessionReplayPanelCheck } = await import('/baobab/pi-baobab/functional-tests/SessionReplayPanelCheck.tsx');
return await runSessionReplayPanelCheck();
```

Use a visible fixture tab for the render checkpoint and a 30-second outer browser-call limit. The check uses a shared 20-second polling deadline, four scripted SSE responses, one simulated cancel failure, and a DOM button click on the mounted panel. Its zero-buffer SSE stream waits for the parser to request the next chunk before checking that stale identity, lower sequence, conflicting content, and early candidate frames left the store untouched. The fetch guard accepts only explicit method/path pairs at `http://localhost:3001` and never delegates. It remains installed through unmount so the one expected revoke is synthetic. The returned result requires four streams, one heartbeat, one cancel, one revoke, no unexpected requests, an empty unpaired store, a detached panel, and restored fetch. Close the isolated tab in the outer cleanup even if the check times out.

Older panel fixtures that expected `GET /sessions/snapshot` need to send their initial and reconnect snapshots as SSE `snapshot` frames and expect zero snapshot GETs from the panel. The executable check treats a snapshot GET as unexpected. The route and the direct API fixtures that assert its response remain available.

### Isolated launch and cleanup proposal

1. Use the bound `parallel/pi-session-recovery` worktree and compare the live HEAD, file hashes, and dirty paths to the release handoff. Verify the existing evidence root provides the reviewed `vite-dev-config-r2.mjs` (SHA-256 `A5D7C6DF9E5710E1F93A780B5E3487D2740E86A16182EDB079505B4A43A456A3`) and empty fixture `agent-ui/index.html` (SHA-256 `A87339099317C81B37DB3D2523DB7E88843A3FE6DC5F1FFBD68AC9806B7BE441`). Verify the built-in isolated renderer shares the app host via `about:blank` and close that probe. Check only TCP listener 5173 with the existing server-filtered CIM query. Require clear, and stop on a collision or unknown result.
2. Use the local `desktop-linux` context only after the safe context projection confirms the local Desktop endpoint. In native PowerShell define the following inputs. Require an empty exact-name container filter (`container ls --all --filter "name=^/${container}$" --format '{{.ID}}'`) and empty exact-name network filter (`network ls --filter "name=^${network}$" --format '{{.ID}}'`). Apply a 15-second outer bound per preflight call.

```powershell
$docker = 'C:/Program Files/Docker/Docker/resources/bin/docker.exe'
$worktree = 'C:/Users/Akash/.traycer/worktrees/akashskypatel__baobab/parallel-pi-session-recovery'
$evidence = 'C:/Users/Akash/.codex/evidence/AGENT_baobab-local-candidate-draft-ui-r2-18828a6'
$image = 'sha256:73db2c4858a81e861ade02d378053b04c599a132c3d5edd54af863c24db76d4c'
$container = 'baobab-session-replay-panel-check'
$network = 'baobab-session-replay-panel-check-net'
$label = 'org.baobab.task=session-replay-panel-check'
```

Inspect the pinned image with this literal gate. The prior released attempt stopped before creating resources because direct `.Config.Volumes` access reported `map has no entry for key "Volumes"`. Preserve that as an incomplete preflight with zero fixture cases. The new projection uses a keyed lookup and emits the image ID and one fixed class. Missing or null means no declaration. Only an empty object is otherwise valid. A nonempty map, a misleading empty list, or any other invalid value fails closed. No volume paths are emitted.

```powershell
$format = '{{.Id}}|{{ $v := json (index .Config "Volumes") }}{{ if eq $v "null" }}missing_or_null{{ else if eq $v "{}" }}empty{{ else }}nonempty_or_invalid{{ end }}'
$projected = @(& $docker --context desktop-linux image inspect $image --format $format)
$inspectExit = $LASTEXITCODE
if ($inspectExit -ne 0 -or $projected.Count -ne 1 -or
    $projected[0] -cnotin @("$image|missing_or_null", "$image|empty")) {
  throw 'image_or_volume_gate'
}
```

3. Create the exact internal network once. Record its full ID on success. Start only the app container with a 45-second outer bound. Record its full ID. Preserve the preflight checks and cleanup below if the start returns an uncertain result.

```powershell
& $docker --context desktop-linux network create --internal --label $label $network
& $docker --context desktop-linux run --detach --rm --pull never --name $container --label $label --network $network `
  --publish 127.0.0.1:5173:5173 --read-only --workdir /app `
  --tmpfs /tmp:size=256m,mode=1777 --tmpfs /app/node_modules/.vite-temp:size=16m,mode=1777 `
  --env npm_config_cache=/tmp/session-replay-npm --env npm_config_offline=true --env npm_config_update_notifier=false `
  --mount "type=bind,source=$worktree/src,target=/app/src,readonly" `
  --mount "type=bind,source=$worktree/package.json,target=/app/package.json,readonly" `
  --mount "type=bind,source=$worktree/tsconfig.json,target=/app/tsconfig.json,readonly" `
  --mount "type=bind,source=$worktree/tsconfig.app.json,target=/app/tsconfig.app.json,readonly" `
  --mount "type=bind,source=$worktree/vite.config.ts,target=/app/vite.config.original.ts,readonly" `
  --mount "type=bind,source=$worktree/pi-baobab/functional-tests,target=/app/pi-baobab/functional-tests,readonly" `
  --mount "type=bind,source=$evidence/vite-dev-config-r2.mjs,target=/app/vite.config.ts,readonly" `
  --mount "type=bind,source=$evidence/agent-ui/index.html,target=/app/agent-ui/index.html,readonly" `
  $image npm run dev
```

4. Require exact owner label, image ID, and runtime binding `127.0.0.1:5173` for the recorded container before opening a browser. Make a host fixture HTML request to `http://127.0.0.1:5173/baobab/agent-ui/index.html` with no proxy or redirects and a 2-second request timeout. Retry only this readiness request within a 15-second total window and a 20-second outer call. Require 200 and the exact `agent-ui-root` marker. Open the visible isolated fixture tab at that same URL, verify renderer host and URL, then call the module once. The app serves static HTML and Vite modules only. The checker creates its own React root, uses synthetic session data, and sends zero live API requests. Record fixed result fields and fail if any request count or restoration assertion fails.
5. In outer cleanup, close only the owned browser session. Inspect the exact task name and verify the container's full ID, label, and image before `container stop --time 5` by ID. If launch returned no ID, require the exact task name, matching label and image, and a single full ID from the preflight-proven empty name before stopping. The container uses `--rm`. Verify network ID/name/label and remove that exact network by ID. Check exact-name absence and 5173 clear again. Bound startup through cleanup to two minutes and stop on the first failed gate. There is no retry of the browser check or app start.

Preflight must include the live `package.json`, `vite.config.ts`, `tsconfig.json`, and `tsconfig.app.json` hashes in the handoff, all read-only mount sources, the blank fixture route, and the image dependencies already present under `/app/node_modules`. The exact image is the dependency provenance. No dependency restore is part of this run. The pinned Vite wrapper uses strict port 5173 and puts its cache on tmpfs. The HTML supplies the empty fixture document and the browser imports the checker from the same Vite origin. The checker uses the real Pi stream parser and an intercepted fetch for all Pi requests during the scenario.

Publication remains an independent gate. The earlier app-only setup with an internal network timed out at the host HTML request (`ui-attempt-r5-result.json`). The later R6 diagnostic verified image, labels, and running state, then timed out while querying the runtime port mapping. R7 found zero containers before inspect. These records are in the existing evidence root above. None established the runtime binding or served fixture route. Before the host request, require owned network ID/name/label, `Internal=true`, and the following selected inspection on the exact running app container. Compare the returned ID, name, image, task label, and the only runtime network name to the launch records. Require an exact `loopback;` final field. Reject empty/missing, mismatched, multiple, malformed, or timed-out results. This requires runtime evidence beyond the declared binding and start exit code. Close out owned resources on any failed gate.

```powershell
$runtimeFormat = '{{.Id}}|{{.Name}}|{{.Image}}|{{index .Config.Labels "org.baobab.task"}}|{{.State.Running}}|{{range $name, $details := .NetworkSettings.Networks}}{{$name}};{{end}}|{{range (index .NetworkSettings.Ports "5173/tcp")}}{{if and (eq .HostIp "127.0.0.1") (eq .HostPort "5173")}}loopback;{{else}}mismatch;{{end}}{{else}}absent;{{end}}'
& $docker --context desktop-linux container inspect --format $runtimeFormat $containerId
```

### Independent executable core replay check

`SessionReplayCoreCheck.mjs` loads the actual reconnect effect and snapshot comparator from the panel's TypeScript syntax tree, and loads the actual Zustand store after transpilation. It supplies a synthetic stream and React ref stand-ins. Six cases cover stale/conflicting/early replay and retired callbacks, equivalent replay and warning clearing, accepted versus rejected candidate updates, newer replay invalidation, revoke and replacement during replay, and expiration. TypeScript is used for transpilation without an app build. This check supplies callback and store evidence only. Rendered acceptance still requires the isolated browser fixture above.

Commit `22dc9c3` adds built-in synthetic retry coverage to `SessionReplayCoreCheck.mjs`: controlled transport failures exercise scheduled delays of 1, 2, 4, 8, 16, 30, and 30 seconds, and abort during the capped wait prevents another attempt. This establishes a 30-second delay cap and abort handling, not a finite retry budget or maximum attempt count. It is source coverage, not a live browser reconnect, SSE transport, Pi reconnect, or network result; the six-case run recorded above predates this addition, and no post-commit execution is claimed here.

After a separate release, verify the checker, panel, and store hashes from the handoff. Reuse the pinned image, the local context/image gates above, and an exact-name absence preflight for `baobab-session-replay-core-check`. Run once with a 15-second outer bound. This command has no published ports and requires no app server or network access.

```powershell
& $docker --context desktop-linux run --rm --pull never --network none --read-only --workdir /app `
  --name baobab-session-replay-core-check --label org.baobab.task=session-replay-core-check `
  --mount "type=bind,source=$worktree/src,target=/app/src,readonly" `
  --mount "type=bind,source=$worktree/pi-baobab/functional-tests,target=/app/pi-baobab/functional-tests,readonly" `
  --entrypoint node $image /app/pi-baobab/functional-tests/SessionReplayCoreCheck.mjs
```

Record exit and fixed case labels. Verify exact-name absence after exit. On timeout or uncertain exit, check only the exact name and require the full ID, matching label and image before any owned cleanup. Do not rerun or treat the result as an SSE parser, DOM, UI transport, or real Pi result.

### Offline strict typecheck proposal

After separate release, verify the reviewed worktree HEAD and file hashes, reuse the local Desktop context and image-volume gate above, and require the exact container name `baobab-session-replay-typecheck` to be absent. The pinned image supplies the existing compiler and dependencies. The worktree supplies `/app/src` (including `src/vite-env.d.ts`), the reviewed fixture, the app config, and the package manifest via read-only mounts. The temporary project extends the current app config and includes both app source and the fixture. Its relative imports resolve from `/app/pi-baobab/functional-tests` into `/app/src`, and package/declaration imports resolve via `/app/node_modules` with the app's `bundler` resolution. The temporary project also sits below `/app` so discovery of ambient `@types` reaches `/app/node_modules/@types`. The current app config and Vite config declare no alias mapping. This keeps `strict` and `noEmit` as configured and retains the app's `skipLibCheck` setting.

Before `tsc`, verify each external TS/TSX fixture included by the temporary project and its entry module exists at the declared container mount path; an omitted fixture mount is a setup failure, while diagnostics with the expected files present remain compiler findings to assess.

External TS/TSX fixtures are outside the app config's `include` unless added explicitly. For each fixture check, derive a task-only config on tmpfs that extends `tsconfig.app.json` and includes `src` plus that exact fixture; use the command pattern below. Keep the compiler exit and diagnostics as separate evidence from any bundle or browser result. Do not widen the shared app `include` or infer a typecheck pass from a successful build/browser run.

Use one `--network none` invocation with a 60-second outer bound. The compiler child has a 45-second timeout. The derived config lives only on the task's tmpfs. There is no published port or app launch.

```powershell
$compiler = @'
const fs = require('node:fs');
const { spawnSync } = require('node:child_process');
const project = '/app/.session-replay-typecheck/typecheck.json';
fs.writeFileSync(project, JSON.stringify({
  extends: '/app/tsconfig.app.json',
  include: ['/app/src', '/app/pi-baobab/functional-tests/SessionReplayPanelCheck.tsx']
}));
const result = spawnSync(process.execPath, ['/app/node_modules/typescript/bin/tsc', '--project', project, '--noEmit', '--pretty', 'false'],
  { cwd: '/app', stdio: 'inherit', timeout: 45000 });
if (result.error || result.signal || result.status === null) {
  console.error(result.error?.code === 'ETIMEDOUT' ? 'typecheck_timeout' : 'typecheck_launch_or_signal_failure');
  process.exitCode = 2;
} else {
  process.exitCode = result.status;
}
'@
& $docker --context desktop-linux run --rm --pull never --network none --read-only --workdir /app `
  --name baobab-session-replay-typecheck --label org.baobab.task=session-replay-typecheck `
  --tmpfs /app/.session-replay-typecheck:size=16m,mode=1777 `
  --mount "type=bind,source=$worktree/src,target=/app/src,readonly" `
  --mount "type=bind,source=$worktree/package.json,target=/app/package.json,readonly" `
  --mount "type=bind,source=$worktree/tsconfig.app.json,target=/app/tsconfig.app.json,readonly" `
  --mount "type=bind,source=$worktree/pi-baobab/functional-tests,target=/app/pi-baobab/functional-tests,readonly" `
  --entrypoint node $image -e $compiler
```

Preserve the compiler diagnostics and exit status. Verify exact-name absence after exit. On timeout or uncertain exit, use the exact name and verify full ID, image, and task label before scoped cleanup. A pass covers app-config source checking, including the TSX fixture. Rendered browser acceptance remains a separate gate.

Rendered panel follow-up: a static offline bundle loaded the actual `PiSessionPanel`, reconnect callback, and `usePiSessionStore` in an isolated browser. The R2 diagnostic copy changed only the failure report at `newer_idle_replay_warning`; on failure it would report fixed frame-drain, snapshot-sequence, connection, warning-class, unexpected-request-count, and remaining-time fields before cleanup. No assertion or transition was changed. The isolated R2 run passed `SessionReplayPanelCheck`; strict TSX-included no-emit typecheck and offline Vite bundle passed, and the isolated browser session, loopback shell, port, and output folder were cleaned up. The prior R1 `newer_idle_replay_warning` remains unexplained because R2 passed and therefore emitted no diagnostic snapshot. No live API, Pi process/session, provider, or model was used; fetch responses and SSE frames were synthetic. Receipt: `C:\Users\Akash\.codex\evidence\AGENT_baobab-session-replay-rendered-r2\rendered-attempt-r2-result.json`, SHA-256 `670F70BD71B1EBAF6DD868A5BF73BEFC0A89994D6FEFC3B948327B1B43DBF555`. This is supporting rendered fixture evidence only; no requirement status changes.

## Pi operation check

In a separate Pi session with interactive reasoning disabled, submit an ordinary turn using the approved local verification setup. Observe normal completion with the Baobab interface disconnected. Report this result separately from synthetic browser evidence.
