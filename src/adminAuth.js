// Admin login like EMart / ENikah / EDeal: /admin/login with username (admin email or mobile)
// + password (ADMIN_PASSWORD in Railway). A signed cookie keeps you logged in for 30 days.
// The old ?key=ADMIN_KEY links and the x-api-key header keep working for scripts.
import { createHash, timingSafeEqual } from 'node:crypto';
import { config } from './config.js';
import { hmac, safeEqual } from './util.js';

const env = process.env;
const COOKIE = 'ra_admin';
const DAYS = 30;
const secret = () => 'admin-session:' + (env.ADMIN_PASSWORD || '') + ':' + config.adminKey; // changing the password logs everyone out

const digits = (s) => String(s || '').replace(/\D/g, '').replace(/^0+/, '');
const last10 = (s) => digits(s).slice(-10);
const adminEmails = () => String(env.ADMIN_EMAIL || '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
const adminPhones = () => String(env.ADMIN_PHONES || '').split(',').map(last10).filter((x) => x.length === 10);
export const loginOn = () => String(env.ADMIN_PASSWORD || '').length >= 8 && (adminEmails().length + adminPhones().length) > 0;

function userOk(u) {
  u = String(u || '').trim().toLowerCase();
  if (adminEmails().includes(u)) return true;
  const p = last10(u);
  return p.length === 10 && adminPhones().includes(p);
}
function passOk(pw) {
  const real = String(env.ADMIN_PASSWORD || '');
  if (real.length < 8) return false;
  const a = createHash('sha256').update(String(pw || '')).digest(), b = createHash('sha256').update(real).digest();
  return timingSafeEqual(a, b);
}

const cookies = (req) => Object.fromEntries(String(req.headers.cookie || '').split(';').map((c) => c.trim()).filter(Boolean).map((c) => {
  const i = c.indexOf('='); let v = c.slice(i + 1); try { v = decodeURIComponent(v); } catch { /* keep raw */ }
  return [c.slice(0, i), v];
}));

export function hasSession(req) {
  const [exp, sig] = String(cookies(req)[COOKIE] || '').split('.');
  return !!exp && !!sig && Number(exp) > Date.now() && safeEqual(sig, hmac(exp, secret()));
}
export const keyOk = (req) => safeEqual(String(req.query.key || req.get('x-api-key') || ''), config.adminKey);
export const isAdmin = (req) => hasSession(req) || keyOk(req);

const secure = (req) => req.secure || req.get('x-forwarded-proto') === 'https';
function startSession(req, res) {
  const exp = String(Date.now() + DAYS * 864e5);
  res.cookie(COOKIE, exp + '.' + hmac(exp, secret()), { httpOnly: true, sameSite: 'lax', secure: secure(req), maxAge: DAYS * 864e5, path: '/' });
}

// Browser pages: send to the login page. JSON/API calls: plain 401.
export function needAdmin(req, res, next) {
  if (isAdmin(req)) return next();
  const wantsPage = req.method === 'GET' && !req.get('x-api-key') && String(req.get('accept') || '').includes('text/html');
  if (wantsPage) return res.redirect('/admin/login?next=' + encodeURIComponent(req.originalUrl));
  return res.status(401).send('Please log in at /admin/login');
}

// Light per-IP limit on login tries
const tries = new Map();
const limited = (ip) => {
  const now = Date.now(); const t = (tries.get(ip) || []).filter((x) => now - x < 15 * 60e3);
  t.push(now); tries.set(ip, t); return t.length > 8;
};

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const safeNext = (n) => { n = String(n || ''); return n.startsWith('/admin') && !n.startsWith('//') && !n.startsWith('/admin/login') ? n : '/admin'; };

const CSS = `:root{--ink:#1b1d2e;--mut:#5d6278;--line:#dfe1ea;--brand:#0b6e4f}*{box-sizing:border-box}
body{font:15px/1.45 system-ui,sans-serif;margin:0;background:#f5f6fa;color:var(--ink)}main{max-width:980px;margin:0 auto;padding:16px}
h1{font-size:22px;margin:4px 0 4px}.muted{color:var(--mut);font-size:13px}
.box{background:#fff;border:1px solid var(--line);border-radius:12px;padding:18px;margin-top:14px}
label{display:block;margin:12px 0 4px;font-weight:600}label small{font-weight:400;color:var(--mut);display:block}
input{width:100%;padding:10px;border:1px solid var(--line);border-radius:8px;font:inherit}
button,.btn{display:inline-block;margin-top:14px;background:var(--brand);color:#fff;border:0;padding:10px 18px;border-radius:10px;font:inherit;cursor:pointer;text-decoration:none}
.err{background:#fdecea;color:#b3261e;border-radius:8px;padding:10px;margin-top:12px}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:12px;margin-top:14px}
.card{display:block;background:#fff;border:1px solid var(--line);border-radius:12px;padding:16px;color:inherit;text-decoration:none}
.card:hover{border-color:var(--brand)}.card b{display:block;font-size:16px;margin-bottom:4px}.card span{color:var(--mut);font-size:13px}`;

// Top bar shown on every admin page
export const NAV = `<nav style="background:#0b6e4f;color:#fff;font:14px system-ui,sans-serif;padding:10px 16px;display:flex;flex-wrap:wrap;gap:14px;align-items:center">
<b style="margin-right:6px">Raise Academy · Bot admin</b>
<a style="color:#fff" href="/admin">Home</a><a style="color:#fff" href="/admin/dashboard">Numbers</a><a style="color:#fff" href="/admin/leads">Leads</a>
<a style="color:#fff" href="/admin/whatsapp">WhatsApp</a><a style="color:#fff" href="/admin/payments">Payments</a><a style="color:#fff" href="/admin/vasulbook">VasulBook</a>
<a style="color:#fff;margin-left:auto" href="/admin/logout">Log out</a></nav>`;

const shell = (title, body, nav = true) => `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)}</title><style>${CSS}</style></head><body>${nav ? NAV : ''}<main>${body}</main></body></html>`;

const loginPage = (next, err) => shell('Admin login · Raise Academy bot', `<div class="box" style="max-width:420px;margin:40px auto">
<h1>Admin login</h1><div class="muted">Raise Academy WhatsApp bot (YNeet · TestMandi · ClassCoach)</div>
${err ? `<div class="err">${esc(err)}</div>` : ''}
<form method="post" action="/admin/login?next=${encodeURIComponent(next)}">
<label>Username <small>Admin email or mobile number</small><input name="username" autocomplete="username" required autofocus></label>
<label>Password<input name="password" type="password" autocomplete="current-password" required></label>
<button>Log in</button></form></div>`, false);

// Red warning when messages are failing to send (src/guard.js): expired token, blocked number, Meta outage
const failBanner = (f) => !f?.alert ? '' : `<div class="box" style="background:#fdecea"><b>⚠️ ${f.auth ? 'WhatsApp token problem: messages are not going out' : `${f.n} messages failed to send in the last 2 hours`}</b>
<div class="muted">${f.auth ? 'Meta rejected the access token. Make a new permanent token (Meta Business Settings → System users → Generate new token) and paste it into WA_TOKEN in Railway.' : 'Open the WhatsApp check to see why.'}${f.last ? `<br>Last error (${esc(String(f.last.product || ''))}, to ${esc(String(f.last.to || ''))}): ${esc(String(f.last.status))} ${esc(String(f.last.body || '').slice(0, 160))}` : ''}</div>
<a href="/admin/whatsapp">Open WhatsApp check →</a></div>`;

export const adminHome = (msg, off, fails) => shell('Bot admin · Raise Academy', `<h1>Bot admin</h1><div class="muted">YNeet · TestMandi · ClassCoach on WhatsApp</div>${failBanner(fails)}${msg ? `<div class="box" style="background:#e8f5ee">${esc(msg)}</div>` : ''}
<div class="box" style="background:${off ? '#fdecea' : '#e8f5ee'}"><b>${off ? '⏸️ Bot replies are OFF' : '✅ Bot replies are ON'}</b>
<div class="muted">${off ? 'Nobody gets automatic replies. You answer chats yourself in the WhatsApp Business app.' : 'The bot answers people who message 9443424064.'}</div>
<form method="post" action="/admin/replies"><input type="hidden" name="on" value="${off ? 1 : 0}"><button style="${off ? '' : 'background:#b3261e'}">${off ? 'Turn bot replies ON' : 'Turn bot replies OFF'}</button></form></div>
<div class="grid">
<a class="card" href="/admin/dashboard"><b>📊 Numbers</b><span>New users, tests, payments and revenue by product</span></a>
<a class="card" href="/admin/leads"><b>🎯 Leads</b><span>Lead campaign, funnel, hot leads, import contacts</span></a>
<a class="card" href="/admin/whatsapp"><b>💬 WhatsApp</b><span>Number health, webhook, reconnect the bot</span></a>
<a class="card" href="/admin/payments"><b>💳 Payments</b><span>Razorpay keys and recent orders</span></a>
<a class="card" href="/admin/vasulbook"><b>📒 VasulBook</b><span>VasulBook WhatsApp messages and templates</span></a>
</div>
<div class="box"><b>🤫 Stop the bot for a number</b><div class="muted">For staff, family or anyone you chat with personally on this WhatsApp number.</div>
<form method="post" action="/admin/quiet" style="display:flex;flex-wrap:wrap;gap:10px;align-items:end">
<label style="flex:1;min-width:180px">Mobile number<input name="phone" placeholder="98xxxxxxxx" required></label>
<label style="min-width:160px">For<select name="hours" style="width:100%;padding:10px;border:1px solid #dfe1ea;border-radius:8px;font:inherit">
<option value="87600">Always</option><option value="24">24 hours</option><option value="168">7 days</option><option value="0">Turn bot back on</option></select></label>
<button>Save</button></form></div>`);

export function mountAdminAuth(app) {
  // Add the top bar to every admin HTML page
  app.use('/admin', (req, res, next) => {
    if (req.method !== 'GET' || req.path === '/login') return next();
    const send = res.send.bind(res);
    res.send = (body) => {
      if (typeof body === 'string' && body.includes('<body') && !body.includes('Bot admin</b>')) body = body.replace(/<body([^>]*)>/, `<body$1>${NAV}`);
      return send(body);
    };
    next();
  });

  app.get('/admin/login', (req, res) => {
    if (hasSession(req)) return res.redirect(safeNext(req.query.next));
    if (!loginOn()) return res.status(503).send(shell('Admin login', '<div class="box"><h1>Login not set up</h1><p>Add ADMIN_PASSWORD (8+ characters) and ADMIN_EMAIL or ADMIN_PHONES in Railway → wa-bot → Variables.</p></div>', false));
    res.send(loginPage(safeNext(req.query.next)));
  });
  app.post('/admin/login', (req, res) => {
    const next = safeNext(req.query.next);
    if (limited(req.ip)) return res.status(429).send(loginPage(next, 'Too many attempts. Please try again in 15 minutes.'));
    if (!loginOn() || !userOk(req.body?.username) || !passOk(req.body?.password)) return res.status(401).send(loginPage(next, 'Wrong username or password.'));
    startSession(req, res);
    res.redirect(next);
  });
  app.get('/admin/logout', (req, res) => { res.clearCookie(COOKIE, { path: '/' }); res.redirect('/admin/login'); });
}
