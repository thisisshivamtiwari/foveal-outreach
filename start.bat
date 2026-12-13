@echo off
REM Double-click to start the Foveal Outreach Desk (Windows).
cd /d "%~dp0"
if not exist node_modules (
  echo First run: installing (2-3 minutes)...
  call npm install
  call npx playwright install chromium
)
call npm start
pause
