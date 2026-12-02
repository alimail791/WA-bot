// One-time sign-in codes sent on WhatsApp (ClassCoach signup first; any product can use it).
//
// Uses a Meta AUTHENTICATION template "otp_code" (body "<code> is your verification code." with a
// "Copy code" button). Authentication templates are the only kind Meta lets you use for OTPs, and they
// are delivered even when the person has never messaged us. The template is submitted automatically on
// start (and from POST /internal/otp/setup); Meta usually approves it within minutes.
//
// Until it is approved, a person who messaged us in the last 24 hours still gets the code as plain text.
import { config } from './config.js';
import { getUser, within24h } from './engine.js';
import { send } from './providers/index.js';

export const TEMPLATE = process.env.TEMPLATE_OTP || 'otp_code';
const LANG = 'en';
const TTL_MIN = 10;

const waPhone = (p) => { const d = String(p || '').replace(/\D/g, '').slice(-10); return /^[6-9]\d{9}$/.test(d) ? '91' + d : null; };
const metaReady = () => config.provider === 'meta' && config.wa.token && config.wa.wabaId;

async function graph(url, opts = {}) {
  const res = await fetch(url, {
    ...opts,
    headers: { Authorization: `Bearer ${config.wa.token}`, 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(15000),
  });
  const text = await res.text();
  let j = null; try { j = JSON.parse(text); } catch { /* not JSON */ }
  return { ok: res.ok, status: res.status, j, err: j?.error?.error_user_msg || j?.error?.message || text.slice(0, 200) };
}

export function definition() {
  return {
    name: TEMPLATE, language: LANG, category: 'AUTHENTICATION',
    components: [
      { type: 'BODY', add_security_recommendation: true },
      { type: 'FOOTER', code_expiration_minutes: TTL_MIN },
      { type: 'BUTTONS', buttons: [{ type: 'OTP', otp_type: 'COPY_CODE', text: 'Copy code' }] },
    ],
  };
}

let cache = { at: 0, status: null };
export async function templateStatus(force = false) {
  if (!metaReady()) return 'not configured';
  if (!force && cache.status === 'APPROVED') return cache.status;
  if (!force && Date.now() - cache.at < 5 * 60e3 && cache.status) return cache.status;
  const r = await graph(`${config.wa.apiBase}/${config.wa.wabaId}/message_templates?name=${TEMPLATE}&fields=name,language,status,rejected_reason`);
  if (!r.ok) throw new Error(`template status ${r.status}: ${r.err}`);
  const t = (r.j?.data || []).find((x) => x.name === TEMPLATE && x.language === LANG);
  cache = { at: Date.now(), status: t ? t.status : 'MISSING', reason: t?.rejected_reason };
  return cache.status;
}

// Create the template if it doesn't exist yet. Safe to call on every start.
export async function ensureTemplate() {
  if (!metaReady()) return 'not configured';
  const status = await templateStatus(true);
  if (status !== 'MISSING') return status;
  const r = await graph(`${config.wa.apiBase}/${config.wa.wabaId}/message_templates`, { method: 'POST', body: JSON.stringify(definition()) });
  cache.at = 0;
  if (!r.ok) throw new Error(`could not create ${TEMPLATE}: ${r.err}`);
  return r.j?.status || 'PENDING';
}

function templatePayload(to, code) {
  return {
    messaging_product: 'whatsapp', recipient_type: 'individual', to, type: 'template',
    template: {
      name: TEMPLATE, language: { code: LANG },
      components: [
        { type: 'body', parameters: [{ type: 'text', text: code }] },
        { type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: code }] },
      ],
    },
  };
}

// Send a code. Returns { ok, via: 'template' | 'text' } or { ok:false, error }.
export async function sendOtp({ product = 'classcoach', phone, code, brand = 'ClassCoach' }) {
  const to = waPhone(phone);
  if (!to) return { ok: false, error: 'invalid phone' };
  if (!/^\d{4,8}$/.test(String(code || ''))) return { ok: false, error: 'invalid code' };
  if (config.provider === 'sim') {
    await send(product, to, { type: 'text', text: `${code} is your ${brand} verification code.` });
    return { ok: true, via: 'text' };
  }
  let templateError = 'template not approved yet';
  const status = await templateStatus().catch((e) => { templateError = e.message; return null; });
  if (status === 'APPROVED') {
    const id = config.wa.numbers[product] || config.wa.sharedNumberId;
    const r = await graph(`${config.wa.apiBase}/${id}/messages`, { method: 'POST', body: JSON.stringify(templatePayload(to, String(code))) });
    if (r.ok) return { ok: true, via: 'template' };
    templateError = `${r.status}: ${r.err}`;
    console.error(`[otp] template send to ${to} failed ${templateError}`);
  }
  // Fallback inside WhatsApp's 24-hour window: a plain message is allowed.
  const user = await getUser(product, to).catch(() => null);
  if (within24h(user)) {
    const r = await send(product, to, { type: 'text', text: `*${code}* is your ${brand} verification code. It expires in ${TTL_MIN} minutes. Don't share it with anyone.` });
    if (r?.ok !== false) return { ok: true, via: 'text' };
  }
  return { ok: false, error: templateError };
}
