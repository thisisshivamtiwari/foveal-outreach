// Foveal Outreach Desk — front end (no build step).
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const api = async (url, opts = {}) => {
  const r = await fetch(url, { headers: { 'Content-Type': 'application/json' }, ...opts, body: opts.body ? JSON.stringify(opts.body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.note || j.error || r.statusText), { data: j });
  return j;
};
function toast(msg, ms = 3500) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('show'), ms); }
const STATUS = { new: 'New', queued: 'Waiting', researching: 'Researching…', ready: 'Ready to send', sent: 'Sent', replied: 'Replied', call_booked: 'Call booked', won: 'Client!', no_reply: 'No reply', not_fit: 'Not a fit', failed: 'Failed' };
let current = null, poll = null;

// ---------- tabs ----------
$$('.tab').forEach((b) => b.onclick = () => {
  $$('.tab').forEach((x) => x.classList.toggle('on', x === b));
  $$('.tabpane').forEach((p) => p.classList.toggle('on', p.id === 'tab-' + b.dataset.tab));
  if (b.dataset.tab === 'teach') loadPlaybook();
  if (b.dataset.tab === 'results') loadStats();
  if (b.dataset.tab === 'setup') loadSetup();
});

// ---------- status ----------
async function loadStatus(refresh) {
  const s = await api('/api/status' + (refresh ? '?refresh=1' : ''));
  const e = $('#pill-engine');
  e.textContent = 'AI: ' + (s.engine === 'codex' ? 'Codex' : s.engine === 'claude' ? 'Claude' : 'not found');
  e.className = 'pill ' + (s.engine ? 'ok' : 'bad');
  $('#pill-sent').textContent = `Sent today: ${s.sentToday}/${s.settings.dailySendCap}`;
  return s;
}
async function checkWa() {
  const p = $('#pill-wa');
  try {
    const w = await api('/api/whatsapp');
    p.textContent = 'WhatsApp: ' + (w.loggedIn ? 'connected' : 'not connected');
    p.className = 'pill ' + (w.loggedIn ? 'ok' : 'bad');
    return w;
  } catch { p.textContent = 'WhatsApp: ?'; }
}

// ---------- leads ----------
async function loadLeads() {
  const leads = await api('/api/leads');
  $('#count').textContent = leads.length ? `(${leads.length})` : '';
  $('#leads').innerHTML = leads.map((l) => `<li data-id="${l.id}" class="${current === l.id ? 'on' : ''}">
    <div><div class="name">${esc(l.hotel)}</div><div class="city">${esc(l.city)}${l.verdict ? ' · ' + l.verdict : ''}</div></div>
    <span class="st ${l.status}">${STATUS[l.status] || l.status}</span></li>`).join('') || '<li class="city">No hotels yet.</li>';
  $$('#leads li[data-id]').forEach((li) => li.onclick = () => openLead(li.dataset.id));
  return leads;
}

$('#new-hotel').onsubmit = async (ev) => {
  ev.preventDefault();
  const data = Object.fromEntries(new FormData(ev.target));
  try {
    const l = await api('/api/leads', { method: 'POST', body: data });
    ev.target.reset();
    toast('Research started. Watch the browser window work.');
    await loadLeads();
    openLead(l.id);
  } catch (e) { toast(e.message); }
};

async function openLead(id) {
  current = id;
  clearInterval(poll);
  const l = await api('/api/leads/' + id);
  renderLead(l);
  loadLeads();
  if (['queued', 'researching'].includes(l.status)) {
    poll = setInterval(async () => {
      const x = await api('/api/leads/' + id);
      if (current !== id) return clearInterval(poll);
      if (!['queued', 'researching'].includes(x.status)) { clearInterval(poll); renderLead(x); loadLeads(); }
      else { const log = $('#log'); if (log) { log.textContent = (x.log || []).join('\n'); log.scrollTop = 1e9; } }
    }, 2500);
  }
}

const src = (s) => s ? (/^https?:/.test(s) ? `<a class="src" href="${esc(s)}" target="_blank" rel="noopener">source</a>` : `<span class="src">${esc(s)}</span>`) : '';
const unk = '<span class="unknown">not found</span>';

