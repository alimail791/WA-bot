// Enquiry Desk: full parent conversations, owner alerts, reminders, follow-ups and the owner page.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

process.env.STORE = 'memory';
process.env.PROVIDER = 'sim';
process.env.ENABLE_CRON = 'false';
process.env.PORT = '0';

const { connect, db } = await import('../src/store.js');
const { createApp } = await import('../src/app.js');
const sim = await import('../src/providers/sim.js');
const desk = await import('../src/desk.js');
const { config } = await import('../src/config.js');

let server, base;
before(async () => {
  await connect();
  await desk.seedDemoCentre();
  server = createApp().listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
  config.baseUrl = base;
});
after(() => server.close());

const seen = {};
function fresh(phone) {
  const all = sim.messages('desk', phone);
  const out = all.slice(seen[phone] || 0);
  seen[phone] = all.length;
  return out;
}
async function say(phone, text, replyId = '', name = '') {
  await desk.handleInbound({ from: phone, text, replyId, name });
  return fresh(phone);
}
const OWNER = '919000000001';

test('slot parsing and upcoming slots', () => {
  const s = desk.parseSlots('Mon-Sat 17:00, Sun 10:00 11:30');
  assert.deepEqual(s[0].days, [1, 2, 3, 4, 5, 6]);
  assert.deepEqual(s[1], { days: [0], times: ['10:00', '11:30'] });
  assert.equal(desk.parseSlots('Fri-Mon 9:00')[0].days.join(','), '5,6,0,1');
  const up = desk.upcomingSlots({ demoSlots: s });
  assert.ok(up.length >= 5 && up.length <= 9);
  assert.ok(up.every((d) => +d > Date.now() + 3 * 3600e3));
});

