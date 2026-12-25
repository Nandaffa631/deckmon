# deckmon-watchdog.ps1 - persistent self-heal for phone power cycles
#
# Why this exists:
#   start-deckmon.bat is one-shot (runs at Windows login). The adb reverse
#   tunnel (phone tcp:8080 -> PC tcp:8080) lives in the phone's adbd, so it
#   is destroyed whenever the phone powers off / reboots / loses USB.
#   Nothing recreated it afterwards -> WallPanel "Connection Error" until
#   the launcher was run by hand (and even then it gave up for good if the
#   phone was still booting).
#
# What this watchdog does (loop, every 10s):
#   - keeps deckmon.exe alive and answering /api/health on the PC
#   - when the CPH1933 is back in state "device" but the
#     reverse tunnel is missing: recreate it, re-sync the phone clock
#     (RTC resets to 2022 after battery death), wake + relaunch WallPanel
#     so it does not stay stuck on its pre-tunnel error page
#   - if the phone is listed as "offline" for a long stretch: try
#     "adb reconnect offline", then (last resort, tunnel already dead)
#     restart the adb server once - the bat never does this, which is one
#     way a manual re-run used to fail permanently
#   - "unauthorized" is only logged: it needs a tap on the phone, no
#     command from the PC can approve USB debugging
#
# Startup: deckmon-launcher.vbs launches this hidden. It first runs
# start-deckmon.bat once (the proven cold-boot path: waits for the phone,
# reverse, health, clock, kiosk, framebuffer verify), then supervises.
# start-deckmon.bat also (re)arms this watchdog at its :done label, so
# manual bat runs end up supervised too. Single instance via mutex.
#
# Log: deckmon-watchdog.log (transitions + repairs only, no per-tick spam)

$ErrorActionPreference = 'Continue'
$KIT    = $PSScriptRoot
if (-not $KIT) { $KIT = 'C:\deckmon' }
$ADB    = Join-Path $KIT 'adb.exe'
# Phone to supervise. Set DECKMON_ADB_SERIAL to pin one device; otherwise the
# first phone seen with model $MODEL is used.
$MODEL  = 'CPH1933'
$SERIAL = $env:DECKMON_ADB_SERIAL
$EXE    = Join-Path $KIT 'deckmon.exe'
$CFG    = Join-Path $KIT 'config.windows.json'
$BAT    = Join-Path $KIT 'start-deckmon.bat'
$LOG    = Join-Path $KIT 'deckmon-watchdog.log'
$POLL   = 10

function Write-WLog([string]$Msg) {
  $line = '[{0}] {1}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $Msg
  Write-Host $line
  try { Add-Content -Path $LOG -Value $line -Encoding ascii } catch {}
}

# ---- single instance -------------------------------------------------------
$mutex = New-Object System.Threading.Mutex($false, 'Local\DeckmonWatchdog')
$acquired = $false
try { $acquired = $mutex.WaitOne(0) } catch { $acquired = $false }
if (-not $acquired) {
  Write-WLog 'another watchdog instance already running - exiting'
  exit 0
}

# ---- log rotation (once, at startup; keep it simple) -----------------------
try {
  if ((Test-Path $LOG) -and ((Get-Item $LOG).Length -gt 2MB)) {
    Move-Item $LOG "$LOG.old" -Force
  }
} catch {}

function Invoke-Adb([string[]]$ArgList) {
  # returns stdout+stderr as one string, never throws
  try {
    $out = & $ADB @ArgList 2>&1
    return (@($out) -join "`n")
  } catch {
    return "adb-error: $_"
  }
}

function Test-HostHealth {
  try {
    & curl.exe -fsS -o nul --max-time 2 'http://127.0.0.1:8080/api/health' 2>$null | Out-Null
    return ($LASTEXITCODE -eq 0)
  } catch { return $false }
}

function Start-DeckmonExe {
  $env:DECKMON_CONFIG = $CFG
  Write-WLog 'starting deckmon.exe'
  Start-Process -FilePath $EXE -WorkingDirectory $KIT -WindowStyle Minimized
  Start-Sleep -Seconds 2
}

function Sync-PhoneClock {
  # Same logic as start-deckmon.bat :sync_phone_clock.
  try {
    $hostEpoch  = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
    $phoneRaw   = Invoke-Adb @('-s', $SERIAL, 'shell', 'date', '+%s')
    $phoneEpoch = 0
    if (-not [long]::TryParse(($phoneRaw.Trim() -replace '\D.*$', ''), [ref]$phoneEpoch)) { return }
    $drift = [math]::Abs($phoneEpoch - $hostEpoch)
    Write-WLog "phone clock drift_seconds $drift host=$hostEpoch phone=$phoneEpoch"
    if ($drift -lt 120) { return }
    $hostMs = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    Invoke-Adb @('-s', $SERIAL, 'shell', 'cmd', 'alarm', 'set-time', "$hostMs") | Out-Null
    Write-WLog "phone clock corrected via cmd alarm set-time host_ms $hostMs"
  } catch { Write-WLog "clock sync failed: $_" }
}

