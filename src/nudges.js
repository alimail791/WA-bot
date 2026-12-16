// Scheduled messages that bring people back. Free-form messages only go to people who messaged
// in the last 24 hours (WhatsApp rule). Outside that window, a Meta-approved template is used if configured.
import cron from 'node-cron';
import { db } from './store.js';
import { send } from './providers/index.js';
import { within24h } from './engine.js';
import { rupees } from './products.js';
import { istDate, DAY, HOUR } from './util.js';
import { trialTemplate } from './trialTemplates.js';

const T = (name) => process.env[name] || '';

// 1) Unfinished payments: one reminder 30–120 minutes after the link was sent
export async function nudgeAbandonedOrders(now = Date.now()) {
  const orders = await db.orders.find({ status: 'created', nudged: false, createdAt: { $lte: new Date(now - 30 * 60e3), $gte: new Date(now - 120 * 60e3) } });
  let sent = 0;
  for (const o of orders) {
    const u = await db.users.findOne({ product: o.product, phone: o.phone });
    await db.orders.updateOne({ _id: o._id }, { $set: { nudged: true } });
    const synced = await (await import('./payments.js')).syncOrder(o).catch(() => o);
    if (synced?.status === 'paid') continue;
    if (!u || u.optedOut || !within24h(u)) continue;
    const paid = await db.orders.count({ product: o.product, phone: o.phone, status: 'paid', createdAt: { $gte: o.createdAt } });
    if (paid) continue;
    await send(o.product, o.phone, { type: 'link', text: `Your ${o.title} is waiting 🙂\n${rupees(o.amount)} · pay with any UPI app and it unlocks instantly.\nQuestions? Just reply here.`, url: o.link, label: 'Finish payment' });
    sent++;
    // A person who tapped Pay but stopped is the warmest lead there is: tell the owner to call
    if (process.env.CALL_ALERTS !== 'off') {
      const { alertOwner } = await import('./leads.js');
      await alertOwner(`💸 Tapped Pay but didn't finish: ${o.title} · ${rupees(o.amount)}\n${u.name || 'Customer'}${u.classLevel ? ` · Class ${u.classLevel}` : ''} · +${o.phone}${u.lastScore ? `\nScore check: ${u.lastScore.score}/720` : ''}\nA 2-minute call usually closes this. Call: tel:+${o.phone}\nChat: https://wa.me/${o.phone}`, { phone: o.phone });
    }
  }
  return sent;
}

// 1b) Next-day reminder for unpaid orders (20–30 hours old). Inside the 24h window it's a free message;
// outside it uses the TEMPLATE_PAYMENT_REMINDER template (params: item title, amount) with a "Complete payment" button.
export async function nudgeUnpaidNextDay(now = Date.now()) {
  const orders = await db.orders.find({ status: 'created', nudged2: { $ne: true }, amount: { $gt: 0 }, createdAt: { $lte: new Date(now - 20 * HOUR), $gte: new Date(now - 30 * HOUR) } });
  let sent = 0;
  for (const o of orders) {
    await db.orders.updateOne({ _id: o._id }, { $set: { nudged2: true } });
    const u = await db.users.findOne({ product: o.product, phone: o.phone });
    if (!u || u.optedOut) continue;
    const paid = await db.orders.count({ product: o.product, phone: o.phone, status: 'paid', createdAt: { $gte: o.createdAt } });
    if (paid) continue;
    if (within24h(u)) await send(o.product, o.phone, { type: 'link', text: `Still want ${o.title}? 🙂
${rupees(o.amount)} · pay with any UPI app and it unlocks instantly.`, url: o.link, label: 'Complete payment' });
    else if (T('TEMPLATE_PAYMENT_REMINDER')) await send(o.product, o.phone, { type: 'template', name: T('TEMPLATE_PAYMENT_REMINDER'), params: [o.title, rupees(o.amount)], buttons: [`pay:${o._id}`], direct: true });
    else continue;
    sent++;
  }
  return sent;
}

