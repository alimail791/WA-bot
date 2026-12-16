// Coaching-centre Enquiry Desk: one WhatsApp number (WA_PHONE_ID_DESK) answers parents for many centres.
// Parents arrive through a centre's link (wa.me/<desk>?text=Hi%20<CODE>), pick Tamil or English, give the
// class and course, read fees / batches / location, book a free demo class or ask to talk to the centre.
// The owner gets an alert for each booked demo and each question, a reminder goes the evening before a
// demo, follow-ups go on day 1, 3 and 7 after it, and every Monday the owner gets a report.
// It never touches 9443424064 or the YNeet / TestMandi / ClassCoach flows, and has its own on/off switch.
import { db } from './store.js';
import { send } from './providers/index.js';
import { config } from './config.js';
import { HOUR, DAY, token as newToken, waLink } from './util.js';

export const PRODUCT = 'desk';
const IST = 5.5 * HOUR;

// ---------- words, Tamil and English ----------
const T = {
  en: {
    pickCentre: 'Hello! This is the enquiry desk for coaching centres. Please tap your coaching centre\'s WhatsApp link, or send its code, for example: HI SRIACAD',
    lang: (c) => `Welcome to ${c}! Which language do you prefer?`,
    cls: 'Which class is the student in?',
    course: 'Which course are you looking for?',
    menu: (c) => `What would you like to know about ${c}?`,
    menuBtn: 'Choose',
    fees: 'Fees', batches: 'Batches and timings', location: 'Location', demo: 'Book a free demo class', talk: 'Talk to the centre',
    feesNone: 'The centre will share the fees with you directly.',
    batchesNone: 'The centre will share the batch timings with you directly.',
    locNone: 'The centre will share the address with you directly.',
    after: 'Anything else?',
    pickSlot: 'Choose a time for the free demo class:',
    noSlots: 'No demo slots are open this week. I\'ve asked the centre to contact you.',
    booked: (c, when, addr) => `Booked! Your free demo class at ${c} is on ${when}.${addr ? `\n\nAddress: ${addr}` : ''}\n\nI'll remind you the evening before. Send CHANGE to pick another time.`,
    askQ: 'Please type your question. I\'ll pass it to the centre and they will reply to you.',
    handed: (c) => `Thank you. I've shared your question with ${c}. They will contact you soon.`,
    notSure: 'I\'ll show you the options. For anything else, choose "Talk to the centre".',
    remind: (c, when) => `Reminder: your free demo class at ${c} is ${when}. Send CHANGE to pick another time.`,
    yesThanks: (c) => `Great! I've told ${c} you'd like to join. They will contact you to complete the admission.`,
    noThanks: 'Thank you for letting us know. You can message here anytime if you change your mind.',
    stopped: 'You won\'t get any more messages from this desk. Send START to turn them back on.',
    started: 'Messages are on again.',
    off: 'Thank you! The centre will reply to you soon.',
    classes: ['Class 6 to 8', 'Class 9 or 10', 'Class 11', 'Class 12', 'Repeater / long term', 'Other'],
    menuWord: 'Menu',
  },
  ta: {
    pickCentre: 'வணக்கம்! இது கோச்சிங் சென்டர்களுக்கான விசாரணை மையம். உங்கள் சென்டரின் WhatsApp லிங்கை தொடவும், அல்லது அதன் குறியீட்டை அனுப்பவும், உதாரணம்: HI SRIACAD',
    lang: (c) => `${c}-க்கு வரவேற்கிறோம்! எந்த மொழி வேண்டும்?`,
    cls: 'மாணவர் எந்த வகுப்பில் படிக்கிறார்?',
    course: 'எந்த கோர்ஸ் வேண்டும்?',
    menu: (c) => `${c} பற்றி என்ன தெரிந்துகொள்ள வேண்டும்?`,
    menuBtn: 'தேர்வு செய்க',
    fees: 'கட்டணம்', batches: 'பேட்ச் & நேரம்', location: 'முகவரி', demo: 'இலவச டெமோ வகுப்பு', talk: 'சென்டருடன் பேச',
    feesNone: 'கட்டண விவரங்களை சென்டர் உங்களுக்கு நேரடியாக அனுப்பும்.',
    batchesNone: 'பேட்ச் நேரங்களை சென்டர் உங்களுக்கு நேரடியாக அனுப்பும்.',
    locNone: 'முகவரியை சென்டர் உங்களுக்கு நேரடியாக அனுப்பும்.',
    after: 'வேறு ஏதாவது?',
    pickSlot: 'இலவச டெமோ வகுப்புக்கு ஒரு நேரத்தை தேர்வு செய்யவும்:',
    noSlots: 'இந்த வாரம் டெமோ நேரம் இல்லை. உங்களை தொடர்புகொள்ள சென்டரிடம் சொல்லியிருக்கிறோம்.',
    booked: (c, when, addr) => `பதிவு செய்யப்பட்டது! ${c}-ல் உங்கள் இலவச டெமோ வகுப்பு: ${when}.${addr ? `\n\nமுகவரி: ${addr}` : ''}\n\nமுந்தைய நாள் மாலை நினைவூட்டுவோம். வேறு நேரம் வேண்டுமென்றால் CHANGE என்று அனுப்பவும்.`,
    askQ: 'உங்கள் கேள்வியை டைப் செய்யவும். அதை சென்டருக்கு அனுப்புகிறோம், அவர்கள் பதில் அளிப்பார்கள்.',
    handed: (c) => `நன்றி. உங்கள் கேள்வியை ${c}-க்கு அனுப்பியுள்ளோம். விரைவில் தொடர்புகொள்வார்கள்.`,
    notSure: 'விருப்பங்களை காட்டுகிறேன். வேறு எதற்கும் "சென்டருடன் பேச" என்பதை தேர்வு செய்யவும்.',
    remind: (c, when) => `நினைவூட்டல்: ${c}-ல் உங்கள் இலவச டெமோ வகுப்பு ${when}. வேறு நேரம் வேண்டுமென்றால் CHANGE என்று அனுப்பவும்.`,
    yesThanks: (c) => `மிக்க மகிழ்ச்சி! நீங்கள் சேர விரும்புவதை ${c}-க்கு தெரிவித்துள்ளோம். சேர்க்கையை முடிக்க அவர்கள் தொடர்புகொள்வார்கள்.`,
    noThanks: 'தெரிவித்ததற்கு நன்றி. மனம் மாறினால் எப்போது வேண்டுமானாலும் இங்கே மெசேஜ் செய்யலாம்.',
    stopped: 'இனி இந்த மையத்திலிருந்து மெசேஜ் வராது. மீண்டும் வேண்டுமென்றால் START என்று அனுப்பவும்.',
    started: 'மெசேஜ்கள் மீண்டும் இயக்கப்பட்டன.',
    off: 'நன்றி! சென்டர் விரைவில் பதில் அளிக்கும்.',
    classes: ['6 முதல் 8 வகுப்பு', '9 அல்லது 10 வகுப்பு', '11 வகுப்பு', '12 வகுப்பு', 'ரிபீட்டர் / லாங் டெர்ம்', 'மற்றவை'],
    menuWord: 'மெனு',
  },
};
const DAYS_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DAYS_TA = ['ஞாயிறு', 'திங்கள்', 'செவ்வாய்', 'புதன்', 'வியாழன்', 'வெள்ளி', 'சனி'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// ---------- helpers ----------
export const normPhone = (p) => {
  const d = String(p || '').replace(/\D/g, '');
  return d.length === 10 ? '91' + d : d;
};
const istParts = (t) => {
  const d = new Date(t + IST);
  return { y: d.getUTCFullYear(), m: d.getUTCMonth(), day: d.getUTCDate(), dow: d.getUTCDay(), h: d.getUTCHours(), min: d.getUTCMinutes() };
};
// A Date for an IST wall-clock time
const istAt = (y, m, day, h, min) => new Date(Date.UTC(y, m, day, h, min) - IST);
export function whenLabel(date, lang = 'en') {
  const p = istParts(+new Date(date));
  const hh = p.h % 12 || 12;
  const time = `${hh}${p.min ? ':' + String(p.min).padStart(2, '0') : ''} ${p.h < 12 ? 'AM' : 'PM'}`;
  return `${(lang === 'ta' ? DAYS_TA : DAYS_EN)[p.dow]} ${p.day} ${MONTHS[p.m]}, ${time}`;
}

// "Mon-Sat 17:00, Sun 10:00 11:30" -> [{ days:[1..6], times:['17:00'] }, { days:[0], times:['10:00','11:30'] }]
export function parseSlots(spec) {
  const out = [];
  for (const part of String(spec || '').split(/[,;\n]/).map((s) => s.trim()).filter(Boolean)) {
    const times = (part.match(/\b\d{1,2}:\d{2}\b/g) || []).filter((t) => { const [h, m] = t.split(':').map(Number); return h < 24 && m < 60; });
    const dayPart = part.replace(/\b\d{1,2}:\d{2}\b/g, '').trim();
    const idx = (s) => DAYS_EN.findIndex((d) => d.toLowerCase() === s.slice(0, 3).toLowerCase());
    let days = [];
    for (const tok of dayPart.split(/\s+/).filter(Boolean)) {
      const range = tok.split('-');
      if (range.length === 2 && idx(range[0]) >= 0 && idx(range[1]) >= 0) {
        for (let i = idx(range[0]); ; i = (i + 1) % 7) { days.push(i); if (i === idx(range[1])) break; }
      } else if (idx(tok) >= 0) days.push(idx(tok));
      else if (/^daily$/i.test(tok)) days = [0, 1, 2, 3, 4, 5, 6];
    }
    if (days.length && times.length) out.push({ days: [...new Set(days)], times });
  }
  return out;
}
export const slotsText = (slots) => (slots || []).map((s) => `${s.days.map((d) => DAYS_EN[d]).join(' ')} ${s.times.join(' ')}`).join(', ');

// Next demo times in the coming 7 days, at least 3 hours from now, at most 9
export function upcomingSlots(centre, now = Date.now()) {
  const out = [];
  for (let i = 0; i < 8 && out.length < 9; i++) {
    const p = istParts(now + i * DAY);
    for (const s of centre.demoSlots || []) {
      if (!s.days.includes(p.dow)) continue;
      for (const t of s.times) {
        const [h, m] = t.split(':').map(Number);
        const at = istAt(p.y, p.m, p.day, h, m);
        if (+at > now + 3 * HOUR && out.length < 9) out.push(at);
      }
    }
  }
  return out.sort((a, b) => a - b).slice(0, 9);
}

// Scheduled jobs do nothing until the desk number is connected (the simulator always runs them)
const deskLive = () => config.provider === 'sim' || !!config.wa.deskNumberId;
const within24h = (enq, now = Date.now()) => { const t = enq?.lastInboundAt ? new Date(enq.lastInboundAt).getTime() : 0; return t > 0 && t <= now && now - t < 23.5 * HOUR; };
const out = (phone, msg) => send(PRODUCT, phone, msg);
const say = (phone, text) => out(phone, { type: 'text', text });
// Templates must go straight to Meta on the desk number (not through AiSensy), so `direct`
const tpl = (phone, name, lang, params, buttons) => out(phone, { type: 'template', name, lang: lang === 'ta' ? 'ta' : 'en', params, ...(buttons ? { buttons } : {}), direct: true });

// Owner links use Raise's own address (DESK_BASE_URL, e.g. https://bot.raiseacademy.in), not the Railway one
export const deskBase = () => (process.env.DESK_BASE_URL || config.baseUrl).replace(/\/$/, '');
export const deskLink = (code) => waLink(config.wa.displayNumbers.desk, `Hi ${code}`);

async function repliesOn() {
  const row = await db.kv.findOne({ key: 'deskReplies' }).catch(() => null);
  return (row ? row.value : 'on') !== 'off';
}

async function centreByCode(code) {
  return code ? db.deskCentres.findOne({ code: String(code).toUpperCase(), active: true }) : null;
}
// A known centre code anywhere in the message ("Hi SRIACAD", "sriacad")
async function centreInText(text) {
  const words = String(text || '').toUpperCase().match(/[A-Z0-9]{3,16}/g) || [];
  for (const w of words) {
    if (['HI', 'HELLO', 'MENU', 'START', 'STOP', 'CHANGE', 'YES'].includes(w)) continue;
    const c = await centreByCode(w);
    if (c) return c;
  }
  return null;
}

async function saveEnq(enq, patch) {
  return db.deskEnquiries.updateOne({ centreCode: enq.centreCode, phone: enq.phone }, { $set: { ...patch, updatedAt: new Date() } });
}

// ---------- owner alerts ----------
async function alertOwner(centre, enq, what) {
  const owner = normPhone(centre.ownerPhone);
  if (!owner) return;
  const who = `${enq.name || 'Parent'} (+${enq.phone})`;
  const detail = [enq.cls, enq.course].filter(Boolean).join(', ') || '-';
  // utility template desk_owner_alert: "New enquiry for {{1}}: {{2}}, {{3}}. {{4}}"
  await tpl(owner, 'desk_owner_alert', 'en', [centre.name, who, detail, what]);
  await db.deskEnquiries.updateOne({ centreCode: enq.centreCode, phone: enq.phone }, { $push: { alerts: { what, at: new Date() } } });
}

// ---------- conversation ----------
async function showLang(enq, centre) {
  await saveEnq(enq, { state: 'lang' });
  return out(enq.phone, { type: 'buttons', text: `${T.en.lang(centre.name)}\n${T.ta.lang(centre.name)}`, buttons: [{ id: 'desk:lang:ta', title: 'தமிழ்' }, { id: 'desk:lang:en', title: 'English' }] });
}
async function showClass(enq) {
  const L = T[enq.lang || 'en'];
  await saveEnq(enq, { state: 'class' });
  return out(enq.phone, { type: 'list', text: L.cls, button: L.menuBtn, sections: [{ title: L.cls.slice(0, 24), rows: L.classes.map((c, i) => ({ id: `desk:cls:${i}`, title: c })) }] });
}
async function showCourse(enq, centre) {
  const L = T[enq.lang || 'en'];
  const courses = (centre.courses || []).filter(Boolean);
  if (courses.length <= 1) {
    await saveEnq(enq, { course: courses[0] || '' });
    return showMenu({ ...enq, course: courses[0] || '' }, centre);
  }
  await saveEnq(enq, { state: 'course' });
  return out(enq.phone, { type: 'list', text: L.course, button: L.menuBtn, sections: [{ title: 'Courses', rows: courses.slice(0, 10).map((c, i) => ({ id: `desk:course:${i}`, title: c })) }] });
}
async function showMenu(enq, centre, intro) {
  const L = T[enq.lang || 'en'];
  await saveEnq(enq, { state: 'menu' });
  return out(enq.phone, {
    type: 'list', text: intro || L.menu(centre.name), button: L.menuBtn,
    sections: [{ title: centre.name.slice(0, 24), rows: [
      { id: 'desk:demo', title: L.demo }, { id: 'desk:fees', title: L.fees }, { id: 'desk:batches', title: L.batches },
      { id: 'desk:location', title: L.location }, { id: 'desk:talk', title: L.talk },
    ] }],
  });
}
async function showSlots(enq, centre) {
  const L = T[enq.lang || 'en'];
  const slots = upcomingSlots(centre);
  if (!slots.length) {
    await saveEnq(enq, { status: enq.status === 'joined' ? 'joined' : 'handoff', state: 'menu' });
    await alertOwner(centre, enq, 'Wants a demo class, but no demo times are open. Please call.');
    return say(enq.phone, L.noSlots);
  }
  await saveEnq(enq, { state: 'slot', offeredSlots: slots.map((d) => d.toISOString()) });
  return out(enq.phone, { type: 'list', text: L.pickSlot, button: L.menuBtn, sections: [{ title: 'Demo', rows: slots.map((d, i) => ({ id: `desk:slot:${i}`, title: whenLabel(d, enq.lang).slice(0, 24) })) }] });
}

async function answer(enq, centre, key) {
  const L = T[enq.lang || 'en'];
  const field = { fees: [centre.fees, L.feesNone], batches: [centre.batches, L.batchesNone], location: [[centre.address, centre.mapUrl].filter(Boolean).join('\n'), L.locNone] }[key];
  await say(enq.phone, field[0] || field[1]);
  await db.deskEnquiries.updateOne({ centreCode: enq.centreCode, phone: enq.phone }, { $push: { asked: key } });
  return showMenu(enq, centre, L.after);
}

const KEYWORDS = [
  [/fee|fees|cost|price|amount|கட்டண|பணம்|ஃபீஸ்|பீஸ்/i, 'fees'],
  [/batch|time|timing|schedule|class time|நேர|பேட்ச்/i, 'batches'],
  [/where|address|location|map|route|முகவரி|எங்கே|இடம்/i, 'location'],
  [/demo|trial|free class|டெமோ/i, 'demo'],
];

// One inbound message on the desk number: { from, name, text, replyId }
export async function handleInbound(ev) {
  const phone = normPhone(ev.from);
  const text = String(ev.text || '').trim();
  const replyId = ev.replyId && String(ev.replyId).startsWith('desk') ? String(ev.replyId) : '';
  const typed = replyId ? '' : text;
  const upper = typed.toUpperCase();
  const now = new Date();
  const stopTapped = /^stop/i.test(String(ev.replyId || '')) || /^stop promotions$/i.test(text);

  // Which centre: a code in the message wins, else the centre this parent last talked to
  let centre = await centreInText(typed);
  let enq;
  if (centre) {
    enq = await db.deskEnquiries.updateOne(
      { centreCode: centre.code, phone },
      { $set: { lastInboundAt: now, updatedAt: now, ...(ev.name ? { name: ev.name } : {}) }, $setOnInsert: { createdAt: now, status: 'new', state: 'lang', asked: [], alerts: [], followStep: 0, optedOut: false } },
      { upsert: true },
    );
  } else {
    const last = await db.deskEnquiries.find({ phone }, { sort: { updatedAt: -1 }, limit: 1 });
    enq = last[0] || null;
    centre = enq ? await centreByCode(enq.centreCode) : null;
    if (enq) enq = await saveEnq(enq, { lastInboundAt: now, ...(ev.name ? { name: ev.name } : {}) });
  }
  await db.events.insertOne({ product: PRODUCT, phone, type: 'in', data: { centre: centre?.code || '', text: typed.slice(0, 200), replyId }, at: now });

  if (!(await repliesOn())) return null; // desk switched off on /desk/admin: read and keep, answer nobody
  if (!centre || !enq) return say(phone, `${T.en.pickCentre}\n\n${T.ta.pickCentre}`);
  const L = T[enq.lang || 'en'];

  if (upper === 'STOP' || stopTapped) { await saveEnq(enq, { optedOut: true, status: enq.status === 'joined' ? 'joined' : 'stopped' }); return say(phone, L.stopped); }
  if (upper === 'START' && enq.optedOut) { enq = await saveEnq(enq, { optedOut: false, status: enq.demoAt ? 'demo_booked' : 'new' }); await say(phone, L.started); }

  // Owner turned the desk off for this centre, or the whole desk is paused: stay quiet but keep the message
  if (centre.paused) return enq.state === 'handoff_wait' ? null : say(phone, L.off);

  // Restart with this centre whenever a code was sent
  if (await centreInText(typed)) return enq.lang ? showClass(enq) : showLang(enq, centre);

  // Replies to follow-up templates (quick-reply payloads) or typed YES / NO
  if (replyId === 'desk:yes' || (/^(yes|ஆம்|சேர)/i.test(typed) && enq.followStep > 0)) {
    await saveEnq(enq, { status: 'wants_to_join', state: 'menu' });
    await alertOwner(centre, enq, 'Replied YES: wants to join. Please call to complete the admission.');
    return say(phone, L.yesThanks(centre.name));
  }
  if (replyId === 'desk:no' || (/^(no|இல்லை)$/i.test(typed) && enq.followStep > 0)) {
    await saveEnq(enq, { status: 'not_joined', state: 'menu' });
    return say(phone, L.noThanks);
  }

  if (replyId.startsWith('desk:lang:')) { enq = await saveEnq(enq, { lang: replyId.split(':')[2] === 'ta' ? 'ta' : 'en' }); return showClass(enq); }
  if (replyId.startsWith('desk:cls:')) {
    const i = Number(replyId.split(':')[2]);
    enq = await saveEnq(enq, { cls: T.en.classes[i] || '' });
    return showCourse(enq, centre);
  }
  if (replyId.startsWith('desk:course:')) {
    const i = Number(replyId.split(':')[2]);
    enq = await saveEnq(enq, { course: (centre.courses || [])[i] || '' });
    return showMenu(enq, centre);
  }
  if (replyId === 'desk:demo' || upper === 'CHANGE') return showSlots(enq, centre);
  if (replyId.startsWith('desk:slot:')) {
    const iso = (enq.offeredSlots || [])[Number(replyId.split(':')[2])];
    if (!iso || new Date(iso) < new Date(Date.now() + HOUR)) return showSlots(enq, centre);
    const changed = !!enq.demoAt;
    enq = await saveEnq(enq, { demoAt: new Date(iso), status: 'demo_booked', state: 'menu', remindedAt: null, followStep: 0, offeredSlots: [] });
    await say(phone, L.booked(centre.name, whenLabel(iso, enq.lang), centre.address || ''));
    await alertOwner(centre, enq, `${changed ? 'Changed demo class to' : 'Booked a demo class:'} ${whenLabel(iso, 'en')}.`);
    return null;
  }
  if (['desk:fees', 'desk:batches', 'desk:location'].includes(replyId)) return answer(enq, centre, replyId.split(':')[1]);
  if (replyId === 'desk:talk') { await saveEnq(enq, { state: 'question' }); return say(phone, L.askQ); }

  // Typed text
  if (enq.state === 'question' && typed) {
    await saveEnq(enq, { state: 'handoff_wait', status: ['demo_booked', 'joined', 'wants_to_join'].includes(enq.status) ? enq.status : 'handoff', lastQuestion: typed.slice(0, 300) });
    await alertOwner(centre, enq, `Question: "${typed.slice(0, 300)}"`);
    return say(phone, L.handed(centre.name));
  }
  if (!enq.lang) return showLang(enq, centre);
  if (!enq.cls) return showClass(enq);
  if (/^(menu|hi|hello|மெனு)$/i.test(typed) || enq.state === 'handoff_wait') {
    if (enq.state === 'handoff_wait' && !/^(menu|hi|hello|மெனு)$/i.test(typed)) {
      // They are talking to the centre now: pass the message on instead of answering
      await alertOwner(centre, enq, `Message: "${typed.slice(0, 300)}"`);
      return say(phone, L.handed(centre.name));
    }
    return showMenu(enq, centre);
  }
  const hit = KEYWORDS.find(([re]) => re.test(typed));
  if (hit) return hit[1] === 'demo' ? showSlots(enq, centre) : answer(enq, centre, hit[1]);
  return showMenu(enq, centre, L.notSure);
}

// ---------- scheduled jobs ----------
// Reminder once: from 6 PM IST the evening before a demo on the next day, or any time (9 AM to 8 PM)
// on the day itself for a demo booked the same day. Never less than 1 hour before.
const istDayKey = (t) => { const p = istParts(+new Date(t)); return `${p.y}-${p.m}-${p.day}`; };
export async function remindDemos(now = Date.now()) {
  if (!deskLive()) return 0;
  const h = istParts(now).h;
  if (h < 9 || h >= 20) return 0;
  const due = await db.deskEnquiries.find({ status: 'demo_booked', remindedAt: null, optedOut: false, demoAt: { $gte: new Date(now + HOUR), $lte: new Date(now + 40 * HOUR) } });
  let n = 0;
  for (const enq of due) {
    const sameDay = istDayKey(enq.demoAt) === istDayKey(now);
    const nextDay = istDayKey(enq.demoAt) === istDayKey(now + DAY);
    if (!sameDay && !(nextDay && h >= 18)) continue;
    const centre = await centreByCode(enq.centreCode);
    if (!centre || centre.paused) continue;
    const when = whenLabel(enq.demoAt, enq.lang);
    if (within24h(enq, now)) await say(enq.phone, T[enq.lang || 'en'].remind(centre.name, when));
    else await tpl(enq.phone, 'desk_demo_reminder', enq.lang, [centre.name, when]);
    await saveEnq(enq, { remindedAt: new Date(now) });
    n++;
  }
  return n;
}

// Follow-ups 1, 3 and 7 days after the demo, 10 AM to 7 PM IST, until the parent decides or the owner marks it
const FOLLOW_DAYS = [1, 3, 7];
export async function followUps(now = Date.now()) {
  if (!deskLive()) return 0;
  const h = istParts(now).h;
  if (h < 10 || h >= 19) return 0;
  const open = await db.deskEnquiries.find({ status: { $in: ['demo_booked', 'attended'] }, optedOut: false, demoAt: { $lte: new Date(now) } });
  let n = 0;
  for (const enq of open) {
    const step = enq.followStep || 0;
    if (step >= FOLLOW_DAYS.length) continue;
    // Calendar days in IST since the demo day: day 1 = the next day, whatever time the demo was
    const daysSince = Math.floor((now + IST) / DAY) - Math.floor((+new Date(enq.demoAt) + IST) / DAY);
    if (daysSince < FOLLOW_DAYS[step]) continue;
    const centre = await centreByCode(enq.centreCode);
    if (!centre || centre.paused) continue;
    const name = enq.name || (enq.lang === 'ta' ? 'பெற்றோர்' : 'Parent');
    // marketing templates desk_followup_1/_3/_7 with Yes / No / Stop quick replies
    await tpl(enq.phone, `desk_followup_${FOLLOW_DAYS[step]}`, enq.lang, [name, centre.name], ['desk:yes', 'desk:no', 'Stop promotions']);
    await saveEnq(enq, { followStep: step + 1, lastFollowAt: new Date(now) });
    n++;
  }
  return n;
}

export async function centreStats(code, since) {
  const rows = await db.deskEnquiries.find({ centreCode: code });
  const recent = rows.filter((r) => new Date(r.createdAt) >= since);
  return {
    enquiries: recent.length,
    demos: rows.filter((r) => r.demoAt && new Date(r.demoAt) >= since && new Date(r.demoAt) <= new Date()).length,
    booked: recent.filter((r) => r.demoAt).length,
    joined: rows.filter((r) => r.status === 'joined' && r.joinedAt && new Date(r.joinedAt) >= since).length,
    waiting: rows.filter((r) => ['demo_booked', 'attended', 'wants_to_join', 'handoff'].includes(r.status)).length,
  };
}

// Monday 9 AM: one report per centre owner (utility template desk_weekly_report)
export async function weeklyReports(now = Date.now()) {
  if (!deskLive()) return 0;
  const since = new Date(now - 7 * DAY);
  const centres = await db.deskCentres.find({ active: true });
  for (const c of centres) {
    const s = await centreStats(c.code, since);
    const link = `${deskBase()}/desk/o/${c.ownerToken}`;
    // "{{1}}: last 7 days. Enquiries {{2}}, demos booked {{3}}, joined {{4}}, waiting for a decision {{5}}. Details: {{6}}"
    await tpl(normPhone(c.ownerPhone), 'desk_weekly_report', 'en', [c.name, s.enquiries, s.booked, s.joined, s.waiting, link]);
  }
  return centres.length;
}

// ---------- centres ----------
export async function saveCentre(input, existing) {
  const code = String(input.code || existing?.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 16);
  if (code.length < 3) throw new Error('Code must be 3 to 16 letters or digits');
  if (['HI', 'HELLO', 'MENU', 'START', 'STOP', 'CHANGE', 'YES'].includes(code)) throw new Error('Choose another code');
  const name = String(input.name ?? existing?.name ?? '').trim().slice(0, 60);
  if (!name) throw new Error('Centre name is required');
  const ownerPhone = normPhone(input.ownerPhone ?? existing?.ownerPhone);
  if (!/^91[6-9]\d{9}$/.test(ownerPhone)) throw new Error('Owner WhatsApp must be a 10-digit Indian mobile number');
  const doc = {
    code, name, ownerPhone,
    ownerName: String(input.ownerName ?? existing?.ownerName ?? '').trim().slice(0, 60),
    fees: String(input.fees ?? existing?.fees ?? '').trim().slice(0, 900),
    batches: String(input.batches ?? existing?.batches ?? '').trim().slice(0, 900),
    address: String(input.address ?? existing?.address ?? '').trim().slice(0, 300),
    mapUrl: String(input.mapUrl ?? existing?.mapUrl ?? '').trim().slice(0, 300),
    courses: (input.courses != null ? String(input.courses).split(',') : existing?.courses || []).map((s) => s.trim().slice(0, 24)).filter(Boolean).slice(0, 10),
    demoSlots: input.demoSlots != null ? parseSlots(input.demoSlots) : existing?.demoSlots || [],
    paused: input.paused != null ? !!input.paused : !!existing?.paused,
    active: true,
  };
  if (existing && existing.code !== code) throw new Error('The code cannot be changed');
  return db.deskCentres.updateOne({ code }, { $set: doc, $setOnInsert: { createdAt: new Date(), ownerToken: newToken(), plan: 'pilot' } }, { upsert: true });
}

export async function seedDemoCentre() {
  if (await db.deskCentres.findOne({ code: 'DEMO' })) return;
  await saveCentre({
    code: 'DEMO', name: 'Demo Academy', ownerPhone: '9000000001', ownerName: 'Owner',
    fees: 'NEET long term: Rs 60,000 a year (2 instalments)\nClass 11-12 NEET + boards: Rs 45,000 a year',
    batches: 'Morning: 6:30 to 8:30 AM\nEvening: 5:00 to 7:30 PM\nSunday test: 10:00 AM',
    address: '12, Main Road, Avadi, Chennai', courses: 'NEET, JEE, Boards', demoSlots: 'Mon-Sat 17:00, Sun 10:00',
  });
}
