// The money maths. Done in code, never by the AI, so the numbers are always the same for the same inputs.
// Every figure is shown with its working so Harshita can say it out loud on a call.

export const RETAINER_PER_MONTH = 50000; // ₹1.5 lakh for 3 months
export const OTA_COMMISSION = 0.2;       // 18-25% in practice; 20% is the middle
export const OTA_ROOMS_PER_NIGHT = 5;    // assumption used in the hook, stated openly

const inr = (n) => '₹' + Math.round(n).toLocaleString('en-IN');

export function moneyMath({ rate, rooms, banquet }) {
  const r = Number(rate);
  if (!Number.isFinite(r) || r <= 0) {
    return { ok: false, note: 'No verified room rate found, so no money maths. Do not guess a rate.' };
  }
  const n = Number(rooms) || 0;
  // Never assume more app-booked rooms than the property has (a 1-villa property books 1 unit a night).
  const appRooms = n > 0 ? Math.min(OTA_ROOMS_PER_NIGHT, n) : OTA_ROOMS_PER_NIGHT;
  const lossPerRoomNight = r * OTA_COMMISSION;
  const lossPerNight = lossPerRoomNight * appRooms;
  const monthlyLeak = lossPerNight * 30;
  const breakEvenNights = Math.ceil(RETAINER_PER_MONTH / r);
  const lines = [
    `${inr(r)} room × 20% OTA commission = ${inr(lossPerRoomNight)} lost per room per night`,
    `${inr(lossPerRoomNight)} × ${appRooms} ${appRooms === 1 ? 'room' : 'rooms'} booked through apps = ${inr(lossPerNight)} lost every night`,
    `${inr(lossPerNight)} × 30 nights = ${inr(monthlyLeak)} a month`,
    `${breakEvenNights} extra direct room nights a month (at ${inr(r)}) cover the ₹50,000 fee`,
  ];
  if (banquet) lines.push('One wedding or event booking (usually ₹1–5 lakh) covers the fee on its own');
  return {
    ok: true,
    rate: r,
    rooms: n || null,
    appRooms,
    lossPerRoomNight: Math.round(lossPerRoomNight),
    lossPerNight: Math.round(lossPerNight),
    monthlyLeak: Math.round(monthlyLeak),
    breakEvenNights,
    lines,
    text: { lossPerRoomNight: inr(lossPerRoomNight), lossPerNight: inr(lossPerNight), monthlyLeak: inr(monthlyLeak) },
  };
}

// Rule-of-thumb fit check from the playbook. The AI also gives a verdict; the UI shows both.
export function ruleVerdict({ rate, rooms, banquet, kind }) {
  const r = Number(rate) || 0, n = Number(rooms) || 0;
  const luxury = /villa|resort/i.test(kind || '');
  if ((n >= 15 && r >= 2500) || r >= 8000 || (luxury && r >= 5000) || banquet) return 'High';
  if ((n && n < 10 && r && r < 2000) && !banquet) return 'Low';
  if (!r && !n && !banquet) return 'Unknown';
  return 'Medium';
}
