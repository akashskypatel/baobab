# Pi session interface

## Status and scope

This document describes the supported Pi extension, local pairing flow, session data, and local service interface.

The extension sends one approved Pi session to the local Baobab application. The Baobab panel is read only. It does not add Pi messages to Baobab's saved conversation tree or send commands to Pi.

This foundation uses local, single-owner pairing. It does not implement Feature 37, account identity, multi-user authentication, or a `userId` claim. Possession of the one-time Pi code authorizes the browser capability for the exact Pi session. This does not verify multi-user requirements.

## Components

| Component | Responsibility |
|---|---|
| `pi-baobab/src/extension.ts` | Register Pi commands for pairing, status, candidate generation, cancellation, and disable. Read the active visible branch. Register a temporary local provider only for an explicit candidate command. |
| `server/src/routes/piSessions.ts` | Register, approve, authorize, expire, revoke, and stream one local session pair. Keep pairing records, token hashes, snapshots, candidate state, and subscribers in memory. |
| `src/api/piSessions.ts` | Claim a code and use scoped capabilities in authorization headers. Read snapshots, candidate events, and fetch-based server-sent events (SSE). |
| `src/store/usePiSessionStore.ts` | Keep capabilities, the current snapshot, the current candidate set, and branch output in memory only. Reject events from another pair, source, set, branch, epoch, or sequence. |
| `src/components/pi/PiSessionPanel.tsx` | Show consent, the read-only snapshot, and branch states. Renew the browser lease, reconnect, cancel one branch, stop all branches, and revoke. |
| `src/components/layout/MainLayout.tsx` and `src/components/layout/Sidebar.tsx` | Make the panel available from the landing page without creating a Baobab conversation. |

## Install and start

From the Baobab repository root, install the extension in the local Pi project:

```powershell
$RepoRoot = (Get-Location).Path
$PiExe = Join-Path $env:USERPROFILE '.bun\bin\pi.exe'
if (-not (Test-Path -LiteralPath $PiExe)) { throw 'Set $PiExe to the installed Pi executable.' }
& $PiExe install (Join-Path $RepoRoot 'pi-baobab') --local --approve
```

Pi writes the package entry to the repository's `.pi/settings.json`. This command does not change the user's global Pi configuration. Start Baobab's API and app from the repository root:

```powershell
docker compose up -d --build api app
docker compose ps
```

The app is available at `http://localhost:5173/baobab/`. The API binds to `127.0.0.1:3001`; the app binds to `127.0.0.1:5173`. The API stores its normal application data in the Compose volume. Start Pi from the same repository root so it loads the project-local extension:

```powershell
Set-Location $RepoRoot
& $PiExe
```

In Pi, run `/baobab pair` and confirm the Pi dialog. In Baobab, open **Pair Pi session** from the sidebar, enter the code, review the sharing scope, check the consent box, and select **Approve and connect**. Use `/baobab status` to inspect pairing state and `/baobab disable` to stop synchronization. `/baobab status`, `/baobab capture-context`, and `/baobab disable` take no arguments; extra text produces a usage warning without performing their command-specific actions. Closing the panel revokes the pairing and clears its local view.

The panel is read only. It does not control Pi reasoning or run Pi tools. Opening it does not create a Baobab conversation or send a model request. The owner must give fresh consent after a Pi session change. A server restart clears the in-memory pair state.

The existing Fastify server registers the routes under `/api/pi`. Docker publishes port 3001 on `127.0.0.1`. The server listens on `0.0.0.0` inside its container. This binding does not expose the API on other host interfaces.

## Pairing and consent

1. The owner runs `/baobab pair` in an interactive Pi client. The extension creates a 128-bit random code and shows it in a Pi confirmation dialog.
2. After the owner confirms the dialog, Pi sends pairing identifiers and hashes of the code and bridge token to `POST /pairings`. It sends no session text.
3. The owner enters the code in the Baobab panel. Before submission, the panel explains the sharing scope and requires an explicit consent checkbox.
4. The browser sends the code and consent version to `POST /pairings/claim`. The server consumes the code once and returns a 256-bit browser capability. The capability applies only to this pair.
5. Pi observes approval through its authenticated status request. It starts the bridge heartbeat immediately, including when pairing starts after `session_start`. It sends the first snapshot only after approval.

The browser receives no Pi session text before step 4. Opening the panel or starting pairing does not transfer a preview. Anonymous callers cannot list pairs, read a snapshot, or open an event stream. Pair approval requires the one-time code and the panel's explicit consent action. Host and Origin checks are defense in depth. They are not authentication.

The panel asks to share visible user and assistant text from the active branch and future turns from this Pi session. It excludes system messages, tool calls and results, attachments, non-text content, and provider metadata. It does not filter paths, credentials, or secrets written in user or assistant text. Structural filtering cannot remove those values from text.

## Credentials and local boundary

The pairing code contains 128 random bits and expires after five minutes. The server accepts it once. The Pi bridge token and browser capability each contain 256 random bits. The server stores token hashes in process memory. The browser keeps its capability in the in-memory Zustand store. No pairing code or capability is placed in a URL, cookie, local storage, IndexedDB, or another durable browser store.

Fastify redacts request bodies and Authorization headers from request logs. The server does not persist pair records or snapshots. A server restart clears them. The API is intended for the local application. It is not a network service or a multi-user authentication system.

## Transport

Pi sends HTTP POST requests to `http://127.0.0.1:3001/api/pi`. The browser uses POST for code claim and lease renewal. It uses authenticated GET requests for a snapshot and an SSE stream. The browser uses `fetch` for SSE because the native `EventSource` interface cannot set the Authorization header.

Every capability is sent in an Authorization header. Pairing codes are sent in a POST body. The server checks the Host header and the CORS allowlist as additional local-boundary controls. No secret appears in a URL.

| Request | Authorization | Purpose |
|---|---|---|
| `POST /pairings` | None; metadata and hashes only | Register one pending pair from Pi. |
| `POST /pairings/claim` | One-time code in body and explicit consent version | Consume the code and issue a browser capability. |
| `POST /pairings/cancel` | One-time code in body | Cancel a pending pair or revoke an approved pair. It leaves a bounded tombstone if registration is in flight. It does not return session data. |
| `POST /pairings/cancel-registration` | Pi bridge capability | Cancel the Pi registration attempt or revoke it if the server already accepted it. The server rejects late registration replays. |
| `GET /pairings/status` | Pi bridge capability | Let Pi observe pending or approved state. |
| `POST /sessions/heartbeat` | Pi bridge capability | Renew the Pi lease for the exact pair, session, and epoch. |
| `POST /sessions/client-heartbeat` | Browser capability | Renew the browser lease. |
| `POST /sessions/snapshot` | Pi bridge capability | Replace the current full snapshot. |
| `GET /sessions/snapshot` | Browser capability | Read the current snapshot. A new pair can return no snapshot yet. |
| `GET /sessions/stream` | Browser capability | Receive snapshots, candidate events, and revocation over SSE. |
| `POST /sessions/candidates/events` | Pi bridge capability | Start, stream, and finish a branch in the exact current candidate set. |
| `POST /sessions/candidates/status` | Pi bridge capability | Read set and branch states so Pi can observe branch or whole-set cancellation. |
| `POST /sessions/candidates/cancel` | Browser capability | Cancel one branch or stop the whole set. Limited to 12 requests per minute per peer. |
| `POST /sessions/revoke` | Pi bridge or browser capability | Revoke the pair and clear its snapshot and subscribers. |

