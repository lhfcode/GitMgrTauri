@echo off
cd /d "%~dp0"
where pnpm >nul 2>nul || (echo Node.js and pnpm are required. & pause & exit /b 1)
if not exist node_modules call pnpm install --frozen-lockfile
if errorlevel 1 exit /b 1
call pnpm desktop
if errorlevel 1 pause
