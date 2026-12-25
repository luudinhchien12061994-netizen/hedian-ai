@echo off
setlocal
cd /d "%~dp0"
if not exist "node_modules\.modules.yaml" (
  call pnpm install --frozen-lockfile
  if errorlevel 1 goto failed
)
if not exist "apps\web\dist\index.html" (
  call pnpm build
  if errorlevel 1 goto failed
)
call node scripts\start-local.mjs
if errorlevel 1 goto failed
if /i not "%~1"=="--no-open" start "" "http://127.0.0.1:3009/"
exit /b 0
:failed
if /i not "%~1"=="--no-open" pause
exit /b 1
