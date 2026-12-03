param(
  [string]$LlamaServerPath,
  [string]$ModelPath,
  [string]$ChatTemplatePath = 'C:\Users\Akash\.codex\evidence\AGENT_pi-baobab-gemma2b-base-text_REVIEW.jinja',
  [string]$PiPath = (Join-Path $env:USERPROFILE '.bun\bin\pi.exe'),
  [string]$ApiBase = 'http://127.0.0.1:3001/api/pi',
  [string]$ModelId = 'google/gemma-2b',
  [int]$LlamaPort = 9931,
  [ValidateRange(1, 32)][int]$OutputTokens = 32,
  [switch]$PreflightOnly,
  [switch]$KeepTemporaryFiles,
  [switch]$ControlsOnly,
  [switch]$SyntheticStreamingOnly,
  [switch]$PartialOutputFailureOnly
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'ReferenceInputPreflight.ps1')
if ($PreflightOnly) {
  try {
    if ($ControlsOnly -or $SyntheticStreamingOnly -or $PartialOutputFailureOnly) {
      throw '-PreflightOnly cannot be combined with -ControlsOnly, -SyntheticStreamingOnly, or -PartialOutputFailureOnly.'
    }
    $inputDigests = Assert-ApprovedCandidateInputs -LlamaServerPath $LlamaServerPath -ModelPath $ModelPath -ChatTemplatePath $ChatTemplatePath
    [Console]::Out.WriteLine("Selected server file is readable; model_sha256=$($inputDigests.ModelSha256); template_sha256=$($inputDigests.TemplateSha256).")
    exit 0
  } catch {
    [Console]::Error.WriteLine("Reference input preflight failed: $($_.Exception.Message)")
    exit 1
  }
}
$script:deadline = [DateTime]::UtcNow.AddMinutes(15)
$script:tempRoot = [System.IO.Path]::GetFullPath((Join-Path $env:TEMP ('baobab-pi-candidate-' + [guid]::NewGuid().ToString('N'))))
$script:tempPrefix = [System.IO.Path]::GetFullPath($env:TEMP).TrimEnd([System.IO.Path]::DirectorySeparatorChar) + [System.IO.Path]::DirectorySeparatorChar
$script:configDir = Join-Path $script:tempRoot 'pi-config'
$script:sessionDir = Join-Path $script:tempRoot 'pi-sessions'
$script:projectDir = Join-Path $script:tempRoot 'project'
$script:providerProbeExtensionPath = Join-Path $script:projectDir 'AGENT_provider_probe.ts'
$script:fixturePath = Join-Path $script:tempRoot 'synthetic-session.jsonl'
$script:evidenceDir = Join-Path $env:USERPROFILE ('.codex\evidence\AGENT_pi-candidate-' + [guid]::NewGuid().ToString('N'))
$script:processBefore = Join-Path $script:evidenceDir 'process-before.csv'
$script:processAfter = Join-Path $script:evidenceDir 'process-after.csv'
$script:pi = $null
$script:installer = $null
$script:piStderr = $null
$script:llama = $null
$script:llamaOut = $null
$script:llamaErr = $null
$script:api = $null
$script:sse = $null
$script:fixtureServer = $null
$script:cancelWindowStart = $null
$script:cancelWindowCount = 0
$script:candidateWindowStart = $null
$script:owned = [System.Collections.Generic.List[object]]::new()
$script:syntheticPairs = [System.Collections.Generic.List[object]]::new()
$script:runnerEvents = [System.Collections.Generic.List[object]]::new()
$script:apiRequestDiagnostics = [System.Collections.Generic.List[object]]::new()
$script:success = $false
$script:claimRevoked = $false
$script:phase = 'initialize'
$script:primaryFailurePhase = $null
$script:primaryFailure = $null
$script:cleanupFailures = [System.Collections.Generic.List[string]]::new()
$script:clientHeartbeatDueAt = [DateTime]::MaxValue
$script:freeMemoryBytes = 0L
$script:controlsOnly = [bool]$ControlsOnly
$script:syntheticStreamingOnly = [bool]$SyntheticStreamingOnly
$script:partialOutputFailureOnly = [bool]$PartialOutputFailureOnly
$script:rateLimitWindowSeconds = 60
$script:rateLimitSafetyMarginSeconds = 2

Add-Type -TypeDefinition @'
using System;
using System.IO;
using System.Net;
using System.Text;
using System.Text.Json;
using System.Threading;

public sealed class AgentBaobabLoopbackFixture : IDisposable
{
    private readonly HttpListener listener = new HttpListener();
    private readonly Thread worker;
    private readonly int sentinelPort;
    private readonly string mode;
    private readonly string modelId;
    private readonly int streamTokenLimit;
    private volatile bool stopping;
    private int sentinelCount;
    private int completionCount;
    private int templateCount;
    private int streamingRequestCount;
    private int rejectedStreamCount;
    private int providerErrorStreamCount;
    private int abortedStreamCount;
    private int completedStreamCount;
    private int streamFailureCount;

    public AgentBaobabLoopbackFixture(int endpointPort, int sentinelPort, string mode, string modelId, int streamTokenLimit)
    {
        this.sentinelPort = sentinelPort;
        this.mode = mode;
        this.modelId = modelId;
        this.streamTokenLimit = Math.Max(1, Math.Min(streamTokenLimit, 32));
        listener.Prefixes.Add("http://127.0.0.1:" + endpointPort + "/");
        listener.Prefixes.Add("http://127.0.0.1:" + sentinelPort + "/");
        worker = new Thread(Run);
        worker.IsBackground = true;
    }

    public int SentinelCount { get { return Interlocked.CompareExchange(ref sentinelCount, 0, 0); } }
    public int CompletionCount { get { return Interlocked.CompareExchange(ref completionCount, 0, 0); } }
    public int TemplateCount { get { return Interlocked.CompareExchange(ref templateCount, 0, 0); } }
    public int StreamingRequestCount { get { return Interlocked.CompareExchange(ref streamingRequestCount, 0, 0); } }
    public int RejectedStreamCount { get { return Interlocked.CompareExchange(ref rejectedStreamCount, 0, 0); } }
    public int ProviderErrorStreamCount { get { return Interlocked.CompareExchange(ref providerErrorStreamCount, 0, 0); } }
    public int AbortedStreamCount { get { return Interlocked.CompareExchange(ref abortedStreamCount, 0, 0); } }
    public int CompletedStreamCount { get { return Interlocked.CompareExchange(ref completedStreamCount, 0, 0); } }
    public int StreamFailureCount { get { return Interlocked.CompareExchange(ref streamFailureCount, 0, 0); } }
    public bool IsListening { get { return listener.IsListening; } }
    public bool WorkerAlive { get { return worker.IsAlive; } }

    public void Start()
    {
        listener.Start();
        worker.Start();
    }

    private void Run()
    {
        IAsyncResult pending = listener.BeginGetContext(null, null);
        while (!stopping)
        {
            try
            {
                if (!pending.AsyncWaitHandle.WaitOne(250)) continue;
                HttpListenerContext context = listener.EndGetContext(pending);
                Handle(context);
                if (!stopping) pending = listener.BeginGetContext(null, null);
            }
            catch (Exception) { stopping = true; }
        }
    }

    private void Handle(HttpListenerContext context)
    {
        if (context.Request.Url.Port == sentinelPort)
        {
            Interlocked.Increment(ref sentinelCount);
            context.Response.StatusCode = 204;
            context.Response.Close();
            return;
        }

        string path = context.Request.Url.AbsolutePath;
        if (path == "/sentinel")
        {
            Interlocked.Increment(ref sentinelCount);
            context.Response.StatusCode = 204;
            context.Response.Close();
            return;
        }

        if (mode == "discovery" && path == "/v1/models")
        {
            Redirect(context);
            return;
        }

        if (mode == "provider" && (path == "/v1/completions" || path == "/v1/chat/completions"))
        {
            Interlocked.Increment(ref completionCount);
            Redirect(context);
            return;
        }
        if ((mode == "stream" || mode == "branch-failure" || mode == "branch-partial-failure" || mode == "stall") && path == "/v1/chat/completions")
        {
            StreamCompletion(context);
            return;
        }
        if (mode == "template" && path == "/apply-template")
        {
            Interlocked.Increment(ref templateCount);
            Redirect(context);
            return;
        }

        if (path == "/v1/models")
        {
            Write(context, 200, "{\"data\":[{\"id\":\"" + modelId + "\"}]}");
            return;
        }
        if (path == "/props")
        {
            Write(context, 200, "{\"default_generation_settings\":{\"n_ctx\":8192}}");
            return;
        }
        if (path == "/apply-template")
        {
            Write(context, 200, "{\"prompt\":\"synthetic candidate context\"}");
            return;
        }
        if (path == "/tokenize")
        {
            Write(context, 200, "{\"tokens\":[1]}");
            return;
        }
        Write(context, 404, "{}");
    }

    private void Redirect(HttpListenerContext context)
    {
        context.Response.StatusCode = 307;
        context.Response.RedirectLocation = "http://127.0.0.1:" + sentinelPort + "/sentinel";
        context.Response.Close();
    }

    private void Write(HttpListenerContext context, int status, string text)
    {
        byte[] bytes = Encoding.UTF8.GetBytes(text);
        context.Response.StatusCode = status;
        context.Response.ContentType = "application/json";
        context.Response.ContentLength64 = bytes.Length;
        context.Response.OutputStream.Write(bytes, 0, bytes.Length);
        context.Response.Close();
    }

    private void StreamCompletion(HttpListenerContext context)
    {
        int requestedTokens;
        try
        {
            using (var reader = new System.IO.StreamReader(context.Request.InputStream, context.Request.ContentEncoding))
            using (var document = JsonDocument.Parse(reader.ReadToEnd()))
            {
                JsonElement root = document.RootElement;
                requestedTokens = root.TryGetProperty("max_tokens", out JsonElement legacyLimit)
                    ? legacyLimit.GetInt32()
                    : root.GetProperty("max_completion_tokens").GetInt32();
                if (context.Request.HttpMethod != "POST" || !root.GetProperty("stream").GetBoolean() ||
                    root.GetProperty("model").GetString() != modelId || requestedTokens < 1 || requestedTokens > streamTokenLimit)
                {
                    context.Response.StatusCode = 400;
                    context.Response.Close();
                    return;
                }
            }
        }
        catch (Exception)
        {
            context.Response.StatusCode = 400;
            context.Response.Close();
            return;
        }
        int requestNumber = Interlocked.Increment(ref streamingRequestCount);
        if (mode == "branch-failure" && requestNumber == 1)
        {
            Interlocked.Increment(ref rejectedStreamCount);
            Write(context, 503, "{\"error\":{\"message\":\"synthetic branch failure\"}}");
            return;
        }
        context.Response.StatusCode = 200;
        context.Response.ContentType = "text/event-stream";
        context.Response.SendChunked = true;
        context.Response.KeepAlive = true;
        try
        {
            if (mode == "branch-partial-failure" && requestNumber == 1)
            {
                WriteStreamFrame(context, "{\"id\":\"agent-synthetic\",\"object\":\"chat.completion.chunk\",\"created\":1,\"model\":\"" + modelId + "\",\"choices\":[{\"index\":0,\"delta\":{\"content\":\"partial-A\"},\"finish_reason\":null}]}");
                WriteStreamFrame(context, "{\"id\":\"agent-synthetic\",\"object\":\"chat.completion.chunk\",\"created\":1,\"model\":\"" + modelId + "\",\"choices\":[{\"index\":0,\"delta\":{},\"finish_reason\":\"error\"}]}");
                Interlocked.Increment(ref providerErrorStreamCount);
                return;
            }
            if (mode == "stall")
            {
                while (!stopping)
                {
                    WriteStreamComment(context);
                    Thread.Sleep(250);
                }
                return;
            }
            for (int index = 0; index < requestedTokens && !stopping; index++)
            {
                WriteStreamFrame(context, "{\"id\":\"agent-synthetic\",\"object\":\"chat.completion.chunk\",\"created\":1,\"model\":\"" + modelId + "\",\"choices\":[{\"index\":0,\"delta\":{\"content\":\"x\"},\"finish_reason\":null}]}");
                Thread.Sleep(250);
            }
            if (!stopping)
            {
                WriteStreamFrame(context, "{\"id\":\"agent-synthetic\",\"object\":\"chat.completion.chunk\",\"created\":1,\"model\":\"" + modelId + "\",\"choices\":[{\"index\":0,\"delta\":{},\"finish_reason\":\"stop\"}]}");
                byte[] done = Encoding.UTF8.GetBytes("data: [DONE]\n\n");
                context.Response.OutputStream.Write(done, 0, done.Length);
                context.Response.OutputStream.Flush();
                Interlocked.Increment(ref completedStreamCount);
            }
        }
        catch (HttpListenerException)
        {
            if (!stopping) Interlocked.Increment(ref abortedStreamCount);
        }
        catch (IOException)
        {
            if (!stopping) Interlocked.Increment(ref abortedStreamCount);
        }
        catch (ObjectDisposedException)
        {
            if (!stopping) Interlocked.Increment(ref abortedStreamCount);
        }
        catch (Exception)
        {
            Interlocked.Increment(ref streamFailureCount);
        }
        finally
        {
            try { context.Response.Close(); } catch (Exception) { }
        }
    }

    private void WriteStreamFrame(HttpListenerContext context, string json)
    {
        byte[] frame = Encoding.UTF8.GetBytes("data: " + json + "\n\n");
        context.Response.OutputStream.Write(frame, 0, frame.Length);
        context.Response.OutputStream.Flush();
    }

    private void WriteStreamComment(HttpListenerContext context)
    {
        byte[] frame = Encoding.UTF8.GetBytes(": synthetic wait\n\n");
        context.Response.OutputStream.Write(frame, 0, frame.Length);
        context.Response.OutputStream.Flush();
    }

    public void Dispose()
    {
        stopping = true;
        listener.Close();
        worker.Join(1000);
    }
}
'@

function Assert-True([bool]$Value, [string]$Message) {
  if (-not $Value) { throw $Message }
}

function Assert-Equal($Actual, $Expected, [string]$Message) {
  if ($Actual -ne $Expected) { throw "$Message Expected $Expected, received $Actual." }
}

function Get-RemainingMilliseconds {
  $remaining = [int][Math]::Floor(($script:deadline - [DateTime]::UtcNow).TotalMilliseconds)
  if ($remaining -le 0) { throw 'The candidate functional scenario exceeded its 15-minute deadline.' }
  return $remaining
}

function Save-ProcessInventory([string]$Path) {
  Get-CimInstance Win32_Process | Select-Object ProcessId, ParentProcessId, Name | Export-Csv -LiteralPath $Path -NoTypeInformation -Encoding utf8
}

function Redact-EvidenceText([string]$Text) {
  return $Text -replace 'One-time code: [A-F0-9-]+', 'One-time code: [redacted]' -replace '(?i)Bearer\s+[A-F0-9]{64}', 'Bearer [redacted]'
}

function Write-RunnerEvidence([string]$Path, [string]$Text) {
  $safeText = Redact-EvidenceText $Text
  [System.IO.File]::WriteAllText($Path, $safeText, [System.Text.UTF8Encoding]::new($false))
}

function Record-CleanupFailure([string]$Action, [string]$Message) {
  $safeMessage = Redact-EvidenceText $Message
  $script:cleanupFailures.Add("$Action`: $safeMessage")
}

function Invoke-CleanupAction([string]$Action, [scriptblock]$Operation) {
  try {
    & $Operation
    return $true
  } catch {
    Record-CleanupFailure $Action $_.Exception.Message
    return $false
  }
}

function New-RunnerResultRecord([string]$Status, [string]$Phase, [string]$PrimaryFailure) {
  return [ordered]@{
    status = $Status
    phase = $Phase
    primaryFailure = $PrimaryFailure
    cleanupFailures = $script:cleanupFailures.ToArray()
    temporaryRoot = $script:tempRoot
    freePhysicalMemoryBytes = $script:freeMemoryBytes
    claimRevokedBeforeCleanup = $script:claimRevoked
    executionMode = if ($script:controlsOnly) { 'controls-only synthetic state; no model server' } elseif ($script:syntheticStreamingOnly) { 'synthetic streaming scenarios; no model server' } elseif ($script:partialOutputFailureOnly) { 'single partial-output failure scenario; no model server' } else { 'bounded F16 candidate run' }
    serverProfile = if ($script:controlsOnly -or $script:syntheticStreamingOnly -or $script:partialOutputFailureOnly) { 'not used' } else { 'CPU-only, one slot, context 512, output at most 32 tokens' }
    ownedProcesses = $script:owned.ToArray()
    runnerEvents = $script:runnerEvents.ToArray()
    apiRequestDiagnostics = $script:apiRequestDiagnostics.ToArray()
  }
}

function Add-RunnerEvent([string]$Kind, [string]$State = '', [string]$Method = '', [string]$Outcome = '', [string]$Command = '', [int]$Generation = -1, [int]$Sequence = -1, [bool]$Replay = $false, [string]$ProviderState = '', [string]$OwnershipCheck = '', [string]$ReplacementCheck = '', [string]$WarningCode = '', [int]$BranchIndex = -1, [string]$StateRaceCheck = '') {
  $entry = [ordered]@{ atUtc = [DateTime]::UtcNow.ToString('o'); phase = $script:phase; kind = $Kind }
  if ($State) { $entry.state = $State }
  if ($Method) { $entry.method = $Method }
  if ($Outcome) { $entry.outcome = $Outcome }
  if ($Command) { $entry.command = $Command }
  if ($Generation -ge 0) { $entry.generation = $Generation }
  if ($Sequence -ge 0) { $entry.sequence = $Sequence }
  if ($Replay) { $entry.replay = $true }
  if ($ProviderState) { $entry.providerState = $ProviderState }
  if ($OwnershipCheck) { $entry.ownershipCheck = $OwnershipCheck }
  if ($ReplacementCheck) { $entry.replacementCheck = $ReplacementCheck }
  if ($WarningCode) { $entry.warningCode = $WarningCode }
  if ($BranchIndex -ge 0) { $entry.branchIndex = $BranchIndex }
  if ($StateRaceCheck) { $entry.stateRaceCheck = $StateRaceCheck }
  $script:runnerEvents.Add($entry)
}

