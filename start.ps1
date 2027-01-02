<#
  Starts Victor and Axum.

  Written for Windows PowerShell 5.1, which is what ships with Windows, so no
  7-only syntax: no ternaries, no null-coalescing, no parallel loops.

  Everything here exists because it went wrong once. Running from the wrong
  folder, sitting on the wrong branch, stale workspace links after a branch
  change, a port still held by a window left open. Each became a confusing
  error somewhere far from its cause, so each is checked here by name.
#>
[CmdletBinding()]
param(
  [switch] $SkipBuild,   # Serve what is already built.
  [switch] $VictorOnly,
  [switch] $AxumOnly
)

$ErrorActionPreference = 'Stop'
$VICTOR_PORT = 5173
$AXUM_PORT = 5174
$started = @()

<#
  On Windows these are batch shims and must be named in full; PowerShell will
  not find `npm` on its own. Elsewhere, where PowerShell 7 also runs, the bare
  name is correct and the .cmd does not exist. Resolved once, here, rather
  than hard-coded at each call site: `$env:OS` reports Windows in both
  Windows PowerShell 5.1 and PowerShell 7, while `$IsWindows` exists only in 7.
#>
$onWindows = ($env:OS -eq 'Windows_NT')
if ($onWindows) { $NPM = 'npm.cmd'; $NPX = 'npx.cmd' } else { $NPM = 'npm'; $NPX = 'npx' }

function Say([string] $label, [string] $state, [string] $colour) {
  Write-Host ("  {0,-34}" -f $label) -NoNewline
  Write-Host $state -ForegroundColor $colour
}

function Stop-Started {
  foreach ($p in $started) {
    if ($p -and -not $p.HasExited) { Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue }
  }
}

function Get-PortHolder([int] $port) {
  try {
    $held = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue
    if ($held) { return ($held | Select-Object -First 1).OwningProcess }
  } catch { }
  return $null
}

function Test-PortFree([int] $port) {
  # Get-NetTCPConnection is absent on some builds, so fall back to a connect.
  try {
    $held = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue
    return ($null -eq $held)
  } catch {
    $probe = New-Object Net.Sockets.TcpClient
    try { $probe.Connect('127.0.0.1', $port); $probe.Close(); return $false }
    catch { return $true }
  }
}

function Start-Served([string] $name, [string] $config, [int] $port) {
  $cmdArgs = @('vite', 'preview')
  if ($config) { $cmdArgs += @('--config', $config) }
  # Splatted because -WindowStyle exists only on Windows, and passing it
  # elsewhere is a hard error rather than something ignored.
  $how = @{
    FilePath         = $NPX
    ArgumentList     = $cmdArgs
    PassThru         = $true
    WorkingDirectory = $PSScriptRoot
  }
  if ($onWindows) { $how['WindowStyle'] = 'Hidden' }
  $p = Start-Process @how
  $script:started += $p

  # Wait for it to answer rather than guessing how long a build takes.
  for ($i = 0; $i -lt 60; $i++) {
    Start-Sleep -Milliseconds 500
    if ($p.HasExited) { Say $name 'failed to start' 'Red'; return $false }
    try {
      Invoke-WebRequest -Uri "http://localhost:$port/" -UseBasicParsing -TimeoutSec 2 | Out-Null
      Say $name "http://localhost:$port" 'Green'
      return $true
    } catch { }
  }
  Say $name 'did not answer in 30s' 'Red'
  return $false
}

