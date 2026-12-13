// Excel / CSV import and export. Harshita keeps her hotel list in a spreadsheet;
// this reads it (any column order, English or Hinglish headers) and writes it back with the results.
import ExcelJS from 'exceljs';

// Which of her column names mean what. Matched case-insensitively, ignoring spaces and symbols.
const SYNONYMS = {
  hotel: ['hotel', 'hotelname', 'property', 'propertyname', 'resort', 'resortname', 'villa', 'name', 'businessname', 'leadname', 'lead'],
  city: ['city', 'location', 'place', 'town', 'area', 'district', 'shehar', 'sheher'],
  state: ['state'],
  phone: ['phone', 'phoneno', 'phonenumber', 'mobile', 'mobileno', 'mobilenumber', 'contact', 'contactno', 'contactnumber', 'number', 'whatsapp', 'whatsappno', 'whatsappnumber', 'ownernumber', 'ownerphone', 'ownermobile'],
  website: ['website', 'site', 'url', 'web', 'websiteurl', 'link'],
  instagram: ['instagram', 'insta', 'ig', 'instagramhandle', 'instahandle', 'instagramid', 'instaid', 'instagramlink', 'instalink'],
  owner: ['owner', 'ownername', 'gm', 'gmname', 'manager', 'contactperson', 'person', 'decisionmaker'],
  called: ['called', 'callstatus', 'call', 'callresponse', 'pickedup', 'picked', 'connected', 'status', 'callremark'],
  notes: ['notes', 'note', 'remarks', 'remark', 'comment', 'comments', 'feedback', 'details'],
};

const norm = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');

// Returns { hotel: 'Hotel Name', city: 'City', ... } — field → her header (or null).
export function detectColumns(headers) {
  const map = {};
  const used = new Set();
  for (const [field, words] of Object.entries(SYNONYMS)) {
    // exact match first, then "contains" (e.g. "Owner Mobile No." → phone, "Hotel / Resort name" → hotel)
    let h = headers.find((x) => !used.has(x) && words.includes(norm(x)));
    if (!h) h = headers.find((x) => !used.has(x) && words.some((w) => w.length > 3 && norm(x).includes(w)));
    map[field] = h || null;
    if (h) used.add(h);
  }
  return map;
}

// "Yes / picked / connected / baat hui / talked" → talked; anything else → no_answer
export function toCalled(v) {
  const s = String(v ?? '').toLowerCase();
  if (!s.trim()) return 'no_answer';
  if (/not|no |^no$|nahi|didn|busy|switch|unreach|ring/.test(s)) return 'no_answer';
  if (/yes|talk|picked|connect|spoke|baat|hua|haan|done|interested|call back|callback/.test(s)) return 'talked';
  return 'no_answer';
}

const cellText = (v) => {
  if (v == null) return '';
  if (typeof v === 'object') {
    if (v.text) return String(v.text);                // hyperlink cell
    if (v.richText) return v.richText.map((r) => r.text).join('');
    if (v.result != null) return String(v.result);    // formula cell
    if (v instanceof Date) return v.toISOString().slice(0, 10);
    if (v.hyperlink) return String(v.hyperlink);
  }
  return String(v);
};

function parseCsv(text) {
  const rows = [];
  let row = [], cur = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cur += '"'; i++; }
      else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cur); cur = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cur); rows.push(row); row = []; cur = '';
    } else cur += c;
  }
  if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
  return rows;
}

