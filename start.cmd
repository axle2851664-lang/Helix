@echo off
rem Double-clickable entry point. Windows will not run a .ps1 from Explorer
rem under the default execution policy, so this asks for it explicitly rather
rem than asking anyone to change a machine-wide setting.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0start.ps1" %*
if errorlevel 1 pause
