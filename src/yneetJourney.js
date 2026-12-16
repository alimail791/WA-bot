// YNeet free trial → paid plan. Once a day (11:15 AM IST) each trial student gets at most one
// message for the stage they are in, built from their real activity in app.yneet.in.
// The trial is 7 days from Dec 2026 (14 for referred friends); older 30-day trials still run out
// with their own dates, so the 30-day stages stay for trials 20+ days long.
//   d3   day 2–4 (day 3–5 on a 30-day trial), only if they haven't practised or taken a test yet
//   d7   day 7–9   week-1 summary + weakest chapter          (trials of 20+ days only)
//   d20  day 20–22 10 days left, mock score so far           (trials of 20+ days only)
//   d2   trial ends in 2 days (India calendar days), what they did + plans
//   d1   trial ends tomorrow
//   ended  0–3 days after the trial ended without a plan
// Inside WhatsApp's 24-hour window it's a free message with a button; outside it, an approved
// template: TEMPLATE_YNEET_TRIAL_<STAGE> (see README), and for d2/d1 the yneet_trial_ending
// template (src/trialTemplates.js, submitted to Meta automatically). No template → nothing is sent.
// Each stage goes out once per student (kv key yneet-trial:<userId>:<stage>).
import { db } from './store.js';
import { send } from './providers/index.js';
import { within24h } from './engine.js';
import * as yneet from './yneetBridge.js';
import { DAY } from './util.js';
import { istDaysLeft, whenText, trialTemplate } from './trialTemplates.js';

const APP = () => process.env.YNEET_APP_URL || 'https://app.yneet.in';
const JUNIOR = ['6th', '7th', '8th'];

export function stageFor(c, now = Date.now()) {
  const start = new Date(c.startDate).getTime();
  const day = Math.floor((now - start) / DAY);
  const end = c.endDate ? new Date(c.endDate).getTime() : null;
  if (end && now >= end) return now - end < 3 * DAY ? 'ended' : null;
  const left = end ? istDaysLeft(end, now) : null;
  if (left === 1) return 'd1';
  if (left === 2) return 'd2';
  const long = end && end - start >= 20 * DAY; // a 30-day trial from before Dec 2026
  if (long && day >= 20 && day <= 22) return 'd20';
  if (long && day >= 7 && day <= 9) return 'd7';
  if (long ? day >= 3 && day <= 5 : day >= 2 && day <= 4) return 'd3';
  return null;
}

const first = (name) => String(name || '').trim().split(/\s+/)[0] || 'there';
const waPhone = (p) => { const d = String(p || '').replace(/\D/g, '').slice(-10); return d.length === 10 ? '91' + d : null; };

// Text for the free (in-window) message, and params for the template (same order as the README).
export function compose(stage, name, s, left = null) {
  const n = first(name);
  const pricing = `${APP()}/pricing`;
  switch (stage) {
    case 'd3': return {
      text: `Hi ${n}, your YNeet free trial is on, but you haven't taken a test yet.\n\nStart with one 20-minute chapter test. You'll see your score and every explanation straight away.`,
      url: APP(), label: 'Take a chapter test', params: [n],
    };
    case 'd7': {
      const acc = s.accuracy != null ? `${s.accuracy}%` : '-';
      const weak = s.weakChapter || 'your weakest chapter';
      return {
        text: `Week 1 done, ${n}!\n\nYou solved ${s.solved} questions with ${acc} accuracy.${s.weakChapter ? `\nWeakest chapter: ${s.weakChapter}.` : ''}\n\nPractise ${weak} today. 20 minutes is enough.`,
        url: `${APP()}/practice`, label: 'Practise now', params: [n, String(s.solved), acc, weak],
      };
    }
    case 'd20': {
      const score = s.latestMock != null ? `${s.firstMock} → ${s.latestMock}/720` : s.firstMock != null ? `${s.firstMock}/720` : 'not taken yet';
      return {
        text: `${n}, 10 days left in your YNeet free trial.\n\nFull mock score: ${score}.\nTake one full NEET mock this week to see how far you've come.`,
        url: `${APP()}/mock`, label: 'Start a full mock', params: [n, score],
      };
    }
    case 'd2':
    case 'd1': {
      const when = whenText(left ?? (stage === 'd1' ? 1 : 2));
      return {
        text: `${n}, your YNeet free trial ends ${when}.\n\nIn your trial: ${s.activeDays} days studied, ${s.tests} tests.\n\nKeep going:\n• ₹399 for 1 month (Class 11–12)\n• or choose your months\n• ₹3,199 for a full year\n\nYour mistakes, notes and streak stay saved.`,
        url: pricing, label: 'See plans', params: [n, when, String(s.activeDays), String(s.tests)],
      };
    }
    case 'ended': return {
      text: `${n}, your YNeet free trial has ended.\n\nYour tests, mistake notebook and streak are saved. Pick a plan to carry on from where you stopped.`,
      url: pricing, label: 'Continue YNeet', params: [n],
    };
    default: return null;
  }
}

