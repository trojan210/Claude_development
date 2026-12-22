// 運賃の取得元。乗り換えるときは、このファイルの search* を同じ形で返すように差し替える。
const ENDPOINT = 'https://mcp.serpapi.com/mcp';
const LOCALE = { currency: 'JPY', hl: 'ja', gl: 'jp' };

// カレンダーは複数空港をまとめて指定できないため、都市IDに置き換える。
const CITY_IDS = {
  'NRT,HND': '/m/07dfk',
  'BKK,DMK': '/m/0fn2g',
  'LHR,LGW': '/m/04jpl',
  'CDG,ORY': '/m/05qtj',
};
const calendarId = (codes) => CITY_IDS[codes] ?? codes.split(',')[0];

export class ProviderError extends Error {
  // billed: 検索回数を消費した可能性があるか
  constructor(message, billed) {
    super(message);
    this.billed = billed;
  }
}

async function call(env, params) {
  let res;
  let body;
  try {
    res = await fetch(env.SERPAPI_URL || ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        // キーは URL に載せない（ログに残るため）
        Authorization: `Bearer ${env.SERPAPI_KEY}`,
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'search', arguments: { params: { ...LOCALE, ...params }, mode: 'complete' } },
      }),
      signal: AbortSignal.timeout(45_000),
    });
    body = await res.text();
  } catch {
    throw new ProviderError('運賃の取得元から応答がありません。少し待ってからやり直してください。', true);
  }
  if (!res.ok) throw new ProviderError(`運賃の取得元がエラーを返しました（${res.status}）。`, false);

  let data;
  try {
    const result = JSON.parse(body).result;
    const text = result.content[0].text;
    if (result.isError) {
      console.error('provider error', text.slice(0, 300));
      throw new ProviderError(providerMessage(text), false);
    }
    data = JSON.parse(text);
  } catch (e) {
    if (e instanceof ProviderError) throw e;
    throw new ProviderError('運賃の取得元の応答を読み取れませんでした。', true);
  }
  // 「結果なし」も error に入って返るが、これは失敗ではない
  if (data.error && !/hasn't returned any results/i.test(data.error)) {
    console.error('provider error', data.error);
    throw new ProviderError(providerMessage(data.error), false);
  }
  return data;
}

function providerMessage(text) {
  if (/api key/i.test(text)) return 'SerpApiのキーが正しくありません。登録したキーを確認してください。';
  if (/run out|limit|429/i.test(text)) return 'SerpApiの検索回数を使い切りました。回数が戻るまでお待ちください。';
  return '運賃を取得できませんでした。条件を変えてやり直してください。';
}

const minutesOf = (f) => ({
  from: f.departure_airport.id,
  to: f.arrival_airport.id,
  depart: f.departure_airport.time,
  arrive: f.arrival_airport.time,
  minutes: f.duration,
  flight: f.flight_number,
  airline: f.airline,
});

export function normalizeFlights(d) {
  const offers = [...(d.best_flights ?? []), ...(d.other_flights ?? [])]
    .filter((o) => Number.isFinite(o.price) && o.flights?.length)
    .map((o) => ({
      price: o.price,
      minutes: o.total_duration,
      legs: o.flights.map(minutesOf),
      layovers: (o.layovers ?? []).map((l) => ({ at: l.id, name: l.name, minutes: l.duration })),
      airlines: [...new Map(o.flights.map((f) => [f.flight_number.split(' ')[0], f.airline]))].map(
        ([code, name]) => ({ code, name }),
      ),
      token: o.departure_token ?? o.booking_token ?? null,
      next: o.departure_token ? 'return' : o.booking_token ? 'booking' : null,
    }))
    .sort((a, b) => a.price - b.price || a.minutes - b.minutes);
  const pi = d.price_insights;
  return {
    offers,
    insights: pi
      ? {
          level: pi.price_level ?? null,
          range: pi.typical_price_range ?? null,
          history: pi.price_history ?? [],
        }
      : null,
    googleUrl: d.search_metadata?.google_flights_url ?? null,
  };
}

export function normalizeBooking(d) {
  return {
    bags: d.baggage_prices ?? null,
    options: (d.booking_options ?? [])
      .map((o) => o.together)
      .filter((o) => o && Number.isFinite(o.price))
      .map((o) => ({
        seller: o.book_with,
        price: o.price,
        title: o.option_title ?? null,
        bags: o.baggage_prices ?? [],
        url: o.booking_request?.url ?? null,
        post: o.booking_request?.post_data ?? null,
      }))
      .sort((a, b) => a.price - b.price),
    googleUrl: d.search_metadata?.google_flights_url ?? null,
  };
}

export const normalizeCalendar = (d) => ({
  days: (d.prices ?? [])
    .filter((p) => Number.isFinite(p.price))
    .map((p) => ({ out: p.outbound_date, ret: p.return_date ?? null, price: p.price })),
});

// 価格のない都市と国内の都市は、海外航空券の比較にならないので除く
export const normalizeExplore = (d) => ({
  places: (d.destinations ?? [])
    .filter((p) => Number.isFinite(p.flight_price) && p.destination_airport?.code && p.country !== '日本')
    .map((p) => ({
      name: p.name,
      country: p.country,
      code: p.destination_airport.code,
      price: p.flight_price,
      out: p.start_date,
      ret: p.end_date,
      minutes: p.flight_duration ?? null,
      stops: p.number_of_stops ?? null,
      airline: p.airline ?? null,
    }))
    .sort((a, b) => a.price - b.price),
});

function tripParams(q) {
  return {
    engine: 'google_flights',
    departure_id: q.dep,
    arrival_id: q.arr,
    type: q.ret ? '1' : '2',
    outbound_date: q.out,
    ...(q.ret && { return_date: q.ret }),
    adults: String(q.adults),
    travel_class: String(q.cabin),
    ...(q.stops && { stops: String(q.stops) }),
    ...(q.carry && { bags: String(q.adults) }),
  };
}

export const searchFlights = async (env, q) => normalizeFlights(await call(env, tripParams(q)));
export const searchReturn = async (env, q, token) =>
  normalizeFlights(await call(env, { ...tripParams(q), departure_token: token }));
export const searchBooking = async (env, q, token) =>
  normalizeBooking(await call(env, { ...tripParams(q), booking_token: token }));

export const searchCalendar = async (env, q) =>
  normalizeCalendar(
    await call(env, {
      engine: 'google_flights_calendar',
      departure_id: calendarId(q.dep),
      arrival_id: calendarId(q.arr),
      type: q.days ? '1' : '2',
      ...(q.days && { round_trip_days: String(q.days) }),
      date_range_start: q.from,
      date_range_end: q.to,
      adults: String(q.adults),
      travel_class: String(q.cabin),
      ...(q.stops && { stops: String(q.stops) }),
    }),
  );

export const searchExplore = async (env, q) =>
  normalizeExplore(
    await call(env, {
      engine: 'google_travel_explore',
      departure_id: q.dep,
      travel_mode: '1',
      month: String(q.month),
      travel_duration: String(q.length),
      adults: String(q.adults),
      ...(q.budget && { max_price: String(q.budget) }),
      ...(q.stops && { stops: String(q.stops) }),
    }),
  );
