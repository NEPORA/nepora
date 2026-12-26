@echo off
rem Double-click to start the NEPORA agents.
setlocal
title NEPORA agents
cd /d "%~dp0"
if not exist package.json (
  echo Unzip the whole NEPORA download first, then start this file from its app folder.
  goto stop
)

rem Node.js that is already installed is used when it is new enough.
set CHECK="const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>20||(a===20&&b>=11)?0:1)"
node -e %CHECK% >nul 2>nul
if not errorlevel 1 goto ready

rem Otherwise use a copy that lives only in this folder. The checksums are from https://nodejs.org/dist/v26.15.1/SHASUMS256.txt
set NODE_NAME=node-v26.15.1-win-x64
set NODE_SUM=d2547f11d5f9b9d227c73ae32ce7c47ea9acfdf1fe77421268909c5e0c37de1e
if /i "%PROCESSOR_ARCHITECTURE%"=="ARM64" set NODE_NAME=node-v26.15.1-win-arm64
if /i "%PROCESSOR_ARCHITECTURE%"=="ARM64" set NODE_SUM=41319cc1ed09ff2ec785fcc23343867d03e9479c5ebed3546a7fa50fb220729a
set NODE_URL=https://nodejs.org/dist/v26.15.1/%NODE_NAME%.zip
set SYS=%SystemRoot%\System32
if exist ".node\%NODE_NAME%\node.exe" goto local

echo NEPORA needs Node.js, a free program that runs the agents.
echo This can download it from nodejs.org into this folder only. Nothing gets installed on your computer.
echo.
set ANSWER=
set /p ANSWER=Download it now? Type y and press Enter: 
if /i not "%ANSWER%"=="y" if /i not "%ANSWER%"=="yes" (
  echo Nothing was downloaded. You can also install Node.js yourself from https://nodejs.org
  goto stop
)
if not exist .node mkdir .node
echo Downloading Node.js...
"%SYS%\curl.exe" -fL --retry 2 -# -o ".node\node.zip" "%NODE_URL%"
if errorlevel 1 (
  echo The download did not finish. Check your internet connection and try again.
  goto stop
)
"%SYS%\certutil.exe" -hashfile ".node\node.zip" SHA256 | "%SYS%\findstr.exe" /i /x "%NODE_SUM%" >nul
if errorlevel 1 (
  del ".node\node.zip"
  echo The downloaded file is not the official one, so it was deleted. Try again later.
  goto stop
)
echo Unpacking...
"%SYS%\tar.exe" -xf ".node\node.zip" -C .node
if errorlevel 1 (
  echo Node.js could not be unpacked. Check that this disk has free space.
  goto stop
)
del ".node\node.zip"

:local
set "PATH=%~dp0.node\%NODE_NAME%;%PATH%"
node -e %CHECK% >nul 2>nul
if errorlevel 1 (
  echo Node.js does not start. Delete the .node folder here and try again.
  goto stop
)

:ready
if exist "node_modules\viem\package.json" goto run
echo Getting ready. This happens once and takes about a minute.
call npm ci --no-audit --no-fund
if errorlevel 1 (
  echo The download did not finish. Check your internet connection and try again.
  goto stop
)
:run
set NEPORA_OPEN=1
node start.js
:stop
echo.
pause