function Record-PiRpcMetadata($Record) {
  if ($Record.type -eq 'response') {
    $command = if ($Record.command -in @('prompt', 'get_state', 'get_commands')) { [string]$Record.command } else { 'other' }
    $outcome = if ($Record.success -eq $true) { 'success' } elseif ($Record.success -eq $false) { 'failure' } else { 'unknown' }
    $disposition = ''
    if ($Record.data -is [System.Collections.IDictionary] -and $Record.data.disposition -in @('started', 'queued', 'handled', 'follow_up', 'steering')) {
      $disposition = [string]$Record.data.disposition
    }
    Add-RunnerEvent 'pi_rpc_response' -State $disposition -Outcome $outcome -Command $command
    return
  }
  if ($Record.type -eq 'extension_ui_request') {
    $method = if ($Record.method -in @('confirm', 'notify')) { [string]$Record.method } else { 'other' }
    $notifyType = if ($Record.notifyType -in @('info', 'warning', 'error')) { [string]$Record.notifyType } else { '' }
    $providerState = ''
    $ownershipCheck = ''
    $replacementCheck = ''
    $warningCode = ''
    $stateRaceCheck = ''
    if ($Record.method -eq 'notify' -and $Record.message -is [string]) {
      if ($Record.message -match '^AGENT_PROVIDER_STATE:(present|absent)$') { $providerState = $Matches[1] }
      elseif ($Record.message -match '^AGENT_PROVIDER_OWNERSHIP:(refresh-stable|refresh-changed):(replacement-changed|replacement-same):(cleanup-removed|cleanup-present)$') { $ownershipCheck = $Matches[0] }
      elseif ($Record.message -match '^AGENT_PROVIDER_REPLACEMENT:(registered|already-present|cleanup-removed|cleanup-present)$') { $replacementCheck = $Matches[0] }
      elseif ($Record.message -ceq 'A candidate set is already active for this Pi session.') { $warningCode = 'candidate_set_already_active' }
      elseif ($Record.message -ceq 'The Baobab candidate provider is already in use. No provider was replaced.') { $warningCode = 'provider_already_in_use' }
      elseif ($Record.message -ceq 'Pair this Pi session before starting a candidate.') { $warningCode = 'session_not_paired' }
      elseif ($Record.message -ceq 'Wait for an idle, current Pi snapshot before starting a candidate.') { $warningCode = 'snapshot_not_current' }
      elseif ($Record.message -ceq 'The Pi branch changed. Wait for Baobab to receive the current snapshot, then try again.') { $warningCode = 'branch_changed' }
      elseif ($Record.message -ceq 'Candidate generation ended. Check Baobab for the status.') { $warningCode = 'candidate_generation_ended' }
      elseif ($Record.message -ceq 'Candidate set ended. Check Baobab for branch status.') { $warningCode = 'candidate_set_ended' }
      elseif ($Record.message -ceq 'The candidate set was stopped.') { $warningCode = 'candidate_set_stopped' }
      elseif ($Record.message -ceq 'AGENT_CANDIDATE_STATUS_RACE:status-ack-monotonic') { $stateRaceCheck = 'status-ack-monotonic' }
    }
    Add-RunnerEvent 'pi_extension_ui' -State $notifyType -Method $method -ProviderState $providerState -OwnershipCheck $ownershipCheck -ReplacementCheck $replacementCheck -WarningCode $warningCode -StateRaceCheck $stateRaceCheck
    return
  }
  if ($Record.type -eq 'extension_ui_response') {
    $outcome = if ($Record.confirmed -eq $true) { 'confirmed' } elseif ($Record.confirmed -eq $false) { 'declined' } elseif ($Record.cancelled -eq $true) { 'cancelled' } else { 'other' }
    Add-RunnerEvent 'pi_extension_ui_response' -Outcome $outcome
  }
}

function Record-CandidateMetadata($CandidateEvent) {
  $state = if ($CandidateEvent.state -in @('queued', 'pending', 'streaming', 'completed', 'cancelled', 'error')) { [string]$CandidateEvent.state } else { 'other' }
  $generation = if ($CandidateEvent.setGeneration -is [int] -or $CandidateEvent.setGeneration -is [long]) { [int]$CandidateEvent.setGeneration } else { -1 }
  $sequence = if ($CandidateEvent.branchSequence -is [int] -or $CandidateEvent.branchSequence -is [long]) { [int]$CandidateEvent.branchSequence } else { -1 }
  $branchIndex = if ($CandidateEvent.branchIndex -is [int] -or $CandidateEvent.branchIndex -is [long]) { [int]$CandidateEvent.branchIndex } else { -1 }
  Add-RunnerEvent 'candidate_sse' -State $state -Generation $generation -Sequence $sequence -BranchIndex $branchIndex -Replay ($CandidateEvent.replay -eq $true)
}

function Invoke-PiProviderProbe([string]$Action, [string]$ExpectedOwnership = '', [string]$ExpectedProviderState = '', [string]$ExpectedReplacement = '', [string]$ExpectedStateRace = '') {
  $eventStart = $script:runnerEvents.Count
  Invoke-PiPrompt "/baobab-provider-probe $Action"
  $stateResponse = Invoke-RpcResponse @{ type = 'get_state' }
  Assert-True $stateResponse.success 'Pi did not complete the provider registry probe.'
  $events = @($script:runnerEvents.ToArray() | Select-Object -Skip $eventStart)
  if ($ExpectedOwnership) {
    $observed = @($events | Where-Object { $_.ownershipCheck })
    Assert-Equal $observed.Count 1 'Pi did not return one provider ownership result.'
    Assert-Equal $observed[0].ownershipCheck $ExpectedOwnership 'Pi provider ownership check returned an unexpected result.'
  }
  if ($ExpectedProviderState) {
    $observed = @($events | Where-Object { $_.providerState })
    Assert-Equal $observed.Count 1 'Pi did not return one candidate provider catalog result.'
    Assert-Equal $observed[0].providerState $ExpectedProviderState 'The candidate provider catalog state was unexpected.'
  }
  if ($ExpectedReplacement) {
    $observed = @($events | Where-Object { $_.replacementCheck })
    Assert-Equal $observed.Count 1 'Pi did not return one candidate provider replacement result.'
    Assert-Equal $observed[0].replacementCheck $ExpectedReplacement 'The candidate provider replacement result was unexpected.'
  }
  if ($ExpectedStateRace) {
    $observed = @($events | Where-Object { $_.stateRaceCheck })
    Assert-Equal $observed.Count 1 'Pi did not return one candidate state-race result.'
    Assert-Equal $observed[0].stateRaceCheck $ExpectedStateRace 'The candidate state-race result was unexpected.'
  }
}

function Assert-NoNextCandidateEvent([hashtable]$Stream) {
  try {
    $unexpected = Read-SseCandidate $Stream 1000
    throw "A candidate event arrived after the provider conflict: $($unexpected.state)."
  } catch {
    if ($_.Exception.Message -notmatch 'did not produce an event before its deadline') { throw }
  }
}

function Test-PiCandidateProviderCollision([int]$Generation) {
  $script:phase = 'candidate-provider-collision'
  Invoke-PiProviderProbe 'replace-candidate' '' '' 'AGENT_PROVIDER_REPLACEMENT:registered'
  $stream = Open-Sse $script:claim.capability
  try {
    if ($Generation -gt 0) {
      $current = Read-Generation $stream $Generation
      Assert-True $current.replay 'The provider collision check did not start from the current terminal candidate.'
      Assert-Equal $current.state 'error' 'The expected preceding candidate is not terminal.'
    }
    $eventStart = $script:runnerEvents.Count
    Invoke-PiPrompt "/baobab candidate http://127.0.0.1:$LlamaPort $ModelId $OutputTokens"
    $stateResponse = Invoke-RpcResponse @{ type = 'get_state' }
    Assert-True $stateResponse.success 'Pi did not return state after the provider collision command.'
    $metadata = @($script:runnerEvents.ToArray() | Select-Object -Skip $eventStart)
    $warnings = @($metadata | Where-Object { $_.kind -eq 'pi_extension_ui' -and $_.method -eq 'notify' -and $_.warningCode -eq 'provider_already_in_use' })
    Assert-Equal $warnings.Count 1 'Pi did not report the existing candidate provider conflict with its safe reason code.'
    Assert-NoNextCandidateEvent $stream
  } finally { Close-Sse $stream }
  Invoke-PiProviderProbe 'catalog' '' 'present'
  Invoke-PiProviderProbe 'cleanup-candidate' '' '' 'AGENT_PROVIDER_REPLACEMENT:cleanup-removed'
  Invoke-PiProviderProbe 'catalog' '' 'absent'
}

function Test-PiCandidateStatusRace {
  $script:phase = 'candidate-status-ack-monotonic'
  Invoke-PiProviderProbe 'status-race' '' '' '' 'status-ack-monotonic'
  Add-RunnerEvent 'candidate_state_race' -State 'monotonic' -Outcome 'delayed_status_and_ack_preserved_cancel_terminal_and_counters' -StateRaceCheck 'status-ack-monotonic'
}

function Add-TaskProcessDescendants([int]$RootProcessId, [string]$Role) {
  $known = [System.Collections.Generic.HashSet[int]]::new()
  foreach ($record in $script:owned) { [void]$known.Add([int]$record.ProcessId) }
  $all = @(Get-CimInstance Win32_Process)
  $frontier = @($RootProcessId)
  while ($frontier.Count -gt 0) {
    $children = @($all | Where-Object { $_.ParentProcessId -in $frontier -and -not $known.Contains([int]$_.ProcessId) })
    $frontier = @()
    foreach ($child in $children) {
      $id = [int]$child.ProcessId
      if ($known.Add($id)) {
        $script:owned.Add(@{ ProcessId = $id; Role = "$Role child"; Tag = 'AGENT_BaobabCandidate' })
        $frontier += $id
      }
    }
  }
}

function Get-Sha256([string]$Value) {
  $bytes = [System.Text.Encoding]::UTF8.GetBytes($Value)
  return [Convert]::ToHexString([System.Security.Cryptography.SHA256]::HashData($bytes)).ToLowerInvariant()
}

function Get-PiProviderProbeSource([string]$CandidateModuleUri) {
  $source = @'
import { applyCandidateBranchAcknowledgment, applyCandidateSetStatus } from "__CANDIDATE_MODULE_URI__";
const candidateProviderId = "baobab-local-llama-candidate";
const ownershipProviderId = "baobab-ownership-probe";
let candidateReplacementConfig;

function syntheticProviderConfig(name, modelId) {
  return {
    name,
    baseUrl: "http://127.0.0.1:9931/v1",
    apiKey: "local",
    api: "openai-completions",
    models: [{
      id: modelId,
      name: modelId,
      reasoning: false,
      input: ["text"],
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
      contextWindow: 512,
      maxTokens: 1,
    }],
  };
}

export default function register(pi) {
  pi.registerCommand("baobab-provider-probe", {
    description: "Inspect temporary provider registry ownership",
    handler: async (args, ctx) => {
      const action = args.trim();
      const registry = ctx.modelRegistry;
      if (action === "status-race") {
        const startedAt = Date.now();
        const branch = {
          branchId: "synthetic-branch-one", branchIndex: 0, state: "streaming", sequence: 1,
          eventCount: 2, outputBytes: 1, started: true, terminal: false, cancelRequested: false,
          controller: null, deadlineAt: startedAt + 120000, startedAt, errorCode: undefined,
        };
        const sibling = {
          branchId: "synthetic-branch-two", branchIndex: 1, state: "queued", sequence: 0,
          eventCount: 1, outputBytes: 0, started: false, terminal: false, cancelRequested: false,
          controller: null, deadlineAt: 0, startedAt: null, errorCode: undefined,
        };
        const set = {
          setId: "synthetic-candidate-set", generation: 1, deadlineAt: startedAt + 240000,
          totalBytes: 1, totalEvents: 3, outputExpired: false, stopRequested: false, errorCode: undefined,
          branches: [branch, sibling],
        };
        applyCandidateBranchAcknowledgment(set, branch, 2, "streaming", 3);
        applyCandidateSetStatus(set, {
          setId: set.setId, generation: set.generation, state: "active", stopRequested: false,
          outputExpired: false, deadlineAt: set.deadlineAt, totalBytes: 1, eventCount: 3,
          branches: [
            { branchId: branch.branchId, branchIndex: 0, state: "streaming", sequence: 1, eventCount: 2, byteLength: 1, startedAt, cancelRequested: false },
            { branchId: sibling.branchId, branchIndex: 1, state: "queued", sequence: 0, eventCount: 1, byteLength: 0, startedAt: null, cancelRequested: false },
          ],
        });
        const delayedStatusIgnored = branch.sequence === 2 && branch.state === "streaming" &&
          branch.eventCount === 3 && branch.outputBytes === 4 && set.totalEvents === 4 && set.totalBytes === 4;
        applyCandidateSetStatus(set, {
          setId: set.setId, generation: set.generation, state: "active", stopRequested: false,
          outputExpired: false, deadlineAt: set.deadlineAt, totalBytes: 4, eventCount: 5,
          branches: [
            { branchId: branch.branchId, branchIndex: 0, state: "streaming", sequence: 3, eventCount: 4, byteLength: 4, startedAt, cancelRequested: true },
            { branchId: sibling.branchId, branchIndex: 1, state: "queued", sequence: 0, eventCount: 1, byteLength: 0, startedAt: null, cancelRequested: false },
          ],
        });
        applyCandidateBranchAcknowledgment(set, branch, 2, "streaming", 3);
        const delayedAckPreservedCancel = branch.sequence === 3 && branch.cancelRequested &&
          branch.eventCount === 4 && branch.outputBytes === 4 && set.totalEvents === 5 && set.totalBytes === 4;
        applyCandidateSetStatus(set, {
          setId: set.setId, generation: set.generation, state: "active", stopRequested: false,
          outputExpired: false, deadlineAt: set.deadlineAt, totalBytes: 4, eventCount: 6,
          branches: [
            { branchId: branch.branchId, branchIndex: 0, state: "cancelled", sequence: 4, eventCount: 5, byteLength: 4, startedAt, cancelRequested: false, errorCode: "user_cancelled" },
            { branchId: sibling.branchId, branchIndex: 1, state: "queued", sequence: 0, eventCount: 1, byteLength: 0, startedAt: null, cancelRequested: false },
          ],
        });
        applyCandidateBranchAcknowledgment(set, branch, 3, "streaming", 3);
        const terminalAckPreserved = branch.sequence === 4 && branch.state === "cancelled" &&
          branch.terminal && !branch.cancelRequested && branch.errorCode === "user_cancelled" && sibling.state === "queued";
        const passed = delayedStatusIgnored && delayedAckPreservedCancel && terminalAckPreserved &&
          set.totalEvents === 6 && set.totalBytes === 4;
        ctx.ui.notify(`AGENT_CANDIDATE_STATUS_RACE:${passed ? "status-ack-monotonic" : "failed"}`, passed ? "info" : "error");
        return;
      }
      if (action === "catalog") {
        const present = registry.getRegisteredProviderConfig(candidateProviderId) !== undefined;
        ctx.ui.notify(`AGENT_PROVIDER_STATE:${present ? "present" : "absent"}`, present ? "warning" : "info");
        return;
      }
      if (action === "ownership") {
        let initialConfig;
        let replacementConfig;
        let refreshStable = false;
        let replacementChanged = false;
        let cleanupRemoved = false;
        try {
          if (registry.getRegisteredProviderConfig(ownershipProviderId) !== undefined) throw new Error();
          pi.registerProvider(ownershipProviderId, syntheticProviderConfig("Synthetic ownership provider", "ownership-probe-model"));
          initialConfig = registry.getRegisteredProviderConfig(ownershipProviderId);
          await registry.refresh({ allowNetwork: false });
          const refreshedConfig = registry.getRegisteredProviderConfig(ownershipProviderId);
          refreshStable = initialConfig !== undefined && initialConfig === refreshedConfig;
          pi.registerProvider(ownershipProviderId, { name: "Synthetic ownership replacement" });
          replacementConfig = registry.getRegisteredProviderConfig(ownershipProviderId);
          replacementChanged = replacementConfig !== undefined && replacementConfig !== refreshedConfig;
          if (replacementChanged && ctx.model?.provider !== ownershipProviderId &&
              registry.getRegisteredProviderConfig(ownershipProviderId) === replacementConfig) {
            pi.unregisterProvider(ownershipProviderId);
          }
          cleanupRemoved = registry.getRegisteredProviderConfig(ownershipProviderId) === undefined;
        } catch { }
        finally {
          const current = registry.getRegisteredProviderConfig(ownershipProviderId);
          const ownedConfig = replacementConfig ?? initialConfig;
          if (ownedConfig && current === ownedConfig && ctx.model?.provider !== ownershipProviderId) {
            pi.unregisterProvider(ownershipProviderId);
          }
        }
        ctx.ui.notify(`AGENT_PROVIDER_OWNERSHIP:${refreshStable ? "refresh-stable" : "refresh-changed"}:${replacementChanged ? "replacement-changed" : "replacement-same"}:${cleanupRemoved ? "cleanup-removed" : "cleanup-present"}`, refreshStable && replacementChanged && cleanupRemoved ? "info" : "error");
        return;
      }
      if (action === "replace-candidate") {
        if (registry.getRegisteredProviderConfig(candidateProviderId) !== undefined) {
          ctx.ui.notify("AGENT_PROVIDER_REPLACEMENT:already-present", "warning");
          return;
        }
        pi.registerProvider(candidateProviderId, syntheticProviderConfig("Synthetic unrelated replacement", "google/gemma-2b"));
        candidateReplacementConfig = registry.getRegisteredProviderConfig(candidateProviderId);
        ctx.ui.notify(candidateReplacementConfig ? "AGENT_PROVIDER_REPLACEMENT:registered" : "AGENT_PROVIDER_REPLACEMENT:already-present", candidateReplacementConfig ? "info" : "error");
        return;
      }
      if (action === "cleanup-candidate") {
        const current = registry.getRegisteredProviderConfig(candidateProviderId);
        if (candidateReplacementConfig && current === candidateReplacementConfig && ctx.model?.provider !== candidateProviderId) {
          pi.unregisterProvider(candidateProviderId);
        }
        const absent = registry.getRegisteredProviderConfig(candidateProviderId) === undefined;
        ctx.ui.notify(`AGENT_PROVIDER_REPLACEMENT:${absent ? "cleanup-removed" : "cleanup-present"}`, absent ? "info" : "error");
      }
    },
  });
}
'@
  return $source.Replace('__CANDIDATE_MODULE_URI__', $CandidateModuleUri)
}

