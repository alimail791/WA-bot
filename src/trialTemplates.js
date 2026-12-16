// WhatsApp templates for the "free trial ends in 2 days / tomorrow" reminders (Dec 2026, when the
// YNeet trial went to 7 days and the ClassCoach trial to 7 days / 4 days for institutes).
// Submitted to Meta automatically at start-up (like cc_yneet_weekly) and used once APPROVED.
// TEMPLATE_YNEET_TRIAL_ENDING / TEMPLATE_CC_TRIAL_ENDING override the name if you make your own.
import { config } from './config.js';

const IST_MS = 5.5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const istDate = (t) => new Date(new Date(t).getTime() + IST_MS).toISOString().slice(0, 10);
/** Whole India calendar days from now until `end` (0 = today, 1 = tomorrow). */
export const istDaysLeft = (end, now = Date.now()) => Math.round((Date.parse(istDate(end)) - Date.parse(istDate(now))) / DAY_MS);
export const whenText = (left) => (left <= 0 ? 'today' : left === 1 ? 'tomorrow' : `in ${left} days`);

export const TEMPLATES = {
  yneet: {
    env: 'TEMPLATE_YNEET_TRIAL_ENDING',
    def: {
      name: 'yneet_trial_ending',
      language: 'en',
      category: 'UTILITY',
      components: [
        {
          type: 'BODY',
          text: 'Hi {{1}}, your YNeet free trial ends {{2}}.\n\nIn your trial: {{3}} days studied, {{4}} tests taken. Your tests, mistake notebook and streak stay saved.\n\nChoose a plan to keep full access to every mock test and PYQ.',
          example: { body_text: [['Priya', 'tomorrow', '4', '6']] },
        },
        { type: 'BUTTONS', buttons: [{ type: 'URL', text: 'See plans', url: 'https://app.yneet.in/pricing' }] },
      ],
    },
  },
  // Weekly YNeet parent report (Sunday 6 PM, src/nudges.js). Was waiting for a TEMPLATE_PARENT_REPORT
  // that was never set, so no report went out; now submitted here and used once Meta approves it.
  parent: {
    env: 'TEMPLATE_PARENT_REPORT',
    def: {
      name: 'yneet_parent_report',
      language: 'en',
      category: 'UTILITY',
      components: [
        {
          type: 'BODY',
          text: 'Weekly YNeet report for {{1}}:\n\n• Daily quizzes: {{2}}\n• Mock tests: {{3}}\n• Best mock score: {{4}}\n• Chapters to revise: {{5}}\n\nYou get this because your child added your number on YNeet. Reply STOP to stop these reports.',
          example: { body_text: [['Priya', '5', '1', '512/720', 'Thermodynamics, Genetics']] },
        },
      ],
    },
  },
  classcoach: {
    env: 'TEMPLATE_CC_TRIAL_ENDING',
    def: {
      name: 'cc_trial_ending',
      language: 'en',
      category: 'UTILITY',
      components: [
        {
          type: 'BODY',
          text: 'Hi {{1}}, your ClassCoach free trial ends {{2}}.\n\nYour classes, tests and student results stay saved. Choose a plan to keep making AI tests and adding students.',
          example: { body_text: [['Ravi', 'tomorrow']] },
        },
        { type: 'BUTTONS', buttons: [{ type: 'URL', text: 'See plans', url: 'https://www.classcoach.in/upgrade' }] },
      ],
    },
  },
};

const graph = async (path, opts = {}) => {
  const res = await fetch(`${config.wa.apiBase}/${path}`, { ...opts, headers: { Authorization: `Bearer ${config.wa.token}`, 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(20000) });
  const j = await res.json().catch(() => ({}));
  if (!res.ok || j.error) throw new Error(j.error?.error_user_msg || j.error?.message || String(res.status));
  return j;
};

const cache = {};
async function status(key, force = false) {
  const { def } = TEMPLATES[key];
  const c = cache[key];
  if (!force && c && Date.now() - c.at < 30 * 60e3) return c.value;
  if (config.provider !== 'meta' || !config.wa.token || !config.wa.wabaId) return 'not-configured';
  const j = await graph(`${config.wa.wabaId}/message_templates?name=${def.name}&fields=name,status,language,rejected_reason`);
  const hit = (j.data || []).find((x) => x.name === def.name && x.language === def.language);
  cache[key] = { at: Date.now(), value: hit ? hit.status : 'missing' };
  return cache[key].value;
}

/** Template name to send for this product's trial reminder, or null if none is usable yet. */
export async function trialTemplate(key) {
  const own = process.env[TEMPLATES[key].env];
  if (own) return own;
  return (await status(key).catch(() => 'unknown')) === 'APPROVED' ? TEMPLATES[key].def.name : null;
}

/** Start-up: submit any template Meta doesn't have yet. */
export async function ensureTrialTemplates() {
  for (const key of Object.keys(TEMPLATES)) {
    if (process.env[TEMPLATES[key].env]) continue;
    try {
      let s = await status(key, true);
      if (s === 'missing') {
        const r = await graph(`${config.wa.wabaId}/message_templates`, { method: 'POST', body: JSON.stringify(TEMPLATES[key].def) });
        s = r.status || 'PENDING';
        cache[key] = { at: Date.now(), value: s };
      }
      console.log(`[trial-templates] ${TEMPLATES[key].def.name}: ${s}`);
    } catch (e) {
      console.warn(`[trial-templates] ${TEMPLATES[key].def.name}: ${e.message}`);
    }
  }
}
