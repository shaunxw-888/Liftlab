// Liftlab push: subscribe, and schedule / cancel a timer notification via Upstash QStash.
// The app calls "schedule" when it goes to the background with a timer running, and "cancel" when it returns.
import { getStore } from '@netlify/blobs';
import webpush from 'web-push';
import { json, verifyUser, env } from '../lib/auth.mjs';

const QSTASH_URL = () => (env('QSTASH_URL') || 'https://qstash.upstash.io').replace(/\/$/, '');

export async function vapidKeys(store) {
  let keys = await store.get('vapid', { type: 'json' });
  if (!keys) { keys = webpush.generateVAPIDKeys(); await store.setJSON('vapid', keys); }
  return keys;
}

async function cancelJob(store, uid) {
  const job = await store.get(`job:${uid}`, { type: 'json' });
  if (job?.msgId && env('QSTASH_TOKEN')) {
    await fetch(`${QSTASH_URL()}/v2/messages/${job.msgId}`, { method: 'DELETE', headers: { authorization: `Bearer ${env('QSTASH_TOKEN')}` } }).catch(() => {});
  }
  await store.delete(`job:${uid}`);
}

export default async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'POST only' });
  const user = await verifyUser(req).catch(() => null);
  if (!user) return json(401, { error: 'Sign-in expired. Close and reopen Liftlab, then try again.' });
  const uid = user.localId;
  const store = getStore({ name: 'liftlab-push', consistency: 'strong' });
  let body; try { body = await req.json(); } catch { return json(400, { error: 'Bad JSON' }); }

  if (body.action === 'vapid') return json(200, { publicKey: (await vapidKeys(store)).publicKey });

  if (body.action === 'subscribe') {
    if (!body.subscription?.endpoint) return json(400, { error: 'No subscription' });
    await store.setJSON(`sub:${uid}`, body.subscription);
    return json(200, { ok: true });
  }

  if (body.action === 'status') {
    return json(200, { subscribed: !!(await store.get(`sub:${uid}`)), job: await store.get(`job:${uid}`, { type: 'json' }), lastfire: await store.get('lastfire', { type: 'json' }), env: { url: !!process.env.URL, qurl: env('QSTASH_URL') || '(default)', token: !!env('QSTASH_TOKEN'), cur: !!env('QSTASH_CURRENT_SIGNING_KEY'), next: !!env('QSTASH_NEXT_SIGNING_KEY') } });
  }
  if (body.action === 'cancel') { await cancelJob(store, uid); return json(200, { ok: true }); }

  if (body.action === 'schedule') {
    if (!env('QSTASH_TOKEN')) return json(500, { error: 'QSTASH_TOKEN not set in Netlify' });
    const at = Number(body.at); if (!at || at < Date.now() - 5000) return json(400, { error: 'Bad time' });
    await cancelJob(store, uid);
    const token = Math.random().toString(36).slice(2);
    const dest = `${process.env.URL}/.netlify/functions/push-fire`;
    const r = await fetch(`${QSTASH_URL()}/v2/publish/${dest}`, {
      method: 'POST',
      headers: { authorization: `Bearer ${env('QSTASH_TOKEN')}`, 'content-type': 'application/json', 'Upstash-Not-Before': String(Math.ceil(at / 1000)), 'Upstash-Retries': '1' },
      body: JSON.stringify({ uid, token })
    });
    if (!r.ok) return json(502, { error: `QStash ${r.status}: ${(await r.text()).slice(0, 200)}` });
    const { messageId } = await r.json();
    await store.setJSON(`job:${uid}`, { msgId: messageId, token, title: String(body.title || 'Liftlab').slice(0, 80), body: String(body.body || '').slice(0, 160), tag: String(body.tag || 'timer') });
    return json(200, { ok: true });
  }
  return json(400, { error: 'Unknown action' });
};
