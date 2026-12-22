import { searchFlights } from './serpapi.js';
import { cached } from './store.js';
import { sendAll } from './push.js';

const HOUR = 3_600_000;
export const FLIGHT_TTL = 3 * HOUR;
export const today = () => new Date(Date.now() + 9 * HOUR).toISOString().slice(0, 10); // 日本時間
export const flightKey = (q) => `flights:${JSON.stringify(q)}`;
const yen = (n) => `${n.toLocaleString('ja-JP')}円`;

export async function check(env, watch, fresh) {
  const q = JSON.parse(watch.query);
  const now = Date.now();
  let r;
  try {
    r = await cached(env, flightKey(q), FLIGHT_TTL, fresh, () => searchFlights(env, q));
  } catch (e) {
    await env.DB.prepare('UPDATE watches SET error = ? WHERE id = ?').bind(e.message, watch.id).run();
    throw e;
  }
  if (!r.offers.length) {
    await env.DB.prepare('UPDATE watches SET checked = ?, error = ? WHERE id = ?')
      .bind(now, 'この条件の便が見つかりませんでした。', watch.id)
      .run();
    return false;
  }
  const price = r.offers[0].price;
  const hit = price <= watch.target;
  // 一度知らせたら、さらに下がるか、目標より上に戻ってまた下回るまで知らせない
  const alert = hit && (watch.notified == null || price < watch.notified);
  const statements = [
    env.DB.prepare('INSERT INTO points (watch, ts, price) VALUES (?, ?, ?)').bind(watch.id, now, price),
    env.DB.prepare('UPDATE watches SET checked = ?, notified = ?, error = NULL WHERE id = ?').bind(
      now,
      alert ? price : hit ? watch.notified : null,
      watch.id,
    ),
  ];
  if (alert) {
    statements.push(
      env.DB.prepare('INSERT INTO alerts (id, watch, text, ts) VALUES (?, ?, ?, ?)').bind(
        crypto.randomUUID(),
        watch.id,
        `${watch.label}が${yen(price)}になりました（目標 ${yen(watch.target)}）`,
        now,
      ),
    );
  }
  await env.DB.batch(statements);
  return alert;
}

export async function runDue(env) {
  const { results } = await env.DB.prepare('SELECT * FROM watches').all();
  let alerts = 0;
  for (const w of results) {
    if (JSON.parse(w.query).out < today()) continue;
    // 起動時刻の揺れで1日飛ばさないよう、2時間の余裕を見る
    if (w.checked && Date.now() - w.checked < (w.every * 24 - 2) * HOUR) continue;
    try {
      if (await check(env, w, true)) alerts++;
    } catch (e) {
      console.error('watch failed', w.id, e.message);
    }
  }
  if (alerts) await sendAll(env);
  return alerts;
}
