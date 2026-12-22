import { ProviderError, searchBooking, searchCalendar, searchExplore, searchFlights, searchReturn } from './serpapi.js';
import { QuotaError, cached, cleanup, migrate, usage } from './store.js';
import { publicKey, sendAll, validEndpoint } from './push.js';
import { FLIGHT_TTL, check, flightKey, runDue, today } from './watch.js';

const HOUR = 3_600_000;
const WATCH_BUDGET = 150; // 見張りだけで検索枠を使い切らないための上限（31日あたり）
const COOKIE = 'fc_session';

class BadRequest extends Error {}
const json = (data, status = 200, headers = {}) =>
  Response.json(data, { status, headers: { 'Cache-Control': 'no-store', ...headers } });

// ---- 入力の検査 ----
const airports = (v, name) => {
  if (!/^[A-Z]{3}(,[A-Z]{3}){0,4}$/.test(v ?? '')) throw new BadRequest(`${name}の空港を選んでください。`);
  return v;
};
const isDate = (v) =>
  /^\d{4}-\d\d-\d\d$/.test(v ?? '') && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().startsWith(v);
const date = (v, name, min) => {
  if (!isDate(v)) throw new BadRequest(`${name}を入力してください。`);
  if (v < min) throw new BadRequest(`${name}は${min}以降にしてください。`);
  return v;
};
const int = (v, name, min, max, fallback) => {
  if (v == null || v === '') return fallback;
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw new BadRequest(`${name}は${min}〜${max}で指定してください。`);
  return n;
};
const token = (v) => {
  if (typeof v !== 'string' || !v || v.length > 6000) throw new BadRequest('便を選び直してください。');
  return v;
};

function trip(p) {
  const out = date(p.out, '出発日', today());
  const q = {
    dep: airports(p.dep, '出発地'),
    arr: airports(p.arr, '目的地'),
    out,
    ret: p.ret ? date(p.ret, '帰りの日', out) : null,
    adults: int(p.adults, '人数', 1, 9, 1),
    cabin: int(p.cabin, '座席クラス', 1, 4, 1),
    stops: int(p.stops, '乗り継ぎ', 0, 3, 0),
    carry: p.carry === '1' || p.carry === true,
  };
  if (q.dep === q.arr) throw new BadRequest('出発地と目的地が同じです。');
  return q;
}