test('unknown parent without a code is asked for the centre link', async () => {
  const r = await say('919811111111', 'hello');
  assert.match(r[0].text, /coaching centre's WhatsApp link/);
  assert.match(r[0].text, /வணக்கம்/);
});

test('English parent: language, class, course, fees, demo booking, owner alert', async () => {
  const p = '919822222222';
  let r = await say(p, 'Hi DEMO', '', 'Priya');
  assert.equal(r[0].type, 'buttons');
  assert.match(r[0].text, /Welcome to Demo Academy/);
  r = await say(p, 'English', 'desk:lang:en');
  assert.equal(r[0].type, 'list');
  r = await say(p, 'Class 12', 'desk:cls:3');
  assert.match(r[0].text, /Which course/);
  r = await say(p, 'NEET', 'desk:course:0');
  assert.match(r[0].text, /What would you like to know about Demo Academy/);
  r = await say(p, 'fees please');
  assert.match(r[0].text, /Rs 60,000/);
  assert.match(r[1].text, /Anything else/);
  r = await say(p, 'Book a free demo class', 'desk:demo');
  assert.equal(r[0].type, 'list');
  const firstSlot = r[0].sections[0].rows[0];
  r = await say(p, firstSlot.title, 'desk:slot:0');
  assert.match(r[0].text, /Booked! Your free demo class at Demo Academy/);
  assert.match(r[0].text, /Main Road, Avadi/);
  const enq = await db.deskEnquiries.findOne({ centreCode: 'DEMO', phone: p });
  assert.equal(enq.status, 'demo_booked');
  assert.equal(enq.cls, 'Class 12');
  assert.equal(enq.course, 'NEET');
  const alert = sim.messages('desk', OWNER).at(-1);
  assert.equal(alert.type, 'template');
  assert.equal(alert.name, 'desk_owner_alert');
  assert.equal(alert.direct, true);
  assert.match(alert.params[1], /Priya \(\+919822222222\)/);
  assert.match(alert.params[3], /Booked a demo class/);
});

test('Tamil parent: question goes to the owner, later messages are passed on', async () => {
  const p = '919833333333';
  await say(p, 'demo');
  await say(p, 'x', 'desk:lang:ta');
  fresh(p);
  let r = await say(p, 'hi demo'); // code again restarts at class (language kept)
  assert.equal(r[0].type, 'list');
  assert.match(r[0].text, /வகுப்பில்/);
  await say(p, '', 'desk:cls:1');
  r = await say(p, '', 'desk:course:2');
  assert.match(r[0].text, /பற்றி என்ன/);
  r = await say(p, '', 'desk:talk');
  assert.match(r[0].text, /கேள்வியை டைப்/);
  r = await say(p, 'Do you have a transport facility?');
  assert.match(r[0].text, /அனுப்பியுள்ளோம்/);
  let alert = sim.messages('desk', OWNER).at(-1);
  assert.match(alert.params[3], /transport facility/);
  r = await say(p, 'And hostel?');
  alert = sim.messages('desk', OWNER).at(-1);
  assert.match(alert.params[3], /hostel/);
  r = await say(p, 'menu');
  assert.equal(r[0].type, 'list');
  const enq = await db.deskEnquiries.findOne({ centreCode: 'DEMO', phone: p });
  assert.equal(enq.status, 'handoff');
  assert.equal(enq.lang, 'ta');
});

test('keywords in typed text answer directly', async () => {
  const p = '919844444444';
  await say(p, 'Hi DEMO');
  await say(p, '', 'desk:lang:en');
  await say(p, '', 'desk:cls:4');
  await say(p, '', 'desk:course:0');
  let r = await say(p, 'where is the centre?');
  assert.match(r[0].text, /Avadi/);
  r = await say(p, 'what are the batch timings');
  assert.match(r[0].text, /Evening/);
  r = await say(p, 'blah blah');
  assert.match(r[0].text, /Talk to the centre/);
});

test('reminder the evening before, follow-ups after the demo, YES reply alerts the owner', async () => {
  const p = '919822222222';
  const enq = await db.deskEnquiries.findOne({ centreCode: 'DEMO', phone: p });
  // Pretend the demo is tomorrow 5 PM IST and it's 6 PM IST today, parent last wrote 2 days ago (template needed)
  const demoAt = new Date(Date.UTC(2027, 0, 12, 11, 30)); // 12 Jan 2027, 5 PM IST
  const evening = Date.UTC(2027, 0, 11, 12, 30); // 11 Jan, 6 PM IST
  await db.deskEnquiries.updateOne({ _id: enq._id }, { $set: { demoAt, remindedAt: null, lastInboundAt: new Date(evening - 2 * 86400e3) } });
  assert.equal(await desk.remindDemos(evening), 1);
  let m = sim.messages('desk', p).at(-1);
  assert.equal(m.name, 'desk_demo_reminder');
  assert.equal(m.params[1], 'Tue 12 Jan, 5 PM');
  assert.equal(await desk.remindDemos(evening), 0, 'only once');
  // Day after the demo, 11 AM IST: first follow-up
  const day1 = Date.UTC(2027, 0, 13, 5, 30);
  assert.equal(await desk.followUps(day1), 1);
  m = sim.messages('desk', p).at(-1);
  assert.equal(m.name, 'desk_followup_1');
  assert.deepEqual(m.buttons, ['desk:yes', 'desk:no', 'Stop promotions']);
  assert.equal(await desk.followUps(day1), 0, 'day 3 not yet');
  assert.equal(await desk.followUps(Date.UTC(2027, 0, 15, 5, 30)), 1);
  assert.equal(sim.messages('desk', p).at(-1).name, 'desk_followup_3');
  // Night: nothing goes out
  assert.equal(await desk.followUps(Date.UTC(2027, 0, 19, 17, 30)), 0);
  fresh(p);
  const r = await say(p, 'Yes, I want to join', 'desk:yes');
  assert.match(r[0].text, /told Demo Academy you'd like to join/);
  assert.match(sim.messages('desk', OWNER).at(-1).params[3], /wants to join/);
  assert.equal(await desk.followUps(Date.UTC(2027, 0, 19, 5, 30)), 0, 'no more follow-ups after YES');
});

test('STOP tap stops follow-ups', async () => {
  const p = '919855555555';
  await say(p, 'Hi DEMO');
  await db.deskEnquiries.updateOne({ centreCode: 'DEMO', phone: p }, { $set: { status: 'demo_booked', demoAt: new Date(Date.UTC(2027, 1, 1, 11, 30)), followStep: 0, lang: 'en' } });
  const r = await say(p, 'Stop promotions', 'Stop promotions');
  assert.match(r[0].text, /won't get any more messages/);
  assert.equal(await desk.followUps(Date.UTC(2027, 1, 2, 5, 30)), 0);
});

test('desk switch off: messages are read but nobody gets a reply', async () => {
  await db.kv.updateOne({ key: 'deskReplies' }, { $set: { value: 'off' } }, { upsert: true });
  const r = await say('919866666666', 'Hi DEMO');
  assert.equal(r.length, 0);
  await db.kv.updateOne({ key: 'deskReplies' }, { $set: { value: 'on' } }, { upsert: true });
});

test('weekly report goes to each owner with the owner page link', async () => {
  assert.equal(await desk.weeklyReports(), 1);
  const m = sim.messages('desk', OWNER).at(-1);
  assert.equal(m.name, 'desk_weekly_report');
  assert.match(m.params[5], /\/desk\/o\//);
});

test('owner page shows enquiries, saves info and marks a parent as joined', async () => {
  const c = await db.deskCentres.findOne({ code: 'DEMO' });
  let res = await fetch(`${base}/desk/o/${c.ownerToken}`);
  let html = await res.text();
  assert.equal(res.status, 200);
  assert.match(html, /Demo Academy/);
  assert.match(html, /919822222222/);
  assert.equal((await fetch(`${base}/desk/o/wrong-token`)).status, 404);
  res = await fetch(`${base}/desk/o/${c.ownerToken}/centre`, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ name: 'Demo Academy', ownerPhone: '9000000001', fees: 'New fees: Rs 50,000', batches: 'x', address: 'y', courses: 'NEET', demoSlots: 'Sat 10:00' }) });
  assert.equal(res.status, 302);
  const saved = await db.deskCentres.findOne({ code: 'DEMO' });
  assert.equal(saved.fees, 'New fees: Rs 50,000');
  assert.deepEqual(saved.demoSlots, [{ days: [6], times: ['10:00'] }]);
  assert.equal(saved.ownerToken, c.ownerToken);
  await fetch(`${base}/desk/o/${c.ownerToken}/mark`, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ phone: '919822222222', status: 'joined' }) });
  assert.equal((await db.deskEnquiries.findOne({ centreCode: 'DEMO', phone: '919822222222' })).status, 'joined');
});

