// Optional link to IQAC One (iqac.classcoach.in). When IQAC_API_URL and IQAC_INTAKE_API_KEY are set:
//   • a photo or PDF from a faculty number registered on IQAC One is forwarded there as accreditation evidence
//   • any message starting with "IQAC" is forwarded too (so faculty can also send text notes)
// Everyone else (NEET students, TestMandi, ClassCoach users) is untouched.
let impl = null; // tests can swap in a fake
const cache = new Map();

export function enabled() { return !!(impl || (process.env.IQAC_API_URL && process.env.IQAC_INTAKE_API_KEY)); }
export function setImpl(fake) { impl = fake; cache.clear(); }

async function call(path, opts = {}) {
  const base = process.env.IQAC_API_URL.replace(/\/$/, '');
  const res = await fetch(base + path, {
    ...opts,
    headers: { 'x-api-key': process.env.IQAC_INTAKE_API_KEY, 'Content-Type': 'application/json', ...(opts.headers || {}) },
    signal: AbortSignal.timeout(60000),
  });
  if (!res.ok) throw new Error(`IQAC One ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return res.json();
}

export async function isFaculty(phone) {
  if (impl) return impl.isFaculty(phone);
  const hit = cache.get(phone);
  if (hit && Date.now() - hit.at < 10 * 60e3) return hit.value;
  const r = await call(`/api/is-faculty?phone=${encodeURIComponent(phone)}`);
  const value = !!r?.faculty;
  cache.set(phone, { at: Date.now(), value });
  return value;
}

async function forward(payload) {
  if (impl) return impl.forward(payload);
  return call('/api/intake', { method: 'POST', body: JSON.stringify(payload) });
}

// Returns true when IQAC One took the message (the normal bot flow must then skip it).
// helpers: { downloadMedia(id) -> {buffer, mime}, reply(text) }
export async function intercept(ev, helpers) {
  if (!enabled()) return false;
  const caption = ev.media?.caption || '';
  const text = String(ev.text || '').trim();
  const tagged = /^iqac\b/i.test(text) || /^iqac\b/i.test(caption);
  if (!ev.media && !tagged) return false;
  if (!tagged && !(await isFaculty(ev.from))) return false;

  const note = (text || caption).replace(/^iqac\b[\s:,-]*/i, '');
  const payload = { phone: ev.from, text: note };
  if (ev.media) {
    const { buffer, mime } = await helpers.downloadMedia(ev.media.id);
    payload.media_base64 = buffer.toString('base64');
    payload.mime = mime || ev.media.mime;
    payload.filename = ev.media.filename || `whatsapp-${ev.id || Date.now()}`;
  }
  const r = await forward(payload);
  if (r?.reply) await helpers.reply(r.reply);
  return true;
}