// ---- 合言葉 ----
const bytes = (s) => new TextEncoder().encode(s);
async function sessionValue(env) {
  const key = await crypto.subtle.importKey('raw', bytes(env.APP_PASSCODE), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, bytes('flight-compare-session-v1'));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
async function same(a, b) {
  const [x, y] = await Promise.all([a, b].map((s) => crypto.subtle.digest('SHA-256', bytes(String(s)))));
  const u = new Uint8Array(x);
  const v = new Uint8Array(y);
  return u.reduce((d, n, i) => d | (n ^ v[i]), 0) === 0;
}
async function login(req, env, url) {
  const since = Date.now() - HOUR / 4;
  const { n } = await env.DB.prepare('SELECT COUNT(*) AS n FROM logins WHERE ts > ?').bind(since).first();
  if (n >= 10) return json({ error: '間違いが続いたため止めています。15分ほど待ってください。' }, 429);
  const { passcode } = await readBody(req);
  if (!(await same(passcode, env.APP_PASSCODE))) {
    await env.DB.prepare('INSERT INTO logins (ts) VALUES (?)').bind(Date.now()).run();
    return json({ error: '合言葉が違います。' }, 401);
  }
  const secure = url.protocol === 'https:' ? '; Secure' : '';
  return json({ ok: true }, 200, {
    'Set-Cookie': `${COOKIE}=${await sessionValue(env)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=31536000${secure}`,
  });
}
async function signedIn(req, env) {
  const m = (req.headers.get('Cookie') ?? '').match(new RegExp(`(?:^|; )${COOKIE}=([^;]+)`));
  return Boolean(m) && same(m[1], await sessionValue(env));
}
async function readBody(req) {
  if (!req.headers.get('Content-Type')?.startsWith('application/json')) throw new BadRequest('送信の形式が違います。');
  try {
    const b = await req.json();
    if (b && typeof b === 'object') return b;
  } catch {}
  throw new BadRequest('送信の形式が違います。');
}

// ---- 見張り ----
async function listWatches(env) {
  const [w, p] = await env.DB.batch([
    env.DB.prepare('SELECT * FROM watches ORDER BY created DESC'),
    env.DB.prepare('SELECT watch, ts, price FROM points ORDER BY ts'),
  ]);
  return w.results.map((x) => ({
    id: x.id,
    label: x.label,
    query: JSON.parse(x.query),
    target: x.target,
    every: x.every,
    checked: x.checked,
    error: x.error,
    ended: JSON.parse(x.query).out < today(),
    points: p.results.filter((i) => i.watch === x.id).map((i) => [i.ts, i.price]),
  }));
}

async function addWatch(req, env) {
  const b = await readBody(req);
  const q = trip(b.query ?? {});
  const target = int(b.target, '目標の金額', 1000, 9_999_999, null);
  if (target == null) throw new BadRequest('目標の金額を入力してください。');
  const every = int(b.every, '調べる間隔', 1, 7, 1);
  const label = String(b.label ?? '').trim().slice(0, 60);
  if (!label) throw new BadRequest('名前を入力してください。');

  const active = (await listWatches(env)).filter((w) => !w.ended);
  const load = active.reduce((s, w) => s + 31 / w.every, 31 / every);
  if (load > WATCH_BUDGET) {
    throw new BadRequest('見張りが検索枠を使いすぎます。間隔を空けるか、別の見張りを削除してください。');
  }
  const watch = { id: crypto.randomUUID(), query: JSON.stringify(q), label, target, every, notified: null };
  await env.DB.prepare('INSERT INTO watches (id, query, label, target, every, created) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(watch.id, watch.query, label, target, every, Date.now())
    .run();
  // 直前の検索結果があればそれを最初の記録に使う（回数は減らない）
  try {
    await check(env, watch, false);
  } catch (e) {
    console.error('first check failed', e.message);
  }
  return json({ id: watch.id }, 201);
}

// ---- 振り分け ----
async function api(req, env, url) {
  if (!env.SERPAPI_KEY || !env.APP_PASSCODE || env.APP_PASSCODE.length < 8) {
    return json({ error: '初期設定が終わっていません。SERPAPI_KEY と、8文字以上の APP_PASSCODE を登録してください。' }, 503);
  }
  await migrate(env.DB);
  const path = url.pathname.slice(4);
  const route = `${req.method} ${path}`;
  if (route === 'POST /login') return login(req, env, url);
  if (!(await signedIn(req, env))) return json({ error: '合言葉を入力してください。', login: true }, 401);

  const p = Object.fromEntries(url.searchParams);
  const fresh = p.fresh === '1';
  switch (route) {
    case 'GET /state': {
      const alerts = await env.DB.prepare('SELECT id, text, ts FROM alerts WHERE seen = 0 ORDER BY ts DESC LIMIT 20').all();
      return json({ usage: await usage(env), alerts: alerts.results });
    }
    case 'GET /flights': {
      const q = trip(p);
      return json(await cached(env, flightKey(q), FLIGHT_TTL, fresh, () => searchFlights(env, q)));
    }
    // 便の選択トークンは長いので POST で受ける
    case 'POST /return':
    case 'POST /booking': {
      const b = await readBody(req);
      const q = trip(b.query ?? {});
      const t = token(b.token);
      const load = path === '/return' ? searchReturn : searchBooking;
      return json(await cached(env, `${path}:${JSON.stringify(q)}:${t}`, HOUR, false, () => load(env, q, t)));
    }
    case 'GET /calendar': {
      const month = `${p.month ?? ''}-01`;
      if (!isDate(month)) throw new BadRequest('月を選んでください。');
      const last = new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7), 0)).toISOString().slice(0, 10);
      if (last < today()) throw new BadRequest('過ぎた月は調べられません。');
      const q = {
        dep: airports(p.dep, '出発地'),
        arr: airports(p.arr, '目的地'),
        from: month < today() ? today() : month,
        to: last,
        days: int(p.days, '滞在日数', 0, 60, 0),
        adults: int(p.adults, '人数', 1, 9, 1),
        cabin: int(p.cabin, '座席クラス', 1, 4, 1),
        stops: int(p.stops, '乗り継ぎ', 0, 3, 0),
      };
      return json(await cached(env, `calendar:${JSON.stringify(q)}`, 12 * HOUR, fresh, () => searchCalendar(env, q)));
    }
    case 'GET /explore': {
      const q = {
        dep: airports(p.dep, '出発地'),
        budget: int(p.budget, '予算', 1000, 9_999_999, 0),
        month: int(p.month, '月', 0, 12, 0),
        length: int(p.length, '日数', 1, 3, 2),
        adults: int(p.adults, '人数', 1, 9, 1),
        stops: int(p.stops, '乗り継ぎ', 0, 3, 0),
      };
      return json(await cached(env, `explore:${JSON.stringify(q)}`, 12 * HOUR, fresh, () => searchExplore(env, q)));
    }
    case 'GET /watches':
      return json({ watches: await listWatches(env) });
    case 'POST /watches':
      return addWatch(req, env);
    case 'GET /alerts': {
      const r = await env.DB.prepare('SELECT id, text, ts FROM alerts WHERE seen = 0 ORDER BY ts DESC LIMIT 5').all();
      return json({ alerts: r.results });
    }
    case 'POST /alerts/seen':
      await env.DB.prepare('UPDATE alerts SET seen = 1').run();
      return json({ ok: true });
    case 'GET /push':
      return json({ key: await publicKey(env) });
    case 'POST /push': {
      const { endpoint } = await readBody(req);
      if (!validEndpoint(endpoint)) throw new BadRequest('この端末の通知には対応していません。');
      await env.DB.prepare('INSERT OR REPLACE INTO pushes (endpoint, origin) VALUES (?, ?)').bind(endpoint, url.origin).run();
      return json({ ok: true });
    }
    case 'POST /push/test':
      return json({ sent: await sendAll(env) });
  }
  const del = route.match(/^DELETE \/watches\/([0-9a-f-]{36})$/);
  if (del) {
    await env.DB.batch(
      ['DELETE FROM watches WHERE id = ?', 'DELETE FROM points WHERE watch = ?', 'DELETE FROM alerts WHERE watch = ?'].map((s) =>
        env.DB.prepare(s).bind(del[1]),
      ),
    );
    return json({ ok: true });
  }
  return json({ error: '見つかりません。' }, 404);
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(req);
    try {
      return await api(req, env, url);
    } catch (e) {
      if (e instanceof BadRequest) return json({ error: e.message }, 400);
      if (e instanceof QuotaError) return json({ error: e.message }, 429);
      if (e instanceof ProviderError) return json({ error: e.message }, 502);
      console.error(e);
      return json({ error: 'アプリ側で問題が起きました。やり直してください。' }, 500);
    }
  },
  async scheduled(_event, env) {
    await migrate(env.DB);
    await runDue(env);
    await cleanup(env);
  },
};
