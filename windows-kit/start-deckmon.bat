@echo off
rem deckmon Windows launcher v5.1 - single-target, reverse-safe, clock self-heal
rem v5.1: at :done, (re)arm deckmon-watchdog.ps1 so a manual run of this bat
rem also ends up supervised. The watchdog recreates the adb reverse tunnel
rem and relaunches WallPanel when the phone returns from power-off/reboot
rem (the tunnel lives in the phone's adbd and dies with it; this one-shot
rem bat alone left the dashboard on Connection Error after every phone
rem power cycle). Startup shortcut -> VBS -> watchdog -> this bat once.
rem Based on the proven Linux flow:
rem   1. find the Oppo CPH1933 and pin every adb command to its serial
rem   2. wait until that phone is in state "device" (retry, no pause-hang)
rem   3. adb reverse tcp:8080 tcp:8080 with retries
rem   4. start deckmon.exe minimized using config.windows.json when present
rem   5. wait for /api/health, sync phone clock, wake screen, refresh WallPanel
rem   6. capture the framebuffer and relaunch once if it is still black
rem
rem v5 additions:
rem   - logs boot time and minutes-since-boot at start; a run starting
rem     within 10 minutes of boot that finds deckmon.exe not running is
rem     logged as COLD-LOGIN-CANDIDATE (the cold-login autostart proof:
rem     just reboot/logoff once and read deckmon-start.log)
rem   - phone wait raised to 90 tries x 2s (cold boot: adb daemon and
rem     USB enumeration can take well over the old 60s)
rem   - phone clock self-heal: compares phone epoch (date +%s) with host
rem     epoch; if drift exceeds 120s it resets the phone clock with
rem     "cmd alarm set-time" (works for adb shell on Android 11 Oppo,
rem     unlike settings put which needs WRITE_SECURE_SETTINGS)
rem
rem Safety rules:
rem   - NEVER run "adb kill-server": it drops the reverse tunnel.
rem   - NEVER send commands to other devices.
rem   - No PAUSE anywhere: this also runs hidden at login via the VBS.
rem   - Use ping instead of timeout: timeout fails in the hidden VBS context.
rem
rem Everything is logged to deckmon-start.log next to this script.
setlocal enableextensions enabledelayedexpansion
set "HERE=%~dp0"
if "%HERE:~-1%"=="\" set "HERE=%HERE:~0,-1%"
set "LOG=%HERE%\deckmon-start.log"
rem Phone to drive: DECKMON_ADB_SERIAL pins one device, else match by model.
set "TARGET_SERIAL=%DECKMON_ADB_SERIAL%"
set "TARGET_MODEL=CPH1933"
set "SERIAL="

rem ---- locate adb: bundled adb.exe first, then PATH, then the SDK ----
set "ADB="
if exist "%HERE%\adb.exe" set "ADB=%HERE%\adb.exe"
if not defined ADB for %%A in (adb.exe) do if not defined ADB set "ADB=%%~$PATH:A"
if not defined ADB if exist "%LOCALAPPDATA%\Android\Sdk\platform-tools\adb.exe" set "ADB=%LOCALAPPDATA%\Android\Sdk\platform-tools\adb.exe"
if not defined ADB goto no_adb
call :log ===== start-deckmon v5.1 =====
call :log adb found

rem ---- boot-delta marker: proves (or disproves) the cold-login autostart ----
set "BOOTTIME="
set "BOOTMIN="
for /f "delims=" %%B in ('powershell -NoProfile -NonInteractive -Command "(Get-CimInstance Win32_OperatingSystem).LastBootUpTime"') do set "BOOTTIME=%%B"
for /f "delims=" %%M in ('powershell -NoProfile -NonInteractive -Command "[int](((Get-Date)-(Get-CimInstance Win32_OperatingSystem).LastBootUpTime).TotalMinutes)"') do set "BOOTMIN=%%M"
if defined BOOTTIME call :log boot-time %BOOTTIME%
if defined BOOTMIN call :log boot-to-start-minutes %BOOTMIN%
if not defined BOOTMIN goto boot_done
if %BOOTMIN% LSS 10 call :log COLD-LOGIN-CANDIDATE start within 10 min of boot - autostart fired if not run manually just now
:boot_done

rem Start the server only if needed. Killing it would drop the reverse tunnel.
"%ADB%" start-server >>"%LOG%" 2>&1