// 1c) YNeet: one follow-up 2–4 hours after the free score check, for students who didn't buy.
// Free message inside the 24-hour window only; nothing is sent outside it.
export async function scoreCheckFollowup(now = Date.now()) {
  const users = await db.users.find({ product: 'yneet', 'lastScore.at': { $lte: new Date(now - 2 * HOUR), $gte: new Date(now - 4 * HOUR) }, scoreNudged: { $ne: true }, optedOut: { $ne: true } });
  let sent = 0;
  for (const u of users) {
    await db.users.updateOne({ _id: u._id }, { $set: { scoreNudged: true } });
    if (u.plan?.until && new Date(u.plan.until) > new Date(now)) continue;
    if (!within24h(u)) continue;
    const paid = await db.orders.count({ product: 'yneet', phone: u.phone, status: 'paid', amount: { $gt: 0 } });
    if (paid) continue;
    const { score, weak = [] } = u.lastScore;
    const first = weak[0] ? `"${weak[0]}"` : 'your weakest chapter';
    await send('yneet', u.phone, {
      type: 'buttons',
      text: `Your score check said ${score}/720. The quickest marks are in ${first}.\n\nStart your free 7-day trial and take a chapter test on it today, see every explanation, and re-check your score with a full mock this week.`,
      buttons: [{ id: 'y:buy:trial30d', title: '🎁 7 days free' }, { id: 'y:call', title: '📞 Talk to a mentor' }],
      promo: now,
    });
    sent++;
  }
  return sent;
}

// 2) YNeet daily quiz at 7 PM for students who asked for it
export async function dailyQuizReminder() {
  const today = istDate();
  const users = await db.users.find({ product: 'yneet', dailyOptIn: true, optedOut: { $ne: true } });
  let free = 0, tmpl = 0;
  for (const u of users) {
    if (u.streak?.last === today) continue;
    const streak = u.streak?.count && u.streak.last === istDate(new Date(Date.now() - DAY)) ? u.streak.count : 0;
    if (within24h(u)) {
      await send('yneet', u.phone, { type: 'buttons', text: streak ? `🔥 Don't break your ${streak}-day streak! Today's 3 questions are ready.` : '📝 Today\'s 3 NEET questions are ready. 60 seconds.', buttons: [{ id: 'y:quiz', title: 'Start quiz' }] });
      free++;
    } else if (T('TEMPLATE_DAILY_QUIZ')) {
      await send('yneet', u.phone, { type: 'template', name: T('TEMPLATE_DAILY_QUIZ'), params: [String(streak)] });
      tmpl++;
    }
  }
  return { free, tmpl };
}

// 3) YNeet weekly parent report (Sunday 6 PM). Needs an approved template because parents don't message first:
// yneet_parent_report from src/trialTemplates.js (or your own name in TEMPLATE_PARENT_REPORT).
// Skipped when the student or the parent has sent STOP.
export async function weeklyParentReports() {
  const tpl = await trialTemplate('parent');
  if (!tpl) return 0;
  const users = await db.users.find({ product: 'yneet', parentPhone: { $exists: true }, optedOut: { $ne: true } });
  let n = 0;
  for (const u of users) {
    if (await db.users.findOne({ phone: u.parentPhone, optedOut: true })) continue; // the parent said STOP
    const since = new Date(Date.now() - 7 * DAY);
    const mocks = await db.attempts.find({ product: 'yneet', phone: u.phone, at: { $gte: since } });
    const quizzes = await db.events.count({ product: 'yneet', phone: u.phone, type: 'quiz_done', at: { $gte: since } });
    const best = mocks.reduce((m, a) => Math.max(m, a.score720 || 0), 0);
    const weak = [...new Set(mocks.flatMap((a) => a.weak || []))].slice(0, 2).join(', ') || '-';
    await send('yneet', u.parentPhone, { type: 'template', direct: true, name: tpl, params: [u.name || 'Your child', String(quizzes), String(mocks.length), best ? `${best}/720` : '-', weak] });
    n++;
  }
  return n;
}

// 4) ClassCoach trial ending in 2 days
export async function trialEndingReminders() {
  const from = new Date(Date.now() + 1 * DAY), to = new Date(Date.now() + 2 * DAY);
  const tutors = await db.users.find({ product: 'classcoach', role: 'tutor', trialEndsAt: { $gte: from, $lte: to }, trialReminded: { $ne: true }, optedOut: { $ne: true } });
  for (const u of tutors) {
    if (u.plan?.until && new Date(u.plan.until) > new Date()) continue;
    await db.users.updateOne({ _id: u._id }, { $set: { trialReminded: true } });
    const c = await db.classes.findOne({ tutorPhone: u.phone });
    const size = c?.students.length || 0;
    const text = `⏳ Your ClassCoach free trial ends in 2 days.${size ? `\nYour class has ${size} students.` : ''}\nAfter that, students you have stay but new ones can't join. Plans start at ₹499 for 2 months, or ₹2,499 a year.`;
    if (within24h(u)) await send('classcoach', u.phone, { type: 'buttons', text, buttons: [{ id: 'cc:plans', title: '⭐ See plans' }] });
    else if (T('TEMPLATE_TRIAL_ENDING')) await send('classcoach', u.phone, { type: 'template', name: T('TEMPLATE_TRIAL_ENDING'), params: [String(size)] });
  }
}

