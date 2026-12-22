// アーティファクト用の見本を preview/dist に作る。画面のコードは public/ と同じものを使う。
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
const out = 'preview/dist';
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
for (const f of ['app.js', 'logic.js', 'airports.js', 'icon-180.png', 'icon-192.png']) cpSync(`public/${f}`, `${out}/${f}`);
for (const f of ['mock.js', 'data.json']) cpSync(`preview/${f}`, `${out}/${f}`);

const swap = (s, a, b) => {
  if (!s.includes(a)) throw new Error(`見つかりません: ${a}`);
  return s.replace(a, b);
};
let html = readFileSync('public/index.html', 'utf8').replace(/<link rel="manifest"[^>]*>\n/, '').replace(/(href|src)="\/(?=\w)/g, '$1="');
html = swap(html, '</title>', '</title>\n<meta name="claude:search" content="海外航空券の運賃を比べるスマホ用アプリの見本。東京からバンコクの便を価格や所要時間で並べ、日付別の最安値カレンダー、予算からの行き先探し、値下がりの見張りを試せる。保存した運賃を表示する。iOS風の画面で、空色を使う。">');
html = swap(html, '<script type="module"', '<script src="mock.js"></script>\n<script type="module"');
writeFileSync(`${out}/index.html`, html);

// 閲覧画面の明暗の切り替え（data-theme）にも従わせる
const css = readFileSync('public/style.css', 'utf8').replace(
  /@media \(prefers-color-scheme: dark\) \{\n?([\s\S]*?\})\s*\}\n/g,
  (_, rule) => {
    const at = (root) => rule.replace(/^\s*(:root)?\s*/, (_m, r) => (r ? `${root} ` : `${root} `));
    return `@media (prefers-color-scheme: dark) {\n${at(':root:not([data-theme=light])')}\n}\n${at(':root[data-theme=dark]')}\n`;
  },
);
writeFileSync(`${out}/style.css`, `${css}:root[data-theme=light] { color-scheme: light; }\n:root[data-theme=dark] { color-scheme: dark; }\n`);
