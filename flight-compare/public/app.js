import { findAirports, placeName, shortName } from './airports.js';
import { addDays, dateLabel, dayShift, daysBetween, hours, man, sortOffers, todayJst, total, yen } from './logic.js';

// ---- 部品 ----
// 外部から来た文字列は必ずテキストとして入れる（innerHTML は使わない）
function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'value') el.value = v;
    else if (k === 'checked') el.checked = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(9).filter((x) => x != null && x !== false));
  return el;
}
const svg = (tag, props, ...kids) => {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(props)) el.setAttribute(k, v);
  el.append(...kids);
  return el;
};
const $ = (id) => document.getElementById(id);
const main = $('main');
const sheet = $('sheet');

let toastTimer;
function toast(text) {
  $('toast').textContent = text;
  $('toast').classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').classList.remove('on'), 3500);
}

function openSheet(title, ...body) {
  sheet.replaceChildren(
    h('div', { class: 'sheet' },
      h('header', {}, h('h2', { id: 'sheet-title' }, title), h('button', { class: 'close', onclick: () => sheet.close() }, '閉じる')),
      ...body),
  );
  if (!sheet.open) sheet.showModal();
  sheet.scrollTop = 0;
}
sheet.addEventListener('click', (e) => e.target === sheet && sheet.close());

const loading = (text) => h('div', { class: 'loading', role: 'status' }, text);
const errorBox = (e) => h('div', { class: 'error', role: 'alert' }, e.message);
const field = (label, input) => h('label', {}, h('span', {}, label), input);
const select = (value, options, onchange) =>
  h('select', { onchange: (e) => onchange(e.target.value), 'data-value': value },
    options.map(([v, t]) => h('option', { value: v, selected: String(v) === String(value) }, t)));
function pick(label, value, options, onchange) {
  const box = h('div', { class: 'pick', role: 'group', 'aria-label': label });
  for (const [v, t] of options) {
    box.append(h('button', { type: 'button', 'aria-pressed': String(v === value), onclick: () => {
      for (const b of box.children) b.setAttribute('aria-pressed', String(b.dataset.v === String(v)));
      onchange(v);
    }, 'data-v': v }, t));
  }
  return box;
}

