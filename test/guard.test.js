// Safety limits from src/guard.js: promo cap, failed-send warning, retry check, STOP for parents and trial reminders.
import { test, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

process.env.STORE = 'memory';
process.env.PROVIDER = 'sim';
process.env.ENABLE_CRON = 'false';
process.env.TEMPLATE_PARENT_REPORT = 'parent_report_test';
process.env.TEMPLATE_TRIAL_ENDING = 'cc_trial_test';

const { connect, db } = await import('../src/store.js');
const sim = await import('../src/providers/sim.js');
const { send } = await import('../src/providers/index.js');
const guard = await import('../src/guard.js');
const { weeklyParentReports, trialEndingReminders } = await import('../src/nudges.js');

const HOUR = 3600e3, DAY = 24 * HOUR;
before(async () => { await connect(); });
beforeEach(async () => { sim.clear(); await db.kv.deleteMany({}); await db.users.deleteMany({}); delete process.env.PROMO_DAILY_CAP; });

test('promotional messages stop at 2 per person per day, across products; replies are never capped', async () => {
  const now = Date.parse('2026-12-16T06:00:00Z');
  const p = '919800000001';
  assert.equal((await send('yneet', p, { type: 'text', text: 'a', promo: now })).ok, true);
  assert.equal((await send('classcoach', p, { type: 'text', text: 'b', promo: now })).ok, true);
  const third = await send('testmandi', p, { type: 'text', text: 'c', promo: now });
  assert.equal(third.ok, false);
  assert.equal(third.skipped, 'daily-cap');
  assert.equal((await send('yneet', p, { type: 'text', text: 'reply' })).ok, true, 'normal replies still go');
  assert.equal((await send('yneet', p, { type: 'text', text: 'next day', promo: now + DAY })).ok, true, 'cap resets the next day');
  assert.equal(sim.messages('testmandi', p).length, 0);
  assert.equal((await guard.failureStatus()).n, 0, 'held-back messages are not counted as failures');
});

test('PROMO_DAILY_CAP changes the limit', async () => {
  process.env.PROMO_DAILY_CAP = '1';
  const now = Date.now();
  assert.equal((await send('yneet', '919800000002', { type: 'text', text: 'a', promo: now })).ok, true);
  assert.equal((await send('yneet', '919800000002', { type: 'text', text: 'b', promo: now })).ok, false);
});

test('failed sends raise the admin warning; a token error raises it at once', async () => {
  const now = Date.now();
  for (let i = 0; i < 19; i++) await guard.noteFailure('yneet', '919800000003', { status: 400, body: 'bad number' }, now);
  assert.equal((await guard.failureStatus(now)).alert, false);
  await guard.noteFailure('yneet', '919800000003', { status: 400, body: 'bad number' }, now);
  const s = await guard.failureStatus(now);
  assert.equal(s.n, 20);
  assert.equal(s.alert, true);
  await db.kv.deleteMany({});
  await guard.noteFailure('yneet', '919800000003', { status: 401, body: '{"error":{"code":190}}' }, now);
  assert.equal((await guard.failureStatus(now)).alert, true);
  assert.equal((await guard.failureStatus(now + 3 * HOUR)).n, 0, 'old failures drop off');
});

test('a WhatsApp message id is handled once, even after a restart', async () => {
  assert.equal(await guard.firstTime('wamid.A'), true);
  assert.equal(await guard.firstTime('wamid.A'), false);
  assert.ok(await db.kv.findOne({ key: 'wamid:wamid.A' }), 'stored in the database, not only in memory');
  assert.equal(await guard.firstTime(''), true);
});

test('parent report skips parents who sent STOP', async () => {
  await db.users.updateOne({ product: 'yneet', phone: '919800000010' }, { $set: { name: 'Asha', parentPhone: '919800000011' } }, { upsert: true });
  await db.users.updateOne({ product: 'yneet', phone: '919800000020' }, { $set: { name: 'Ravi', parentPhone: '919800000021' } }, { upsert: true });
  await db.users.updateOne({ product: 'yneet', phone: '919800000021' }, { $set: { optedOut: true } }, { upsert: true });
  assert.equal(await weeklyParentReports(), 1);
  assert.equal(sim.messages('yneet', '919800000011').length, 1);
  assert.equal(sim.messages('yneet', '919800000021').length, 0);
});

test('ClassCoach trial-ending reminder skips tutors who sent STOP', async () => {
  const ends = new Date(Date.now() + 1.5 * DAY);
  await db.users.updateOne({ product: 'classcoach', phone: '919800000030' }, { $set: { role: 'tutor', trialEndsAt: ends } }, { upsert: true });
  await db.users.updateOne({ product: 'classcoach', phone: '919800000031' }, { $set: { role: 'tutor', trialEndsAt: ends, optedOut: true } }, { upsert: true });
  await trialEndingReminders();
  assert.equal(sim.messages('classcoach', '919800000030').length, 1);
  assert.equal(sim.messages('classcoach', '919800000031').length, 0);
});
