// Weekly "YNeet for your students" WhatsApp to ClassCoach teachers — Thursday 5:30 PM IST.
// Same 13-week rotation as the Thursday email from classcoach.in (lib/yneetPromo.js there).
// Each teacher gets their own free YNeet practice link (sign-ups are credited to them).
// Inside the 24-hour window: a free message with a button. Outside it: the template
// cc_yneet_weekly, which this module submits to Meta itself and only uses once APPROVED.
// STOP (handled by the bot) opts a teacher out; at most one per teacher per week, and
// none on a day the ClassCoach journey already messaged them.
import { config } from './config.js';
import { db } from './store.js';
import { send, isOwnNumber } from './providers/index.js';
import { within24h } from './engine.js';
import * as cc from './classcoachBridge.js';
import { DAY } from './util.js';

const HOUR = 60 * 60 * 1000;
const first = (name) => String(name || '').trim().split(/\s+/)[0] || 'there';
const waPhone = (p) => { const d = String(p || '').replace(/\D/g, '').slice(-10); return /^[6-9]\d{9}$/.test(d) ? '91' + d : null; };
const istDay = (t) => new Date(t + 5.5 * HOUR).toISOString().slice(0, 10);

export const TEMPLATE = {
  name: 'cc_yneet_weekly',
  language: 'en',
  category: 'MARKETING',
  components: [
    {
      type: 'BODY',
      text: "Hi {{1}}, this week's YNeet update for your NEET students: {{2}}\n\nYour link (sign-ups are credited to you): {{3}}\n\nReply STOP to stop these messages.",
      example: { body_text: [['Ravi', 'a free All-India NEET Mock every Sunday with All-India rank.', 'https://www.yneet.in/?utm_source=classcoach&utm_campaign=t7']] },
    },
  ],
};

// Keep in step with classcoach.in lib/yneetPromo.js (same order, same topics). Links go through
// the YNeet backend's /api/go/<topic> (clicks counted, sign-ups credited to the teacher).
export const WEEKS = [
  { topic: 'home', line: 'free daily NEET practice at home, 70,000+ questions, previous-year papers and full mocks, 7 days free.' },
  { topic: 'books', line: 'chapter-wise NEET PYQ books with solutions for your students, ₹199 per subject or ₹499 for all three.' },
  { topic: 'home', line: 'a free All-India NEET Mock every Sunday with All-India rank. A ready weekly test for your batch.' },
  { topic: 'predictor', line: 'a free NEET College Predictor for All-India quota and 10 state quotas. Share it with students and parents.' },
  { topic: 'partner', line: 'earn 20% of the first payment and 10% on renewals as a YNeet partner, right from your ClassCoach account.' },
  { topic: 'widgets', line: 'free NEET widgets for your school or institute website (copy-paste code or our free WordPress plugin).' },
  { topic: 'home', line: "parents now get a free weekly WhatsApp report of their child's study days, scores and weak chapters." },
  { topic: 'compare', line: 'Compare Colleges shows medical colleges side by side, free. Useful for students and parents during counselling.' },
  { topic: 'home', line: 'YNeet is completely free for Class 6–8: chapter tests, daily science puzzles and a weekly Brain Teaser.' },
  { topic: 'registration', line: 'a free step-by-step NEET registration guide with a photo and signature resizer. Share it with your students.' },
  { topic: 'weightage', line: 'a free NEET chapter-wise weightage map with a study plan, so students study the chapters that score most.' },
  { topic: 'career', line: 'the ClassCoach career test for Class 10 and 12: aptitude and interests, with a stream and career report in 9 languages.' },
  { topic: 'partner', line: 'YNeet logins for your whole batch from ₹1,200 per student per year, with a free pilot: 2 Sunday All-India mocks for up to 30 students.' },
];
const GO = () => (process.env.YNEET_GO_URL || 'https://raiseacademy-production.up.railway.app/api/go').replace(/\/$/, '');
const EPOCH = Date.UTC(2026, 11, 3); // Thursday 3 Dec 2026 = week 0 (same as the email)
export const weekIndex = (now = Date.now()) => Math.floor((now + 5.5 * HOUR - EPOCH) / (7 * DAY));
export const itemFor = (now = Date.now()) => WEEKS[((weekIndex(now) % WEEKS.length) + WEEKS.length) % WEEKS.length];

export function compose(t, now = Date.now()) {
  const item = itemFor(now);
  const link = `${GO()}/${item.topic}?s=tw&r=t${t.id}`;
  const n = first(t.name);
  return {
    text: `Hi ${n}, this week's YNeet update for your NEET students: ${item.line}\n\nYour link (sign-ups are credited to you):\n${link}\n\nReply STOP to stop these messages.`,
    url: link, label: 'Open link',
    params: [n, item.line, link],
  };
}

