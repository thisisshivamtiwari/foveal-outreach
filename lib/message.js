// Checks on the WhatsApp message before it can be sent.

export const BANNED = ['funnel', 'roi', 'price parity', 'parity', 'engine', 'tariff', 'tariffs', 'leverage', 'synergy', 'optimi', 'conversion'];

export function wordCount(t) {
  return (t || '').trim().split(/\s+/).filter(Boolean).length;
}

export function checkMessage(text) {
  const t = text || '';
  const issues = [];
  const words = wordCount(t);
  if (words > 140) issues.push(`Too long: ${words} words (max 140).`);
  const low = t.toLowerCase();
  for (const w of BANNED) {
    const re = new RegExp(`\\b${w.replace(/ /g, '\\s+')}`, 'i');
    if (re.test(low)) issues.push(`Uses the word "${w}". Use everyday words instead.`);
  }
  if (/\[[^\]]*\]/.test(t)) issues.push('Still has a [bracket] that was not filled in.');
  if (!/harshita/i.test(t)) issues.push('Does not say it is from Harshita.');
  if (!/thefovealmedia\.com/i.test(t)) issues.push('Missing the link https://thefovealmedia.com');
  return { ok: issues.length === 0, words, issues };
}

// Indian numbers -> digits with country code for wa.me links. Returns null for landlines we can't message.
export function toWhatsAppNumber(raw) {
  let d = String(raw || '').replace(/[^\d]/g, '');
  if (d.startsWith('00')) d = d.slice(2);
  if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  if (d.length === 10) d = '91' + d;
  if (d.length === 12 && d.startsWith('91') && /^[6-9]/.test(d.slice(2))) return d;
  if (d.length >= 11 && d.length <= 15 && !d.startsWith('91')) return d; // foreign number: allow
  return null;
}
