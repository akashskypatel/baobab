# FV-001 package-resource enable/disable/re-enable proposal

Status: docs-only proposal. No Pi command or filesystem setup was executed for this proposal.

## Claim and limits

This check targets FV-001: install the local Baobab package, disable and re-enable its extension resource through Pi's project-local configuration UI, and show the resource disappears and returns in a fresh Pi RPC process. It does not test API pairing, model execution, user/global settings, extension shutdown behavior in an already-running process, or other FV requirements.

Use Pi 1.6.1 only. Executable observed previously: `C:\Users\Akash\.bun\bin\pi.exe`, SHA-256 `D2AF3F9969D9ED23EB46E1FE78D959ECF3748E2CDE44D1E7AD66B4C403F1023F`. Frozen source: commit `568c15112827979b3eea92711c3c92fb08a85ed8`; Pi extension `pi-baobab/src/extension.ts` blob `2a83a4816ab95fb49808220740f424731aba51be`; package manifest `pi-baobab/package.json` blob `589b674f07752757ae91971883929ceb0b33ab8b`.

Pinned Pi 1.6.1 `package-manager-cli.js` says `config --local --approve` trusts project-local files for this command; `--approve` is command-scoped and must be passed for each config launch and every fresh RPC process. It is not permission to alter personal trust/settings or write a broad trust decision. Pi 1.6.1 docs state `pi config --local` edits project overrides in `.pi/settings.json`, and `get_commands` returns extension commands with `name`, `source: "extension"`, and `sourceInfo` including scope/origin/path. The config command is interactive. Use the actual Windows PowerShell 7 PTY supported by the tool: call `functions.exec_command` with `tty: true`, `cwd` set to the already-created temporary project, and command `& 'C:\Program Files\PowerShell\7\pwsh.exe' -NoProfile -NoExit`; interact in the returned terminal using `functions.write_stdin`. Do not redirect its standard input/output. In that PTY run:

```powershell
$env:PI_CODING_AGENT_DIR = '<task-root>\pi-config'
$env:PI_CODING_AGENT_SESSION_DIR = '<task-root>\pi-sessions'
Set-Location '<task-root>\project'
$PiExe = 'C:\Users\Akash\.bun\bin\pi.exe'
& $PiExe config --local --approve
```

The Pi path and all three data paths must be preflighted; the executable path/hash is pinned, and project/config/session paths must resolve under the task root. Select only the Baobab extension resource row; leave the sentinel row and all other settings unchanged. Record operator-observed selection and before/after settings hashes. The actual TUI label/key flow remains to be observed; do not automate guessed keystrokes. Each `config --local --approve` process has a 300-second bound; after the TUI exits, record its exit status and verify its exact process ID has exited. Close the PTY after the sequence and verify its owned shell exited.

## Isolated fixture

Main must approve a unique task root before preparation. Keep all user config, sessions, Pi home, and saved browser data outside this run. Proposed paths under that one root:

- `project/.pi/settings.json`: only project package declarations/resource enablement.
- `pi-config`: `PI_CODING_AGENT_DIR`.
- `pi-sessions`: `PI_CODING_AGENT_SESSION_DIR`.
- `sentinel-package`: a tiny local extension package registering exactly `/fv001-sentinel`; it makes unrelated-resource continuity observable.
- `synthetic-session.jsonl`: one valid synthetic session header, no user messages or secrets.
- `evidence`: fixed sanitized JSON/CSV and settings hashes only.

Set `PI_CODING_AGENT_DIR` and `PI_CODING_AGENT_SESSION_DIR` for every Pi child and the config TUI. Run no API, app, browser, model, or provider. Use `--offline --no-mcp --no-context-files` for the RPC probes; use only local package sources for installation. If local installation attempts network access, stop.

## Proposed sequence

1. Verify exact Pi executable SHA and `pi --version` equals `1.6.1`; verify the source commit and both Pi package pins above. Check the unique task root does not exist before creating it. Use a 15-second bound for version and Git queries.
2. Create the temporary project/config/session directories and synthetic session header. Create the small sentinel package inside the same root. Install both local packages into the project with Pi's local package install flow, equivalent to:

   ```powershell
   & $PiExe install (Join-Path $SourceRoot 'pi-baobab') --local --approve
   & $PiExe install $SentinelPackage --local --approve
   ```

   Bound each install to 30 seconds. Preserve the original project settings hash before the first install; never read or write global Pi settings.
3. Start a fresh RPC Pi child for each observation, from the temporary project and synthetic session, with isolated config/session environment and offline flags. Exact arguments after the Pi executable:

   ```text
   --mode rpc --approve --name AGENT_FV001_RESOURCE --session-dir <task-root>\pi-sessions --session <task-root>\synthetic-session.jsonl --offline --no-mcp --no-context-files
   ```

   Send one request record with a generated request ID, `{"id":"<request-id>","type":"get_commands"}`. Accept only a response whose `type` is `response`, `id` exactly matches, `command` is `get_commands`, `success` is true, and `data.commands` is an array. Before disable, require exactly one `name=baobab`, `source=extension`, `sourceInfo.scope=project`, `sourceInfo.origin=package`; compare `sourceInfo.path` after `Path.GetFullPath` normalization to the exact pinned `pi-baobab/src/extension.ts`. Require exactly one `fv001-sentinel` with extension/project/package provenance and its exact sentinel source path. Record only the matched command names/provenance fields and request/response IDs; discard raw RPC records and session text.
