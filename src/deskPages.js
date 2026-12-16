// Web pages for the Enquiry Desk: an owner page per centre (secret link) and an admin page for Raise.
import express from 'express';
import { db } from './store.js';
import { esc, DAY } from './util.js';
import { needAdmin } from './adminAuth.js';
import { config } from './config.js';
import { saveCentre, slotsText, whenLabel, deskLink, centreStats } from './desk.js';
import { deskTemplateStatus, submitDeskTemplates } from './deskTemplates.js';

const STATUS = {
  new: 'New', demo_booked: 'Demo booked', attended: 'Attended demo', wants_to_join: 'Wants to join',
  joined: 'Joined', not_joined: 'Not joining', handoff: 'Asked a question', stopped: 'Stopped messages',
};

const shell = (title, body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>${esc(title)}</title>
<style>
body{margin:0;font:15px/1.5 system-ui,sans-serif;background:#faf6ec;color:#1c2b4a}
header{background:#1c2b4a;color:#fff;padding:14px 18px}header b{color:#e8a33d}
main{max-width:980px;margin:0 auto;padding:18px}
h1{font-size:22px;margin:0 0 4px}h2{font-size:18px;margin:26px 0 8px}
.box{background:#fffdf8;border:1px solid #d8cfb8;border-radius:10px;padding:14px 16px;margin:10px 0}
.muted{color:#6b7280;font-size:13px}
label{display:block;font-weight:600;margin:10px 0 4px}
input,textarea{width:100%;box-sizing:border-box;padding:9px 10px;border:1px solid #d8cfb8;border-radius:6px;font:inherit;background:#fff}
textarea{min-height:84px}
button,.btn{background:#1c2b4a;color:#fff;border:0;border-radius:6px;padding:9px 14px;font:inherit;font-weight:600;cursor:pointer;text-decoration:none;display:inline-block}
button.gold{background:#e8a33d;color:#1c2b4a}button.small{padding:5px 9px;font-size:13px}button.light{background:#e7dcc0;color:#1c2b4a}
table{width:100%;border-collapse:collapse;background:#fffdf8}th,td{text-align:left;padding:8px;border-bottom:1px solid #d8cfb8;vertical-align:top;font-size:14px}
th{font-size:12px;text-transform:uppercase;color:#6b7280}
.stats{display:flex;flex-wrap:wrap;gap:10px}.stat{background:#fffdf8;border:1px solid #d8cfb8;border-radius:8px;padding:10px 14px}.stat b{font-size:22px;display:block}
.ok{background:#e8f5ee;border-color:#9fd3b8}.err{background:#fbeaea;border-color:#e4a5a5}
form.inline{display:inline}code{background:#efe6cf;padding:2px 5px;border-radius:4px}
</style></head><body><header><b>Raise</b> Enquiry Desk</header><main>${body}</main></body></html>`;

const centreForm = (c = {}, action, isNew) => `<form method="post" action="${action}" class="box">
${isNew ? `<label>Centre code (shown in the WhatsApp link, 3–16 letters or digits)</label><input name="code" required maxlength="16" placeholder="SRIACAD" value="${esc(c.code || '')}">` : ''}
<label>Centre name</label><input name="name" required maxlength="60" value="${esc(c.name || '')}">
<label>Owner name</label><input name="ownerName" maxlength="60" value="${esc(c.ownerName || '')}">
<label>Owner WhatsApp number (gets alerts and the Monday report)</label><input name="ownerPhone" required inputmode="numeric" value="${esc(String(c.ownerPhone || '').replace(/^91/, ''))}">
<label>Courses, separated by commas (max 10)</label><input name="courses" value="${esc((c.courses || []).join(', '))}" placeholder="NEET, JEE, Boards">
<label>Fees (what parents see)</label><textarea name="fees" maxlength="900">${esc(c.fees || '')}</textarea>
<label>Batches and timings</label><textarea name="batches" maxlength="900">${esc(c.batches || '')}</textarea>
<label>Address</label><input name="address" maxlength="300" value="${esc(c.address || '')}">
<label>Google Maps link</label><input name="mapUrl" maxlength="300" value="${esc(c.mapUrl || '')}">
<label>Demo class times</label><input name="demoSlots" value="${esc(slotsText(c.demoSlots))}" placeholder="Mon-Sat 17:00, Sun 10:00 11:30">
<div class="muted">Days Sun Mon Tue Wed Thu Fri Sat, ranges like Mon-Sat, then 24-hour times. Parents see the next 7 days.</div>
<label style="font-weight:400"><input type="checkbox" name="paused" value="1" style="width:auto" ${c.paused ? 'checked' : ''}> Pause the desk for this centre (parents get "the centre will reply soon")</label>
<p><button class="gold">Save</button></p></form>`;

function enquiryTable(rows, action) {
  if (!rows.length) return '<div class="box muted">No enquiries yet.</div>';
  const btn = (phone, status, label) => `<form method="post" action="${action}" class="inline"><input type="hidden" name="phone" value="${esc(phone)}"><input type="hidden" name="status" value="${status}"><button class="small light">${label}</button></form>`;
  return `<div style="overflow-x:auto"><table><tr><th>Parent</th><th>Class / course</th><th>Status</th><th>Demo</th><th>Last question</th><th>Mark</th></tr>
${rows.map((r) => `<tr><td>${esc(r.name || '-')}<br><a href="https://wa.me/${esc(r.phone)}">+${esc(r.phone)}</a></td>
<td>${esc([r.cls, r.course].filter(Boolean).join(' / ') || '-')}</td><td>${esc(STATUS[r.status] || r.status)}</td>
<td>${r.demoAt ? esc(whenLabel(r.demoAt)) : '-'}</td><td>${esc(r.lastQuestion || '')}</td>
<td>${btn(r.phone, 'attended', 'Attended')} ${btn(r.phone, 'joined', 'Joined')} ${btn(r.phone, 'not_joined', 'Not joining')}</td></tr>`).join('')}</table></div>`;
}

async function markEnquiry(code, phone, status) {
  if (!['attended', 'joined', 'not_joined'].includes(status)) return;
  await db.deskEnquiries.updateOne({ centreCode: code, phone: String(phone) }, { $set: { status, updatedAt: new Date(), ...(status === 'joined' ? { joinedAt: new Date() } : {}) } });
}

export function mountDesk(app) {
  const form = express.urlencoded({ extended: false, limit: '50kb' });

  // ---- Owner page (secret link, sent in the Monday report) ----
  const ownerCentre = (req) => db.deskCentres.findOne({ ownerToken: String(req.params.token), active: true });
  app.get('/desk/o/:token', async (req, res) => {
    const c = await ownerCentre(req);
    if (!c) return res.status(404).send(shell('Not found', '<h1>Link not found</h1>'));
    const rows = await db.deskEnquiries.find({ centreCode: c.code }, { sort: { updatedAt: -1 }, limit: 200 });
    const s = await centreStats(c.code, new Date(Date.now() - 7 * DAY));
    const msg = req.query.saved ? '<div class="box ok">Saved.</div>' : req.query.error ? `<div class="box err">${esc(req.query.error)}</div>` : '';
    res.send(shell(c.name, `<h1>${esc(c.name)}</h1><div class="muted">Your enquiry desk. Keep this link private.</div>${msg}
<h2>Last 7 days</h2><div class="stats"><div class="stat"><b>${s.enquiries}</b>Enquiries</div><div class="stat"><b>${s.booked}</b>Demos booked</div><div class="stat"><b>${s.joined}</b>Joined</div><div class="stat"><b>${s.waiting}</b>Waiting for a decision</div></div>
<h2>Your WhatsApp link for parents</h2><div class="box"><a href="${esc(deskLink(c.code))}">${esc(deskLink(c.code))}</a><div class="muted">Put it on your Google listing, banners, pamphlets and WhatsApp status. Make a QR code from it for the notice board.</div></div>
<h2>Enquiries</h2>${enquiryTable(rows, `/desk/o/${esc(c.ownerToken)}/mark`)}
<h2>What the desk tells parents</h2>${centreForm(c, `/desk/o/${esc(c.ownerToken)}/centre`, false)}`));
  });
  app.post('/desk/o/:token/centre', form, async (req, res) => {
    const c = await ownerCentre(req);
    if (!c) return res.sendStatus(404);
    try {
      await saveCentre({ ...req.body, code: c.code, paused: req.body.paused === '1' }, c);
      res.redirect(`/desk/o/${c.ownerToken}?saved=1`);
    } catch (e) { res.redirect(`/desk/o/${c.ownerToken}?error=${encodeURIComponent(e.message)}`); }
  });
  app.post('/desk/o/:token/mark', form, async (req, res) => {
    const c = await ownerCentre(req);
    if (!c) return res.sendStatus(404);
    await markEnquiry(c.code, req.body.phone, req.body.status);
    res.redirect(`/desk/o/${c.ownerToken}?saved=1`);
  });

  // ---- Admin (Raise) ----
  app.get('/desk/admin', needAdmin, async (req, res) => {
    const centres = await db.deskCentres.find({ active: true }, { sort: { createdAt: -1 } });
    const sw = await db.kv.findOne({ key: 'deskReplies' }).catch(() => null);
    const on = (sw ? sw.value : 'on') !== 'off';
    const since = new Date(Date.now() - 7 * DAY);
    const stats = await Promise.all(centres.map((c) => centreStats(c.code, since)));
    const key = req.query.key ? `?key=${encodeURIComponent(req.query.key)}` : '';
    const msg = req.query.saved ? '<div class="box ok">Saved.</div>' : req.query.error ? `<div class="box err">${esc(req.query.error)}</div>` : '';
    res.send(shell('Enquiry Desk admin', `<h1>Enquiry Desk admin</h1>
<div class="muted">Desk number: ${config.wa.deskNumberId ? `+${esc(config.wa.displayNumbers.desk)} (connected)` : '<b>not connected yet</b>: set WA_PHONE_ID_DESK and WA_DISPLAY_DESK'}</div>${msg}
<div class="box">Desk replies are <b>${on ? 'ON' : 'OFF'}</b>. <form method="post" action="/desk/admin/switch${key}" class="inline"><input type="hidden" name="value" value="${on ? 'off' : 'on'}"><button class="small ${on ? 'light' : 'gold'}">Turn ${on ? 'off' : 'on'}</button></form>
<div class="muted">This switch is only for the desk number. It never changes the YNeet bot on 9443424064.</div></div>
<h2>Centres (${centres.length})</h2>
${centres.length ? `<div style="overflow-x:auto"><table><tr><th>Centre</th><th>Owner</th><th>Last 7 days</th><th>Links</th></tr>${centres.map((c, i) => `<tr><td><b>${esc(c.name)}</b><br><code>${esc(c.code)}</code>${c.paused ? ' · paused' : ''}</td><td>${esc(c.ownerName || '')}<br>+${esc(c.ownerPhone)}</td>
<td>${stats[i].enquiries} enquiries · ${stats[i].booked} demos · ${stats[i].joined} joined</td>
<td><a href="${esc(deskLink(c.code))}">Parent link</a><br><a href="/desk/o/${esc(c.ownerToken)}">Owner page</a></td></tr>`).join('')}</table></div>` : '<div class="box muted">No centres yet.</div>'}
<h2>WhatsApp templates</h2>${await templatesBox(key)}
<h2>Add a centre</h2>${centreForm({}, `/desk/admin/centre${key}`, true)}`));
  });
  async function templatesBox(key) {
    const list = await deskTemplateStatus().catch((e) => [{ name: 'all', language: '', status: 'error: ' + e.message }]);
    return `<div class="box"><div class="muted">Needed for reminders, follow-ups, owner alerts and the Monday report (messages sent more than 24 hours after the parent last wrote). Meta charges for each one sent.</div>
<table><tr><th>Template</th><th>Language</th><th>Status</th></tr>${list.map((t) => `<tr><td>${esc(t.name)}</td><td>${esc(t.language)}</td><td>${esc(t.status)}${t.reason && t.reason !== 'NONE' ? ` (${esc(t.reason)})` : ''}</td></tr>`).join('')}</table>
<form method="post" action="/desk/admin/templates${key}" style="margin-top:10px"><button class="small">Submit missing templates to Meta</button></form></div>`;
  }
  app.post('/desk/admin/templates', needAdmin, form, async (req, res) => {
    try { await submitDeskTemplates(); res.redirect(`/desk/admin?saved=1${req.query.key ? `&key=${encodeURIComponent(req.query.key)}` : ''}`); }
    catch (e) { res.redirect(`/desk/admin?error=${encodeURIComponent(e.message)}${req.query.key ? `&key=${encodeURIComponent(req.query.key)}` : ''}`); }
  });
  app.post('/desk/admin/centre', needAdmin, form, async (req, res) => {
    const key = req.query.key ? `&key=${encodeURIComponent(req.query.key)}` : '';
    try {
      const code = String(req.body.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (await db.deskCentres.findOne({ code })) throw new Error(`Code ${code} is already used`);
      await saveCentre({ ...req.body, paused: req.body.paused === '1' });
      res.redirect(`/desk/admin?saved=1${key}`);
    } catch (e) { res.redirect(`/desk/admin?error=${encodeURIComponent(e.message)}${key}`); }
  });
  app.post('/desk/admin/switch', needAdmin, form, async (req, res) => {
    const value = req.body.value === 'off' ? 'off' : 'on';
    await db.kv.updateOne({ key: 'deskReplies' }, { $set: { value, at: new Date() } }, { upsert: true });
    res.redirect(`/desk/admin?saved=1${req.query.key ? `&key=${encodeURIComponent(req.query.key)}` : ''}`);
  });
}
