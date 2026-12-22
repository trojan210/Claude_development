import { findAirports, placeName, shortName } from './airports.js';
import { addDays, dateLabel, dayShift, daysBetween, hours, man, sortOffers, todayJst, total, yen } from './logic.js';

const UPDATED = '2026年12月23日'; // 画面を変えたら書き換える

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

// 記号。1つ目が線、2つ目が選択中の塗り
const ICONS = {
  search: ['<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5 21 21"/>', '<circle cx="10.5" cy="10.5" r="6" stroke-width="3"/><path d="M15.5 15.5 20.5 20.5" stroke-width="3.4"/>'],
  explore: ['<path d="M12 21s7-6 7-11.5a7 7 0 0 0-14 0C5 15 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.4"/>', '<path fill="currentColor" fill-rule="evenodd" d="M12 21s7-6 7-11.5a7 7 0 0 0-14 0C5 15 12 21 12 21zM12 7a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5z"/>'],
  watch: ['<path d="M6 16v-5a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 21h4"/>', '<path fill="currentColor" d="M6 16v-5a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 21h4"/>'],
  config: ['<path d="M4 7h9M19 7h1M4 17h1M11 17h9"/><circle cx="16" cy="7" r="2.8"/><circle cx="8" cy="17" r="2.8"/>', '<path d="M4 7h9M19 7h1M4 17h1M11 17h9"/><circle fill="currentColor" cx="16" cy="7" r="2.8"/><circle fill="currentColor" cx="8" cy="17" r="2.8"/>'],
  back: ['<path d="M15 4l-8 8 8 8"/>'],
  next: ['<path d="M9 4l8 8-8 8"/>'],
  close: ['<path d="M5 5l14 14M19 5 5 19"/>'],
  swap: ['<path d="M4 8h15l-4-4M20 16H5l4 4"/>'],
  reload: ['<path d="M20 12a8 8 0 1 1-2.5-5.8M20 3v4.5h-4.5"/>'],
};
function icon(name, filled) {
  const el = svg('svg', { viewBox: '0 0 24 24', class: 'i', 'aria-hidden': 'true' });
  el.innerHTML = ICONS[name][filled ? 1 : 0]; // 固定の図形だけ
  return el;
}
const chev = () => svg('svg', { viewBox: '0 0 8 14', class: 'i chev', 'aria-hidden': 'true' }, svg('path', { d: 'M1 1l6 6-6 6' }));
const iconButton = (name, label, onclick, more) => h('button', { class: 'round', type: 'button', 'aria-label': label, onclick, ...more }, icon(name));

// ---- 手ざわり ----
// iOS の Safari は switch 型の label を押すと振動する
const buzzer = h('label', { hidden: true, 'aria-hidden': 'true' }, h('input', { type: 'checkbox', switch: true, tabindex: '-1' }));
document.body.append(buzzer);
const buzz = () => buzzer.click();
let pressing;
document.addEventListener('pointerdown', (e) => {
  const el = e.target.closest?.('button');
  if (!el || el.disabled) return;
  const p = (pressing = { el, x: e.clientX, y: e.clientY, timer: setTimeout(() => el.classList.add('press'), 70) });
  p.stop = () => { clearTimeout(p.timer); el.classList.remove('press'); pressing = null; };
});
document.addEventListener('pointermove', (e) => pressing && Math.hypot(e.clientX - pressing.x, e.clientY - pressing.y) > 10 && pressing.stop());
for (const t of ['pointerup', 'pointercancel']) document.addEventListener(t, () => pressing?.stop());
addEventListener('scroll', () => !sheet.open && $('sbar').classList.toggle('top', scrollY <= 2), { passive: true });

