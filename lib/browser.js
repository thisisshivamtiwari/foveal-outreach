// One real browser window (Chromium via Playwright) with its own saved profile in data/browser.
// Harshita signs in to WhatsApp Web, Instagram and Google in this window once; it remembers them.
import { chromium } from 'playwright';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';

const OTA = ['booking.com', 'makemytrip.com', 'goibibo.com', 'agoda.com', 'expedia.', 'trivago.', 'tripadvisor.', 'cleartrip.com', 'yatra.com', 'easemytrip.com', 'hotels.com', 'airbnb.', 'oyorooms.com', 'treebo', 'fabhotels'];
const PORTALS = ['justdial.com', 'magicpin.in', 'sulekha.com', 'indiamart.com'];
const WEDDING = ['weddingbazaar.com', 'wedmegood.com', 'venuemonk.com', 'weddingwire.in', 'shaadisaga.com', 'venuelook.com'];

let ctx = null;
let profileDir = null;

export function setProfileDir(dir) { profileDir = dir; }

export async function getContext() {
  if (ctx) {
    try { ctx.pages(); return ctx; } catch { ctx = null; }
  }
  fs.mkdirSync(profileDir, { recursive: true });
  ctx = await chromium.launchPersistentContext(profileDir, {
    headless: false,
    // viewport: null = pages use the real window size. A fixed size left a blank strip beside pages, cut off
    // PDF previews and sent clicks to the wrong place whenever the window was a different size.
    viewport: null,
    acceptDownloads: true,
    locale: 'en-IN',
    timezoneId: 'Asia/Kolkata',
    args: ['--disable-blink-features=AutomationControlled', '--window-size=1440,900'],
  });
  ctx.on('close', () => { ctx = null; });
  // Playwright keeps downloads in a temporary folder that is deleted when the window closes. Copy every download
  // (PDFs from the Foveal admin, CSV exports, anything) into the normal Downloads folder instead.
  const keep = (page) => page.on('download', (d) => saveDownload(d).catch(() => {}));
  ctx.pages().forEach(keep);
  ctx.on('page', keep);
  return ctx;
}