test('admin page needs the admin key and can add a centre', async () => {
  assert.notEqual((await fetch(`${base}/desk/admin`, { redirect: 'manual' })).status, 200);
  const key = config.adminKey;
  const res = await fetch(`${base}/desk/admin/centre?key=${key}`, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ code: 'sri acad', name: 'Sri Academy', ownerPhone: '9876500000', courses: 'NEET', demoSlots: 'Mon-Fri 17:00' }) });
  assert.equal(res.status, 302);
  assert.ok(await db.deskCentres.findOne({ code: 'SRIACAD' }));
  const page = await (await fetch(`${base}/desk/admin?key=${key}`)).text();
  assert.match(page, /Sri Academy/);
  assert.match(page, /not connected yet/);
});

test('desk messages never reach the YNeet bot, and the YNeet switch does not silence the desk', async () => {
  config.wa.deskNumberId = 'DESKID';
  await db.kv.updateOne({ key: 'botReplies' }, { $set: { value: 'off' } }, { upsert: true });
  const body = { entry: [{ changes: [{ value: { metadata: { phone_number_id: 'DESKID' }, contacts: [{ wa_id: '919877777777', profile: { name: 'Ravi' } }], messages: [{ id: 'm1', from: '919877777777', type: 'text', text: { body: 'Hi DEMO' } }] } }] }] };
  await fetch(`${base}/webhooks/whatsapp`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  await new Promise((r) => setTimeout(r, 200));
  assert.match(sim.messages('desk', '919877777777')[0].text, /Welcome to Demo Academy/);
  assert.equal(await db.users.findOne({ phone: '919877777777' }), null, 'no YNeet/TestMandi/ClassCoach user created');
  config.wa.deskNumberId = '';
  await db.kv.updateOne({ key: 'botReplies' }, { $set: { value: 'on' } }, { upsert: true });
});

test('reminder timing: not the morning before, yes from 6 PM, yes on the same day', async () => {
  const p = '919888888888';
  await say(p, 'Hi DEMO');
  const demoAt = new Date(Date.UTC(2027, 2, 10, 4, 30)); // 10 Mar 2027, 10 AM IST
  await db.deskEnquiries.updateOne({ centreCode: 'DEMO', phone: p }, { $set: { status: 'demo_booked', demoAt, remindedAt: null, lang: 'en' } });
  assert.equal(await desk.remindDemos(Date.UTC(2027, 2, 9, 5, 30)), 0, '11 AM the day before: too early');
  assert.equal(await desk.remindDemos(Date.UTC(2027, 2, 9, 13, 0)), 1, '6:30 PM the day before');
  await db.deskEnquiries.updateOne({ centreCode: 'DEMO', phone: p }, { $set: { demoAt: new Date(Date.UTC(2027, 2, 11, 12, 30)), remindedAt: null } }); // 11 Mar 6 PM IST
  assert.equal(await desk.remindDemos(Date.UTC(2027, 2, 11, 5, 30)), 1, 'same day, 11 AM');
});
