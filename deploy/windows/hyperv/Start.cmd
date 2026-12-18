@echo off
setlocal
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoLogo -NoProfile -File "%~dp0DaycenterVM.ps1"
if errorlevel 1 echo See README.txt for setup and policy checks.
pause