function renderLead(l) {
  const d = $('#detail');
  if (['queued', 'researching', 'new'].includes(l.status)) {
    d.innerHTML = `<div class="card"><div class="head"><div><h1>${esc(l.hotel)}</h1><div class="city">${esc(l.city)}</div></div><span class="st ${l.status}">${STATUS[l.status]}</span></div>
      <p class="hint">The robot is working. A browser window is opening Google, the website and Instagram — please don't close it. If Google or Instagram asks you to prove you're human or to log in, do it in that window.</p>
      <pre id="log" class="log">${esc((l.log || []).join('\n'))}</pre></div>`;
    return;
  }
  if (l.status === 'failed' && !l.report) {
    d.innerHTML = `<div class="card"><h1>${esc(l.hotel)}</h1><p class="issues">${esc(l.error || 'Something went wrong.')}</p>
      <button class="primary" id="again">Research again</button> <button id="del">Delete</button><pre class="log">${esc((l.log || []).join('\n'))}</pre></div>`;
    $('#again').onclick = () => api(`/api/leads/${l.id}/research`, { method: 'POST' }).then(() => openLead(l.id));
    $('#del').onclick = () => delLead(l.id);
    return;
  }
  const r = l.report || {}, c = r.card || {}, m = l.math || {};
  const phones = (c.phones || []).map((p) => `<div>${esc(p.number)} <small>(${esc(p.type)})</small> ${src(p.source)}</div>`).join('') || unk;
  const ota = (c.rate_ota || []).map((o) => `<div>${esc(o.site)}: ₹${Number(o.amount).toLocaleString('en-IN')} ${src(o.source)}</div>`).join('') || unk;
  const issues = (l.messageIssues || []);
  const sentNote = l.sentAt ? `<p class="hint">Sent on ${new Date(l.sentAt).toLocaleString('en-IN')} to +${esc(l.sentTo)}${l.imageSent === false ? ' (screenshot not attached)' : ''}.</p>` : '';
  d.innerHTML = `
  <div class="card">
    <div class="head">
      <div><h1>${esc(c.hotel_name || l.hotel)}</h1><div class="city">${esc(c.city || l.city)}${c.kind ? ' · ' + esc(c.kind) : ''}</div></div>
      <div style="text-align:right"><span class="verdict ${esc(r.verdict?.level)}">${esc(r.verdict?.level || '?')} fit</span>
      <div class="hint">Rule check: ${esc(l.ruleVerdict || '?')}</div></div>
    </div>
    <p>${esc(r.verdict?.reason || '')}</p>
    <div class="row"><button id="again">Research again</button><button id="del">Delete</button>
      <label style="margin:0">Status <select id="status">${Object.entries(STATUS).filter(([k]) => !['new', 'queued', 'researching'].includes(k)).map(([k, v]) => `<option value="${k}" ${l.status === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label></div>
  </div>

  <div class="card"><h2>1. Contact card</h2>
    <div class="grid2">
      <div class="kv"><b>Owner / GM</b>${c.decision_maker ? `${esc(c.decision_maker.name)} <small>(${esc(c.decision_maker.role)})</small> ${src(c.decision_maker.source)}` : unk}</div>
      <div class="kv"><b>Phones</b>${phones}</div>
      <div class="kv"><b>Website</b>${c.website ? `<a href="${esc(c.website)}" target="_blank" rel="noopener">${esc(c.website)}</a>` : unk}</div>
      <div class="kv"><b>Instagram</b>${c.instagram ? `<a href="https://instagram.com/${esc(c.instagram)}" target="_blank" rel="noopener">@${esc(c.instagram)}</a>` : unk}</div>
      <div class="kv"><b>Rooms</b>${c.rooms ? `${esc(c.rooms.count)} ${src(c.rooms.source)}` : unk}</div>
      <div class="kv"><b>Google rating</b>${c.google_rating ? `${esc(c.google_rating.stars)}★ ${c.google_rating.reviews ? `(${esc(c.google_rating.reviews)} reviews)` : ''} ${src(c.google_rating.source)}` : unk}</div>
      <div class="kv"><b>Price on their website</b>${c.rate_website ? `₹${Number(c.rate_website.amount).toLocaleString('en-IN')} ${src(c.rate_website.source)}` : unk}</div>
      <div class="kv"><b>Price on booking apps</b>${ota}</div>
      <div class="kv"><b>Banquet / events</b>${c.banquet ? `${esc(c.banquet.description)} ${src(c.banquet.source)}` : unk}</div>
      <div class="kv"><b>Strength to mention</b>${r.strength ? `${esc(r.strength.text)} ${src(r.strength.source)}` : unk}</div>
    </div>
    <h3>Money maths ${m.rateFrom ? `<small>(rate from ${esc(m.rateFrom)})</small>` : ''}</h3>
    <div class="money">${m.ok ? m.lines.map((x) => `<div>${esc(x)}</div>`).join('') : esc(m.note || 'No rate found.')}</div>
    ${(r.unknowns || []).length ? `<p class="hint">Could not verify: ${esc(r.unknowns.join('; '))}</p>` : ''}
  </div>

  <div class="card"><h2>2. Revenue leaks (verified)</h2>
    <table><tr><th>Area</th><th>What we found</th><th>How it costs them</th></tr>
    ${(r.leaks || []).map((k) => `<tr><td>${esc(k.area)}</td><td>${esc(k.finding)} ${src(k.source)}</td><td>${esc(k.cost)}</td></tr>`).join('') || '<tr><td colspan=3 class="unknown">No verified leaks.</td></tr>'}</table>
  </div>

  <div class="card"><h2>3. Screenshot to send above the message</h2>
    <p class="hint">${esc(l.screenshotTip || r.screenshot_tip || '')}</p>
    <div class="shots">${(l.screenshots || []).map((s) => `<div class="shot ${l.screenshotPick === s.file ? 'on' : ''}" data-file="${esc(s.file)}">
      <a href="/runs/${l.id}/${esc(s.file)}" target="_blank" rel="noopener" title="Open full size"><img src="/runs/${l.id}/${esc(s.file)}" alt="${esc(s.about)}" loading="lazy"></a>${esc(s.about)}</div>`).join('')}
      <div class="shot ${!l.screenshotPick ? 'on' : ''}" data-file="">No screenshot</div></div>
  </div>

  <div class="card"><h2>4. WhatsApp message</h2>
    <textarea id="msg" class="msg">${esc(l.message || '')}</textarea>
    <div class="row"><span id="wc" class="hint"></span></div>
    <div id="issues" class="issues">${issues.map(esc).join('<br>')}</div>
    <div class="row">
      <select id="style" style="width:auto"><option value="money" ${l.style !== 'standard' ? 'selected' : ''}>Money style</option><option value="standard" ${l.style === 'standard' ? 'selected' : ''}>Standard style</option></select>
      <input id="feedback" placeholder="Change request, e.g. 'shorter', 'mention the pool', 'Hindi greeting'" style="flex:1;width:auto">
      <button id="rewrite">Rewrite</button>
      <button id="save-msg">Save edits</button>
    </div>
    <h3>Send</h3>
    <div class="row">
      <label style="margin:0">WhatsApp number <input id="phone" value="${esc(l.phone || '')}" placeholder="10-digit mobile"></label>
    </div>
    ${sentNote}
    <button id="send" class="go big">${l.sentAt ? 'Send again' : 'Send on WhatsApp'}</button>
    <p class="hint">Sends the screenshot first, then the message, from your own WhatsApp. Read it once before you press.</p>
    <h3>What happened?</h3>
    <div class="row">${['replied', 'call_booked', 'no_reply', 'not_fit', 'won'].map((s) => `<button data-out="${s}">${STATUS[s]}</button>`).join('')}</div>
  </div>
  <details class="card"><summary>Robot log</summary><pre class="log">${esc((l.log || []).join('\n'))}</pre></details>`;

  const msg = $('#msg');
  const wc = () => { const n = msg.value.trim().split(/\s+/).filter(Boolean).length; $('#wc').textContent = `${n} words${n > 140 ? ' — too long (max 140)' : ''}`; };
  msg.oninput = wc; wc();
  $('#again').onclick = () => api(`/api/leads/${l.id}/research`, { method: 'POST' }).then(() => openLead(l.id));
  $('#del').onclick = () => delLead(l.id);
  $('#status').onchange = (e) => api('/api/leads/' + l.id, { method: 'PUT', body: { status: e.target.value } }).then(() => { toast('Saved'); loadLeads(); });
  $$('.shot').forEach((s) => s.onclick = (ev) => {
    if (ev.target.closest('a')) return;
    api('/api/leads/' + l.id, { method: 'PUT', body: { screenshotPick: s.dataset.file || null } }).then((x) => { $$('.shot').forEach((y) => y.classList.toggle('on', y === s)); });
  });
  $('#save-msg').onclick = async () => {
    const x = await api('/api/leads/' + l.id, { method: 'PUT', body: { message: msg.value, phone: $('#phone').value } });
    $('#issues').innerHTML = (x.messageIssues || []).map(esc).join('<br>');
    toast('Saved');
  };
  $('#rewrite').onclick = async (ev) => {
    ev.target.disabled = true; ev.target.textContent = 'Writing… (1–2 min)';
    try {
      const x = await api(`/api/leads/${l.id}/message`, { method: 'POST', body: { style: $('#style').value, feedback: $('#feedback').value } });
      renderLead(x);
      toast('New version ready');
    } catch (e) { toast(e.message); ev.target.disabled = false; ev.target.textContent = 'Rewrite'; }
  };
  $('#send').onclick = async (ev) => {
    await api('/api/leads/' + l.id, { method: 'PUT', body: { message: msg.value, phone: $('#phone').value } });
    if (!confirm(`Send this to ${$('#phone').value} on WhatsApp now?`)) return;
    ev.target.disabled = true; ev.target.textContent = 'Sending… watch the browser window';
    try {
      const r = await api(`/api/leads/${l.id}/send`, { method: 'POST', body: { again: !!l.sentAt } });
      toast(r.note || 'Sent', 6000);
      openLead(l.id); loadStatus();
    } catch (e) {
      toast(e.message, 8000);
      ev.target.disabled = false; ev.target.textContent = 'Send on WhatsApp';
    }
  };
  $$('[data-out]').forEach((b) => b.onclick = () => api('/api/leads/' + l.id, { method: 'PUT', body: { status: b.dataset.out } }).then(() => { toast('Saved — the robot will learn from this'); openLead(l.id); }));
}

async function delLead(id) {
  if (!confirm('Delete this hotel from the list?')) return;
  await api('/api/leads/' + id, { method: 'DELETE' });
  current = null; $('#detail').innerHTML = ''; loadLeads();
}

// ---------- teach ----------
async function loadPlaybook() {
  const p = await api('/api/playbook');
  $('#learnings').value = p.learnings; $('#checks').textContent = p.checks; $('#template').textContent = p.template;
}
$('#learn-btn').onclick = async (ev) => {
  const text = $('#learn-text').value.trim();
  if (!text) return;
  ev.target.disabled = true; $('#learn-out').textContent = 'The robot is turning this into a rule… (about 1 minute)';
  try {
    const r = await api('/api/learn', { method: 'POST', body: { text } });
    $('#learn-out').textContent = 'Added: ' + r.title;
    $('#learn-text').value = '';
    loadPlaybook();
  } catch (e) { $('#learn-out').textContent = e.message; }
  ev.target.disabled = false;
};
$('#save-learnings').onclick = () => api('/api/playbook/learnings', { method: 'PUT', body: { text: $('#learnings').value } }).then(() => toast('Lessons saved'));

// ---------- results ----------
async function loadStats() {
  const s = await api('/api/stats');
  $('#stats').innerHTML = [['Hotels researched', s.total], ['Messages sent', s.sent], ['Replies', s.replied], ['Calls booked', s.calls], ['Clients', s.won]].map(([k, v]) => `<div class="stat"><b>${v}</b>${k}</div>`).join('');
  $('#stats-summary').textContent = s.summary.replace(/^## .*\n/, '');
}

// ---------- setup ----------
async function loadSetup() {
  const s = await loadStatus();
  const e = s.engines;
  $('#engine-out').innerHTML = `Codex: ${e.codex ? (e.codexLoggedIn ? '✅ installed and signed in' : '⚠️ installed, not signed in — run <code>codex login</code>') : '❌ not installed'}<br>Claude Code: ${e.claude ? '✅ installed' : '❌ not installed'}<br>Using: <b>${s.engine || 'nothing yet'}</b>`;
  $('#engine-sel').value = s.settings.engine || 'auto';
  $('#cap').value = s.settings.dailySendCap;
}
$$('[data-open]').forEach((b) => b.onclick = () => api('/api/browser/open', { method: 'POST', body: { target: b.dataset.open } }).then(() => toast('Opened in the robot browser window')).catch((e) => toast(e.message)));
$('#wa-check').onclick = async () => { const w = await checkWa(); $('#wa-out').textContent = w?.loggedIn ? 'WhatsApp is connected ✅' : 'Not connected yet. Scan the QR code in the browser window with your phone.'; };
$('#engine-sel').onchange = (e) => api('/api/settings', { method: 'POST', body: { engine: e.target.value } }).then(() => loadSetup());
$('#engine-refresh').onclick = async () => { await loadStatus(true); loadSetup(); };
$('#save-cap').onclick = () => api('/api/settings', { method: 'POST', body: { dailySendCap: Number($('#cap').value) || 30 } }).then(() => { toast('Saved'); loadStatus(); });

// ---------- start ----------
loadStatus().catch(() => {});
loadLeads().then((ls) => { const r = ls.find((l) => ['researching', 'queued'].includes(l.status)); if (r) openLead(r.id); }).catch(() => {});
