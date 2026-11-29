// quick screenshots of the split view at a few sizes: node shot.mjs [url]
import { chromium } from 'playwright-core';
const BASE = process.argv[2] || 'http://127.0.0.1:3301';
const OUT = process.env.OUT || 'out';
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']   /* --disable-gpu crashed headless Chrome here (trap int3) */ });
for (const [w, h] of [[1920, 1080], [1440, 900], [1280, 720]]) {
  const p = await (await b.newContext({ viewport: { width: w, height: h } })).newPage();
  p.on('pageerror', (e) => console.log('pageerror', e.message));
  p.on('console', (m) => { if (m.type() === 'error') console.log('console', m.text()); });
  await p.goto(BASE + '/'); await p.waitForTimeout(2500);
  await p.screenshot({ path: `${OUT}/lemon-${w}.png` });
  await p.close();
}
await b.close();
