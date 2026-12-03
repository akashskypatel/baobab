# Unsloth host supervisor assessment

**Status:** This source and retained-evidence review included read-only inspection of Windows Firewall ActiveStore policy and ACL metadata. No firewall rules, permissions, or other system policy changed. The supervisor is a candidate design with no launch approval. No trainer or model ran, no model or cache contents were read, and no network probe or GPU allocation occurred. Main owns host allocation. Learning owns the training payload and output contract.

## Existing r2 evidence

The inspected runner is `C:\Users\Akash\.codex\evidence\AGENT_unsloth-runtime-runner-r2_REVIEW.ps1`, SHA-256 `621D086F4A46FE37483FA7D26783008AF78ABBA69FD8C8A25DB2EBE63BE1DDC2`. Its import probe is `AGENT_unsloth-runtime-probe_REVIEW.py`, SHA-256 `DE4A0D6A5BBB2B4F1DE2CEC029C61DE9AA67B91D7DE3B0ECD683F3061AD73E19`.

The r2 status reports exit 0 in 28.4 seconds, `imports_ok`, Python PID 14940 exited, children exited, and the unique cache root was removed. The probe reports Python 3.13.17, Unsloth/Unsloth Zoo 2026.11.12, Torch 2.13.0+cu130, CUDA 13.0, and two visible devices (RTX 4090 and RTX 3080). It warns that CUDA indices may not match `nvidia-smi` ordering. Its scope excludes model load, trainer creation, training, generation, and download; it reports `probe_direct_network_calls: false`.

| Receipt | SHA-256 |
|---|---|
| `AGENT_unsloth-runtime-import-20261126-r2_preflight.json` | `55A0FAC7B50DDD58CCF70BB05DE0FE50B3ABBFCD3FED077618E5BA7834E50532` |
| `AGENT_unsloth-runtime-import-20261126-r2_operation-start.json` | `FC06A3772DCACA893D10618A7F774EF14A620BCACA24C11A05E30B3B6B1AD28E` |
| `AGENT_unsloth-runtime-import-20261126-r2_status.json` | `A99DD188481ABBFFDCBD4727F32E0CCAE77F140CB51E3FBEADED790E9B6422C7` |
| `AGENT_unsloth-runtime-import-20261126-r2_cache-cleanup.json` | `7FFCB8A9E0389B862398466BBCE4C474251D0AC43F9D43C18A5A03862255DC66` |
| `AGENT_unsloth-runtime-import-20261126-r2_stdout.json` | `E118FE9F5B118A92A3F29E3DE510057CFA4E34D06F806810797751813F5D8A39` |
| `AGENT_unsloth-runtime-import-20261126-r2_stderr.txt` | `06C286D0C6975C5A60CD05D26A17E9B15EC4D9FD5FC968812FC420DD40D8A4E9` |
| `AGENT_unsloth-runtime-import-20261126-r2_process-before.csv` | `2B13E416745499D32A271B37A6B0D151D3295CEA7039EAD05BCB3BF44A4939E0` |
| `AGENT_unsloth-runtime-import-20261126-r2_process-after.csv` | `D39B258C56C0DE583BC42B6927077CF6873DC42A9CAB0AAEBC5D805296608664` |

The runner uses a fixed run-specific child under `%TEMP%` and refuses an existing path (collision refusal; the directory name itself is deterministic, not a random unique name). It redirects stdout/stderr, sets cache paths and Hugging Face offline/telemetry variables, launches Python with `Start-Process`, and waits up to 120 seconds. In `finally`, it validates the recorded Python PID's executable and command line before stopping that PID. It polls for direct children for six seconds and explicitly terminates a matching `nvidia-smi.exe` child; an unexpected remaining child causes cleanup failure and is left alone. It then records a WMI process snapshot and removes the cache only if its checks pass and the root still satisfies its temp-child/prefix/reparse checks.

The r2 receipts are useful conventions: run IDs, cache-path collision refusal, a caller-owned cache root, start/status/cleanup receipts, process snapshots, bounded waits, and fail-closed cache deletion. They do not prove process-tree containment or egress denial. The before/after snapshots use the runner's WMI view, not a separate observer; the after snapshot also contains unrelated system and Traycer processes. The script's direct-child poll can miss grandchildren or breakaway. Its offline flags are library conventions, not OS network controls.

## Smallest supported future supervisor

The planned boundary from Learning is:

```text
Interpreter: C:\Users\Akash\.unsloth\studio\unsloth_studio\Scripts\python.exe
Arguments: -B <reviewed absolute worktree>\pi-baobab\functional-tests\UnslothGemmaSftOneStepQualification.py
           --model-path F:\Users\Akash\Documents\huggingface\hub\models--google--gemma-2b\snapshots\9cf48e52b224239de00d483ec8eb84fb8d0f3a3a
           --run-root C:\Users\Akash\.codex\evidence\AGENT_gemma2b_unsloth_sft_1step_r1
           --expected-gpu-name "NVIDIA GeForce RTX 4090"
           --approved-gpu-uuid <Main-issued UUID>
```