4. Close that RPC child and verify its exact PID has exited. Open `pi config --local --approve` in the same visible PowerShell 7 PTY. The `--approve` flag is a one-command trust decision for this disposable project only. Disable only the Baobab extension resource. Save a sanitized settings snapshot/hash and confirm the sentinel package/resource entry is unchanged.
5. Start a second fresh RPC child with the same isolated project/config/session and the same flags including `--approve`. Repeat correlated `get_commands`: require zero `baobab`, exactly one `fv001-sentinel` with identical provenance. No duplicate resource should appear.
6. Use the same visible TTY to re-enable the exact Baobab extension resource using `pi config --local --approve`. Save the settings snapshot/hash. Start a third fresh RPC child with the same flags including `--approve`; require exactly one Baobab command with the same normalized project/package path/source and exactly one unchanged sentinel. This proves fresh-start discovery after persisted project-local enablement.
7. Require no API, app, browser, model, external network, user data, or user settings were used. Stop at the first mismatch, timeout, or ownership uncertainty. Do not retry a failed phase.

## Evidence and cleanup

The result should contain the frozen source/Pi pins, unique task root, Pi version and binary SHA, exact `get_commands` counts and approved provenance fields for each phase, settings hashes, per-child PID/exit confirmation, phase timestamps and pass/fail status. Preserve the sanitized receipt outside the temporary root at a unique `C:\Users\Akash\.codex\evidence\AGENT_fv001-resource-lifecycle-<guid>` path. Require the destination absent before creation; save only a fixed JSON receipt and a minimal allowlisted settings projection proving Baobab resource state and unchanged sentinel state. Do not retain raw RPC, session JSONL, settings contents, user configuration, or terminal capture.

The executor owns the one generated root and the Pi children it starts. Before setup, require the exact generated root and external evidence destination absent. Bound each install child to 30 seconds, each RPC start/request/stop to 15 seconds, each `pi config --local --approve` TTY interaction to 300 seconds, and the full scenario to 8 minutes. Record each child PID, executable path, process start time, and exit; kill only a still-running child after confirming all three identity fields. In `finally`, confirm all owned children exited, verify the root's resolved path is exactly the generated path under the task-owned temporary parent and neither it nor descendants contain reparse points, save/verify the sanitized external receipt, then remove only that root. If any process or path ownership is uncertain, retain the exact path and report it. Do not sweep `%TEMP%` or touch `.pi/settings.json` outside the generated project.

## Command and RPC skeleton (future approved run)

The executor must run from the frozen source snapshot. This block is a sequence outline; dynamic request IDs and generated task-root paths are recorded in the sanitized receipt. Run each `pi config --local --approve` command in the already-open PTY described above, and wait for operator confirmation before continuing:

```powershell
$PiExe = 'C:\Users\Akash\.bun\bin\pi.exe'
$TaskRoot = Join-Path 'C:\Users\Akash\.traycer\epics\0887bc7c-c427-4510-a2c6-c04aa784edb2\scratch' ('fv001-resource-' + [guid]::NewGuid().ToString('N'))
if (Test-Path -LiteralPath $TaskRoot) { throw 'task_root_collision' }
New-Item -ItemType Directory -Path $TaskRoot | Out-Null
$Project = Join-Path $TaskRoot 'project'
$PiConfig = Join-Path $TaskRoot 'pi-config'
$PiSessions = Join-Path $TaskRoot 'pi-sessions'
New-Item -ItemType Directory -Path $Project,$PiConfig,$PiSessions | Out-Null
$env:PI_CODING_AGENT_DIR = $PiConfig
$env:PI_CODING_AGENT_SESSION_DIR = $PiSessions
Set-Location $Project
& $PiExe install (Join-Path $SourceRoot 'pi-baobab') --local --approve
& $PiExe install $SentinelPackage --local --approve
& $PiExe config --local --approve
```

For each fresh observation process, append these arguments to the pinned `$PiExe` using `ProcessStartInfo.ArgumentList`; redirect RPC stdin/stdout only for the noninteractive RPC child, never for the config TUI:

```text
--mode rpc --approve --name AGENT_FV001_RESOURCE --session-dir <PiSessions> --session <SyntheticSession> --offline --no-mcp --no-context-files
```

Send `{"id":"<fresh-guid>","type":"get_commands"}` and accept only the matching response ID. Close that exact Pi child, confirm it exited, then inspect the project-local settings hash and proceed to the next TTY config action. This check does not invoke `/baobab pair`, start an API, send session text, or request model inference.

## Shared owners

Session/extension owner confirms package identity and source pins; Pi interface owner confirms local config TUI semantics and valid RPC child invocation; Main reviews the exact TTY operation and cleanup before scheduling. This is separate from the earlier API/Pi session-boundary run and is not a live-session, FV-002, or model check.
