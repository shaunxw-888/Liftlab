// Called by Upstash QStash at the scheduled time; sends the web push if the job is still current.
import { getStore } from '@netlify/blobs';
import webpush from 'web-push';
import { createHmac, createHash } from 'node:crypto';
import { json } from '../lib/auth.mjs';
import { vapidKeys } from './push.mjs';

const b64u = (b) => Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const norm = (s) => String(s || '').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

// Verify the Upstash-Signature JWT (HS256) against the current or next signing key.
function verifyQStash(sig, raw) {
  const parts = (sig || '').split('.'); if (parts.length !== 3) return false;
  const keys = [process.env.QSTASH_CURRENT_SIGNING_KEY, process.env.QSTASH_NEXT_SIGNING_KEY].filter(Boolean);
  const ok = keys.some(k => b64u(createHmac('sha256', k).update(`${parts[0]}.${parts[1]}`).digest()) === norm(parts[2]));
  if (!ok) return false;
  let claims; try { claims = JSON.parse(Buffer.from(parts[1], 'base64').toString()); } catch { return false; }
  const now = Date.now() / 1000;
  if (claims.iss !== 'Upstash' || (claims.exp && now > claims.exp + 60) || (claims.nbf && now < claims.nbf - 60)) return false;
  return norm(claims.body) === b64u(createHash('sha256').update(raw).digest());
}

export default async (req) => {
  const raw = await req.text();
  if (!verifyQStash(req.headers.get('upstash-signature'), raw)) return json(401, { error: 'Bad signature' });
  let msg; try { msg = JSON.parse(raw); } catch { return json(400, { error: 'Bad JSON' }); }
  const store = getStore('liftlab-push');
  const job = await store.get(`job:${msg.uid}`, { type: 'json' });
  if (!job || job.token !== msg.token) return json(200, { skipped: 'stale' });
  const sub = await store.get(`sub:${msg.uid}`, { type: 'json' });
  if (!sub) return json(200, { skipped: 'no subscription' });
  const keys = await vapidKeys(store);
  webpush.setVapidDetails(process.env.URL || 'mailto:liftlab@example.com', keys.publicKey, keys.privateKey);
  try {
    await webpush.sendNotification(sub, JSON.stringify({ title: job.title, body: job.body, tag: job.tag }), { TTL: 120, urgency: 'high' });
  } catch (e) {
    if (e.statusCode === 404 || e.statusCode === 410) await store.delete(`sub:${msg.uid}`);
    console.error('push failed', e.statusCode, e.body);
  }
  await store.delete(`job:${msg.uid}`);
  return json(200, { sent: true });
};