Learning later supplied these proposed source pins: inner runner SHA-256 `DB5C2FF74E93D1F497DD4E0A9F509A3104E87B50DF1A3C732A93162588429206`; packet SHA-256 `D3507BB007284F025EA207CF003CEBCD6541405449351E54BBEAB6CD88BA8260`; commit pending. These hashes and packet contents were not independently verified in this worktree. The named inner runner is not present in the reviewed worktree.

Learning's proposed isolation details are: set `UNSLOTH_COMPILE_LOCATION` below the unique run root; direct all cache/temp variables beneath that root; use the exact root as the child working directory; verify only the nine-file approved HF/input manifest before and after; require safetensors inputs; require Main's issued GPU UUID to match the single visible device and reported `NVIDIA GeForce RTX 4090` name. The exact nine paths/digests and individual safetensors paths are still not enumerated in the reviewed files. The held GGUF is outside standalone HF SFT scope; do not open or hash it without separate explicit authority.

Learning owns the result contract. The inner runner's `qualification-result.json` and `candidate-adapter/` are considered valid outputs only after verified successful completion. The outer supervisor records timeout separately and attempts an independently bounded post-run integrity check. No new user/operating approval authority is implied by this proposed boundary.

Use a Windows Job Object for the host-owned process boundary. Create a non-inheritable job handle; set `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`, no breakaway flags, and the required `JOBOBJECT_EXTENDED_LIMIT_INFORMATION`; then create Python suspended, assign it to the job, and resume it. If job creation/configuration/assignment fails after a suspended root process exists, terminate it through the supervisor's owned process handle and wait on that same handle before closing handles; do not re-open or terminate it by PID. Kill-on-close does not cover a process that was never assigned. Fail closed on any setup error. Default `CreateProcess` children inherit job membership, but a child created through `Win32_Process.Create` is not automatically associated. Process monitoring can detect a brokered child after the fact but does not contain it; a full-tree claim requires an explicit no-broker constraint or independently verified enforcement that all launch paths join the job. The current r2 `Start-Process` plus PID check does not supply this containment.

For comparison, the current PID-only `Stop-Process` path in r2 terminates just the recorded Python process. A snapshot-based `Kill(entireProcessTree)` style cleanup is simpler but is not persistent containment and does not protect against launches after the tree snapshot. The Job Object path is the preferred candidate because it owns standard child creation and supports kill-on-close. It requires a small native launch wrapper. `AssignProcessToJobObject` needs process/job access rights and may fail under an incompatible parent job; no rights/parent-job test was done. Microsoft recommends a suspended process when assignment conditions require it. No administrator role is assumed for the job-object design, but the actual environment must fail closed on assignment errors.

Start an independent monotonic 900-second deadline before identity/preflight reads; compute the remaining budget before each stage so checks do not extend the cap. Any potentially blocking identity/hash read must run in a killable, job-owned worker or otherwise be interruptible by the independent watchdog; do not put a synchronous model hash on the sole watchdog thread. At timeout, terminate the owned job once, record the run cutoff, and separately wait a bounded confirmation period for the job to become empty. Verify the exact child PID plus process creation time/executable and query Job Object active-process count. Then use a separate Main-owned post-run process snapshot to check no operation-owned processes remain. If the job cannot be proven empty or fenced, retain the run root and report cleanup incomplete; do not clean files while a child may still write them.

Main supplies the exact GPU UUID and allocation. Set `CUDA_VISIBLE_DEVICES` to that UUID and `CUDA_DEVICE_ORDER=PCI_BUS_ID`; verify the visible device maps to the approved RTX 4090 before the run. Require the proposed 24 GiB free system-memory floor and a no-conflicting-workload check. These are admission checks, not a reservation or VRAM hard cap. Windows Job Object memory limits apply to committed process/job memory through `JOBOBJECT_EXTENDED_LIMIT_INFORMATION`; they do not establish a CUDA VRAM quota.

Create only the task-owned run root after preflight. Permit the reviewed output allowlist: `candidate-adapter/`, `trainer-tmp/`, `cache/{hf,hf/hub,transformers,datasets,torch,triton,torchinductor,xdg,unsloth-compiled}`, `tmp/`, bounded stdout/stderr, start/exit/timeout/tree/egress receipts, nine-file pre/post integrity receipts, and Learning's `qualification-result.json`. Redirected cache variables and post-run hashes do not confine writes. The installed Studio and HF inputs must have independently evidenced read-only access for the worker; pre/post hash equality detects changes but does not prevent them. Do not change shared ACLs in this scope. If read-only access is not enforced by existing ACL/snapshot policy, keep the read-only input requirement open. Compare the exact nine-file manifest before and after; the reviewed message did not identify those nine paths/digests. Don't claim integrity coverage until Learning/Main supplies the manifest and baseline digests. The SFT script path and payload hash are also pending, and the named script is absent from this worktree.

