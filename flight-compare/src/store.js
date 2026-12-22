const DAY = 86_400_000;
const SCHEMA = [
  'CREATE TABLE IF NOT EXISTS cache (key TEXT PRIMARY KEY, body TEXT NOT NULL, ts INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS searches (id TEXT PRIMARY KEY, ts INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS logins (ts INTEGER NOT NULL)',
  `CREATE TABLE IF NOT EXISTS watches (id TEXT PRIMARY KEY, query TEXT NOT NULL, label TEXT NOT NULL,
     target INTEGER NOT NULL, every INTEGER NOT NULL, created INTEGER NOT NULL,
     checked INTEGER, notified INTEGER, error TEXT)`,
  'CREATE TABLE IF NOT EXISTS points (watch TEXT NOT NULL, ts INTEGER NOT NULL, price INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS alerts (id TEXT PRIMARY KEY, watch TEXT NOT NULL, text TEXT NOT NULL, ts INTEGER NOT NULL, seen INTEGER NOT NULL DEFAULT 0)',
  'CREATE TABLE IF NOT EXISTS pushes (endpoint TEXT PRIMARY KEY, origin TEXT NOT NULL)',
];

let ready;
export function migrate(db) {
  ready ??= db.batch(SCHEMA.map((s) => db.prepare(s))).catch((e) => {
    ready = undefined;
    throw e;
  });
  return ready;
}

export class QuotaError extends Error {}

const limitOf = (env) => Number(env.SEARCH_LIMIT) || 230;

// 契約の更新日に左右されないよう、暦月ではなく直近31日で数える
export async function usage(env) {
  const row = await env.DB.prepare('SELECT COUNT(*) AS n FROM searches WHERE ts > ?')
    .bind(Date.now() - 31 * DAY)
    .first();
  return { used: row.n, limit: limitOf(env) };
}

// 数えるのと記録を1文で行い、同時に押しても上限を超えないようにする
async function reserve(env) {
  const id = crypto.randomUUID();
  const now = Date.now();
  const r = await env.DB.prepare(
    'INSERT INTO searches (id, ts) SELECT ?, ? WHERE (SELECT COUNT(*) FROM searches WHERE ts > ?) < ?',
  )
    .bind(id, now, now - 31 * DAY, limitOf(env))
    .run();
  if (!r.meta.changes) {
    throw new QuotaError(`直近31日の検索が上限の${limitOf(env)}回に達したため、止めました。古い検索から順に回数が戻ります。`);
  }
  return id;
}

export async function cached(env, key, ttl, fresh, load) {
  if (!fresh) {
    const hit = await env.DB.prepare('SELECT body, ts FROM cache WHERE key = ? AND ts > ?')
      .bind(key, Date.now() - ttl)
      .first();
    if (hit) return { ...JSON.parse(hit.body), fetched: hit.ts, cached: true };
  }
  const id = await reserve(env);
  let data;
  try {
    data = await load();
  } catch (e) {
    if (e.billed === false) await env.DB.prepare('DELETE FROM searches WHERE id = ?').bind(id).run();
    throw e;
  }
  const ts = Date.now();
  await env.DB.prepare('INSERT OR REPLACE INTO cache (key, body, ts) VALUES (?, ?, ?)')
    .bind(key, JSON.stringify(data), ts)
    .run();
  return { ...data, fetched: ts, cached: false };
}

export async function cleanup(env) {
  const now = Date.now();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM cache WHERE ts < ?').bind(now - DAY),
    env.DB.prepare('DELETE FROM searches WHERE ts < ?').bind(now - 40 * DAY),
    env.DB.prepare('DELETE FROM logins WHERE ts < ?').bind(now - DAY),
    env.DB.prepare('DELETE FROM alerts WHERE seen = 1 AND ts < ?').bind(now - 30 * DAY),
  ]);
}

export async function setting(env, key, make) {
  const get = () => env.DB.prepare('SELECT value FROM settings WHERE key = ?').bind(key).first();
  const row = await get();
  if (row) return JSON.parse(row.value);
  await env.DB.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)')
    .bind(key, JSON.stringify(await make()))
    .run();
  return JSON.parse((await get()).value);
}
