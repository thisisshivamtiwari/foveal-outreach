// Foveal Outreach Desk — local app. Start with `npm start`, then open http://localhost:4317
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { exec } from 'node:child_process';
import { makeStore } from './lib/store.js';
import { ask, detectEngines, extractJson } from './lib/agent.js';
import * as B from './lib/browser.js';
import { moneyMath, ruleVerdict } from './lib/money.js';
import { checkMessage, toWhatsAppNumber } from './lib/message.js';
import { readSheet, detectColumns, toCalled, writeSheet } from './lib/sheet.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const DATA = path.join(ROOT, 'data');
const RUNS = path.join(DATA, 'runs');
const PORT = Number(process.env.PORT) || 4317;
fs.mkdirSync(RUNS, { recursive: true });
B.setProfileDir(path.join(DATA, 'browser'));
const store = makeStore(DATA);
const readText = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

let engines = { codex: false, claude: false, preferred: null };
const engineToUse = () => {
  const s = store.settings().engine;
  if (s === 'codex' && engines.codex) return 'codex';
  if (s === 'claude' && engines.claude) return 'claude';
  return engines.preferred;
};

// ---------------- helpers ----------------
const newId = () => new Date().toISOString().replace(/[-:T.Z]/g, '').slice(0, 14) + Math.random().toString(36).slice(2, 6);
function logTo(lead, line) {
  const l = store.get(lead.id) || lead;
  l.log = (l.log || []).concat(`${new Date().toLocaleTimeString('en-IN', { hour12: false })}  ${line}`).slice(-200);
  store.save(l);
  console.log(`[${l.hotel}] ${line}`);
}
function update(id, patch) { const l = store.get(id); if (!l) return null; Object.assign(l, patch); return store.save(l); }

function whatsWorking() {
  const sent = store.all().filter((l) => l.sentAt);
  if (!sent.length) return '## What is working so far\nNo messages sent from this app yet.';
  const by = {};
  for (const l of sent) {
    const k = l.sentStyle || 'standard';
    by[k] = by[k] || { sent: 0, replied: 0 };
    by[k].sent++;
    if (['replied', 'call_booked', 'won'].includes(l.status)) by[k].replied++;
  }
  const lines = Object.entries(by).map(([k, v]) => `- Style "${k}": ${v.replied} replies from ${v.sent} messages`);
  const hooks = {};
  for (const l of sent) {
    const area = l.report?.leaks?.[0]?.area || 'unknown';
    hooks[area] = hooks[area] || { sent: 0, replied: 0 };
    hooks[area].sent++;
    if (['replied', 'call_booked', 'won'].includes(l.status)) hooks[area].replied++;
  }
  lines.push(...Object.entries(hooks).map(([k, v]) => `- Leading with "${k}": ${v.replied} replies from ${v.sent}`));
  return `## What is working so far (from this app's own results — prefer what gets replies)\n${lines.join('\n')}`;
}

function screenshotsIn(dir) {
  const desc = {
    'google.png': 'Google results for the hotel name + city (shows ads/booking apps above their site)',
    'website.png': 'Their website on a computer',
    'website-mobile.png': 'Their website on a phone',
    'instagram.png': 'Their Instagram profile (bio, link, grid, highlights)',
    'ad-library.png': 'Meta Ad Library search for active ads',
  };
  return Object.keys(desc).filter((f) => fs.existsSync(path.join(dir, f))).map((f) => ({ file: f, about: desc[f] }));
}

const PRIORITY = ['instagram.png', 'google.png', 'website.png', 'website-mobile.png'];
function fallbackPick(report, shots) {
  const files = shots.map((s) => s.file);
  const fromLeaks = (report.leaks || []).map((l) => l.screenshot).filter((f) => f && files.includes(f));
  if (fromLeaks.length) return fromLeaks.sort((a, b) => PRIORITY.indexOf(a) - PRIORITY.indexOf(b))[0];
  return null;
}