try {
  Write-Host ''
  Write-Host '  Victor and Axum' -ForegroundColor Cyan
  Write-Host ''

  Set-Location $PSScriptRoot

  # The folder. Every other check is meaningless if this is not the project.
  if (-not (Test-Path 'package.json')) { throw "No package.json in $PSScriptRoot. Keep this script inside the project folder." }
  $manifest = Get-Content 'package.json' -Raw | ConvertFrom-Json
  if ($manifest.name -ne 'victor') { throw "$PSScriptRoot is not the Victor project (package.json says '$($manifest.name)')." }
  Say 'Project folder' 'ok' 'Green'

  foreach ($needed in @('node', $NPM)) {
    if (-not (Get-Command $needed -ErrorAction SilentlyContinue)) {
      throw "$needed is not installed, or not on PATH. Install Node.js from nodejs.org, reopen this window, and run it again."
    }
  }
  Say 'Node' ((& node --version) -replace '^v', '') 'Green'

  # The branch, reported rather than changed: switching could discard work.
  $branch = (& git rev-parse --abbrev-ref HEAD 2>$null)
  if ($LASTEXITCODE -eq 0) { Say 'Branch' $branch 'Gray' }

  # Workspace links, which a branch change leaves stale. The package names
  # resolve through them, and without them a build fails with dozens of
  # errors about missing modules that never mention node_modules.
  & node 'scripts/check-links.mjs' 2>$null | Out-Null
  if ($LASTEXITCODE -ne 0) {
    Say 'Workspace links' 'stale - running npm install' 'Yellow'
    & $NPM install
    if ($LASTEXITCODE -ne 0) { throw 'npm install failed. Its output is above.' }
    Say 'Workspace links' 'installed' 'Green'
  } else {
    Say 'Workspace links' 'ok' 'Green'
  }

  # The ports, checked before building so a clash is not found ten minutes in.
  $wantVictor = -not $AxumOnly
  $wantAxum = -not $VictorOnly
  foreach ($wanted in @(@($wantVictor, $VICTOR_PORT, 'Victor'), @($wantAxum, $AXUM_PORT, 'Axum'))) {
    if (-not $wanted[0]) { continue }
    $port = $wanted[1]
    if (Test-PortFree $port) { continue }
    $holder = Get-PortHolder $port
    $how = "Close the window running it, then run this again."
    if ($holder) { $how = "Stop it with:  Stop-Process -Id $holder      then run this again." }
    throw "$($wanted[2]) needs port $port and something already has it. $how"
  }
  Say 'Ports' 'free' 'Green'

  if (-not $SkipBuild) {
    Say 'Building' 'this takes a minute' 'Gray'
    if ($wantVictor) { & $NPM run build; if ($LASTEXITCODE -ne 0) { throw 'Victor failed to build. Its output is above.' } }
    if ($wantAxum) { & $NPM run build:axum; if ($LASTEXITCODE -ne 0) { throw 'Axum failed to build. Its output is above.' } }
    Say 'Built' 'ok' 'Green'
  }

  Write-Host ''
  $ok = $true
  if ($wantVictor) { $ok = (Start-Served 'Victor' '' $VICTOR_PORT) -and $ok }
  if ($wantAxum) { $ok = (Start-Served 'Axum' 'vite.axum.config.ts' $AXUM_PORT) -and $ok }
  if (-not $ok) { throw 'Something did not come up. See above.' }

  <#
    Opening a browser is a convenience, never a reason to stop. The servers
    are up and their addresses are printed above, so a machine with no
    default browser, or none this can reach, should still end with two
    applications running rather than an error.
  #>
  foreach ($address in @("http://localhost:$VICTOR_PORT/", "http://localhost:$AXUM_PORT/")) {
    if ($address -like "*$VICTOR_PORT*" -and -not $wantVictor) { continue }
    if ($address -like "*$AXUM_PORT*" -and -not $wantAxum) { continue }
    try {
      if ($onWindows) { Start-Process $address }
      elseif (Get-Command 'xdg-open' -ErrorAction SilentlyContinue) { & xdg-open $address }
    } catch {
      Write-Host "  Could not open a browser. Go to $address yourself." -ForegroundColor Yellow
    }
  }

  Write-Host ''
  Write-Host '  Opened in your browser. Leave this window open; closing it stops them.' -ForegroundColor Gray
  Write-Host '  Press Ctrl+C to stop.' -ForegroundColor Gray
  Write-Host ''

  while ($true) {
    Start-Sleep -Seconds 2
    foreach ($p in $started) {
      if ($p.HasExited) { Write-Host '  One of them stopped. Shutting down.' -ForegroundColor Yellow; return }
    }
  }
} catch {
  Write-Host ''
  Write-Host "  $($_.Exception.Message)" -ForegroundColor Red
  Write-Host ''
  exit 1
} finally {
  Stop-Started
}