// ---- 通信 ----
async function api(path, body, method) {
  let res;
  try {
    res = await fetch(`/api${path}`, {
      method: method ?? (body ? 'POST' : 'GET'),
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error('通信できませんでした。電波の状態を確認してください。');
  }
  const data = await res.json().catch(() => ({ error: '応答を読み取れませんでした。' }));
  if (data.login) showLogin();
  if (!res.ok) throw new Error(data.error);
  return data;
}
const qs = (o) =>
  new URLSearchParams(Object.entries(o).filter(([, v]) => v != null && v !== '' && v !== false).map(([k, v]) => [k, v === true ? '1' : v]));

// ---- 保存しておくもの ----
const load = (key, fallback) => {
  try {
    return { ...fallback, ...JSON.parse(localStorage.getItem(key)) };
  } catch {
    return fallback;
  }
};
const save = (key, v) => localStorage.setItem(key, JSON.stringify(v));

const form = load('form', {
  dep: 'NRT,HND', arr: 'BKK,DMK', round: true, out: addDays(todayJst(), 45), ret: addDays(todayJst(), 52),
  adults: 1, cabin: 1, stops: 0, carry: false, bags: 0,
});
if (form.out < todayJst()) {
  const stay = Math.max(daysBetween(form.out, form.ret), 0);
  form.out = addDays(todayJst(), 45);
  form.ret = addDays(form.out, stay);
}
const trek = load('explore', { dep: form.dep, budget: 80000, month: 0, length: 2, stops: 0 });
const fees = load('fees', {}); // { VZ: { name, fee } } 片道1個あたり
const setForm = (o) => save('form', Object.assign(form, o));

const query = () => ({
  dep: form.dep, arr: form.arr, out: form.out, ret: form.round ? form.ret : null,
  adults: form.adults, cabin: form.cabin, stops: form.stops, carry: form.carry,
});
const CABINS = [[1, 'エコノミー'], [2, 'プレミアムエコノミー'], [3, 'ビジネス'], [4, 'ファースト']];
const STOPS = [[0, 'こだわらない'], [1, '直行便のみ'], [2, '乗り継ぎ1回まで'], [3, '乗り継ぎ2回まで']];
const PEOPLE = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => [n, `大人${n}人`]);

let state = { usage: null, alerts: [] };
let results = null; // { query, data }
let sortBy = 'price';
let tab = 'search';
let run = 0; // 古い応答で画面を上書きしないための番号

// ---- 合言葉 ----
function showLogin() {
  $('tabs').hidden = true;
  if (sheet.open) sheet.close();
  const input = h('input', { type: 'password', autocomplete: 'current-password', required: true });
  const msg = h('div');
  main.replaceChildren(
    h('h1', {}, '航空券くらべ'),
    h('form', { class: 'form', onsubmit: async (e) => {
      e.preventDefault();
      msg.replaceChildren();
      try {
        await api('/login', { passcode: input.value });
        start();
      } catch (err) {
        msg.replaceChildren(errorBox(err));
      }
    } }, field('合言葉', input), msg, h('button', { class: 'go' }, '開く')),
  );
}

// ---- タブ ----
const TABS = [['search', '便を探す'], ['explore', '行き先を探す'], ['watch', '見張り'], ['settings', '設定']];
function drawTabs() {
  $('tabs').hidden = false;
  $('tabs').replaceChildren(
    ...TABS.map(([id, t]) =>
      h('button', { 'aria-current': tab === id && 'page', onclick: () => go(id) }, t,
        id === 'watch' && state.alerts.length > 0 && h('span', { class: 'dot' }, String(state.alerts.length)))),
  );
}
function go(id) {
  tab = id;
  run++;
  history.replaceState(null, '', `#${id}`);
  drawTabs();
  ({ search: drawSearch, explore: drawExplore, watch: drawWatch, settings: drawSettings })[id]();
  scrollTo(0, 0);
}
async function refreshState() {
  try {
    state = await api('/state');
    drawTabs();
  } catch {}
}

// ---- 空港を選ぶ ----
function choosePlace(title, abroad, done) {
  const list = h('ul', { class: 'list' });
  const draw = (text) => {
    const hits = findAirports(text, abroad);
    list.replaceChildren(
      ...(hits.length
        ? hits.map((a) => h('li', {}, h('button', { class: 'item', onclick: () => (sheet.close(), done(a.code)) },
            h('div', {}, a.name, h('span', {}, a.country)), h('span', {}, a.code.replace(',', '・')))))
        : [h('li', { class: 'item note' }, '見つかりません。3文字の空港コード（例: BKK）でも指定できます。')]),
    );
  };
  draw('');
  openSheet(title, h('input', { type: 'search', placeholder: '都市・国・空港コード', 'aria-label': '空港を検索', oninput: (e) => draw(e.target.value) }), h('p', { class: 'note' }, ' '), list);
}
const placeButton = (label, code, onclick) =>
  h('button', { class: 'place', type: 'button', onclick }, h('span', {}, label), h('b', {}, shortName(code)), h('span', {}, code.replace(',', '・')));

// ---- 便を探す ----
function drawSearch() {
  if (results) return drawResults();
  const back = h('input', { type: 'date', value: form.ret, min: form.out, onchange: (e) => setForm({ ret: e.target.value }) });
  const backField = field('帰り', back);
  backField.hidden = !form.round;
  main.replaceChildren(
    h('h1', {}, 'どこへ、いつ行きますか'),
    h('form', { class: 'form', onsubmit: (e) => (e.preventDefault(), search()) },
      h('div', { class: 'route' },
        placeButton('出発地', form.dep, () => choosePlace('出発地', false, (dep) => (setForm({ dep }), drawSearch()))),
        h('button', { class: 'swap', type: 'button', 'aria-label': '出発地と目的地を入れ替える', onclick: () => (setForm({ dep: form.arr, arr: form.dep }), drawSearch()) }, '⇄'),
        placeButton('目的地', form.arr, () => choosePlace('目的地', true, (arr) => (setForm({ arr }), drawSearch())))),
      pick('往復か片道か', form.round, [[true, '往復'], [false, '片道']], (round) => { setForm({ round }); backField.hidden = !round; }),
      h('div', { class: 'row' },
        field('行き', h('input', { type: 'date', value: form.out, min: todayJst(), required: true, onchange: (e) => {
          const out = e.target.value;
          if (!out) return;
          const stay = Math.max(daysBetween(form.out, form.ret), 0);
          setForm({ out, ret: addDays(out, stay) });
          back.min = out;
          back.value = form.ret;
        } })),
        backField),
      h('details', {}, h('summary', {}, conditionText()),
        h('div', { class: 'stack' },
          h('div', { class: 'row' },
            field('人数', select(form.adults, PEOPLE, (v) => setForm({ adults: +v }))),
            field('座席', select(form.cabin, CABINS, (v) => setForm({ cabin: +v })))),
          h('div', { class: 'row' },
            field('乗り継ぎ', select(form.stops, STOPS, (v) => setForm({ stops: +v }))),
            field('預け荷物（全員で）', select(form.bags, [0, 1, 2, 3, 4].map((n) => [n, n ? `${n}個` : 'なし']), (v) => setForm({ bags: +v })))),
          h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: form.carry, onchange: (e) => setForm({ carry: e.target.checked }) }), h('span', {}, '機内持ち込み荷物の料金も含める')))),
      h('button', { class: 'go' }, '便を探す'),
      h('button', { class: 'sub', type: 'button', onclick: () => openCalendar() }, '安い日をカレンダーで探す')),
  );
}
const conditionText = () =>
  ['大人' + form.adults + '人', CABINS[form.cabin - 1][1], form.stops ? STOPS[form.stops][1] : null, form.bags ? `預け荷物${form.bags}個` : null].filter(Boolean).join('、') + 'を変更';

