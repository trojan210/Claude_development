// アーティファクト用の見本。外部に接続できないので、保存した実際の応答を /api の代わりに返す。
{
  const real = window.fetch.bind(window);
  const data = real('data.json').then((r) => r.json());
  const LIMIT = '見本では、東京 – バンコク（2/7 – 2/14、大人1人、エコノミー）だけ表示できます';
  const TRIP = { dep: 'NRT,HND', arr: 'BKK', out: '2027-02-07', ret: '2027-02-14', adults: 1, cabin: 1, stops: 0, carry: false };
  const fits = (q) => ['dep', 'arr', 'out', 'ret', 'adults', 'cabin'].every((k) => String(q[k]) === String(TRIP[k]));
  let watches = null;

  async function answer(url, init) {
    const d = await data;
    const p = Object.fromEntries(url.searchParams);
    const body = init?.body ? JSON.parse(init.body) : null;
    const path = url.pathname.split('/api')[1];
    watches ??= [{
      id: '1', label: '東京 – バンコク（2/7発）', query: TRIP, target: 65000, every: 1, checked: d.flights.fetched, error: null, ended: false,
      points: d.flights.insights.history.map(([t, price]) => [t * 1000, price]),
    }];
    if (init?.method === 'DELETE') return (watches = watches.filter((w) => !path.endsWith(`/${w.id}`))), { ok: true };
    switch (path) {
      case '/state': return { usage: { used: 21, limit: 230 }, alerts: [] };
      case '/flights': {
        if (!fits(p)) throw new Error(LIMIT);
        const max = [Infinity, 0, 1, 2][+p.stops || 0];
        return { ...d.flights, offers: d.flights.offers.filter((o) => o.layovers.length <= max) };
      }
      case '/return':
      case '/booking':
        if (body.token !== 'best') throw new Error('見本では、最安の便だけ先に進めます');
        return d[path.slice(1)];
      case '/calendar':
        if (p.dep !== TRIP.dep || !p.arr.startsWith('BKK') || p.month !== '2027-02' || p.days !== '7') throw new Error('見本のカレンダーは、東京 – バンコクの2027年2月、7泊だけ表示できます');
        return d.calendar;
      case '/explore': return { ...d.explore, places: d.explore.places.filter((x) => x.price <= +p.budget) };
      case '/watches':
        if (!body) return { watches };
        watches = [{ id: String(Date.now()), ...body, checked: Date.now(), error: null, ended: false, points: [[Date.now(), d.flights.offers[0].price]] }, ...watches];
        return { id: watches[0].id };
      default: throw new Error('この操作は公開版で使えます');
    }
  }
  window.fetch = async (input, init) => {
    const url = new URL(input, 'https://sample.invalid');
    if (!url.pathname.startsWith('/api/')) return real(input, init);
    await new Promise((r) => setTimeout(r, 350));
    try {
      return Response.json(await answer(url, init));
    } catch (e) {
      return Response.json({ error: e.message }, { status: 400 });
    }
  };
  document.addEventListener('submit', (e) => {
    if (e.target.target !== '_blank') return;
    e.preventDefault();
    const box = document.getElementById('toast');
    box.textContent = '予約先は公開版で開けます';
    box.classList.add('on');
    setTimeout(() => box.classList.remove('on'), 2500);
  });
  // 見本のデータがある条件から始める
  try {
    localStorage.form ??= JSON.stringify({ ...TRIP, round: true, bags: 0 });
  } catch {}
}
