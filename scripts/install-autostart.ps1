# Registers PhoneticBuddy to start at logon.
#
#   powershell -ExecutionPolicy Bypass -File scripts\install-autostart.ps1
#
# Creates a shortcut in the current user's Startup folder, so no admin rights
# and no scheduled-task registration are needed. Remove it by deleting the
# shortcut, or run this with -Remove.

param([switch]$Remove)

$root = Split-Path -Parent $PSScriptRoot
$startup = [Environment]::GetFolderPath("Startup")
$link = Join-Path $startup "PhoneticBuddy.lnk"

if ($Remove) {
  if (Test-Path $link) {
    Remove-Item $link -Force
    Write-Host "Removed: $link"
  } else {
    Write-Host "Nothing to remove."
  }
  exit 0
}

$target = Join-Path $env:SystemRoot "System32\WindowsPowerShell\v1.0\powershell.exe"
$args = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$root\scripts\launch.ps1`""

$shell = New-Object -ComObject WScript.Shell
$shortcut = $shell.CreateShortcut($link)
$shortcut.TargetPath = $target
$shortcut.Arguments = $args
$shortcut.WorkingDirectory = $root
$shortcut.WindowStyle = 7          # minimised
$shortcut.Description = "Start PhoneticBuddy on port 4321"
$shortcut.Save()

Write-Host "Installed: $link"
Write-Host "PhoneticBuddy will start from $root at your next logon."
Write-Host "Run with -Remove to undo."
