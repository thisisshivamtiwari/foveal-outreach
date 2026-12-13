import { test } from 'node:test';
import assert from 'node:assert/strict';
import { moneyMath, ruleVerdict } from '../lib/money.js';
import { checkMessage, toWhatsAppNumber } from '../lib/message.js';
import { checkWhatsappLinks } from '../lib/browser.js';
import { extractJson } from '../lib/agent.js';
import fs from 'node:fs';

test('money maths from a verified rate', () => {
  const m = moneyMath({ rate: 3500, rooms: 20 });
  assert.equal(m.ok, true);
  assert.equal(m.lossPerRoomNight, 700);
  assert.equal(m.lossPerNight, 3500);
  assert.equal(m.monthlyLeak, 105000);
  assert.equal(m.breakEvenNights, 15);
});

test('no rate means no maths (never guess)', () => {
  const one = moneyMath({ rate: 20999, rooms: 1 });
  assert.equal(one.appRooms, 1);
  assert.equal(one.lossPerNight, 4200);
  assert.equal(moneyMath({ rate: null }).ok, false);
  assert.equal(moneyMath({ rate: 0 }).ok, false);
});

test('fit rule', () => {
  assert.equal(ruleVerdict({ rate: 3000, rooms: 20 }), 'High');
  assert.equal(ruleVerdict({ rate: 9000, rooms: 4 }), 'High');
  assert.equal(ruleVerdict({ rate: 1500, rooms: 6 }), 'Low');
  assert.equal(ruleVerdict({ rate: 1500, rooms: 6, banquet: true }), 'High');
});

test('message checks', () => {
  const good = 'Hi Ravi,\n\nI am Harshita from Foveal Media. Your lawns stand out.\n\nExplore our work: https://thefovealmedia.com\n\nWarm regards,\nHarshita';
  assert.equal(checkMessage(good).ok, true);
  assert.equal(checkMessage(good + ' Our funnel improves ROI.').ok, false);
  assert.equal(checkMessage(good.replace('Ravi', '[Owner/GM Name]')).ok, false);
  assert.equal(checkMessage(good + ' word'.repeat(140)).ok, false);
});

test('WhatsApp numbers', () => {
  assert.equal(toWhatsAppNumber('98765 43210'), '919876543210');
  assert.equal(toWhatsAppNumber('+91-98765-43210'), '919876543210');
  assert.equal(toWhatsAppNumber('09876543210'), '919876543210');
  assert.equal(toWhatsAppNumber('0542 2501234'), null); // landline
});

test('WhatsApp link problems (we.me typo, missing +91)', () => {
  const p = checkWhatsappLinks(['https://we.me/919876543210', 'https://wa.me/9876543210', 'https://wa.me/919876543210']);
  assert.ok(p.some((x) => /we\.me/.test(x)));
  assert.ok(p.some((x) => /country code/.test(x)));
  assert.equal(p.length, 2);
});

test('JSON extraction from AI text', () => {
  assert.deepEqual(extractJson('Here:\n```json\n{"a":1}\n```'), { a: 1 });
  assert.deepEqual(extractJson('{"message":"hi"}'), { message: 'hi' });
  assert.equal(extractJson('no json'), null);
});

test('schema is valid JSON with strict objects', () => {
  const s = JSON.parse(fs.readFileSync(new URL('../prompts/report.schema.json', import.meta.url)));
  const walk = (o) => {
    if (o && typeof o === 'object') {
      if (o.type === 'object' || (Array.isArray(o.type) && o.type.includes('object'))) {
        assert.equal(o.additionalProperties, false);
        assert.deepEqual([...o.required].sort(), Object.keys(o.properties).sort());
      }
      Object.values(o).forEach(walk);
    }
  };
  walk(s);
});
