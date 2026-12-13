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
  const fresh = leads.filter((l) => l.status === 'new').length;
  const busy = leads.filter((l) => ['queued', 'researching'].includes(l.status)).length;
  $('#bulk').innerHTML = (fresh ? `<button id="research-5">Research next 5</button><button id="research-all">Research all ${fresh}</button>` : '') + (busy ? `<span class="hint" style="margin:0">${busy} in the queue (about 3–5 min each)</span>` : '');
  if ($('#research-5')) $('#research-5').onclick = () => researchNew(5);
  if ($('#research-all')) $('#research-all').onclick = () => { if (confirm(`Research all ${fresh} hotels? Each takes about 3–5 minutes, so this runs for a while. Keep the laptop on and the black window open.`)) researchNew(0); };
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

async function researchNew(limit) {
  const r = await api('/api/research-new', { method: 'POST', body: { limit } });
  toast(`${r.queued} hotels added to the queue. The browser window will start working.`);
  await loadLeads();
}

// ---------- Excel import ----------
const FIELDS = [
  ['hotel', 'Hotel name', true], ['city', 'City', true], ['phone', 'Phone / WhatsApp'], ['owner', 'Owner / GM name'],
  ['website', 'Website'], ['instagram', 'Instagram'], ['called', 'Did they pick up? (call status)'], ['notes', 'Notes / remarks'],
];
async function uploadSheet(file, sheet) {
  const q = new URLSearchParams({ name: file.name }); if (sheet) q.set('sheet', sheet);
  const r = await fetch('/api/import/preview?' + q, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: file });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || 'Could not read the file');
  return j;
}
function renderImport(p, file) {
  current = null; clearInterval(poll);
  const opt = (sel) => `<option value="">— not in my sheet —</option>` + p.headers.map((h) => `<option ${sel === h ? 'selected' : ''}>${esc(h)}</option>`).join('');
  const d = $('#detail');
  d.innerHTML = `<div class="card">
    <h1>Import ${esc(p.name)}</h1>
    <p>${p.total} rows found${p.sheets.length > 1 ? ` in sheet <select id="imp-sheet" style="display:inline-block;width:auto">${p.sheets.map((s) => `<option ${s === p.sheet ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select>` : ''}. Check that each box points to the right column of your sheet. The robot guessed them; fix any that are wrong.</p>
    <div class="map">${FIELDS.map(([k, label, req]) => `<label>${label}${req ? ' *' : ''}<select data-f="${k}">${opt(p.map[k])}</select></label>`).join('')}</div>
    <label id="city-all-wrap" style="display:${p.map.city ? 'none' : 'block'}">No city column? Type one city for all rows<input id="city-all" placeholder="e.g. Jaipur"></label>
    <h3>First rows, as the robot will read them</h3>
    <div class="sample"><table id="imp-sample"></table></div>
    <h3>Then</h3>
    <label><input type="radio" name="imp-go" value="add" checked style="display:inline;width:auto"> Just add them to my list (I'll press Research when I want)</label>
    <label><input type="radio" name="imp-go" value="5" style="display:inline;width:auto"> Add them and research the first 5 now</label>
    <label><input type="radio" name="imp-go" value="all" style="display:inline;width:auto"> Add them and research all of them (about 3–5 minutes each)</label>
    <div class="row"><button class="primary" id="imp-go">Add hotels</button><button id="imp-cancel">Cancel</button></div>
    <p class="hint">Hotels already in your list (same name and city, or same phone number) are skipped, so importing the same sheet twice is safe.</p>
  </div>`;
  const getMap = () => Object.fromEntries($$('[data-f]').map((s) => [s.dataset.f, s.value || null]));
  const sample = () => {
    const m = getMap();
    $('#city-all-wrap').style.display = m.city ? 'none' : 'block';
    $('#imp-sample').innerHTML = `<tr>${FIELDS.filter(([k]) => m[k]).map(([, l]) => `<th>${l}</th>`).join('')}</tr>` +
      p.sample.map((r) => `<tr>${FIELDS.filter(([k]) => m[k]).map(([k]) => `<td>${esc(r[m[k]])}</td>`).join('')}</tr>`).join('');
  };
  $$('[data-f]').forEach((s) => s.onchange = sample); sample();
  if ($('#imp-sheet')) $('#imp-sheet').onchange = async (e) => { try { renderImport(await uploadSheet(file, e.target.value), file); } catch (err) { toast(err.message); } };
  $('#imp-cancel').onclick = () => { d.innerHTML = ''; };
  $('#imp-go').onclick = async (ev) => {
    const go = $('input[name=imp-go]:checked').value;
    ev.target.disabled = true;
    try {
      const r = await api('/api/import', { method: 'POST', body: { token: p.token, map: getMap(), defaultCity: ($('#city-all') || {}).value || '', research: go !== 'add', limit: go === '5' ? 5 : 0 } });
      d.innerHTML = `<div class="card"><h1>${r.added} hotels added</h1>
        <p>${r.skippedDup ? `${r.skippedDup} were already in your list and were skipped. ` : ''}${r.skippedEmpty ? `${r.skippedEmpty} rows had no hotel name or city and were skipped. ` : ''}${r.queued ? `${r.queued} are being researched now. Watch the browser window.` : 'Press "Research next 5" above the list when you are ready.'}</p>
        <p class="hint">When you're done for the day, press "Download results as Excel" to get your sheet back with the research, the message and the status for every hotel.</p></div>`;
      loadLeads();
    } catch (e) { toast(e.message, 6000); ev.target.disabled = false; }
  };
}
$('#sheet-file').onchange = async (e) => {
  const file = e.target.files[0]; e.target.value = '';
  if (!file) return;
  try { renderImport(await uploadSheet(file), file); } catch (err) { toast(err.message, 6000); }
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
  if (l.status === 'new') {
    d.innerHTML = `<div class="card"><div class="head"><div><h1>${esc(l.hotel)}</h1><div class="city">${esc(l.city)}</div></div><span class="st new">${STATUS.new}</span></div>
      <div class="grid2">${[['Phone', l.phone], ['Website', l.website], ['Instagram', l.instagram], ['Call', l.called === 'talked' ? 'Talked' : 'No answer']].map(([k, v]) => `<div class="kv"><b>${k}</b>${v ? esc(v) : unk}</div>`).join('')}</div>
      ${l.notes ? `<p class="hint">${esc(l.notes)}</p>` : ''}${l.sheet ? `<p class="hint">From ${esc(l.sheet.file)}, row ${l.sheet.row}</p>` : ''}
      <div class="row" style="margin-top:.8rem"><button class="primary" id="go">Research this hotel</button><button id="del">Delete</button></div></div>`;
    $('#go').onclick = () => api(`/api/leads/${l.id}/research`, { method: 'POST' }).then(() => openLead(l.id));
    $('#del').onclick = () => delLead(l.id);
    return;
  }
  if (['queued', 'researching'].includes(l.status)) {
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
