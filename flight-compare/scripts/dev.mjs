// 手元で動かす。Workers のローカル環境は HTTPS_PROXY を使わないため、
// 運賃APIへの通信だけこの中継を通す。中継は 127.0.0.1 でのみ待ち受ける。
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';

if (process.env.HTTPS_PROXY && !process.env.NODE_USE_ENV_PROXY) {
  const child = spawn(process.execPath, process.argv.slice(1), {
    stdio: 'inherit',
    env: { ...process.env, NODE_USE_ENV_PROXY: '1' },
  });
  for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => child.kill(s));
  child.on('exit', (c) => process.exit(c ?? 0));
} else {
  const relay = createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    try {
      const r = await fetch('https://mcp.serpapi.com/mcp', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: req.headers.accept,
          Authorization: req.headers.authorization,
        },
        body: Buffer.concat(chunks),
      });
      res.writeHead(r.status, { 'Content-Type': 'application/json' }).end(await r.text());
    } catch (e) {
      res.writeHead(502).end(String(e));
    }
  }).listen(8799, '127.0.0.1');
  const w = spawn(
    'npx',
    ['wrangler', 'dev', '--port', '8788', '--test-scheduled', '--var', 'SERPAPI_URL:http://127.0.0.1:8799/', ...process.argv.slice(2)],
    { stdio: 'inherit' },
  );
  for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => w.kill(s));
  w.on('exit', (c) => (relay.close(), process.exit(c ?? 0)));
}