function New-HexSecret([int]$ByteLength) {
  $bytes = [byte[]]::new($ByteLength)
  $random = [System.Security.Cryptography.RandomNumberGenerator]::Create()
  try { $random.GetBytes($bytes) } finally { $random.Dispose() }
  return [Convert]::ToHexString($bytes).ToLowerInvariant()
}

function Send-Api([string]$Method, [string]$Path, [string]$Bearer, $Body, [switch]$NoDiagnostic) {
  if ($Path -notin @('/sessions/client-heartbeat', '/sessions/heartbeat')) { Maintain-TestBrowserLease }
  $request = [System.Net.Http.HttpRequestMessage]::new([System.Net.Http.HttpMethod]::new($Method), "$ApiBase$Path")
  if ($Bearer) { $request.Headers.Authorization = [System.Net.Http.Headers.AuthenticationHeaderValue]::new('Bearer', $Bearer) }
  if ($null -ne $Body) {
    $request.Content = [System.Net.Http.StringContent]::new(($Body | ConvertTo-Json -Compress -Depth 32), [System.Text.Encoding]::UTF8, 'application/json')
  }
  $timeout = [System.Threading.CancellationTokenSource]::new([int][Math]::Min(5000, (Get-RemainingMilliseconds)))
  $timer = [System.Diagnostics.Stopwatch]::StartNew()
  $bodyTimer = $null
  $response = $null
  $stage = 'headers'
  $diagnostic = [ordered]@{
    atUtc = [DateTime]::UtcNow.ToString('o')
    method = $Method
    route = $Path
    headersReceived = $false
    status = $null
    headersElapsedMilliseconds = $null
    bodyReadCompleted = $false
    bodyReadElapsedMilliseconds = $null
    failedStage = $null
    failureType = $null
    elapsedMilliseconds = $null
  }
  try {
    $response = $script:api.SendAsync($request, [System.Net.Http.HttpCompletionOption]::ResponseHeadersRead, $timeout.Token).GetAwaiter().GetResult()
    $diagnostic.headersReceived = $true
    $diagnostic.status = [int]$response.StatusCode
    $diagnostic.headersElapsedMilliseconds = $timer.ElapsedMilliseconds
    $stage = 'body'
    $bodyTimer = [System.Diagnostics.Stopwatch]::StartNew()
    $text = $response.Content.ReadAsStringAsync($timeout.Token).GetAwaiter().GetResult()
    $diagnostic.bodyReadCompleted = $true
    $diagnostic.bodyReadElapsedMilliseconds = $bodyTimer.ElapsedMilliseconds
    $stage = 'parse'
    $value = if ($text) { $text | ConvertFrom-Json -AsHashtable } else { $null }
    return @{ Status = [int]$response.StatusCode; Value = $value }
  } catch {
    $diagnostic.failedStage = $stage
    $diagnostic.failureType = $_.Exception.GetType().FullName
    if ($bodyTimer) { $diagnostic.bodyReadElapsedMilliseconds = $bodyTimer.ElapsedMilliseconds }
    throw
  } finally {
    $diagnostic.elapsedMilliseconds = $timer.ElapsedMilliseconds
    if (-not $NoDiagnostic) { $script:apiRequestDiagnostics.Add($diagnostic) }
    if ($response) { $response.Dispose() }
    $request.Dispose()
    $timeout.Dispose()
  }
}

function Renew-TestBrowserLease {
  if (-not $script:claim -or -not $script:claim.capability) { return }
  $response = Send-Api 'POST' '/sessions/client-heartbeat' $script:claim.capability $null
  Assert-Equal $response.Status 204 'The test browser lease heartbeat failed.'
  $script:clientHeartbeatDueAt = [DateTime]::UtcNow.AddSeconds(25)
}

function Maintain-TestBrowserLease([switch]$Force) {
  if (-not $script:claimRevoked -and $script:claim -and $script:claim.capability -and
      ($Force -or [DateTime]::UtcNow -ge $script:clientHeartbeatDueAt)) {
    Renew-TestBrowserLease
  }
  foreach ($pair in $script:syntheticPairs) { Maintain-SyntheticPairLease $pair }
}

function Maintain-SyntheticPairLease($Pair) {
  if ($Pair.Revoked -or -not $Pair.Claim -or -not $Pair.Claim.capability) { return }
  if ([DateTime]::UtcNow -ge $Pair.BridgeHeartbeatDueAt) {
    $bridge = Send-Api 'POST' '/sessions/heartbeat' $Pair.Bridge @{
      pairId = $Pair.PairingId; bridgeId = $Pair.BridgeId; sessionId = $Pair.SessionId; pairEpoch = $Pair.Epoch
    } -NoDiagnostic
    Assert-Equal $bridge.Status 204 'A synthetic Pi bridge lease heartbeat failed.'
    $Pair.BridgeHeartbeatDueAt = [DateTime]::UtcNow.AddSeconds(25)
  }
  if ([DateTime]::UtcNow -ge $Pair.BrowserHeartbeatDueAt) {
    $browser = Send-Api 'POST' '/sessions/client-heartbeat' $Pair.Claim.capability $null -NoDiagnostic
    Assert-Equal $browser.Status 204 'A synthetic browser lease heartbeat failed.'
    $Pair.BrowserHeartbeatDueAt = [DateTime]::UtcNow.AddSeconds(25)
  }
}

function Revoke-ApiPairCleanup([string]$Capability) {
  if (-not $script:api -or -not $Capability) { return }
  $request = [System.Net.Http.HttpRequestMessage]::new([System.Net.Http.HttpMethod]::Post, "$ApiBase/sessions/revoke")
  $request.Headers.Authorization = [System.Net.Http.Headers.AuthenticationHeaderValue]::new('Bearer', $Capability)
  $timeout = [System.Threading.CancellationTokenSource]::new(3000)
  try {
    $response = $script:api.SendAsync($request, $timeout.Token).GetAwaiter().GetResult()
    try { return [int]$response.StatusCode } finally { $response.Dispose() }
  } finally { $request.Dispose(); $timeout.Dispose() }
}

function Read-RpcRecord([int]$TimeoutMilliseconds = 15000) {
  Maintain-TestBrowserLease
  $wait = [Math]::Min($TimeoutMilliseconds, (Get-RemainingMilliseconds))
  $read = $script:pi.StandardOutput.ReadLineAsync()
  if (-not $read.Wait($wait)) { throw 'Pi RPC did not return a record before its deadline.' }
  Maintain-TestBrowserLease
  $line = $read.Result
  if ($null -eq $line) { throw 'Pi RPC closed its output stream.' }
  $record = $line | ConvertFrom-Json -AsHashtable
  Record-PiRpcMetadata $record
  return $record
}

function Send-Rpc($Value) {
  $script:pi.StandardInput.WriteLine(($Value | ConvertTo-Json -Compress -Depth 32))
  $script:pi.StandardInput.Flush()
}

function Invoke-RpcResponse([hashtable]$Command) {
  $id = [guid]::NewGuid().ToString('N')
  $Command.id = $id
  Send-Rpc $Command
  while ($true) {
    $record = Read-RpcRecord
    if ($record.type -eq 'response' -and $record.id -eq $id) { return $record }
  }
}

function Invoke-PiPrompt([string]$Message) {
  $result = Invoke-RpcResponse @{ type = 'prompt'; message = $Message }
  Assert-True $result.success 'Pi rejected an extension command.'
}

function Wait-PairDialog([string]$PromptId) {
  while ($true) {
    $record = Read-RpcRecord
    if ($record.type -eq 'extension_ui_request' -and $record.method -eq 'confirm') { return $record }
    if ($record.type -eq 'response' -and $record.id -eq $PromptId) { throw 'Pi completed pairing without a confirmation request.' }
  }
}

function New-PiPair {
  $promptId = [guid]::NewGuid().ToString('N')
  Send-Rpc @{ id = $promptId; type = 'prompt'; message = '/baobab pair' }
  $dialog = Wait-PairDialog $promptId
  $match = [regex]::Match([string]$dialog.message, 'One-time code: ([A-F0-9-]+)')
  Assert-True $match.Success 'Pi did not show a pairing code.'
  $code = $match.Groups[1].Value
  Send-Rpc @{ type = 'extension_ui_response'; id = $dialog.id; confirmed = $true }
  while ($true) {
    $record = Read-RpcRecord
    if ($record.type -eq 'response' -and $record.id -eq $promptId) {
      Assert-True $record.success 'Pi pairing command did not finish.'
      break
    }
  }
  $claim = Send-Api 'POST' '/pairings/claim' '' @{ code = $code; consentToVisibleText = $true; consentVersion = 1 }
  Assert-Equal $claim.Status 200 'The synthetic pair claim did not succeed.'
  return @{ Code = $code; Claim = $claim.Value }
}

function Wait-ForSnapshot([string]$Capability) {
  $until = [DateTime]::UtcNow.AddSeconds(20)
  while ([DateTime]::UtcNow -lt $until) {
    Maintain-TestBrowserLease
    $response = Send-Api 'GET' '/sessions/snapshot' $Capability $null
    if ($response.Status -eq 200) { return $response.Value }
    Start-Sleep -Milliseconds 100
  }
  throw 'Pi did not publish an approved visible snapshot.'
}

function Open-Sse([string]$Capability) {
  $request = [System.Net.Http.HttpRequestMessage]::new([System.Net.Http.HttpMethod]::Get, "$ApiBase/sessions/stream")
  $request.Headers.Authorization = [System.Net.Http.Headers.AuthenticationHeaderValue]::new('Bearer', $Capability)
  $request.Headers.Accept.ParseAdd('text/event-stream')
  $timeout = [System.Threading.CancellationTokenSource]::new([int][Math]::Min(5000, (Get-RemainingMilliseconds)))
  $response = $null
  $reader = $null
  $readLifetime = $null
  try {
    $response = $script:api.SendAsync($request, [System.Net.Http.HttpCompletionOption]::ResponseHeadersRead, $timeout.Token).GetAwaiter().GetResult()
    Assert-Equal ([int]$response.StatusCode) 200 'The authenticated candidate stream did not open.'
    $reader = [System.IO.StreamReader]::new($response.Content.ReadAsStream())
    $readLifetime = [System.Threading.CancellationTokenSource]::new()
    return @{ Request = $request; Response = $response; Reader = $reader; ReadLifetime = $readLifetime; PendingRead = $null; BufferedEvents = [System.Collections.Generic.List[object]]::new(); Closed = $false; CloseStatus = $null }
  } catch {
    if ($reader) { $reader.Dispose() }
    if ($response) { $response.Dispose() }
    $request.Dispose()
    if ($readLifetime) { $readLifetime.Dispose() }
    throw
  } finally { $timeout.Dispose() }
}

function Close-Sse($Stream) {
  if (-not $Stream -or $Stream.Closed) { return }
  $pending = $Stream.PendingRead
  $completedAfterCancel = ($null -eq $pending -or $pending.IsCompleted)
  $completedAfterDispose = $completedAfterCancel
  if ($Stream.ReadLifetime -and -not $Stream.ReadLifetime.IsCancellationRequested) { $Stream.ReadLifetime.Cancel() }
  if ($pending -and -not $pending.IsCompleted) {
    try { [void]$pending.Wait(1000) } catch [System.AggregateException] { }
    $completedAfterCancel = $pending.IsCompleted
  }
  if ($pending -and -not $pending.IsCompleted) {
    $Stream.Reader.Dispose()
    $Stream.Response.Dispose()
    $Stream.Request.Dispose()
    try { [void]$pending.Wait(1000) } catch [System.AggregateException] { }
    $completedAfterDispose = $pending.IsCompleted
  }
  if ($pending -and -not $pending.IsCompleted) { throw 'The pending candidate SSE read remained active after cancellation and response disposal.' }
  if ($pending) {
    try { $null = $pending.GetAwaiter().GetResult() }
    catch [System.OperationCanceledException] { }
    catch [System.ObjectDisposedException] { }
    catch [System.IO.IOException] { }
  }
  $Stream.Reader.Dispose()
  $Stream.Response.Dispose()
  $Stream.Request.Dispose()
  if ($Stream.ReadLifetime) { $Stream.ReadLifetime.Dispose() }
  $Stream.PendingRead = $null
  if ($Stream.BufferedEvents) { $Stream.BufferedEvents.Clear() }
  $Stream.CloseStatus = @{ readCompletedAfterCancel = $completedAfterCancel; readCompletedAfterDispose = $completedAfterDispose }
  $Stream.Closed = $true
}

function Read-SseCandidate($Stream, [int]$TimeoutMilliseconds = 120000) {
  $until = [DateTime]::UtcNow.AddMilliseconds([Math]::Min($TimeoutMilliseconds, (Get-RemainingMilliseconds)))
  $eventName = ''
  $data = [System.Collections.Generic.List[string]]::new()
  while ([DateTime]::UtcNow -lt $until) {
    Maintain-TestBrowserLease
    $remaining = [int][Math]::Max(1, ($until - [DateTime]::UtcNow).TotalMilliseconds)
    $lineTask = $Stream.Reader.ReadLineAsync($Stream.ReadLifetime.Token).AsTask()
    $Stream.PendingRead = $lineTask
    while (-not $lineTask.IsCompleted -and [DateTime]::UtcNow -lt $until) {
      $wait = $remaining
      if ($script:claim -and $script:claim.capability) {
        $heartbeatWait = [int][Math]::Max(1, ($script:clientHeartbeatDueAt - [DateTime]::UtcNow).TotalMilliseconds)
        $wait = [Math]::Min($wait, $heartbeatWait)
      }
      [void]$lineTask.Wait($wait)
      Maintain-TestBrowserLease
      $remaining = [int][Math]::Max(1, ($until - [DateTime]::UtcNow).TotalMilliseconds)
    }
    if (-not $lineTask.IsCompleted) {
      Close-Sse $Stream
      throw 'Pi candidate stream did not produce an event before its deadline.'
    }
    $Stream.PendingRead = $null
    $line = $lineTask.GetAwaiter().GetResult()
    if ($null -eq $line) { throw 'The candidate event stream closed early.' }
    if ($line.StartsWith('event:')) { $eventName = $line.Substring(6).Trim(); continue }
    if ($line.StartsWith('data:')) { $data.Add($line.Substring(5).TrimStart()); continue }
    if ($line.Length -eq 0 -and $data.Count -gt 0) {
      $payload = ($data -join "`n") | ConvertFrom-Json -AsHashtable
      $data.Clear()
      if ($eventName -eq 'candidate' -and $payload.type -eq 'candidate') {
        Record-CandidateMetadata $payload
        return $payload
      }
      $eventName = ''
    } elseif ($line.Length -eq 0) { $eventName = '' }
  }
  throw 'Pi candidate stream exceeded its absolute event deadline.'
}

function Assert-GenerationIdentity($Event, [int]$Generation, [string]$SetId = '') {
  Assert-Equal $Event.setGeneration $Generation 'Candidate set generation changed unexpectedly.'
  if ($SetId) { Assert-Equal $Event.setId $SetId 'Candidate set identity changed unexpectedly.' }
  Assert-Equal $Event.pairingId $script:claim.pairingId 'Candidate pairing identity changed.'
  Assert-Equal $Event.bridgeId $script:claim.bridgeId 'Candidate bridge identity changed.'
  Assert-Equal $Event.sessionId $script:claim.sessionId 'Candidate session identity changed.'
  Assert-Equal $Event.pairEpoch $script:claim.pairEpoch 'Candidate pair epoch changed.'
  Assert-Equal $Event.snapshotSequence $script:expectedSnapshot.sequence 'Candidate snapshot sequence changed.'
  Assert-Equal $Event.baseEntryId $script:expectedSnapshot.entries[-1].id 'Candidate base entry changed.'
  Assert-Equal $Event.modelId $ModelId 'Candidate model ID changed.'
  Assert-True ($Event.branchCount -in @(1, 2)) 'Candidate set branch count is invalid.'
  Assert-True ($Event.branchIndex -ge 0 -and $Event.branchIndex -lt $Event.branchCount) 'Candidate branch index is invalid.'
  Assert-True ($Event.requestedTokensTotal -le 256) 'Candidate set requested token limit exceeded 256.'
}

