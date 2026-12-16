// Weekly FlyStudies (study abroad) WhatsApp to ClassCoach teachers — TUESDAY 5:30 PM IST
// (Thursday is the YNeet one, src/ccYneetPromo.js). Same 8-week rotation as the Tuesday
// email from classcoach.in (lib/flystudiesPromo.js there).
// Inside the 24-hour window: a free message with a button. Outside it: the template
// cc_flystudies_weekly, which this module submits to Meta itself and only uses once APPROVED.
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
  name: 'cc_flystudies_weekly',
  language: 'en',
  category: 'MARKETING',
  components: [
    {
      type: 'BODY',
      text: "Hi {{1}}, from ClassCoach: {{2}}\n\nFlyStudies is our free study-abroad platform. Link: {{3}}\n\nReply STOP to stop these messages.",
      example: { body_text: [['Ravi', 'students asking about studying abroad? Share FlyStudies: courses, costs in rupees, SOP and visa checks.', 'https://raiseacademy-production.up.railway.app/api/go/fs_app?s=cw&r=t7']] },
    },
  ],
};

// Keep in step with classcoach.in lib/flystudiesPromo.js (same order, same topics). Lines ≤ 100 characters.
export const WEEKS = [
  { topic: 'fs_app', line: 'students asking about studying abroad? Share FlyStudies: courses, costs in rupees, SOP and visa.' },
  { topic: 'fs_consultant', line: 'guide students for overseas education? Get your own branded study-abroad platform, free trial.' },
  { topic: 'fs_cost', line: 'cheapest countries to study abroad, ranked by first-year cost in rupees. Handy to share.' },
  { topic: 'fs_sop', line: 'a free SOP checker for students applying abroad: finds copy-paste lines and missing parts.' },
  { topic: 'fs_compare', line: 'UK vs Canada vs Germany side by side: cost, course length, visa funds, work rights.' },
  { topic: 'fs_docs', line: 'the full study-abroad document checklist, and the name-mismatch mistake that delays visas.' },
  { topic: 'fs_timeline', line: 'a month-by-month study-abroad plan, from the English test to boarding the flight.' },
  { topic: 'fs_blog', line: 'a new study-abroad guide every week for students and parents: loans, scholarships, visas.' },
];
const GO = () => (process.env.YNEET_GO_URL || 'https://raiseacademy-production.up.railway.app/api/go').replace(/\/$/, '');
const EPOCH = Date.UTC(2026, 11, 8); // Tuesday 8 Dec 2026 = week 0 (same as the email)
export const weekIndex = (now = Date.now()) => Math.floor((now + 5.5 * HOUR - EPOCH) / (7 * DAY));
export const itemFor = (now = Date.now()) => WEEKS[((weekIndex(now) % WEEKS.length) + WEEKS.length) % WEEKS.length];

export function compose(t, now = Date.now()) {
  const item = itemFor(now);
  const link = `${GO()}/${item.topic}?s=cw&r=t${t.id}`;
  const n = first(t.name);
  return {
    text: `Hi ${n}, from ClassCoach: ${item.line}\n\nFlyStudies is our free study-abroad platform. Link:\n${link}\n\nReply STOP to stop these messages.`,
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
  console.log(`[cc-fly-promo] template ${TEMPLATE.name}: ${s}`);
  return s;
}

// Cost control: the paid template goes out only every CC_FLY_PROMO_EVERY_WEEKS weeks (default 2) and
// only to teachers active on classcoach.in in the last CC_FLY_PROMO_ACTIVE_DAYS days (default 7).
// Teachers inside the free 24h window still get it every week.
const EVERY = () => Math.max(1, Number(process.env.CC_FLY_PROMO_EVERY_WEEKS) || 2);
const ACTIVE_DAYS = () => Math.max(1, Number(process.env.CC_FLY_PROMO_ACTIVE_DAYS) || 7);
const lastActive = (t) => { const s = t.lastActiveAt || t.createdAt; if (!s) return 0; const v = new Date(/Z$|[+-]\d\d:?\d\d$/.test(String(s)) ? s : String(s).replace(' ', 'T') + 'Z').getTime(); return Number.isFinite(v) ? v : 0; };

export async function ccFlyPromo(now = Date.now()) {
  if (!cc.enabled()) return { sent: 0 };
  const week = weekIndex(now), today = istDay(now);
  const paidWeek = week % EVERY() === 0;
  const approved = paidWeek && (await templateStatus().catch(() => 'unknown')) === 'APPROVED';
  let sent = 0, skipped = 0;
  for (const t of await cc.journeyCandidates()) {
    const phone = waPhone(t.phone);
    if (!phone || isOwnNumber(phone)) continue;
    const key = `cc-fly-promo:${t.id}:${week}`;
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
    if (res && res.ok === false) { console.warn('[cc-fly-promo] send failed', phone, res.status, String(res.body || '').slice(0, 200)); skipped++; continue; }
    await db.kv.insertOne({ key, at: new Date(now) });
    await db.events.insertOne({ product: 'classcoach', phone, type: 'cc_fly_promo', week, at: new Date(now) });
    sent++;
    await new Promise((r) => setTimeout(r, 250));
  }
  console.log(`[cc-fly-promo] week ${week}: sent ${sent}, skipped ${skipped}${approved ? '' : paidWeek ? ' (template not approved yet: only teachers inside the 24h window)' : ' (free week: only teachers inside the 24h window)'}`);
  return { sent, skipped };
}
