@echo off
setlocal
cd /d "%~dp0"
set "CSC=%SystemRoot%\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
if not exist "%CSC%" exit /b 1
"%CSC%" /nologo /codepage:65001 /platform:x64 /target:exe /main:Test /out:TestConnect.exe Test.cs Connect.cs || exit /b 1
TestConnect.exe || exit /b 1
"%CSC%" /nologo /codepage:65001 /platform:x64 /target:exe /out:DaycenterConnect.exe Connect.cs
exit /b %errorlevel%