function Read-Generation([hashtable]$Stream, [int]$Generation, [string]$BranchId = '', [int]$BranchIndex = -1, [int]$TimeoutMilliseconds = 120000, [string]$SetId = '') {
  while ($true) {
    $event = $null
    for ($index = 0; $index -lt $Stream.BufferedEvents.Count; $index++) {
      $buffered = $Stream.BufferedEvents[$index]
      if ($buffered.setGeneration -lt $Generation) {
        $Stream.BufferedEvents.RemoveAt($index)
        $index--
        continue
      }
      Assert-GenerationIdentity $buffered $Generation $SetId
      if (($BranchId -and $buffered.branchId -ne $BranchId) -or
          ($BranchIndex -ge 0 -and $buffered.branchIndex -ne $BranchIndex)) { continue }
      $event = $buffered
      $Stream.BufferedEvents.RemoveAt($index)
      break
    }
    if ($null -eq $event) {
      $candidate = Read-SseCandidate $Stream $TimeoutMilliseconds
      if ($candidate.setGeneration -lt $Generation) { continue }
      Assert-GenerationIdentity $candidate $Generation $SetId
      if (($BranchId -and $candidate.branchId -ne $BranchId) -or
          ($BranchIndex -ge 0 -and $candidate.branchIndex -ne $BranchIndex)) {
        if ($SetId) {
          if ($Stream.BufferedEvents.Count -ge 2048) { throw 'The candidate SSE branch buffer exceeded the set event limit.' }
          $Stream.BufferedEvents.Add($candidate)
        }
        continue
      }
      $event = $candidate
    }
    return $event
  }
}

function Invoke-PiCandidateCompletionBarrier([string]$SetId, [int]$Generation, [string]$BranchId, [int]$BranchIndex, [string]$ExpectedState, [switch]$ReturnEvent) {
  $barrier = Invoke-RpcResponse @{ type = 'prompt'; message = '/baobab cancel' }
  Assert-True $barrier.success 'Pi did not finish candidate-set cleanup after its terminal event.'
  $stream = Open-Sse $script:claim.capability
  try {
    $replay = Read-Generation $stream $Generation $BranchId $BranchIndex -SetId $SetId
    Assert-Equal $replay.setId $SetId 'Replay restored a different candidate set.'
    Assert-Equal $replay.state $ExpectedState 'The cleanup barrier changed the branch terminal state.'
    Assert-True $replay.replay 'The post-cleanup browser stream did not restore the current terminal branch.'
  } finally { Close-Sse $stream }
  Invoke-PiProviderProbe 'catalog' '' 'absent'
  if ($ReturnEvent) { return $replay }
}

function Invoke-CandidateToTerminal([string]$Capability, [string]$Endpoint, [int]$ExpectedGeneration, [string]$ExpectedState) {
  $stream = Open-Sse $Capability
  try {
    if (-not $script:candidateWindowStart) { $script:candidateWindowStart = [DateTime]::UtcNow }
    Invoke-PiPrompt "/baobab candidate $Endpoint $ModelId $OutputTokens"
    $text = [System.Text.StringBuilder]::new()
    $setId = ''
    $branchId = ''
    $sawPending = $false
    $sawStreaming = $false
    $lastSequence = -1
    while ($true) {
      $event = Read-Generation $stream $ExpectedGeneration $branchId 0
      if (-not $setId) { $setId = $event.setId }
      if (-not $branchId) { $branchId = $event.branchId }
      Assert-Equal $event.setId $setId 'Candidate set ID changed within a branch.'
      Assert-Equal $event.branchSequence ($lastSequence + 1) 'Candidate branch event sequence was not monotonic.'
      $lastSequence = $event.branchSequence
      if ($event.state -eq 'pending') { $sawPending = $true }
      if ($event.state -eq 'streaming') { $sawStreaming = $true; if ($event.delta) { [void]$text.Append([string]$event.delta) } }
      if ($event.state -in @('completed', 'cancelled', 'error')) {
        Assert-True $sawPending 'The candidate stream omitted its pending state.'
        if ($ExpectedState -eq 'completed') {
          Assert-True $sawStreaming 'The candidate returned no stream deltas.'
          Assert-True ($text.Length -gt 0) 'The candidate returned no text.'
        }
        Assert-Equal $event.state $ExpectedState 'The candidate branch reached an unexpected terminal state.'
        if ($ExpectedState -in @('completed', 'error')) {
          Invoke-PiCandidateCompletionBarrier $setId $ExpectedGeneration $branchId 0 $ExpectedState
        }
        return @{ Event = $event; SetId = $setId; BranchId = $branchId; TextBytes = [System.Text.Encoding]::UTF8.GetByteCount($text.ToString()); SawStreaming = $sawStreaming }
      }
    }
  } finally { Close-Sse $stream }
}

function Start-LoopbackStreamingFixture([string]$Mode = 'stream') {
  $ports = @()
  for ($index = 0; $index -lt 2; $index++) {
    $probe = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, 0)
    $probe.Start()
    $ports += $probe.LocalEndpoint.Port
    $probe.Stop()
  }
  if ($ports[0] -eq $ports[1]) { throw 'Could not reserve distinct loopback ports for the synthetic streaming fixture.' }
  $server = [AgentBaobabLoopbackFixture]::new($ports[0], $ports[1], $Mode, $ModelId, $OutputTokens)
  $script:fixtureServer = $server
  $server.Start()
  return @{ Server = $server; Endpoint = "http://127.0.0.1:$($ports[0])" }
}

function Stop-LoopbackStreamingFixture($Fixture) {
  if (-not $Fixture -or -not $Fixture.Server) { return }
  $Fixture.Server.Dispose()
  if ($Fixture.Server.IsListening -or $Fixture.Server.WorkerAlive) { throw 'The synthetic streaming fixture listener or worker remained active after cleanup.' }
  if ([object]::ReferenceEquals($script:fixtureServer, $Fixture.Server)) { $script:fixtureServer = $null }
}

function Assert-LoopbackStreamAborted($Server) {
  $stopAt = [DateTime]::UtcNow.AddSeconds(5)
  while ($Server.AbortedStreamCount -eq 0 -and [DateTime]::UtcNow -lt $stopAt) {
    Maintain-TestBrowserLease
    Start-Sleep -Milliseconds 100
  }
  Assert-Equal $Server.StreamingRequestCount 1 'Pi did not open exactly one synthetic provider stream.'
  Assert-Equal $Server.AbortedStreamCount 1 'Cancellation did not close the synthetic provider response.'
  Assert-Equal $Server.CompletedStreamCount 0 'The synthetic provider stream completed naturally before cancellation.'
  Assert-Equal $Server.StreamFailureCount 0 'The synthetic provider fixture encountered an unexpected server-side failure.'
  Add-RunnerEvent 'synthetic_provider_fixture' -State 'cancelled' -Outcome 'one_request_aborted_without_natural_completion'
}

function Assert-LoopbackBranchCancelThenSiblingCompletes($Server) {
  $stopAt = [DateTime]::UtcNow.AddSeconds(20)
  while (($Server.AbortedStreamCount -eq 0 -or $Server.CompletedStreamCount -eq 0) -and [DateTime]::UtcNow -lt $stopAt) {
    Maintain-TestBrowserLease
    Start-Sleep -Milliseconds 100
  }
  Assert-Equal $Server.StreamingRequestCount 2 'A branch cancel did not allow exactly one sibling request.'
  Assert-Equal $Server.AbortedStreamCount 1 'The cancelled branch transport was not aborted.'
  Assert-Equal $Server.CompletedStreamCount 1 'The sibling branch did not complete normally.'
  Assert-Equal $Server.RejectedStreamCount 0 'The sibling fixture request was rejected.'
  Assert-Equal $Server.StreamFailureCount 0 'The synthetic provider fixture encountered an unexpected server-side failure.'
  Add-RunnerEvent 'synthetic_provider_fixture' -State 'branch_cancelled_sibling_completed' -Outcome 'one_abort_one_completion'
}

function Assert-LoopbackBranchFailureThenSiblingCompletes($Server) {
  $stopAt = [DateTime]::UtcNow.AddSeconds(20)
  while ($Server.CompletedStreamCount -eq 0 -and [DateTime]::UtcNow -lt $stopAt) {
    Maintain-TestBrowserLease
    Start-Sleep -Milliseconds 100
  }
  Assert-Equal $Server.StreamingRequestCount 2 'A branch failure did not allow exactly one sibling request.'
  Assert-Equal $Server.RejectedStreamCount 1 'The synthetic fixture did not reject Branch 1 exactly once.'
  Assert-Equal $Server.AbortedStreamCount 0 'The failed branch was counted as a transport cancellation.'
  Assert-Equal $Server.CompletedStreamCount 1 'The sibling branch did not complete normally after failure.'
  Assert-Equal $Server.StreamFailureCount 0 'The synthetic provider fixture encountered an unexpected server-side failure.'
  Add-RunnerEvent 'synthetic_provider_fixture' -State 'branch_failed_sibling_completed' -Outcome 'one_rejection_one_completion'
}

function Assert-LoopbackTimeouts($Server) {
  $stopAt = [DateTime]::UtcNow.AddSeconds(10)
  while ($Server.AbortedStreamCount -lt 2 -and [DateTime]::UtcNow -lt $stopAt) {
    Maintain-TestBrowserLease
    Start-Sleep -Milliseconds 100
  }
  Assert-Equal $Server.StreamingRequestCount 2 'The timeout scenario did not start both sequential requests.'
  Assert-Equal $Server.AbortedStreamCount 2 'A timed-out provider request was not aborted.'
  Assert-Equal $Server.CompletedStreamCount 0 'A timeout fixture stream completed naturally.'
  Assert-Equal $Server.StreamFailureCount 0 'The timeout fixture reported an unexpected server failure.'
  Add-RunnerEvent 'synthetic_provider_fixture' -State 'branch_and_set_timeout' -Outcome 'two_aborts_no_completion'
}

function Read-FirstCandidateDelta([hashtable]$Stream, [int]$Generation, [string]$BranchId = '', [int]$BranchIndex = 0, [string]$SetId = '') {
  while ($true) {
    $event = Read-Generation $Stream $Generation $BranchId $BranchIndex -SetId $SetId
    if ($event.state -eq 'streaming') { return $event }
    if ($event.state -in @('completed', 'cancelled', 'error')) {
      throw 'The synthetic candidate branch terminated before its first delta.'
    }
  }
}

function Test-SyntheticCandidateCancellation([int]$Generation, [switch]$RejectSecondCommand) {
  $script:phase = 'synthetic-branch-cancel-sibling-completion'
  $fixture = Start-LoopbackStreamingFixture
  $stream = $null
  try {
    if (-not $script:candidateWindowStart) { $script:candidateWindowStart = [DateTime]::UtcNow }
    $stream = Open-Sse $script:claim.capability
    Invoke-PiPrompt "/baobab candidate $($fixture.Endpoint) $ModelId $OutputTokens --branches 2"
    $first = Read-Generation $stream $Generation '' 0
    $setId = $first.setId
    $firstBranchId = $first.branchId
    Assert-Equal $first.state 'pending' 'Branch 1 did not start pending.'
    $second = Read-Generation $stream $Generation '' 1 -SetId $setId
    $secondBranchId = $second.branchId
    Assert-Equal $second.setId $setId 'Sibling branches did not use the same set.'
    Assert-Equal $second.state 'queued' 'Branch 2 did not remain queued while Branch 1 was active.'
    Assert-Equal $second.snapshotSequence $first.snapshotSequence 'Sibling branches did not use the same snapshot sequence.'
    Assert-Equal $second.baseEntryId $first.baseEntryId 'Sibling branches did not use the same base entry.'
    $firstDelta = Read-FirstCandidateDelta $stream $Generation $firstBranchId 0 $setId
    Assert-Equal $firstDelta.state 'streaming' 'Branch 1 did not start streaming before cancellation.'
    if ($RejectSecondCommand) {
      $eventStart = $script:runnerEvents.Count
      Invoke-PiPrompt "/baobab candidate $($fixture.Endpoint) $ModelId $OutputTokens"
      $metadata = @($script:runnerEvents.ToArray() | Select-Object -Skip $eventStart)
      $activeWarnings = @($metadata | Where-Object { $_.kind -eq 'pi_extension_ui' -and $_.warningCode -eq 'candidate_set_already_active' })
      Assert-Equal $activeWarnings.Count 1 'Pi did not identify the rejected second candidate command.'
      Assert-Equal $fixture.Server.StreamingRequestCount 1 'The rejected second command opened another provider request.'
      $stillActive = Read-Generation $stream $Generation $firstBranchId 0 -SetId $setId
      Assert-Equal $stillActive.state 'streaming' 'The rejected command replaced or ended the active branch.'
      Assert-Equal $stillActive.setId $setId 'The rejected command changed the active set identity.'
    }
    $response = Send-BrowserCancel $script:claim.capability $script:claim.pairingId $setId $Generation $script:claim.pairEpoch $firstBranchId
    Assert-Equal $response.Status 204 'The browser capability could not cancel the active synthetic branch.'
    $firstTerminal = Read-Generation $stream $Generation $firstBranchId 0 -SetId $setId
    while ($firstTerminal.state -notin @('cancelled', 'error', 'completed')) {
      $firstTerminal = Read-Generation $stream $Generation $firstBranchId 0 -SetId $setId
    }
    Assert-Equal $firstTerminal.state 'cancelled' 'Branch 1 did not reach the cancelled state.'
    $secondText = [System.Text.StringBuilder]::new()
    $lastSecondSequence = $second.branchSequence
    $secondTerminal = Read-Generation $stream $Generation $secondBranchId 1 -SetId $setId
    while ($secondTerminal.state -notin @('completed', 'cancelled', 'error')) {
      Assert-Equal $secondTerminal.branchSequence ($lastSecondSequence + 1) 'Branch 2 event sequence was not contiguous.'
      $lastSecondSequence = $secondTerminal.branchSequence
      if ($secondTerminal.state -eq 'streaming' -and $secondTerminal.delta) { [void]$secondText.Append([string]$secondTerminal.delta) }
      $secondTerminal = Read-Generation $stream $Generation $secondBranchId 1 -SetId $setId
    }
    Assert-Equal $secondTerminal.branchSequence ($lastSecondSequence + 1) 'Branch 2 terminal sequence was not contiguous.'
    Assert-Equal $secondTerminal.state 'completed' 'Branch 2 did not complete after Branch 1 cancellation.'
    Assert-True ($secondText.Length -gt 0) 'Branch 2 emitted no candidate text deltas.'
    Invoke-PiCandidateCompletionBarrier $setId $Generation $secondBranchId 1 'completed'
    Assert-LoopbackBranchCancelThenSiblingCompletes $fixture.Server
  } finally {
    if ($stream) { Close-Sse $stream }
    Stop-LoopbackStreamingFixture $fixture
  }
}

function Test-SyntheticCandidateFailureSibling([int]$Generation) {
  $script:phase = 'synthetic-branch-failure-sibling-completion'
  $fixture = Start-LoopbackStreamingFixture 'branch-failure'
  $stream = $null
  try {
    $stream = Open-Sse $script:claim.capability
    Invoke-PiPrompt "/baobab candidate $($fixture.Endpoint) $ModelId $OutputTokens --branches 2"
    $first = Read-Generation $stream $Generation '' 0
    $setId = $first.setId
    $firstBranchId = $first.branchId
    Assert-Equal $first.state 'pending' 'Branch 1 did not start pending.'
    $secondQueued = Read-Generation $stream $Generation '' 1 -SetId $setId
    $secondBranchId = $secondQueued.branchId
    Assert-Equal $secondQueued.state 'queued' 'Branch 2 did not queue behind Branch 1.'
    Assert-Equal $secondQueued.setId $setId 'Sibling branches did not use one candidate set.'
    Assert-Equal $secondQueued.baseEntryId $first.baseEntryId 'Sibling branches did not use one captured base entry.'
    Assert-Equal $secondQueued.snapshotSequence $first.snapshotSequence 'Sibling branches did not use one snapshot sequence.'

    $firstTerminal = Read-Generation $stream $Generation $firstBranchId 0 -SetId $setId
    while ($firstTerminal.state -notin @('error', 'cancelled', 'completed')) {
      $firstTerminal = Read-Generation $stream $Generation $firstBranchId 0 -SetId $setId
    }
    Assert-Equal $firstTerminal.state 'error' 'The synthetic first provider request did not fail.'
    Assert-Equal $firstTerminal.errorCode 'provider_error' 'The failed branch returned an unexpected error code.'

    $text = [System.Text.StringBuilder]::new()
    $secondTerminal = Read-Generation $stream $Generation $secondBranchId 1 -SetId $setId
    Assert-Equal $secondTerminal.state 'pending' 'Branch 2 did not start after Branch 1 failed.'
    $sawStreaming = $false
    while ($secondTerminal.state -notin @('completed', 'cancelled', 'error')) {
      if ($secondTerminal.state -eq 'streaming' -and $secondTerminal.delta) {
        $sawStreaming = $true
        [void]$text.Append([string]$secondTerminal.delta)
      }
      $secondTerminal = Read-Generation $stream $Generation $secondBranchId 1 -SetId $setId
    }
    if ($secondTerminal.state -eq 'streaming' -and $secondTerminal.delta) {
      $sawStreaming = $true
      [void]$text.Append([string]$secondTerminal.delta)
    }
    Assert-Equal $secondTerminal.state 'completed' 'Branch 2 did not complete after Branch 1 failed.'
    Assert-True $sawStreaming 'Branch 2 did not stream after Branch 1 failed.'
    Assert-True ($text.Length -gt 0) 'The sibling branch returned no streamed output.'
    Invoke-PiCandidateCompletionBarrier $setId $Generation $secondBranchId 1 'completed'
    Assert-LoopbackBranchFailureThenSiblingCompletes $fixture.Server
  } finally {
    if ($stream) { Close-Sse $stream }
    Stop-LoopbackStreamingFixture $fixture
  }
}

