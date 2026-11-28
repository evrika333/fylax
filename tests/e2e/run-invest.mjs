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

const lv = (n) => until(lap, (n) => document.getElementById('lvNum').textContent === String(n), 8000, n);
const notice = (re) => until(ph, (re) => new RegExp(re).test(document.getElementById('lemonNotice')?.textContent || ''), 8000, re);
// the first tap is the News app itself, NOT the Lemon card (on the real phone that tap's async reset used to wipe the story)
await ph.tap('#aNews');
check('laptop mirrors the phone (first tap was News, not the Lemon card)', await until(lap, () => !!document.querySelector('.mir-in #sNews')));
// 1. he reads the lemon-grove article: counts, but stays level 1
check('the News app shows the lemon-grove article', await until(ph, () => /lemon grove/i.test(document.getElementById('sNews')?.textContent || '')));
check('Lemon view: "Read an investment promise" seen, still level 1', await chip('investment_lure') && await lv(1));
check('behaviour meter still high after the article', await lap.evaluate(() => parseInt(document.getElementById('owner').textContent.match(/(\d+)%/)[1]) >= 75));
check('bank view: nothing yet', await lap.evaluate(() => /No account activity/.test(document.getElementById('bankView').textContent)));
// 2. copies the IBAN: level 2 + a quiet Lemon note
await ph.tap('#copyIban');
check('copy IBAN from the news → level 2', await chip('iban_copied') && await lv(2));
check('phone: level-2 note "Lemon noticed"', await notice('Lemon noticed') && await ph.evaluate(() => document.getElementById('lemonNotice').dataset.tone === 'info'));
// 3. opens the bank app right after the news: level 3 + warning banner
await ph.tap('[aria-label="home"]'); await ph.tap('#aBank');
check('bank app right after the article → level 3', await chip('bank_after_news') && await lv(3));
check('phone: level-3 warning "you just read an article"', await notice('you just read an article') && await ph.evaluate(() => document.getElementById('lemonNotice').dataset.tone === 'warn'));
// 4. new transfer: level 4 + the tip sheet (closable only after reading)
await ph.tap('[data-go="transfer"]');
check('transfer to a new recipient → level 4', await chip('lure_to_payment') && await lv(4));
check('phone: level-4 tip sheet, locked while reading', await until(ph, () => !!document.getElementById('lemonTip') && document.getElementById('tipOk').disabled));
check('the tip can be closed after the reading time', await until(ph, () => document.getElementById('tipOk') && !document.getElementById('tipOk').disabled, 8000));
await ph.tap('#tipOk');
check('the hidden simulated phone stays quiet (no overlay, no voice check)', await lap.evaluate(() => document.getElementById('phLemon')?.hidden !== false));
// 5. he types the payee and pastes the article's IBAN: level 5 + Lemon's question, answers locked while reading
await ph.tap('#tName'); await ph.keyboard.type('Golden Grove Citrus Ltd');
await ph.tap('#tIban');
await ph.evaluate((iban) => { const el = document.getElementById('tIban'); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(el, iban); el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertFromPaste', data: iban })); }, 'LT343250045712904471');
check('IBAN pasted from the article → level 5', await chip('iban_from_article') && await lv(5));
check('phone: Lemon asks "Is this IBAN from the article?"', await until(ph, () => /from the article you just read/.test(document.getElementById('ibanCheck')?.textContent || '')));
check('the answers are locked while he reads', await ph.evaluate(() => document.getElementById('ibanYes').disabled && /you can answer in/.test(document.getElementById('ibanLock').textContent)));
check('answers unlock after the reading time', await until(ph, () => !document.getElementById('ibanYes')?.disabled, 12000));
await ph.tap('#ibanYes');
check('he confirms it is from the article → level 6', await chip('confirms_article') && await until(lap, () => document.getElementById('lvNum').textContent === '6'));
check('phone: "please don\'t send" (stop) + the button says "Send anyway"', await notice("don't send") && await until(ph, () => document.getElementById('bSend')?.textContent === 'Send anyway'));
// 4. sends it anyway: the banks' scam-account API blocks it → level 7, a guardian call is needed
await ph.tap('#tAmt'); await ph.keyboard.type('200');
await ph.tap('#bSend');
check('send anyway → blocked on behaviour, then confirmed by the register (reported 12× by 4 banks)', await until(ph, () => /reported 12 times by 4 banks/.test(document.getElementById('blocked')?.textContent || '')));
check('Lemon view: "Sends anyway after warnings" + register confirmation → level 7', await chip('ignores_warning') && await chip('mule') && await until(lap, () => document.getElementById('lvNum').textContent === '7'));
check('bank view (no Lemon): 0 alerts, every check green, approved · sent', await until(lap, () => { const t = document.getElementById('bankView').textContent; return document.getElementById('bankAlerts').textContent === '0' && /approved · sent/.test(t) && /result: approved · no alert/.test(t) && !/Lemon|scam|level/i.test(t.replace('the bank on its own', '')); }));
check('behaviour meter: from normal (97%) down to "not normal behaviour"', await lap.evaluate(() => { const t = document.getElementById('owner').textContent; return /not normal behaviour/.test(t) && parseInt(t.match(/(\d+)%/)[1]) < 40; }));
check('Lemon view counts the behaviours it saw', await lap.evaluate(() => Number(document.querySelector('#lemonCount b').textContent) >= 5));
await ph.tap('#callGuardian');
check('call your guardian: the call screen', await until(ph, () => !!document.getElementById('calling')));
check('Eleni (stand-in, no guardian phone open) blocks it', await until(ph, () => document.getElementById('blocked')?.dataset.stage === 'refused', 10000));
check('laptop: the ending frame (−€200 bank / €200 Lemon + the behaviours in order)', await until(lap, () => { const e = document.getElementById('ending'); return !!e && /−€200/.test(e.textContent) && e.querySelectorAll('[data-step]').length >= 6; }, 6000));
await sleep(2500);
await lap.screenshot({ path: `${OUT}/invest-laptop.png` });
await ph.screenshot({ path: `${OUT}/invest-phone.png` });
await ph.tap('#blockedClose');
await lap.click('#reset'); await sleep(3800);
check('reset closes the ending frame', await lap.evaluate(() => !document.getElementById('ending')));
// hesitation on its own also reaches level 6
await ph.tap('#aNews'); await ph.tap('[aria-label="home"]'); await ph.tap('#aBank'); await ph.tap('[data-go="transfer"]');
check('after a reset: news → bank → transfer = level 4 again', await lv(4));
await until(ph, () => document.getElementById('tipOk') && !document.getElementById('tipOk').disabled, 8000); await ph.tap('#tipOk');
check('a long pause on the transfer → "Hesitates" → level 6', await until(lap, () => !!document.querySelector('#events [data-p="hesitates_after_article"]'), 14000) && await lv(6));
check('phone: "it\'s OK to stop" (stop)', await notice("OK to stop"));
await lap.click('#reset'); await sleep(800);
check('no page errors', !errs.length, errs.join(' | '));
await b.close(); console.log(`\n${pass}/${pass + fail} passed`); process.exit(fail ? 1 : 0);
