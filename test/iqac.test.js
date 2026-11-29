// IQAC One bridge: faculty photos/files go to IQAC One; everyone else keeps the normal bot.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const iqac = await import('../src/iqacBridge.js');
const { parseWebhook } = await import('../src/providers/meta.js');

const forwarded = [];
iqac.setImpl({
  isFaculty: async (phone) => phone === '919000011111',
  forward: async (p) => { forwarded.push(p); return { reply: 'Saved under NAAC Attribute 2' }; },
});
const helpers = () => {
  const replies = [];
  return { replies, reply: async (t) => replies.push(t), downloadMedia: async () => ({ buffer: Buffer.from('jpg'), mime: 'image/jpeg' }) };
};

test('webhook parser keeps media but leaves text empty for the normal flows', () => {
  const [ev] = parseWebhook({ entry: [{ changes: [{ value: { metadata: { phone_number_id: 'P' }, messages: [
    { from: '919000011111', id: 'm1', type: 'image', image: { id: 'MEDIA1', mime_type: 'image/jpeg', caption: 'FDP certificate' } }] } }] }] });
  assert.equal(ev.text, '');
  assert.deepEqual(ev.media, { id: 'MEDIA1', mime: 'image/jpeg', filename: '', caption: 'FDP certificate' });
});

test('faculty photo is forwarded with its caption and the reply is sent', async () => {
  const h = helpers();
  const took = await iqac.intercept({ from: '919000011111', id: 'm1', text: '', media: { id: 'MEDIA1', mime: 'image/jpeg', caption: 'FDP certificate' } }, h);
  assert.equal(took, true);
  assert.equal(forwarded.at(-1).text, 'FDP certificate');
  assert.equal(forwarded.at(-1).mime, 'image/jpeg');
  assert.ok(forwarded.at(-1).media_base64);
  assert.deepEqual(h.replies, ['Saved under NAAC Attribute 2']);
});

test('photo from a student (not faculty) stays with the normal bot', async () => {
  const n = forwarded.length;
  const took = await iqac.intercept({ from: '918888800000', text: '', media: { id: 'X', mime: 'image/jpeg', caption: '' } }, helpers());
  assert.equal(took, false);
  assert.equal(forwarded.length, n);
});

test('ordinary text is never forwarded', async () => {
  assert.equal(await iqac.intercept({ from: '919000011111', text: 'MENU' }, helpers()), false);
});

test('a message starting with IQAC is forwarded without the prefix', async () => {
  const took = await iqac.intercept({ from: '919000011111', text: 'IQAC: NSS camp today, 84 donors' }, helpers());
  assert.equal(took, true);
  assert.equal(forwarded.at(-1).text, 'NSS camp today, 84 donors');
});
