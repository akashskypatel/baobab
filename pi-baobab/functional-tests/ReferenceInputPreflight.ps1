function Assert-UsableReferenceInputFile {
  param(
    [Parameter(Mandatory = $true)][string]$InputName,
    [AllowNull()][AllowEmptyString()][Parameter(Mandatory = $true)][string]$Path
  )

  if ([string]::IsNullOrWhiteSpace($Path)) {
    throw "$InputName path is missing."
  }

  $stream = $null
  $length = 0L
  $firstByte = -1
  $failure = $null
  try {
    $inputFile = Get-Item -LiteralPath $Path -ErrorAction Stop
    if ($inputFile.PSIsContainer) {
      $failure = 'not-file'
    } else {
      $stream = [System.IO.File]::Open(
        $inputFile.FullName,
        [System.IO.FileMode]::Open,
        [System.IO.FileAccess]::Read,
        [System.IO.FileShare]::Read
      )
      $length = $stream.Length
      if ($length -gt 0) { $firstByte = $stream.ReadByte() }
    }
  } catch {
    $failure = 'missing-or-unreadable'
  } finally {
    if ($stream) {
      $stream.Dispose()
    }
  }

  if ($failure -eq 'not-file') { throw "$InputName path must name a file." }
  if ($failure) { throw "$InputName file is missing or unreadable." }
  if ($length -eq 0) { throw "$InputName file is empty." }
  if ($firstByte -lt 0) { throw "$InputName file cannot be read." }
}

function Assert-ApprovedCandidateInputs {
  param(
    [AllowNull()][AllowEmptyString()][string]$LlamaServerPath,
    [AllowNull()][AllowEmptyString()][string]$ModelPath,
    [AllowNull()][AllowEmptyString()][string]$ChatTemplatePath
  )

  Assert-UsableReferenceInputFile -InputName 'llama-server executable' -Path $LlamaServerPath
  Assert-UsableReferenceInputFile -InputName 'converted F16 model' -Path $ModelPath
  Assert-UsableReferenceInputFile -InputName 'reviewed generic base-text template' -Path $ChatTemplatePath

  $modelSha256 = (Get-FileHash -Algorithm SHA256 -LiteralPath $ModelPath).Hash
  if ($modelSha256 -ne '865C522D53F5E84C0A79B39789F43E829023F3D6DEA9D92F5DAD7451CBAC7E5A') {
    throw 'The model file is not the approved converted F16 output.'
  }
  $templateSha256 = (Get-FileHash -Algorithm SHA256 -LiteralPath $ChatTemplatePath).Hash
  if ($templateSha256 -ne 'AD5F8CB5867ACAB6983E73AA1E4CB14272D43ECF81F8B69B32A2483FEA15C05B') {
    throw 'The chat template is not the reviewed generic base-text template.'
  }
  [pscustomobject]@{ ModelSha256 = $modelSha256; TemplateSha256 = $templateSha256 }
}