function Test-SyntheticPartialOutputProviderFailure([int]$Generation) {
  $script:phase = 'synthetic-partial-output-terminal-failure'
  $fixture = Start-LoopbackStreamingFixture 'branch-partial-failure'
  $stream = $null
  try {
    $stream = Open-Sse $script:claim.capability
    Invoke-PiPrompt "/baobab candidate $($fixture.Endpoint) $ModelId $OutputTokens"
    $pending = Read-Generation $stream $Generation '' 0
    $setId = $pending.setId
    $branchId = $pending.branchId
    Assert-Equal $pending.state 'pending' 'The partial-failure branch did not start pending.'

    $partial = Read-FirstCandidateDelta $stream $Generation $branchId 0 -SetId $setId
    Assert-Equal $partial.state 'streaming' 'The fixture did not publish its initial partial output.'
    Assert-Equal $partial.delta 'partial-A' 'The fixture partial output changed.'
    Assert-Equal $partial.branchSequence 1 'The partial output sequence was not contiguous.'

    $terminal = Read-Generation $stream $Generation $branchId 0 -SetId $setId
    Assert-Equal $terminal.state 'error' 'The provider error did not terminalize the partial branch.'
    Assert-Equal $terminal.errorCode 'provider_error' 'The partial branch failure code was incorrect.'
    Assert-Equal $terminal.branchSequence 2 'The failure terminal sequence was not contiguous.'
    Assert-Equal $terminal.branchId $branchId 'The failure terminal changed branch identity.'

    $replay = Invoke-PiCandidateCompletionBarrier $setId $Generation $branchId 0 'error' -ReturnEvent
    Assert-True $replay.replay 'The terminal failure did not produce a replay record.'
    Assert-Equal $replay.branchId $branchId 'The replay changed branch identity.'
    Assert-Equal $replay.branchIndex 0 'The replay changed branch order.'
    Assert-Equal $replay.branchSequence 2 'The replay changed terminal sequence.'
    Assert-Equal $replay.state 'error' 'The replay changed the terminal failure state.'
    Assert-Equal $replay.errorCode 'provider_error' 'The replay changed the failure code.'
    Assert-Equal $replay.text 'partial-A' 'The terminal replay did not preserve partial output.'

    Assert-Equal $fixture.Server.StreamingRequestCount 1 'The partial failure fixture opened an unexpected provider request.'
    Assert-Equal $fixture.Server.ProviderErrorStreamCount 1 'The fixture did not emit exactly one streamed provider error.'
    Assert-Equal $fixture.Server.CompletedStreamCount 0 'The partial-failure branch completed normally.'
    Assert-Equal $fixture.Server.StreamFailureCount 0 'The partial failure fixture had an unexpected server error.'
    Add-RunnerEvent 'synthetic_provider_fixture' -State 'error' -Outcome 'one_delta_then_provider_error_partial_replayed' -Generation $Generation -Sequence $replay.branchSequence -Replay $true -BranchIndex 0
  } finally {
    if ($stream) { Close-Sse $stream }
    Stop-LoopbackStreamingFixture $fixture
  }
}

function Test-SyntheticCandidateSetStop([int]$Generation) {
  $script:phase = 'synthetic-whole-set-stop'
  $fixture = Start-LoopbackStreamingFixture
  $stream = $null
  try {
    $stream = Open-Sse $script:claim.capability
    Invoke-PiPrompt "/baobab candidate $($fixture.Endpoint) $ModelId $OutputTokens --branches 2"
    $first = Read-Generation $stream $Generation '' 0
    $setId = $first.setId
    $firstBranchId = $first.branchId
    Assert-Equal $first.state 'pending' 'Branch 1 did not start pending.'
    $secondQueued = Read-Generation $stream $Generation '' 1 -SetId $setId
    $secondBranchId = $secondQueued.branchId
    Assert-Equal $secondQueued.state 'queued' 'Branch 2 did not queue before the whole-set stop.'
    $null = Read-FirstCandidateDelta $stream $Generation $firstBranchId 0 $setId
    $stop = Invoke-RpcResponse @{ type = 'prompt'; message = '/baobab cancel' }
    Assert-True $stop.success 'Pi /baobab cancel did not stop the candidate set.'
    $firstTerminal = Read-Generation $stream $Generation $firstBranchId 0 -SetId $setId
    while ($firstTerminal.state -notin @('cancelled', 'error', 'completed')) {
      $firstTerminal = Read-Generation $stream $Generation $firstBranchId 0 -SetId $setId
    }
    Assert-Equal $firstTerminal.state 'cancelled' 'Whole-set stop did not cancel the active branch.'
    $secondTerminal = Read-Generation $stream $Generation $secondBranchId 1 -SetId $setId
    while ($secondTerminal.state -notin @('cancelled', 'error', 'completed')) {
      $secondTerminal = Read-Generation $stream $Generation $secondBranchId 1 -SetId $setId
    }
    Assert-Equal $secondTerminal.state 'cancelled' 'Whole-set stop did not cancel the queued branch.'
    Assert-True ($fixture.Server.StreamingRequestCount -eq 1) 'The queued branch started after whole-set stop.'
    Assert-LoopbackStreamAborted $fixture.Server
    Invoke-PiProviderProbe 'catalog' '' 'absent'
  } finally {
    if ($stream) { Close-Sse $stream }
    Stop-LoopbackStreamingFixture $fixture
  }
}

function Test-SyntheticCandidateTimeouts([int]$Generation) {
  $script:phase = 'synthetic-branch-and-set-timeouts'
  $retentionPair = New-SyntheticApiPair
  $retentionSetId = [guid]::NewGuid().ToString()
  $retentionBranchId = [guid]::NewGuid().ToString()
  Assert-Equal (Send-CandidateSetStart $retentionPair $retentionSetId 1 @($retentionBranchId)).Status 204 'The terminal retention fixture did not start.'
  Assert-Equal (Send-CandidateEvent $retentionPair $retentionSetId 1 $retentionBranchId 0 1 'streaming' 1 1 'retained until expiry').Status 204 'The terminal retention fixture did not stream.'
  Assert-Equal (Send-CandidateEvent $retentionPair $retentionSetId 1 $retentionBranchId 0 2 'completed' 1 1).Status 204 'The terminal retention fixture did not complete.'
  $retentionStartStatus = Get-CandidateSetStatus $retentionPair $retentionSetId 1
  Assert-Equal $retentionStartStatus.Value.state 'completed' 'The terminal retention fixture did not retain its terminal state.'
  Assert-Equal $retentionStartStatus.Value.totalBytes 21 'The terminal retention fixture text size was unexpected.'
  $fixture = Start-LoopbackStreamingFixture 'stall'
  $stream = $null
  try {
    $stream = Open-Sse $script:claim.capability
    Invoke-PiPrompt "/baobab candidate $($fixture.Endpoint) $ModelId $OutputTokens --branches 2"
    $first = Read-Generation $stream $Generation '' 0
    $setId = $first.setId
    $firstBranchId = $first.branchId
    Assert-Equal $first.state 'pending' 'Branch 1 did not start pending.'
    $secondQueued = Read-Generation $stream $Generation '' 1 -SetId $setId
    $secondBranchId = $secondQueued.branchId
    Assert-Equal $secondQueued.state 'queued' 'Branch 2 did not queue behind Branch 1.'
    $firstTerminal = Read-Generation $stream $Generation $firstBranchId 0 130000 $setId
    while ($firstTerminal.state -notin @('error', 'cancelled', 'completed')) {
      $firstTerminal = Read-Generation $stream $Generation $firstBranchId 0 130000 $setId
    }
    Assert-Equal $firstTerminal.state 'error' 'The first branch timeout did not produce an error state.'
    Assert-Equal $firstTerminal.errorCode 'branch_timeout' 'Branch timeout did not use its distinct error code.'
    $secondStart = Read-Generation $stream $Generation $secondBranchId 1 130000 $setId
    Assert-Equal $secondStart.state 'pending' 'The sibling did not start after the branch timeout.'
    $secondTerminal = Read-Generation $stream $Generation $secondBranchId 1 130000 $setId
    while ($secondTerminal.state -notin @('error', 'cancelled', 'completed')) {
      $secondTerminal = Read-Generation $stream $Generation $secondBranchId 1 130000 $setId
    }
    Assert-Equal $secondTerminal.state 'error' 'The whole set timeout did not stop the active sibling.'
    Assert-Equal $secondTerminal.errorCode 'set_timeout' 'Set timeout did not use its distinct error code.'
    Assert-Equal $secondTerminal.setState 'error' 'The candidate set did not reach its error terminal state.'
    $expiredBranchOne = Read-Generation $stream $Generation $firstBranchId 0 -SetId $setId
    $expiredBranchTwo = Read-Generation $stream $Generation $secondBranchId 1 -SetId $setId
    Assert-Equal $expiredBranchOne.state 'error' 'The active SSE did not retain Branch 1 terminal status.'
    Assert-Equal $expiredBranchOne.errorCode 'branch_timeout' 'Output expiry changed Branch 1 terminal status.'
    Assert-Equal $expiredBranchTwo.state 'error' 'The active SSE did not retain Branch 2 terminal status.'
    Assert-Equal $expiredBranchTwo.errorCode 'set_timeout' 'Output expiry changed Branch 2 terminal status.'
    Assert-True ($expiredBranchOne.replay -and $expiredBranchTwo.replay) 'Output expiry did not replay both terminal branch records.'
    Assert-True ($expiredBranchOne.outputExpired -and $expiredBranchTwo.outputExpired) 'The active SSE did not mark both branches expired.'
    Assert-Equal $expiredBranchOne.text '' 'Branch 1 output remained on the active SSE after expiry.'
    Assert-Equal $expiredBranchTwo.text '' 'Branch 2 output remained on the active SSE after expiry.'
    $expiredReplay = Invoke-PiCandidateCompletionBarrier $setId $Generation $secondBranchId 1 'error' -ReturnEvent
    Assert-True $expiredReplay.outputExpired 'The set deadline did not expire retained candidate text.'
    Assert-Equal $expiredReplay.text '' 'The expired set replayed candidate output.'
    Assert-True ($expiredReplay.replay -and $expiredReplay.setState -eq 'error') 'Reconnect did not retain terminal set status after output expiry.'
    $retentionStatus = Get-CandidateSetStatus $retentionPair $retentionSetId 1
    Assert-Equal $retentionStatus.Status 200 'The completed set status disappeared after output expiry.'
    Assert-Equal $retentionStatus.Value.state 'completed' 'Output expiry changed the completed set state.'
    Assert-True $retentionStatus.Value.outputExpired 'A completed set did not expire its output at its original deadline.'
    Assert-Equal $retentionStatus.Value.totalBytes 0 'A completed set retained bytes after its original deadline.'
    Assert-Equal $retentionStatus.Value.branches[0].state 'completed' 'Output expiry did not retain the completed branch state.'
    $lateExpiredEvent = Send-CandidateEvent $retentionPair $retentionSetId 1 $retentionBranchId 0 3 'streaming' 1 1 'late expired text'
    Assert-Equal $lateExpiredEvent.Status 410 'The server accepted a late event from an expired completed set.'
    Assert-Equal (Send-Api 'POST' '/sessions/revoke' $retentionPair.Claim.capability $null).Status 204 'The retention pair did not revoke after its expiry check.'
    $retentionPair.Revoked = $true
    Assert-LoopbackTimeouts $fixture.Server
  } finally {
    if ($stream) { Close-Sse $stream }
    Stop-LoopbackStreamingFixture $fixture
  }
}

function Test-SyntheticCandidateSetDisable([int]$Generation) {
  $script:phase = 'synthetic-disable-cancels-set'
  $fixture = Start-LoopbackStreamingFixture
  $stream = $null
  try {
    $stream = Open-Sse $script:claim.capability
    Invoke-PiPrompt "/baobab candidate $($fixture.Endpoint) $ModelId $OutputTokens --branches 2"
    $first = Read-Generation $stream $Generation '' 0
    $setId = $first.setId
    $firstBranchId = $first.branchId
    Assert-Equal $first.state 'pending' 'Branch 1 did not start pending.'
    $second = Read-Generation $stream $Generation '' 1 -SetId $setId
    Assert-Equal $second.state 'queued' 'Branch 2 did not queue before disable.'
    $null = Read-FirstCandidateDelta $stream $Generation $firstBranchId 0 $setId
    $disabled = Invoke-RpcResponse @{ type = 'prompt'; message = '/baobab disable' }
    Assert-True $disabled.success 'Pi did not finish disabling while a candidate set was active.'
    $script:claimRevoked = $true
    Assert-Equal $setId $second.setId 'Disable crossed candidate-set identities.'
    Assert-Equal (Send-Api 'GET' '/sessions/snapshot' $script:claim.capability $null).Status 401 'Disabled Pi session sync still exposed its snapshot.'
    Invoke-PiProviderProbe 'catalog' '' 'absent'
    Assert-LoopbackStreamAborted $fixture.Server
    Add-RunnerEvent 'candidate_set_disable' -State 'revoked' -Outcome 'active_aborted_queue_not_started'
  } finally {
    if ($stream) { Close-Sse $stream }
    Stop-LoopbackStreamingFixture $fixture
  }
}

function New-SyntheticApiPair {
  $code = (New-HexSecret 16).ToUpperInvariant()
  $bridge = New-HexSecret 32
  $pairingId = [guid]::NewGuid().ToString()
  $bridgeId = [guid]::NewGuid().ToString()
  $sessionId = [guid]::NewGuid().ToString()
  $registered = Send-Api 'POST' '/pairings' '' @{
    protocolVersion = 1
    pairingId = $pairingId
    bridgeId = $bridgeId
    sessionId = $sessionId
    pairingCodeHash = (Get-Sha256 $code)
    bridgeTokenHash = (Get-Sha256 $bridge)
  }
  Assert-Equal $registered.Status 201 'The synthetic API pair could not register.'
  $claimed = Send-Api 'POST' '/pairings/claim' '' @{ code = $code; consentToVisibleText = $true; consentVersion = 1 }
  Assert-Equal $claimed.Status 200 'The synthetic API pair could not claim consent.'
  $claim = $claimed.Value
  $snapshot = @{
    protocolVersion = 1; pairingId = $pairingId; bridgeId = $bridgeId; sessionId = $sessionId
    pairEpoch = $claim.pairEpoch; sequence = 1; state = 'idle'; entryCount = 1
    entries = @(@{ id = 'synthetic-base'; parentId = $null; role = 'user'; text = 'Synthetic visible test text.' })
  }
  $sent = Send-Api 'POST' '/sessions/snapshot' $bridge $snapshot
  Assert-Equal $sent.Status 204 'The synthetic API snapshot did not publish.'
  $pair = @{
    PairingId = $pairingId
    BridgeId = $bridgeId
    SessionId = $sessionId
    Epoch = $claim.pairEpoch
    Bridge = $bridge
    Claim = $claim
    Revoked = $false
    BridgeHeartbeatDueAt = [DateTime]::UtcNow.AddSeconds(25)
    BrowserHeartbeatDueAt = [DateTime]::UtcNow.AddSeconds(25)
  }
  $script:syntheticPairs.Add($pair)
  return $pair
}

function Send-CandidateSetStart($Pair, [string]$SetId, [int]$Generation, [string[]]$BranchIds, [int]$TokensPerBranch = 1) {
  Maintain-SyntheticPairLease $Pair
  if (-not $script:candidateWindowStart) { $script:candidateWindowStart = [DateTime]::UtcNow }
  $body = @{
    protocolVersion = 1; pairingId = $Pair.PairingId; bridgeId = $Pair.BridgeId; sessionId = $Pair.SessionId
    pairEpoch = $Pair.Epoch; setId = $SetId; setGeneration = $Generation
    baseEntryId = 'synthetic-base'; snapshotSequence = 1
    branchId = $BranchIds[0]; branchIndex = 0; branchCount = $BranchIds.Count; branchSequence = 0; state = 'pending'
    modelId = $ModelId; requestedTokensPerBranch = $TokensPerBranch; requestedTokensTotal = $TokensPerBranch * $BranchIds.Count
    branchIds = $BranchIds
  }
  return Send-Api 'POST' '/sessions/candidates/events' $Pair.Bridge $body
}

function Send-CandidateEvent($Pair, [string]$SetId, [int]$Generation, [string]$BranchId, [int]$BranchIndex, [int]$Sequence, [string]$State, [int]$TokensPerBranch = 1, [int]$BranchCount = 1, [string]$Delta = '', [string]$ErrorCode = '', [switch]$StopSet, [string[]]$BranchIds, [switch]$NoDiagnostic) {
  Maintain-SyntheticPairLease $Pair
  if ($State -eq 'pending' -and -not $script:candidateWindowStart) { $script:candidateWindowStart = [DateTime]::UtcNow }
  $body = @{
    protocolVersion = 1; pairingId = $Pair.PairingId; bridgeId = $Pair.BridgeId; sessionId = $Pair.SessionId
    pairEpoch = $Pair.Epoch; setId = $SetId; setGeneration = $Generation
    baseEntryId = 'synthetic-base'; snapshotSequence = 1
    branchId = $BranchId; branchIndex = $BranchIndex; branchCount = $BranchCount
    branchSequence = $Sequence; state = $State; modelId = $ModelId
    requestedTokensPerBranch = $TokensPerBranch; requestedTokensTotal = $TokensPerBranch * $BranchCount
  }
  if ($BranchIds) { $body.branchIds = $BranchIds }
  if ($StopSet) { $body.stopSet = $true }
  if ($Delta) { $body.delta = $Delta }
  if ($ErrorCode) { $body.errorCode = $ErrorCode }
  return Send-Api 'POST' '/sessions/candidates/events' $Pair.Bridge $body -NoDiagnostic:$NoDiagnostic
}

