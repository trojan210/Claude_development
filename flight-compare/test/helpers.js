import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';

export const fixture = (n) => JSON.parse(readFileSync(new URL(`./fixtures/${n}.json`, import.meta.url)));

// D1 と同じ呼び方ができる、メモリ上の SQLite
export function memoryD1() {
  const db = new DatabaseSync(':memory:');
  const prepare = (sql, args = []) => ({
    bind: (...a) => prepare(sql, a),
    first: async () => db.prepare(sql).get(...args) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...args) }),
    run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...args).changes) } }),
    exec: () => (/^\s*select/i.test(sql) ? { results: db.prepare(sql).all(...args) } : (db.prepare(sql).run(...args), { results: [] })),
  });
  return { prepare, batch: async (list) => list.map((s) => s.exec()) };
}

export const reply = (data, isError = false) =>
  Response.json({ result: { isError, content: [{ text: typeof data === 'string' ? data : JSON.stringify(data) }] } });
