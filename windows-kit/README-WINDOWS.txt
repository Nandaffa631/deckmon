DECKMON - Windows kit
=====================

The same dashboard as on Linux. The phone needs no changes: WallPanel still
opens http://localhost:8080, and the Windows server sends the data over the
USB cable (adb reverse).

INSTALL (once)
--------------
1. Extract the whole ZIP to  C:\deckmon
   Do not run it from inside the ZIP or from the Downloads folder.
2. If there is no adb.exe in the folder, download "SDK Platform-Tools for
   Windows" from
      https://developer.android.com/tools/releases/platform-tools
   and copy adb.exe, AdbWinApi.dll and AdbWinUsbApi.dll into C:\deckmon
3. Double-click  SETUP-AUTOSTART.bat
   It does three things:
   - adds a "deckmon" shortcut to the Windows Startup folder
   - if adbkey and adbkey.pub are in this folder, copies them to
     %USERPROFILE%\.android so the phone does not ask to allow USB
     debugging again. This replaces any adb key already there.
   - starts deckmon
4. From now on the dashboard starts when you log in to Windows.

REQUIREMENTS
------------
- A USB cable to the phone's data port.
- USB debugging turned on in the phone.
- A phone of model CPH1933. For another phone, set the environment variable
  DECKMON_ADB_SERIAL to its serial, for example with
      setx DECKMON_ADB_SERIAL <serial>
  then log out and in again. "adb devices" shows the serial.
- If Windows says "Windows protected your PC", click "More info" and then
  "Run anyway". You can also right-click the ZIP, choose Properties and tick
  Unblock before extracting.

WHAT IS IN THE FOLDER
---------------------
  deckmon.exe            server and web page
  config.windows.json    settings (weather, Windows button commands)
  start-deckmon.bat      adb reverse, start the server, reload the phone page
  deckmon-watchdog.ps1   repairs the connection when the phone comes back
  deckmon-launcher.vbs   starts the watchdog without a console window
  SETUP-AUTOSTART.bat    one-time setup
  setup-autostart.ps1    called by SETUP-AUTOSTART.bat
  THIRD-PARTY-LICENSES.txt  licences of Preact, Go and the Inter typeface
  adb.exe and DLLs       Android platform-tools, added by you in step 2
  adbkey, adbkey.pub     optional authorized adb key. Do NOT share these.

A git clone of the project does not contain deckmon.exe. Build it, or take it
from the release ZIP.

USE
---
- Start by hand: double-click deckmon-launcher.vbs
- Stop: in Task Manager open Details, right-click a column title, choose
  Select columns and tick "Command line". End the powershell.exe that shows
  deckmon-watchdog.ps1, then end deckmon.exe. A second powershell.exe with a
  long "-EncodedCommand" only reads the sensors for deckmon.exe; end it too.
  If the watchdog is still running it starts deckmon.exe again.
- Remove autostart: press Win+R, type shell:startup, press Enter and delete
  the "deckmon" shortcut.
- Update: stop deckmon as above, copy the files from the new ZIP over the old
  ones and start the launcher. Keep your own config.windows.json if you
  changed it.

TROUBLESHOOTING
---------------
- The phone shows "Connection Error":
  open cmd in C:\deckmon and run  adb devices
  "unauthorized": unlock the phone and tap Allow.
  Empty list: check the cable and the phone's USB driver.
- After the phone is switched off and on again, the watchdog should restore
  the connection by itself. Look for "REPAIR" and "kiosk refreshed" in
  deckmon-watchdog.log.
- The media panel says "Nothing playing": this is normal on Windows.
- No GPU temperature, fan speed or power: the Windows server does not read
  them. CPU temperature appears only if the firmware provides an ACPI thermal
  zone.
- Logs: deckmon-start.log and deckmon-watchdog.log, next to the scripts. To
  watch the start live, run start-deckmon.bat from cmd.

Switching between Linux and Windows needs no change on the phone.
