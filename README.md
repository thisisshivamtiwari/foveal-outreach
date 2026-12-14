# Foveal Outreach Desk

A small app on your own computer that does the hotel homework for you:

1. You type a **hotel name and city**.
2. A browser window opens by itself and checks **Google, their website, their Instagram and the Meta Ad Library**, taking screenshots.
3. The AI (your **Codex** or **Claude** subscription — no API keys) does **live web research** and finds only **real, verified** problems that cost the hotel bookings.
4. The app works out the **money maths** (₹ lost every night to booking apps) and writes the **WhatsApp message** using your template.
5. You read it, change anything you want, and press **Send on WhatsApp**. It sends the best screenshot first, then the message, from **your own WhatsApp**.
6. Got a list? **Upload your Excel sheet** and it adds every hotel at once, and gives you an Excel back with the results.
7. Every evening you can **teach it** what you learned that day ("Teach the robot" tab). From then on it checks that for every hotel.

---

## For Harshita: the easy way (let Codex install it)

You need: a laptop (Mac or Windows), internet, and Codex signed in.

1. Open **Codex** (the app, or the terminal version).
2. Paste this message and press Enter:

   > Set up this project for me and start it. Follow the "Setup instructions for the AI" section in README.md exactly: https://github.com/thisisshivamtiwari/foveal-outreach

3. Say **yes** when Codex asks for permission to install things.
4. When it's done, your browser opens **http://localhost:4317**. That's the app.

### First time only (5 minutes)
- Open the **Setup** tab.
- **Connect WhatsApp:** click the button. A browser window opens WhatsApp Web. On your phone: **WhatsApp → Settings → Linked devices → Link a device**, then scan the QR code.
- **Instagram:** click "Open Instagram login" and log in once with any Instagram account. Instagram hides profiles from people who aren't logged in.
- **Google:** in the same browser window, go to google.com and sign in with your Google account once. Google asks "are you a robot?" much less often after that.
- The **AI** line should show a green tick. If it says "not signed in", ask Codex: *"sign me in to Codex"*.

### Every day
- **Mac:** double-click `start.command` in the project folder. **Windows:** double-click `start.bat`.
- Or ask Codex: *"start the Foveal Outreach Desk"*.
- Keep the black window open while you work. Close it when you're done.

### Getting updates
When Shivam says there's an update: close the black window, then ask Codex *"update the Foveal Outreach Desk (git pull) and start it again"*. Or in Terminal, in the project folder: `git pull`, then double-click `start.command` again.

**Use your normal Chrome for the Foveal admin** (thefovealmedia.com/admin). The window this app opens is for WhatsApp and research.

### How to use it
1. **Hotels tab** → type hotel name, city, phone (if you have it) → choose whether they picked up your call → **Research this hotel**.
2. Wait 5–10 minutes. Don't close the browser window that moves by itself. If Google asks "are you a robot?" or Instagram asks you to log in, do it in that window — the robot waits for you.
3. Read the 4 parts:
   - **Contact card:** owner/GM, phones (WhatsApp or landline), website, Instagram, rooms, prices, banquet, verdict.
   - **Revenue leaks:** every problem has a *source* link. Click it if something looks wrong.
   - **Screenshot:** the green one gets sent. Click another to change it.
   - **WhatsApp message:** edit it directly, or type a change ("shorter", "mention the lawn") and press **Rewrite**.
4. Check the **WhatsApp number** is a mobile number, then **Send on WhatsApp**.
5. Later, press what happened: **Replied / Call booked / No reply / Not a fit / Client!** The app learns which messages get replies.

### Use your Excel sheet
1. **Hotels tab → Choose Excel file.** Pick your sheet (.xlsx or .csv). Using Google Sheets? First do **File → Download → Microsoft Excel (.xlsx)**.
2. The robot reads your column names (any order, e.g. "Hotel Name", "Location", "Contact No.", "Owner Name", "Call Status", "Remarks") and shows which column it will use for what. Fix any box that's wrong. If your sheet has no city column, type one city for all rows.
3. Choose **Just add**, **research the first 5**, or **research all**. Each hotel takes about 3–5 minutes, one after another. Keep the laptop on and the black window open.
4. Hotels already in your list are skipped, so you can import the same sheet again after adding new rows.
5. At the end of the day press **Download results as Excel**. You get your own columns back, plus: status, fit, owner/GM, WhatsApp number, website, Instagram, rooms, ₹ maths, the top 3 leaks, the WhatsApp message and when it was sent.

Sending is still one hotel at a time: open a hotel, read the message, press Send.

### Teach the robot
Go to **Teach the robot**, write what you learned — Hindi, Hinglish or English is fine — and press **Add this lesson**. Example:

> Aaj seekha: Lotus Villa Chennai ke Instagram bio mein WhatsApp link "we.me" likha tha, "wa.me" nahi. Guest click kare to error aata hai.

The robot turns it into a rule and checks it for every hotel from then on. You can also edit or delete lessons in the box below.

### Rules the app follows
- It **never makes things up**. If it can't find the owner's name or the price, it says "not found" and writes the message without it.
- Messages are **under 140 words**, simple English, no jargon (no "funnel", "ROI", "price parity", "engine", "tariffs").
- It sends **only when you press Send**, one hotel at a time, and at most **30 messages a day** (change it in Setup). WhatsApp blocks numbers that message too many strangers too fast.
- All your data (hotels, screenshots, your WhatsApp login) stays **on your laptop** in the `data` folder. Nothing is uploaded except what the AI needs to research.

### If something goes wrong
| Problem | Fix |
|---|---|
| "AI: not found" | Ask Codex: *"install and sign in to the Codex CLI"*. Then Setup → Check again. |
| WhatsApp says not connected | Setup → Connect WhatsApp → scan the QR again. |
| "This number is not on WhatsApp" | It's a landline. Find the owner's mobile (Google Maps, Justdial, their Instagram) and type it in. |
| Screenshot didn't attach | The message still went. Drag the screenshot (click it to open full size) into the WhatsApp chat yourself. |
| Research failed | Press **Research again**. If it keeps failing, ask Codex: *"the Foveal Outreach Desk research failed, look at the log and fix it"*. |
| Downloads missing in the app's window | Look in your **Downloads** folder (files are copied there). Older versions lost them: get the update. |
| The app won't open | Ask Codex: *"start the Foveal Outreach Desk and tell me what's wrong"*. |

---

## Setup instructions for the AI (Codex or Claude Code)

You are setting this up for a non-technical user. Do every step yourself, explain in one short line what you are doing, and only ask her to do things a human must do (scan a QR code, log in). Never ask her to edit files.

1. **Get the code.** If the project isn't on this computer yet, clone it into the user's home folder:
   `git clone https://github.com/thisisshivamtiwari/foveal-outreach.git ~/foveal-outreach` (Windows: `%USERPROFILE%\foveal-outreach`). If `git` is missing, install it (Mac: `xcode-select --install` or `brew install git`; Windows: `winget install --id Git.Git -e`). If cloning asks for a GitHub login, ask her to sign in to GitHub in the browser window that opens.
2. **Node.js 18 or newer.** Check `node -v`. If it's missing or older:
   - Mac: `brew install node` (if Homebrew is missing, install the LTS package from https://nodejs.org).
   - Windows: `winget install OpenJS.NodeJS.LTS -e`, then open a new terminal.
3. **Install:** in the project folder run `npm install` and then `npx playwright install chromium`.
4. **AI engine (no API keys):** check `codex --version` and `codex login status`. If Codex CLI is missing: `npm install -g @openai/codex`. If not signed in: run `codex login` and ask her to finish signing in in the browser. (Claude Code also works: `claude --version`; if that's what she has, that's fine.) Do not set any API key environment variables.
5. **Test:** run `npm test`. All tests must pass.
6. **Start:** run `npm start` (it opens http://localhost:4317). Leave it running.
7. **Shortcut:** on Mac run `chmod +x start.command` so she can double-click it next time.
8. Tell her: "Open the Setup tab, click Connect WhatsApp and scan the QR code with your phone, then log in to Instagram once." Then you're done.

For changes she asks for later (new checks, message wording, layout), read `AGENTS.md` first.

---

## How it works (for developers)

- `server.js`: local Express app on port 4317. One research job at a time, because there's one browser.
- `lib/browser.js`: Playwright with a persistent profile in `data/browser`, so WhatsApp, Instagram and Google logins are remembered. It does the Google check (sponsored ads, OTA positions), the website check (prices, booking, WhatsApp button, broken links, Lorem Ipsum, © year, Covid banners, SSL), the Instagram check (bio, wa.me/we.me, plain-text numbers, last post date, highlights) and Ad Library, plus WhatsApp sending.
- `lib/agent.js`: calls `codex --search exec … --output-schema` or `claude -p` with web search. It uses the CLI's own login — no API keys.
- `lib/money.js`: commission maths and the fit rule, done in code, not by the AI.
- `lib/message.js`: 140-word limit, banned words, no leftover brackets, mobile-number check.
- `playbook/`: `checks.md` (base checklist), `learnings.md` (field lessons, grows from the Teach tab), `message-template.md`.
- `prompts/`: the research prompt and the JSON schema the AI must answer in.
- `data/` (git-ignored): `leads.json`, `runs/<id>/` (screenshots, evidence.json, report.json), `browser/` (logins).
