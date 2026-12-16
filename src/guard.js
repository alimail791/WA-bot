// Safety limits shared by every sender (Dec 2026, agent checklist):
// 1) A cap on promotional messages per person per day, across all products and jobs.
//    Only messages sent with { promo: true } count; replies, payments, OTPs, verify and
//    trial-ending reminders are never capped. PROMO_DAILY_CAP (default 2) sets the limit.
// 2) A counter of failed sends, shown as a warning on /admin, so an expired WA_TOKEN or a
//    blocked number doesn't fail silently. SEND_FAIL_ALERT (default 20 in two hours) sets it.
// 3) A "message already handled" check that survives redeploys, so a WhatsApp retry that
//    arrives just after a deploy doesn't get a second reply.
// Counters live in the kv collection with an expireAt date; MongoDB deletes them by TTL index.
import { db } from './store.js';

const HOUR = 3600e3, DAY = 24 * HOUR;
const istDay = (t) => new Date(t + 5.5 * HOUR).toISOString().slice(0, 10);
const last10 = (p) => String(p || '').replace(/\D/g, '').slice(-10);

// ---- 1) Promo cap ---------------------------------------------------------------
export const promoCap = () => {
  const n = Number(process.env.PROMO_DAILY_CAP ?? 2);
  return Number.isFinite(n) && n >= 0 ? n : 2;
};
const promoKey = (phone, now) => `promo:${istDay(now)}:${last10(phone)}`;

export async function promoAllowed(phone, now = Date.now()) {
  const row = await db.kv.findOne({ key: promoKey(phone, now) });
  return (row?.n || 0) < promoCap();
}

export async function notePromo(phone, now = Date.now()) {
  await db.kv.updateOne({ key: promoKey(phone, now) }, { $inc: { n: 1 }, $set: { expireAt: new Date(now + 3 * DAY) } }, { upsert: true });
}

// ---- 2) Failed sends --------------------------------------------------------------
const failKey = (t) => `send-fail:${new Date(t).toISOString().slice(0, 13)}`; // one row per UTC hour
const isAuthError = (r) => r?.status === 401 || /"code"\s*:\s*190\b|access token/i.test(String(r?.body || ''));

export async function noteFailure(product, phone, res, now = Date.now()) {
  const last = { at: new Date(now), product, to: `…${last10(phone).slice(-4)}`, status: res?.status ?? 'error', body: String(res?.body || '').slice(0, 300), auth: isAuthError(res) };
  await db.kv.updateOne({ key: failKey(now) }, { $inc: { n: 1, ...(last.auth ? { auth: 1 } : {}) }, $set: { last, expireAt: new Date(now + 7 * DAY) } }, { upsert: true });
}

/** Failed sends in this hour and the one before: { n, auth, last, alert }. */
export async function failureStatus(now = Date.now()) {
  const rows = (await Promise.all([failKey(now), failKey(now - HOUR)].map((key) => db.kv.findOne({ key })))).filter(Boolean);
  const n = rows.reduce((s, r) => s + (r.n || 0), 0);
  const auth = rows.reduce((s, r) => s + (r.auth || 0), 0);
  const last = rows.map((r) => r.last).filter(Boolean).sort((a, b) => new Date(b.at) - new Date(a.at))[0] || null;
  const limit = Number(process.env.SEND_FAIL_ALERT || 20);
  return { n, auth, last, alert: auth > 0 || n >= limit };
}

// ---- 3) Already-handled WhatsApp messages -----------------------------------------
const recent = new Map(); // fast path inside one running server

/** True the first time a WhatsApp message id is seen, false for retries (also after a redeploy). */
export async function firstTime(id, now = Date.now()) {
  if (!id) return true;
  if (recent.has(id)) return false;
  recent.set(id, now);
  if (recent.size > 5000) for (const [k, t] of recent) if (now - t > HOUR) recent.delete(k);
  const key = `wamid:${id}`;
  try {
    if (await db.kv.findOne({ key })) return false;
    await db.kv.insertOne({ key, at: new Date(now), expireAt: new Date(now + 2 * DAY) });
    return true;
  } catch (e) {
    if (e.code === 11000 || /E11000/.test(e.message || '')) return false; // another copy got there first
    console.error('[guard] message id check', e.message);
    return true; // database trouble: answer rather than go silent
  }
}
