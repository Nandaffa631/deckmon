$ErrorActionPreference = 'Stop'

$kit = $PSScriptRoot
$startup = [Environment]::GetFolderPath('Startup')
$ws = New-Object -ComObject WScript.Shell

$lnkPath = Join-Path $startup 'deckmon.lnk'
$lnk = $ws.CreateShortcut($lnkPath)
$lnk.TargetPath = Join-Path $env:SystemRoot 'System32\wscript.exe'
$lnk.Arguments = '"' + (Join-Path $kit 'deckmon-launcher.vbs') + '"'
$lnk.WorkingDirectory = $kit
$lnk.WindowStyle = 7
$lnk.Description = 'deckmon dashboard (adb reverse + web UI)'
$lnk.Save()

# Reuse the already-authorized adb key so the phone does not ask again.
$android = Join-Path $env:USERPROFILE '.android'
New-Item -ItemType Directory -Force -Path $android | Out-Null
foreach ($f in @('adbkey', 'adbkey.pub')) {
  $src = Join-Path $kit $f
  if (Test-Path $src) {
    Copy-Item $src (Join-Path $android $f) -Force
  }
}

Write-Host ''
Write-Host 'Autostart installed:' $lnkPath
Write-Host 'adb key copied to:' $android
Write-Host ''