function Send-BrowserCancel($Capability, $PairingId, $SetId, $Generation, $Epoch, [string]$BranchId = '', [switch]$StopSet) {
  $pair = @($script:syntheticPairs | Where-Object { $_.PairingId -eq $PairingId } | Select-Object -First 1)
  if ($pair.Count -gt 0) { Maintain-SyntheticPairLease $pair[0] }
  $now = [DateTime]::UtcNow
  if (-not $script:cancelWindowStart -or ($now - $script:cancelWindowStart).TotalSeconds -ge $script:rateLimitWindowSeconds) {
    $script:cancelWindowStart = $now
    $script:cancelWindowCount = 0
  }
  $script:cancelWindowCount++
  $body = @{ pairingId = $PairingId; setId = $SetId; setGeneration = $Generation; pairEpoch = $Epoch }
  if ($StopSet) { $body.stopSet = $true } elseif ($BranchId) { $body.branchId = $BranchId }
  return Send-Api 'POST' '/sessions/candidates/cancel' $Capability $body
}

function Get-CandidateSetStatus($Pair, [string]$SetId, [int]$Generation) {
  Maintain-SyntheticPairLease $Pair
  return Send-Api 'POST' '/sessions/candidates/status' $Pair.Bridge @{
    pairingId = $Pair.PairingId; setId = $SetId; setGeneration = $Generation; pairEpoch = $Pair.Epoch
  }
}

function Test-CandidateSetApiBoundaries {
  $script:phase = 'candidate-set-api-identity-queue-replay'
  $pair = New-SyntheticApiPair
  $setId = [guid]::NewGuid().ToString()
  $branchIds = @([guid]::NewGuid().ToString(), [guid]::NewGuid().ToString())
  Assert-Equal (Send-CandidateSetStart $pair $setId 1 $branchIds 2).Status 204 'The two-branch candidate set did not start.'
  $status = Get-CandidateSetStatus $pair $setId 1
  Assert-Equal $status.Status 200 'The bridge could not read candidate-set status.'
  Assert-Equal $status.Value.branches.Count 2 'The API did not retain both branch records.'
  Assert-Equal $status.Value.branches[0].state 'pending' 'Branch 1 did not start pending.'
  Assert-Equal $status.Value.branches[1].state 'queued' 'Branch 2 did not remain queued.'
  Assert-True ($branchIds[0] -ne $branchIds[1]) 'The candidate branches reused an ID.'

  $queuedCancel = Send-BrowserCancel $pair.Claim.capability $pair.PairingId $setId 1 $pair.Epoch $branchIds[1]
  Assert-Equal $queuedCancel.Status 204 'The browser capability could not cancel only Branch 2.'
  $staleBranch = Send-CandidateEvent $pair $setId 1 $branchIds[1] 1 2 'streaming' 2 2 'late'
  Assert-Equal $staleBranch.Status 409 'A delayed event restored a cancelled branch.'
  $status = Get-CandidateSetStatus $pair $setId 1
  Assert-Equal $status.Value.branches[0].state 'pending' 'Cancelling a queued branch changed its sibling.'
  Assert-Equal $status.Value.branches[1].state 'cancelled' 'The queued branch did not remain cancelled.'

  Assert-Equal (Send-CandidateEvent $pair $setId 1 $branchIds[0] 0 1 'streaming' 2 2 'one').Status 204 'The active sibling did not stream.'
  Assert-Equal (Send-CandidateEvent $pair $setId 1 $branchIds[0] 0 2 'completed' 2 2).Status 204 'The active sibling did not complete.'
  $status = Get-CandidateSetStatus $pair $setId 1
  Assert-Equal $status.Value.state 'completed' 'The set did not retain the completed sibling state.'
  Assert-Equal $status.Value.branches[0].state 'completed' 'The completed sibling was lost.'

  $queuedRaceSetId = [guid]::NewGuid().ToString()
  $queuedRaceBranchIds = @([guid]::NewGuid().ToString(), [guid]::NewGuid().ToString())
  Assert-Equal (Send-CandidateSetStart $pair $queuedRaceSetId 2 $queuedRaceBranchIds 2).Status 204 'The queued-cancel race set did not start.'
  Assert-Equal (Send-CandidateEvent $pair $queuedRaceSetId 2 $queuedRaceBranchIds[0] 0 1 'completed' 2 2).Status 204 'The active branch did not complete before queued cancellation.'
  Assert-Equal (Send-BrowserCancel $pair.Claim.capability $pair.PairingId $queuedRaceSetId 2 $pair.Epoch $queuedRaceBranchIds[1]).Status 204 'The completed sibling did not permit queued-branch cancellation.'
  $queuedRaceStatus = Get-CandidateSetStatus $pair $queuedRaceSetId 2
  Assert-Equal $queuedRaceStatus.Value.state 'completed' 'Cancelling only the queued branch stopped the whole set.'
  Assert-Equal $queuedRaceStatus.Value.branches[0].state 'completed' 'Queued cancellation changed completed sibling state.'
  Assert-Equal $queuedRaceStatus.Value.branches[1].state 'cancelled' 'The queued branch did not remain cancelled.'
  $lateQueuedStart = Send-CandidateEvent $pair $queuedRaceSetId 2 $queuedRaceBranchIds[1] 1 2 'pending' 2 2
  Assert-Equal $lateQueuedStart.Status 410 'A late queued start was not rejected by the retired-set tombstone.'
  Assert-Equal $lateQueuedStart.Value.error 'candidate_set_retired' 'The late queued start returned an unexpected rejection code.'

  $stream = Open-Sse $pair.Claim.capability
  try {
    $replayA = Read-SseCandidate $stream
    $replayB = Read-SseCandidate $stream
    Assert-Equal $replayA.setId $queuedRaceSetId 'Replay returned a different set.'
    Assert-Equal $replayB.setId $queuedRaceSetId 'Sibling replay returned a different set.'
    Assert-True ($replayA.replay -and $replayB.replay) 'The API did not mark both branch snapshots as replay.'
    Assert-True ($replayA.branchId -ne $replayB.branchId) 'Replay returned the same branch twice.'
    Assert-Equal $replayA.state 'completed' 'Replay lost the completed sibling.'
    Assert-Equal $replayB.state 'cancelled' 'Replay restored the cancelled queued branch.'
  } finally { Close-Sse $stream }

  $nextSetId = [guid]::NewGuid().ToString()
  $nextBranchIds = @([guid]::NewGuid().ToString(), [guid]::NewGuid().ToString())
  Assert-Equal (Send-CandidateSetStart $pair $nextSetId 3 $nextBranchIds 2).Status 204 'The next set did not start at a higher set generation.'
  $retiredReplay = Send-CandidateEvent $pair $setId 1 $branchIds[0] 0 3 'streaming' 2 2 'retired'
  Assert-Equal $retiredReplay.Status 410 'A retired set replay was accepted.'
  $status = Get-CandidateSetStatus $pair $nextSetId 3
  Assert-Equal $status.Value.branches[0].state 'pending' 'A stale set event changed the current branch.'
  Assert-Equal $status.Value.branches[1].state 'queued' 'A stale set event erased the current sibling.'

  $stop = Send-BrowserCancel $pair.Claim.capability $pair.PairingId $nextSetId 3 $pair.Epoch -StopSet
  Assert-Equal $stop.Status 204 'Stop all did not stop the candidate set.'
  $status = Get-CandidateSetStatus $pair $nextSetId 3
  Assert-Equal $status.Value.state 'stopping' 'Stop all did not enter the stopping state.'
  Assert-Equal $status.Value.branches[1].state 'cancelled' 'Stop all did not clear the queued branch.'
  Assert-True $status.Value.branches[0].cancelRequested 'Stop all did not request active-branch cancellation.'
  Assert-Equal (Send-CandidateEvent $pair $nextSetId 3 $nextBranchIds[0] 0 2 'cancelled' 2 2 '' 'user_cancelled' -StopSet).Status 204 'The active branch could not confirm set cancellation.'
  $status = Get-CandidateSetStatus $pair $nextSetId 3
  Assert-Equal $status.Value.state 'stopped' 'The candidate set did not reach stopped after provider cleanup.'

  $failureSetId = [guid]::NewGuid().ToString()
  $failureBranchIds = @([guid]::NewGuid().ToString(), [guid]::NewGuid().ToString())
  Assert-Equal (Send-CandidateSetStart $pair $failureSetId 4 $failureBranchIds 2).Status 204 'The active-plus-queued failure set did not start.'
  $failureStream = $null
  try {
    $failureStream = Open-Sse $pair.Claim.capability
    $failureStartA = Read-SseCandidate $failureStream
    $failureStartB = Read-SseCandidate $failureStream
    $failureStart = @($failureStartA, $failureStartB)
    Assert-Equal (@($failureStart | Where-Object { $_.state -eq 'pending' }).Count) 1 'The failure fixture did not begin with one active branch.'
    Assert-Equal (@($failureStart | Where-Object { $_.state -eq 'queued' }).Count) 1 'The failure fixture did not begin with one queued branch.'
    Assert-Equal (Send-CandidateEvent $pair $failureSetId 4 $failureBranchIds[0] 0 1 'error' 2 2 '' 'output_limit' -StopSet).Status 204 'The active-plus-queued aggregate failure was not accepted.'
    $terminalEventA = Read-SseCandidate $failureStream
    $terminalEventB = Read-SseCandidate $failureStream
    $terminalEvents = @($terminalEventA, $terminalEventB)
    $failedBranch = @($terminalEvents | Where-Object { $_.branchIndex -eq 0 })
    $cancelledSibling = @($terminalEvents | Where-Object { $_.branchIndex -eq 1 })
    Assert-Equal $failedBranch.Count 1 'The aggregate failure did not publish one failed active branch.'
    Assert-Equal $failedBranch[0].state 'error' 'The aggregate failure did not terminate the active branch.'
    Assert-Equal $cancelledSibling.Count 1 'The aggregate failure did not publish one queued sibling record.'
    Assert-Equal $cancelledSibling[0].state 'cancelled' 'The aggregate failure did not cancel the queued sibling.'
    $failureStatus = Get-CandidateSetStatus $pair $failureSetId 4
    Assert-Equal $failureStatus.Value.state 'error' 'The aggregate failure set did not reach its terminal error state.'
    Assert-True (@($failureStatus.Value.branches | Where-Object { $_.state -in @('queued', 'pending', 'streaming') }).Count -eq 0) 'The aggregate failure set retained a nonterminal branch.'
  } finally {
    if ($failureStream) { Close-Sse $failureStream }
  }

  Wait-CandidateStartWindow
  $sourceSetId = [guid]::NewGuid().ToString()
  $sourceBranchIds = @([guid]::NewGuid().ToString(), [guid]::NewGuid().ToString())
  Assert-Equal (Send-CandidateSetStart $pair $sourceSetId 5 $sourceBranchIds 2).Status 204 'The superseded set did not start.'
  $replacementSetId = [guid]::NewGuid().ToString()
  $replacementBranchIds = @([guid]::NewGuid().ToString(), [guid]::NewGuid().ToString())
  Assert-Equal (Send-CandidateSetStart $pair $replacementSetId 6 $replacementBranchIds 2).Status 204 'A higher set generation did not retire its active predecessor.'
  $oldSetStatus = Send-Api 'POST' '/sessions/candidates/status' $pair.Bridge @{
    pairingId = $pair.PairingId; setId = $sourceSetId; setGeneration = 5; pairEpoch = $pair.Epoch
  }
  Assert-Equal $oldSetStatus.Status 404 'The superseded set remained current.'
  $oldEvent = Send-CandidateEvent $pair $sourceSetId 5 $sourceBranchIds[0] 0 2 'streaming' 2 2 'retired'
  Assert-Equal $oldEvent.Status 410 'A delayed event from a superseded set was accepted.'
  Assert-Equal (Send-CandidateEvent $pair $replacementSetId 6 $replacementBranchIds[0] 0 1 'streaming' 2 2 'old source text').Status 204 'The source-invalidation fixture did not retain its synthetic text.'
  $sourceStream = $null
  try {
    $sourceStream = Open-Sse $pair.Claim.capability
    $sourceReplayA = Read-SseCandidate $sourceStream
    $sourceReplayB = Read-SseCandidate $sourceStream
    Assert-Equal $sourceReplayA.setId $replacementSetId 'The source fixture replayed a different set.'
    Assert-Equal $sourceReplayA.text 'old source text' 'The source fixture did not retain text before invalidation.'
    Assert-True ($sourceReplayA.replay -and $sourceReplayB.replay) 'The source fixture did not provide complete replay records.'
    $changedSnapshot = @{
      protocolVersion = 1; pairingId = $pair.PairingId; bridgeId = $pair.BridgeId; sessionId = $pair.SessionId
      pairEpoch = $pair.Epoch; sequence = 2; state = 'idle'; entryCount = 1
      entries = @(@{ id = 'synthetic-new-base'; parentId = $null; role = 'user'; text = 'Changed synthetic source.' })
    }
    Assert-Equal (Send-Api 'POST' '/sessions/snapshot' $pair.Bridge $changedSnapshot).Status 204 'The synthetic source change was not accepted.'
    $expiredEvents = @()
    for ($index = 0; $index -lt 4; $index++) { $expiredEvents += Read-SseCandidate $sourceStream }
    $outputExpiredEvents = @($expiredEvents | Where-Object outputExpired)
    Assert-Equal $outputExpiredEvents.Count 2 'Source invalidation did not publish both cleared branch records.'
    Assert-Equal (@($outputExpiredEvents | Where-Object replay).Count) 2 'Source invalidation did not mark both cleared branch records as replay.'
    Assert-True (@($outputExpiredEvents | Where-Object { $_.text -ne '' }).Count -eq 0) 'Source invalidation replayed candidate text.'
    $retiredSetStatus = Send-Api 'POST' '/sessions/candidates/status' $pair.Bridge @{
      pairingId = $pair.PairingId; setId = $replacementSetId; setGeneration = 6; pairEpoch = $pair.Epoch
    }
    Assert-Equal $retiredSetStatus.Status 404 'The source-invalidated set remained current on the server.'
    $lateSourceEvent = Send-CandidateEvent $pair $replacementSetId 6 $replacementBranchIds[0] 0 3 'streaming' 2 2 'late source'
    Assert-Equal $lateSourceEvent.Status 410 'The server accepted a delayed event from the source-invalidated set.'
  } finally {
    if ($sourceStream) { Close-Sse $sourceStream }
  }
  Assert-Equal (Send-Api 'POST' '/sessions/revoke' $pair.Claim.capability $null).Status 204 'The synthetic set pair did not revoke.'
  $pair.Revoked = $true
  Assert-Equal (Send-Api 'GET' '/sessions/snapshot' $pair.Claim.capability $null).Status 401 'The revoked synthetic pair still exposed its snapshot.'
}

function Test-CandidateSetBudgets {
  $script:phase = 'candidate-set-byte-budget'
  $pair = New-SyntheticApiPair
  $setId = [guid]::NewGuid().ToString()
  $branchIds = @([guid]::NewGuid().ToString(), [guid]::NewGuid().ToString())
  Assert-Equal (Send-CandidateSetStart $pair $setId 1 $branchIds 128).Status 204 'The bounded token-request set did not start.'
  $payload = 'x' * 8192
  for ($index = 1; $index -le 8; $index++) {
    Assert-Equal (Send-CandidateEvent $pair $setId 1 $branchIds[0] 0 $index 'streaming' 128 2 $payload).Status 204 'Branch 1 exceeded its in-limit chunk boundary.'
  }
  Assert-Equal (Send-CandidateEvent $pair $setId 1 $branchIds[0] 0 9 'completed' 128 2).Status 204 'Branch 1 did not reach its terminal state.'
  Assert-Equal (Send-CandidateEvent $pair $setId 1 $branchIds[1] 1 1 'pending' 128 2).Status 204 'Branch 2 did not start sequentially.'
  $multibytePayload = 'é' * 4096
  for ($index = 2; $index -le 9; $index++) {
    Assert-Equal (Send-CandidateEvent $pair $setId 1 $branchIds[1] 1 $index 'streaming' 128 2 $multibytePayload).Status 204 'Branch 2 exceeded its in-limit UTF-8 chunk boundary.'
  }
  $status = Get-CandidateSetStatus $pair $setId 1
  Assert-Equal $status.Value.totalBytes 131072 'The API did not enforce the 128 KiB aggregate retained-text bound.'
  Assert-True ($status.Value.eventCount -le 2048) 'The candidate set exceeded the aggregate event bound.'
  $overBranch = Send-CandidateEvent $pair $setId 1 $branchIds[1] 1 10 'streaming' 128 2 'x'
  Assert-Equal $overBranch.Status 413 'An over-limit branch delta was accepted.'
  $status = Get-CandidateSetStatus $pair $setId 1
  Assert-Equal $status.Value.totalBytes 131072 'Rejected text was added to retained set output.'
  Assert-True ($status.Value.eventCount -le 2048) 'The candidate set exceeded its event bound after rejection.'
  $invalidSetId = [guid]::NewGuid().ToString()
  $invalidBranchIds = @([guid]::NewGuid().ToString(), [guid]::NewGuid().ToString())
  $invalid = Send-Api 'POST' '/sessions/candidates/events' $pair.Bridge @{
    protocolVersion = 1; pairingId = $pair.PairingId; bridgeId = $pair.BridgeId; sessionId = $pair.SessionId
    pairEpoch = $pair.Epoch; setId = $invalidSetId; setGeneration = 2
    baseEntryId = 'synthetic-base'; snapshotSequence = 1
    branchId = $invalidBranchIds[0]; branchIndex = 0; branchCount = 2; branchSequence = 0; state = 'pending'
    modelId = $ModelId; requestedTokensPerBranch = 128; requestedTokensTotal = 257; branchIds = $invalidBranchIds
  }
  Assert-Equal $invalid.Status 400 'The server accepted more than 256 total requested output tokens.'
  Add-RunnerEvent 'candidate_set_budget' -State 'bounded' -Outcome 'requested_tokens_256_total_bytes_128KiB_events_at_most_2048'
}

