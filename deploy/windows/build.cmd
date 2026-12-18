@echo off
setlocal
cd /d "%~dp0"
set "CSC=%SystemRoot%\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
if not exist "%CSC%" exit /b 1
"%CSC%" /nologo /codepage:65001 /target:exe /out:Tests.exe Readiness.cs Tests.cs || exit /b 1
Tests.exe || exit /b 1
"%CSC%" /nologo /codepage:65001 /target:winexe /platform:x64 /out:DaycenterCheck.exe /reference:System.Management.dll,System.ServiceProcess.dll,System.Windows.Forms.dll,System.Drawing.dll Readiness.cs DaycenterCheck.cs
exit /b %errorlevel%