async function search(fresh = false) {
  const mine = ++run;
  const q = query();
  main.replaceChildren(h('h1', {}, `${shortName(q.dep)}から${shortName(q.arr)}`), loading('運賃を調べています'));
  scrollTo(0, 0);
  try {
    const data = await api(`/flights?${qs({ ...q, fresh })}`);
    if (mine !== run) return;
    results = { query: q, data };
    drawResults();
  } catch (e) {
    if (mine !== run) return;
    main.replaceChildren(h('h1', {}, '運賃を取得できませんでした'), errorBox(e), h('button', { class: 'go', onclick: () => search() }, 'もう一度探す'), h('button', { class: 'text', onclick: () => drawSearch() }, '条件を変える'));
  }
  refreshState();
}

const cost = (o, round) => total(o, fees, form.bags, round);
const ago = (ts) => {
  const m = Math.round((Date.now() - ts) / 60_000);
  return m < 1 ? 'たった今' : m < 60 ? `${m}分前` : m < 1440 ? `${Math.floor(m / 60)}時間前` : `${Math.floor(m / 1440)}日前`;
};

function band(o, scale) {
  const el = h('div', { class: 'band', 'aria-hidden': 'true' });
  o.legs.forEach((l, i) => {
    el.append(h('i', { style: `width:${(l.minutes / scale) * 100}%` }));
    const w = o.layovers[i];
    if (w) {
      const share = (w.minutes / scale) * 100;
      el.append(h('em', { style: `width:${share}%` }, share > 11 ? h('span', {}, w.at) : null));
    }
  });
  return el;
}
const stopText = (o) => (o.layovers.length ? `乗り継ぎ${o.layovers.length}回（${o.layovers.map((l) => l.at).join('・')}）` : '直行便');
function timesOf(o) {
  const a = o.legs[0];
  const b = o.legs.at(-1);
  const shift = dayShift(a.depart, b.arrive);
  return h('span', { class: 'times' }, `${a.depart.slice(11)} ${a.from} – ${b.arrive.slice(11)} ${b.to}`, shift ? h('sup', {}, `${shift > 0 ? '+' : ''}${shift}日`) : null);
}

function offerList(offers, round, onpick) {
  const scale = Math.max(...offers.map((o) => o.minutes));
  const amounts = offers.map((o) => cost(o, round));
  const known = amounts.filter((c) => !c.missing.length).map((c) => c.amount);
  const best = known.length ? Math.min(...known) : Math.min(...amounts.map((c) => c.amount));
  return h('ul', { class: 'list' }, sortOffers(offers, sortBy, (o) => cost(o, round).amount).map((o) => {
    const c = cost(o, round);
    const isBest = c.amount === best && (!known.length || !c.missing.length);
    return h('li', { class: isBest && 'best' }, h('button', { class: 'offer', onclick: () => onpick(o) },
      h('div', { class: 'top' }, timesOf(o), h('span', { class: 'price' }, yen(c.amount))),
      band(o, scale),
      h('div', { class: 'meta' }, h('span', {}, `${o.airlines.map((a) => a.name).join('、')}、${stopText(o)}`), h('span', {}, hours(o.minutes))),
      form.bags > 0 && h('div', { class: 'meta' }, c.missing.length
        ? h('span', {}, '運賃のみ（預け荷物代は未登録）')
        : h('span', {}, `運賃${yen(o.price)} + 預け荷物${yen(c.bagCost)}`))));
  }));
}

function drawResults() {
  const { query: q, data } = results;
  const round = Boolean(q.ret);
  const edit = () => { results = null; run++; drawSearch(); };
  const head = h('div', { class: 'head' },
    h('div', {}, h('h1', {}, `${shortName(q.dep)}から${shortName(q.arr)}`),
      h('p', { class: 'note' }, `${dateLabel(q.out)}${round ? `から${dateLabel(q.ret)}` : ' 片道'}、大人${q.adults}人の合計`)),
    h('button', { class: 'sub', onclick: edit }, '条件を変える'));
  if (!data.offers.length) {
    main.replaceChildren(head, h('div', { class: 'empty' }, h('h2', {}, 'この条件の便はありません'), h('p', {}, '日付を変えるか、乗り継ぎの条件をゆるめると見つかることがあります。'), h('button', { class: 'go', onclick: () => openCalendar() }, '別の日をカレンダーで見る')));
    return;
  }
  main.replaceChildren(
    head,
    h('div', { class: 'tools' },
      h('button', { class: 'sub', onclick: () => openCalendar() }, '安い日を見る'),
      h('button', { class: 'sub', onclick: () => openWatch(q, data.offers[0].price) }, '値下がりを見張る')),
    pick('並べ替え', sortBy, [['price', form.bags ? '総額が安い順' : '安い順'], ['time', '所要時間が短い順']], (v) => { sortBy = v; drawResults(); }),
    h('p', { class: 'note', style: 'margin:10px 0' }, `${round ? '往復の金額です。' : ''}${ago(data.fetched)}に取得。`, h('button', { class: 'text', onclick: () => search(true) }, '調べ直す')),
    offerList(data.offers, round, (o) => openOffer(o, q, false)),
    insightPanel(data.insights),
    data.googleUrl ? h('p', {}, link(data.googleUrl, 'Googleフライトで見る')) : null,
  );
}
function link(url, text) {
  try {
    if (new URL(url).protocol !== 'https:') return null;
  } catch {
    return null;
  }
  return h('a', { href: url, target: '_blank', rel: 'noopener noreferrer', style: 'color:var(--flight)' }, text);
}

