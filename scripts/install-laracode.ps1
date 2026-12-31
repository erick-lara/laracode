# Installs or updates the Laracode desktop app on Windows.
#
#   irm https://raw.githubusercontent.com/erick-lara/laracode/main/scripts/install-laracode.ps1 | iex
#
# LARACODE_DOWNLOAD_URL replaces the folder the files are downloaded from.
& {
  $ErrorActionPreference = "Stop"
  # The progress bar makes Windows PowerShell 5.1 downloads many times slower.
  $ProgressPreference = "SilentlyContinue"
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

  $base = if ($env:LARACODE_DOWNLOAD_URL) { $env:LARACODE_DOWNLOAD_URL.TrimEnd("/") } else { "https://github.com/erick-lara/laracode/releases/latest/download" }
  $file = "Laracode-windows-x64.exe"
  if (Get-Process -Name "Laracode" -ErrorAction SilentlyContinue) {
    throw "Laracode is open. Quit it, then run this again."
  }

  $tmp = Join-Path ([IO.Path]::GetTempPath()) ("laracode-" + [IO.Path]::GetRandomFileName())
  New-Item -ItemType Directory -Path $tmp | Out-Null
  try {
    Write-Host "Downloading $file"
    Invoke-WebRequest -UseBasicParsing "$base/$file" -OutFile (Join-Path $tmp $file)
    Invoke-WebRequest -UseBasicParsing "$base/SHA256SUMS" -OutFile (Join-Path $tmp "SHA256SUMS")
    $line = Get-Content (Join-Path $tmp "SHA256SUMS") | Where-Object { $_.EndsWith("  $file") } | Select-Object -First 1
    $actual = (Get-FileHash -Algorithm SHA256 (Join-Path $tmp $file)).Hash
    if (-not $line -or $actual -ne ($line -split " ")[0]) { throw "$file does not match its checksum" }

    Write-Host "Installing"
    $setup = Start-Process -FilePath (Join-Path $tmp $file) -ArgumentList "/S" -Wait -PassThru
    if ($setup.ExitCode -ne 0) { throw "The installer failed with exit code $($setup.ExitCode)" }
    Write-Host "Installed. Open Laracode from the Start menu."
  } finally {
    Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue
  }
}
