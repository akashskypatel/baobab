# FV-001 package lifecycle and normal Pi operation assessment

Read-only assessment at mainline `1ca16149`; scoped source paths compared against this pin. No runtime or test was run.

## Existing evidence and claim boundaries

| Claim | Evidence | Limit |
|---|---|---|
| Package install/load | SRS §21.2 PI-001 and §21.4 “Pi extension install and session boundary”; `pi-baobab/functional-tests/PiSessionBoundary.ps1`; receipt `C:\Users\Akash\.codex\evidence\AGENT_pi-session-boundary-95a49317c8dd4b089e560998dfcecf79\result.txt`. Mainline historical runner blob `efc5d47ddb9e7400ff16405288f3acd37a40e8ea`. | Actual Pi 1.6.1 CLI installed local package and loaded extension. Bounded synthetic pairing/API protocol also ran. PI-001 install support verified; FV-001 overall partial. Receipt does not embed runner blob. |
| `/baobab disable` in session-boundary runner | Same §21.4 receipt. Script invokes disable after browser revoke; later it invokes disable after a code-cancelled approved pair. | Invocations are evidenced, but neither proves effect on an active pairing because revocation/code cancellation already invalidated that capability. It does not disable the Pi package resource. |
| Active session-sync disable | SRS §21.4 SyntheticStreamingOnly attempt 1; `PiCandidateBoundary.ps1:Test-SyntheticCandidateSetDisable`; outer receipt `C:\Users\Akash\.codex\evidence\AGENT_baobab-synthetic-streaming-faae0b7f3cb240879c84484b4d4d567a\result.json`, SHA-256 `33AFADB882D3B6DC225843A0D94D40465148E31B699D8DE6DE768290BFC96AAA`; inner receipt `C:\Users\Akash\.codex\evidence\AGENT_pi-candidate-2433b91192d84dfcacfcbe8a2b4ee308\result.json`, SHA-256 `E53D4C9496E59C73B1E530A2F256A7130C119EA43991CFA53582D1528F122C72`. | Actual Pi 1.6.1 with synthetic loopback provider. Generation 9 disabled an active set, aborted its request, and kept queued branch from starting; authenticated snapshot after disable returned 401. No model server or inference. This is bounded session-sync disable evidence, not package lifecycle evidence. |
| Package resource enable/disable/re-enable | No run receipt. Installed SDK package is `@earendil-works/pi-coding-agent` 1.6.1. Its `docs/packages.md` documents `pi config --local` as project-level enable/disable for discovered resources. Interactive confirmed selector dispatch uses `setProjectResourceOverride` to `setProjectPackageOverride`, retaining package declaration while toggling Baobab extension `./src/extension.ts`. | Mechanism is documented and owner-reviewed; actual TUI/save/restart and command discovery changes are unrun. `pi remove` is package removal and is not the desired resource toggle. |
| Normal Pi operation / FV-002 | SRS FV-002; reviewed PiSessionBoundary and SyntheticStreamingOnly receipts use synthetic sessions/providers and no normal model inference. | No receipt proves a normal unpaired Pi turn or real model response with reasoning control disabled. FV-002 remains unverified. |

## Source pins and runner reconciliation

Mainline `1ca16149`; `pi-baobab/src/extension.ts` blob `2a83a4816ab95fb49808220740f424731aba51be`; package blob `589b674f07752757ae91971883929ceb0b33ab8b`; `pi-baobab/docs/INTERFACE.md` blob `5bf3a9782d6503bd319595db05badbcb925aee6e`. Runner at historical comparison source `1ca16149` is `efc5d47ddb9e7400ff16405288f3acd37a40e8ea`; current reviewed target at `f3ad5c80` is `366ae33b325f4b4747cbee6ef1ba39f88a83dc5d`. Read-only diff shows changes to phase/failure reporting, teardown/cleanup handling and evidence publishing; scenario assertions are retained. SRS §21.4 does not pin runner blob, so exact receipt-to-runner byte reproducibility is unknown. Extension source registers `/baobab`; its `disable` handler calls `stopPair`. Pi event hooks gate Baobab session sync on `activePair`; this is inspection, not FV-002 execution evidence.

## Bounded next action and prerequisites

### FV-001 package resource toggle candidate (unrun)

Interactive approved the expected checks: before toggle and after re-enable/restart, RPC `get_commands` lists command `baobab`, source `extension`, with the matching project-local package source. After disabling only the Baobab resource and restarting, the command is absent. No duplicate discovery occurs; a sentinel unrelated setting/resource survives; temporary project cleanup succeeds. Pi SDK docs say `pi config --local` controls project resource overrides. Exact TUI row/save and launch still need Pi/Interactive review.

Keep package source and runtime project separate. Package source pin: `C:\Users\Akash\.traycer\worktrees\akashskypatel__baobab\srs-assurance-luna\pi-baobab`. Test project/config/session must be under a distinct task-owned temporary root. Documented install command shape from that temporary project CWD:

```powershell
& 'C:\Users\Akash\.bun\bin\pi.exe' install 'C:\Users\Akash\.traycer\worktrees\akashskypatel__baobab\srs-assurance-luna\pi-baobab' --local --approve
```

This command is illustrative and unrun. `--local` writes package declaration under current working directory, so never run from repository root. Interactive owns exact isolated temp-root setup and TUI selection/save; Main schedules. Existing `PiSessionBoundary.ps1` is only a runner candidate after its assertions are adapted: its current `/baobab disable` checks session sync, not project resource selection.

### FV-002 normal Pi operation candidate (separate, unrun)

A normal-response/inference claim requires a real approved model/provider and exact configuration/source evidence; synthetic provider supports protocol only. A narrower no-pair/no-sync observation cannot close FV-002. Runtime/Qualification approval is required. SRS §25 leaves model/GGUF readiness unresolved, so no exact model path is cleared. No production/private prompt.

**Owners/trigger:** Pi owner and Interactive approve package resource steps; Runtime/Qualification nominate and authorize FV-002 model/provider; Main schedules bounded resource use. If exact TUI automation is unavailable, preserve manual steps and not-run disposition. No command execution, model call, shared-resource request, or SRS status change was made.
