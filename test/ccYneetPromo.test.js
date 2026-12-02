// Weekly "YNeet for your students" WhatsApp to ClassCoach teachers: rotation, once a week,
// template only when approved, free message inside the 24h window, opt-out, one message a day.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';

process.env.STORE = 'memory';
process.env.PROVIDER = 'sim';
process.env.ENABLE_CRON = 'false';

const { connect, db } = await import('../src/store.js');
const sim = await import('../src/providers/sim.js');
const cc = await import('../src/classcoachBridge.js');
const promo = await import('../src/ccYneetPromo.js');

const thu = Date.parse('2026-12-03T12:00:00Z'); // Thu 3 Dec 2026, 5:30 PM IST
let teachers = [];
before(async () => {
  await connect();
  cc.setImpl({ journeyCandidates: async () => teachers, lookup: async () => null, applyPlan: async () => null });
});

test('rotation: same item all week, next item next Thursday, wraps after 8 weeks', () => {
  assert.equal(promo.weekIndex(thu), 0);
  assert.equal(promo.itemFor(thu), promo.WEEKS[0]);
  assert.equal(promo.itemFor(thu + 6 * 86400e3), promo.WEEKS[0]);
  assert.equal(promo.itemFor(thu + 7 * 86400e3), promo.WEEKS[1]);
  assert.equal(promo.itemFor(thu + 8 * 7 * 86400e3), promo.WEEKS[0]);
  const m = promo.compose({ id: 7, name: 'Ravi Kumar' }, thu);
  assert.deepEqual(m.params.slice(0, 1), ['Ravi']);
  assert.match(m.params[2], /utm_campaign=t7$/);
  const partner = promo.compose({ id: 7, name: 'Ravi' }, thu + 4 * 7 * 86400e3);
  assert.match(partner.params[2], /classcoach\.in\/yneet$/);
});

test('sends once a week: 24h window gets a free message, others wait for the template; opt-out and busy days skipped', async () => {
  teachers = [
    { id: 1, name: 'Asha', phone: '9876500011' }, // inside 24h window
    { id: 2, name: 'Bala', phone: '9876500012' }, // outside window, template not approved
    { id: 3, name: 'Chitra', phone: '9876500013' }, // opted out
    { id: 4, name: 'Deepa', phone: '9876500014' }, // already got a journey message today
    { id: 5, name: 'NoPhone', phone: '' },
  ];
  await db.users.insertOne({ product: 'classcoach', phone: '919876500011', lastInboundAt: new Date(thu - 3600e3) });
  await db.users.insertOne({ product: 'classcoach', phone: '919876500013', optedOut: true, lastInboundAt: new Date(thu - 3600e3) });
  await db.kv.insertOne({ key: 'cc-journey-day:4:2026-12-03', at: new Date(thu) });
  const r = await promo.ccYneetPromo(thu);
  assert.equal(r.sent, 1);
  const a = sim.messages('classcoach', '919876500011');
  assert.equal(a.length, 1);
  assert.match(a[0].text || JSON.stringify(a[0]), /utm_campaign=t1/);
  assert.equal(sim.messages('classcoach', '919876500012').length, 0, 'waits for approved template');
  assert.equal(sim.messages('classcoach', '919876500013').length, 0, 'opted out');
  assert.equal(sim.messages('classcoach', '919876500014').length, 0, 'one message a day');
  const again = await promo.ccYneetPromo(thu + 3600e3);
  assert.equal(again.sent, 0, 'not twice in one week');
});