Proposed finite budgets are separate from the execution cutoff: 900 seconds for identity/preflight plus the SFT operation; up to 10 seconds after termination to confirm the Job Object is empty; up to 120 seconds for post-run integrity verification; and up to 30 seconds for cleanup after the job is empty and integrity status is recorded. These are review proposals for Main, not approved limits. If any post-run budget expires, mark failure, retain the run root, and do not extend/retry the 900-second execution.

Bound stdout and stderr to 1 MiB each. Drain both streams concurrently so pipe backpressure cannot hang the child; after a byte cap is exceeded, continue bounded draining/discard, mark `log_limit_exceeded`, terminate the owned job, and fail. Do not truncate and report success. Learning owns the result/output schema; these byte caps are a supervisor proposal only.

## Egress enforcement

The r2 environment sets `HF_HUB_OFFLINE=1`, `TRANSFORMERS_OFFLINE=1`, `HF_DATASETS_OFFLINE=1`, `HF_HUB_ENABLE_HF_TRANSFER=0`, and `HF_HUB_DISABLE_TELEMETRY=1`; the probe also reports no direct network calls. These settings constrain selected libraries/probe code, not arbitrary sockets or native compiler children. They are not enforcement evidence.

A read-only effective-policy inspection on 2026-12-03 found Ethernet is Private; Domain, Private, and Public firewall profiles are enabled, with `DefaultOutboundAction=Allow`. Four enabled outbound block rules were present: one address-limited rule and three offline rules whose LocalUser SDDL principal differs from the current process identity. Microsoft defines LocalUser as an SDDL principal filter, so the offline rules do not match the proposed Python process under the current token. No enabled outbound block rule matched the Studio Python executable path. The query examined enabled outbound rules' `Program`, `LocalUser`, `Protocol`, `RemotePort`, `RemoteAddress`, and profile fields. Thus the current effective host policy does not establish outbound denial for the proposed run; outbound is allowed by default apart from scoped block rules. This is an explicit blocker to the required local-only/no-network run, not only a reporting caveat.

Microsoft documents that Windows Firewall allows outbound traffic by default unless a matching block rule exists, and that an outbound program rule matches a specified executable path. A rule for Studio Python alone does not prove that child executables are blocked. The practical alternatives are:

| Option | Assessment | Privilege / scope |
|---|---|---|
| Existing managed outbound-deny policy | Strongest option if effective policy covers the actual run token and every descendant executable. The current effective profile does not block outbound for this token. | Main can verify/authorize an existing managed policy; no change is proposed. |
| Windows Firewall program-path block rules | Enforceable per matching executable path, not per job/run. Separate child executable paths, active profiles, protocols, and address scopes need coverage. A per-Python rule does not bind automatically to the Job Object. Current profiles allow outbound, and the existing offline rules target a different LocalUser principal. | Changing a single-device firewall policy requires administrator rights; GPO changes require delegated policy authority. Not approved here. |
| WFP/AppContainer/network-isolated environment | Could provide broader process/environment egress isolation, but needs an installed and verified policy boundary; GPU access/UUID mapping is unproven. | Separate host/security work and Main approval. |

The read-only ActiveStore inspection shows no enforceable outbound deny for the current user/run token: all profiles default to Allow, no block rule matches the Studio Python path, and the offline block rules are SID-scoped to a different account. This is an explicit blocker to the authorized local-only SFT run unless Main selects an existing enforced policy covering the actual token and all allowed descendants or approves a separate host/network isolation boundary. A per-program rule for Python alone is insufficient if compiler/native child executables can connect. This review made no outbound attempt and no firewall/system change.

## Existing execution-context comparison

