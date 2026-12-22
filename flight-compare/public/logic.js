// 画面に依存しない計算
export const yen = (n) => `${n.toLocaleString('ja-JP')}円`;
export const man = (n) => (n >= 995_000 ? `${Math.round(n / 10_000)}万` : `${(n / 10_000).toFixed(1)}万`);
export const hours = (m) => (m < 60 ? `${m}分` : `${Math.floor(m / 60)}時間${m % 60 ? `${m % 60}分` : ''}`);
export const addDays = (d, n) => new Date(Date.parse(d) + n * 86_400_000).toISOString().slice(0, 10);
export const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);
export const todayJst = () => new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10);
export const dateLabel = (d) => {
  const t = new Date(d);
  return `${t.getUTCMonth() + 1}/${t.getUTCDate()}（${'日月火水木金土'[t.getUTCDay()]}）`;
};
export const dayShift = (depart, arrive) => daysBetween(depart.slice(0, 10), arrive.slice(0, 10));

// 総額 = 運賃 + 預け荷物代（片道1個あたりの登録額 × 個数 × 片道か往復か）
// 会社をまたぐ乗り継ぎは、少なく見積もらないよう高いほうを使う。1社でも未登録なら不明とする。
export function total(offer, fees, bags, roundTrip) {
  if (!bags) return { amount: offer.price, bagCost: 0, missing: [] };
  const missing = offer.airlines.filter((a) => fees[a.code]?.fee == null);
  if (missing.length) return { amount: offer.price, bagCost: null, missing };
  const bagCost = Math.max(...offer.airlines.map((a) => fees[a.code].fee)) * bags * (roundTrip ? 2 : 1);
  return { amount: offer.price + bagCost, bagCost, missing: [] };
}

export function sortOffers(offers, by, cost) {
  const key = by === 'time' ? (o) => [o.minutes, cost(o)] : (o) => [cost(o), o.minutes];
  return [...offers].sort((a, b) => {
    const [a1, a2] = key(a);
    const [b1, b2] = key(b);
    return a1 - b1 || a2 - b2;
  });
}
