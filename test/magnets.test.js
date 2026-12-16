// Free-guide follow-ups: intake, day 2/5/10 by role, consent, taps (even with bot replies off), owner alerts.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

process.env.STORE = 'memory';
process.env.PROVIDER = 'sim';
process.env.ENABLE_CRON = 'false';
process.env.PORT = '0';
process.env.MAGNET_KEY = 'test-magnet-key';
process.env.OWNER_PHONES = '9445775305';

const { connect, db } = await import('../src/store.js');
const { createApp } = await import('../src/app.js');
const sim = await import('../src/providers/sim.js');
const mag = await import('../src/magnets.js');

let server, base;
before(async () => {
  await connect();
  server = createApp().listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

const post = (body, key = 'test-magnet-key') => fetch(`${base}/internal/magnet-lead`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-internal-key': key }, body: JSON.stringify(body) });
const day = (d, h = 11) => Date.UTC(2027, 0, d, h - 5, 30); // IST h:00 on Jan d, 2027
const OWNER = '919445775305';

test('role groups', () => {
  assert.equal(mag.groupFor('Coaching centre', 'map'), 'centre');
  assert.equal(mag.groupFor('anything', 'coach'), 'centre');
  assert.equal(mag.groupFor('Tutor or teacher', 'map'), 'tutor');
  assert.equal(mag.groupFor('School', 'map'), 'school');
  assert.equal(mag.groupFor('College', 'map'), 'campus');
  assert.equal(mag.groupFor('EdTech founder or investor', 'map'), 'other');
});

test('intake needs the key and a valid number', async () => {
  assert.equal((await post({ phone: '9876543210', name: 'X' }, 'wrong')).status, 401);
  assert.equal((await post({ phone: '123', name: 'X' })).status, 400);
});

test('day 2, 5 and 10 by role, only with consent, only in the daytime', async () => {
  let r = await post({ name: 'Ravi Kumar', phone: '9876500001', role: 'Tutor or teacher', gift: 'map', consent: true });
  assert.equal(r.status, 200);
  await post({ name: 'No Consent', phone: '9876500002', role: 'College', gift: 'map', consent: false });
  await db.magnetLeads.updateOne({ phone: '919876500001' }, { $set: { createdAt: new Date(day(1)) } });
  await db.magnetLeads.updateOne({ phone: '919876500002' }, { $set: { createdAt: new Date(day(1)) } });
  assert.equal(await mag.followUpTick(day(2)), 0, 'day 1 after: too early');
  assert.equal(await mag.followUpTick(day(3, 21)), 0, 'night');
  assert.equal(await mag.followUpTick(day(3)), 1, 'day 2: only the consenting lead');
  let m = sim.messages('yneet', '919876500001').at(-1);
  assert.equal(m.name, 'mag_d2_tutor');
  assert.deepEqual(m.params, ['Ravi']);
  assert.deepEqual(m.buttons, ['mag:yes', 'mag:no', 'mag:stop']);
  assert.equal(m.direct, true);
  assert.equal(await mag.followUpTick(day(3)), 0, 'once');
  assert.equal(await mag.followUpTick(day(6)), 1);
  m = sim.messages('yneet', '919876500001').at(-1);
  assert.equal(m.name, 'mag_d5');
  assert.deepEqual(m.params, ['Ravi', 'ClassCoach for your classes']);
  assert.equal(await mag.followUpTick(day(11)), 1);
  assert.equal(sim.messages('yneet', '919876500001').at(-1).name, 'mag_d10');
  assert.equal(await mag.followUpTick(day(20)), 0, 'series over');
  assert.equal(sim.messages('yneet', '919876500002').length, 0, 'no consent, no messages');
});

test('checklist pilot request alerts the owner at once; Yes tap alerts and stops the series', async () => {
  await post({ name: 'Sri Academy Owner', phone: '9876500003', role: 'coaching', gift: 'coach', organisation: 'Sri Academy', students: '51-150', pilot: true, consent: true });
  const lead = await db.magnetLeads.findOne({ phone: '919876500003' });
  assert.equal(lead.group, 'centre');
  assert.equal(lead.pilot, true);
  // owner alerts are logged by leads.alertOwner; with no template set and no 24h window nothing is sent, so check the log
  const ev = await db.events.find({ type: 'owner_alert' });
  assert.ok(ev.some((e) => /Enquiry-desk pilot request: Sri Academy Owner \(Sri Academy\), 51-150 students/.test(e.data.text)));
  await db.magnetLeads.updateOne({ phone: '919876500003' }, { $set: { createdAt: new Date(day(1)) } });
  assert.equal(await mag.followUpTick(day(3)), 1);
  assert.equal(sim.messages('yneet', '919876500003').at(-1).name, 'mag_d2_centre');
  // Tap Yes through the real webhook while bot replies are OFF
  await db.kv.updateOne({ key: 'botReplies' }, { $set: { value: 'off' } }, { upsert: true });
  const body = { entry: [{ changes: [{ value: { metadata: { phone_number_id: 'SHARED' }, messages: [{ id: 'tap1', from: '919876500003', type: 'button', button: { text: 'Yes, tell me more', payload: 'mag:yes' } }] } }] }] };
  await fetch(`${base}/webhooks/whatsapp`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  await new Promise((r) => setTimeout(r, 200));
  assert.equal((await db.magnetLeads.findOne({ phone: '919876500003' })).status, 'hot');
  const alerts = await db.events.find({ type: 'owner_alert' });
  assert.ok(alerts.some((e) => /Hot lead: Sri Academy Owner \(Sri Academy\).*Coaching Centre AI Team checklist/.test(e.data.text)));
  assert.equal(sim.messages('yneet', '919876500003').length, 1, 'no auto-reply to the tap');
  assert.equal(await mag.followUpTick(day(6)), 0, 'no more follow-ups after Yes');
  await db.kv.updateOne({ key: 'botReplies' }, { $set: { value: 'on' } }, { upsert: true });
});

test('Stop ends the series; a second download does not restart it', async () => {
  await post({ name: 'Meena', phone: '9876500004', role: 'School', gift: 'map', consent: true });
  await db.magnetLeads.updateOne({ phone: '919876500004' }, { $set: { createdAt: new Date(day(1)) } });
  assert.equal(await mag.followUpTick(day(3)), 1);
  assert.equal(sim.messages('yneet', '919876500004').at(-1).name, 'mag_d2_school');
  await mag.intercept({ from: '919876500004', replyId: 'mag:stop' });
  await post({ name: 'Meena', phone: '9876500004', role: 'School', gift: 'coach', consent: true });
  assert.equal(await mag.followUpTick(day(9)), 0);
  const l = await db.magnetLeads.findOne({ phone: '919876500004' });
  assert.equal(l.optedOut, true);
  assert.deepEqual(l.gifts, ['map', 'coach']);
});
