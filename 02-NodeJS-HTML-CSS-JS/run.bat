@echo off
cd /d "%~dp0"
if not exist node_modules (
  echo Installing required Node.js packages...
  npm install
)
node server.js
pause