// ---- シート ----
const stage = $('stage');
let closing = null;
const isOpen = () => sheet.open && !closing;
// 背面を奥へ下げる。amount は 1 で下がりきり、0 で元の位置
function recede(amount, animate) {
  stage.classList.toggle('move', animate);
  if (amount <= 0) {
    stage.style.transform = '';
    if (!animate) stage.style.clipPath = '';
    return;
  }
  const bottom = Math.max(stage.offsetHeight - scrollY - innerHeight, 0);
  stage.style.transformOrigin = `50% ${scrollY + innerHeight / 2}px`;
  stage.style.clipPath = `inset(${scrollY}px 0 ${bottom}px 0 round 26px)`;
  stage.style.transform = `scale(${1 - 0.07 * amount})`;
}
function openSheet(title, ...body) {
  if (closing) finishClose();
  sheet.replaceChildren(
    h('div', { class: 'sheet' },
      h('header', {}, h('h2', { id: 'sheet-title' }, title), iconButton('close', '閉じる', () => closeSheet())),
      ...body.flat(9).filter(Boolean)),
  );
  if (!sheet.open) {
    recede(1, true);
    document.documentElement.classList.add('behind');
    sheet.showModal();
  }
  sheet.scrollTop = 0;
}
function finishClose() {
  clearTimeout(closing);
  closing = null;
  sheet.classList.remove('move');
  sheet.style.transform = '';
  if (sheet.open) sheet.close();
  document.documentElement.classList.remove('behind');
  recede(0, false);
}
function closeSheet() {
  if (!isOpen()) return;
  sheet.classList.add('move');
  sheet.style.transform = 'translateY(100%)';
  recede(0, true);
  closing = setTimeout(finishClose, matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 260);
}
sheet.addEventListener('cancel', (e) => (e.preventDefault(), closeSheet()));
sheet.addEventListener('click', (e) => e.target === sheet && closeSheet());
let drag = null;
sheet.addEventListener('touchstart', (e) => {
  drag = null;
  if (!isOpen() || e.touches.length > 1 || e.target.closest('.chart, .scroll, input, select')) return;
  if (sheet.scrollTop <= 0 || e.target.closest('header')) drag = { y: e.touches[0].clientY, dy: 0 };
}, { passive: true });
sheet.addEventListener('touchmove', (e) => {
  if (!drag) return;
  const dy = e.touches[0].clientY - drag.y;
  if (!drag.on && dy < 6) { if (dy < -6) drag = null; return; }
  drag.on = true;
  drag.dy = Math.max(dy, 0);
  e.preventDefault();
  sheet.classList.remove('move');
  sheet.style.transform = `translateY(${drag.dy}px)`;
  recede(1 - drag.dy / sheet.offsetHeight, false);
}, { passive: false });
for (const t of ['touchend', 'touchcancel']) sheet.addEventListener(t, () => {
  const d = drag;
  drag = null;
  if (!d?.on) return;
  if (d.dy > 110) return closeSheet();
  sheet.classList.add('move');
  sheet.style.transform = '';
  recede(1, true);
});

const ask = (title, text, action, done) =>
  openSheet(title, h('p', { class: 'note' }, text), h('div', { class: 'btns' },
    h('button', { class: 'sub bad', onclick: () => { buzz(); closeSheet(); done(); } }, action),
    h('button', { class: 'sub', onclick: () => closeSheet() }, 'キャンセル')));

const loading = (text) => h('div', { class: 'loading', role: 'status', 'aria-label': text },
  svg('svg', { viewBox: '0 0 24 24', class: 'spin' }, ...Array.from({ length: 8 }, (_, i) =>
    svg('rect', { x: 11, y: 1.5, width: 2, height: 6, rx: 1, fill: 'currentColor', opacity: 0.2 + i * 0.11, transform: `rotate(${i * 45} 12 12)` }))));
const errorBox = (e) => h('div', { class: 'error', role: 'alert' }, e.message);
const empty = (name, title, text) => h('div', { class: 'empty' }, icon(name), h('h2', {}, title), h('p', { class: 'note' }, text));
const field = (label, input) => h('label', { class: 'cell' }, h('span', {}, label), input);
const select = (value, options, onchange) =>
  h('select', { onchange: (e) => (buzz(), onchange(e.target.value)) },
    options.map(([v, t]) => h('option', { value: v, selected: String(v) === String(value) }, t)));
