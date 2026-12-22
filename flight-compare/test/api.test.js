import test, { before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.js';
import { migrate } from '../src/store.js';
import { authorization, publicKey } from '../src/push.js';
import { runDue } from '../src/watch.js';
import { fixture, memoryD1, reply } from './helpers.js';

const env = { DB: memoryD1(), SERPAPI_KEY: 'k', APP_PASSCODE: 'himitsu-desu', SEARCH_LIMIT: '5' };
let calls;
let pushes;
let answer;
let cookie;
const Q = { dep: 'NRT,HND', arr: 'BKK', out: '2099-02-07', ret: '2099-02-14', adults: 1, cabin: 1, stops: 0, carry: false };
const sql = (s, ...a) => env.DB.prepare(s).bind(...a);

globalThis.fetch = async (url, init) => {
  if (String(url).startsWith('https://web.push.apple.com')) return pushes.push(init), new Response(null, { status: 201 });
  calls.push(JSON.parse(init.body).params.arguments.params);
  return answer();
};
async function ask(path, { body, method, auth = true } = {}) {
  const res = await worker.fetch(
    new Request(`https://app.test/api${path}`, {
      method: method ?? (body ? 'POST' : 'GET'),
      headers: { ...(auth && { Cookie: cookie }), ...(body && { 'Content-Type': 'application/json' }) },
      body: body && JSON.stringify(body),
    }),
    env,
  );
  return { status: res.status, headers: res.headers, data: await res.json() };
}
const flights = (o = {}) => `/flights?${new URLSearchParams({ ...Q, carry: '', ...o })}`;
const cheapest = (price) => () => {
  const d = fixture('flights');
  d.best_flights[0].price = price;
  return reply(d);
};

before(async () => {
  await migrate(env.DB);
  const r = await ask('/login', { body: { passcode: 'himitsu-desu' }, auth: false });
  assert.equal(r.status, 200);
  assert.match(r.headers.get('Set-Cookie'), /HttpOnly; SameSite=Strict.*Secure/);
  cookie = r.headers.get('Set-Cookie').split(';')[0];
});
beforeEach(async () => {
  calls = [];
  pushes = [];
  answer = () => reply(fixture('flights'));
  for (const t of ['cache', 'searches', 'watches', 'points', 'alerts', 'pushes', 'logins']) await sql(`DELETE FROM ${t}`).run();
});

test('合言葉なしでは何も取れず、検索も走らない', async () => {
  assert.equal((await ask(flights(), { auth: false })).status, 401);
  assert.equal(calls.length, 0);
});
test('合言葉の総当たりを止める', async () => {
  for (let i = 0; i < 10; i++) assert.equal((await ask('/login', { body: { passcode: 'x' }, auth: false })).status, 401);
  assert.equal((await ask('/login', { body: { passcode: 'himitsu-desu' }, auth: false })).status, 429);
});
test('シークレット未登録なら動かない', async () => {
  const r = await worker.fetch(new Request('https://app.test/api/state'), { ...env, APP_PASSCODE: '' });
  assert.equal(r.status, 503);
});
test('同じ検索は保存分を使い、fresh で取り直す', async () => {
  assert.equal((await ask(flights())).data.offers[0].price, 73141);
  assert.equal((await ask(flights())).data.cached, true);
  assert.equal(calls.length, 1);
  await ask(flights({ fresh: '1' }));
  assert.equal(calls.length, 2);
  assert.equal(calls[0].currency, 'JPY');
});
test('上限に達したら取得元を呼ばない（同時に押しても超えない）', async () => {
  const r = await Promise.all(Array.from({ length: 8 }, (_, i) => ask(flights({ adults: i + 1 }))));
  assert.equal(r.filter((x) => x.status === 200).length, 5);
  assert.equal(r.filter((x) => x.status === 429).length, 3);
  assert.equal(calls.length, 5);
});
test('取得元のエラーは回数に数えず、中身も見せない', async () => {
  answer = () => reply('Error: Invalid API key secret-detail', true);
  const r = await ask(flights());
  assert.equal(r.status, 502);
  assert.doesNotMatch(r.data.error, /secret-detail/);
  assert.equal((await ask('/state')).data.usage.used, 0);
});
test('おかしな入力は検索前にはじく', async () => {
  for (const o of [{ dep: 'nrt' }, { arr: '' }, { out: '2020-01-01' }, { out: '2099-02-31' }, { ret: '2099-01-01' }, { adults: '99' }, { arr: Q.dep }]) {
    assert.equal((await ask(flights(o))).status, 400, JSON.stringify(o));
  }
  assert.equal((await ask('/calendar?dep=NRT&arr=BKK&month=2099-13')).status, 400);
  assert.equal(calls.length, 0);
});
test('カレンダーは複数空港を都市IDに変える', async () => {
  answer = () => reply(fixture('calendar'));
  await ask('/calendar?dep=NRT,HND&arr=SIN&month=2099-02&days=7');
  assert.equal(calls[0].departure_id, '/m/07dfk');
  assert.equal(calls[0].arrival_id, 'SIN');
  assert.equal(calls[0].date_range_end, '2099-02-28');
});
test('見張り：下回ったら1回だけ知らせ、さらに下がるか戻ってから再度知らせる', async () => {
  await sql('INSERT INTO pushes VALUES (?, ?)', 'https://web.push.apple.com/a', 'https://app.test').run();
  const add = await ask('/watches', { body: { query: Q, target: 70000, every: 1, label: '東京からバンコク' } });
  assert.equal(add.status, 201);
  const next = async (price) => {
    await sql('DELETE FROM searches').run();
    await sql('UPDATE watches SET checked = 0').run();
    answer = cheapest(price);
    return runDue(env);
  };
  assert.equal(pushes.length, 0);
  assert.deepEqual([await next(69000), await next(69500), await next(68000), await next(73000), await next(69900)], [1, 0, 1, 0, 1]);
  assert.equal(pushes.length, 3);
  assert.equal(pushes[0].body, undefined);
  const { watches } = (await ask('/watches')).data;
  assert.equal(watches[0].points.length, 6);
  assert.equal(await runDue(env), 0); // 間隔が来るまで調べない
  assert.equal((await ask('/alerts')).data.alerts.length, 3);
  assert.equal((await ask(`/watches/${watches[0].id}`, { method: 'DELETE' })).status, 200);
  assert.equal((await ask('/watches')).data.watches.length, 0);
});
test('見張りの数は検索枠の範囲に収める', async () => {
  const add = (every) => ask('/watches', { body: { query: Q, target: 70000, every, label: 'x' } });
  for (let i = 0; i < 4; i++) assert.equal((await add(1)).status, 201);
  assert.equal((await add(1)).status, 400);
  assert.equal((await add(2)).status, 201);
});
test('通知の署名を公開鍵で検証できる', async () => {
  const h = await authorization(env, 'https://web.push.apple.com/a', 'https://app.test');
  const [, jwt] = h.match(/^vapid t=([^,]+), k=/);
  const [a, b, sig] = jwt.split('.');
  assert.equal(JSON.parse(Buffer.from(b, 'base64url')).aud, 'https://web.push.apple.com');
  const EC = { name: 'ECDSA', namedCurve: 'P-256' };
  const key = await crypto.subtle.importKey('raw', Buffer.from(await publicKey(env), 'base64url'), EC, false, ['verify']);
  assert.ok(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, Buffer.from(sig, 'base64url'), Buffer.from(`${a}.${b}`)));
});
