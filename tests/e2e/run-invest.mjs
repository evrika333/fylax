// The pitch story: a 50-year-old reads an investment article on his phone ("send €200, get €350 back in
// 10 days"), goes straight to his bank app and sends €200. Lemon catches the behaviour (article → transfer,
// hesitation, new payee), warns, pauses the payment, asks, stops it and tells his daughter. The bank view
// (the bank without Lemon) only sees a plain €200 transfer.   FYLAX_URL=http://127.0.0.1:3301 node run-invest.mjs
import { chromium } from 'playwright-core';
import path from 'node:path';
const BASE = process.env.FYLAX_URL || 'http://127.0.0.1:3301', OUT = process.env.OUT || path.join(path.dirname(new URL(import.meta.url).pathname), 'out');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0; const check = (n, ok, d = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d ? '  · ' + d : ''}`); };
async function until(page, fn, ms = 8000, arg) { const t = Date.now(); while (Date.now() - t < ms) { if (await page.evaluate(fn, arg).catch(() => false)) return true; await sleep(150); } return false; }
const errs = [];
const b = await chromium.launch({ args: ['--disable-gpu'] });
const lap = await b.newPage({ viewport: { width: 1920, height: 1080 } });
const ph = await (await b.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })).newPage();
for (const [n, p] of [['laptop', lap], ['phone', ph]]) p.on('pageerror', (e) => errs.push(`${n}: ${e.message}`));
await lap.goto(BASE + '/'); await sleep(2500);
await lap.click('#ctlToggle'); await lap.click('#reset'); await sleep(800);
await ph.goto(BASE + '/snatch'); await sleep(800);
const lvl = () => lap.evaluate(() => Number(document.getElementById('lvNum').textContent));
const chip = (id) => until(lap, (id) => !!document.querySelector(`#events [data-p="${id}"]`), 8000, id);

await ph.tap('#lemCard'); await sleep(1500);
check('laptop mirrors the phone', await until(lap, () => !!document.querySelector('.mir-in #sHome')));
// 1. he reads the article
await ph.tap('#aNews');
check('the News app shows the investment article', await until(ph, () => /€350 back in 10 days/.test(document.getElementById('sNews')?.textContent || '')));
check('Lemon view: "Read an investment promise" → level 2', await chip('investment_lure') && await until(lap, () => document.getElementById('lvNum').textContent === '2'));
check('bank view: nothing yet', await lap.evaluate(() => /No account activity/.test(document.getElementById('bankView').textContent)));
await ph.tap('#copyIban'); await sleep(2500);
// 2. straight to the bank app, new transfer
await ph.tap('[aria-label="home"]'); await ph.tap('#aBank'); await ph.tap('[data-go="transfer"]');
check('Lemon view: "From the article straight to a payment" → level 6', await chip('lure_to_payment') && (await lvl()) === 6);
check('phone: Lemon warning banner', await until(ph, () => /Guaranteed returns are a classic scam/.test(document.getElementById('lemonNotice')?.textContent || '')));
check('the hidden simulated phone stays quiet (no overlay, no voice check)', await lap.evaluate(() => document.getElementById('phLemon')?.hidden !== false));
// 3. he hesitates
await sleep(9500);
check('Lemon view: hesitation on the transfer form', await chip('idle_on_review'));
// 4. fills in and sends €200
await ph.tap('#tName'); await ph.keyboard.type('Nordic Yield Partners UAB');
await ph.tap('#tIban'); await ph.keyboard.type('LT123250045712904471');
await ph.tap('#tAmt'); await ph.keyboard.type('200');
await ph.tap('#bSend');
check('phone: Lemon pauses the payment and asks', await until(ph, () => /promise you a return/.test(document.getElementById('investCheck')?.textContent || '')));
check('Lemon view: "New payee"', await chip('new_payee'));
check('bank view (no Lemon): a plain €200 transfer, sent, nothing flagged', await until(lap, () => { const t = document.getElementById('bankView').textContent; return /Something happened/.test(t) && /sent/.test(t) && !/level|Lemon|scam/i.test(t); }));
await ph.tap('#checkYes');
check('phone: "This is an investment scam", payment stopped', await until(ph, () => document.getElementById('investCheck')?.dataset.stage === 'scam'));
check('Lemon view: "Payment stopped" → level 7', await chip('stopped') && await until(lap, () => document.getElementById('lvNum').textContent === '7'));
check('narration bar tells the story', /Investment article/.test(await lap.textContent('#scnBar')));
await lap.screenshot({ path: `${OUT}/invest-laptop.png` });
await ph.screenshot({ path: `${OUT}/invest-phone.png` });
await ph.tap('#checkDone');
await lap.click('#reset'); await sleep(800);
check('no page errors', !errs.length, errs.join(' | '));
await b.close(); console.log(`\n${pass}/${pass + fail} passed`); process.exit(fail ? 1 : 0);