All routes reject an unsupported Host. Browser requests also pass the configured CORS policy. These checks do not replace the bearer capability. Routes that expose session content require an active browser capability. Routes that change or submit Pi session state require the exact Pi bridge capability.

## Session data and ordering

Each snapshot contains protocol version, pairing ID, bridge ID, Pi session ID, pair epoch, sequence number, state, visible entry count, and entries. An entry contains a stable Pi entry ID, parent ID, role, and text. A snapshot contains the active branch only.

Snapshots are full replacements. The sequence number increases for every submitted snapshot. The server accepts only a sequence greater than the last accepted sequence. The panel reconnects through SSE and marks itself connected only after reconciling a snapshot for the active pairing, bridge, session, and epoch. A newer full snapshot replaces the cache. An equal-sequence replay can reconcile without replacing the cache when its state, count, and ordered visible entries match. Older, conflicting, and unrelated snapshots cannot open the per-stream candidate replay gate. The standalone snapshot GET remains available.

Accepted replay clears an obsolete transport warning and shows the sync-limit notice when applicable. A rejected candidate update preserves the current candidate warning. Retired stream callbacks cannot affect a replacement pairing. The offline callback/store check passed six scenarios across four synthetic streams. The offline strict app-config typecheck passed with the TSX fixture included and `skipLibCheck` retained. Rendered synthetic intercepted reconnect and local pairing-retirement fixtures later passed; live Pi/backend reconnect, real lease-expiry timing, server revocation, and full FV-003 remain unverified. See [SRS §23.1](SRS.md#231-foundation) for evidence and limits.

The extension uses Pi's `SessionManager.getSessionId()` and `getBranch()` methods. It reads finalized message entries. It does not read session-file paths, working-directory metadata, system prompts, tool events, provider settings, or credentials. It includes only user and assistant text parts. Non-text parts are omitted.

`/tree` changes the active branch but keeps the same Pi session ID. The extension sends a replacement snapshot for the selected branch. `/new`, `/resume`, `/fork`, and `/clone` start or select a different session. Pi emits its switch/fork lifecycle events and shuts down the old extension runtime. The extension revokes the old pair. The new session requires a new pairing and new consent. Pi shutdown and extension reload also revoke the pair.

## Expiry, bounds, and recovery

| Resource or lease | Limit |
|---|---:|
| Pending pair lifetime | 5 minutes |
| Active browser capability lifetime | 15 minutes |
| Pi and browser lease lifetime | 90 seconds |
| Pi and browser heartbeat interval | 30 seconds |
| Server expiry sweep | 10 seconds |
| Pending and active pair records | 8 total |
| Registration-cancellation tombstones | 32 per credential map, retained for 5 minutes |
| Pair registration requests | 5 per minute per peer |
| Code claim attempts | 5 per minute per peer |
| Snapshot entries | 200 |
| Complete UTF-8 encoded snapshot, including JSON structure | 512 KiB |
| Pi queued snapshots | 64 events and 1 MiB |
| Browser SSE subscribers | 1 per pair |
| Slow SSE subscriber buffer | 1 MiB |

The extension replaces a snapshot with a `sync_limited` state only when the complete UTF-8 encoded JSON snapshot exceeds 512 KiB or the active branch exceeds 200 visible entries. It sends no partial entry list. There is no separate per-entry byte limit. The 1 MiB queue can hold at least one valid maximum-size snapshot. Queue overflow drops queued copies and requests a fresh full snapshot after a successful heartbeat. A rejected or expired capability stops synchronization.

SSE preserves the CORS headers that Fastify approved for the browser Origin. A false return from `ServerResponse.write()` signals normal backpressure. It does not close the stream. The server closes a slow subscriber only when its queued bytes would exceed 1 MiB.

The browser reconnects with backoff while its capability remains valid. The panel marks a disconnected snapshot as stale. It clears the local snapshot when the owner revokes or the capability expires. Closing the panel or unmounting it clears its in-memory capability and snapshot, stops the browser heartbeat immediately, and makes a revoke request with a three-second timeout. Claim, snapshot, heartbeat, and code-cancel requests use finite timeouts. Revoke errors do not restore local state. A pending claim is aborted on close or unmount. A late claim response is revoked and does not restore panel state. Reloading the page also discards the in-memory capability. The owner must pair again. A server restart clears all pair state. Pi then stops the old pair when its next authorized request fails. Disable clears the local queue before it sends revocation. The server removes the pair and rejects requests with its old token and epoch.

Ordinary Pi behavior does not depend on Baobab. When no pair exists, the extension registers its commands but does not register the candidate provider or contact llama-server. If the API is unavailable, Pi continues to operate and the extension reports the connection problem. The panel cannot run Pi tools or modify Pi state.

The panel opens from the Baobab sidebar, including on the landing page. Opening it does not create a conversation or send a model request. It occupies the right-hand detail column. The main conversation stays interactive in the remaining width. Closing it cancels a submitted code if a claim is pending. It revokes the active pair and clears the local view.

## Local candidate sets

Run this command only in an approved, connected Pi pair while Pi is idle:

~~~text
/baobab candidate http://127.0.0.1:9931 google/gemma-2b 32
/baobab candidate http://127.0.0.1:9931 google/gemma-2b 32 --branches 2
~~~

The first command keeps the single-candidate default. The optional --branches 2 creates one set with two candidate branches. The URL is the local server root, the model ID must match the single model in /v1/models, and the token value is a requested output limit for each branch. Each value is 1–128. The set may request at most 256 output tokens total. This is a requested limit. It is not a count of tokens that the model actually generated.

Pi captures one copy of the current visible snapshot at set creation. Both branches use that same snapshot, base entry, and snapshot sequence. Pi does not reread or change the source before it starts Branch 2. The context is visible user and assistant text plus the fixed candidate instruction. Structural filtering omits system and tool metadata. It cannot remove paths, credentials, or secrets that appear in visible text. The local model may repeat those values. This slice does not preserve full Pi context and does not complete PI-004.

Pi checks the exact local model, reads the server context from /props, applies the server template, and tokenizes the rendered prompt. The prompt must fit the reported context with the requested output limit. Each route uses a three-second timeout. If any required route fails, Pi sends no completion request. Pi uses the public modelRegistry.streamSimple() API with no tools and a loopback-only, no-redirect fetch. Pi registers the temporary provider only after an explicit candidate command. It does not replace another provider, change the active Pi model, or persist the provider catalog. Cleanup uses the registered provider configuration identity so a normal catalog refresh does not retain an unowned provider. A model listing does not prove context serialization, tool, continuation, or restoration support.

### Branch and set controls

The panel shows each branch separately. Cancel branch N cancels only that branch. If another branch is queued, Pi starts it after the active provider request has stopped and cleanup has finished. Cancelling a queued branch removes only that branch. If cancellation races with Pi's queued-branch start request, Pi rechecks set status and keeps the completed sibling unchanged.

In Pi, /baobab cancel stops the whole candidate set when a nonterminal set is active. The panel action Stop all candidates has the same behavior. The active branch stops, every queued branch becomes cancelled, and no later request starts. When unpaired or paired without a candidate set, Pi reports “There is no active candidate set to stop.” without fetching or changing provider registration. If all branches are already terminal, the command waits for any existing completion before showing the same notice. Candidate text remains in memory until the original 240-second set deadline or an earlier source/session/pair invalidation. The server clears text on the next 10-second sweep or the first status, event, or stream request after that deadline. It then publishes terminal branch records with an output-expired marker. Revoke, disable, or pair expiry also clears the set.

Revocation, disable, a Pi session or source-branch change, and a normal Pi turn invalidate the whole set. They cancel all active and queued branches, clear all candidate text, and reject late events. A new source or session requires a new set from its current approved snapshot.

### Identity, replay, and limits

A set is bound to the exact pair, bridge, session, epoch, base entry, and snapshot sequence. It also has a random setId and a pair-scoped increasing setGeneration. Each branch has a distinct branchId and its own branchSequence. Branch 2 events do not advance or retire Branch 1. Pi merges status and POST acknowledgments by branch sequence; counters only advance, and old responses cannot clear a cancellation or terminal state. The store rejects events whose set or source identity is retired and events with older branch sequences. A same-sequence event can be accepted only as a replay with the same branch state and remains subject to the other store guards. The store never restores a terminal branch from a delayed event. A higher set generation retires the prior set; generation gaps are valid.

| Limit | Per branch | Per set |
|---|---:|---:|
| Branch count | — | 1–2 |
| Active provider requests | — | 1 |
| Queued branches | — | 1 |
| Duration | 120 seconds | 240 seconds from set creation; queue and setup time count |
| Retained candidate text | 64 KiB UTF-8 | 128 KiB UTF-8 across branches |
| Events | 1,024 including start and terminal events | 2,048 total |
| Delta size | 8 KiB UTF-8 | — |
| Requested output tokens | 1–128 | 256 maximum total |
| Rendered prompt | 512 KiB UTF-8 | The one captured source snapshot is retained once |
| Output retention | — | Candidate text clears on the first 10-second sweep or relevant request after the original set deadline; the deadline does not restart after Branch 1 |

A branch timeout reports branch_timeout and can allow its sibling to proceed. A set timeout reports set_timeout, stops the active branch, cancels queued branches, and clears text at the set deadline. Branch states remain visible after text expires. Source or session change clears the set earlier. UTF-8 byte counts apply to generated text. These aggregate limits bound retained output and event processing. They do not estimate actual model token usage.

### Local candidate-output draft

The panel offers one local draft slot for a completed, non-expired branch only. Opening it rechecks the exact pair, bridge, session, epoch, set/generation, base entry, snapshot sequence, branch, and original source text against the current idle snapshot. The original candidate output stays read-only; the draft copy is separate. A second branch cannot take the slot until the current copy is discarded.

The editor measures UTF-8 bytes with a 65,536-byte limit. An over-limit change is rejected without truncation. Blank or unchanged text cannot be kept. Accepted text is not trimmed or normalized. A kept draft can be reopened with Edit draft or discarded.

The store subscription synchronously clears localCandidateDraftRef.current on the first source or idle-snapshot mismatch and schedules a React view-state update; no synchronous visible render or paint is claimed. Render and action handlers independently recheck current identity; returning from A to an invalid state and back to A cannot restore or use the old copy. Source/set/pair replacement, expiry, revoke, or panel close/unmount also clears it. The copy is component memory only; it does not extend server output retention, persist, call an API/provider, update Pi, or continue generation.

This component source passed the scoped R5 checker, strict app noEmit TSC with skipLibCheck, and offline Vite bundle. The checker uses in-memory doubles; the draft React UI was not rendered or browser-interacted. The four-state manual-edit canvas is an illustrative mockup, not a screenshot or observed product UI.

Errors use fixed codes: endpoint_unavailable, model_unavailable, context_limit, capability_unavailable, provider_error, output_limit, request_timeout, branch_timeout, set_timeout, stale_session, and user_cancelled. Error codes do not contain prompt text, candidate output, or raw server messages.

The existing server permits one active set per pair. It permits six branch starts and 180 status requests per minute per local peer. Browser branch-cancel and stop-all requests share the 12-per-minute cancellation limit. Terminal tombstones retain retired set IDs for up to five minutes.

One bounded F16 request in an earlier runner attempt completed one generation with one output token after discovery, context, template, and tokenization checks. That full runner attempt later failed a separate rate-limit assertion. This does not establish general endpoint compatibility, Gemma prompt parity, model quality, or full FV-002 acceptance. Real llama.cpp cancellation remains unverified.

The sequential candidate-set implementation has bounded synthetic API/Pi and product-client evidence in R23/R24; full section 23.2 remains open. The panel-local candidate-output draft is implemented in the component and passed the R5 extracted-source checker, strict app noEmit TSC with skipLibCheck, and one offline Vite 6.4.6 bundle. Five subsequent rendered-fixture attempts and a separate viewport-only diagnostic yielded zero accepted draft UI cases; causes remain unknown where the records say so. Responsive 390px and 1280px layout checks remain NOT RUN. The synthetic checker uses in-memory responses and does not establish live API/Pi/model behavior. See SRS section 21.4; requirement counts remain unchanged.

## Functional verification plan

Use installed Pi 1.6.1 and a temporary project, configuration directory, session directory, and Baobab data directory. Do not use the user's Pi configuration, session files, database, saved browser storage, or model credentials. Do not start model inference. A synthetic session file is test data only; actual Pi must load it and emit the real extension events.

### Isolated setup

1. Create an isolated data directory and temporary Compose override. Use this PowerShell block from the repository root:

```powershell
$testRoot = Join-Path $env:TEMP ('baobab-pi-functional-' + [guid]::NewGuid().ToString('N'))
$data = Join-Path $testRoot 'baobab-data'
$composeOverride = Join-Path $testRoot 'compose.override.yml'
$composeProject = 'baobab-pi-functional-' + [guid]::NewGuid().ToString('N')
New-Item -ItemType Directory -Force -Path $data | Out-Null
$env:BAOBAB_TEST_DATA = $data
@'
services:
  api:
    volumes:
      - type: bind
        source: ${BAOBAB_TEST_DATA}
        target: /data
'@ | Set-Content -LiteralPath $composeOverride -Encoding utf8
$images = @(docker compose --project-name $composeProject -f docker-compose.yml -f $composeOverride config --images)
if ($LASTEXITCODE -ne 0) { throw 'Compose could not resolve the test configuration.' }
$missingImages = [System.Collections.Generic.List[string]]::new()
foreach ($image in $images) {
  docker image inspect $image --format '{{.Id}}' | Out-Null
  if ($LASTEXITCODE -ne 0) { $missingImages.Add($image) | Out-Null }
}
if ($missingImages.Count -gt 0) {
  docker compose --project-name $composeProject -f docker-compose.yml -f $composeOverride build api app
  if ($LASTEXITCODE -ne 0) { throw 'The isolated app/API image build failed.' }
}
docker compose --project-name $composeProject -f docker-compose.yml -f $composeOverride up --pull never --no-build --detach api app
if ($LASTEXITCODE -ne 0) { throw 'The isolated Baobab test project did not start.' }
```

The override replaces the API's `/data` mount with the temporary directory. Use the same `--project-name $composeProject` for every Compose command. Use `config --images` to derive the image tags for this project, then pass each tag to `docker image inspect`. `docker image inspect` does not take a Compose project option. The build command uses the same project name and override files. The `--no-build` option prevents an implicit build during startup. Both API port 3001 and app port 5173 bind to host loopback. The API data mount uses the temporary `$data` directory.

2. Run the shared API/Pi checks from the repository root:

```powershell
& 'C:\Program Files\PowerShell\7\pwsh.exe' -NoProfile -File .\pi-baobab\functional-tests\PiSessionBoundary.ps1
```

The script creates a temporary Pi project, configuration, sessions, and synthetic JSONL fixtures. It installs the extension only in that temporary project. It starts installed Pi 1.6.1 in offline RPC mode without a model. It sends actual Pi RPC dialog responses and synthetic-only consent for the test data. It exercises the actual Pi extension, actual Fastify routes, one-time approval races, cancellation tombstones and replay, content filtering, SSE CORS, large UTF-8 snapshots, limits, revocation, and session switching. The script keeps pairing codes and bearer values in process memory and does not print or write them to files. It tags the Pi process as `AGENT_BaobabSection23_1`, records before/after process inventories and owned PIDs, and terminates only processes it starts. It removes its resolved temporary root only after a passing run. It preserves failed fixtures and sanitized diagnostics in the external evidence directory. The script does not test the React panel.

3. Open `http://localhost:5173` in the built-in Traycer browser. Use the sidebar Pi action from the landing page. Check the consent copy, code field, connected state, close/revoke behavior, stale state, reconnect, and clearing after expiry. These panel checks are operator-driven. The PowerShell functional runner does not automate browser interaction.

4. After the checks finish, stop only the test Compose project and remove only its generated temporary directory:

```powershell
docker compose --project-name $composeProject -f docker-compose.yml -f $composeOverride down --volumes
Remove-Item -LiteralPath $testRoot -Recurse -Force
```

Use the temporary project, Pi configuration, session, and API data directories shown above. Do not use user Pi settings, sessions, databases, saved browser storage, or model credentials. Do not run model inference in this foundation check. Pi must load the synthetic session file and produce the actual extension events.

### Shared functional checks

| Scenario | Action | Required observation |
|---|---|---|
| FV-001: startup | Start Pi without pairing and use normal session navigation. | Pi starts and remains usable. No session text reaches Baobab. |
| FV-002: model operation | Do not run in this foundation check. | Remains unverified until a compatible model is configured and real inference runs. |
| FV-003: session synchronization | Pair a synthetic session with explicit consent. | The panel receives only visible user/assistant text from the active branch. Pi and browser states identify the same session. |
| FV-042: control and recovery | Disable pairing, disconnect/reconnect the browser, stop/restart the API, then pair again. | Disable clears the view and server state. Reconnect uses a current snapshot only. Restart loses volatile state. A new code and consent restore sync. |
| Denied browser | Request snapshot and SSE without Authorization; use a wrong, expired, and already-used code. | Content routes return 401. Claim returns no capability. No Pi text reaches the caller. |
| Approval race | Submit the same valid code twice at the same time. | Exactly one claim returns a capability. The other claim fails. The code cannot be replayed. |
| No pre-consent content | Register a pair and inspect browser state and server events before code claim. | No snapshot or Pi entry text is returned or streamed. |
| Pair after startup | Start Pi first, then run `/baobab pair` and approve in Baobab. | Pi begins its heartbeat after approval and the first authorized snapshot arrives. |
| Branch switch | Use `/tree` to select another branch in the same session. | The pair remains active. A greater sequence replaces the displayed branch. |
| Session switch | Use `/new`, `/resume`, `/fork`, and `/clone` in separate checks. | The old pair stops and its snapshot clears. The new session sends no text before a fresh code and consent. |
| Snapshot and SSE byte bounds | Send synthetic ASCII and non-ASCII text whose complete serialized snapshots are below, at, and above 512 KiB. Include an in-limit snapshot larger than 16 KiB. | UTF-8 byte size determines the same result at the Pi, server, and browser. The in-limit large snapshot arrives over SSE. An over-limit snapshot has no partial entry list. Queue overflow does not relabel a valid snapshot as too large. |
| Entry-count bound | Use synthetic active branches with 200 and 201 visible entries. | The 200-entry branch syncs if its complete JSON is within 512 KiB. The 201-entry branch returns `sync_limited` with no partial entry list. |
| Pair cancellation | Cancel the Pi confirmation, disable pairing during confirmation or registration, and switch Pi sessions while registration is pending. | No canceled or stale attempt becomes active. Any registration that completed during cancellation is revoked after the request settles. |
| Claim cancellation | Close the panel while claim is pending and send the code to the cancellation endpoint. Repeat after a claim completes but before the capability is stored. | Cancellation removes either the pending or approved pair. The late claim cannot restore local state or send session text. |
| Panel close and pending claim | Close the panel during claim and close it after an active pair. | A late claim cannot restore store state. Closing an active panel immediately clears the capability and snapshot and stops browser heartbeat before bounded remote revoke. |
| Lease and revoke | Stop browser heartbeat, stop Pi heartbeat, revoke from each client, and wait past lease expiry. | Expired or revoked capabilities fail. The server removes the snapshot and closes SSE. Old requests cannot restore the pair. |

### Execution boundary

The PowerShell runner automates Pi and API checks with installed Pi 1.6.1. It does not automate the React panel. Use the built-in Traycer browser with an isolated profile for panel checks. Use temporary Pi settings, sessions, and API data. Do not use production data or real model credentials. The candidate runner performs bounded local model inference. The separate browser/store check uses synthetic state and does not call the model. A synthetic session file is test data only; actual Pi must load it and invoke the extension. Session tree navigation, fork/clone, browser transport reconnect without fresh pairing, and lease-expiry timing need separate checks. One bounded request does not verify full FV-002.

Use isolated Pi settings, sessions, browser storage, and API data for functional checks. Do not use production data or real model credentials. The synthetic session file is test data only; actual Pi must load it and invoke the extension. Full FV-002 requires real model operation.
### Current verification summary — 2026-11-30

- The API and app TypeScript builds passed. The Pi extension strict source-only typecheck passed against installed Pi 1.6.1 declarations with `--skipLibCheck`; the full dependency declaration check still reports errors inside installed dependency declarations.
- The installed Pi 1.6.1 session-boundary runner passed its covered synthetic-data checks. Four full candidate attempts failed overall. Attempt 4 completed one approved F16 generation. The llama-server log records 47 prompt-evaluation tokens and 1 output token. The runner then checked `text` on a live terminal SSE event, which does not carry cumulative branch text. Safe event metadata shows 32 Branch 2 streaming events, then completed sequence 34. The terminal-text assertion is invalid. This does not establish empty product output. The fixture abort assertion and later full-runner scenarios did not run. The runner now buffers sibling events during Branch 1 cancellation, collects Branch 2 streamed deltas from the queued raw `branchSequence`, and requires each next value to be exactly one greater. The reviewed `SyntheticStreamingOnly` mode passed one bounded no-model API/Pi/fixture run. It covered selected branch cancellation, sibling completion, failure, timeout, whole-set stop, endpoint rejection, redirects, disable, and revoke cases. It did not test the multi-branch browser UI, F16/model behavior, or full section 23.2 acceptance.
- Controls-only attempts 1 through 4 failed overall. Attempt 5 passed the bounded API/Pi controls through final revoke, including status/ack monotonicity, queued cancellation and replay, the 410 retired-set rejection, budgets, rate limits, provider collision cleanup, disable, and revoke. No model server or inference ran. Candidate attempt 3 completed one F16 generation with one output token before a later HTTP 429 assertion failure. The separate API-only lifecycle check passed only its bounded read-cancel, revoke, and denied-snapshot checks.
- See SRS section 21.4 for chronological evidence and failures. Current bounded evidence includes a passing ControlsOnly synthetic API/Pi run, a passing no-model SyntheticStreamingOnly run, direct store assertions, and a focused client parser-consumer check. Their scopes differ: the store check is not UI or wire-parser evidence; the parser consumer used intercepted fetches and did not contact the API/server or exercise product UI.
- R23 passed the actual Branch 1 Cancel action and Branch 2 completion/output retention. The store alone observed sibling streaming; DOM and cell polling did not. R24-r2 passed actual Stop all with both branches cancelled, one active provider request aborted, and no queued request, then actual Revoke with snapshot/candidate state cleared and connection state revoked. R24 Branch 1 streaming was observed in the UI; this is not evidence of sibling streaming. These runs do not establish real llama.cpp cancellation, full Pi context, PI-004, complete FV-002, or full section 23.2 acceptance. Requirement counts remain unchanged.
- Attempt 7 (2026-11-30) passed one bounded cached Pi 1.6.1 direct Bun-entry scripted RPC fixture run with two synthetic scenarios. The supported fixture had a 7-message/6-block structure. The scripted deny and allow responses were matched; the allow returned the expected fixed success notice reporting 7 messages/6 blocks. Matching counts are structural only and do not establish exact captured text or provenance; the unsupported-image fixture discarded the whole capture. Fixture counters ended at 12 local requests (2 each on the six pairing/status/heartbeat/snapshot/cancel/revoke routes), rejected/unexpected 0, firstFailure null; snapshotCount 2 is pairing snapshot POSTs, not accepted capture payload snapshots. All 8 owned Job children exited naturally with code 0, family count 0, no cleanup/evidence errors, and the temporary root was removed. v5c A/B/C passed 7-source AST, 5-file static-global, and 13-case/181-assertion in-memory checks. Evidence: attempt-7 run result SHA-256 `C6CE4522AE830B13D9DAB706F2E591FE1AD5EF22BC079BEFE948123D7ED7C771`, outcome record SHA-256 `9822C1663386E68A32707680C1D5CD62774B38A6F8559CDDB33671C13020A1FF`, command SHA-256, recomputed from the saved invocation literal, `E4DF87E02BA365245BAE3E3F50FEF9E3578BFED43890C0B4368958F282CD1FD7`. This does not establish a visible human dialog, denied zero-accessor calls, exact text/provenance/final wire, model availability/auth/inference, full context, or full PI-004/FV-002.

- Local draft validation: R5 checker 24 cases/317 assertions across 15 pure-helper test cases, 4 static-wiring test cases, 3 actual-handler test cases exercising four actual handler functions, and 2 actual store-subscriber test cases with in-memory doubles (not React UI); strict app noEmit TSC passed with skipLibCheck; offline Vite 6.4.6 bundle transformed 2,500 modules in 5.91 seconds with three dynamic-import warnings and one chunk-over-500-KiB warning. The draft UI was not rendered; dependency-lock drift remains open. Evidence records and limits are in SRS section 21.4.
## Section 23.2 candidate-set functional checks

Use installed Pi 1.6.1, temporary Pi configuration/session data, and a fresh loopback-only API/app project with a temporary DATA_DIR. Do not use production data, credentials, or the original mismatching GGUF. Use the accepted converted F16 file and generic template only for the separate model completion check. Do not add dependencies, engines, weights, or training work.

### Acceptance boundary and current coverage

The committed multi-branch implementation and runner define the target acceptance boundary. Bounded compiler, synthetic runner, store, parser-consumer, R23, and R24 evidence remains separated by scope. The local candidate-output draft is an additional component-local source change: R5 passed 24 cases/317 assertions: 15 pure-helper test cases, 4 static-wiring test cases, 3 actual-handler test cases exercising four actual handler functions, and 2 actual store-subscriber test cases with in-memory doubles; strict app noEmit TSC passed with skipLibCheck; and one Vite 6.4.6 bundle passed offline. These do not verify the rendered draft UI, Pi/API/model integration, full FV-002, or full section 23.2. Full acceptance remains incomplete and counts are unchanged.

### Current source implementation: bounded synthetic validation only
The current source implementation for `/baobab capture-context` adds explicit one-use consent for the full public session projection plus access to Pi `getAllTools()`. That getter materializes all configured definitions and source metadata, including inactive, hidden, deferred, and codemode tools, before Baobab reads configured names and filters by `getActiveTools()`. Only bounded active name/description/exposure/schema/prompt-guideline fields are normalized and serialized into the result. Pi materializes sourceInfo and inactive definitions in command memory as part of the consented getAllTools() call; those fields and callable functions are excluded from the serialized result. Arbitrary text is not generically redacted. The projection codec preserves native `branchSummary` and `compactionSummary` roles and its previous provenance. The combined command-local result is discarded after fixed counts/status. The v3 inventory source passed 363 synthetic assertions and strict two-file source-only tsc with `--skipLibCheck`; the earlier 201-assertion result applies only to the projection-only revision. The current v4 source-only change additionally reads public `ctx.getSystemPrompt()` after consent and the identity/idle check, stores that current-effective prompt separately from stored projection system messages, and labels provider-prompt coverage `unknown`; the accessor string is distinct from stored system messages and is not treated as the final provider prompt. The prompt-inclusive v4 source passed 418 synthetic assertions and strict two-file source-only tsc with --skipLibCheck; the prompt fixture is synthetic and no live Pi accessor/session or provider request was exercised.
The prior check used in-memory Pi API/session/UI stubs and intercepted loopback fetches; it did not exercise a real Pi session or visible confirm dialog. The consent dialog itself remains visually unobserved. Live Pi capture, complete applicable context, exact provider tool declarations/transforms/final prompt payload, endpoint identity, generation readiness, persistence, and writeback remain unverified. The prompt accessor returns the SDK current-effective prompt string, not proof of the final provider request. No model transmission or generation path consumes this capture. Consent v1 and candidate/cancel behavior are unchanged. This is not PI-004 completion.



### Shared runner scope

The runner uses actual Pi 1.6.1 commands and API routes with synthetic branch text. Its loopback fixture provides deterministic provider failure, cancellation, whole-set stop, and timeout behavior. The runner also keeps one separate bounded F16 completion scenario. It records safe candidate state, branch index, set generation, branch sequence, enumerated warnings, and cleanup records. It does not record pairing codes, bearer capabilities, RPC IDs, prompt text, output text, or raw notification text.

The full runner checks:

- Both branches use the same pair, session, epoch, base entry, and snapshot sequence. One F16 candidate completion uses the existing approved model and generic template; it checks one request path only.
- A synthetic Branch 1 cancellation followed by Branch 2 completion. It observes the provider request abort before natural completion.
- A synthetic Branch 1 provider failure followed by Branch 2 completion.
- A queued-branch cancellation after its sibling completes. The set keeps the completed sibling and rejects the cancelled branch start.
- A deterministic source-state race probe applies a delayed status response after a newer POST acknowledgment, then applies a delayed acknowledgment after branch cancellation and terminal status. It checks monotonic sequences/counters and sticky cancellation/terminal state through the same exported merge helpers used by the extension.
- Pi /baobab cancel while one branch is active and one is queued. It verifies that the queued provider request never starts.
- Disable the paired Pi session while a branch is active and its sibling is queued. Verify the active transport aborts, queued work does not start, and the old browser capability cannot read the snapshot. Controls-only API scenarios also cover source-snapshot replacement and revoke.
- Branch and set timeout behavior with a held synthetic stream. Branch 1 must report branch_timeout and allow its sibling to start. The set deadline must later report set_timeout and stop all work.
- A set-wide timeout or aggregate failure must make every branch terminal before the set enters its error state. The runner checks both branch records and expired text through the active SSE stream. The store scenario applies an active-plus-queued set-timeout sequence and rejects delayed replay without reconnect.
- Unavailable endpoint, model-discovery/template/completion redirect rejection, no tool calls, no Pi writeback, provider ownership across refresh/replacement, rejected duplicate commands, and an unchanged Pi session file and snapshot.
- Cleanup barriers and authenticated SSE replay after terminal states.

The controls-only runner checks set and branch identity, queued-branch cancellation both during a sibling and after sibling completion, active-plus-queued error terminal publication, stop-all cancellation, delayed set/branch replay rejection, source snapshot replacement and output clearing, revoke, 256 requested-token validation, 128 KiB aggregate output, 1,024 per-branch events, and 2,048 total events. The same Pi runner source includes the deterministic status/ack race probe. These checks use no llama-server and load no model. They preserve production limits and assert the intended rate-limit rejection.

### Container compiler commands and functional commands

The API and app development images were prepared in a unique Compose project. The actual API and app compiler commands ran sequentially in temporary containers. Both returned exit code zero. The Pi source-only check also returned exit code zero against installed Pi declarations. These compiler results do not verify runtime behavior or section 23.2 acceptance. The exact logs, exits, and cleanup record are in SRS section 21.4.

Ensure the API and app development images exist. The app dev image installs dependencies and copies source. The API dev image also creates `/data`. Neither image build runs `npm run build`. Use the isolated project and temporary override created in the setup steps above. Do not pull images. If an image is missing, use the approved existing-project Docker build setup.

~~~powershell
docker compose --project-name $composeProject -f docker-compose.yml -f $composeOverride build api
if ($LASTEXITCODE -ne 0) { throw 'The API build failed.' }
docker compose --project-name $composeProject -f docker-compose.yml -f $composeOverride build app
if ($LASTEXITCODE -ne 0) { throw 'The app build failed.' }
~~~

Run the actual API TypeScript build inside the isolated API container. Then run the app TypeScript and Vite build inside the isolated app container. Each command must finish with exit code 0 before the next command starts. These commands do not use host Node or npm:

~~~powershell
docker compose --project-name $composeProject -f docker-compose.yml -f $composeOverride run --rm --no-deps --pull never -T api npm run build
if ($LASTEXITCODE -ne 0) { throw 'The API TypeScript build failed.' }
docker compose --project-name $composeProject -f docker-compose.yml -f $composeOverride run --rm --no-deps --pull never -T app npm run build
if ($LASTEXITCODE -ne 0) { throw 'The app TypeScript/Vite build failed.' }
~~~

Typecheck the Pi extension against the installed Pi declarations with the existing app-image compiler. This command does not pull, use the network, write to the image, or install packages:

~~~powershell
$repoRoot = (Get-Location).Path
$piModules = Join-Path $env:USERPROFILE 'node_modules'
$appImage = 'baobab-pi-23-2-build-agent-20261126-app:latest'
docker run --rm --pull=never --network=none --read-only --mount "type=bind,source=$repoRoot\pi-baobab,target=/workspace/pi-baobab,readonly" --mount "type=bind,source=$piModules,target=/node_modules,readonly" --workdir /app $appImage /app/node_modules/.bin/tsc --noEmit --strict --target ES2022 --module NodeNext --moduleResolution NodeNext --resolveJsonModule --skipLibCheck --types node --typeRoots /node_modules/@types /workspace/pi-baobab/src/extension.ts
~~~

After the reviewed isolated API/app is healthy, run either the controls-only synthetic runner or the full bounded F16 runner:

~~~powershell
& 'C:\Program Files\PowerShell\7\pwsh.exe' -NoProfile -File .\pi-baobab\functional-tests\PiCandidateBoundary.ps1 -ControlsOnly
~~~

ControlsOnly attempt 4 ran on runner SHA-256 `1D6FC222FBE899D80D808BE291ECA58347F92A76ECDE96C034BAE11B2E73CB8D` and failed because the terminal-set tombstone returned HTTP 410 `candidate_set_retired` while the assertion expected 409. Attempt 5 ran the corrected assertion and passed the bounded ControlsOnly scenarios through final revoke. It used the existing API image, temporary API data, actual Pi 1.6.1, and synthetic state. It did not start the app or a model server. Section 21.4 records its exact scenarios, logs, and cleanup. These results do not verify full multi-branch panel behavior, model behavior, real llama.cpp cancellation, or full section 23.2 acceptance.

~~~powershell
& 'C:\Program Files\PowerShell\7\pwsh.exe' -NoProfile -File .\pi-baobab\functional-tests\PiCandidateBoundary.ps1 -LlamaServerPath 'D:\llama.cpp\llama-server.exe' -ModelPath 'C:\Users\Akash\.codex\evidence\AGENT_gemma-2b-f16.gguf' -ChatTemplatePath 'C:\Users\Akash\.codex\evidence\AGENT_pi-baobab-gemma2b-base-text_REVIEW.jinja'
~~~

The full runner uses CPU-only llama-server with one slot, context 512, at most 32 requested output tokens per branch, and a 15-minute overall deadline. It verifies the approved F16 SHA-256 865C522D53F5E84C0A79B39789F43E829023F3D6DEA9D92F5DAD7451CBAC7E5A and generic template SHA-256 AD5F8CB5867ACAB6983E73AA1E4CB14272D43ECF81F8B69B32A2483FEA15C05B. It does not use the original mismatching GGUF. A short completion does not establish quality, native Gemma prompt parity, or full FV-002.

### Synthetic browser-store check source

Use this separate in-memory check with the Pi session panel closed in the built-in isolated browser. It makes no API or model request. It checks sibling event ordering, branch cancellation, stale branch replay, retired-set replay, whole-set stop, and cleanup. Return only the fixed booleans.

~~~javascript
async () => {
  const { usePiSessionStore } = await import('/baobab/src/store/usePiSessionStore.ts');
  const store = usePiSessionStore;
  const claim = {
    capability: 'a'.repeat(64),
    expiresAt: Date.now() + 60000,
    pairingId: 'synthetic-pair',
    bridgeId: 'synthetic-bridge',
    sessionId: 'synthetic-session',
    pairEpoch: 'synthetic-epoch',
    scope: 'visible-branch-and-turn-text',
  };
  const common = {
    type: 'candidate',
    pairingId: claim.pairingId,
    bridgeId: claim.bridgeId,
    sessionId: claim.sessionId,
    pairEpoch: claim.pairEpoch,
    baseEntryId: 'base-entry',
    snapshotSequence: 7,
    branchCount: 2,
    setState: 'active',
    setStopRequested: false,
    outputExpired: false,
    modelId: 'synthetic-model',
    requestedTokensPerBranch: 16,
    requestedTokensTotal: 32,
  };
  const event = (setId, setGeneration, branchId, branchIndex, branchSequence, state, extra = {}) => ({
    ...common, setId, setGeneration, branchId, branchIndex, branchSequence, state,
    cancelRequested: false, ...extra,
  });
  let result;
  try {
    store.getState().setPairing(claim);
    store.getState().setSnapshot({
      protocolVersion: 1,
      pairingId: claim.pairingId,
      bridgeId: claim.bridgeId,
      sessionId: claim.sessionId,
      pairEpoch: claim.pairEpoch,
      sequence: 7,
      state: 'idle',
      entryCount: 1,
      entries: [{ id: 'base-entry', parentId: null, role: 'user', text: 'Synthetic visible text.' }],
    });
    store.getState().setCandidateEvent(event('set-one', 1, 'branch-one', 0, 0, 'pending'));
    store.getState().setCandidateEvent(event('set-one', 1, 'branch-two', 1, 0, 'queued'));
    store.getState().setCandidateEvent(event('set-one', 1, 'branch-one', 0, 1, 'streaming', { delta: 'kept' }));
    store.getState().setCandidateEvent(event('set-one', 1, 'branch-one', 0, 2, 'streaming', { cancelRequested: true }));
    store.getState().setCandidateEvent(event('set-one', 1, 'branch-one', 0, 3, 'cancelled', { errorCode: 'user_cancelled' }));
    store.getState().setCandidateEvent(event('set-one', 1, 'branch-two', 1, 1, 'pending'));
    store.getState().setCandidateEvent(event('set-one', 1, 'branch-two', 1, 2, 'streaming', { delta: 'sibling' }));
    store.getState().setCandidateEvent(event('set-one', 1, 'branch-two', 1, 3, 'completed'));
    store.getState().setCandidateEvent(event('set-one', 1, 'branch-one', 0, 4, 'streaming', { replay: true, text: 'late' }));
    const cancelledSet = store.getState().candidateSet;
    const branchIsolation = cancelledSet?.branches[0]?.state === 'cancelled' &&
      cancelledSet.branches[0].text === 'kept' &&
      cancelledSet.branches[1]?.state === 'completed' &&
      cancelledSet.branches[1].text === 'sibling';
    const staleBranchReplayIgnored = cancelledSet?.branches[0]?.state === 'cancelled' &&
      cancelledSet.branches[0].text === 'kept';
    store.getState().setCandidateEvent(event('set-two', 3, 'branch-three', 0, 0, 'pending'));
    store.getState().setCandidateEvent(event('set-two', 3, 'branch-four', 1, 0, 'queued'));
    store.getState().setCandidateEvent(event('set-two', 3, 'branch-three', 0, 1, 'streaming', { delta: 'temporary' }));
    store.getState().setCandidateEvent(event('set-two', 3, 'branch-three', 0, 2, 'streaming', {
      setState: 'stopping', setStopRequested: true, cancelRequested: true,
    }));
    store.getState().setCandidateEvent(event('set-two', 3, 'branch-four', 1, 1, 'cancelled', {
      setState: 'stopping', setStopRequested: true, errorCode: 'user_cancelled',
    }));
    store.getState().setCandidateEvent(event('set-two', 3, 'branch-three', 0, 3, 'cancelled', {
      setState: 'stopped', setStopRequested: true, errorCode: 'user_cancelled',
    }));
    store.getState().setCandidateEvent(event('set-two', 3, 'branch-three', 0, 3, 'cancelled', {
      setState: 'stopped', setStopRequested: true, outputExpired: true, replay: true, text: '', errorCode: 'user_cancelled',
    }));
    store.getState().setCandidateEvent(event('set-two', 3, 'branch-four', 1, 1, 'cancelled', {
      setState: 'stopped', setStopRequested: true, outputExpired: true, replay: true, text: '', errorCode: 'user_cancelled',
    }));
    const stoppedSet = store.getState().candidateSet;
    store.getState().setCandidateEvent(event('set-three', 4, 'branch-five', 0, 0, 'pending'));
    store.getState().setCandidateEvent(event('set-three', 4, 'branch-six', 1, 0, 'queued'));
    store.getState().setCandidateEvent(event('set-three', 4, 'branch-five', 0, 1, 'streaming', { delta: 'timed output' }));
    store.getState().setCandidateEvent(event('set-three', 4, 'branch-five', 0, 2, 'error', {
      setState: 'stopping', setStopRequested: true, errorCode: 'set_timeout',
    }));
    store.getState().setCandidateEvent(event('set-three', 4, 'branch-six', 1, 1, 'cancelled', {
      setState: 'error', setStopRequested: true, errorCode: 'set_timeout',
    }));
    store.getState().setCandidateEvent(event('set-three', 4, 'branch-five', 0, 2, 'error', {
      setState: 'error', setStopRequested: true, outputExpired: true, replay: true, text: '', errorCode: 'set_timeout',
    }));
    store.getState().setCandidateEvent(event('set-three', 4, 'branch-six', 1, 1, 'cancelled', {
      setState: 'error', setStopRequested: true, outputExpired: true, replay: true, text: '', errorCode: 'set_timeout',
    }));
    store.getState().setCandidateEvent(event('set-one', 1, 'branch-two', 1, 4, 'streaming', {
      replay: true, text: 'retired',
    }));
    const finalSet = store.getState().candidateSet;
    result = {
      branchIsolation,
      staleBranchReplayIgnored,
      queuedCancelled: stoppedSet?.branches[1]?.state === 'cancelled',
      retiredSetIgnored: finalSet?.setId === 'set-three' && finalSet.generation === 4,
      wholeSetStopped: stoppedSet?.setState === 'stopped' && stoppedSet.stopRequested,
      timeoutBranchesTerminal: finalSet?.setState === 'error' &&
        finalSet.branches.every((branch) => branch.state === 'error' || branch.state === 'cancelled'),
      expiredTextCleared: finalSet?.outputExpired === true && finalSet.branches.every((branch) => branch.text === ''),
    };
    if (!result.branchIsolation || !result.staleBranchReplayIgnored || !result.queuedCancelled || !result.retiredSetIgnored || !result.wholeSetStopped || !result.timeoutBranchesTerminal || !result.expiredTextCleared) {
      throw new Error('Synthetic candidate-set store check failed.');
    }
  } finally {
    store.getState().clearPairing();
  }
  return { ...result, cleared: store.getState().candidateSet === null && store.getState().capability === null };
}
~~~

The direct synthetic store check passed for its covered store assertions. ControlsOnly and SyntheticStreamingOnly passed their bounded synthetic scopes; the parser-consumer check passed intercepted events without contacting the API/server or exercising product UI. R23 passed Branch 1 cancellation and Branch 2 completion/output retention, with sibling streaming observed by the store subscription only. R24-r2 passed actual Stop all and Revoke with both branches cancelled, one active provider request aborted, no queued-branch request, and cleared snapshot/candidate state. R24 Branch 1 streaming was visible; this does not establish sibling streaming. These results are bounded evidence, not full section 23.2/FV-002, real-model cancellation, or full-context acceptance. See SRS section 21.4 for detailed chronology and source applicability.


## Bounded multi-branch verification status

The R23 synthetic flow verified actual Branch 1 cancellation and Branch 2 completion with output retained; Branch 2 streaming was observed by the store subscription only. The DOM sampler and cell poll did not observe it, so visible sibling streaming remains unverified. The R24-r2 synthetic flow separately verified actual Stop all (both branches cancelled, one active provider request aborted, no queued request) and actual Revoke (snapshot markers, candidate cards, and capability cleared; the connection state became revoked). R24 Branch 1 streaming was visible in its own trace; this does not establish sibling streaming. Neither flow verifies real llama.cpp cancellation, full Pi context, PI-004, complete FV-002, or the full section 23.2 acceptance boundary. Historical failures and the R22-r2 unknown-notification result remain in SRS section 21.4.

Review focus and per-branch rejection are implemented for completed, non-expired candidate branches. The panel-local candidate-output draft uses one in-memory slot per panel, separate from the immutable original. Only a current completed branch with a matching idle snapshot can start or render its copy; handlers recheck source identity before edit, keep, and discard. The useLayoutEffect store subscription synchronously clears the local ref and schedules a React view-state update on the first nonmatching state; no synchronous visible render or paint is claimed. Render and action guards recheck current identity, and A→invalid→A cannot restore or use an old copy. UTF-8 input above 65,536 bytes is rejected, not truncated; blank/unchanged text cannot be kept; accepted text is not trimmed or normalized. Source/snapshot/set/pair change, expiry, revoke, and panel close/unmount clear it. It does not persist, extend server output retention, call a provider/API, update Pi, or continue generation. R5 checker/TSC and the offline Vite bundle passed their bounded scopes, but no React-rendered draft UI was observed; checker coverage uses in-memory doubles. RSN-014 remains incomplete because the draft is not used in inference. RSN-022 requires the original model output to remain separate from user modifications. This implementation keeps one panel-local draft copy separate from the read-only original. Persistence and out-of-panel edit records are not implemented. RSN-022 remains Not assessed in the requirement tracker; this local implementation provides partial evidence only. Section 21.4 contains exact evidence and limits.

If the active pairing belongs to another Pi session, `/baobab status` displays a warning and shows the last requested origin and model as unknown. The pairing stays active. Running the command from the paired session can show the last requested target again. That target describes a request and does not verify which runtime is serving it.

The extension `/baobab status` notification provides a read-only capability report from the Pi extension. The package version is `0.1.0` and the declared Pi peer range is `^1.6.1`. Capability report format v1 and adapter interface revision v1 are separate, and the report embeds no source commit. Last requested origin/model are request metadata only, while actual endpoint/server/model identity and engine support remain UNKNOWN. When no request target is available for the pairing, the report says `UNKNOWN (No request target available for this pairing)`. Adapter exposure is source-derived: streamed output is EXPOSED, the separate RSN-007 partial-generation stop/checkpoint operation is NOT EXPOSED, and cancellation is ABORT SIGNAL ONLY. Target metadata is scoped to the active pair/session/epoch/interface and invalidated when that target changes. The report performs no RPC, store mutation, probe, provider request, inference, Pi writeback, tool action, or operation gate; existing Cancel, Stop all, and local abort-signal behavior remains unchanged. A focused formatter/status-handler check and strict source-only extension typecheck passed; lifecycle reset/epoch/stop checks were static source assertions, not runtime hook tests. The separate pure context codec passed its synthetic checker and source-only typecheck before an EOF-only whitespace normalization; the final source hash is A40FFAA1C15C95E4DBE52E47575160763A531453762084A33325D025E95D3CFF, and no check was rerun after that byte-only formatting change. The typecheck used `--skipLibCheck`, so installed dependency declarations were not independently checked. No Pi/backend/model runtime or engine capability was verified. The “Candidate capability status report” row in [SRS §21.4](SRS.md#214-verification-execution-records) records the focused check and source-only typecheck against the historical source pins.

The pure `src/context-envelope.ts` codec accepts caller-normalized records only. It is not wired to a Pi session, extension hook, API route, or generation path. It checks caller-supplied recipient/scope bindings and emits only bounded explicit records; coverage remains caller-asserted and target readiness is not established. The focused 48-assertion synthetic check and strict source-only typecheck do not verify SDK capture, consent authenticity, active endpoint identity, provider-final payload, PI-004 completeness, continuation, or writeback. Existing visible-text consent and candidate wire behavior are unchanged. Recognized credential-key aliases in nested JSON are refused; arbitrary text is not scanned for secrets.

The proposed conversation scope boundary is described in `src/types/scopeBinding.examples.md`. Its pure resolver consumes a caller-supplied catalog revision and policy eligibility for a conversation resource. It is not connected to persistence, UI, live authorization, or training.

[ToolDecision v1](DESIGN-CONSTRAINTS.md#tool-decisions-and-receipts) evaluates a request against independently trusted current permission facts and a matching human approval where required. Its outcomes are `deny`, `allow` for an authorized read, and `allow-after-consumption` for a state-changing action. The store-neutral executor binds the decision before any port call, reserves a durable intent, requires confirmed one-time consumption before advancing to dispatch eligibility, and records dispatch only after callback acknowledgment. Startup now creates or validates the versioned receipt schema before Fastify setup; receipt creation and validation roll back together on failure, while earlier legacy initialization remains outside that transaction. The isolated receipt and initialization fixtures and strict source-only TypeScript check passed in their bounded scopes, as recorded in SRS §21.4. Shared connection settings are preserved; receipt writes still require WAL or DELETE and FULL or EXTRA synchrony. Trusted producer adapters, authoritative live consumption, Pi/OS enforcement, and executor integration remain outstanding. A dispatched receipt records possible submission, not successful completion or an external effect.

[CapabilityReport v1](LLAMA_CAPABILITIES.md) defines a pure evaluator for one llama.cpp operation against a caller-supplied, trusted runtime binding. Support and evidence apply to that operation, endpoint identity, and loaded model digest. The focused synthetic check passed as recorded in SRS §21.4. Live RuntimeIdentity production and status and dispatch integration remain pending.