async function saveDownload(d) {
  const dir = path.join(os.homedir(), 'Downloads');
  const name = (d.suggestedFilename() || 'download').replace(/[\\/:*?"<>|]+/g, '-');
  const ext = path.extname(name), base = name.slice(0, name.length - ext.length);
  let target = path.join(dir, name);
  for (let i = 1; fs.existsSync(target); i++) target = path.join(dir, `${base} (${i})${ext}`); // never overwrite
  await d.saveAs(target);
  return target;
}

export async function openPage(url) {
  let p;
  try {
    p = await (await getContext()).newPage();
  } catch {
    // The window was closed or crashed: start a fresh one and try once more.
    try { await ctx?.close(); } catch {}
    ctx = null;
    p = await (await getContext()).newPage();
  }
  if (url) await p.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => {});
  await p.bringToFront().catch(() => {});
  return p;
}

const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
const isOta = (h) => OTA.some((o) => h.includes(o));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- Google search ----------
export async function googleCheck({ hotel, city, website, outDir, log }) {
  const p = await openPage();
  const q = encodeURIComponent(`${hotel} ${city}`);
  const res = { query: `${hotel} ${city}`, sponsored: [], organic: [], officialPosition: null, otaAboveOfficial: false, note: '' };
  try {
    await p.goto(`https://www.google.com/search?q=${q}&hl=en&gl=in`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    const consent = p.locator('button:has-text("Accept all"), button:has-text("I agree")').first();
    if (await consent.count()) await consent.click().catch(() => {});
    if (/\/sorry\//.test(p.url()) || (await p.locator('iframe[title*="reCAPTCHA"]').count())) {
      log('Google is asking "are you a robot?" — please solve it in the browser window (waiting up to 2 minutes)…');
      for (let i = 0; i < 60 && (/\/sorry\//.test(p.url()) || await p.locator('iframe[title*="reCAPTCHA"]').count()); i++) await sleep(2000);
    }
    await p.waitForTimeout(2500);
    await p.screenshot({ path: path.join(outDir, 'google.png') });
    const data = await p.evaluate(() => {
      const sponsored = [];
      document.querySelectorAll('[data-text-ad], [aria-label="Ads"], div[data-hveid]').forEach((el) => {
        if (/\bSponsored\b/.test(el.innerText || '') && el.querySelector('a[href^="http"]')) {
          const a = el.querySelector('a[href^="http"]');
          sponsored.push({ url: a.href, text: (el.innerText || '').slice(0, 160) });
        }
      });
      const organic = [];
      document.querySelectorAll('#search a h3').forEach((h3) => {
        const a = h3.closest('a');
        if (a && a.href && !organic.some((o) => o.url === a.href)) organic.push({ url: a.href, title: h3.innerText });
      });
      // hotel booking panel ("View prices" from OTAs) on the right
      const panel = (document.querySelector('#rhs') || {}).innerText || '';
      return { sponsored: sponsored.slice(0, 6), organic: organic.slice(0, 10), panel: panel.slice(0, 1500) };
    });
    const seen = new Set();
    res.sponsored = data.sponsored.filter((s) => { const h = host(s.url); if (seen.has(h)) return false; seen.add(h); return true; })
      .map((s) => ({ host: host(s.url), ota: isOta(host(s.url)), text: s.text }));
    res.organic = data.organic.map((o, i) => ({ position: i + 1, host: host(o.url), url: o.url, title: o.title, ota: isOta(host(o.url)), portal: PORTALS.some((x) => host(o.url).includes(x)), wedding: WEDDING.some((x) => host(o.url).includes(x)) }));
    res.panelText = data.panel;
    const officialHost = website ? host(website) : null;
    const off = officialHost ? res.organic.find((o) => o.host === officialHost || o.host.endsWith('.' + officialHost)) : null;
    res.officialPosition = off ? off.position : null;
    const firstOta = res.organic.find((o) => o.ota);
    res.otaAboveOfficial = res.sponsored.some((s) => s.ota) || (firstOta && (!off || firstOta.position < off.position)) || false;
    res.guessedWebsite = !officialHost ? (res.organic.find((o) => !o.ota && !o.portal && !o.wedding && !/google|facebook|instagram|youtube|wikipedia|justdial/.test(o.host)) || {}).url || null : null;
  } catch (e) {
    res.note = 'Google check failed: ' + e.message;
  } finally {
    await p.close().catch(() => {});
  }
  return res;
}

// ---------- Website ----------
export async function websiteCheck({ url, outDir, log }) {
  const res = { url, ok: false, status: null, https: url ? url.startsWith('https://') : false, findings: {}, note: '' };
  if (!url) { res.note = 'No website given or found.'; return res; }
  const p = await openPage();
  try {
    const resp = await p.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
    res.status = resp ? resp.status() : null;
    res.finalUrl = p.url();
    res.https = p.url().startsWith('https://');
    await p.waitForTimeout(3000);
    await p.screenshot({ path: path.join(outDir, 'website.png') });
    const f = await p.evaluate(() => {
      const text = document.body ? document.body.innerText : '';
      const html = document.documentElement.outerHTML;
      const links = [...document.querySelectorAll('a[href]')].map((a) => ({ href: a.href, text: (a.innerText || a.getAttribute('aria-label') || '').trim().slice(0, 60) }));
      const years = [...text.matchAll(/(?:©|copyright)\s*(?:\d{4}\s*[-–]\s*)?(\d{4})/gi)].map((m) => +m[1]);
      return {
        title: document.title,
        lorem: /lorem ipsum|dolor sit amet/i.test(text),
        placeholderPhone: /\+?0{3}[\s-]?123|123[\s-]?456[\s-]?7890|xxxxxx/i.test(text),
        copyrightYear: years.length ? Math.max(...years) : null,
        covid: /covid|corona/i.test(text),
        pricesShown: /(₹|rs\.?|inr)\s?\d[\d,]{2,}/i.test(text),
        contactForRates: /(contact|call|enquire|ask)\s+(us\s+)?(for|about)\s+(rates|prices|tariff)|price on request|rates on request/i.test(text),
        bookNowLinks: links.filter((l) => /book\s*now|book\s*a\s*room|check\s*availability|reserve/i.test(l.text)).map((l) => l.href).slice(0, 5),
        bookingSystem: (html.match(/(simplotel|ezee|staah|asiatech|djubo|bookingjini|axisrooms|hotelogix|synxis|travelclick|cloudbeds|yanolja|e-?zeeabsolute|maximojo|hotelzify)/i) || [])[0] || null,
        whatsappLinks: links.filter((l) => /wa\.me|api\.whatsapp\.com|whatsapp:\/\/|we\.me|wa\.link/i.test(l.href)).map((l) => l.href).slice(0, 5),
        floatingWhatsapp: !!document.querySelector('[class*="whatsapp" i], [id*="whatsapp" i], a[href*="wa.me"], a[href*="api.whatsapp.com"]'),
        telLinks: links.filter((l) => l.href.startsWith('tel:')).map((l) => l.href.replace('tel:', '')).slice(0, 5),
        instagramLinks: links.filter((l) => /instagram\.com\//i.test(l.href)).map((l) => l.href).slice(0, 3),
        facebookLinks: links.filter((l) => /facebook\.com\//i.test(l.href)).map((l) => l.href).slice(0, 3),
        weddingWords: /wedding|banquet|lawn|marriage|reception|conference|event hall/i.test(text),
        textSample: text.replace(/\s+/g, ' ').slice(0, 2500),
      };
    });
    res.findings = f;
    // Do the Book Now links work?
    res.findings.brokenBookLinks = [];
    for (const l of f.bookNowLinks.slice(0, 3)) {
      try {
        const r = await p.request.get(l, { timeout: 15000, maxRedirects: 5 });
        if (r.status() >= 400) res.findings.brokenBookLinks.push(`${l} (${r.status()})`);
      } catch { res.findings.brokenBookLinks.push(`${l} (no response)`); }
    }
    res.findings.whatsappLinkProblems = checkWhatsappLinks(f.whatsappLinks);
    // Mobile view screenshot
    const c = await getContext();
    const m = await c.newPage();
    await m.setViewportSize({ width: 390, height: 844 });
    await m.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => {});
    await m.waitForTimeout(3000);
    await m.screenshot({ path: path.join(outDir, 'website-mobile.png') }).catch(() => {});
    await m.close().catch(() => {});
    res.ok = true;
  } catch (e) {
    res.note = 'Website did not load: ' + e.message.split('\n')[0];
    await p.screenshot({ path: path.join(outDir, 'website.png') }).catch(() => {});
  } finally {
    await p.close().catch(() => {});
  }
  return res;
}

export function checkWhatsappLinks(links) {
  const problems = [];
  for (const l of links || []) {
    if (/we\.me/i.test(l)) problems.push(`Typo: "${l}" uses we.me instead of wa.me`);
    const m = l.match(/(?:wa\.me\/|phone=)(\+?\d+)/i);
    if (m) {
      const d = m[1].replace(/\D/g, '');
      if (d.length === 10) problems.push(`"${l}" has no country code (+91), so it may not open`);
      if (d.length < 10) problems.push(`"${l}" has a number that is too short`);
    }
  }
  return problems;
}

// ---------- Instagram ----------
export async function instagramCheck({ handle, outDir, log }) {
  const res = { handle, found: false, note: '' };
  if (!handle) { res.note = 'No Instagram handle given or found.'; return res; }
  const h = handle.replace(/^@/, '').replace(/^https?:\/\/(www\.)?instagram\.com\//i, '').replace(/\/.*$/, '');
  res.handle = h;
  const p = await openPage();
  try {
    await p.goto(`https://www.instagram.com/${h}/`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await p.waitForTimeout(5000);
    if (/accounts\/login/.test(p.url())) {
      log('Instagram wants you to log in. Please log in once in the browser window (waiting up to 2 minutes)…');
      for (let i = 0; i < 60 && /accounts\/login/.test(p.url()); i++) await sleep(2000);
      await p.goto(`https://www.instagram.com/${h}/`, { waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => {});
      await p.waitForTimeout(5000);
    }
    // Cookie pop-up hides the profile: dismiss it.
    const cookie = p.locator('button:has-text("Decline optional cookies"), button:has-text("Only allow essential cookies"), button:has-text("Allow all cookies")').first();
    if (await cookie.count()) { await cookie.click().catch(() => {}); await p.waitForTimeout(1500); }
    const close = p.locator('div[role=dialog] svg[aria-label="Close"]').first();
    if (await close.count()) await close.click().catch(() => {});
    // Expand the bio ("… more") so the full text and phone number are visible.
    const more = p.locator('header').getByText(/^more$/).first();
    if (await more.count()) { await more.click().catch(() => {}); await p.waitForTimeout(800); }
    await p.screenshot({ path: path.join(outDir, 'instagram.png') });
    // "site.com and 1 more" hides extra links in a pop-up: open it and read them.
    let extraLinks = [];
    const andMore = p.locator('header').getByText(/and \d+ more/).first();
    if (await andMore.count()) {
      await andMore.click().catch(() => {});
      await p.waitForTimeout(1500);
      extraLinks = await p.evaluate(() => [...document.querySelectorAll('div[role=dialog] a[href]')].map((a) => {
        let href = a.href;
        try { const u = new URL(href); if (u.hostname === 'l.instagram.com') href = decodeURIComponent(u.searchParams.get('u') || href); } catch {}
        return { href, text: (a.innerText || '').trim().slice(0, 80) };
      }).filter((l) => !/^https?:\/\/(www\.)?instagram\.com\//i.test(l.href))).catch(() => []);
      await p.keyboard.press('Escape').catch(() => {});
      await p.waitForTimeout(500);
    }
    const d = await p.evaluate(() => {
      const meta = (document.querySelector('meta[property="og:description"]') || {}).content || '';
      const header = document.querySelector('header');
      const headerText = header ? header.innerText : '';
      const links = [...document.querySelectorAll('header a[href], a[href*="l.instagram.com"]')].map((a) => {
        let href = a.href;
        try { const u = new URL(href); if (u.hostname === 'l.instagram.com') href = decodeURIComponent(u.searchParams.get('u') || href); } catch {}
        return { href, text: (a.innerText || '').trim().slice(0, 80) };
      }).filter((l) => !/^https?:\/\/(www\.)?instagram\.com\//i.test(l.href));
      const highlights = [...document.querySelectorAll('ul li canvas, ul li img')].map((el) => (el.closest('li') || {}).innerText || '').map((t) => t.trim()).filter(Boolean).slice(0, 12);
      const posts = [...document.querySelectorAll('a[href*="/p/"], a[href*="/reel/"]')].map((a) => a.href).slice(0, 6);
      const notFound = /Sorry, this page isn't available|Page not found/i.test(document.body.innerText);
      return { meta, headerText: headerText.slice(0, 1200), links: links.slice(0, 6), highlights, posts, notFound };
    });
    if (d.notFound) { res.note = 'Instagram page does not exist.'; return res; }
    res.found = true;
    res.meta = d.meta;
    res.bio = d.headerText;
    for (const l of extraLinks) if (!d.links.some((x) => x.href === l.href)) d.links.push(l);
    res.bioLinks = d.links;
    res.highlights = d.highlights;
    const bioAll = d.headerText + ' ' + d.links.map((l) => l.href + ' ' + l.text).join(' ');
    res.problems = [];
    if (/we\.me/i.test(bioAll)) res.problems.push('Bio uses "we.me" instead of "wa.me" — the WhatsApp link is broken');
    res.problems.push(...checkWhatsappLinks(d.links.map((l) => l.href)).filter((x) => !(/we\.me/.test(x) && res.problems.some((y) => /we\.me/.test(y)))));
    const hasWaLink = /wa\.me|api\.whatsapp\.com|wa\.link/i.test(bioAll);
    if (!hasWaLink && /(\+?91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}/.test(d.headerText)) res.problems.push('Phone number is written as plain text in the bio — no tap-to-chat WhatsApp link');
    if (!hasWaLink && !/(\+?91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}/.test(d.headerText)) res.problems.push('No WhatsApp link or number in the bio');
    if (d.links.some((l) => /youtube\.com|youtu\.be/i.test(l.href))) res.problems.push('Bio link goes to YouTube, not to booking or WhatsApp');
    // Latest post date (check first 3 posts; the first may be pinned)
    const dates = [];
    for (const href of d.posts.slice(0, 3)) {
      try {
        await p.goto(href, { waitUntil: 'domcontentloaded', timeout: 30000 });
        await p.waitForTimeout(2500);
        const dt = await p.locator('time[datetime]').first().getAttribute('datetime', { timeout: 5000 });
        if (dt) dates.push(dt);
      } catch {}
    }
    if (dates.length) {
      const latest = dates.sort().slice(-1)[0];
      res.latestPost = latest;
      const days = Math.round((Date.now() - new Date(latest).getTime()) / 86400000);
      res.daysSinceLastPost = days;
      if (days > 90) res.problems.push(`No new post for about ${Math.round(days / 30)} months (last post ${latest.slice(0, 10)})`);
    }
  } catch (e) {
    res.note = 'Instagram check failed: ' + e.message.split('\n')[0];
  } finally {
    await p.close().catch(() => {});
  }
  return res;
}

// ---------- Meta Ad Library ----------
export async function adLibraryCheck({ name, outDir }) {
  const res = { query: name, note: '' };
  const p = await openPage();
  try {
    const url = `https://www.facebook.com/ads/library/?active_status=active&ad_type=all&country=IN&q=${encodeURIComponent(name)}&search_type=keyword_unordered`;
    await p.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await p.waitForTimeout(7000);
    await p.screenshot({ path: path.join(outDir, 'ad-library.png') });
    const t = await p.evaluate(() => document.body.innerText.slice(0, 3000));
    const m = t.match(/~?\s?([\d,]+)\s+results?/i);
    res.results = m ? Number(m[1].replace(/,/g, '')) : (/no ads match|0 results/i.test(t) ? 0 : null);
    res.url = url;
    res.note = 'Ad Library search is by keyword; check the screenshot that the ads (if any) are really from this hotel.';
  } catch (e) {
    res.note = 'Ad Library check failed: ' + e.message.split('\n')[0];
  } finally {
    await p.close().catch(() => {});
  }
  return res;
}

// ---------- WhatsApp ----------
export async function whatsappStatus() {
  const c = await getContext();
  let p = c.pages().find((x) => x.url().includes('web.whatsapp.com'));
  const opened = !p;
  if (!p) p = await openPage('https://web.whatsapp.com/');
  await p.waitForTimeout(6000);
  const loggedIn = await p.locator('#side, [data-testid="chat-list"], div[aria-label="Chat list"]').count() > 0;
  const qr = await p.locator('canvas[aria-label*="QR" i], div[data-ref] canvas, [data-testid="qrcode"]').count() > 0;
  return { loggedIn, qr, opened };
}

async function waitForChat(p, timeoutMs = 60000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    if (await p.locator('footer div[contenteditable="true"]').count()) return 'ok';
    const body = await p.evaluate(() => document.body.innerText).catch(() => '');
    if (/phone number shared via url is invalid|isn.t on whatsapp|not on whatsapp/i.test(body)) return 'invalid';
    if (await p.locator('canvas[aria-label*="QR" i], [data-testid="qrcode"]').count()) return 'login';
    await sleep(1500);
  }
  return 'timeout';
}

/** Sends the screenshot first (so it sits above the text), then the message. Returns {ok, step, note}. */
export async function sendWhatsapp({ number, message, image, log }) {
  const c = await getContext();
  let p = c.pages().find((x) => x.url().includes('web.whatsapp.com'));
  if (!p) p = await openPage();
  await p.bringToFront().catch(() => {});
  log && log('Opening the WhatsApp chat…');
  await p.goto(`https://web.whatsapp.com/send?phone=${number}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  const st = await waitForChat(p);
  if (st === 'login') return { ok: false, step: 'login', note: 'WhatsApp is not connected. Click "Connect WhatsApp" and scan the QR code with your phone.' };
  if (st === 'invalid') return { ok: false, step: 'number', note: 'This number is not on WhatsApp (probably a landline). Find a mobile number.' };
  if (st !== 'ok') return { ok: false, step: 'open', note: 'WhatsApp chat did not open in time. Try again.' };

  let imageSent = false;
  if (image && fs.existsSync(image)) {
    try {
      log && log('Attaching the screenshot…');
      const attach = p.locator('footer button[title="Attach"], footer [data-icon="plus"], footer [data-icon="plus-rounded"], footer [data-icon="attach-menu-plus"], footer span[data-icon="clip"]').first();
      await attach.click({ timeout: 10000 });
      await p.waitForTimeout(800);
      const input = p.locator('input[type="file"][accept*="image"]').first();
      await input.setInputFiles(image, { timeout: 10000 });
      await p.waitForTimeout(2500);
      const sendBtn = p.locator('[data-icon="send"], [aria-label="Send"], div[role="button"][aria-label="Send"]').last();
      await sendBtn.click({ timeout: 10000 });
      await p.waitForTimeout(3000);
      imageSent = true;
    } catch (e) {
      log && log('Could not attach the screenshot automatically: ' + e.message.split('\n')[0]);
      await p.keyboard.press('Escape').catch(() => {});
    }
  }
  log && log('Typing the message…');
  const box = p.locator('footer div[contenteditable="true"]').first();
  await box.click();
  const lines = message.replace(/\r/g, '').split('\n');
  for (let i = 0; i < lines.length; i++) {
    if (lines[i]) await p.keyboard.insertText(lines[i]);
    if (i < lines.length - 1) { await p.keyboard.down('Shift'); await p.keyboard.press('Enter'); await p.keyboard.up('Shift'); }
  }
  await p.waitForTimeout(600);
  await p.keyboard.press('Enter');
  await p.waitForTimeout(3000);
  const firstWords = lines.find((l) => l.trim()).slice(0, 25);
  const sent = await p.evaluate((fw) => [...document.querySelectorAll('div.message-out, [data-testid="msg-container"]')].slice(-3).some((el) => (el.innerText || '').includes(fw)), firstWords).catch(() => false);
  return { ok: true, imageSent, verified: sent, note: imageSent ? 'Screenshot and message sent.' : 'Message sent. The screenshot could not be attached automatically — drag it into the chat yourself.' };
}

export async function closeBrowser() { if (ctx) await ctx.close().catch(() => {}); ctx = null; }