function insightPanel(i) {
  if (!i || (!i.range && i.history.length < 2)) return null;
  const word = { low: 'いつもより安め', typical: 'いつもどおり', high: 'いつもより高め' }[i.level];
  return h('section', { class: 'panel' },
    h('h2', {}, word ? `いまの価格は${word}` : '価格の目安'),
    i.range && h('p', { class: 'note' }, `この条件の相場は${yen(i.range[0])}〜${yen(i.range[1])}${i.history.length > 1 ? '（グラフの帯）' : ''}`),
    i.history.length > 1 && chart(i.history.map(([t, p]) => [t * 1000, p]), { band: i.range }));
}

// ---- 折れ線グラフ（系列は1本） ----
function chart(points, { band: range, target } = {}) {
  const W = 340, H = 150, L = 40, R = 8, T = 14, B = 22;
  const prices = [...points.map((p) => p[1]), ...(range ?? []), ...(target ? [target] : [])];
  const pad = Math.max((Math.max(...prices) - Math.min(...prices)) * 0.1, 1000);
  const lo = Math.max(0, Math.min(...prices) - pad), hi = Math.max(...prices) + pad;
  const t0 = points[0][0], t1 = points.at(-1)[0];
  const x = (t) => L + ((t - t0) / (t1 - t0 || 1)) * (W - L - R);
  const y = (p) => T + (1 - (p - lo) / (hi - lo)) * (H - T - B);
  const day = (t) => { const d = new Date(t + 9 * 3_600_000); return `${d.getUTCMonth() + 1}/${d.getUTCDate()}`; };
  const at = (px, py, s, anchor = 'start') => svg('text', { x: px, y: py, 'text-anchor': anchor }, s);
  const cross = svg('line', { y1: T, y2: H - B, stroke: 'var(--soft)', 'stroke-width': 1, visibility: 'hidden' });
  const dot = svg('circle', { r: 4.5, fill: 'var(--flight)', stroke: 'var(--paper)', 'stroke-width': 2, cx: x(t1), cy: y(points.at(-1)[1]) });
  const g = svg('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `価格の推移。${day(t0)}は${yen(points[0][1])}、${day(t1)}は${yen(points.at(-1)[1])}` });
  if (range) g.append(svg('rect', { x: L, width: W - L - R, y: y(range[1]), height: Math.max(y(range[0]) - y(range[1]), 1), fill: 'var(--field)' }));
  for (const v of [lo + pad, hi - pad]) g.append(at(L - 6, y(v) + 4, man(v), 'end'), svg('line', { x1: L, x2: W - R, y1: y(v), y2: y(v), stroke: 'var(--line)', 'stroke-width': 1 }));
  if (target) g.append(svg('line', { x1: L, x2: W - R, y1: y(target), y2: y(target), stroke: 'var(--ink)', 'stroke-width': 1, 'stroke-dasharray': '4 3' }), at(L + 4, y(target) - 5, '目標'));
  g.append(svg('polyline', { points: points.map(([t, p]) => `${x(t)},${y(p)}`).join(' '), fill: 'none', stroke: 'var(--flight)', 'stroke-width': 2, 'stroke-linejoin': 'round' }), cross, dot, at(L, H - 5, day(t0)), at(W - R, H - 5, day(t1), 'end'));
  const tip = h('div', { class: 'tip', hidden: true });
  const box = h('div', { class: 'chart' }, g, tip);
  const show = (e) => {
    const r = g.getBoundingClientRect();
    const vx = ((e.clientX - r.left) / r.width) * W;
    const p = points.reduce((a, b) => (Math.abs(x(b[0]) - vx) < Math.abs(x(a[0]) - vx) ? b : a));
    cross.setAttribute('x1', x(p[0])); cross.setAttribute('x2', x(p[0])); cross.setAttribute('visibility', 'visible');
    dot.setAttribute('cx', x(p[0])); dot.setAttribute('cy', y(p[1]));
    tip.hidden = false;
    tip.replaceChildren(h('b', {}, yen(p[1])), ` ${day(p[0])}`);
    tip.style.left = `${Math.min(Math.max((x(p[0]) / W) * 100, 18), 82)}%`;
  };
  g.addEventListener('pointermove', show);
  g.addEventListener('pointerdown', show);
  return h('div', {}, box, h('details', {}, h('summary', {}, '数字で見る'), h('div', { class: 'scroll' }, h('table', {}, h('tr', {}, h('th', {}, '日付'), h('th', {}, '価格')), [...points].reverse().map(([t, p]) => h('tr', {}, h('td', {}, day(t)), h('td', {}, yen(p))))))));
}

// ---- 便の詳細 → 帰りの便 → 予約先 ----
const legList = (o) => h('ol', { class: 'legs' }, o.legs.flatMap((l, i) => [
  h('li', {}, h('b', {}, `${l.depart.slice(11)} ${placeName(l.from)} – ${l.arrive.slice(11)} ${placeName(l.to)}`), h('div', { class: 'note' }, `${dateLabel(l.depart.slice(0, 10))}、${l.airline} ${l.flight}、${hours(l.minutes)}`)),
  o.layovers[i] && h('li', { class: 'wait' }, `${o.layovers[i].name}で${hours(o.layovers[i].minutes)}待ち`),
]).filter(Boolean));

function costTable(o, round, redraw) {
  if (!form.bags) return null;
  const c = cost(o, round);
  return h('div', { class: 'sums' },
    h('table', {},
      h('tr', {}, h('td', {}, '運賃'), h('td', {}, yen(o.price))),
      h('tr', {}, h('td', {}, `預け荷物${form.bags}個${round ? '（往復）' : ''}`), h('td', {}, c.missing.length ? '未登録' : yen(c.bagCost))),
      h('tr', {}, h('td', {}, h('b', {}, '総額')), h('td', {}, c.missing.length ? '荷物代を登録すると出ます' : h('b', {}, yen(c.amount))))),
    o.airlines.map((a) => feeInput(a.code, a.name, redraw)));
}
function feeInput(code, name, after) {
  return field(`${name}の預け荷物代（1個・片道、無料なら0）`, h('input', { type: 'number', inputmode: 'numeric', min: 0, max: 200000, value: fees[code]?.fee ?? '', placeholder: '未登録', onchange: (e) => {
    const v = e.target.value;
    if (v === '') delete fees[code];
    else if (Number.isInteger(+v) && +v >= 0) fees[code] = { name, fee: +v };
    else return toast('金額は0以上の整数で入力してください');
    save('fees', fees);
    after?.();
  } }));
}

function openOffer(o, q, isReturn) {
  const round = Boolean(q.ret);
  const redraw = () => { openOffer(o, q, isReturn); if (tab === 'search' && results) drawResults(); };
  openSheet(isReturn ? '帰りの便' : round ? '行きの便' : '便の詳細',
    h('p', { class: 'price' }, yen(o.price)), h('p', { class: 'note' }, `${round ? '往復、' : ''}大人${q.adults}人の運賃`),
    legList(o), costTable(o, round, redraw),
    o.next === 'return' ? h('button', { class: 'go', onclick: () => openReturns(o, q) }, '帰りの便を選ぶ', h('small', {}, '検索1回')) : null,
    o.next === 'booking' ? h('button', { class: 'go', onclick: () => openBooking(o, q) }, '予約先を比べる', h('small', {}, '検索1回')) : null,
    !o.next && h('p', { class: 'note' }, 'この便の予約先は取得できません。Googleフライトで確認してください。'));
}
async function step(title, text, path, body, draw) {
  openSheet(title, loading(text));
  const mark = sheet.firstChild;
  try {
    const d = await api(path, body);
    if (sheet.open && sheet.firstChild === mark) draw(d);
  } catch (e) {
    if (sheet.open && sheet.firstChild === mark) openSheet(title, errorBox(e), h('button', { class: 'go', onclick: () => step(title, text, path, body, draw) }, 'もう一度調べる'));
  }
  refreshState();
}
const openReturns = (o, q) =>
  step('帰りの便を選ぶ', '帰りの便を調べています', '/return', { query: q, token: o.token }, (d) =>
    openSheet('帰りの便を選ぶ', d.offers.length
      ? [h('p', { class: 'note' }, '行きの便と合わせた往復の金額です。'), offerList(d.offers, true, (r) => openOffer(r, q, true))]
      : h('p', {}, '帰りの便が見つかりませんでした。別の行きの便を選んでください。')));

function reserveForm(o) {
  let u;
  try { u = new URL(o.url); } catch { return null; }
  if (u.protocol !== 'https:' || u.hostname !== 'www.google.com') return null;
  return h('form', { action: u.href, method: o.post ? 'post' : 'get', target: '_blank', rel: 'noopener' },
    [...new URLSearchParams((o.post ?? '').replace(/\+/g, '%2B'))].map(([name, value]) => h('input', { type: 'hidden', name, value })),
    h('button', { class: 'sub' }, '予約先を開く'));
}
const openBooking = (o, q) =>
  step('予約先を比べる', '予約先を調べています', '/booking', { query: q, token: o.token }, (d) =>
    openSheet('予約先を比べる',
      d.options.length
        ? h('ul', { class: 'legs' }, d.options.map((x) => h('li', {},
            h('div', { class: 'seller' }, h('div', {}, h('b', {}, x.seller), h('div', { class: 'price' }, yen(x.price)), x.title && h('div', { class: 'note' }, x.title)), reserveForm(x)),
            x.bags.length > 0 && h('p', { class: 'note' }, `荷物: ${x.bags.map(bagText).join('、')}`))))
        : h('p', {}, '予約先を取得できませんでした。'),
      h('p', { class: 'note' }, '金額と荷物の条件は、必ず予約先の画面で確かめてください。'),
      d.googleUrl && h('p', {}, link(d.googleUrl, 'Googleフライトで見る'))));
function bagText(s) {
  return s
    .replace(/^(\d+) free carry-on$/, '機内持ち込み$1個無料')
    .replace(/^1st checked bag: free$/i, '預け荷物1個目無料')
    .replace(/^1st checked bag: (.+)$/, '預け荷物1個目 $1円')
    .replace(/^2nd checked bag: (.+)$/, '預け荷物2個目 $1円');
}

// ---- 安い日カレンダー ----
function openCalendar(month = form.out.slice(0, 7)) {
  const stay = form.round ? Math.min(Math.max(daysBetween(form.out, form.ret), 1), 60) : 0;
  const move = (n) => { const d = new Date(`${month}-01`); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 7); };
  const params = { dep: form.dep, arr: form.arr, month, days: stay, adults: form.adults, cabin: form.cabin, stops: form.stops };
  const title = '安い日を探す';
  const nav = () => h('div', { class: 'month' },
    h('button', { class: 'sub', disabled: month <= todayJst().slice(0, 7), onclick: () => openCalendar(move(-1)) }, '前の月'),
    h('h2', {}, `${+month.slice(0, 4)}年${+month.slice(5)}月`),
    h('button', { class: 'sub', onclick: () => openCalendar(move(1)) }, '次の月'));
  step(title, '1か月分の運賃を調べています', `/calendar?${qs(params)}`, null, (d) => {
    const map = new Map(d.days.map((x) => [x.out, x]));
    const low = Math.min(...d.days.map((x) => x.price));
    const first = new Date(`${month}-01`);
    const count = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
    const act = h('div', { style: 'margin-top:14px' }, h('p', { class: 'note' }, '日付を押すと、その日の便を探せます。'));
    const grid = h('div', { class: 'cal' }, [...'日月火水木金土'].map((c) => h('div', { class: 'dow' }, c)), Array.from({ length: first.getUTCDay() }, () => h('div')),
      Array.from({ length: count }, (_, i) => {
        const x = map.get(`${month}-${String(i + 1).padStart(2, '0')}`);
        return h('button', { disabled: !x, class: x?.price === low && 'low', 'aria-pressed': 'false', 'aria-label': x ? `${i + 1}日 ${yen(x.price)}` : `${i + 1}日 運賃なし`, onclick: (e) => {
          for (const b of grid.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b === e.currentTarget));
          act.replaceChildren(h('button', { class: 'go', onclick: () => {
            setForm({ out: x.out, ...(x.ret && { ret: x.ret }) });
            sheet.close(); go('search'); search();
          } }, `${dateLabel(x.out)}${x.ret ? `から${dateLabel(x.ret)}` : ''}の便を見る`, h('small', {}, `${yen(x.price)}、検索1回`)));
        } }, h('span', {}, String(i + 1)), h('b', {}, x ? man(x.price) : '–'));
      }));
    openSheet(title,
      h('p', { class: 'note' }, `${shortName(form.dep)}から${shortName(form.arr)}、${stay ? `${stay}泊の往復` : '片道'}。黄色はこの月の最安値です。`),
      nav(), d.days.length ? [grid, act] : h('p', {}, 'この月の運賃は見つかりませんでした。'),
      h('p', { class: 'note' }, `月を切り替えるたびに検索を1回使います。${form.bags || form.carry ? '荷物代は含みません。' : ''}`));
  });
}

