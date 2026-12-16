// Message shapes used by the flows, independent of the WhatsApp provider:
//   { type:'text', text }
//   { type:'buttons', text, buttons:[{id,title}], footer? }          max 3 buttons, title ≤ 20 chars
//   { type:'list', text, button, sections:[{title, rows:[{id,title,description}]}] }  max 10 rows
//   { type:'link', text, url, label }                                  call-to-action URL button
//   { type:'template', name, lang, params:[...] }                      for messages outside the 24h window
import { config } from '../config.js';
import * as meta from './meta.js';
import * as sim from './sim.js';
import * as aisensy from './aisensy.js';
import * as guard from '../guard.js';

const providers = { meta, sim };

export function provider() {
  return providers[config.provider] || sim;
}

// Our own business number(s): never message them (they were saved as a user/teacher by mistake,
// and every job kept retrying them). Override with OWN_NUMBERS=91xxxxxxxxxx,91yyyyyyyyyy
const ownNumbers = () => String(process.env.OWN_NUMBERS || '919443424064').split(',').map((s) => s.replace(/\D/g, '').slice(-10)).filter(Boolean);
export const isOwnNumber = (phone) => ownNumbers().includes(String(phone || '').replace(/\D/g, '').slice(-10));

const HOUR = 60 * 60 * 1000;
export const istDay = (t = Date.now()) => new Date(t + 5.5 * HOUR).toISOString().slice(0, 10);

// Paid template messages counted per IST day and template name (kv key "tpl-count:<day>"),
// so the daily report shows where the WhatsApp money goes.
async function countTemplate(name) {
  try {
    const { db } = await import('../store.js');
    await db.kv.updateOne({ key: `tpl-count:${istDay()}` }, { $inc: { [`n.${String(name || 'unknown').replace(/[.$]/g, '_')}`]: 1, total: 1 } }, { upsert: true });
  } catch (e) { console.error('[tpl-count]', e.message); }
}
export async function templateCounts(day = istDay()) {
  const { db } = await import('../store.js');
  const row = await db.kv.findOne({ key: `tpl-count:${day}` });
  return { total: row?.total || 0, byName: row?.n || {} };
}

// msg.promo = true (or the job's clock time in ms) marks a promotional message from a scheduled job: it counts towards the
// per-person daily cap (src/guard.js) and is held back (ok:false, skipped:'daily-cap') once the
// cap is reached, so the job tries again on a later run.
export async function send(product, phone, msg) {
  if (isOwnNumber(phone)) return { ok: true, skipped: 'own-number' };
  const { promo, ...m } = msg;
  const promoAt = typeof promo === 'number' ? promo : Date.now();
  if (promo && !(await guard.promoAllowed(phone, promoAt).catch(() => true))) {
    return { ok: false, skipped: 'daily-cap', status: 'daily-cap', body: `daily limit of ${guard.promoCap()} promotional messages reached for this number` };
  }
  let res;
  try {
    // Template messages can go through AiSensy's Campaign API when its key is set
    if (m.type === 'template' && !m.direct && config.aisensy.apiKey && config.provider !== 'sim') {
      res = await aisensy.sendTemplate(phone, m);
    } else {
      res = await provider().send(product, phone, clamp(m));
    }
  } catch (e) {
    await guard.noteFailure(product, phone, { status: 'error', body: e.message }).catch(() => {});
    throw e;
  }
  if (res && res.ok === false) {
    if (!res.skipped) await guard.noteFailure(product, phone, res).catch((e) => console.error('[guard] failure count', e.message));
    return res;
  }
  if (promo) await guard.notePromo(phone, promoAt).catch((e) => console.error('[guard] promo count', e.message));
  if (m.type === 'template') await countTemplate(m.name);
  return res;
}

// Enforce WhatsApp limits so a long title never makes Meta reject the whole message.
export function clamp(msg) {
  const cut = (s, n) => (s && s.length > n ? s.slice(0, n - 1) + '…' : s);
  const m = structuredClone(msg);
  if (m.text) m.text = cut(m.text, m.type === 'text' ? 4096 : 1024);
  if (m.type === 'buttons') {
    m.buttons = m.buttons.slice(0, 3).map((b) => ({ id: cut(b.id, 256), title: cut(b.title, 20) }));
    if (m.footer) m.footer = cut(m.footer, 60);
  }
  if (m.type === 'list') {
    m.button = cut(m.button || 'Choose', 20);
    let left = 10;
    m.sections = m.sections.map((s) => {
      const rows = s.rows.slice(0, left).map((r) => ({ id: cut(r.id, 200), title: cut(r.title, 24), description: cut(r.description, 72) }));
      left -= rows.length;
      return { title: cut(s.title, 24), rows };
    }).filter((s) => s.rows.length);
  }
  if (m.type === 'link') m.label = cut(m.label || 'Open', 20);
  return m;
}