function Kiosk-Refresh {
  # Same ordered sequence as start-deckmon.bat :kiosk_refresh.
  Invoke-Adb @('-s', $SERIAL, 'shell', 'input', 'keyevent', '224') | Out-Null
  Invoke-Adb @('-s', $SERIAL, 'shell', 'wm', 'dismiss-keyguard') | Out-Null
  Invoke-Adb @('-s', $SERIAL, 'shell', 'cmd', 'display', 'set-brightness', '1.0') | Out-Null
  Invoke-Adb @('-s', $SERIAL, 'shell', 'am', 'force-stop', 'xyz.wallpanel.app') | Out-Null
  Start-Sleep -Seconds 1
  Invoke-Adb @('-s', $SERIAL, 'shell', 'input', 'keyevent', '3') | Out-Null
  Start-Sleep -Seconds 10
  Invoke-Adb @('-s', $SERIAL, 'shell', 'am', 'start', '-W', '-n', 'xyz.wallpanel.app/.ui.activities.BrowserActivityNative') | Out-Null
  Start-Sleep -Seconds 2
  Invoke-Adb @('-s', $SERIAL, 'shell', 'input', 'keyevent', '224') | Out-Null
  Invoke-Adb @('-s', $SERIAL, 'shell', 'wm', 'dismiss-keyguard') | Out-Null
  Invoke-Adb @('-s', $SERIAL, 'shell', 'cmd', 'display', 'set-brightness', '1.0') | Out-Null
  Write-WLog 'kiosk refreshed (wake, brightness, WallPanel relaunch)'
}

function Repair-Tunnel {
  Write-WLog 'REPAIR: reverse tunnel missing - recreating tcp:8080'
  Invoke-Adb @('-s', $SERIAL, 'reverse', '--remove', 'tcp:8080') | Out-Null
  for ($i = 1; $i -le 5; $i++) {
    $r = Invoke-Adb @('-s', $SERIAL, 'reverse', 'tcp:8080', 'tcp:8080')
    if ($LASTEXITCODE -eq 0 -or $r -match '^8080') { break }
    Write-WLog "reverse attempt $i failed: $r"
    Start-Sleep -Seconds 2
  }
  $list = Invoke-Adb @('-s', $SERIAL, 'reverse', '--list')
  if ($list -match 'tcp:8080') {
    Write-WLog 'REPAIR: reverse tcp:8080 created'
  } else {
    Write-WLog 'REPAIR: reverse still missing - will retry next tick'
    return
  }
  Sync-PhoneClock
  Kiosk-Refresh
}

function Find-Serial {
  # adb lists the model only for a phone it is authorized to talk to.
  foreach ($line in ((Invoke-Adb @('devices', '-l')) -split "`n")) {
    $t = $line.Trim() -split '\s+'
    if ($t.Count -ge 2 -and $t -contains "model:$MODEL") { return $t[0] }
  }
  return $null
}

function Get-PhoneState {
  # returns device|offline|unauthorized|absent for our serial only
  if (-not $script:SERIAL) { $script:SERIAL = Find-Serial }
  $devs = Invoke-Adb @('devices')
  # no serial known yet: still report a phone that waits for the USB prompt
  if (-not $SERIAL -and $devs -match '\sunauthorized') { return 'unauthorized' }
  foreach ($line in ($devs -split "`n")) {
    $t = $line.Trim() -split '\s+'
    if ($t.Count -ge 2 -and $t[0] -eq $SERIAL) { return $t[1] }
  }
  return 'absent'
}

function Get-PresentUsbPid {
  # Diagnostic only: phone USB-present but no ADB interface means its USB
  # mode on the phone is e.g. Audio (18D1:2D02) / MIDI / Charge only.
  # adb cannot see it at all, so without this the log wrongly says
  # "phone not connected (off / cable out)" (seen 2026-12-11 01:22-01:42).
  if (-not $SERIAL) { return $null }
  try {
    $d = Get-PnpDevice -PresentOnly -ErrorAction SilentlyContinue |
      Where-Object { $_.InstanceId -match [regex]::Escape($SERIAL) } |
      Select-Object -First 1
    if ($d -and $d.InstanceId -match 'PID_([0-9A-Fa-f]{4})') { return $Matches[1].ToUpper() }
  } catch {}
  return $null
}