// ---- 行き先を探す ----
let places = null;
function drawExplore() {
  const set = (o) => save('explore', Object.assign(trek, o));
  const now = +todayJst().slice(5, 7);
  const months = [[0, '半年以内'], ...Array.from({ length: 6 }, (_, i) => ((now - 1 + i) % 12) + 1).map((m) => [m, `${m}月`])];
  if (!months.some(([m]) => m === trek.month)) set({ month: 0 });
  const out = h('div');
  const show = () => {
    if (!places) return;
    out.replaceChildren(places.places.length
      ? h('div', {}, h('p', { class: 'note', style: 'margin:16px 0 8px' }, `往復の安い順、${places.places.length}都市。${ago(places.fetched)}に取得。`),
          h('ul', { class: 'list' }, places.places.map((p) => h('li', {}, h('button', { class: 'item', onclick: () => {
            setForm({ dep: trek.dep, arr: p.code, round: true, out: p.out, ret: p.ret, adults: 1, stops: trek.stops });
            go('search'); search();
          } },
            h('div', {}, h('b', {}, p.name), h('span', {}, `${p.country}、${dateLabel(p.out)}から${dateLabel(p.ret)}`), h('span', {}, [p.stops === 0 ? '直行便' : p.stops ? `乗り継ぎ${p.stops}回` : null, p.minutes ? hours(p.minutes) : null].filter(Boolean).join('、'))),
            h('span', { class: 'price', style: 'color:var(--ink);font-size:19px' }, yen(p.price)))))))
      : h('div', { class: 'empty', style: 'margin-top:16px' }, h('h2', {}, '予算内の行き先がありません'), h('p', {}, '予算を上げるか、時期を「半年以内」にしてみてください。')));
  };
  main.replaceChildren(
    h('h1', {}, '予算で行き先を決める'),
    h('form', { class: 'form', onsubmit: async (e) => {
      e.preventDefault();
      const mine = ++run;
      out.replaceChildren(loading('行ける都市を調べています'));
      try {
        const d = await api(`/explore?${qs(trek)}`);
        if (mine !== run) return;
        places = d;
        show();
      } catch (err) {
        if (mine === run) out.replaceChildren(errorBox(err));
      }
      refreshState();
    } },
      placeButton('出発地', trek.dep, () => choosePlace('出発地', false, (dep) => (set({ dep }), drawExplore()))),
      field('往復の予算（1人、円）', h('input', { type: 'number', inputmode: 'numeric', min: 1000, step: 1000, required: true, value: trek.budget, onchange: (e) => set({ budget: +e.target.value }) })),
      h('div', { class: 'row' }, field('時期', select(trek.month, months, (v) => set({ month: +v }))), field('長さ', select(trek.length, [[1, '週末'], [2, '約1週間'], [3, '約2週間']], (v) => set({ length: +v })))),
      field('乗り継ぎ', select(trek.stops, STOPS, (v) => set({ stops: +v }))),
      h('button', { class: 'go' }, '行ける都市を探す')),
    out);
  show();
}

