# Starts PhoneticBuddy from this project folder and re-attaches the public host.
#
#   powershell -ExecutionPolicy Bypass -File scripts\launch.ps1
#
# Safe to run repeatedly: it stops whatever holds port 4321 first.

$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

Write-Host "PhoneticBuddy: $root"

$listener = Get-NetTCPConnection -LocalPort 4321 -State Listen -ErrorAction SilentlyContinue
if ($listener) {
  Write-Host "Stopping existing server (PID $($listener.OwningProcess))"
  Stop-Process -Id $listener.OwningProcess -Force
  Start-Sleep -Seconds 1
}

Start-Process node `
  -ArgumentList "--env-file=.env", "server/index.mjs" `
  -WorkingDirectory $root `
  -WindowStyle Hidden

Start-Sleep -Seconds 3

try {
  $health = (Invoke-WebRequest -UseBasicParsing http://127.0.0.1:4321/api/health -TimeoutSec 8).Content
  Write-Host "Local:  http://127.0.0.1:4321"
  Write-Host "Health: $health"
} catch {
  Write-Warning "Server did not answer on 127.0.0.1:4321"
}

# Caddy keeps its route in runtime config, so re-attach after every restart.
& node scripts/attach-caddy.mjs
