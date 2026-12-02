// Client side of timer notifications: subscribe once, then schedule when the app is hidden
// with a timer running, and cancel when it comes back.
import { auth } from './store.js';

let idToken = null, tokenAt = 0;
async function freshToken() {
  const u = auth.currentUser; if (!u) return null;
  if (!idToken || Date.now() - tokenAt > 30 * 60e3) { idToken = await u.getIdToken(); tokenAt = Date.now(); }
  return idToken;
}
setInterval(() => { freshToken().catch(() => {}); }, 10 * 60e3);

const call = (body, token, keepalive = false) => fetch('/.netlify/functions/push', {
  method: 'POST', keepalive, headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify(body)
});

export const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
export const isStandalone = () => window.navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
export const pushEnabled = () => pushSupported() && Notification.permission === 'granted' && localStorage.getItem('liftlab.push') === '1';

const b64ToBytes = (b64) => { const s = atob((b64 + '='.repeat((4 - b64.length % 4) % 4)).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(s, c => c.charCodeAt(0)); };

export async function enablePush() {
  if (!pushSupported()) throw new Error('This browser does not support notifications. Open Liftlab from your home screen.');
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error('Notifications were not allowed. You can allow them in iPhone Settings › Notifications › Liftlab.');
  const token = await freshToken();
  const r = await call({ action: 'vapid' }, token); if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'Server error');
  const { publicKey } = await r.json();
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (sub) await sub.unsubscribe().catch(() => {});
  sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(publicKey) });
  const s = await call({ action: 'subscribe', subscription: sub.toJSON() }, token);
  if (!s.ok) throw new Error((await s.json().catch(() => ({}))).error || 'Could not save subscription');
  localStorage.setItem('liftlab.push', '1');
}
export function disablePush() { localStorage.removeItem('liftlab.push'); }

export async function testPush() {
  const token = await freshToken();
  const r = await call({ action: 'schedule', at: Date.now() + 8000, title: 'Liftlab test', body: 'Notifications are working.', tag: 'test' }, token);
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || `Error ${r.status}`);
}

let scheduled = false;
// getTimer() returns { at, title, body } for the next timer ending, or null.
export function initPushLifecycle(getTimer) {
  freshToken().catch(() => {});
  const onHide = () => {
    if (!pushEnabled() || !idToken) return;
    const t = getTimer(); if (!t || t.at - Date.now() < 3000) return;
    scheduled = true; call({ action: 'schedule', ...t, tag: 'timer' }, idToken, true).catch(() => {});
  };
  const onShow = () => {
    if (!scheduled || !idToken) return;
    scheduled = false; call({ action: 'cancel' }, idToken, true).catch(() => {});
  };
  document.addEventListener('visibilitychange', () => document.hidden ? onHide() : onShow());
  window.addEventListener('pagehide', onHide);
}

export async function pushStatus() {
  const r = await call({ action: 'status' }, await freshToken());
  return r.json();
}
