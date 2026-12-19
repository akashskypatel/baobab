$ErrorActionPreference = 'Stop'

$tempBase = [System.IO.Path]::GetFullPath([System.IO.Path]::GetTempPath())
$tempPrefix = $tempBase.TrimEnd([System.IO.Path]::DirectorySeparatorChar) + [System.IO.Path]::DirectorySeparatorChar
$fixtureRoot = [System.IO.Path]::GetFullPath((Join-Path $tempBase ('AGENT-runner-preflight-' + [guid]::NewGuid().ToString('N'))))
if (-not $fixtureRoot.StartsWith($tempPrefix, [System.StringComparison]::OrdinalIgnoreCase) -or
    -not [System.IO.Path]::GetFileName($fixtureRoot).StartsWith('AGENT-runner-preflight-', [System.StringComparison]::OrdinalIgnoreCase)) {
  throw 'The synthetic preflight directory is outside its task-owned temp scope.'
}

$script:runnerPath = Join-Path $PSScriptRoot 'PiCandidateBoundary.ps1'
$script:repoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$script:pwshPath = Join-Path $PSHOME 'pwsh.exe'
$script:childTemp = Join-Path $fixtureRoot 'child-temp'
$script:childProfile = Join-Path $fixtureRoot 'child-profile'
$script:serverFile = Join-Path $fixtureRoot 'llama-server.exe'
$script:modelFile = Join-Path $fixtureRoot 'model.gguf'
$script:templateFile = Join-Path $fixtureRoot 'template.jinja'

function Assert-PreflightFailure {
  param(
    [AllowEmptyCollection()][AllowEmptyString()][Parameter(Mandatory = $true)][string[]]$RunnerArguments,
    [Parameter(Mandatory = $true)][string]$ExpectedMessage,
    [switch]$ExpectEmptyArgument
  )

  $start = [System.Diagnostics.ProcessStartInfo]::new($script:pwshPath)
  foreach ($argument in (@('-NoProfile', '-File', $script:runnerPath, '-PreflightOnly') + $RunnerArguments)) {
    $start.ArgumentList.Add([string]$argument)
  }
  if ($start.ArgumentList.Contains('') -ne [bool]$ExpectEmptyArgument) {
    throw 'The child ArgumentList did not preserve the expected empty-string argument state.'
  }
  $start.WorkingDirectory = $script:repoRoot
  $start.EnvironmentVariables['TEMP'] = $script:childTemp
  $start.EnvironmentVariables['USERPROFILE'] = $script:childProfile
  $start.RedirectStandardOutput = $true
  $start.RedirectStandardError = $true
  $start.UseShellExecute = $false

  $process = $null
  try {
    $process = [System.Diagnostics.Process]::Start($start)
    $stdout = $process.StandardOutput.ReadToEndAsync()
    $stderr = $process.StandardError.ReadToEndAsync()
    if (-not $process.WaitForExit(10000)) {
      if (-not $process.HasExited) { $process.Kill() }
      if (-not $process.WaitForExit(5000)) { throw 'The timed-out preflight-only child did not stop after termination.' }
      throw 'The preflight-only child exceeded the 10-second synthetic check limit.'
    }
    $stdoutText = $stdout.GetAwaiter().GetResult()
    $stderrText = $stderr.GetAwaiter().GetResult()
    if ($process.ExitCode -ne 1 -or $stderrText -notmatch [regex]::Escape($ExpectedMessage)) {
      throw "Expected child exit 1 and stderr '$ExpectedMessage'; got exit $($process.ExitCode), stdout '$stdoutText', and stderr '$stderrText'."
    }
  } finally {
    if ($process) { $process.Dispose() }
  }
}

