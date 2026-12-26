@echo off
rem Double-click to start the NEPORA agents.
title NEPORA agents
cd /d "%~dp0"
if not exist package.json (
  echo Unzip the whole NEPORA download first, then start this file from its app folder.
  goto stop
)
where node >nul 2>nul
if errorlevel 1 (
  echo NEPORA needs Node.js. Its download page opens now.
  echo Install it, then double-click this file again.
  start "" https://nodejs.org/en/download
  goto stop
)
node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>20||(a===20&&b>=11)?0:1)"
if errorlevel 1 (
  echo Your Node.js is too old. Install version 20.11 or newer from https://nodejs.org
  goto stop
)
if not exist node_modules\viem (
  echo Getting ready. This happens once and takes about a minute.
  call npm install --no-audit --no-fund
  if errorlevel 1 (
    echo The download did not finish. Check your internet connection and try again.
    goto stop
  )
)
set NEPORA_OPEN=1
node start.js
:stop
echo.
pause
