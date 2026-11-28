param(
  [string]$Version = "v0.1.0",
  [switch]$SkipIconCacheRefresh
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

# 本地打包前若旧版 TokenPulse.exe 仍在运行（含托盘驻留），先关闭以释放文件锁
$running = Get-Process -Name "TokenPulse" -ErrorAction SilentlyContinue
if ($running) {
  Write-Output "Stopping running TokenPulse.exe (PID=$($running.Id -join ',')) ..."
  $running | Stop-Process -Force
  Start-Sleep -Milliseconds 400
}

$commit = (git rev-parse --short HEAD 2>$null)
if (-not $commit) { $commit = "dev" }
$buildDate = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")

$ldflags = "-s -w -X 'TokenPulse/internal/app.Version=$Version' -X 'TokenPulse/internal/app.Commit=$commit' -X 'TokenPulse/internal/app.BuildDate=$buildDate'"

$wailsExe = Join-Path (go env GOPATH) "bin\wails.exe"
if (-not (Test-Path $wailsExe)) {
  $wailsCmd = Get-Command wails -ErrorAction Stop
  $wailsExe = $wailsCmd.Source
}

Write-Output "Building TokenPulse $Version ($commit) ..."
& $wailsExe build -clean -ldflags $ldflags
if ($LASTEXITCODE -ne 0) {
  throw "wails build failed with exit code $LASTEXITCODE"
}

$exePath = Join-Path $root "packaging\bin\TokenPulse.exe"
if (-not (Test-Path $exePath)) {
  throw "Expected binary not found at $exePath"
}

$distDir = Join-Path $root "dist"
if (Test-Path $distDir) { Remove-Item $distDir -Recurse -Force }
New-Item -ItemType Directory -Path $distDir -Force | Out-Null

$stageDir = Join-Path $distDir "TokenPulse-$Version-windows-amd64"
New-Item -ItemType Directory -Path $stageDir -Force | Out-Null

Copy-Item $exePath (Join-Path $stageDir "TokenPulse.exe")
Copy-Item (Join-Path $root "README.md") (Join-Path $stageDir "README.md")
Copy-Item (Join-Path $root "LICENSE") (Join-Path $stageDir "LICENSE")
Copy-Item (Join-Path $root "CHANGELOG.md") (Join-Path $stageDir "CHANGELOG.md")

$zipPath = Join-Path $distDir "TokenPulse-$Version-windows-amd64.zip"
Compress-Archive -Path "$stageDir\*" -DestinationPath $zipPath -Force
Remove-Item $stageDir -Recurse -Force

$hash = (Get-FileHash -Path $zipPath -Algorithm SHA256).Hash.ToLower()
$fileName = Split-Path -Leaf $zipPath
"$hash  $fileName" | Set-Content -Path (Join-Path $distDir "SHA256SUMS.txt") -Encoding UTF8

if (-not $SkipIconCacheRefresh) {
  $code = @'
using System;
using System.Runtime.InteropServices;
public static class ShellRefresh {
  [DllImport("shell32.dll")]
  public static extern void SHChangeNotify(uint wEventId, uint uFlags, IntPtr dwItem1, IntPtr dwItem2);
}
'@
  Add-Type -TypeDefinition $code -ErrorAction SilentlyContinue | Out-Null
  [ShellRefresh]::SHChangeNotify(0x08000000, 0x0000, [IntPtr]::Zero, [IntPtr]::Zero)
}

Write-Output "Release artifact ready: $zipPath"
Get-Content (Join-Path $distDir "SHA256SUMS.txt")
