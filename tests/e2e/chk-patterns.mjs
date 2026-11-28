// Quick check of the 100+ research patterns: every level list opens, refs shown, new scenarios play to the end.
import { chromium } from 'playwright-core';
const BASE = process.env.FYLAX_URL || 'http://127.0.0.1:3301', OUT = process.env.OUT || '.';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0; const check = (n, ok, d = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d ? ' · ' + d : ''}`); };
const b = await chromium.launch({ args: ['--disable-gpu'] });
const p = await b.newPage({ viewport: { width: 1920, height: 1080 } });
const errs = []; p.on('pageerror', (e) => errs.push(e.message));
await p.goto(BASE + '/'); await sleep(2500);
const n = await p.evaluate(() => window.LemonLevels.PATTERNS.length);
check('over 100 patterns loaded', n > 100, String(n));
check('every pattern has a map node', await p.evaluate(() => window.LemonLevels.PATTERNS.every((x) => document.querySelector(`.m-leaf[data-p="${x.id}"]`))));
for (let l = 1; l <= 7; l++) {
  await p.evaluate((l) => [...document.querySelectorAll('.m-hub')].find((h) => h.querySelector('i')?.textContent === String(l))?.click(), l);
  await sleep(300);
  const r = await p.evaluate(() => ({ rows: document.querySelectorAll('#lvPop .pr').length, refs: document.querySelectorAll('#lvPop .ref').length, scroll: (() => { const e = document.getElementById('lvPop'); return e.scrollHeight > e.clientHeight ? 'scrolls' : 'fits'; })() }));
  const want = await p.evaluate((l) => window.LemonLevels.PATTERNS.filter((x) => x.level === l).length, l);
  check(`level ${l} list shows all ${want} patterns`, r.rows === want, `${r.rows} rows, ${r.refs} refs, ${r.scroll}`);
  if (l === 5) await p.screenshot({ path: `${OUT}/pat-level5.png` });
  await p.evaluate((l) => [...document.querySelectorAll('.m-hub')].find((h) => h.querySelector('i')?.textContent === String(l))?.click(), l);
}
for (const id of ['trojan', 'mule']) {
  await p.click('#reset'); await sleep(500);
  await p.click('#scnBtn'); await sleep(300);
  await p.click(`#scnPop [data-scn="${id}"]`); await sleep(500);
  const steps = await p.evaluate((id) => window.LemonLevels.SCENARIOS.find((s) => s.id === id).steps.length, id);
  for (let i = 0; i < steps + 2; i++) { await p.evaluate(() => document.querySelector('#scnBar [data-n]')?.click()); await sleep(400); }
  const t = await p.evaluate(() => ({ lv: document.getElementById('lvNum').textContent, bar: document.getElementById('scnBar').textContent }));
  check(`scenario ${id} finishes at level 7`, t.lv === '7' && /Finished/.test(t.bar), `level ${t.lv} · ${t.bar.slice(0, 60)}`);
  await p.screenshot({ path: `${OUT}/pat-scn-${id}.png` });
}
check('map labels do not overlap', await p.evaluate(() => { const r = [...document.querySelectorAll('.m-leaf:not(.gone), .m-hub, .m-you')].map((e) => e.getBoundingClientRect()).filter((a) => a.width); return r.every((a, i) => r.every((c, j) => i >= j || a.right <= c.left + 1 || c.right <= a.left + 1 || a.bottom <= c.top + 1 || c.bottom <= a.top + 1)); }));
check('no page errors', !errs.length, errs.join(' | '));
await b.close(); console.log(`\n${pass}/${pass + fail} passed`); process.exit(fail ? 1 : 0);