// ---- 見張り ----
function openWatch(q, price) {
  const target = h('input', { type: 'number', inputmode: 'numeric', min: 1000, step: 100, required: true, value: Math.floor((price * 0.9) / 1000) * 1000 });
  let every = 1;
  const msg = h('div');
  openSheet('値下がりを見張る',
    h('form', { class: 'stack', onsubmit: async (e) => {
      e.preventDefault();
      const b = e.submitter;
      b.disabled = true;
      try {
        await api('/watches', { query: q, target: +target.value, every, label: `${shortName(q.dep)}から${shortName(q.arr)}（${+q.out.slice(5, 7)}/${+q.out.slice(8)}発）` });
        sheet.close();
        toast('見張りを始めました');
        go('watch');
        refreshState();
      } catch (err) {
        msg.replaceChildren(errorBox(err));
        b.disabled = false;
      }
    } },
      h('p', {}, `いまの最安値は${yen(price)}です。目標の金額以下になったら知らせます。預け荷物代は含みません。`),
      field('目標の金額（円）', target),
      field('調べる間隔', select(1, [[1, '毎日（月に約31回）'], [2, '2日ごと（月に約16回）'], [3, '3日ごと（月に約11回）'], [7, '週に1回（月に約5回）']], (v) => (every = +v))),
      msg, h('button', { class: 'go' }, '見張りを始める')));
}
async function drawWatch() {
  const mine = run;
  main.replaceChildren(h('h1', {}, '見張り中の便'), loading('読み込んでいます'));
  let list;
  try {
    ({ watches: list } = await api('/watches'));
  } catch (e) {
    if (mine === run && tab === 'watch') main.replaceChildren(h('h1', {}, '見張り中の便'), errorBox(e));
    return;
  }
  if (mine !== run || tab !== 'watch') return;
  main.replaceChildren(
    h('h1', {}, '見張り中の便'),
    ...state.alerts.map((a) => h('div', { class: 'panel', style: 'border-left:6px solid var(--sign)' }, a.text)),
    state.alerts.length ? h('button', { class: 'text', onclick: async () => { await api('/alerts/seen', {}).catch((e) => toast(e.message)); await refreshState(); drawWatch(); } }, 'お知らせを確認済みにする') : '',
    ...(list.length ? list.map(watchCard) : [h('div', { class: 'empty' }, h('h2', {}, 'まだ見張っている便はありません'), h('p', {}, '便を探して「値下がりを見張る」を押すと、毎朝7時ごろに価格を調べて記録します。'), h('button', { class: 'go', onclick: () => go('search') }, '便を探す'))]),
    await pushPanel(),
  );
}
function watchCard(w) {
  const last = w.points.at(-1)?.[1];
  const low = w.points.length ? Math.min(...w.points.map((p) => p[1])) : null;
  return h('section', { class: 'panel' },
    h('h2', {}, w.label),
    h('p', { class: 'note' }, `${w.query.ret ? `${dateLabel(w.query.out)}から${dateLabel(w.query.ret)}` : `${dateLabel(w.query.out)} 片道`}、大人${w.query.adults}人`),
    last != null && h('p', { style: 'margin-top:6px' }, h('span', { class: 'price' }, yen(last)), h('span', { class: 'note' }, `　目標 ${yen(w.target)}${w.points.length > 1 ? `、これまでの最安 ${yen(low)}` : ''}`)),
    w.points.length > 1 ? chart(w.points, { target: w.target }) : h('p', { class: 'note' }, 'グラフは2回目の記録から表示します。'),
    w.error && h('p', { class: 'warn' }, `前回は調べられませんでした: ${w.error}`),
    h('p', { class: 'note' }, w.ended ? '出発日を過ぎたため終了しました。' : `${w.every === 1 ? '毎日' : w.every === 7 ? '週に1回' : `${w.every}日ごとに`}確認${w.checked ? `、前回は${ago(w.checked)}` : ''}`),
    h('div', { class: 'row' },
      !w.ended && h('button', { class: 'sub', onclick: () => { const { ret, ...q } = w.query; setForm({ ...q, round: Boolean(ret), ...(ret && { ret }) }); go('search'); search(); } }, '便を見る'),
      h('button', { class: 'sub danger', onclick: async () => {
        if (!confirm(`「${w.label}」の見張りと価格の記録を削除しますか？`)) return;
        try { await api(`/watches/${w.id}`, null, 'DELETE'); toast('削除しました'); } catch (e) { toast(e.message); }
        await refreshState(); drawWatch();
      } }, '削除')));
}
const keyBytes = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
async function pushPanel() {
  const box = (...kids) => h('section', { class: 'panel' }, h('h2', {}, 'スマホへの通知'), ...kids);
  if (!('PushManager' in window) || !('serviceWorker' in navigator)) {
    return box(h('p', { class: 'note' }, 'iPhoneでは、Safariの共有ボタンから「ホーム画面に追加」を選び、追加したアイコンから開くと通知を使えます。'));
  }
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  if (sub && Notification.permission === 'granted') {
    return box(h('p', { class: 'note' }, 'この端末で受け取ります。'), h('button', { class: 'sub', onclick: async () => {
      try { const { sent } = await api('/push/test', {}); toast(sent ? 'テスト通知を送りました' : '送れませんでした。通知を設定し直してください'); } catch (e) { toast(e.message); }
    } }, 'テスト通知を送る'));
  }
  return box(h('p', { class: 'note' }, '目標の金額を下回ったときに、この端末へ知らせます。'), h('button', { class: 'sub', onclick: async () => {
    try {
      if ((await Notification.requestPermission()) !== 'granted') return toast('端末の設定で通知を許可してください');
      const { key } = await api('/push');
      const s = await (await navigator.serviceWorker.ready).pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) });
      await api('/push', { endpoint: s.endpoint });
      toast('通知を受け取れるようにしました');
      drawWatch();
    } catch (e) { toast(`通知を設定できませんでした: ${e.message}`); }
  } }, '通知を受け取る'));
}