// Reads .xlsx or .csv into { sheets: [names], sheet, headers, rows: [{header: value}] }.
export async function readSheet(buffer, filename, sheetName) {
  let grid = [], sheets = [], sheet = null;
  if (/\.csv$/i.test(filename) || (!/\.xlsx$/i.test(filename) && buffer.slice(0, 2).toString() !== 'PK')) {
    grid = parseCsv(buffer.toString('utf8').replace(/^﻿/, ''));
    sheets = ['CSV'];
    sheet = 'CSV';
  } else {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer);
    sheets = wb.worksheets.map((w) => w.name);
    const ws = (sheetName && wb.getWorksheet(sheetName)) || wb.worksheets.find((w) => w.actualRowCount > 1) || wb.worksheets[0];
    if (!ws) throw new Error('This Excel file has no sheets.');
    sheet = ws.name;
    ws.eachRow({ includeEmpty: false }, (r) => {
      const vals = [];
      for (let i = 1; i <= ws.columnCount; i++) vals.push(cellText(r.getCell(i).value).trim());
      grid.push(vals);
    });
  }
  grid = grid.filter((r) => r.some((c) => String(c).trim()));
  if (!grid.length) throw new Error('The sheet is empty.');
  // Header row = first row with at least 2 filled cells
  const hi = grid.findIndex((r) => r.filter((c) => String(c).trim()).length >= 2);
  const raw = grid[hi < 0 ? 0 : hi].map((h, i) => String(h).trim() || `Column ${i + 1}`);
  const headers = raw.map((h, i) => (raw.indexOf(h) !== i ? `${h} (${i + 1})` : h));
  const rows = grid.slice((hi < 0 ? 0 : hi) + 1).map((r, n) => {
    const o = { _row: (hi < 0 ? 0 : hi) + n + 2 };
    headers.forEach((h, i) => { o[h] = String(r[i] ?? '').trim(); });
    return o;
  });
  return { sheets, sheet, headers, rows };
}

const STATUS = { new: 'Not researched yet', queued: 'Waiting', researching: 'Researching', ready: 'Ready to send', sent: 'Sent', replied: 'Replied', call_booked: 'Call booked', won: 'Client', no_reply: 'No reply', not_fit: 'Not a fit', failed: 'Research failed' };

// Builds an .xlsx: her original columns first (same order), then the robot's results.
export async function writeSheet(leads) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Hotels');
  const origCols = [];
  for (const l of leads) for (const h of l.sheet?.headers || []) if (!origCols.includes(h)) origCols.push(h);
  const ours = [
    ['Hotel (robot)', (l) => l.report?.card?.hotel_name || l.hotel],
    ['City (robot)', (l) => l.report?.card?.city || l.city],
    ['Status', (l) => STATUS[l.status] || l.status],
    ['Fit', (l) => l.report?.verdict?.level || ''],
    ['Fit reason', (l) => l.report?.verdict?.reason || ''],
    ['Owner / GM', (l) => l.report?.card?.decision_maker ? `${l.report.card.decision_maker.name} (${l.report.card.decision_maker.role || ''})` : ''],
    ['WhatsApp number used', (l) => l.phone || ''],
    ['Website', (l) => l.report?.card?.website || l.website || ''],
    ['Instagram', (l) => l.report?.card?.instagram || l.instagram || ''],
    ['Rooms', (l) => l.report?.card?.rooms?.count ?? ''],
    ['Rate used (₹)', (l) => l.math?.ok ? l.math.rate : ''],
    ['Loss per night (₹)', (l) => l.math?.ok ? l.math.lossPerNight : ''],
    ['Monthly leak (₹)', (l) => l.math?.ok ? l.math.monthlyLeak : ''],
    ['Leak 1', (l) => l.report?.leaks?.[0]?.finding || ''],
    ['Leak 2', (l) => l.report?.leaks?.[1]?.finding || ''],
    ['Leak 3', (l) => l.report?.leaks?.[2]?.finding || ''],
    ['WhatsApp message', (l) => l.message || ''],
    ['Screenshot to attach', (l) => l.screenshotPick || ''],
    ['Sent on', (l) => l.sentAt ? new Date(l.sentAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) : ''],
    ['Outcome note', (l) => l.outcomeNote || ''],
  ];
  ws.columns = [...origCols.map((h) => ({ header: h, key: 'o:' + h, width: 18 })), ...ours.map(([h]) => ({ header: h, key: 'r:' + h, width: h === 'WhatsApp message' ? 60 : h.startsWith('Leak') || h === 'Fit reason' ? 40 : 18 }))];
  for (const l of leads) {
    const row = {};
    for (const h of origCols) row['o:' + h] = l.sheet?.data?.[h] ?? (h === l.sheet?.map?.hotel ? l.hotel : '');
    for (const [h, f] of ours) row['r:' + h] = f(l);
    ws.addRow(row);
  }
  const head = ws.getRow(1);
  head.font = { bold: true };
  head.eachCell((c, i) => { if (i > origCols.length) c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFE7A8' } }; });
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  ws.eachRow((r, n) => { if (n > 1) r.alignment = { vertical: 'top', wrapText: true }; });
  return Buffer.from(await wb.xlsx.writeBuffer());
}
