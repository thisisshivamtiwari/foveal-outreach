# AGENTS.md: instructions for Codex / Claude Code working in this repo

The user is **Harshita** (Foveal Media, hotel outreach). She is new to technology: do the work yourself, explain in one plain line, and never ask her to edit files or run commands you can run yourself.

## Setup and start
- First-time setup: follow "Setup instructions for the AI" in README.md exactly.
- Start the app: `npm start` in the project folder (opens http://localhost:4317). If port 4317 is busy, an old copy is already running; tell her to use it, or stop it and restart.
- No API keys, ever. The app uses the signed-in Codex CLI (`codex login`) or Claude Code CLI. Never add OpenAI/Anthropic API keys or paid APIs.

## When she asks for changes
- **New audit check or lesson** ("also check X"): the simplest way is to add it to `playbook/learnings.md` in the same format (Check / Why it costs them / Example / How to say it). If it can be detected from the page itself (a link, a word, a button), ALSO add a code check in `lib/browser.js` (`websiteCheck` or `instagramCheck`, push to `problems` or `findings`) so it's caught even when the AI misses it.
- **Message wording:** edit `playbook/message-template.md`. Keep the 140-word limit and the banned words in `lib/message.js`.
- **Money maths** (commission %, rooms per night, fee): `lib/money.js` constants.
- **Look of the app:** `public/` (plain HTML/CSS/JS, no build step).
- After any code change: run `npm test`, restart the app, and tell her in one line what changed.

## Rules that must never change
- Never invent facts about a hotel. Unknown means null or "not found". Every fact keeps its source.
- WhatsApp messages are sent only when she presses Send, one at a time, within the daily cap (default 30). Never add bulk or automatic sending without her pressing Send. Unsolicited bulk messaging gets WhatsApp numbers banned.
- Keep `data/` out of git (her WhatsApp login, leads and screenshots live there).
- Public information only. Don't scrape behind logins other than her own Instagram/WhatsApp session, and don't store personal data beyond what she types in.

## Files
- `server.js`: API and job queue.
- `lib/browser.js`: Playwright checks and WhatsApp sending.
- `lib/agent.js`: Codex/Claude CLI calls.
- `lib/money.js`, `lib/message.js`: maths and message checks.
- `playbook/*.md`: what the robot checks and how it writes.
- `prompts/`: research prompt and answer schema.
- `tests/`: `npm test`.

## If WhatsApp sending breaks
WhatsApp Web changes its page often. Selectors live in `sendWhatsapp` and `waitForChat` in `lib/browser.js`. Open web.whatsapp.com in the app's browser, inspect the attach button and the message box, update the selectors, and test by sending a message to HER OWN number first (never a hotel) before telling her it's fixed.