rem ---- find the target phone, never touch other devices ----
set /a TRY=0
:find_device
call :detect_serial
if defined SERIAL goto device_found
set /a TRY+=1
if %TRY% GEQ 90 goto no_device
if %TRY% EQU 1 call :log waiting for %TARGET_MODEL% state=device try 1
set /a MOD=TRY%%10
if !MOD! EQU 0 call :log waiting for %TARGET_MODEL% state=device try !TRY!
call :sleep 2
goto find_device
:device_found
"%ADB%" -s %SERIAL% get-state >>"%LOG%" 2>&1
call :log target serial %SERIAL% state=device
goto reverse_phase

:no_device
call :log ERROR %TARGET_MODEL% not found in state=device - skipping phone steps
"%ADB%" devices -l >>"%LOG%" 2>&1
goto launch

rem ---- adb reverse, retried; no kill-server ----
:reverse_phase
set /a TRY=0
:retry_reverse
"%ADB%" -s %SERIAL% reverse tcp:8080 tcp:8080 >>"%LOG%" 2>&1
if not errorlevel 1 goto reverse_ok
set /a TRY+=1
call :log reverse failed try %TRY%
if %TRY% GEQ 15 goto reverse_gave_up
call :sleep 2
goto retry_reverse
:reverse_ok
call :log reverse tcp 8080 created for %SERIAL%
"%ADB%" -s %SERIAL% reverse --list >>"%LOG%" 2>&1
goto launch
:reverse_gave_up
call :log ERROR reverse still failing - continuing anyway

:launch
rem ---- locate the binary ----
set "EXE=%HERE%\deckmon.exe"
if not exist "%EXE%" if exist "%HERE%\..\bin\deckmon.exe" set "EXE=%HERE%\..\bin\deckmon.exe"
if exist "%EXE%" goto exe_ok
call :log ERROR deckmon.exe not found next to this script or in ..\bin
exit /b 1
:exe_ok

rem ---- locate the config ----
set "CFG=%HERE%\config.windows.json"
if not exist "%CFG%" if exist "%HERE%\..\config.windows.json" set "CFG=%HERE%\..\config.windows.json"
if not exist "%CFG%" set "CFG=%HERE%\config.json"
if not exist "%CFG%" if exist "%HERE%\..\config.json" set "CFG=%HERE%\..\config.json"
set "DECKMON_CONFIG=%CFG%"
call :log config found

tasklist /FI "IMAGENAME eq deckmon.exe" 2>nul | findstr /I "deckmon.exe" >nul
if not errorlevel 1 goto already_running
call :log starting deckmon.exe minimized
start "" /min /d "%HERE%" "%EXE%"
goto wait_health
:already_running
call :log deckmon.exe already running

:wait_health
where curl.exe >nul 2>&1
if errorlevel 1 goto health_nocurl
set /a TRY=0
:health_loop
curl.exe -fsS -o nul --max-time 2 http://127.0.0.1:8080/api/health >nul 2>&1
if not errorlevel 1 goto health_ok
set /a TRY+=1
if %TRY% LSS 15 goto health_retry
call :log WARN health check not answering yet - continuing
goto health_done
:health_retry
call :sleep 2
goto health_loop
:health_ok
call :log health check ok
goto health_done
:health_nocurl
call :sleep 3
:health_done

rem ---- wake the phone and refresh the kiosk ----
rem Order matters: wake, dismiss keyguard and force brightness BEFORE the
rem relaunch, then wake and force brightness again AFTER it. ColorOS can
rem blank the panel during the relaunch rotation.
if not defined SERIAL goto done
call :sync_phone_clock
call :kiosk_refresh

rem ---- verify the framebuffer instead of trusting am start ----
call :capture
if %SHOTSIZE% GEQ 20000 goto kiosk_ok
call :log WARN framebuffer looks black %SHOTSIZE% bytes - relaunching once
call :kiosk_refresh
call :capture
if %SHOTSIZE% GEQ 20000 goto kiosk_ok
call :log ERROR framebuffer still black %SHOTSIZE% bytes - manual check needed
goto done

:kiosk_ok
call :log framebuffer ok %SHOTSIZE% bytes - dashboard expected

:done
rem ---- arm the watchdog (self-heal after phone power cycles) ----
rem Guarded by a mutex inside the watchdog: if it is already running this
rem second instance exits immediately, so this is safe to run every time.
if exist "%HERE%\deckmon-watchdog.ps1" start "" /min powershell.exe -NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "%HERE%\deckmon-watchdog.ps1"
call :log finished
endlocal
exit /b 0

:no_adb
call :log ERROR adb not found - phone will not reach the dashboard
endlocal
exit /b 1

rem ---- helpers ----