# ---- initial setup via the proven one-shot bat -----------------------------
Write-WLog "watchdog started pid=$PID poll=${POLL}s serial=$(if ($SERIAL) { $SERIAL } else { 'auto' })"
Write-WLog 'running start-deckmon.bat once for initial setup'
try {
  # Do NOT use Start-Process -Wait here (cold-boot deadlock, seen
  # 2026-12-11 19:19 and reproduced 2026-12-12 01:23): the bat starts
  # long-lived grandchildren (deckmon.exe, the adb server daemon) that
  # inherit stdout, and PS5.1/.NET Framework's infinite WaitForExit then
  # never returns even though cmd exited and the bat logged "finished" -
  # the watchdog hung before its supervision loop, mutex held, so no
  # self-heal ever happened. Polling HasExited waits on the process
  # handle only and returns promptly. No output redirection either (the
  # bat logs everything to deckmon-start.log itself).
  $proc = Start-Process -FilePath $env:ComSpec -ArgumentList '/c', "`"$BAT`"" -NoNewWindow -PassThru
  $waitDeadline = (Get-Date).AddSeconds(600)
  while ($proc -and -not $proc.HasExited -and (Get-Date) -lt $waitDeadline) { Start-Sleep -Seconds 2 }
  if ($proc -and $proc.HasExited) {
    $exitCode = 'unknown'
    try { [void]$proc.WaitForExit(3000); $exitCode = $proc.ExitCode } catch {}
    Write-WLog "initial start-deckmon.bat finished exit=$exitCode (details in deckmon-start.log)"
  } else {
    Write-WLog 'initial start-deckmon.bat still running after 600s - entering supervision loop anyway (details in deckmon-start.log)'
  }
} catch {
  Write-WLog "initial bat run failed: $_ (supervision loop will retry repairs)"
}

# ---- supervision loop --------------------------------------------------------
$wasDown      = $false
$offlineStreak = 0
$healthFailStreak = 0

while ($true) {
  Start-Sleep -Seconds $POLL
  try {
    # 1) host side: deckmon.exe alive + answering
    $proc = Get-Process -Name deckmon -ErrorAction SilentlyContinue
    if (-not $proc) {
      $healthFailStreak = 0
      Start-DeckmonExe
    } elseif (-not (Test-HostHealth)) {
      $healthFailStreak++
      Write-WLog "host health failing ($healthFailStreak consecutive polls)"
      if ($healthFailStreak -ge 3) {
        Write-WLog 'restarting deckmon.exe (alive but not answering)'
        Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue
        Start-Sleep -Seconds 1
        Start-DeckmonExe
        $healthFailStreak = 0
      }
    } else {
      $healthFailStreak = 0
    }

    # 2) phone side
    $state = Get-PhoneState
    switch ($state) {
      'device' {
        $offlineStreak = 0
        $list = Invoke-Adb @('-s', $SERIAL, 'reverse', '--list')
        if ($list -match 'tcp:8080') {
          if ($wasDown) {
            Write-WLog 'phone back and tunnel present - waiting for its next poll to succeed'
            $wasDown = $false
          }
        } else {
          if ($wasDown) { Write-WLog 'phone back in state=device, tunnel gone (expected after power cycle)' }
          Repair-Tunnel
          $wasDown = $false
        }
      }
      'offline' {
        $offlineStreak++
        if (-not $wasDown) {
          Write-WLog 'phone listed as offline (booting / USB stuck) - waiting'
          $wasDown = $true
        }
        if ($offlineStreak -eq 3) {
          Write-WLog 'offline 30s - adb reconnect offline'
          Invoke-Adb @('reconnect', 'offline') | Out-Null
        } elseif ($offlineStreak -eq 12) {
          # Tunnel is already dead at this point, so restarting the adb
          # server costs nothing; Repair-Tunnel recreates the tunnel
          # as soon as the phone reaches state=device again.
          Write-WLog 'offline 120s - restarting adb server (last resort)'
          Invoke-Adb @('kill-server') | Out-Null
          Start-Sleep -Seconds 1
          Invoke-Adb @('start-server') | Out-Null
          $offlineStreak = 6
        }
      }
      'unauthorized' {
        if (-not $wasDown) {
          Write-WLog 'ERROR phone unauthorized - tap Allow USB debugging on the phone (cannot be fixed from PC)'
          $wasDown = $true
        }
      }
      default {
        if (-not $wasDown) {
          $usbPid = Get-PresentUsbPid
          if ($usbPid) {
            Write-WLog "phone USB present (PID_$usbPid serial $SERIAL) but no ADB interface - USB mode on phone is Audio/MIDI/Charge only; unlock phone, set USB to File transfer + USB debugging ON, replug cable"
          } else {
            Write-WLog 'phone not connected (off / cable out) - waiting; tunnel will be rebuilt when it returns'
          }
          $wasDown = $true
        }
        $offlineStreak = 0
      }
    }
  } catch {
    Write-WLog "tick error: $_"
  }
}