| Candidate context | Static evidence | Remaining proof gaps / decision |
|---|---|---|
| Current Studio user | The r2 import-only probe ran in the installed Studio Python, imported Unsloth/TRL/Torch, and enumerated both GPUs. The current token does not match the existing offline-rule principal; its active firewall profile defaults outbound to Allow. Read-only ACL metadata grants the current user FullControl on the Studio executable/parent directory and Authenticated Users Modify on the HF snapshot directory. | This context lacks enforced no-egress and read-only inputs. The r2 import run does not prove exact 4090 UUID/driver mapping, cache-write confinement, or SFT behavior. It is not currently qualified for local-only SFT. |
| Existing offline-rule principal | Static firewall metadata shows an outbound block associated with a different local-user principal. Read-only local account metadata shows that principal is enabled and in BUILTIN\Users, not BUILTIN\Administrators. | The Studio executable/parent directory ACL lists only the current user, SYSTEM, and Administrators; no Users/Authenticated Users read grant was observed. The HF snapshot directory grants Users ReadAndExecute and Authenticated Users Modify, so read-only access is not established. Exact effective access would require complete token/group and path ACL evaluation. GPU UUID/driver, child/broker policy, and profile applicability for that principal remain unverified. Do not switch identity as a workaround. |
| Network-disconnected Hyper-V guest using GPU-P or DDA | A disconnected guest is a plausible network boundary, but no such guest is shown as installed/available or tested. | Microsoft’s Windows Server GPU-P supported list omits RTX 4090. DDA requires a Windows Server host and compatible device/platform prerequisites; it dismounts and assigns the entire device, making that GPU unavailable to the host. No static evidence establishes RTX 4090 support here, Studio/HF read-only access, or guest UUID mapping. Do not create or assume a guest. |

Neither existing context is qualified by current evidence. Prefer static proof for a pre-existing offline principal first, without switching identities: confirm effective Studio/HF access, read-only rights, run-root write scope, exact GPU UUID/driver mapping, and deny coverage for compiler/broker children. Current ACL evidence suggests the offline principal lacks Studio executable access and the HF folder is not read-only; no identity switch is approved. The least-cost owner path is for Main to supply effective token/ACL/policy and GPU compatibility evidence for an already available identity/environment. If no existing identity qualifies, Main must decide whether a separately approved host-policy change or Hyper-V design merits new work; this note does not authorize either.

For the Hyper-V option, Microsoft documents GPU-P for Windows Server 2025 with a supported-GPU list that omits RTX 4090. DDA passes an entire PCIe device to the guest, requires a Windows Server host and admin setup, and consumes that GPU from the host while assigned. The docs do not prove RTX 4090 support on this machine or Studio/HF/CUDA compatibility in a guest. No existing compatible network-disconnected guest is assumed.

## Future no-training identity check (separate approval required)

Only after Main selects an existing accessible identity/environment and separately authorizes a check, use a no-model/no-training probe to confirm the launched process token SID, Studio interpreter path/version, effective read-only access to the exact Studio and HF paths using permission metadata, and visibility of the Main-approved GPU UUID/name/driver under the intended CUDA environment. Do not load safetensors/GGUF, read model/cache contents, construct a trainer, train, generate, or probe the network. Keep the probe process inside the reviewed Job Object and record its PID/tree exit plus a bounded metadata-only receipt; Learning owns the payload/output schema. This probe can validate identity and static access, not model compatibility or egress enforcement by itself. If the offline identity cannot read Studio or the HF path is writable, fail before trainer launch and return to Main; do not switch identities or change ACLs as part of the check.

## Open owner inputs

- Main: exact approved GPU UUID, host allocation, 24 GiB free-RAM gate, conflict policy, and any existing effective egress-deny policy evidence.
- Learning: exact qualification script, payload/output contract, nine-file approved HF/input integrity manifest and expected digests (excluding the held GGUF unless separately authorized), and expected output allowlist.
- Runtime/host: decision on Job Object parent-job compatibility, process-tree policy, independent post-run observer, timeout/termination window, and safe run-root cleanup.

## Official Windows references

- [Microsoft: Job Objects](https://learn.microsoft.com/en-us/windows/win32/procthread/job-objects) — job membership, child-process inheritance, breakaway behavior, accounting, termination, and kill-on-close.
- [Microsoft: AssignProcessToJobObject](https://learn.microsoft.com/en-us/windows/win32/api/jobapi2/nf-jobapi2-assignprocesstojobobject) — assignment rights, parent-job constraints, and suspended-process guidance.
- [Microsoft: Extended Job Object limits](https://learn.microsoft.com/en-us/windows/win32/api/winnt/ns-winnt-jobobject_extended_limit_information) — job-wide committed-memory limits and extended flags.
- [Microsoft: Configure Windows Firewall rules](https://learn.microsoft.com/en-us/windows/security/operating-system-security/network-security/windows-firewall/configure) — outbound default behavior and per-program rules.
- [Microsoft: Firewall LocalUser filter](https://learn.microsoft.com/en-us/powershell/module/netsecurity/new-netfirewallrule?view=windowsserver2025-ps#-localuser) — LocalUser SDDL principal matching.
- [Microsoft: Hyper-V GPU partitioning](https://learn.microsoft.com/en-us/windows-server/virtualization/hyper-v/gpu-partitioning) — Windows Server GPU-P requirements and supported GPU list.
- [Microsoft: Hyper-V DDA](https://learn.microsoft.com/en-us/windows-server/virtualization/hyper-v/deploy/deploying-graphics-devices-using-dda) — Windows Server host prerequisites and whole-device assignment.
