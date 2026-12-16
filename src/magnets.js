// Follow-ups for people who download a free guide on raiseacademy.in (/map India EdTech Landscape,
// /coach Coaching Centre AI Team checklist). raiseacademy.in posts each form here; people who ticked
// "send me updates on WhatsApp" get 3 messages from Raise Academy's number: day 2 (by role), day 5, day 10.
// Taps on Yes alert the owner (OWNER_PHONES) and stop the series; Not now and Stop end it. The bot never
// replies to these taps itself: Akbar answers in the WhatsApp Business app.
import { db } from './store.js';
import { config } from './config.js';
import { send } from './providers/index.js';
import { HOUR, DAY } from './util.js';

const IST = 5.5 * HOUR;
const istDay = (t) => Math.floor((+new Date(t) + IST) / DAY);
const istHour = (t) => new Date(+new Date(t) + IST).getUTCHours();
export const normPhone = (p) => { const d = String(p || '').replace(/\D/g, ''); return d.length === 10 ? '91' + d : d; };

// Who gets which day-2 message
export function groupFor(role, gift) {
  const r = String(role || '').toLowerCase();
  if (gift === 'coach' || /coaching/.test(r)) return 'centre';
  if (/tutor|teacher/.test(r)) return 'tutor';
  if (/^school/.test(r)) return 'school';
  if (/college/.test(r)) return 'campus';
  return 'other';
}
const OFFER = {
  centre: 'a free WhatsApp enquiry desk for your centre',
  tutor: 'ClassCoach for your classes',
  school: 'the ClassCoach career test and OMR checking',
  campus: 'IQAC One for your NAAC work',
  other: 'working together with Raise Academy',
};
const GIFT_NAME = { map: 'India EdTech Landscape 2027', coach: 'Coaching Centre AI Team checklist' };

const B = (...texts) => ({ type: 'BUTTONS', buttons: texts.map((text) => ({ type: 'QUICK_REPLY', text })) });
const body = (text, ex) => ({ type: 'BODY', text, example: { body_text: [ex] } });
const YES_NO_STOP = ['mag:yes', 'mag:no', 'mag:stop'];
export const MAGNET_TEMPLATES = {
  d2_centre: { def: { name: 'mag_d2_centre', language: 'en', category: 'MARKETING', components: [
    body('Hi {{1}}, thanks for downloading our free guide. Many coaching centres lose parents whose WhatsApp enquiry is not answered the same day. We are opening a free 30-day enquiry-desk pilot for 5 centres. Would you like a place?', ['Ravi']),
    B('Yes, tell me more', 'Not now', 'Stop promotions')] }, buttons: YES_NO_STOP },
  d2_tutor: { def: { name: 'mag_d2_tutor', language: 'en', category: 'MARKETING', components: [
    body('Hi {{1}}, thanks for downloading our free guide. ClassCoach makes weekly tests in minutes and grades them with AI, so you teach more and correct less. Would you like a free account and a 10-minute demo?', ['Ravi']),
    B('Yes, show me', 'Not now', 'Stop promotions')] }, buttons: YES_NO_STOP },
  d2_school: { def: { name: 'mag_d2_school', language: 'en', category: 'MARKETING', components: [
    body('Hi {{1}}, thanks for downloading our free guide. For schools we run a career aptitude test for Class 10 and 12, plus question papers and OMR checking with ClassCoach. Would you like a short demo for your school?', ['Ravi']),
    B('Yes, show me', 'Not now', 'Stop promotions')] }, buttons: YES_NO_STOP },
  d2_campus: { def: { name: 'mag_d2_campus', language: 'en', category: 'MARKETING', components: [
    body('Hi {{1}}, thanks for downloading our free guide. IQAC One collects NAAC and NBA evidence criterion by criterion through the year, so the report is not a last-month rush. Would you like a 20-minute demo for your college?', ['Ravi']),
    B('Yes, show me', 'Not now', 'Stop promotions')] }, buttons: YES_NO_STOP },
  d2_other: { def: { name: 'mag_d2_other', language: 'en', category: 'MARKETING', components: [
    body('Hi {{1}}, thanks for downloading the India EdTech Landscape 2027. I am Akbar from Raise Academy in Chennai. If you are building or investing in Indian edtech, I would be glad to compare notes. Would you like a short call?', ['Ravi']),
    B('Yes, let\'s talk', 'Not now', 'Stop promotions')] }, buttons: YES_NO_STOP },
  d5: { def: { name: 'mag_d5', language: 'en', category: 'MARKETING', components: [
    body('Hi {{1}}, a quick follow-up from Raise Academy. Would {{2}} be useful for you this term? Tap Yes and Akbar will message you personally with a short demo.', ['Ravi', 'ClassCoach for your classes']),
    B('Yes, show me', 'Not now', 'Stop promotions')] }, buttons: YES_NO_STOP },
  d10: { def: { name: 'mag_d10', language: 'en', category: 'MARKETING', components: [
    body('Hi {{1}}, this is my last message about {{2}}. If you would like a demo later, just reply here anytime. Akbar, Raise Academy', ['Ravi', 'ClassCoach for your classes']),
    B('Yes, show me', 'Stop promotions')] }, buttons: ['mag:yes', 'mag:stop'] },
};

