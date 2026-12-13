#!/bin/bash
# Double-click to start the Foveal Outreach Desk (Mac).
cd "$(dirname "$0")"
if [ ! -d node_modules ]; then
  echo "First run: installing (2-3 minutes)…"
  npm install && npx playwright install chromium
fi
npm start
