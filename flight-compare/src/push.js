import { setting } from './store.js';

// 本文なしの Web Push を送る。文面は端末側（sw.js）が /api/alerts から取りにいくので、
// 通知サービスに旅程や価格を渡さずに済む。
const HOSTS = /(^|\.)(push\.apple\.com|fcm\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com)$/;

const b64 = (bytes) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const text = (s) => new TextEncoder().encode(s);
const EC = { name: 'ECDSA', namedCurve: 'P-256' };

export function validEndpoint(endpoint) {
  try {
    const u = new URL(endpoint);
    return u.protocol === 'https:' && HOSTS.test(u.hostname);
  } catch {
    return false;
  }
}

const keys = (env) =>
  setting(env, 'vapid', async () => {
    const pair = await crypto.subtle.generateKey(EC, true, ['sign', 'verify']);
    return {
      publicKey: b64(await crypto.subtle.exportKey('raw', pair.publicKey)),
      privateKey: await crypto.subtle.exportKey('jwk', pair.privateKey),
    };
  });

export const publicKey = async (env) => (await keys(env)).publicKey;

export async function authorization(env, endpoint, origin) {
  const k = await keys(env);
  const key = await crypto.subtle.importKey('jwk', k.privateKey, EC, false, ['sign']);
  const head = b64(text(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const claims = b64(
    text(
      JSON.stringify({
        aud: new URL(endpoint).origin,
        exp: Math.floor(Date.now() / 1000) + 12 * 3600,
        sub: origin,
      }),
    ),
  );
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, text(`${head}.${claims}`));
  return `vapid t=${head}.${claims}.${b64(sig)}, k=${k.publicKey}`;
}

export async function sendAll(env) {
  const { results } = await env.DB.prepare('SELECT endpoint, origin FROM pushes').all();
  let sent = 0;
  for (const { endpoint, origin } of results) {
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { Authorization: await authorization(env, endpoint, origin), TTL: '86400', Urgency: 'high' },
      });
      if (res.ok) sent++;
      else console.error('push failed', res.status);
      if (res.status === 404 || res.status === 410) {
        await env.DB.prepare('DELETE FROM pushes WHERE endpoint = ?').bind(endpoint).run();
      }
    } catch (e) {
      console.error('push failed', String(e));
    }
  }
  return sent;
}
