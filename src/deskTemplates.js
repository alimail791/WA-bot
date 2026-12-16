// WhatsApp templates the Enquiry Desk uses outside the 24-hour window. Templates belong to the WhatsApp
// Business Account (WA_WABA_ID), so the desk number can use them once Meta approves them.
// Nothing is submitted automatically: the owner presses "Submit templates to Meta" on /desk/admin.
import { config } from './config.js';

const qr = (titles) => ({ type: 'BUTTONS', buttons: titles.map((text) => ({ type: 'QUICK_REPLY', text })) });
const body = (text, example) => ({ type: 'BODY', text, example: { body_text: [example] } });

export const DESK_TEMPLATES = [
  {
    name: 'desk_owner_alert', language: 'en', category: 'UTILITY',
    components: [body('New enquiry for {{1}}.\nParent: {{2}}\nClass and course: {{3}}\n{{4}}\n\nYour desk page lists every enquiry.', ['Sri Academy', 'Priya (+919876543210)', 'Class 12, NEET', 'Booked a demo class: Mon 22 Dec, 5 PM.'])],
  },
  {
    name: 'desk_demo_reminder', language: 'en', category: 'UTILITY',
    components: [body('Reminder from {{1}}: your free demo class is on {{2}}. Send CHANGE to pick another time.', ['Sri Academy', 'Mon 22 Dec, 5 PM'])],
  },
  {
    name: 'desk_demo_reminder', language: 'ta', category: 'UTILITY',
    components: [body('{{1}} நினைவூட்டல்: உங்கள் இலவச டெமோ வகுப்பு {{2}}. வேறு நேரம் வேண்டுமென்றால் CHANGE என்று அனுப்பவும்.', ['Sri Academy', 'திங்கள் 22 Dec, 5 PM'])],
  },
  {
    name: 'desk_followup_1', language: 'en', category: 'MARKETING',
    components: [body('Hello {{1}}, thank you for attending the free demo class at {{2}}. Would you like to reserve a seat for your child?', ['Priya', 'Sri Academy']), qr(['Yes, I want to join', 'Not now', 'Stop promotions'])],
  },
  {
    name: 'desk_followup_1', language: 'ta', category: 'MARKETING',
    components: [body('வணக்கம் {{1}}, {{2}}-ல் இலவச டெமோ வகுப்புக்கு வந்ததற்கு நன்றி. உங்கள் குழந்தைக்கு ஒரு இடம் பதிவு செய்யட்டுமா?', ['Priya', 'Sri Academy']), qr(['ஆம், சேர விரும்புகிறேன்', 'இப்போது வேண்டாம்', 'Stop promotions'])],
  },
  {
    name: 'desk_followup_3', language: 'en', category: 'MARKETING',
    components: [body('Hello {{1}}, checking in from {{2}}. Do you have any questions before you decide on admission? Reply here, or tap a button.', ['Priya', 'Sri Academy']), qr(['Yes, I want to join', 'Not now', 'Stop promotions'])],
  },
  {
    name: 'desk_followup_3', language: 'ta', category: 'MARKETING',
    components: [body('வணக்கம் {{1}}, {{2}}-லிருந்து விசாரிக்கிறோம். சேர்க்கை பற்றி முடிவு செய்வதற்கு முன் ஏதாவது கேள்வி உள்ளதா? இங்கே பதில் அனுப்பவும்.', ['Priya', 'Sri Academy']), qr(['ஆம், சேர விரும்புகிறேன்', 'இப்போது வேண்டாம்', 'Stop promotions'])],
  },
  {
    name: 'desk_followup_7', language: 'en', category: 'MARKETING',
    components: [body('Hello {{1}}, this is our last message about admission at {{2}}. If you would like to join, tap Yes and the centre will call you.', ['Priya', 'Sri Academy']), qr(['Yes, I want to join', 'Not now', 'Stop promotions'])],
  },
  {
    name: 'desk_followup_7', language: 'ta', category: 'MARKETING',
    components: [body('வணக்கம் {{1}}, {{2}}-ல் சேர்க்கை பற்றிய எங்கள் கடைசி மெசேஜ் இது. சேர விரும்பினால் ஆம் என்பதை தொடவும், சென்டர் உங்களை அழைக்கும்.', ['Priya', 'Sri Academy']), qr(['ஆம், சேர விரும்புகிறேன்', 'இப்போது வேண்டாம்', 'Stop promotions'])],
  },
  {
    name: 'desk_weekly_report', language: 'en', category: 'UTILITY',
    components: [body('Weekly enquiry report for {{1}} (last 7 days)\nEnquiries: {{2}}\nDemo classes booked: {{3}}\nJoined: {{4}}\nWaiting for a decision: {{5}}\n\nSee every parent here: {{6}}\n\nRaise Enquiry Desk', ['Sri Academy', '14', '6', '2', '5', 'https://wa.example.in/desk/o/abc'])],
  },
];

async function graph(url, opts = {}) {
  const r = await fetch(url, { ...opts, headers: { Authorization: `Bearer ${config.wa.token}`, 'Content-Type': 'application/json' } });
  const j = await r.json().catch(() => ({}));
  return { ok: r.ok, status: r.status, j, err: j?.error?.message || '' };
}

// Current status of each desk template: APPROVED, PENDING, REJECTED or MISSING
export async function deskTemplateStatus() {
  if (!config.wa.token || !config.wa.wabaId) return DESK_TEMPLATES.map((t) => ({ name: t.name, language: t.language, status: 'not configured' }));
  const r = await graph(`${config.wa.apiBase}/${config.wa.wabaId}/message_templates?fields=name,language,status,rejected_reason&limit=200`);
  const have = r.ok ? r.j?.data || [] : [];
  return DESK_TEMPLATES.map((t) => {
    const h = have.find((x) => x.name === t.name && x.language === t.language);
    return { name: t.name, language: t.language, status: h ? h.status : r.ok ? 'MISSING' : `error: ${r.err}`, reason: h?.rejected_reason };
  });
}

// Submit the ones that are missing. Returns the status list afterwards.
export async function submitDeskTemplates() {
  const now = await deskTemplateStatus();
  for (const t of DESK_TEMPLATES) {
    const cur = now.find((x) => x.name === t.name && x.language === t.language);
    if (cur && cur.status !== 'MISSING') continue;
    const r = await graph(`${config.wa.apiBase}/${config.wa.wabaId}/message_templates`, { method: 'POST', body: JSON.stringify(t) });
    if (!r.ok) console.error(`[desk] template ${t.name}/${t.language}: ${r.err}`);
  }
  return deskTemplateStatus();
}
