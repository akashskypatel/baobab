$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'ReferenceInputPreflight.ps1')

$tempRoot = Join-Path ([System.IO.Path]::GetTempPath()) ('AGENT-reference-input-check-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $tempRoot | Out-Null
$validFile = Join-Path $tempRoot 'valid-input.bin'
$emptyFile = Join-Path $tempRoot 'empty-input.bin'
$lockedFile = Join-Path $tempRoot 'locked-input.bin'
$directoryInput = Join-Path $tempRoot 'input-directory'
$missingFile = Join-Path $tempRoot 'missing-input.bin'
$exclusiveHandle = $null

try {
  [System.IO.File]::WriteAllBytes($validFile, [byte[]]@(0x41, 0x42, 0x43))
  [System.IO.File]::WriteAllBytes($emptyFile, [byte[]]@())
  [System.IO.File]::WriteAllBytes($lockedFile, [byte[]]@(0x44))
  New-Item -ItemType Directory -Path $directoryInput | Out-Null

  Assert-UsableReferenceInputFile -InputName 'synthetic valid input' -Path $validFile

  $expectedFailures = @(
    @{ name = 'missing'; path = $missingFile; message = 'synthetic missing input file is missing or unreadable.' },
    @{ name = 'directory'; path = $directoryInput; message = 'synthetic directory input path must name a file.' },
    @{ name = 'empty'; path = $emptyFile; message = 'synthetic empty input file is empty.' }
  )

  foreach ($case in $expectedFailures) {
    $caught = $null
    try {
      Assert-UsableReferenceInputFile -InputName ('synthetic ' + $case.name + ' input') -Path $case.path
    } catch {
      $caught = $_.Exception.Message
    }
    if ($caught -ne $case.message) {
      throw ('Unexpected preflight result for ' + $case.name + ' input.')
    }
  }

  $emptyPathMessage = $null
  try {
    Assert-UsableReferenceInputFile -InputName 'synthetic empty path input' -Path ''
  } catch {
    $emptyPathMessage = $_.Exception.Message
  }
  if ($emptyPathMessage -ne 'synthetic empty path input path is missing.') {
    throw 'Unexpected preflight result for empty path input.'
  }

  $exclusiveHandle = [System.IO.File]::Open(
    $lockedFile,
    [System.IO.FileMode]::Open,
    [System.IO.FileAccess]::ReadWrite,
    [System.IO.FileShare]::None
  )
  $lockedFileMessage = $null
  try {
    Assert-UsableReferenceInputFile -InputName 'synthetic locked input' -Path $lockedFile
  } catch {
    $lockedFileMessage = $_.Exception.Message
  }
  if ($lockedFileMessage -ne 'synthetic locked input file is missing or unreadable.') {
    throw 'Unexpected preflight result for locked input.'
  }

  'Reference input preflight synthetic checks passed.'
} finally {
  if ($exclusiveHandle) {
    $exclusiveHandle.Dispose()
  }
  foreach ($file in @($validFile, $emptyFile)) {
    if (Test-Path -LiteralPath $file -PathType Leaf) {
      Remove-Item -LiteralPath $file -Force
    }
  }
  if (Test-Path -LiteralPath $lockedFile -PathType Leaf) {
    Remove-Item -LiteralPath $lockedFile -Force
  }
  if (Test-Path -LiteralPath $directoryInput -PathType Container) {
    Remove-Item -LiteralPath $directoryInput -Force
  }
  if (Test-Path -LiteralPath $tempRoot -PathType Container) {
    Remove-Item -LiteralPath $tempRoot -Force
  }
}
