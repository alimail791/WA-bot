import { config } from './config.js';
import { connect } from './store.js';
import { createApp } from './app.js';
import { seed } from './seed.js';
import { startCron } from './nudges.js';
import * as tmSync from './testmandiSync.js';
import { ensureNeetBank } from './bank.js';
import * as yneetBridge from './yneetBridge.js';
import * as ccBridge from './classcoachBridge.js';

await connect();
if (config.store === 'memory' || process.env.SEED_SAMPLE === 'true') {
  const withTests = config.store === 'memory';
  if (await seed({ withTests })) console.log(withTests ? 'Loaded sample questions and tests' : 'Loaded sample questions');
}
if (config.store === 'memory') await (await import('./desk.js')).seedDemoCentre(); // "Hi DEMO" in the simulator
try { await ensureNeetBank(); } catch (e) { console.error('[bank] could not load NEET bank', e); }
if (process.env.YNEET_DATABASE_URL) {
  yneetBridge.check()
    .then((r) => console.log(`[yneet] linked to app.yneet.in: ${JSON.stringify(r)}`))
    .catch((e) => console.error(`[yneet] could not reach app.yneet.in database: ${e.message}`));
}
if (ccBridge.enabled()) {
  ccBridge.check()
    .then((r) => console.log(`[classcoach] link to classcoach.in: ${r}`))
    .catch((e) => console.error(`[classcoach] could not reach classcoach.in: ${e.message}`));
}
// WhatsApp sign-in codes: make sure the "otp_code" authentication template exists (Meta approves it).
import('./otp.js').then((m) => m.ensureTemplate())
  .then((st) => console.log(`[otp] WhatsApp code template: ${st}`))
  .catch((e) => console.error('[otp] template setup failed:', e.message));
if (config.enableCron) startCron();
import('./yneetJourney.js').then((m) => m.previewTrialJourney())
  .then((r) => r && console.log('[yneet-trial] journey preview', JSON.stringify(r)))
  .catch((e) => console.error('[yneet-trial] journey preview failed', e.message));
import('./vasulbookLifecycle.js').then((m) => m.previewLifecycle())
  .then((r) => r && console.log('[vasulbook] lifecycle preview', JSON.stringify(r)))
  .catch((e) => console.error('[vasulbook] could not reach www.vasulbook.com', e.message));
import('./yneetLifecycle.js').then((m) => m.previewLifecycle())
  .then((r) => r && console.log('[yneet-life] lifecycle preview', JSON.stringify(r)))
  .catch((e) => console.error('[yneet-life] lifecycle preview failed', e.message));
import('./tmLifecycle.js').then((m) => m.previewLifecycle())
  .then((r) => r && console.log('[tm-life] preview', JSON.stringify(r)))
  .catch((e) => console.error('[tm-life] preview failed', e.message));
import('./classcoachJourney.js').then((m) => m.previewJourney())
  .then((r) => r && console.log('[cc-journey] preview', JSON.stringify(r)))
  .catch((e) => console.error('[cc-journey] preview failed', e.message));
import('./ccYneetPromo.js').then((m) => m.ensureTemplate())
  .catch((e) => console.error('[cc-yneet-promo] template check failed', e.message));
import('./ccFlyPromo.js').then((m) => m.ensureTemplate())
  .catch((e) => console.error('[cc-fly-promo] template check failed', e.message));
import('./magnets.js').then((m) => m.ensureMagnetTemplates())
  .then((st) => console.log('[magnets] follow-up templates', JSON.stringify(st)))
  .catch((e) => console.error('[magnets] template setup failed:', e.message));
import('./trialTemplates.js').then((m) => m.ensureTrialTemplates())
  .catch((e) => console.error('[trial-templates] template check failed', e.message));
if (tmSync.enabled() && config.store === 'mongo') tmSync.startSync(Number(process.env.TESTMANDI_SYNC_MINUTES || 15));

createApp().listen(config.port, () => {
  console.log(`wa-engine on ${config.baseUrl} · provider=${config.provider} · store=${config.store}`);
  if (config.provider === 'sim') console.log(`Simulator: ${config.baseUrl}/sim`);
  if (config.secret === 'dev-secret-change-me' && config.store === 'mongo') console.warn('⚠️  Set APP_SECRET before going live');
  if (config.adminKey === 'admin-dev-key' && config.store === 'mongo') console.warn('⚠️  Set ADMIN_KEY before going live');
});