// ---- 設定 ----
async function drawSettings() {
  await refreshState();
  if (tab !== 'settings') return;
  const u = state.usage;
  const codes = Object.keys(fees);
  main.replaceChildren(
    h('h1', {}, '設定'),
    u ? h('section', { class: 'panel' }, h('h2', {}, `検索はあと${Math.max(u.limit - u.used, 0)}回`),
      h('div', { class: 'meter', role: 'img', 'aria-label': `${u.limit}回のうち${u.used}回使用` }, h('i', { style: `width:${Math.min((u.used / u.limit) * 100, 100)}%` })),
      h('p', { class: 'note' }, `直近31日で${u.used}回使用。無料枠の250回に届く前に、${u.limit}回で自動的に止めます。同じ条件はしばらく保存した結果を出すので、回数は減りません。`)) : '',
    h('section', { class: 'panel stack' }, h('h2', {}, '航空会社の預け荷物代'),
      h('p', { class: 'note' }, codes.length ? '1個・片道の金額です。空欄にすると削除します。乗り継ぎで会社が変わるときは高いほうで計算します。' : '検索条件で預け荷物を1個以上にして便を開くと、航空会社ごとに登録できます。'),
      codes.map((c) => feeInput(c, fees[c].name, () => drawSettings()))),
  );
}

// ---- 起動 ----
async function start() {
  try {
    state = await api('/state');
  } catch (e) {
    if (!main.querySelector('form')) main.replaceChildren(h('h1', {}, '航空券くらべ'), errorBox(e), h('button', { class: 'go', onclick: start }, '読み込み直す'));
    return;
  }
  const want = location.hash.slice(1);
  go(TABS.some(([id]) => id === want) ? want : 'search');
}
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
start();