// Owner alerts (pilot requests, Yes taps) reach OWNER_PHONES outside the 24-hour window only through a
// template: leads.js sends TEMPLATE_OWNER_ALERT. This is that template; set TEMPLATE_OWNER_ALERT=raise_owner_alert.
export const OWNER_ALERT_TEMPLATE = { name: 'raise_owner_alert', language: 'en', category: 'UTILITY', components: [
  body('Raise Academy alert: {{1}}\n\nOpen WhatsApp to reply to them.', ['Hot lead: Ravi (Sri Academy) tapped Yes. Reply to them: https://wa.me/919876543210'])] };

// ---- Template status and submission (same pattern as trialTemplates.js) ----
const metaReady = () => config.provider === 'meta' && config.wa.token && config.wa.wabaId;
let statusCache = { at: 0, byName: {} };
async function graph(path, opts = {}) {
  const res = await fetch(`${config.wa.apiBase}/${path}`, { ...opts, headers: { Authorization: `Bearer ${config.wa.token}`, 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(20000) });
  const j = await res.json().catch(() => ({}));
  if (!res.ok || j.error) throw new Error(j.error?.error_user_msg || j.error?.message || String(res.status));
  return j;
}
export async function templateStatuses(force = false) {
  if (config.provider === 'sim') return Object.fromEntries(Object.values(MAGNET_TEMPLATES).map((t) => [t.def.name, 'APPROVED']));
  if (!metaReady()) return {};
  if (!force && Date.now() - statusCache.at < 30 * 60e3) return statusCache.byName;
  const j = await graph(`${config.wa.wabaId}/message_templates?fields=name,language,status&limit=250`);
  const byName = {};
  for (const t of j.data || []) if (t.language === 'en') byName[t.name] = t.status;
  statusCache = { at: Date.now(), byName };
  return byName;
}
// Submits any missing template once at start-up; Meta reviews them (usually within a day)
export async function ensureMagnetTemplates() {
  if (!metaReady()) return 'not configured';
  const have = await templateStatuses(true);
  const out = {};
  for (const def of [...Object.values(MAGNET_TEMPLATES).map((t) => t.def), OWNER_ALERT_TEMPLATE]) {
    if (have[def.name]) { out[def.name] = have[def.name]; continue; }
    try { const r = await graph(`${config.wa.wabaId}/message_templates`, { method: 'POST', body: JSON.stringify(def) }); out[def.name] = r.status || 'PENDING'; }
    catch (e) { out[def.name] = 'error: ' + e.message; }
  }
  statusCache.at = 0;
  return out;
}

// ---- Leads ----
export async function addLead(b) {
  const phone = normPhone(b.phone);
  if (!/^91[6-9]\d{9}$/.test(phone)) throw new Error('invalid phone');
  const gift = b.gift === 'coach' ? 'coach' : 'map';
  const now = new Date();
  const existing = await db.magnetLeads.findOne({ phone });
  const lead = await db.magnetLeads.updateOne({ phone }, {
    $set: {
      name: String(b.name || '').trim().slice(0, 80) || existing?.name || '',
      role: String(b.role || existing?.role || '').slice(0, 40),
      org: String(b.organisation || existing?.org || '').slice(0, 120),
      students: String(b.students || existing?.students || '').slice(0, 10),
      group: groupFor(b.role, gift === 'coach' || existing?.gifts?.includes('coach') ? 'coach' : gift),
      // Consent once given stays until they tap Stop; a later form without the tick doesn't remove it
      consent: !!b.consent || !!existing?.consent,
      source: String(b.source || '').slice(0, 40),
      updatedAt: now,
      ...(b.pilot ? { pilot: true } : {}),
    },
    $setOnInsert: { createdAt: now, step: 0, status: 'new', optedOut: false, gifts: [] },
  }, { upsert: true });
  if (!lead.gifts?.includes(gift)) await db.magnetLeads.updateOne({ phone }, { $push: { gifts: gift } });
  // A new download restarts the series only for someone who never got a message
  if (existing && (existing.step || 0) === 0) await db.magnetLeads.updateOne({ phone }, { $set: { createdAt: now } });
  if (b.pilot && !existing?.pilot) {
    const { alertOwner } = await import('./leads.js');
    await alertOwner(`Enquiry-desk pilot request: ${lead.name || 'Someone'}${lead.org ? ` (${lead.org})` : ''}${lead.students ? `, ${lead.students} students` : ''}. WhatsApp: https://wa.me/${phone}`, { phone });
  }
  return db.magnetLeads.findOne({ phone });
}

// Day 2, 5 and 10 after the download (India calendar days), 10:30 AM to 6:30 PM IST
const STEPS = [
  { day: 2, tpl: (l) => `d2_${l.group}` },
  { day: 5, tpl: () => 'd5' },
  { day: 10, tpl: () => 'd10' },
];
export async function followUpTick(now = Date.now()) {
  const h = istHour(now);
  if (h < 10 || h >= 18) return 0;
  const statuses = await templateStatuses().catch(() => ({}));
  const due = await db.magnetLeads.find({ consent: true, optedOut: false, status: 'new', step: { $lt: STEPS.length } });
  let sent = 0;
  for (const l of due) {
    const s = STEPS[l.step || 0];
    if (istDay(now) - istDay(l.createdAt) < s.day) continue;
    const t = MAGNET_TEMPLATES[s.tpl(l)];
    if (!t || statuses[t.def.name] !== 'APPROVED') continue; // waits for Meta's approval
    const name = (l.name || 'there').split(/\s+/)[0].slice(0, 30);
    const params = t.def.components[0].text.includes('{{2}}') ? [name, OFFER[l.group] || OFFER.other] : [name];
    const r = await send('yneet', l.phone, { type: 'template', name: t.def.name, lang: 'en', params, buttons: t.buttons, direct: true, promo: now });
    if (r?.skipped === 'daily-cap') continue; // already had today's promotional messages: next run
    if (r?.ok === false) { await db.magnetLeads.updateOne({ phone: l.phone }, { $set: { lastError: String(r.body || r.status).slice(0, 200) } }); continue; }
    await db.magnetLeads.updateOne({ phone: l.phone }, { $set: { step: (l.step || 0) + 1, lastSentAt: new Date(now) } });
    sent++;
  }
  return sent;
}

// Taps on the follow-up buttons. Runs even when bot replies are off; never answers in chat.
export async function intercept(ev) {
  const id = String(ev.replyId || '');
  if (!id.startsWith('mag:')) return false;
  const phone = normPhone(ev.from);
  const lead = await db.magnetLeads.findOne({ phone });
  if (!lead) return true;
  if (id === 'mag:stop') await db.magnetLeads.updateOne({ phone }, { $set: { optedOut: true, status: 'stopped', updatedAt: new Date() } });
  else if (id === 'mag:no') await db.magnetLeads.updateOne({ phone }, { $set: { status: 'not_now', updatedAt: new Date() } });
  else if (id === 'mag:yes') {
    await db.magnetLeads.updateOne({ phone }, { $set: { status: 'hot', hotAt: new Date(), updatedAt: new Date() } });
    const { alertOwner } = await import('./leads.js');
    const gifts = (lead.gifts || []).map((g) => GIFT_NAME[g] || g).join(' + ');
    await alertOwner(`Hot lead: ${lead.name || 'Someone'}${lead.org ? ` (${lead.org})` : ''}, ${lead.role || 'role not given'}, tapped Yes on the follow-up (${gifts}). Interested in: ${OFFER[lead.group] || OFFER.other}. Reply to them: https://wa.me/${phone}`, { phone });
  }
  return true;
}

export async function summary() {
  const all = await db.magnetLeads.find({});
  const count = (f) => all.filter(f).length;
  return { total: all.length, consented: count((l) => l.consent), hot: count((l) => l.status === 'hot'), notNow: count((l) => l.status === 'not_now'), stopped: count((l) => l.optedOut), pilot: count((l) => l.pilot) };
}
