@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>&1
if errorlevel 1 (
  echo Please install Node.js 22.14 or newer.
  pause
  exit /b 1
)
if not exist "dist\index.html" (
  if not exist "node_modules\.bin\vite.cmd" (
    call npm ci --no-fund --no-audit
    if errorlevel 1 goto failure
  )
  call npm run build
  if errorlevel 1 goto failure
)
echo Starting AirClay. Keep this window open while editing.
node scripts\serve.mjs --open
if errorlevel 1 goto failure
exit /b 0
:failure
pause
exit /b 1
