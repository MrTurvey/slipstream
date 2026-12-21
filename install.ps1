# Install slipstream on Windows (PowerShell 5.1 or later):
#   irm https://raw.githubusercontent.com/MrTurvey/slipstream/master/install.ps1 | iex
# Installs to %LOCALAPPDATA%\Programs\slipstream and adds it to your user PATH.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'   # makes Invoke-WebRequest much faster on 5.1
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$repo = 'MrTurvey/slipstream'
$base = "https://github.com/$repo/releases/latest/download"
$arch = switch ($env:PROCESSOR_ARCHITECTURE) { 'ARM64' { 'arm64' } 'x86' { '386' } default { 'amd64' } }
$asset = "slipstream-windows-$arch.exe"

$dir = Join-Path $env:LOCALAPPDATA 'Programs\slipstream'
New-Item -ItemType Directory -Force -Path $dir | Out-Null
$exe = Join-Path $dir 'slipstream.exe'
$tmp = "$exe.download"

Write-Host "Downloading $asset..."
Invoke-WebRequest -Uri "$base/$asset" -OutFile $tmp -UseBasicParsing
$sums = Invoke-WebRequest -Uri "$base/checksums.txt" -UseBasicParsing
$text = if ($sums.Content -is [byte[]]) { [Text.Encoding]::UTF8.GetString($sums.Content) } else { $sums.Content }
$line = ($text -split "`n") | Where-Object { $_.Trim() -match "[ *]$([regex]::Escape($asset))$" } | Select-Object -First 1
$expected = if ($line) { ($line.Trim() -split '\s+')[0] } else { '' }
$actual = (Get-FileHash -Path $tmp -Algorithm SHA256).Hash
if (-not $expected -or $actual -ne $expected) {
    Remove-Item $tmp -Force
    throw "Checksum check failed for $asset; not installing."
}
Move-Item -Force $tmp $exe

$userPath = [Environment]::GetEnvironmentVariable('Path', 'User')
if (-not (($userPath -split ';') -contains $dir)) {
    [Environment]::SetEnvironmentVariable('Path', (($userPath.TrimEnd(';'), $dir) -join ';').TrimStart(';'), 'User')
    $env:Path = "$env:Path;$dir"
    Write-Host "Added $dir to your PATH (new terminals will see it)."
}
Write-Host "Installed $exe ($(& $exe --version)). Run: slipstream"