:detect_serial
rem Prefer the known serial, but only when it is really in state device.
set "SERIAL="
if not defined TARGET_SERIAL goto detect_by_model
for /f "delims=" %%S in ('"%ADB%" -s %TARGET_SERIAL% get-state 2^>nul') do (
  if /i "%%S"=="device" set "SERIAL=%TARGET_SERIAL%"
)
if defined SERIAL goto :eof
rem Otherwise match by model, still requiring state=device.
:detect_by_model
for /f "tokens=1,2" %%A in ('"%ADB%" devices -l 2^>nul ^| findstr /i /c:"model:%TARGET_MODEL%"') do (
  if /i "%%B"=="device" set "SERIAL=%%A"
)
goto :eof

:sync_phone_clock
rem Phone epoch via date +%s vs host epoch; reset with cmd alarm if drifted.
rem cmd alarm set-time works for adb shell on Android 11 (verified
rem 2026-12-10: phone 2022-01-01 corrected to host time). settings put
rem global auto_time instead fails: WRITE_SECURE_SETTINGS denied.
set "HOST_EPOCH="
set "PHONE_EPOCH="
for /f "delims=" %%T in ('powershell -NoProfile -NonInteractive -Command "[DateTimeOffset]::UtcNow.ToUnixTimeSeconds()"') do set "HOST_EPOCH=%%T"
for /f "delims=" %%T in ('"%ADB%" -s %SERIAL% shell date +%%s') do set "PHONE_EPOCH=%%T"
if not defined HOST_EPOCH goto :eof
if not defined PHONE_EPOCH goto :eof
if not "%PHONE_EPOCH:~0,10%"=="%PHONE_EPOCH%" goto :eof
set /a DRIFT=%PHONE_EPOCH%-%HOST_EPOCH%
if not defined DRIFT goto :eof
if %DRIFT% LSS 0 set /a DRIFT=-DRIFT
call :log phone clock drift_seconds %DRIFT% host=%HOST_EPOCH% phone=%PHONE_EPOCH%
if %DRIFT% LSS 120 goto :eof
set "HOST_MS="
for /f "delims=" %%T in ('powershell -NoProfile -NonInteractive -Command "[DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()"') do set "HOST_MS=%%T"
if not defined HOST_MS goto :eof
"%ADB%" -s %SERIAL% shell cmd alarm set-time %HOST_MS% >>"%LOG%" 2>&1
call :log phone clock corrected via cmd alarm set-time host_ms %HOST_MS%
goto :eof

:kiosk_refresh
"%ADB%" -s %SERIAL% shell input keyevent 224 >>"%LOG%" 2>&1
"%ADB%" -s %SERIAL% shell wm dismiss-keyguard >>"%LOG%" 2>&1
"%ADB%" -s %SERIAL% shell cmd display set-brightness 1.0 >>"%LOG%" 2>&1
"%ADB%" -s %SERIAL% shell am force-stop xyz.wallpanel.app >>"%LOG%" 2>&1
call :sleep 1
"%ADB%" -s %SERIAL% shell input keyevent 3 >>"%LOG%" 2>&1
call :sleep 10
"%ADB%" -s %SERIAL% shell am start -W -n xyz.wallpanel.app/.ui.activities.BrowserActivityNative >>"%LOG%" 2>&1
call :sleep 2
"%ADB%" -s %SERIAL% shell input keyevent 224 >>"%LOG%" 2>&1
"%ADB%" -s %SERIAL% shell wm dismiss-keyguard >>"%LOG%" 2>&1
"%ADB%" -s %SERIAL% shell cmd display set-brightness 1.0 >>"%LOG%" 2>&1
call :log kiosk refreshed wake brightness relaunch done
goto :eof

:capture
rem A healthy dashboard screenshot is roughly 230-260 KB; black is about 6 KB.
set "SHOT=%TEMP%\deckmon-framebuffer.png"
del /q "%SHOT%" >nul 2>&1
"%ADB%" -s %SERIAL% shell screencap -p /sdcard/deckmon-check.png >>"%LOG%" 2>&1
"%ADB%" -s %SERIAL% pull /sdcard/deckmon-check.png "%SHOT%" >>"%LOG%" 2>&1
"%ADB%" -s %SERIAL% shell rm -f /sdcard/deckmon-check.png >>"%LOG%" 2>&1
set "SHOTSIZE=0"
if exist "%SHOT%" for %%F in ("%SHOT%") do set "SHOTSIZE=%%~zF"
goto :eof

:sleep
set "SLEEP_SECONDS=%~1"
set /a SLEEP_PINGS=SLEEP_SECONDS+1
ping -n %SLEEP_PINGS% 127.0.0.1 >nul
goto :eof

:log
echo [%DATE% %TIME%] %*
echo [%DATE% %TIME%] %*>>"%LOG%"
goto :eof
