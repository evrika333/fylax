// The live page with the behaviour scenarios: the banking-trojan and mule scenarios play to level 7, each
// behaviour shows as a chip in the Lemon view, the vertical level column follows the level, no page errors.   FYLAX_URL=http://127.0.0.1:3301 node chk-patterns.mjs
import { chromium } from 'playwright-core';
const BASE = process.env.FYLAX_URL || 'http://127.0.0.1:3301', OUT = process.env.OUT || '.';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0; const check = (n, ok, d = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d ? ' · ' + d : ''}`); };
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']   /* --disable-gpu crashed headless Chrome here (trap int3) */ });
const p = await b.newPage({ viewport: { width: 1920, height: 1080 } });
const errs = []; p.on('pageerror', (e) => errs.push(e.message));
await p.goto(BASE + '/'); await sleep(2500);
await p.click('#ctlToggle');   // expand the demo controls
await p.click('#reset'); await sleep(800);
check('level column: 7 arrows, level 1 current', await p.evaluate(() => document.querySelectorAll('#levelColumn [data-vlevel]').length === 7 && document.querySelector('#levelColumn [data-vlevel="1"]').dataset.state === 'current'));
const STEPS = { trojan: 10, mule: 7 };
for (const id of ['trojan', 'mule']) {
  await p.click('#reset'); await sleep(600);
  await p.click('#scnBtn'); await sleep(300);
  await p.click(`#scnPop [data-scn="${id}"]`); await sleep(600);
  for (let i = 0; i < 14; i++) { await p.evaluate(() => document.querySelector('#scnBar [data-n]')?.click()); await sleep(350); }
  await sleep(1500);
  const t = await p.evaluate(() => ({ lv: document.getElementById('lvNum').textContent, bar: document.getElementById('scnBar').textContent, chips: document.querySelectorAll('#events [data-p]').length }));
  check(`scenario ${id} finishes at level 7`, t.lv === '7' && /Finished/.test(t.bar), `level ${t.lv} · ${t.bar.slice(0, 60)}`);
  check(`scenario ${id}: every behaviour shows as a chip`, t.chips >= STEPS[id] - 1, `${t.chips} chips`);
  check(`level column follows the level (${id})`, await p.evaluate(() => document.querySelector('#levelColumn [data-state="current"]')?.dataset.vlevel === document.getElementById('lvNum').textContent));
  await p.screenshot({ path: `${OUT}/pat-scn-${id}.png` });
}
await p.click('#reset');
check('no page errors', !errs.length, errs.join(' | '));
await b.close(); console.log(`\n${pass}/${pass + fail} passed`); process.exit(fail ? 1 : 0);
