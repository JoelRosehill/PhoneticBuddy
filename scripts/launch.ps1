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

# Whisper/TTS warm-up means the first answer can take several seconds.
$health = $null
for ($i = 0; $i -lt 20 -and -not $health; $i++) {
  Start-Sleep -Milliseconds 700
  try {
    $health = (Invoke-WebRequest -UseBasicParsing http://127.0.0.1:4321/api/health -TimeoutSec 4).Content
  } catch {
    $health = $null
  }
}

if ($health) {
  Write-Host "Local:  http://127.0.0.1:4321"
  Write-Host "Health: $health"
} else {
  Write-Warning "Server did not answer on 127.0.0.1:4321"
}

$lan = (Get-NetIPAddress -AddressFamily IPv4 |
  Where-Object { $_.IPAddress -like '192.168.*' } |
  Select-Object -First 1).IPAddress
if ($lan) { Write-Host "LAN:    http://$lan`:4321" }

# Caddy keeps its route in runtime config, so re-attach after every restart.
& node scripts/attach-caddy.mjs