function Remove-FixtureTree {
  param([Parameter(Mandatory = $true)][string]$Path)

  $rootPath = [System.IO.Path]::GetFullPath($fixtureRoot)
  $rootPrefix = $rootPath.TrimEnd([System.IO.Path]::DirectorySeparatorChar) + [System.IO.Path]::DirectorySeparatorChar
  $targetPath = [System.IO.Path]::GetFullPath($Path)
  if ($targetPath -ne $rootPath -and -not $targetPath.StartsWith($rootPrefix, [System.StringComparison]::OrdinalIgnoreCase)) {
    throw 'Fixture cleanup target escaped its task-owned root.'
  }
  if (-not (Test-Path -LiteralPath $targetPath -PathType Container)) { return }

  foreach ($file in @(Get-ChildItem -LiteralPath $targetPath -File -Force -Recurse)) {
    $filePath = [System.IO.Path]::GetFullPath($file.FullName)
    if (-not $filePath.StartsWith($rootPrefix, [System.StringComparison]::OrdinalIgnoreCase) -or
        ($file.Attributes -band [System.IO.FileAttributes]::ReparsePoint)) {
      throw 'Fixture cleanup found a file outside its task-owned root or a reparse point.'
    }
    Remove-Item -LiteralPath $filePath -Force
  }

  $directories = @(Get-ChildItem -LiteralPath $targetPath -Directory -Force -Recurse | Sort-Object { $_.FullName.Length } -Descending)
  foreach ($directory in $directories) {
    $directoryPath = [System.IO.Path]::GetFullPath($directory.FullName)
    if (-not $directoryPath.StartsWith($rootPrefix, [System.StringComparison]::OrdinalIgnoreCase) -or
        ($directory.Attributes -band [System.IO.FileAttributes]::ReparsePoint)) {
      throw 'Fixture cleanup found a directory outside its task-owned root or a reparse point.'
    }
    Remove-Item -LiteralPath $directoryPath -Force
  }
}

try {
  New-Item -ItemType Directory -Path $fixtureRoot | Out-Null
  New-Item -ItemType Directory -Path $script:childTemp,$script:childProfile | Out-Null
  [System.IO.File]::WriteAllBytes($script:serverFile, [byte[]]@(0x41))
  [System.IO.File]::WriteAllBytes($script:modelFile, [byte[]]@(0x42))
  [System.IO.File]::WriteAllBytes($script:templateFile, [byte[]]@(0x43))

  Assert-PreflightFailure -RunnerArguments @('-ControlsOnly') -ExpectedMessage 'Reference input preflight failed: -PreflightOnly cannot be combined with -ControlsOnly, -SyntheticStreamingOnly, or -PartialOutputFailureOnly.'
  Assert-PreflightFailure -RunnerArguments @() -ExpectedMessage 'Reference input preflight failed: llama-server executable path is missing.'
  Assert-PreflightFailure -RunnerArguments @('-LlamaServerPath', '') -ExpectedMessage 'Reference input preflight failed: llama-server executable path is missing.' -ExpectEmptyArgument
  Assert-PreflightFailure -RunnerArguments @(
    '-LlamaServerPath', $script:serverFile,
    '-ModelPath', $script:modelFile,
    '-ChatTemplatePath', $script:templateFile,
    '-PiPath', (Join-Path $fixtureRoot 'missing-pi.exe'),
    '-ApiBase', 'not a URL'
  ) -ExpectedMessage 'Reference input preflight failed: The model file is not the approved converted F16 output.'

  Assert-PreflightFailure -RunnerArguments @(
    '-LlamaServerPath', $script:serverFile,
    '-ModelPath', $script:modelFile,
    '-ChatTemplatePath', (Join-Path $fixtureRoot 'missing-template.jinja')
  ) -ExpectedMessage 'Reference input preflight failed: reviewed generic base-text template file is missing or unreadable.'
  $runnerTempDirs = @(Get-ChildItem -LiteralPath $script:childTemp -Directory -Filter 'baobab-pi-candidate-*')
  $evidenceRoot = Join-Path $script:childProfile '.codex\evidence'
  if ($runnerTempDirs.Count -ne 0 -or (Test-Path -LiteralPath $evidenceRoot)) {
    throw 'The preflight-only runner created full-run temporary or evidence paths.'
  }

  'Preflight-only synthetic CLI checks passed (mode conflict, omitted path, explicit empty argument, digest mismatch).'
} finally {
  Remove-FixtureTree -Path $fixtureRoot
  if (Test-Path -LiteralPath $fixtureRoot -PathType Container) {
    Remove-Item -LiteralPath $fixtureRoot -Force
  }
  if (Test-Path -LiteralPath $fixtureRoot) {
    throw 'The synthetic preflight fixture root was not removed.'
  }
}
