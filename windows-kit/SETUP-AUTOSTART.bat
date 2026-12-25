@echo off
setlocal enableextensions
title deckmon - setup autostart
echo.
echo  DECKMON - Windows setup
echo  ----------------------
echo  Installing autostart and reusing the already authorized adb key.
echo.

powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0setup-autostart.ps1"
if errorlevel 1 (
  echo.
  echo [X] Setup failed. Try right-click - Run as administrator.
  echo     ^(Admin is usually not needed; try again from the same folder first.^)
  pause
  exit /b 1
)

echo  Starting deckmon now...
start "" /min "%~dp0start-deckmon.bat"
timeout /t 2 /nobreak >nul

echo.
echo  [OK] Done. The dashboard now starts when you log in to Windows.
echo       If it does not appear, check the USB cable and allow USB debugging
echo       on the phone.
echo.
pause