// ---- template: submit once, then use only when APPROVED ----
const graph = async (path, opts = {}) => {
  const res = await fetch(`${config.wa.apiBase}/${path}`, { ...opts, headers: { Authorization: `Bearer ${config.wa.token}`, 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(20000) });
  const j = await res.json().catch(() => ({}));
  if (!res.ok || j.error) throw new Error(j.error?.error_user_msg || j.error?.message || String(res.status));
  return j;
};
let status = { at: 0, value: 'unknown' };
export async function templateStatus(force = false) {
  if (!force && Date.now() - status.at < 30 * 60e3) return status.value;
  if (config.provider !== 'meta' || !config.wa.token || !config.wa.wabaId) return 'not-configured';
  const j = await graph(`${config.wa.wabaId}/message_templates?name=${TEMPLATE.name}&fields=name,status,language,rejected_reason`);
  const hit = (j.data || []).find((x) => x.name === TEMPLATE.name && x.language === TEMPLATE.language);
  status = { at: Date.now(), value: hit ? hit.status : 'missing' };
  return status.value;
}
export async function ensureTemplate() {
  let s = await templateStatus(true);
  if (s === 'missing') {
    const r = await graph(`${config.wa.wabaId}/message_templates`, { method: 'POST', body: JSON.stringify(TEMPLATE) });
    s = r.status || 'PENDING';
    status = { at: Date.now(), value: s };
  }
  console.log(`[cc-yneet-promo] template ${TEMPLATE.name}: ${s}`);
  return s;
}

// Cost control: the paid template goes out only every CC_PROMO_EVERY_WEEKS weeks (default 2) and
// only to teachers active on classcoach.in in the last CC_PROMO_ACTIVE_DAYS days (default 7).
// Teachers inside the free 24h window still get it every week.
const EVERY = () => Math.max(1, Number(process.env.CC_PROMO_EVERY_WEEKS) || 2);
const ACTIVE_DAYS = () => Math.max(1, Number(process.env.CC_PROMO_ACTIVE_DAYS) || 7);
const lastActive = (t) => { const s = t.lastActiveAt || t.createdAt; if (!s) return 0; const v = new Date(/Z$|[+-]\d\d:?\d\d$/.test(String(s)) ? s : String(s).replace(' ', 'T') + 'Z').getTime(); return Number.isFinite(v) ? v : 0; };

export async function ccYneetPromo(now = Date.now()) {
  if (!cc.enabled()) return { sent: 0 };
  const week = weekIndex(now), today = istDay(now);
  const paidWeek = week % EVERY() === 0;
  const approved = paidWeek && (await templateStatus().catch(() => 'unknown')) === 'APPROVED';
  let sent = 0, skipped = 0;
  for (const t of await cc.journeyCandidates()) {
    const phone = waPhone(t.phone);
    if (!phone || isOwnNumber(phone)) continue;
    const key = `cc-yneet-promo:${t.id}:${week}`;
    if (await db.kv.findOne({ key })) continue;
    if (await db.kv.findOne({ key: `cc-journey-day:${t.id}:${today}` })) { skipped++; continue; } // one message a day
    const u = await db.users.findOne({ product: 'classcoach', phone });
    if (u?.optedOut) continue;
    const m = compose(t, now);
    let res;
    try {
      if (u && within24h(u)) res = await send('classcoach', phone, { type: 'link', text: m.text, url: m.url, label: m.label, promo: now });
      else if (approved && now - lastActive(t) <= ACTIVE_DAYS() * DAY) res = await send('classcoach', phone, { type: 'template', name: TEMPLATE.name, params: m.params, direct: true, promo: now });
      else { skipped++; continue; }
    } catch (e) { res = { ok: false, status: 'error', body: e.message }; }
    if (res && res.ok === false) { console.warn('[cc-yneet-promo] send failed', phone, res.status, String(res.body || '').slice(0, 200)); skipped++; continue; }
    await db.kv.insertOne({ key, at: new Date(now) });
    await db.events.insertOne({ product: 'classcoach', phone, type: 'cc_yneet_promo', week, at: new Date(now) });
    sent++;
    await new Promise((r) => setTimeout(r, 250));
  }
  console.log(`[cc-yneet-promo] week ${week}: sent ${sent}, skipped ${skipped}${approved ? '' : paidWeek ? ' (template not approved yet: only teachers inside the 24h window)' : ' (free week: only teachers inside the 24h window)'}`);
  return { sent, skipped };
}
