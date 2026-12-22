// アイコンを作り直すとき用: node scripts/icons.mjs（playwright が必要）
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const b = await chromium.launch();
for (const s of [180, 192, 512]) {
  const p = await b.newPage({ viewport: { width: s, height: s } });
  await p.setContent(`<body style="margin:0"><svg viewBox="0 0 100 100" width="${s}" height="${s}" style="display:block">
    <rect width="100" height="100" fill="#ffc52e"/><g fill="#10243f">
    <rect x="20" y="30" width="60" height="9" rx="2"/><rect x="20" y="47" width="20" height="9" rx="2"/><rect x="40" y="50.5" width="14" height="2"/><rect x="54" y="47" width="18" height="9" rx="2"/><rect x="20" y="64" width="34" height="9" rx="2"/></g></svg>`);
  await p.screenshot({ path: `public/icon-${s}.png` });
}
await b.close();