function pick(label, value, options, onchange) {
  const box = h('div', { class: 'seg', role: 'group', 'aria-label': label });
  for (const [v, t] of options) {
    box.append(h('button', { type: 'button', 'aria-pressed': String(v === value), onclick: () => {
      buzz();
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
const save = (key, v) => {
  try { localStorage.setItem(key, JSON.stringify(v)); } catch {} // 保存できない環境でも操作は続けられる
};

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
const look = load('look', { zoom: 1 });
const applyLook = () => document.documentElement.style.setProperty('--zoom', look.zoom);
applyLook();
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
  if (sheet.open) finishClose();
  const input = h('input', { type: 'password', autocomplete: 'current-password', required: true });
  const msg = h('div');
  main.replaceChildren(
    h('h1', {}, '航空券くらべ'),
    h('form', { onsubmit: async (e) => {
      e.preventDefault();
      msg.replaceChildren();
      try {
        await api('/login', { passcode: input.value });
        start();
      } catch (err) {
        msg.replaceChildren(errorBox(err));
      }
    } }, h('div', { class: 'group' }, field('合言葉', input)), msg, h('div', { class: 'btns' }, h('button', { class: 'go' }, '開く'))),
  );
}

// ---- タブ ----
const TABS = [['search', '便'], ['explore', '行き先'], ['watch', '見張り'], ['config', '設定']];
function drawTabs() {
  $('tabs').hidden = false;
  $('tabs').replaceChildren(
    ...TABS.map(([id, t]) =>
      h('button', { 'aria-current': tab === id && 'page', onclick: () => (buzz(), go(id)) }, icon(id, tab === id), h('span', {}, t),
        id === 'watch' && state.alerts.length > 0 && h('span', { class: 'dot' }, String(state.alerts.length)))),
  );
}
function go(id) {
  tab = id;
  run++;
  try { history.replaceState(null, '', `#${id}`); } catch {}
  drawTabs();
  ({ search: drawSearch, explore: drawExplore, watch: drawWatch, config: drawSettings })[id]();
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
  const list = h('ul', { class: 'group' });
  const draw = (text) => {
    const hits = findAirports(text, abroad);
    list.replaceChildren(
      ...(hits.length
        ? hits.map((a) => h('li', {}, h('button', { class: 'cell', onclick: () => (buzz(), closeSheet(), done(a.code)) },
            h('span', {}, a.name, h('small', {}, a.country)), h('span', { class: 'val' }, a.code.replace(',', '・')))))
        : [h('li', { class: 'cell note' }, '3文字の空港コードでも指定できます')]),
    );
  };
  draw('');
  openSheet(title, h('input', { type: 'search', class: 'search', placeholder: '都市・国・空港コード', 'aria-label': '空港を検索', oninput: (e) => draw(e.target.value) }), list);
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
    h('h1', {}, '航空券くらべ'),
    h('form', { onsubmit: (e) => (e.preventDefault(), search()) },
      h('div', { class: 'route' },
        placeButton('出発地', form.dep, () => choosePlace('出発地', false, (dep) => (setForm({ dep }), drawSearch()))),
        iconButton('swap', '出発地と目的地を入れ替える', () => (buzz(), setForm({ dep: form.arr, arr: form.dep }), drawSearch())),
        placeButton('目的地', form.arr, () => choosePlace('目的地', true, (arr) => (setForm({ arr }), drawSearch())))),
      pick('往復か片道か', form.round, [[true, '往復'], [false, '片道']], (v) => { setForm({ round: v }); backField.hidden = !v; }),
      h('div', { class: 'group' },
        field('行き', h('input', { type: 'date', value: form.out, min: todayJst(), required: true, onchange: (e) => {
          const out = e.target.value;
          if (!out) return;
          const stay = Math.max(daysBetween(form.out, form.ret), 0);
          setForm({ out, ret: addDays(out, stay) });
          back.min = out;
          back.value = form.ret;
        } })),
        backField),
      h('div', { class: 'group' },
        field('人数', select(form.adults, PEOPLE, (v) => setForm({ adults: +v }))),
        field('座席', select(form.cabin, CABINS, (v) => setForm({ cabin: +v }))),
        field('乗り継ぎ', select(form.stops, STOPS, (v) => setForm({ stops: +v }))),
        field('預け荷物', select(form.bags, [0, 1, 2, 3, 4].map((n) => [n, n ? `全員で${n}個` : 'なし']), (v) => setForm({ bags: +v }))),
        field('機内持ち込み料金を含める', h('input', { type: 'checkbox', class: 'sw', checked: form.carry, onchange: (e) => (buzz(), setForm({ carry: e.target.checked })) }))),
      h('div', { class: 'btns' },
        h('button', { class: 'go' }, '便を探す'),
        h('button', { class: 'sub', type: 'button', onclick: () => openCalendar() }, 'カレンダーで安い日を探す'))),
  );
}

const backBar = (...right) => h('div', { class: 'nav' }, iconButton('back', '条件に戻る', () => { results = null; run++; drawSearch(); scrollTo(0, 0); }), ...right);

async function search(fresh = false) {
  const mine = ++run;
  const q = query();
  main.replaceChildren(backBar(), h('h1', {}, `${shortName(q.dep)} – ${shortName(q.arr)}`), loading('運賃を調べています'));
  scrollTo(0, 0);
  try {
    const data = await api(`/flights?${qs({ ...q, fresh })}`);
    if (mine !== run) return;
    results = { query: q, data };
    drawResults();
  } catch (e) {
    if (mine !== run) return;
    main.replaceChildren(backBar(), h('h1', {}, '取得できませんでした'), errorBox(e), h('div', { class: 'btns' }, h('button', { class: 'go', onclick: () => search() }, 'もう一度探す')));
  }
  refreshState();
}

const cost = (o, round) => total(o, fees, form.bags, round);
const monthDay = (d) => dateLabel(d).replace(/（.*/, '');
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
  return h('ul', { class: 'group' }, sortOffers(offers, sortBy, (o) => cost(o, round).amount).map((o) => {
    const c = cost(o, round);
    const isBest = c.amount === best && (!known.length || !c.missing.length);
    return h('li', {}, h('button', { class: 'offer', onclick: () => onpick(o) },
      h('div', { class: 'top' }, timesOf(o), h('span', { class: 'price' }, yen(c.amount))),
      band(o, scale),
      h('div', { class: 'meta' }, h('span', {}, isBest && h('span', { class: 'tag' }, '最安'), `${o.airlines.map((a) => a.name).join('、')}、${stopText(o)}`), h('span', {}, hours(o.minutes))),
      form.bags > 0 && h('div', { class: 'meta' }, c.missing.length
        ? h('span', {}, '運賃のみ・預け荷物代は未登録')
        : h('span', {}, `運賃${yen(o.price)} + 預け荷物${yen(c.bagCost)}`))));
  }));
}

function drawResults() {
  const { query: q, data } = results;
  const round = Boolean(q.ret);
  const title = h('h1', {}, `${shortName(q.dep)} – ${shortName(q.arr)}`);
  const sum = h('p', { class: 'note sum' }, `${dateLabel(q.out)}${round ? ` – ${dateLabel(q.ret)} 往復` : ' 片道'}、大人${q.adults}人${q.adults > 1 ? 'の合計' : ''}、${ago(data.fetched)}`);
  const bar = backBar(iconButton('reload', '最新の運賃に更新', () => search(true)));
  if (!data.offers.length) {
    main.replaceChildren(bar, title, sum, empty('search', '便がありません', '日付か乗り継ぎの条件を変えてください'), h('button', { class: 'go', onclick: () => openCalendar() }, 'カレンダーで探す'));
    return;
  }
  const sorter = (v, t) => h('button', { class: 'chip', 'aria-pressed': String(sortBy === v), onclick: () => { buzz(); sortBy = v; drawResults(); } }, t);
  main.replaceChildren(
    bar, title, sum,
    h('div', { class: 'fbar' },
      sorter('price', form.bags ? '総額順' : '価格順'), sorter('time', '所要時間順'),
      h('button', { class: 'chip', onclick: () => openCalendar() }, 'カレンダー'),
      h('button', { class: 'chip', onclick: () => openWatch(q, data.offers[0].price) }, '見張る')),
    offerList(data.offers, round, (o) => openOffer(o, q, false)),
    ...[insightPanel(data.insights),
      data.googleUrl && h('div', { class: 'btns' }, link(data.googleUrl, 'Googleフライトで見る'))].filter(Boolean),
  );
}
function link(url, text) {
  try {
    if (new URL(url).protocol !== 'https:') return null;
  } catch {
    return null;
  }
  return h('a', { href: url, target: '_blank', rel: 'noopener noreferrer', class: 'sub', style: 'text-decoration:none' }, text);
}

function insightPanel(i) {
  if (!i || (!i.range && i.history.length < 2)) return null;
  const word = { low: 'いつもより安め', typical: 'いつもどおり', high: 'いつもより高め' }[i.level];
  return h('section', { class: 'panel' },
    h('h2', {}, word ? `価格は${word}` : '価格の目安'),
    i.range && h('p', { class: 'note' }, `相場 ${yen(i.range[0])} – ${yen(i.range[1])}`),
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
  const cross = svg('line', { y1: T, y2: H - B, stroke: 'var(--ink3)', 'stroke-width': 1, visibility: 'hidden' });
  const dot = svg('circle', { r: 4.5, fill: 'var(--ink)', stroke: 'var(--card)', 'stroke-width': 2, cx: x(t1), cy: y(points.at(-1)[1]) });
  const g = svg('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `価格の推移。${day(t0)}は${yen(points[0][1])}、${day(t1)}は${yen(points.at(-1)[1])}` });
  if (range) g.append(svg('rect', { x: L, width: W - L - R, y: y(range[1]), height: Math.max(y(range[0]) - y(range[1]), 1), fill: 'var(--fill)' }));
  for (const v of [lo + pad, hi - pad]) g.append(at(L - 6, y(v) + 4, man(v), 'end'), svg('line', { x1: L, x2: W - R, y1: y(v), y2: y(v), stroke: 'var(--sep)', 'stroke-width': 1 }));
  if (target) g.append(svg('line', { x1: L, x2: W - R, y1: y(target), y2: y(target), stroke: 'var(--ink)', 'stroke-width': 1, 'stroke-dasharray': '4 3', opacity: 0.6 }), at(L + 4, y(target) - 5, '目標'));
  g.append(svg('polyline', { points: points.map(([t, p]) => `${x(t)},${y(p)}`).join(' '), fill: 'none', stroke: 'var(--ink)', 'stroke-width': 2, 'stroke-linejoin': 'round' }), cross, dot, at(L, H - 5, day(t0)), at(W - R, H - 5, day(t1), 'end'));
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
  return h('div', {}, box, h('details', {}, h('summary', {}, '日ごとの価格', chev()), h('div', { class: 'scroll' }, h('table', {}, [...points].reverse().map(([t, p]) => h('tr', {}, h('td', {}, day(t)), h('td', {}, yen(p))))))));
}

// ---- 便の詳細 → 帰りの便 → 予約先 ----
const legList = (o) => h('ol', { class: 'legs' }, o.legs.flatMap((l, i) => [
  h('li', {}, h('b', {}, `${l.depart.slice(11)} ${placeName(l.from)} – ${l.arrive.slice(11)} ${placeName(l.to)}`), h('div', { class: 'note' }, `${dateLabel(l.depart.slice(0, 10))}、${l.airline} ${l.flight}、${hours(l.minutes)}`)),
  o.layovers[i] && h('li', { class: 'wait' }, `${o.layovers[i].name}で${hours(o.layovers[i].minutes)}待ち`),
]).filter(Boolean));

function costTable(o, round, redraw) {
  if (!form.bags) return null;
  const c = cost(o, round);
  return h('div', { style: 'margin-bottom:18px' },
    h('table', {},
      h('tr', {}, h('td', {}, '運賃'), h('td', {}, yen(o.price))),
      h('tr', {}, h('td', {}, `預け荷物${form.bags}個${round ? '（往復）' : ''}`), h('td', {}, c.missing.length ? '未登録' : yen(c.bagCost))),
      h('tr', {}, h('td', {}, h('b', {}, '総額')), h('td', {}, c.missing.length ? '–' : h('b', {}, yen(c.amount))))),
    h('div', { class: 'group box' }, o.airlines.map((a) => feeInput(a.code, a.name, redraw))), h('p', { class: 'f' }, '預け荷物1個・片道の金額'));
}
function feeInput(code, name, after) {
  return field(name, h('input', { type: 'number', inputmode: 'numeric', min: 0, max: 200000, value: fees[code]?.fee ?? '', placeholder: '未登録', 'aria-label': `${name}の預け荷物代`, onchange: (e) => {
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
    h('p', { class: 'big' }, yen(o.price)), h('p', { class: 'note' }, `${round ? '往復、' : ''}大人${q.adults}人の運賃`),
    legList(o), costTable(o, round, redraw),
    o.next === 'return' ? h('button', { class: 'go', onclick: () => openReturns(o, q) }, '帰りの便を選ぶ') : null,
    o.next === 'booking' ? h('button', { class: 'go', onclick: () => openBooking(o, q) }, '予約先を比べる') : null,
    !o.next && h('p', { class: 'note' }, '予約先はGoogleフライトで確認してください'));
}
async function step(title, text, path, body, draw) {
  openSheet(title, loading(text));
  const mark = sheet.firstChild;
  try {
    const d = await api(path, body);
    if (isOpen() && sheet.firstChild === mark) draw(d);
  } catch (e) {
    if (isOpen() && sheet.firstChild === mark) openSheet(title, errorBox(e), h('button', { class: 'go', onclick: () => step(title, text, path, body, draw) }, 'もう一度調べる'));
  }
  refreshState();
}
const openReturns = (o, q) =>
  step('帰りの便を選ぶ', '帰りの便を調べています', '/return', { query: q, token: o.token }, (d) =>
    openSheet('帰りの便を選ぶ', d.offers.length
      ? [h('p', { class: 'note' }, '行きと合わせた往復の金額'), offerList(d.offers, true, (r) => openOffer(r, q, true))]
      : empty('search', '帰りの便がありません', '別の行きの便を選んでください')));

function reserveForm(o) {
  let u;
  try { u = new URL(o.url); } catch { return null; }
  if (u.protocol !== 'https:' || u.hostname !== 'www.google.com') return null;
  return h('form', { action: u.href, method: o.post ? 'post' : 'get', target: '_blank', rel: 'noopener' },
    [...new URLSearchParams((o.post ?? '').replace(/\+/g, '%2B'))].map(([name, value]) => h('input', { type: 'hidden', name, value })),
    h('button', { class: 'sub' }, '開く'));
}
const openBooking = (o, q) =>
  step('予約先を比べる', '予約先を調べています', '/booking', { query: q, token: o.token }, (d) =>
    openSheet('予約先を比べる',
      d.options.length
        ? h('ul', { class: 'legs' }, d.options.map((x) => h('li', { class: 'seller' },
            h('div', {}, h('div', {}, x.seller), h('div', { class: 'price' }, yen(x.price)), h('div', { class: 'note' }, [x.title, ...x.bags.map(bagText)].filter(Boolean).join('、'))), reserveForm(x))))
        : empty('search', '予約先がありません', 'Googleフライトで確認してください'),
      d.googleUrl && h('div', { class: 'btns' }, link(d.googleUrl, 'Googleフライトで見る'))));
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
  const title = `${shortName(form.dep)} – ${shortName(form.arr)}`;
  const nav = () => h('div', { class: 'month' },
    iconButton('back', '前の月', () => openCalendar(move(-1)), { disabled: month <= todayJst().slice(0, 7) }),
    h('h2', {}, `${+month.slice(0, 4)}年${+month.slice(5)}月`),
    iconButton('next', '次の月', () => openCalendar(move(1))));
  step(title, '1か月分の運賃を調べています', `/calendar?${qs(params)}`, null, (d) => {
    const map = new Map(d.days.map((x) => [x.out, x]));
    const low = Math.min(...d.days.map((x) => x.price));
    const first = new Date(`${month}-01`);
    const count = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
    const act = h('div', { class: 'btns' }, h('button', { class: 'go', disabled: true }, '日付を選ぶ'));
    const grid = h('div', { class: 'cal' }, [...'日月火水木金土'].map((c) => h('div', { class: 'dow' }, c)), Array.from({ length: first.getUTCDay() }, () => h('div')),
      Array.from({ length: count }, (_, i) => {
        const x = map.get(`${month}-${String(i + 1).padStart(2, '0')}`);
        return h('button', { disabled: !x, class: x?.price === low && 'low', 'aria-pressed': 'false', 'aria-label': x ? `${i + 1}日 ${yen(x.price)}` : `${i + 1}日 運賃なし`, onclick: (e) => {
          buzz();
          for (const b of grid.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b === e.currentTarget));
          act.replaceChildren(h('button', { class: 'go', onclick: () => {
            setForm({ out: x.out, ...(x.ret && { ret: x.ret }) });
            finishClose(); go('search'); search();
          } }, `${dateLabel(x.out)}発 ${yen(x.price)}の便を見る`));
        } }, h('span', {}, String(i + 1)), h('b', {}, x ? man(x.price) : '–'));
      }));
    openSheet(title,
      h('p', { class: 'note', style: 'margin-bottom:12px' }, `${stay ? `${stay}泊の往復` : '片道'}、大人${form.adults}人${form.bags || form.carry ? '、荷物代は別' : ''}`),
      nav(), d.days.length ? [grid, act] : empty('search', '運賃がありません', '別の月を見てください'));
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
      ? h('div', {}, h('p', { class: 'h' }, `${places.places.length}都市、${ago(places.fetched)}`),
          h('ul', { class: 'group' }, places.places.map((p) => h('li', {}, h('button', { class: 'cell', onclick: () => {
            setForm({ dep: trek.dep, arr: p.code, round: true, out: p.out, ret: p.ret, adults: 1, stops: trek.stops });
            go('search'); search();
          } },
            h('div', {}, h('b', {}, p.name), h('small', {}, `${p.country}、${monthDay(p.out)} – ${monthDay(p.ret)}`), h('small', {}, [p.stops === 0 ? '直行便' : p.stops ? `乗り継ぎ${p.stops}回` : null, p.minutes ? hours(p.minutes) : null].filter(Boolean).join('、'))),
            h('span', { class: 'price' }, yen(p.price)))))))
      : empty('explore', '行き先がありません', '予算か時期を変えてください'));
  };
  main.replaceChildren(
    h('h1', {}, '行き先'),
    h('form', { onsubmit: async (e) => {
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
      h('div', { class: 'group' },
        h('button', { class: 'cell', type: 'button', onclick: () => choosePlace('出発地', false, (dep) => (set({ dep }), drawExplore())) }, h('span', {}, '出発地'), h('span', { class: 'val' }, placeName(trek.dep)), chev()),
        field('往復の予算（円）', h('input', { type: 'number', inputmode: 'numeric', min: 1000, step: 1000, required: true, value: trek.budget, onchange: (e) => set({ budget: +e.target.value }) })),
        field('時期', select(trek.month, months, (v) => set({ month: +v }))),
        field('長さ', select(trek.length, [[1, '週末'], [2, '約1週間'], [3, '約2週間']], (v) => set({ length: +v }))),
        field('乗り継ぎ', select(trek.stops, STOPS, (v) => set({ stops: +v })))),
      h('div', { class: 'btns' }, h('button', { class: 'go' }, '行ける都市を探す'))),
    out);
  show();
}

// ---- 見張り ----
function openWatch(q, price) {
  const target = h('input', { type: 'number', inputmode: 'numeric', min: 1000, step: 100, required: true, value: Math.floor((price * 0.9) / 1000) * 1000 });
  let every = 1;
  const msg = h('div');
  openSheet('見張る',
    h('form', { onsubmit: async (e) => {
      e.preventDefault();
      const b = e.submitter;
      b.disabled = true;
      try {
        await api('/watches', { query: q, target: +target.value, every, label: `${shortName(q.dep)} – ${shortName(q.arr)}（${+q.out.slice(5, 7)}/${+q.out.slice(8)}発）` });
        finishClose();
        buzz();
        toast('見張りを始めました');
        go('watch');
        refreshState();
      } catch (err) {
        msg.replaceChildren(errorBox(err));
        b.disabled = false;
      }
    } },
      h('p', { class: 'note' }, `いまの最安 ${yen(price)}（運賃のみ）`),
      h('div', { class: 'group box' }, field('目標（円）', target),
      field('間隔', select(1, [[1, '毎日'], [2, '2日ごと'], [3, '3日ごと'], [7, '週に1回']], (v) => (every = +v)))),
      msg, h('div', { class: 'btns' }, h('button', { class: 'go' }, '見張りを始める'))));
}
async function drawWatch() {
  const mine = run;
  main.replaceChildren(h('h1', {}, '見張り'), loading('読み込んでいます'));
  let list;
  try {
    ({ watches: list } = await api('/watches'));
  } catch (e) {
    if (mine === run && tab === 'watch') main.replaceChildren(h('h1', {}, '見張り'), errorBox(e));
    return;
  }
  if (mine !== run || tab !== 'watch') return;
  main.replaceChildren(
    h('h1', {}, '見張り'),
    ...state.alerts.map((a) => h('div', { class: 'panel' }, h('b', {}, a.text))),
    state.alerts.length ? h('button', { class: 'sub', style: 'margin-top:12px', onclick: async () => { await api('/alerts/seen', {}).catch((e) => toast(e.message)); await refreshState(); drawWatch(); } }, '確認済みにする') : '',
    ...(list.length ? list.map(watchCard) : [empty('watch', '見張りはありません', '便の一覧から「見張る」で追加できます')]),
    await pushPanel(),
  );
}
function watchCard(w) {
  const last = w.points.at(-1)?.[1];
  const low = w.points.length ? Math.min(...w.points.map((p) => p[1])) : null;
  return h('section', { class: 'panel' },
    h('h2', {}, w.label),
    h('p', { class: 'note' }, `${w.query.ret ? `${dateLabel(w.query.out)} – ${dateLabel(w.query.ret)}` : `${dateLabel(w.query.out)} 片道`}、大人${w.query.adults}人`),
    last != null && h('p', { style: 'margin-top:8px' }, h('span', { class: 'big' }, yen(last)), h('span', { class: 'note' }, `　目標 ${yen(w.target)}${w.points.length > 1 ? `、最安 ${yen(low)}` : ''}`)),
    w.points.length > 1 && chart(w.points, { target: w.target }),
    w.error && h('p', { class: 'note bad' }, w.error),
    h('p', { class: 'note' }, w.ended ? '終了' : `${w.every === 1 ? '毎日' : w.every === 7 ? '週に1回' : `${w.every}日ごとに`}確認${w.checked ? `、前回 ${ago(w.checked)}` : ''}`),
    h('div', { class: 'duo' },
      !w.ended && h('button', { class: 'sub', onclick: () => { const { ret, ...q } = w.query; setForm({ ...q, round: Boolean(ret), ...(ret && { ret }) }); go('search'); search(); } }, '便を見る'),
      h('button', { class: 'sub bad', onclick: () => ask('見張りを削除', `${w.label}の価格の記録も消えます`, '削除', async () => {
        try { await api(`/watches/${w.id}`, null, 'DELETE'); toast('削除しました'); } catch (e) { toast(e.message); }
        await refreshState(); drawWatch();
      }) }, '削除')));
}
const keyBytes = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
async function pushPanel() {
  const box = (...kids) => h('section', { class: 'panel' }, h('h2', {}, '通知'), ...kids);
  if (!('PushManager' in window) || !('serviceWorker' in navigator)) {
    return box(h('p', { class: 'note' }, '共有ボタンから「ホーム画面に追加」し、そのアイコンから開くと使えます'));
  }
  const reg = await navigator.serviceWorker.getRegistration().catch(() => null);
  const sub = await reg?.pushManager.getSubscription();
  if (sub && Notification.permission === 'granted') {
    return box(h('p', { class: 'note' }, 'この端末で受け取り中'), h('button', { class: 'sub', style: 'margin-top:12px', onclick: async () => {
      try { const { sent } = await api('/push/test', {}); toast(sent ? 'テスト通知を送りました' : '送れませんでした。通知を設定し直してください'); } catch (e) { toast(e.message); }
    } }, 'テスト通知を送る'));
  }
  return box(h('button', { class: 'sub', style: 'margin-top:12px', onclick: async () => {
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
  if (tab !== 'config') return;
  const u = state.usage;
  const codes = Object.keys(fees);
  main.replaceChildren(
    h('h1', {}, '設定'),
    ...(u ? [h('p', { class: 'h' }, '検索回数'), h('section', { class: 'panel', style: 'margin-top:0' },
      h('div', { class: 'top' }, h('span', {}, '残り'), h('span', { class: 'price' }, `${Math.max(u.limit - u.used, 0)}回`)),
      h('div', { class: 'meter', role: 'img', 'aria-label': `${u.limit}回のうち${u.used}回使用` }, h('i', { style: `width:${Math.min((u.used / u.limit) * 100, 100)}%` }))),
      h('p', { class: 'f' }, `直近31日で${u.limit}回まで`)] : []),
    ...(codes.length ? [h('p', { class: 'h' }, '預け荷物代（1個・片道、円）'), h('div', { class: 'group' }, codes.map((c) => feeInput(c, fees[c].name, () => drawSettings())))] : []),
    h('p', { class: 'h' }, '文字の大きさ'),
    pick('文字の大きさ', look.zoom, [[0.92, '小'], [1, '標準'], [1.12, '大'], [1.24, '特大']], (zoom) => { save('look', Object.assign(look, { zoom })); applyLook(); }),
    h('p', { class: 'f', style: 'text-align:center;margin-top:28px' }, `最終更新日 ${UPDATED}`),
  );
}

// ---- 起動 ----
async function start() {
  try {
    state = await api('/state');
  } catch (e) {
    if (!main.querySelector('form')) main.replaceChildren(h('h1', {}, '航空券くらべ'), errorBox(e), h('div', { class: 'btns' }, h('button', { class: 'go', onclick: start }, '読み込み直す')));
    return;
  }
  const want = location.hash.slice(1);
  go(TABS.some(([id]) => id === want) ? want : 'search');
}
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
start();