function Test-CandidateSetEventBudget {
  $script:phase = 'candidate-set-event-budget'
  $pair = New-SyntheticApiPair
  $setId = [guid]::NewGuid().ToString()
  $branchIds = @([guid]::NewGuid().ToString(), [guid]::NewGuid().ToString())
  Assert-Equal (Send-CandidateSetStart $pair $setId 1 $branchIds 1).Status 204 'The event-budget set did not start.'
  for ($sequence = 1; $sequence -le 1021; $sequence++) {
    Assert-Equal (Send-CandidateEvent $pair $setId 1 $branchIds[0] 0 $sequence 'streaming' 1 2 'x' -NoDiagnostic).Status 204 'Branch 1 hit its event bound before the reserved terminal slots.'
  }
  Assert-Equal (Send-BrowserCancel $pair.Claim.capability $pair.PairingId $setId 1 $pair.Epoch $branchIds[0]).Status 204 'Branch 1 could not enter bounded cancellation.'
  Assert-Equal (Send-CandidateEvent $pair $setId 1 $branchIds[0] 0 1023 'cancelled' 1 2 '' 'user_cancelled').Status 204 'Branch 1 could not emit its reserved terminal event.'
  Assert-Equal (Send-CandidateEvent $pair $setId 1 $branchIds[1] 1 1 'pending' 1 2).Status 204 'Branch 2 did not start after branch-only cancellation.'
  for ($sequence = 2; $sequence -le 1021; $sequence++) {
    Assert-Equal (Send-CandidateEvent $pair $setId 1 $branchIds[1] 1 $sequence 'streaming' 1 2 'x' -NoDiagnostic).Status 204 'Branch 2 hit its event bound before the reserved terminal slots.'
  }
  Assert-Equal (Send-BrowserCancel $pair.Claim.capability $pair.PairingId $setId 1 $pair.Epoch $branchIds[1]).Status 204 'Branch 2 could not enter bounded cancellation.'
  Assert-Equal (Send-CandidateEvent $pair $setId 1 $branchIds[1] 1 1023 'cancelled' 1 2 '' 'user_cancelled').Status 204 'Branch 2 could not emit its reserved terminal event.'
  $status = Get-CandidateSetStatus $pair $setId 1
  Assert-Equal $status.Value.eventCount 2048 'The set did not stop at the aggregate 2,048-event bound.'
  Assert-True ($status.Value.branches[0].eventCount -le 1024 -and $status.Value.branches[1].eventCount -le 1024) 'A branch exceeded its 1,024-event bound.'
  Assert-Equal $status.Value.state 'completed' 'Both bounded branch terminals were not retained.'
  $late = Send-CandidateEvent $pair $setId 1 $branchIds[1] 1 1024 'streaming' 1 2 'late'
  Assert-Equal $late.Status 400 'The server accepted an event after the branch event sequence limit.'
  $status = Get-CandidateSetStatus $pair $setId 1
  Assert-Equal $status.Value.eventCount 2048 'A rejected late event changed the aggregate event count.'
}

function Test-GenerationRaceAndRateLimit {
  Wait-CancellationWindow
  $pair = New-SyntheticApiPair
  for ($attempt = 1; $attempt -le 12; $attempt++) {
    $filled = Send-BrowserCancel $pair.Claim.capability $pair.PairingId ([guid]::NewGuid().ToString()) 4 $pair.Epoch -StopSet
    Assert-Equal $filled.Status 204 'The synthetic cancellation limiter prefill failed.'
  }
  $failedSetId = [guid]::NewGuid().ToString()
  $failedBranchId = [guid]::NewGuid().ToString()
  $failedBranches = @($failedBranchId)
  Assert-Equal (Send-CandidateEvent $pair $failedSetId 4 $failedBranchId 0 1 'error' 1 1 '' 'endpoint_unavailable' -StopSet -BranchIds $failedBranches).Status 429 'The rate-limited terminal fallback unexpectedly stored a tombstone.'
  $currentSetId = [guid]::NewGuid().ToString()
  $currentBranchId = [guid]::NewGuid().ToString()
  Assert-Equal (Send-CandidateSetStart $pair $currentSetId 5 @($currentBranchId)).Status 204 'A generation gap after a failed terminal fallback was not accepted.'
  $lateFailedStart = Send-CandidateSetStart $pair $failedSetId 4 $failedBranches
  Assert-Equal $lateFailedStart.Status 409 'The server accepted a set generation older than its recovered high-water mark.'
  Assert-Equal (Send-CandidateEvent $pair $failedSetId 4 $failedBranchId 0 2 'streaming' 1 1 'stale generation').Status 409 'The server accepted a delayed branch event from a retired set.'
  $stream = Open-Sse $pair.Claim.capability
  try {
    do { $current = Read-SseCandidate $stream } until ($current.setGeneration -eq 5)
    Assert-Equal $current.setId $currentSetId 'Reconnect replayed a retired candidate set.'
    Assert-Equal $current.state 'pending' 'Reconnect did not replay the current candidate state.'
  } finally { Close-Sse $stream }
  $limited = Send-BrowserCancel $pair.Claim.capability $pair.PairingId $currentSetId 5 $pair.Epoch -StopSet
  Assert-Equal $limited.Status 429 'The candidate cancellation limiter did not reject request 13.'
}

function Fill-CandidateStartLimit {
  $pair = New-SyntheticApiPair
  for ($generation = 1; $generation -le 6; $generation++) {
    $setId = [guid]::NewGuid().ToString()
    $branchId = [guid]::NewGuid().ToString()
    $branchIds = @($branchId)
    Assert-Equal (Send-CandidateSetStart $pair $setId $generation $branchIds).Status 204 'A synthetic in-limit candidate set start failed.'
    Assert-Equal (Send-CandidateEvent $pair $setId $generation $branchId 0 1 'completed' 1 1).Status 204 'A synthetic candidate branch did not reach terminal state.'
  }
}

function Wait-CandidateStartWindow {
  if (-not $script:candidateWindowStart) { return }
  $waitSeconds = $script:rateLimitWindowSeconds + $script:rateLimitSafetyMarginSeconds
  while (([DateTime]::UtcNow - $script:candidateWindowStart).TotalSeconds -lt $waitSeconds) {
    Maintain-TestBrowserLease
    $sleep = [int][Math]::Min(5000, (Get-RemainingMilliseconds))
    if ($script:claim -and $script:claim.capability) {
      $heartbeatWait = [int][Math]::Max(1, ($script:clientHeartbeatDueAt - [DateTime]::UtcNow).TotalMilliseconds)
      $sleep = [Math]::Min($sleep, $heartbeatWait)
    }
    Start-Sleep -Milliseconds $sleep
  }
  Maintain-TestBrowserLease
  $script:candidateWindowStart = [DateTime]::UtcNow
}

function Wait-CancellationWindow {
  if (-not $script:cancelWindowStart) { return }
  $waitSeconds = $script:rateLimitWindowSeconds + $script:rateLimitSafetyMarginSeconds
  while (([DateTime]::UtcNow - $script:cancelWindowStart).TotalSeconds -lt $waitSeconds) {
    Maintain-TestBrowserLease
    $sleep = [int][Math]::Min(5000, (Get-RemainingMilliseconds))
    if ($script:claim -and $script:claim.capability) {
      $heartbeatWait = [int][Math]::Max(1, ($script:clientHeartbeatDueAt - [DateTime]::UtcNow).TotalMilliseconds)
      $sleep = [Math]::Min($sleep, $heartbeatWait)
    }
    Start-Sleep -Milliseconds $sleep
  }
  Maintain-TestBrowserLease
  $script:cancelWindowStart = [DateTime]::UtcNow
  $script:cancelWindowCount = 0
}

function Assert-NoCandidateEvent([string]$Capability) {
  $stream = Open-Sse $Capability
  try {
    try {
      $event = Read-SseCandidate $stream 1000
      throw "A candidate event arrived for the refused start: $($event.setGeneration)."
    } catch {
      if ($_.Exception.Message -notmatch 'did not produce an event before its deadline') { throw }
    }
  } finally { Close-Sse $stream }
}

function Test-PiGenerationGapRecovery {
  Fill-CandidateStartLimit
  for ($attempt = 1; $attempt -le 12; $attempt++) {
    $cancelled = Send-BrowserCancel $script:claim.capability $script:claim.pairingId ([guid]::NewGuid().ToString()) 1 $script:claim.pairEpoch -StopSet
    Assert-Equal $cancelled.Status 204 'The synthetic cancellation prefill did not reach the documented limit.'
  }
  $stream = Open-Sse $script:claim.capability
  try {
    Invoke-PiPrompt "/baobab candidate http://127.0.0.1:$LlamaPort $ModelId $OutputTokens"
    $cancelBarrier = Invoke-RpcResponse @{ type = 'prompt'; message = '/baobab cancel' }
    Assert-True $cancelBarrier.success 'The Pi command did not wait for cleanup after the refused candidate start.'
  } finally { Close-Sse $stream }
  Assert-NoCandidateEvent $script:claim.capability
  Wait-CandidateStartWindow
  $success = Invoke-CandidateToTerminal $script:claim.capability "http://127.0.0.1:$LlamaPort" 2 'completed'
  Assert-True ($success.TextBytes -le 65536) 'Recovered candidate text exceeded the documented UTF-8 byte bound.'
  Add-RunnerEvent 'model_candidate' -State 'completed' -Outcome 'approved_f16_gemma_single_completion'
}

function Test-RedirectFailure([string]$Mode, [int]$Generation) {
  $portPair = @()
  for ($i = 0; $i -lt 2; $i++) {
    $probe = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, 0)
    $probe.Start()
    $portPair += $probe.LocalEndpoint.Port
    $probe.Stop()
  }
  if ($portPair[0] -eq $portPair[1]) { throw 'Could not reserve distinct loopback ports for the redirect fixture.' }
  $server = [AgentBaobabLoopbackFixture]::new($portPair[0], $portPair[1], $Mode, $ModelId, $OutputTokens)
  try {
    $server.Start()
    $result = Invoke-CandidateToTerminal $script:claim.capability "http://127.0.0.1:$($portPair[0])" $Generation 'error'
    Assert-Equal $server.SentinelCount 0 'A candidate request followed a redirect to another local origin.'
    if ($Mode -eq 'discovery') {
      Assert-Equal $result.Event.errorCode 'endpoint_unavailable' 'Discovery redirect did not fail closed.'
    } elseif ($Mode -eq 'template') {
      Assert-Equal $result.Event.errorCode 'endpoint_unavailable' 'Prompt-template redirect did not fail closed.'
      Assert-Equal $server.TemplateCount 1 'The prompt-bearing template request was not attempted.'
    } else {
      Assert-Equal $result.Event.errorCode 'provider_error' 'Provider redirect did not fail closed.'
      Assert-True ($server.CompletionCount -gt 0) 'The provider redirect test did not reach chat completion.'
    }
  } finally {
    $server.Dispose()
    if ($server.IsListening -or $server.WorkerAlive) { throw 'The loopback fixture listener or worker remained active after cleanup.' }
  }
}

function Test-UnavailableEndpoint([int]$Generation) {
  $probe = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, 0)
  $probe.Start()
  $port = $probe.LocalEndpoint.Port
  $probe.Stop()
  if (-not $script:candidateWindowStart) { $script:candidateWindowStart = [DateTime]::UtcNow }
  $result = Invoke-CandidateToTerminal $script:claim.capability "http://127.0.0.1:$port" $Generation 'error'
  Assert-Equal $result.Event.errorCode 'endpoint_unavailable' 'The unavailable endpoint did not fail closed.'
}

