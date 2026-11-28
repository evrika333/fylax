// The 135 behaviour patterns on the live page: every level's list shows all its patterns with a weight
// and (where there is one) the research id; the banking-trojan and mule scenarios play to level 7;
// the map has no overlapping labels; no page errors.   FYLAX_URL=http://127.0.0.1:3301 node chk-patterns.mjs
import { chromium } from 'playwright-core';
const BASE = process.env.FYLAX_URL || 'http://127.0.0.1:3301', OUT = process.env.OUT || '.';
const EXPECT = { 1: 11, 2: 21, 3: 11, 4: 14, 5: 33, 6: 32, 7: 13 };   // 135 patterns
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0; const check = (n, ok, d = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d ? ' · ' + d : ''}`); };
const b = await chromium.launch({ args: ['--disable-gpu'] });
const p = await b.newPage({ viewport: { width: 1920, height: 1080 } });
const errs = []; p.on('pageerror', (e) => errs.push(e.message));
await p.goto(BASE + '/'); await sleep(2500);
await p.click('[data-mode="2d"]'); await sleep(400);   // the network map (the 3D chart is the default)
await p.click('#ctlToggle');   // expand the demo controls
await p.click('#reset'); await sleep(800);
let total = 0;
for (let l = 1; l <= 7; l++) {
  await p.evaluate((l) => [...document.querySelectorAll('.m-hub')].find((h) => h.querySelector('i')?.textContent === String(l))?.click(), l);
  await sleep(350);
  const r = await p.evaluate(() => ({ rows: document.querySelectorAll('#lvPop .pr').length, weights: [...document.querySelectorAll('#lvPop .pr')].filter((x) => /w [+-]?\d/.test(x.textContent)).length, refs: document.querySelectorAll('#lvPop .ref').length }));
  total += r.rows;
  check(`level ${l} list shows all ${EXPECT[l]} patterns, each with a weight`, r.rows === EXPECT[l] && r.weights === r.rows, `${r.rows} rows, ${r.weights} weights, ${r.refs} research ids`);
  if (l === 5) await p.screenshot({ path: `${OUT}/pat-level5.png` });
  await p.keyboard.press('Escape'); await p.mouse.click(5, 5); await sleep(150);
}
check('135 patterns in total', total === 135, String(total));
for (const id of ['trojan', 'mule']) {
  await p.click('#reset'); await sleep(600);
  await p.click('#scnBtn'); await sleep(300);
  await p.click(`#scnPop [data-scn="${id}"]`); await sleep(600);
  for (let i = 0; i < 14; i++) { await p.evaluate(() => document.querySelector('#scnBar [data-n]')?.click()); await sleep(350); }
  await sleep(1500);
  const t = await p.evaluate(() => ({ lv: document.getElementById('lvNum').textContent, bar: document.getElementById('scnBar').textContent }));
  check(`scenario ${id} finishes at level 7`, t.lv === '7' && /Finished/.test(t.bar), `level ${t.lv} · ${t.bar.slice(0, 60)}`);
  check(`map labels do not overlap (${id})`, await p.evaluate(() => { const r = [...document.querySelectorAll('.m-leaf, .m-hub, .m-you, .m-more')].map((e) => e.getBoundingClientRect()).filter((a) => a.width); return r.every((a, i) => r.every((c, j) => i >= j || a.right <= c.left + 1 || c.right <= a.left + 1 || a.bottom <= c.top + 1 || c.bottom <= a.top + 1)); }));
  await p.screenshot({ path: `${OUT}/pat-scn-${id}.png` });
}
await p.click('#reset');
check('no page errors', !errs.length, errs.join(' | '));
await b.close(); console.log(`\n${pass}/${pass + fail} passed`); process.exit(fail ? 1 : 0);
