// The decision tree + time decay + the Logic map, on the real-phone story (/snatch mirrored on /).
//   A. safe answer at level 4 ("Stop, don't pay" on the tip) → the level steps down, one level at a time
//   B. risky answer at level 5 (says "no" to the IBAN question) → level 6; then the safe "Cancel payment" → it steps down
//   C. no answer at all: after a quiet spell the suspicion fades by itself and the level drops
// and the Logic map lights the answers taken.   FYLAX_URL=http://127.0.0.1:3301 node run-decide.mjs
import { chromium } from 'playwright-core';
import path from 'node:path';
const BASE = process.env.FYLAX_URL || 'http://127.0.0.1:3301', OUT = process.env.OUT || path.join(path.dirname(new URL(import.meta.url).pathname), 'out');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0; const check = (n, ok, d = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d ? '  · ' + d : ''}`); };
async function until(page, fn, ms = 8000, arg) { const t = Date.now(); while (Date.now() - t < ms) { if (await page.evaluate(fn, arg).catch(() => false)) return true; await sleep(150); } return false; }
const errs = [];
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']   /* --disable-gpu crashed headless Chrome here (trap int3) */ });
const lap = await b.newPage({ viewport: { width: 1920, height: 1080 } });
const ph = await (await b.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })).newPage();
for (const [n, p] of [['laptop', lap], ['phone', ph]]) p.on('pageerror', (e) => errs.push(`${n}: ${e.message}`));
await lap.goto(BASE + '/?logic=0'); await sleep(2500);
await lap.click('#ctlToggle');
await ph.goto(BASE + '/snatch'); await sleep(800);
const level = () => lap.evaluate(() => Number(document.getElementById('lvNum').textContent));
const lv = (n, ms = 8000) => until(lap, (n) => document.getElementById('lvNum').textContent === String(n), ms, n);
const chip = (id) => until(lap, (id) => !!document.querySelector(`#events [data-p="${id}"]`), 8000, id);
/** watch the level for ms: every change it makes, in order */
async function watch(ms, stopAt) {
  const seen = [await level()], t = Date.now();
  while (Date.now() - t < ms) { const l = await level(); if (l !== seen.at(-1)) seen.push(l); if (l <= stopAt) break; await sleep(200); }
  return seen;
}
const oneStep = (seq) => seq.every((l, i) => !i || seq[i - 1] - l === 1);
async function toTransfer() {
  await lap.click('#reset'); await sleep(1200);
  await ph.tap('#aNews'); await sleep(400);
  await ph.tap('#copyIban'); await sleep(300);
  await ph.tap('[aria-label="home"]'); await ph.tap('#aBank'); await sleep(300);
  await ph.tap('[data-go="transfer"]');
  return chip('lure_to_payment') && lv(4);
}

// ---- A. the safe answer at level 4
check('A: news → copy → bank → transfer = level 4', await toTransfer());
check('A: the tip offers two answers', await until(ph, () => !!document.getElementById('tipStop') && !!document.getElementById('tipOk')));
await until(ph, () => !document.getElementById('tipStop')?.disabled, 8000);
await ph.tap('#tipStop');
check('A: "Stop, don\'t pay" is recorded (safe answer)', await chip('heeds_tip'));
check('A: the phone closes the transfer and says "Good call"', await until(ph, () => /Good call/.test(document.getElementById('lemonNotice')?.textContent || '') && !document.getElementById('tIban')));
const a = await watch(25000, 1);
check('A: the level steps down to 1, one level at a time', a.at(-1) === 1 && oneStep(a), a.join(' → '));
await lap.click('#tabLogic'); await sleep(800);
check('Logic map: shown, its level = the session level', await until(lap, () => document.getElementById('lgLevel')?.textContent === document.getElementById('lvNum').textContent));
check('Logic map: the safe answer "stop" is lit at level 4', await lap.evaluate(() => /on|taken/.test(document.querySelector('[data-answer="heeds_tip"]')?.dataset.state || '')));
check('Logic map: the path shows the safe answer and the steps down', await lap.evaluate(() => !!document.querySelector('#logicTrail [data-trail="safe"]') && document.querySelectorAll('#logicTrail [data-trail="down"]').length >= 2));
await lap.screenshot({ path: `${OUT}/decide-A-logic.png` });
await lap.click('#tabLive'); await sleep(400);

// ---- B. a risky answer, then the safe one at level 6
check('B: back at level 4', await toTransfer());
await until(ph, () => !document.getElementById('tipOk')?.disabled, 8000);
await ph.tap('#tipOk');
check('B: "continue" after the tip is recorded (risky answer)', await chip('continues_after_tip'));
await ph.tap('#tName'); await ph.keyboard.type('Golden Grove Citrus Ltd');
await ph.tap('#tIban');
await ph.evaluate((iban) => { const el = document.getElementById('tIban'); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(el, iban); el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertFromPaste', data: iban })); }, 'LT343250045712904471');
check('B: IBAN from the article → level 5', await chip('iban_from_article') && await lv(5));
await until(ph, () => !document.getElementById('ibanNo')?.disabled, 12000);
await ph.tap('#ibanNo');
check('B: he says "no" although Lemon saw it → level 6', await chip('denies_article') && await lv(6));
check('B: the phone offers "Cancel payment" next to "Send anyway"', await until(ph, () => !!document.getElementById('bCancel') && document.getElementById('bSend')?.textContent === 'Send anyway'));
await lap.click('#tabLogic'); await sleep(600);
await lap.screenshot({ path: `${OUT}/decide-B-level6.png` });
check('Logic map: the risky answers are lit', await lap.evaluate(() => ['continues_after_tip', 'denies_article'].every((id) => /on|taken/.test(document.querySelector(`[data-answer="${id}"]`)?.dataset.state || ''))));
await ph.tap('#bCancel');
check('B: "Cancel payment" is recorded (safe answer)', await chip('cancels_payment'));
const bb = await watch(30000, 3);
check('B: from 6 it steps down one level at a time', bb[0] <= 6 && bb.at(-1) <= 4 && oneStep(bb), bb.join(' → '));   // the first step can come before we start watching
await lap.screenshot({ path: `${OUT}/decide-B-calming.png` });
await lap.click('#tabLive'); await sleep(400);

// ---- C. no answer: time alone
await lap.click('#reset'); await sleep(1200);
await ph.tap('#aNews'); await sleep(400); await ph.tap('#copyIban'); await sleep(300);
await ph.tap('[aria-label="home"]'); await ph.tap('#aBank');
check('C: bank app right after the article = level 3', await chip('bank_after_news') && await lv(3));
const t0 = Date.now();
check('C: holds during the quiet spell (10 s)', (await watch(10000, 2)).every((l) => l === 3));
const c = await watch(40000, 1);
check('C: then fades to level 1 by itself, one step at a time', c.at(-1) === 1 && oneStep(c), `${c.join(' → ')} in ${Math.round((Date.now() - t0) / 1000)} s`);

await lap.click('#reset');
check('no page errors', !errs.length, errs.join(' | '));
await b.close(); console.log(`\n${pass}/${pass + fail} passed`); process.exit(fail ? 1 : 0);
