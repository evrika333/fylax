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
check('behaviour meter still high after the article', await lap.evaluate(() => parseInt(document.getElementById('owner').textContent.match(/(\d+)%/)[1]) >= 75));
check('bank view: nothing yet', await lap.evaluate(() => /No account activity/.test(document.getElementById('bankView').textContent)));
await ph.tap('#copyIban'); await sleep(2500);
// 2. bank app, new recipient: level 4
await ph.tap('[aria-label="home"]'); await ph.tap('#aBank'); await ph.tap('[data-go="transfer"]');
check('Lemon view: "From the article to a new recipient" → level 4', await chip('lure_to_payment') && await until(lap, () => document.getElementById('lvNum').textContent === '4'));
check('the hidden simulated phone stays quiet (no overlay, no voice check)', await lap.evaluate(() => document.getElementById('phLemon')?.hidden !== false));
// 3. he types the payee and pastes the article's IBAN: level 5 + Lemon's question, answers locked while reading
await ph.tap('#tName'); await ph.keyboard.type('Nordic Yield Partners UAB');
await ph.tap('#tIban');
await ph.evaluate((iban) => { const el = document.getElementById('tIban'); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(el, iban); el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertFromPaste', data: iban })); }, 'LT343250045712904471');
check('IBAN pasted from the article → level 5', await chip('iban_from_article') && await until(lap, () => document.getElementById('lvNum').textContent === '5'));
check('phone: Lemon asks "Is this IBAN from the article?"', await until(ph, () => /from the article you just read/.test(document.getElementById('ibanCheck')?.textContent || '')));
check('the answers are locked while he reads', await ph.evaluate(() => document.getElementById('ibanYes').disabled && /you can answer in/.test(document.getElementById('ibanLock').textContent)));
check('answers unlock after the reading time', await until(ph, () => !document.getElementById('ibanYes')?.disabled, 12000));
await ph.tap('#ibanYes');
check('he confirms it is from the article → level 6', await chip('confirms_article') && await until(lap, () => document.getElementById('lvNum').textContent === '6'));
check('phone: "please don\'t send"', await until(ph, () => /don't send/.test(document.getElementById('lemonNotice')?.textContent || '')));
// 4. sends it anyway: the banks' scam-account API blocks it → level 7, a guardian call is needed
await ph.tap('#tAmt'); await ph.keyboard.type('200');
await ph.tap('#bSend');
check('send anyway → blocked by the scam-account API (reported 12× by 4 banks)', await until(ph, () => /reported 12 times by 4 banks/.test(document.getElementById('blocked')?.textContent || '')));
check('Lemon view: "Known scam account" → level 7', await chip('mule') && await until(lap, () => document.getElementById('lvNum').textContent === '7'));
check('bank view (no Lemon): 0 alerts, every check green, approved · sent', await until(lap, () => { const t = document.getElementById('bankView').textContent; return document.getElementById('bankAlerts').textContent === '0' && /approved · sent/.test(t) && /result: approved · no alert/.test(t) && !/Lemon|scam|level/i.test(t.replace('the bank on its own', '')); }));
check('behaviour meter: from normal (97%) down to "not normal behaviour"', await lap.evaluate(() => { const t = document.getElementById('owner').textContent; return /not normal behaviour/.test(t) && parseInt(t.match(/(\d+)%/)[1]) < 40; }));
check('Lemon view counts the behaviours it saw', await lap.evaluate(() => Number(document.querySelector('#lemonCount b').textContent) >= 5));
await ph.tap('#callGuardian');
check('call your guardian: the call screen', await until(ph, () => !!document.getElementById('calling')));
check('Eleni (stand-in, no guardian phone open) blocks it', await until(ph, () => document.getElementById('blocked')?.dataset.stage === 'refused', 10000));
await lap.screenshot({ path: `${OUT}/invest-laptop.png` });
await ph.screenshot({ path: `${OUT}/invest-phone.png` });
await ph.tap('#blockedClose');
await lap.click('#reset'); await sleep(800);
check('no page errors', !errs.length, errs.join(' | '));
await b.close(); console.log(`\n${pass}/${pass + fail} passed`); process.exit(fail ? 1 : 0);
