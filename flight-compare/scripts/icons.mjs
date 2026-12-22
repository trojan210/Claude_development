// アイコンを作り直すとき用: node scripts/icons.mjs（playwright が必要）
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const b = await chromium.launch();
for (const s of [180, 192, 512]) {
  const p = await b.newPage({ viewport: { width: s, height: s } });
  await p.setContent(`<body style="margin:0"><svg viewBox="0 0 100 100" width="${s}" height="${s}" style="display:block">
    <defs><linearGradient id="g" x2="1" y2="1"><stop stop-color="#1d2a33"/><stop offset="1" stop-color="#0a0e11"/></linearGradient>
    <linearGradient id="b" x2="0" y2="1"><stop stop-color="#a5e2ff"/><stop offset="1" stop-color="#3fb4f2"/></linearGradient></defs>
    <rect width="100" height="100" fill="url(#g)"/><g fill="url(#b)">
    <rect x="20" y="29" width="60" height="10" rx="5"/><rect x="20" y="46" width="21" height="10" rx="5"/><rect x="44" y="50" width="8" height="2" rx="1"/><rect x="55" y="46" width="19" height="10" rx="5"/><rect x="20" y="63" width="36" height="10" rx="5"/></g></svg>`);
  await p.screenshot({ path: `public/icon-${s}.png` });
}
await b.close();
