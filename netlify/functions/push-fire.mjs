// Called by Upstash QStash at the scheduled time; sends the web push if the job is still current.
import { getStore } from '@netlify/blobs';
import webpush from 'web-push';
import { Receiver } from '@upstash/qstash';
import { json, env } from '../lib/auth.mjs';
import { vapidKeys } from './push.mjs';

// Verify the Upstash-Signature with Upstash's own receiver (current key, then next key).
async function verifyQStash(sig, raw) {
  if (!sig) return 'missing Upstash-Signature header';
  const receiver = new Receiver({ currentSigningKey: env('QSTASH_CURRENT_SIGNING_KEY'), nextSigningKey: env('QSTASH_NEXT_SIGNING_KEY') });
  try { await receiver.verify({ signature: sig, body: raw, clockTolerance: 60 }); return null; }
  catch (e) { return String(e.message || e).slice(0, 160); }
}

export default async (req) => {
  const raw = await req.text();
  const store = getStore({ name: 'liftlab-push', consistency: 'strong' });
  const log = (status, extra = {}) => store.setJSON('lastfire', { at: Date.now(), status, ...extra }).catch(() => {});
  const sigErr = await verifyQStash(req.headers.get('upstash-signature'), raw);
  if (sigErr) {
    const k = env('QSTASH_CURRENT_SIGNING_KEY');
    await log('bad signature', { body: `${sigErr} | key starts ${k.slice(0, 4)}…, length ${k.length}` });
    return json(401, { error: 'Bad signature' });
  }
  let msg; try { msg = JSON.parse(raw); } catch { return json(400, { error: 'Bad JSON' }); }
  const job = await store.get(`job:${msg.uid}`, { type: 'json' });
  if (!job || job.token !== msg.token) { await log('skipped: cancelled or replaced'); return json(200, { skipped: 'stale' }); }
  const sub = await store.get(`sub:${msg.uid}`, { type: 'json' });
  if (!sub) { await log('skipped: no subscription saved'); return json(200, { skipped: 'no subscription' }); }
  const keys = await vapidKeys(store);
  webpush.setVapidDetails(process.env.URL || 'mailto:liftlab@example.com', keys.publicKey, keys.privateKey);
  try {
    const r = await webpush.sendNotification(sub, JSON.stringify({ title: job.title, body: job.body, tag: job.tag }), { TTL: 120, urgency: 'high' });
    await log('sent to Apple', { code: r.statusCode });
  } catch (e) {
    if (e.statusCode === 404 || e.statusCode === 410) await store.delete(`sub:${msg.uid}`);
    console.error('push failed', e.statusCode, e.body);
    await log('Apple rejected', { code: e.statusCode, body: String(e.body || e.message).slice(0, 200) });
  }
  await store.delete(`job:${msg.uid}`);
  return json(200, { sent: true });
};