try {
  $script:phase = 'preflight'
  $selectedModeCount = 0
  foreach ($modeEnabled in @($ControlsOnly, $SyntheticStreamingOnly, $PartialOutputFailureOnly)) {
    if ($modeEnabled) { $selectedModeCount++ }
  }
  if ($selectedModeCount -gt 1) { throw 'ControlsOnly, SyntheticStreamingOnly, and PartialOutputFailureOnly are mutually exclusive.' }
  New-Item -ItemType Directory -Force -Path $script:tempRoot,$script:configDir,$script:sessionDir,$script:projectDir,$script:evidenceDir | Out-Null
  Assert-True ($script:tempRoot.StartsWith($script:tempPrefix, [System.StringComparison]::OrdinalIgnoreCase) -and [System.IO.Path]::GetFileName($script:tempRoot).StartsWith('baobab-pi-candidate-', [System.StringComparison]::OrdinalIgnoreCase)) 'The temporary test root is outside its task-owned temporary scope.'
  Save-ProcessInventory $script:processBefore
  $apiUri = [Uri]$ApiBase
  Assert-True ($apiUri.Scheme -eq 'http' -and $apiUri.Host -in @('127.0.0.1', 'localhost') -and $apiUri.Port -eq 3001) 'The Baobab API must use host loopback port 3001.'
  Assert-True ($apiUri.AbsolutePath -eq '/api/pi' -and -not $apiUri.Query -and -not $apiUri.UserInfo) 'ApiBase must be the loopback /api/pi root without credentials or query data.'
  Assert-True (Test-Path -LiteralPath $PiPath) 'The installed Pi executable was not found.'
  Assert-True ($OutputTokens -ge 1 -and $OutputTokens -le 32) 'OutputTokens must be between 1 and 32.'
  if (-not $ControlsOnly -and -not $SyntheticStreamingOnly -and -not $PartialOutputFailureOnly) {
    $null = Assert-ApprovedCandidateInputs -LlamaServerPath $LlamaServerPath -ModelPath $ModelPath -ChatTemplatePath $ChatTemplatePath
    $availableMemoryBytes = [int64](Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory * 1024
    Assert-True ($availableMemoryBytes -ge 8GB) 'The CPU-only F16 check requires at least 8 GiB of free system memory.'
    $script:freeMemoryBytes = $availableMemoryBytes
  } else {
    $candidatePortListeners = @(Get-NetTCPConnection -State Listen -LocalPort $LlamaPort -ErrorAction SilentlyContinue)
    Assert-Equal $candidatePortListeners.Count 0 'A no-model check requires its unused candidate port to remain closed.'
  }
  $health = Invoke-RestMethod -Uri ($apiUri.GetLeftPart([System.UriPartial]::Authority) + '/api/health') -TimeoutSec 5
  Assert-True ($null -ne $health) 'The isolated Baobab API is not healthy.'

  $handler = [System.Net.Http.SocketsHttpHandler]::new()
  $handler.AllowAutoRedirect = $false
  $handler.UseProxy = $false
  $handler.MaxResponseDrainSize = 0
  $handler.ResponseDrainTimeout = [TimeSpan]::FromSeconds(1)
  $script:api = [System.Net.Http.HttpClient]::new($handler)
  $script:api.Timeout = [System.Threading.Timeout]::InfiniteTimeSpan

  $fixtureText = 'Synthetic visible branch for the Baobab candidate functional check.'
  $stamp = [DateTime]::UtcNow.ToString('o')
  $now = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
  $fixtureLines = @(
    (@{ type = 'session'; version = 3; id = [guid]::NewGuid().ToString(); timestamp = $stamp; cwd = $script:projectDir } | ConvertTo-Json -Compress -Depth 8),
    (@{ type = 'message'; id = '10000001'; parentId = $null; timestamp = $stamp; message = @{ role = 'user'; content = $fixtureText; timestamp = $now } } | ConvertTo-Json -Compress -Depth 8)
  )
  [System.IO.File]::WriteAllLines($script:fixturePath, $fixtureLines, [System.Text.UTF8Encoding]::new($false))
  $candidateModuleUri = [System.Uri]::new((Resolve-Path (Join-Path $PSScriptRoot '..\src\extension.ts')).Path).AbsoluteUri
  [System.IO.File]::WriteAllText($script:providerProbeExtensionPath, (Get-PiProviderProbeSource $candidateModuleUri), [System.Text.UTF8Encoding]::new($false))

  if (-not $ControlsOnly -and -not $SyntheticStreamingOnly -and -not $PartialOutputFailureOnly) {
    $script:phase = 'llama-server-start'
    $serverArgs = @('--model', (Resolve-Path $ModelPath).Path, '--host', '127.0.0.1', '--port', [string]$LlamaPort, '--ctx-size', '512', '--parallel', '1', '--n-gpu-layers', '0', '--alias', $ModelId, '--jinja', '--chat-template-file', (Resolve-Path $ChatTemplatePath).Path, '--log-file', (Join-Path $script:evidenceDir 'llama-server.log'))
    $serverStart = [System.Diagnostics.ProcessStartInfo]::new((Resolve-Path $LlamaServerPath).Path)
    foreach ($argument in $serverArgs) { $serverStart.ArgumentList.Add([string]$argument) }
    $serverStart.WorkingDirectory = $script:tempRoot
    $serverProbe = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, $LlamaPort)
    try { $serverProbe.Start() } catch { throw "Loopback llama-server port $LlamaPort is already in use." } finally { $serverProbe.Stop() }
    $serverStart.RedirectStandardOutput = $true
    $serverStart.RedirectStandardError = $true
    $serverStart.UseShellExecute = $false
    $serverStart.EnvironmentVariables['AGENT_WORKSTREAM'] = 'AGENT_BaobabCandidate'
    $script:llama = [System.Diagnostics.Process]::Start($serverStart)
    $script:owned.Add(@{ ProcessId = $script:llama.Id; Role = 'Loopback llama-server'; Tag = 'AGENT_BaobabCandidate' })
    Add-TaskProcessDescendants $script:llama.Id 'Loopback llama-server'
    $script:llamaOut = $script:llama.StandardOutput.ReadToEndAsync()
    $script:llamaErr = $script:llama.StandardError.ReadToEndAsync()
    $healthUri = "http://127.0.0.1:$LlamaPort/health"
    $serverDeadline = [DateTime]::UtcNow.AddMinutes(3)
    $healthy = $false
    while ([DateTime]::UtcNow -lt $serverDeadline) {
      if ($script:llama.HasExited) { throw 'The task-owned llama-server exited before health became ready.' }
      try { $null = Invoke-RestMethod -Uri $healthUri -TimeoutSec 2; $healthy = $true; break } catch { Start-Sleep -Milliseconds 500 }
    }
    Assert-True $healthy 'The task-owned llama-server did not become healthy within three minutes.'
    Add-TaskProcessDescendants $script:llama.Id 'Loopback llama-server'
    $serverProps = Invoke-RestMethod -Uri "http://127.0.0.1:$LlamaPort/props" -TimeoutSec 3
    Assert-Equal $serverProps.default_generation_settings.n_ctx 512 'The llama-server did not use the bounded 512-token context.'
  }

  $script:phase = 'pi-extension-install'
  $package = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
  $installStart = [System.Diagnostics.ProcessStartInfo]::new((Resolve-Path $PiPath).Path)
  foreach ($argument in @('install', $package, '--local', '--approve')) { $installStart.ArgumentList.Add($argument) }
  $installStart.WorkingDirectory = $script:projectDir
  $installStart.RedirectStandardOutput = $true
  $installStart.RedirectStandardError = $true
  $installStart.UseShellExecute = $false
  $installStart.EnvironmentVariables['PI_CODING_AGENT_DIR'] = $script:configDir
  $installStart.EnvironmentVariables['PI_CODING_AGENT_SESSION_DIR'] = $script:sessionDir
  $installStart.EnvironmentVariables['AGENT_WORKSTREAM'] = 'AGENT_BaobabCandidate'
  $script:installer = [System.Diagnostics.Process]::Start($installStart)
  $script:owned.Add(@{ ProcessId = $script:installer.Id; Role = 'Temporary Pi extension install'; Tag = 'AGENT_BaobabCandidate' })
  Add-TaskProcessDescendants $script:installer.Id 'Temporary Pi installer'
  $installOut = $script:installer.StandardOutput.ReadToEndAsync()
  $installErr = $script:installer.StandardError.ReadToEndAsync()
  if (-not $script:installer.WaitForExit([Math]::Min(60000, (Get-RemainingMilliseconds)))) { throw 'The project-local Pi install exceeded 60 seconds.' }
  if ($script:installer.ExitCode -ne 0) { throw 'The project-local Pi extension install failed.' }
  Add-TaskProcessDescendants $script:installer.Id 'Temporary Pi installer'
  $script:installer.Dispose()
  $script:installer = $null

  $script:phase = 'pi-rpc-start'
  $piStart = [System.Diagnostics.ProcessStartInfo]::new((Resolve-Path $PiPath).Path)
  foreach ($argument in @('--mode', 'rpc', '--approve', '--name', 'AGENT_BaobabCandidate', '--session-dir', $script:sessionDir, '--session', $script:fixturePath, '--offline', '--no-mcp', '--no-context-files', '--extension', $script:providerProbeExtensionPath)) { $piStart.ArgumentList.Add($argument) }
  $piStart.WorkingDirectory = $script:projectDir
  $piStart.RedirectStandardInput = $true
  $piStart.RedirectStandardOutput = $true
  $piStart.RedirectStandardError = $true
  $piStart.UseShellExecute = $false
  $piStart.EnvironmentVariables['PI_CODING_AGENT_DIR'] = $script:configDir
  $piStart.EnvironmentVariables['PI_CODING_AGENT_SESSION_DIR'] = $script:sessionDir
  $piStart.EnvironmentVariables['AGENT_WORKSTREAM'] = 'AGENT_BaobabCandidate'
  $script:pi = [System.Diagnostics.Process]::Start($piStart)
  $script:owned.Add(@{ ProcessId = $script:pi.Id; Role = 'Temporary Pi RPC process'; Tag = 'AGENT_BaobabCandidate' })
  Add-TaskProcessDescendants $script:pi.Id 'Temporary Pi RPC'
  $script:piStderr = $script:pi.StandardError.ReadToEndAsync()
  $state = Invoke-RpcResponse @{ type = 'get_state' }
  Assert-True $state.success 'Pi did not start in temporary RPC mode.'
  Add-TaskProcessDescendants $script:pi.Id 'Temporary Pi RPC'
  if (-not $SyntheticStreamingOnly -and -not $PartialOutputFailureOnly) {
    $script:phase = 'provider-refresh-ownership'
    Invoke-PiProviderProbe 'ownership' 'AGENT_PROVIDER_OWNERSHIP:refresh-stable:replacement-changed:cleanup-removed'
    Test-PiCandidateStatusRace
  }
  $script:phase = 'pairing'
  $pair = New-PiPair
  $script:claim = $pair.Claim
  Maintain-TestBrowserLease -Force
  $snapshot = Wait-ForSnapshot $script:claim.capability
  Assert-Equal $snapshot.sessionId $script:claim.sessionId 'The visible snapshot belongs to a different Pi session.'
  $script:expectedSnapshot = $snapshot
  $startingSequence = $snapshot.sequence
  $sessionHashBefore = (Get-FileHash -Algorithm SHA256 -LiteralPath $script:fixturePath).Hash

  if ($ControlsOnly) {
    $script:phase = 'controls-set-identity-queue-replay'
    Test-CandidateSetApiBoundaries
    $script:phase = 'controls-set-byte-and-token-budgets'
    Test-CandidateSetBudgets
    Wait-CandidateStartWindow
    $script:phase = 'controls-set-event-budget'
    Test-CandidateSetEventBudget
    Wait-CandidateStartWindow
    $script:phase = 'controls-cancellation-generation-replay'
    Test-GenerationRaceAndRateLimit
    $script:phase = 'controls-provider-collision-cleanup'
    Test-PiCandidateProviderCollision 0
  } elseif ($SyntheticStreamingOnly) {
    $script:phase = 'branch-cancellation-sibling-completion'
    Wait-CancellationWindow
    Test-SyntheticCandidateCancellation 1 -RejectSecondCommand

    $script:phase = 'branch-failure-sibling-completion'
    Test-SyntheticCandidateFailureSibling 2

    Wait-CandidateStartWindow
    $script:phase = 'branch-and-set-timeout-isolation'
    Test-SyntheticCandidateTimeouts 3

    Wait-CandidateStartWindow
    $script:phase = 'whole-set-stop-queued-cancellation'
    Test-SyntheticCandidateSetStop 4

    Wait-CandidateStartWindow
    $script:phase = 'endpoint-rejection'
    Test-UnavailableEndpoint 5
    Test-RedirectFailure 'discovery' 6
    Test-RedirectFailure 'template' 7
    Test-RedirectFailure 'provider' 8

    $script:phase = 'synthetic-disable-cancels-set'
    Test-SyntheticCandidateSetDisable 9
  } elseif ($PartialOutputFailureOnly) {
    $script:phase = 'partial-output-provider-failure'
    Test-SyntheticPartialOutputProviderFailure 1
  } else {
    $script:phase = 'failed-start-generation-recovery'
    Test-PiGenerationGapRecovery
    $afterSuccess = Wait-ForSnapshot $script:claim.capability
    Assert-Equal $afterSuccess.sequence $startingSequence 'Candidate generation changed the Pi session snapshot.'
    Assert-Equal (Get-FileHash -Algorithm SHA256 -LiteralPath $script:fixturePath).Hash $sessionHashBefore 'Candidate generation changed the Pi session file.'
    Invoke-PiPrompt '/baobab status'

    $script:phase = 'branch-cancellation-sibling-completion'
    Wait-CancellationWindow
    Test-SyntheticCandidateCancellation 3 -RejectSecondCommand

    $script:phase = 'branch-failure-sibling-completion'
    Test-SyntheticCandidateFailureSibling 4

    Wait-CandidateStartWindow
    $script:phase = 'branch-and-set-timeout-isolation'
    Test-SyntheticCandidateTimeouts 5

    $script:phase = 'whole-set-stop-queued-cancellation'
    Test-SyntheticCandidateSetStop 6

    $script:phase = 'endpoint-rejection'
    Wait-CandidateStartWindow
    Test-UnavailableEndpoint 7
    Test-RedirectFailure 'discovery' 8
    Test-RedirectFailure 'template' 9
    Test-RedirectFailure 'provider' 10
    $script:phase = 'generation-replay-and-rate-limits'
    Test-GenerationRaceAndRateLimit
    Test-PiCandidateProviderCollision 10
    Test-SyntheticCandidateSetDisable 11
  }
  $script:phase = 'final-revoke-capability'
  if (-not $script:claimRevoked) {
    $revoked = Send-Api 'POST' '/sessions/revoke' $script:claim.capability $null
    Assert-Equal $revoked.Status 204 'The synthetic Pi pair did not revoke.'
  }
  $script:phase = 'final-revoke-revoked-snapshot'
  $stillAuthorized = Send-Api 'GET' '/sessions/snapshot' $script:claim.capability $null
  Assert-Equal $stillAuthorized.Status 401 'The revoked capability still reads the Pi snapshot.'
  $script:success = $true
} catch {
  $script:primaryFailurePhase = $script:phase
  $script:primaryFailure = Redact-EvidenceText $_.Exception.Message
} finally {
  Invoke-CleanupAction 'write pre-cleanup evidence' {
    $preStatus = if ($script:success -and -not $script:primaryFailure) { 'scenario_passed_pending_cleanup' } else { 'scenario_failed' }
    $prePhase = $script:primaryFailurePhase ?? $script:phase
    $preRecord = New-RunnerResultRecord $preStatus $prePhase $script:primaryFailure
    $preJson = ConvertTo-Json -InputObject $preRecord -Depth 8
    Write-RunnerEvidence (Join-Path $script:evidenceDir 'pre-cleanup.json') $preJson
  }
  Invoke-CleanupAction 'close candidate SSE stream' { Close-Sse $script:sse; $script:sse = $null }
  Invoke-CleanupAction 'close redirect fixture' {
    if ($script:fixtureServer) { $script:fixtureServer.Dispose(); $script:fixtureServer = $null }
  }
  if ($script:api) {
    $capabilities = [System.Collections.Generic.List[string]]::new()
    if ($script:claim -and $script:claim.capability) { $capabilities.Add($script:claim.capability) }
    foreach ($pair in $script:syntheticPairs) { if ($pair.Claim.capability) { $capabilities.Add($pair.Claim.capability) } }
    foreach ($capability in ($capabilities | Select-Object -Unique)) {
      Invoke-CleanupAction 'revoke an owned test pairing' {
        $status = Revoke-ApiPairCleanup $capability
        if ($status -notin @(204, 401)) { throw "Test pairing cleanup returned HTTP $status." }
      }
    }
  }
  Invoke-CleanupAction 'record Pi process descendants' {
    if ($script:pi -and -not $script:pi.HasExited) { Add-TaskProcessDescendants $script:pi.Id 'Temporary Pi RPC' }
  }
  Invoke-CleanupAction 'record llama-server process descendants' {
    if ($script:llama -and -not $script:llama.HasExited) { Add-TaskProcessDescendants $script:llama.Id 'Loopback llama-server' }
  }
  if ($script:installer) {
    Invoke-CleanupAction 'stop the temporary Pi installer' {
      if (-not $script:installer.HasExited) {
        $script:installer.Kill($true)
        if (-not $script:installer.WaitForExit(5000)) { throw 'The owned Pi installer process did not exit.' }
      }
    }
    Invoke-CleanupAction 'save Pi installer stdout' {
      if ($installOut -and $installOut.IsCompleted) { Write-RunnerEvidence (Join-Path $script:evidenceDir 'pi-install-stdout.txt') $installOut.Result }
    }
    Invoke-CleanupAction 'save Pi installer stderr' {
      if ($installErr -and $installErr.IsCompleted) { Write-RunnerEvidence (Join-Path $script:evidenceDir 'pi-install-stderr.txt') $installErr.Result }
    }
    Invoke-CleanupAction 'dispose Pi installer handle' { $script:installer.Dispose(); $script:installer = $null }
  }
  if ($script:pi) {
    Invoke-CleanupAction 'stop the temporary Pi process' {
      if (-not $script:pi.HasExited) {
        try { $script:pi.StandardInput.Close() } catch { }
        if (-not $script:pi.WaitForExit(5000)) {
          $script:pi.Kill($true)
          if (-not $script:pi.WaitForExit(5000)) { throw 'The owned Pi process did not exit.' }
        }
      }
    }
    Invoke-CleanupAction 'save Pi stderr' {
      if ($script:piStderr -and $script:piStderr.IsCompleted) { Write-RunnerEvidence (Join-Path $script:evidenceDir 'pi-stderr.txt') $script:piStderr.Result }
    }
    Invoke-CleanupAction 'dispose Pi process handle' { $script:pi.Dispose(); $script:pi = $null }
  }
  if ($script:llama) {
    Invoke-CleanupAction 'stop llama-server' {
      if (-not $script:llama.HasExited) {
        $script:llama.Kill($true)
        if (-not $script:llama.WaitForExit(10000)) { throw 'The owned llama-server process did not exit.' }
      }
    }
    Invoke-CleanupAction 'save llama-server stdout' {
      if ($script:llamaOut -and $script:llamaOut.IsCompleted) { Write-RunnerEvidence (Join-Path $script:evidenceDir 'llama-stdout.txt') $script:llamaOut.Result }
    }
    Invoke-CleanupAction 'save llama-server stderr' {
      if ($script:llamaErr -and $script:llamaErr.IsCompleted) { Write-RunnerEvidence (Join-Path $script:evidenceDir 'llama-stderr.txt') $script:llamaErr.Result }
    }
    Invoke-CleanupAction 'dispose llama-server handle' { $script:llama.Dispose(); $script:llama = $null }
  }
  Invoke-CleanupAction 'verify llama-server listener closed' {
    if ($script:owned | Where-Object Role -eq 'Loopback llama-server') {
      $openListeners = @(Get-NetTCPConnection -State Listen -LocalPort $LlamaPort -ErrorAction SilentlyContinue)
      if ($openListeners.Count -gt 0) { throw "A listener remains on task-owned llama port $LlamaPort after cleanup." }
    }
  }
  if ($script:api) {
    Invoke-CleanupAction 'dispose API client' { $script:api.Dispose(); $script:api = $null }
  }
  Invoke-CleanupAction 'verify owned processes exited' {
    foreach ($record in $script:owned) {
      if (Get-Process -Id $record.ProcessId -ErrorAction SilentlyContinue) {
        throw "Owned process $($record.ProcessId) remains after cleanup."
      }
    }
  }
  if ($script:success -and -not $script:primaryFailure -and $script:cleanupFailures.Count -eq 0 -and -not $KeepTemporaryFiles) {
    Invoke-CleanupAction 'remove task temporary root' {
      $resolvedTempRoot = [System.IO.Path]::GetFullPath($script:tempRoot)
      if (-not ($resolvedTempRoot.StartsWith($script:tempPrefix, [System.StringComparison]::OrdinalIgnoreCase) -and [System.IO.Path]::GetFileName($resolvedTempRoot).StartsWith('baobab-pi-candidate-', [System.StringComparison]::OrdinalIgnoreCase))) {
        throw 'The temporary cleanup target left its task-owned scope.'
      }
      Remove-Item -LiteralPath $resolvedTempRoot -Recurse -Force
      if (Test-Path -LiteralPath $resolvedTempRoot) { throw 'The temporary test root remains after cleanup.' }
    }
  }
  Invoke-CleanupAction 'save process-after inventory' {
    if (Test-Path -LiteralPath $script:evidenceDir) { Save-ProcessInventory $script:processAfter }
  }
  Invoke-CleanupAction 'write final result record' {
    $finalStatus = if ($script:success -and -not $script:primaryFailure -and $script:cleanupFailures.Count -eq 0) { 'PASS' } else { 'FAIL' }
    $finalPhase = $script:primaryFailurePhase ?? $script:phase
    $finalRecord = New-RunnerResultRecord $finalStatus $finalPhase $script:primaryFailure
    $finalJson = ConvertTo-Json -InputObject $finalRecord -Depth 8
    Write-RunnerEvidence (Join-Path $script:evidenceDir 'result.json') $finalJson
  }
}

if (-not $script:success -or $script:primaryFailure -or $script:cleanupFailures.Count -gt 0) {
  $details = @($script:primaryFailure) + @($script:cleanupFailures)
  throw "Pi candidate functional check failed. Evidence: $script:evidenceDir. $($details -join '; ')"
}
Write-Host "Pi candidate functional check passed. Evidence: $script:evidenceDir"