export function startCron() {
  const tz = { timezone: 'Asia/Kolkata' };
  const safe = (name, fn) => async () => { try { await fn(); } catch (e) { console.error(`[cron] ${name} failed`, e); } };
  cron.schedule('*/10 * * * *', safe('abandoned', nudgeAbandonedOrders), tz);
  cron.schedule('7 * * * *', safe('unpaid-next-day', nudgeUnpaidNextDay), tz);
  cron.schedule('*/3 * * * *', safe('payment-sync', async () => (await import('./payments.js')).syncRecentOrders()), tz);
  cron.schedule('*/15 * * * *', safe('score-followup', scoreCheckFollowup), tz);
  cron.schedule('0 19 * * *', safe('daily-quiz', dailyQuizReminder), tz);
  cron.schedule('0 18 * * 0', safe('parent-report', weeklyParentReports), tz);
  cron.schedule('0 11 * * *', safe('trial-ending', trialEndingReminders), tz);
  cron.schedule('*/30 9-20 * * *', safe('classcoach-journey', async () => {
    const r = await (await import('./classcoachJourney.js')).classcoachJourney();
    if (r.sent || r.skipped) console.log('[cc-journey]', JSON.stringify(r));
  }), tz);
  cron.schedule('30 17 * * 4', safe('cc-yneet-promo', async () => (await import('./ccYneetPromo.js')).ccYneetPromo()), tz); // Thu 5:30 PM
  cron.schedule('30 17 * * 2', safe('cc-fly-promo', async () => (await import('./ccFlyPromo.js')).ccFlyPromo()), tz); // Tue 5:30 PM: FlyStudies
  cron.schedule('15 11 * * *', safe('yneet-trial-journey', async () => (await import('./yneetJourney.js')).yneetTrialJourney()), tz);
  cron.schedule('*/10 * * * *', safe('yneet-welcome', async () => (await import('./yneetLifecycle.js')).welcomeTick()), tz);
  cron.schedule('30 17 * * *', safe('yneet-lifecycle', async () => (await import('./yneetLifecycle.js')).lifecycleDaily()), tz);
  cron.schedule('*/10 * * * *', safe('vasulbook-welcome', async () => (await import('./vasulbookLifecycle.js')).welcomeTick()), tz);
  cron.schedule('45 17 * * *', safe('vasulbook-lifecycle', async () => (await import('./vasulbookLifecycle.js')).lifecycleDaily()), tz);
  cron.schedule('*/5 * * * *', safe('lead-campaign', async () => {
    const r = await (await import('./leads.js')).campaignTick();
    if (r && r.skipped !== 'outside hours' && r.skipped !== 'sunday') console.log('[campaign]', JSON.stringify(r));
  }), tz);
  cron.schedule('*/30 * * * *', safe('tm-lifecycle', async () => (await import('./tmLifecycle.js')).tmLifecycle()), tz);
  cron.schedule('17 * * * *', safe('lead-onboarding', async () => (await import('./leads.js')).onboardingTick()), tz);
  cron.schedule('3 9 * * *', safe('lead-summary', async () => (await import('./leads.js')).dailySummary()), tz);
  // Free-guide downloads (raiseacademy.in/map, /coach): day 2, 5, 10 follow-ups from the Raise number
  cron.schedule('20,50 * * * *', safe('magnet-followups', async () => (await import('./magnets.js')).followUpTick()), tz);
  // Enquiry Desk (its own number): demo reminders and follow-ups every 15 min, owner reports Monday 9 AM
  cron.schedule('*/15 * * * *', safe('desk-reminders', async () => (await import('./desk.js')).remindDemos()), tz);
  cron.schedule('5,35 * * * *', safe('desk-followups', async () => (await import('./desk.js')).followUps()), tz);
  cron.schedule('0 9 * * 1', safe('desk-weekly', async () => (await import('./desk.js')).weeklyReports()), tz);
  cron.schedule('* * * * *', safe('live-start', async () => (await import('./flows/testmandi.js')).notifyLiveStarts()), tz);
}
