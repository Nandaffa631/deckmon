' deckmon silent launcher: starts the watchdog hidden, no console window.
' The watchdog runs start-deckmon.bat once (initial setup) and then keeps
' supervising forever: it recreates the adb reverse tunnel and relaunches
' WallPanel whenever the phone returns from power-off/reboot, so a phone
' power cycle no longer leaves the dashboard on "Connection Error".
Set fso = CreateObject("Scripting.FileSystemObject")
Set sh = CreateObject("WScript.Shell")
dir = fso.GetParentFolderName(WScript.ScriptFullName)
sh.CurrentDirectory = dir
cmd = "powershell.exe -NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File """ & dir & "\deckmon-watchdog.ps1"""
sh.Run cmd, 0, False