export async function yneetTrialJourney(now = Date.now()) {
  if (!yneet.enabled()) return { sent: 0, skipped: 0 };
  const list = await yneet.trialCandidates();
  let sent = 0, skipped = 0;
  for (const c of list) {
    if (JUNIOR.includes(c.classLevel)) continue;
    const stage = stageFor(c, now);
    const phone = waPhone(c.phone);
    if (!stage || !phone) continue;
    const key = `yneet-trial:${c.userId}:${stage}`;
    if (await db.kv.findOne({ key })) continue;
    const s = await yneet.trialStats(c.userId, new Date(c.startDate));
    if (!s) continue;
    if (stage === 'd3' && (s.solved > 0 || s.tests > 0)) { await db.kv.insertOne({ key, at: new Date(now), skipped: 'active' }); continue; }
    const u = await db.users.findOne({ product: 'yneet', phone });
    if (u?.optedOut) { await db.kv.insertOne({ key, at: new Date(now), skipped: 'opted-out' }); continue; }
    const left = c.endDate ? istDaysLeft(c.endDate, now) : null;
    const m = compose(stage, c.name, s, left);
    const tpl = stage === 'd2' || stage === 'd1'
      ? await trialTemplate('yneet')
      : process.env[`TEMPLATE_YNEET_TRIAL_${stage.toUpperCase()}`];
    const promo = (stage !== 'd2' && stage !== 'd1') && now; // trial-ending reminders are never capped
    let res;
    try {
      if (u && within24h(u)) res = await send('yneet', phone, { type: 'link', text: m.text, url: m.url, label: m.label, promo });
      else if (tpl) res = await send('yneet', phone, { type: 'template', name: tpl, params: m.params, direct: true, promo });
      else { skipped++; continue; } // no template yet: try again tomorrow while the stage window is open
    } catch (e) { res = { ok: false, status: 'error', body: e.message }; }
    if (res && res.ok === false) { console.warn('[yneet-trial] send failed', stage, phone, res.status, String(res.body || '').slice(0, 200)); skipped++; continue; }
    await db.kv.insertOne({ key, at: new Date(now), stage });
    await db.events.insertOne({ product: 'yneet', phone, type: 'trial_nudge', stage, at: new Date(now) });
    sent++;
  }
  return { sent, skipped };
}

// Dry run for the start-up log: how many trial students are in each stage, and one stats lookup,
// so a broken query shows up in the logs on deploy instead of at 11:15 the next morning.
export async function previewTrialJourney(now = Date.now()) {
  if (!yneet.enabled()) return null;
  const list = await yneet.trialCandidates();
  const stages = {};
  let sample = null;
  for (const c of list) {
    const st = stageFor(c, now) || 'none';
    stages[st] = (stages[st] || 0) + 1;
    if (!sample && st !== 'none') sample = c;
  }
  const s = sample ? await yneet.trialStats(sample.userId, new Date(sample.startDate)) : null;
  return { trialStudents: list.length, withPhone: list.filter((c) => waPhone(c.phone)).length, stages, sampleStats: s && { ...s, weakChapter: s.weakChapter ? 'yes' : 'no' } };
}