function pickRate(card) {
  if (card?.rate_website?.amount) return { amount: card.rate_website.amount, from: 'their website' };
  const ota = (card?.rate_ota || []).filter((r) => r.amount > 0).sort((a, b) => a.amount - b.amount)[0];
  if (ota) return { amount: ota.amount, from: ota.site };
  return null;
}

// Quick lookup so the browser checks have something to open even when Google shows a robot check.
async function findLinks(lead, engine, dir, log) {
  const prompt = `Find the OFFICIAL website and the OFFICIAL Instagram account of this hotel. Search the web.
Hotel: ${lead.hotel}
City: ${lead.city}
Rules: only the hotel's own website (never Booking.com, MakeMyTrip, Justdial, wedding portals or other directories). Only an Instagram account that clearly belongs to this exact hotel in this city. If you are not sure, return null. Never guess.
Reply with JSON only: {"website": "https://… or null", "instagram": "handle without @ or null", "city_confirmed": true/false, "sources": ["urls you used"]}`;
  try {
    const raw = await ask({ engine, prompt, search: true, schemaPath: path.join(ROOT, 'prompts/links.schema.json'), workDir: dir, onLog: () => {}, timeoutMs: 5 * 60 * 1000 });
    const j = extractJson(raw);
    if (!j || j.city_confirmed === false) return null;
    if (j.website && !/^https?:\/\//.test(j.website)) j.website = 'https://' + j.website;
    if (j.instagram) j.instagram = String(j.instagram).replace(/^@/, '').replace(/^https?:\/\/(www\.)?instagram\.com\//i, '').replace(/[/?].*$/, '') || null;
    return j;
  } catch (e) {
    log('Could not look up links (' + e.message.slice(0, 80) + '). Carrying on.');
    return null;
  }
}

// ---------------- research pipeline ----------------
async function research(id) {
  let lead = store.get(id);
  const dir = path.join(RUNS, id);
  fs.mkdirSync(dir, { recursive: true });
  const log = (s) => logTo(lead, s);
  const engine = engineToUse();
  if (!engine) { update(id, { status: 'failed', error: 'No AI engine. Sign in to Codex or Claude Code (see README).' }); return; }
  update(id, { status: 'researching', engine, error: null });
  try {
    if (!lead.website || !lead.instagram) {
      log('Step 0/5: Finding their official website and Instagram…');
      const found = await findLinks(lead, engine, dir, log);
      if (found) {
        const patch = {};
        if (!lead.website && found.website) patch.website = found.website;
        if (!lead.instagram && found.instagram) patch.instagram = found.instagram;
        if (Object.keys(patch).length) { update(id, patch); lead = store.get(id); log(`Found: ${[patch.website, patch.instagram].filter(Boolean).join(' and ')}`); }
      }
    }
    log('Step 1/5: Google search…');
    const google = await B.googleCheck({ hotel: lead.hotel, city: lead.city, website: lead.website, outDir: dir, log });
    const website = lead.website || google.guessedWebsite || null;
    log(`Step 2/5: Website ${website ? '(' + website + ')' : '(none found yet)'}…`);
    const site = await B.websiteCheck({ url: website, outDir: dir, log });
    const ig = lead.instagram || (site.findings?.instagramLinks || [])[0] || null;
    log(`Step 3/5: Instagram ${ig ? '(' + ig + ')' : '(none found yet)'}…`);
    const insta = await B.instagramCheck({ handle: ig, outDir: dir, log });
    log('Step 4/5: Meta Ad Library…');
    const ads = await B.adLibraryCheck({ name: lead.hotel, outDir: dir });
    const evidence = { collectedAt: new Date().toISOString(), google, website: site, instagram: insta, adLibrary: ads };
    fs.writeFileSync(path.join(dir, 'evidence.json'), JSON.stringify(evidence, null, 2));
    const shots = screenshotsIn(dir);

    log(`Step 5/5: Live web research with ${engine === 'codex' ? 'Codex' : 'Claude'} (takes 2–8 minutes)…`);
    lead = store.get(id);
    const hotelBlock = [
      `Name: ${lead.hotel}`, `City: ${lead.city}`,
      lead.phone && `Phone given by Harshita: ${lead.phone}`,
      lead.website && `Website given: ${lead.website}`,
      lead.instagram && `Instagram given: ${lead.instagram}`,
      `Call status: ${lead.called === 'talked' ? 'Harshita spoke to them on the phone' : 'Harshita tried calling, no answer'}`,
      lead.notes && `Harshita's notes: ${lead.notes}`,
    ].filter(Boolean).join('\n');
    const prompt = readText('prompts/research.md')
      .replace('{{WHATS_WORKING}}', whatsWorking())
      .replace('{{HOTEL}}', hotelBlock)
      .replace('{{MONEY}}', 'Not computed yet: report the verified room rate; the code will do the maths and the message will be rewritten with it.')
      .replace('{{EVIDENCE}}', '```json\n' + JSON.stringify(evidence, null, 1).slice(0, 18000) + '\n```')
      .replace('{{SCREENSHOTS}}', shots.map((s) => `- ${s.file}: ${s.about}`).join('\n') || 'none')
      .replace('{{CHECKS}}', readText('playbook/checks.md'))
      .replace('{{LEARNINGS}}', readText('playbook/learnings.md'))
      .replace('{{STYLE}}', 'standard')
      .replace('{{TEMPLATE}}', readText('playbook/message-template.md'));
    const raw = await ask({ engine, prompt, search: true, images: shots.map((s) => path.join(dir, s.file)), schemaPath: path.join(ROOT, 'prompts/report.schema.json'), workDir: dir, onLog: log });
    const report = extractJson(raw);
    if (!report || !report.card) throw new Error('The AI did not return a readable report. Click "Research again".');
    fs.writeFileSync(path.join(dir, 'report.json'), JSON.stringify(report, null, 2));

    const rate = pickRate(report.card);
    const math = moneyMath({ rate: rate?.amount, rooms: report.card.rooms?.count, banquet: !!report.card.banquet });
    if (rate) math.rateFrom = rate.from;
    const rule = ruleVerdict({ rate: rate?.amount, rooms: report.card.rooms?.count, banquet: !!report.card.banquet, kind: report.card.kind });
    const phones = report.card.phones || [];
    const phone = lead.phone || (phones.find((p) => p.type === 'whatsapp') || phones.find((p) => p.type === 'mobile') || {}).number || '';
    const pick = (report.screenshot_pick && shots.some((s) => s.file === report.screenshot_pick.file)) ? report.screenshot_pick.file : fallbackPick(report, shots);
    update(id, { report, math, ruleVerdict: rule, phone, screenshots: shots, screenshotPick: pick, message: report.message });

    const style = lead.style || store.settings().defaultStyle;
    await writeMessage(id, { style, feedback: '' });
    update(id, { status: 'ready', researchedAt: new Date().toISOString() });
    log('Done. Check the report, edit the message if needed, then send.');
  } catch (e) {
    update(id, { status: 'failed', error: e.message });
    log('Failed: ' + e.message);
  }
}

async function writeMessage(id, { style, feedback }) {
  const lead = store.get(id);
  const engine = engineToUse();
  const log = (s) => logTo(lead, s);
  const facts = { card: lead.report.card, leaks: lead.report.leaks, strength: lead.report.strength, verdict: lead.report.verdict };
  const mathText = lead.math?.ok ? lead.math.lines.map((l) => '- ' + l).join('\n') : 'No verified rate, so NO ₹ figures may be used.';
  let attempt = 0, issues = [], message = '', tip = lead.report.screenshot_tip || '';
  while (attempt < 2) {
    attempt++;
    log(attempt === 1 ? `Writing the WhatsApp message (${style} style)…` : 'Fixing the message…');
    const prompt = `Write the WhatsApp message for this hotel for Harshita from Foveal Media.
Use ONLY the verified facts below. Never add facts, names or numbers that are not here.
Style: ${style}. ${style === 'money' && lead.math?.ok ? 'Put the ₹ figures from the money maths into leak #1 in plain words.' : 'Do not use ₹ figures.'}
Call status: ${lead.called === 'talked' ? 'she spoke to them on the phone (use the "If the call was picked up" line)' : 'she tried calling, no answer'}.
${feedback ? `Harshita's change request (follow it, as long as it stays true): ${feedback}` : ''}
${issues.length ? `The last version had these problems, fix all of them: ${issues.join(' ')}\nLast version:\n${message}` : ''}
${lead.message && feedback ? `Current message:\n${lead.message}` : ''}

## Verified facts
${JSON.stringify(facts, null, 1).slice(0, 9000)}

## Money maths (done by code)
${mathText}

## Field lessons
${readText('playbook/learnings.md')}

${whatsWorking()}

## Template and rules
${readText('playbook/message-template.md')}

## Plain words (very important)
Write the way Harshita talks on WhatsApp to a hotel owner. Short, warm, simple.
- Never use words like: historical, captured, assuming, screenshot shows, first screen, reference price, verified, scan, audit, data, evidence, organic, sponsored result, commission structure.
- Say it simply: "When I search Lotus Villa on Google, Booking.com shows up first, above your own website." / "Every booking through Booking.com costs you about ₹2,800 a night in commission."
- Greeting: use the owner/GM name if it is in the facts ("Hi Ramesh ji,"). If there is no name, write "Hi <hotel name> team,". Never just "Hi,".

Reply with ONLY JSON: {"message": "<the full message with real line breaks as \\n>", "screenshot_tip": "<one sentence: which screenshot to attach above the message and why>"}`;
    const raw = await ask({ engine, prompt, search: false, workDir: path.join(RUNS, id), onLog: () => {} , timeoutMs: 6 * 60 * 1000 });
    const j = extractJson(raw) || {};
    message = (j.message || '').trim();
    tip = j.screenshot_tip || tip;
    const chk = checkMessage(message);
    issues = chk.issues;
    if (chk.ok) break;
  }
  update(id, { message, messageIssues: issues, style, screenshotTip: tip });
  return store.get(id);
}

async function learn(text) {
  const engine = engineToUse();
  const prompt = `Harshita (Foveal Media, hotel outreach) learned something in the field. She may write in Hindi, Hinglish or English.
Turn it into 1–3 clear rules for the hotel audit robot, in simple English.
Keep her real examples (hotel names, what happened). Don't invent anything she didn't say.
Her note:
"""${text}"""
Reply with ONLY JSON: {"title": "<short title>", "rules": [{"check": "<what to look at and how to verify it in a browser>", "why": "<how it costs the hotel bookings or money>", "example": "<her example, or empty>", "say": "<how to say it in the WhatsApp message, plain words, or empty>"}]}`;
  const raw = await ask({ engine, prompt, search: false, workDir: DATA, timeoutMs: 5 * 60 * 1000 });
  const j = extractJson(raw);
  if (!j || !j.rules) throw new Error('Could not understand that. Try writing it again in a few sentences.');
  const date = new Date().toISOString().slice(0, 10);
  const block = `\n## ${date}: ${j.title}\n` + j.rules.map((r) => [`- **Check:** ${r.check}`, `- **Why it costs them:** ${r.why}`, r.example && `- **Example:** ${r.example}`, r.say && `- **How to say it:** ${r.say}`].filter(Boolean).join('\n')).join('\n') + `\n- _Her words:_ ${text.replace(/\n/g, ' ')}\n`;
  fs.appendFileSync(path.join(ROOT, 'playbook/learnings.md'), block);
  return { title: j.title, block };
}

// ---------------- job queue (one research at a time: one browser) ----------------
const queue = [];
let busy = false;
async function pump() {
  if (busy) return;
  const id = queue.shift();
  if (!id) return;
  busy = true;
  try { await research(id); } finally { busy = false; pump(); }
}
function enqueue(id) { update(id, { status: 'queued' }); queue.push(id); pump(); }

// ---------------- HTTP ----------------
const app = express();
app.use(express.json({ limit: '2mb' }));
app.use(express.static(path.join(ROOT, 'public')));
app.use('/runs', express.static(RUNS));

app.get('/api/status', async (req, res) => {
  if (req.query.refresh) engines = await detectEngines();
  const today = new Date().toISOString().slice(0, 10);
  const sentToday = store.all().filter((l) => (l.sentAt || '').startsWith(today)).length;
  res.json({ engines, engine: engineToUse(), settings: store.settings(), sentToday, busy, queued: queue.length });
});
app.post('/api/settings', (req, res) => { store.saveSettings(req.body || {}); res.json(store.settings()); });

app.post('/api/browser/open', async (req, res) => {
  const where = { whatsapp: 'https://web.whatsapp.com/', instagram: 'https://www.instagram.com/accounts/login/', google: 'https://www.google.com/search?q=hotels', googlelogin: 'https://accounts.google.com/' }[req.body?.target] || 'https://www.google.com/';
  try { await B.openPage(where); res.json({ ok: true }); } catch (e) { res.status(500).json({ ok: false, error: e.message }); }
});
app.get('/api/whatsapp', async (req, res) => {
  try { res.json(await B.whatsappStatus()); } catch (e) { res.json({ loggedIn: false, error: e.message }); }
});

app.get('/api/leads', (req, res) => res.json(store.all().map(({ log, report, ...l }) => ({ ...l, verdict: report?.verdict?.level || null }))));
app.get('/api/leads/:id', (req, res) => { const l = store.get(req.params.id); l ? res.json(l) : res.status(404).json({ error: 'not found' }); });
app.post('/api/leads', (req, res) => {
  const b = req.body || {};
  if (!b.hotel || !b.city) return res.status(400).json({ error: 'Hotel name and city are needed.' });
  const lead = store.save({ id: newId(), hotel: b.hotel.trim(), city: b.city.trim(), phone: (b.phone || '').trim(), website: (b.website || '').trim(), instagram: (b.instagram || '').trim(), notes: (b.notes || '').trim(), called: b.called || 'no_answer', style: b.style || store.settings().defaultStyle, status: 'new', createdAt: new Date().toISOString(), log: [] });
  enqueue(lead.id);
  res.json(lead);
});
app.post('/api/leads/:id/research', (req, res) => { if (!store.get(req.params.id)) return res.status(404).end(); enqueue(req.params.id); res.json({ ok: true }); });
app.put('/api/leads/:id', (req, res) => {
  const allowed = ['message', 'screenshotPick', 'phone', 'status', 'notes', 'called', 'style', 'outcomeNote'];
  const patch = Object.fromEntries(Object.entries(req.body || {}).filter(([k]) => allowed.includes(k)));
  if (patch.message !== undefined) patch.messageIssues = checkMessage(patch.message).issues;
  if (patch.status && ['replied', 'call_booked', 'no_reply', 'won', 'not_fit'].includes(patch.status)) patch.outcomeAt = new Date().toISOString();
  const l = update(req.params.id, patch);
  l ? res.json(l) : res.status(404).end();
});
app.delete('/api/leads/:id', (req, res) => { store.remove(req.params.id); res.json({ ok: true }); });
app.post('/api/leads/:id/message', async (req, res) => {
  try { res.json(await writeMessage(req.params.id, { style: req.body?.style || 'money', feedback: req.body?.feedback || '' })); }
  catch (e) { res.status(500).json({ error: e.message }); }
});
app.post('/api/leads/:id/send', async (req, res) => {
  const l = store.get(req.params.id);
  if (!l) return res.status(404).end();
  const s = store.settings();
  const today = new Date().toISOString().slice(0, 10);
  const sentToday = store.all().filter((x) => (x.sentAt || '').startsWith(today)).length;
  if (sentToday >= s.dailySendCap) return res.status(429).json({ ok: false, note: `Daily limit reached (${s.dailySendCap}). This protects your WhatsApp number from being blocked.` });
  if (l.sentAt && !req.body?.again) return res.status(409).json({ ok: false, note: 'Already sent to this hotel. Tick "send again" if you really mean it.' });
  const chk = checkMessage(l.message);
  if (!chk.ok && !req.body?.force) return res.status(400).json({ ok: false, note: 'Fix the message first: ' + chk.issues.join(' ') });
  const number = toWhatsAppNumber(l.phone);
  if (!number) return res.status(400).json({ ok: false, note: 'This does not look like a mobile number. Landlines are not on WhatsApp. Put a 10-digit mobile number in the phone box.' });
  try {
    const image = l.screenshotPick ? path.join(RUNS, l.id, l.screenshotPick) : null;
    const r = await B.sendWhatsapp({ number, message: l.message, image, log: (x) => logTo(l, x) });
    if (r.ok) update(l.id, { status: 'sent', sentAt: new Date().toISOString(), sentStyle: l.style, sentTo: number, imageSent: r.imageSent });
    res.json(r);
  } catch (e) { res.status(500).json({ ok: false, note: 'Sending failed: ' + e.message.split('\n')[0] }); }
});

// ---------- Excel / CSV import & export ----------
const imports = new Map(); // token → parsed sheet (kept 1 hour)
const keyOf = (hotel, city) => `${norm(hotel)}|${norm(city)}`;
const norm = (x) => String(x || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const digits = (x) => String(x || '').replace(/\D/g, '').slice(-10);

app.post('/api/import/preview', express.raw({ type: () => true, limit: '20mb' }), async (req, res) => {
  try {
    const name = String(req.query.name || 'sheet.xlsx');
    const parsed = await readSheet(req.body, name, req.query.sheet || null);
    const token = Math.random().toString(36).slice(2) + Date.now().toString(36);
    imports.set(token, { name, ...parsed, at: Date.now() });
    for (const [k, v] of imports) if (Date.now() - v.at > 3600e3) imports.delete(k);
    res.json({ token, name, sheets: parsed.sheets, sheet: parsed.sheet, headers: parsed.headers, map: detectColumns(parsed.headers), total: parsed.rows.length, sample: parsed.rows.slice(0, 5) });
  } catch (e) {
    res.status(400).json({ error: 'Could not read this file: ' + e.message + ' Save it as .xlsx or .csv and try again.' });
  }
});

app.post('/api/import', (req, res) => {
  const { token, map = {}, defaultCity = '', research = false, limit = 0 } = req.body || {};
  const imp = imports.get(token);
  if (!imp) return res.status(400).json({ error: 'Upload the file again (the preview expired).' });
  if (!map.hotel) return res.status(400).json({ error: 'Choose which column has the hotel name.' });
  if (!map.city && !defaultCity.trim()) return res.status(400).json({ error: 'Choose the city column, or type one city for all rows.' });
  const existing = store.all();
  const seen = new Set(existing.map((l) => keyOf(l.hotel, l.city)));
  const seenPhone = new Set(existing.map((l) => digits(l.phone)).filter((d) => d.length === 10));
  let added = 0, skippedDup = 0, skippedEmpty = 0;
  const fresh = [];
  for (const r of imp.rows) {
    const hotel = (r[map.hotel] || '').trim();
    const city = ((map.city && r[map.city]) || defaultCity || '').trim();
    if (!hotel || !city) { skippedEmpty++; continue; }
    const phone = map.phone ? (r[map.phone] || '').trim() : '';
    if (seen.has(keyOf(hotel, city)) || (digits(phone).length === 10 && seenPhone.has(digits(phone)))) { skippedDup++; continue; }
    const owner = map.owner ? (r[map.owner] || '').trim() : '';
    const notes = [owner && `Owner/GM name from Harshita's sheet: ${owner}`, map.notes && r[map.notes] && `Notes from sheet: ${r[map.notes]}`].filter(Boolean).join('\n');
    const data = Object.fromEntries(imp.headers.map((h) => [h, r[h] ?? '']));
    const lead = ({
      id: newId(), hotel, city, phone,
      website: map.website ? (r[map.website] || '').trim() : '',
      instagram: map.instagram ? (r[map.instagram] || '').trim() : '',
      notes, called: map.called ? toCalled(r[map.called]) : 'no_answer',
      style: store.settings().defaultStyle, status: 'new', createdAt: new Date().toISOString(), log: [],
      sheet: { file: imp.name, sheet: imp.sheet, row: r._row, headers: imp.headers, data, map },
    });
    seen.add(keyOf(hotel, city)); if (digits(phone).length === 10) seenPhone.add(digits(phone));
    fresh.push(lead); added++;
  }
  store.addMany(fresh);
  const ids = fresh.map((l) => l.id);
  const n = research ? (Number(limit) > 0 ? Math.min(Number(limit), ids.length) : ids.length) : 0;
  ids.slice(0, n).forEach((id) => enqueue(id));
  res.json({ added, skippedDup, skippedEmpty, queued: n });
});

app.post('/api/research-new', (req, res) => {
  const limit = Number(req.body?.limit) || 0;
  let list = store.all().filter((l) => l.status === 'new');
  if (limit > 0) list = list.slice(0, limit);
  list.forEach((l) => enqueue(l.id));
  res.json({ queued: list.length });
});

app.get('/api/export.xlsx', async (req, res) => {
  try {
    const leads = store.all().slice().sort((a, b) => (a.sheet?.row ?? 1e9) - (b.sheet?.row ?? 1e9) || String(a.createdAt).localeCompare(String(b.createdAt)));
    const buf = await writeSheet(leads);
    const day = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="foveal-hotels-${day}.xlsx"`);
    res.end(buf);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/playbook', (req, res) => res.json({ checks: readText('playbook/checks.md'), learnings: readText('playbook/learnings.md'), template: readText('playbook/message-template.md') }));
app.put('/api/playbook/learnings', (req, res) => {
  if (typeof req.body?.text !== 'string') return res.status(400).end();
  fs.writeFileSync(path.join(ROOT, 'playbook/learnings.md'), req.body.text);
  res.json({ ok: true });
});
app.post('/api/learn', async (req, res) => {
  try { res.json(await learn(String(req.body?.text || '').slice(0, 4000))); } catch (e) { res.status(500).json({ error: e.message }); }
});
app.get('/api/stats', (req, res) => {
  const all = store.all();
  const count = (f) => all.filter(f).length;
  res.json({
    total: all.length,
    sent: count((l) => l.sentAt),
    replied: count((l) => ['replied', 'call_booked', 'won'].includes(l.status)),
    calls: count((l) => ['call_booked', 'won'].includes(l.status)),
    won: count((l) => l.status === 'won'),
    summary: whatsWorking(),
  });
});

app.listen(PORT, async () => {
  engines = await detectEngines();
  const url = `http://localhost:${PORT}`;
  console.log(`\nFoveal Outreach Desk is running: ${url}\nAI engine: ${engineToUse() || 'NONE — sign in to Codex or Claude Code'}\nKeep this window open. Press Ctrl+C to stop.\n`);
  if (!process.env.NO_OPEN) exec(process.platform === 'darwin' ? `open ${url}` : process.platform === 'win32' ? `start "" ${url}` : `xdg-open ${url}`);
});
