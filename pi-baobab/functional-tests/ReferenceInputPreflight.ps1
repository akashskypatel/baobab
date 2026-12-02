function Assert-UsableReferenceInputFile {
  param(
    [Parameter(Mandatory = $true)][string]$InputName,
    [AllowEmptyString()][Parameter(Mandatory = $true)][string]$Path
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
