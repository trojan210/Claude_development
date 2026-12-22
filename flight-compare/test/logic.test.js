import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeBooking, normalizeCalendar, normalizeExplore, normalizeFlights } from '../src/serpapi.js';
import { dayShift, sortOffers, total } from '../public/logic.js';
import { AIRPORTS, findAirports } from '../public/airports.js';
import { validEndpoint } from '../src/push.js';
import { fixture } from './helpers.js';

test('便は安い順に整い、乗り継ぎと相場も取れる', () => {
  const r = normalizeFlights(fixture('flights'));
  assert.equal(r.offers.length, 11);
  assert.equal(r.offers[0].price, 73141);
  assert.deepEqual(r.offers[0].airlines, [{ code: 'VZ', name: 'タイ・ベトジェット・エア' }]);
  assert.equal(r.offers[0].next, 'return');
  assert.equal(r.offers.find((o) => o.price === 92576).layovers[0].at, 'HKG');
  assert.deepEqual(r.insights.range, [55000, 92000]);
  for (const o of r.offers) assert.equal(o.legs.length, o.layovers.length + 1);
});
test('帰りの便は予約先の検索に進む', () => assert.equal(normalizeFlights(fixture('return')).offers[0].next, 'booking'));
test('予約先', () => {
  const { options } = normalizeBooking(fixture('booking'));
  assert.equal(options[0].price, 71509); // 航空会社の公式より安い販売サイトが先頭に来る
  assert.deepEqual(options.find((o) => o.price === 73141).bags, ['1 free carry-on']);
});
test('カレンダーは結果なしでも壊れない', () => {
  assert.equal(normalizeCalendar(fixture('calendar')).days[0].price, 72471);
  assert.deepEqual(normalizeCalendar(fixture('empty')).days, []);
});
test('行き先から国内と価格なしを除く', () => {
  const { places } = normalizeExplore(fixture('explore'));
  assert.ok(places.length > 10);
  assert.ok(places.every((p) => p.country !== '日本' && p.price > 0 && p.code));
  assert.equal(places[0].name, '香港');
});
test('総額：往復と個数を掛け、未登録があれば不明にする', () => {
  const o = { price: 50000, minutes: 1, airlines: [{ code: 'VZ' }, { code: 'UO' }] };
  assert.equal(total(o, {}, 0, true).amount, 50000);
  assert.equal(total(o, { VZ: { fee: 3000 } }, 1, true).bagCost, null);
  assert.equal(total(o, { VZ: { fee: 3000 }, UO: { fee: 5000 } }, 2, true).amount, 70000);
  assert.equal(total(o, { VZ: { fee: 0 }, UO: { fee: 0 } }, 1, false).amount, 50000);
});
test('並べ替えは元の配列を変えない', () => {
  const a = [{ price: 2, minutes: 1 }, { price: 1, minutes: 9 }];
  assert.equal(sortOffers(a, 'price', (o) => o.price)[0].price, 1);
  assert.equal(sortOffers(a, 'time', (o) => o.price)[0].price, 2);
  assert.equal(a[0].price, 2);
});
test('日付のずれ', () => assert.equal(dayShift('2027-02-28 23:50', '2027-03-01 05:00'), 1));
test('空港検索', () => {
  assert.equal(new Set(AIRPORTS.map((a) => a.code)).size, AIRPORTS.length);
  assert.ok(findAirports('ばんこく').some((a) => a.code === 'BKK'));
  assert.ok(findAirports('パリ').some((a) => a.code === 'CDG'));
  assert.equal(findAirports('xyz')[0].code, 'XYZ');
});
test('通知の送り先は既知のサービスだけ', () => {
  assert.ok(validEndpoint('https://web.push.apple.com/abc'));
  assert.ok(validEndpoint('https://fcm.googleapis.com/fcm/send/x'));
  for (const u of ['http://web.push.apple.com/a', 'https://evilpush.apple.com.example.com/', 'https://127.0.0.1/', null]) assert.ok(!validEndpoint(u));
});
