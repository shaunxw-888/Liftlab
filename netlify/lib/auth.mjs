// Shared helpers for Liftlab functions.
const FIREBASE_WEB_KEY = 'AIzaSyDlwHFcbEGgx-_k3AKaIkSohdQoH1aDqew';

export const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

// Verify a Firebase ID token and return the user, or null.
export async function verifyUser(req) {
  const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  if (!token) return null;
  const r = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${FIREBASE_WEB_KEY}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ idToken: token })
  });
  if (!r.ok) return null;
  return (await r.json()).users?.[0] || null;
}

// Read an env var, tolerating quotes pasted from a .env snippet.
export const env = (k) => (process.env[k] || '').trim()
  .replace(/^export\s+/, '').replace(/^[A-Z0-9_]+\s*=\s*/, '') // tolerate a whole `NAME=value` line pasted as the value
  .trim().replace(/^["']|["']$/g, '');
