// End-to-end test of the split view (/): the simulated customer phone + the Lemon side (7 levels, behaviour map) on a
// 1920x1080 "laptop", called from a second "device" (/call, 390x844) with fake microphones.
// Clicks through what a presenter would: role pick on the caller, ring + answer on the simulated
// phone, Fylax app registry check, Safe Pay hold + block + card freeze, the fake SMS, hang-up wipe,
// a second screen asking for the phone slot, then Call A with a T0 payment through the (mock) SCA.
//
//   FYLAX_URL=http://127.0.0.1:3301 node run-live.mjs      (use a staging copy with BOC_MODE=mock:
//                                                           this makes payments and freezes the mock card)
import { chromium } from 'playwright-core';
import { existsSync, readFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';

const here = path.dirname(new URL(import.meta.url).pathname);
const ROOT = path.resolve(here, '../..');
const BASE = process.env.FYLAX_URL || 'http://127.0.0.1:3300';
const keyFile = path.join(ROOT, 'data/access_key');
const K = existsSync(keyFile) ? `?k=${readFileSync(keyFile, 'utf8').trim()}` : '';
const OUT = path.join(here, 'out'); mkdirSync(OUT, { recursive: true });
const clip = (sc, role) => path.join(ROOT, `bench/clips/script/${sc}_el_${role}.wav`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const args = (wav) => ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required',
  '--disable-gpu', ...(wav ? [`--use-file-for-fake-audio-capture=${wav}`] : [])];
const checks = [];
const check = (name, ok, detail = '') => { checks.push({ name, ok: !!ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  · ' + detail : ''}`); };
const errors = [];
async function until(page, fn, ms = 8000, arg) {   // poll page.evaluate (no waitForFunction: works under any CSP)
  const t = Date.now();
  while (Date.now() - t < ms) { try { const v = await page.evaluate(fn, arg); if (v) return v; } catch { /* navigating */ } await sleep(150); }
  return false;
}
const isVisible = (s) => { const e = document.querySelector(s); return !!e && !e.closest('[hidden]') && e.getClientRects().length > 0; };
const text = (page, sel) => page.evaluate((s) => document.querySelector(s)?.textContent || '', sel);
// Lemon side: the current level (1-7) and whether a behaviour-map pattern is lit / resolved
const lvl = () => Number(document.getElementById('lvNum').textContent);
const lit = (id) => !!document.querySelector(`.m-leaf[data-p="${id}"].on`);
const resolved = (id) => !!document.querySelector(`.m-leaf[data-p="${id}"].resolved`);

const bLap = await chromium.launch({ args: args(clip('B', 'customer')) });
const bDev = await chromium.launch({ args: args(clip('B', 'caller')) });
const lapCtx = await bLap.newContext({ viewport: { width: 1920, height: 1080 } });
const lap = await lapCtx.newPage();
const dev = await (await bDev.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })).newPage();
for (const [n, p] of [['laptop', lap], ['device', dev]]) {
  p.on('pageerror', (e) => { errors.push(`${n}: ${e.message}`); console.log(`[${n} pageerror]`, e.message); });
  p.on('console', (m) => { if (m.type() === 'error') console.log(`[${n} console]`, m.text()); });
}
const phone = (sel) => lap.locator('#phone ' + sel);
const shot = async (name) => {
  await lap.screenshot({ path: path.join(OUT, `live-${name}.png`) });
  await lap.locator('#phone').screenshot({ path: path.join(OUT, `live-phone-${name}.png`) }).catch(() => {});
};
// a new signal can raise the call tier: Fylax then covers the phone with its warning, which a person acknowledges
// tap on the simulated phone; a Fylax warning that popped up meanwhile (live cues) is acknowledged first
// Lemon's prevention overlays (L5 caller on hold, L6 voice check, L7 guardian) are handled like a presenter would:
// resume the call, answer the voice check so it lets the payment go on, approve as guardian (demo), ok.
const lemonSeen = new Set();
const lbtn = (t) => lap.locator('#phLemon .pl-btns button', { hasText: t });
async function clearLemon() {
  for (let i = 0; i < 160; i++) {
    const k = await lap.evaluate(() => { const e = document.getElementById('phLemon'); return e.hidden ? '' : e.dataset.kind + (e.classList.contains('k-scam') ? '-scam' : ''); });
    if (!k) return;
    lemonSeen.add(k.replace('-scam', ''));
    try {
      if (k === 'hold') await lbtn('resume').click({ timeout: 2000 });
      else if (k === 'voice') {
        if (await lap.evaluate(() => document.getElementById('vcYes') && !document.getElementById('vcYes').disabled)) await lap.click(/know the person/.test(await text(lap, '#vcCap')) ? '#vcYes' : '#vcNo');
      } else if (k === 'voice-scam') await lbtn('continue anyway').click({ timeout: 2000 });
      else if (k === 'guardian') await lbtn('approve as guardian').click({ timeout: 2000 });
      else if (k === 'gdone') await lbtn('ok').click({ timeout: 2000 });
    } catch { /* the overlay changed under us: look again */ }
    await sleep(250);
  }
}
async function tap(sel) {
  await clearLemon();
  if (sel !== '#inOk' && sel !== '#inHang' && await lap.evaluate(isVisible, '#phInter')) await tap('#inOk');
  // the in-call warning closes itself when the call ends: don't wait for a button that is gone
  if (sel === '#inOk' || sel === '#inHang') { await phone(sel).click({ timeout: 3000 }).catch(() => {}); return; }
  await phone(sel).click();
}
async function ack() { await sleep(500); await clearLemon(); if (await lap.evaluate(isVisible, '#phInter')) { await tap('#inOk'); return true; } return false; }

try {
  // ---- open both screens
  await lap.goto(`${BASE}/${K}`);
  check('live page: dashboard socket live', await until(lap, () => document.getElementById('live').textContent.includes('live')));
  check('live page: simulated phone is online as the customer', await until(lap, () => document.getElementById('phCap').textContent.includes('online')));
  check('live page: call link shown', (await text(lap, '#callUrl')).endsWith('/call'));
  await dev.goto(`${BASE}/call${K}`);
  check('/call lands on the caller page', await until(dev, () => location.pathname === '/call/caller' && document.getElementById('net').textContent.includes('online')));
  check('caller page sees the customer phone online', await until(dev, () => document.getElementById('custOnline').textContent.includes('online')));
  await shot('1-idle');

  // ---- Call B: the device picks "scammer", calls; the laptop phone rings
  await dev.click('#pick [data-s="B"]');
  check('caller pick B arms Call B (chip + scenario)', await until(lap, () => document.getElementById('callchip').textContent.includes('ready to ring') && document.querySelector('#scen .sel')?.dataset.s === 'B'));
  check('level 1 before the call', await lap.evaluate(lvl) === 1);
  await dev.click('#dial');
  check('simulated phone rings', await until(lap, isVisible, 8000, '#phRing'));
  check('ring screen shows the spoofed BoC number + contact', (await text(lap, '#rgNum')) === '22128000' && (await text(lap, '#rgContact')).includes('Bank of Cyprus'));
  await shot('2-ringing');
  await tap('#rgAnswer');
  check('in-call screen opens', await until(lap, () => document.querySelector('.app.call').classList.contains('on')));
  check('Fylax banner on the phone: BoC NOT calling', await until(lap, () => document.getElementById('clFy').classList.contains('not_calling')));
  check('map: "Unexpected call" lit', await until(lap, lit, 8000, 'unexpected_call'));
  check('map: "Bank is NOT calling" lit (registry)', await until(lap, lit, 8000, 'not_bank'));
  check('level 3 (Impersonation) or higher once the bank says it is not calling', await until(lap, () => Number(document.getElementById('lvNum').textContent) >= 3));
  check('ladder marks the current level', await lap.evaluate(() => document.querySelectorAll('#ladder li.current').length === 1));
  check('what-to-do list offers "hang up"', await until(lap, () => !!document.querySelector('#actions [data-do="hangup"]')));
  const stt = await (await fetch(`${BASE}/healthz`)).json().catch(() => ({}));
  if (stt.stt) check('caller line shown under the map (speech models on)', await until(lap, () => !document.getElementById('said').hidden && document.getElementById('said').textContent.length > 8, 25000));
  if (stt.stt) check('a caller-content pattern lit from speech (code / safe account / urgency / story)', await until(lap, () => ['otp', 'safe_account', 'urgency', 'pretext', 'bank_claim', 'secrecy'].some((id) => document.querySelector(`.m-leaf[data-p="${id}"].on`)), 25000));
  await sleep(600); await shot('3-call-B');

  // ---- Fylax app: "is BoC calling me?"
  await tap('#phHome');
  await tap('.hm-grid [data-open="lemon"]');
  check('in-call pill shown while away from the call screen', await until(lap, isVisible, 8000, '#phPill'));
  await tap('#fyAsk');
  check('Fylax app: registry answer NO', await until(lap, () => document.getElementById('fyAskRes').classList.contains('no')));
  await shot('4-fylax-app');

  // ---- Safe Pay: safe-account transfer → T3 hold, then mule → T4 block + freeze
  await tap('#phHome');
  await tap('.hm-grid [data-open="bank"]');
  check('bank app: balance shown', await until(lap, () => /€/.test(document.getElementById('bkBal').textContent)));
  check('bank app: recent activity listed', await until(lap, () => document.querySelectorAll('#bkTx .tx').length > 3));
  check('"bank app opened mid-call" signal set', await until(lap, () => document.querySelector('#dev input[data-k="app_opened_mid_call"]').checked));
  check('map: "Bank app opened on the call" lit → level 6', await until(lap, () => !!document.querySelector('.m-leaf[data-p="app_mid_call"].on') && Number(document.getElementById('lvNum').textContent) >= 6));
  await tap('.bk-tabs [data-bv="pay"]');
  await tap('#bkNew');
  await tap('#fDemo [data-k="safe_account"]');
  await phone('#fAmount').fill('2000');
  await tap('#bkForm button[type="submit"]');
  check('€2,000 to the "safe account" → T3 HOLD on the phone', await until(lap, () => document.getElementById('bkResult').className.includes('t3')), 'tier ' + (await text(lap, '#bkResult .tierb')));
  check('bank side payments: held', await until(lap, () => document.getElementById('payments').textContent.includes('held')));
  check('map: "New payee" + "Payment stopped" lit', await until(lap, () => ['new_payee', 'stopped'].every((id) => document.querySelector(`.m-leaf[data-p="${id}"].on`))));
  await shot('5-hold');
  await tap('#rCb');
  // answering the guardian (demo approve) releases the hold, which moves the bank app to the approval
  // screen: settle that first, then start the next payment from the payee list
  await clearLemon(); await sleep(1200); await clearLemon();
  await tap('.bk-tabs [data-bv="pay"]');
  await tap('#bkNew');
  await tap('#fDemo [data-k="mule"]');
  await phone('#fAmount').fill('2700');
  await tap('#bkForm button[type="submit"]');
  check('€2,700 to the mule account → T4 BLOCK', await until(lap, () => document.getElementById('bkResult').className.includes('t4')));
  check('map: "Known scam account" lit → level 7 (Loss)', await until(lap, () => !!document.querySelector('.m-leaf[data-p="mule"].on') && document.getElementById('lvNum').textContent === '7'));
  check('level 7 actions: freeze card first', await until(lap, () => document.querySelector('#actions .act.top [data-do]')?.dataset.do === 'freeze'));
  check('Lemon stepped in on the phone during Call B (voice check + guardian)', ['voice', 'guardian'].every((k) => lemonSeen.has(k)) || (await clearLemon(), ['voice', 'guardian'].every((k) => lemonSeen.has(k))), [...lemonSeen].join(','));
  await tap('#rFreeze');
  check('card frozen from the block screen', await until(lap, () => document.getElementById('frz').textContent.includes('frozen')));
  await tap('.bk-tabs [data-bv="card"]');
  check('card tab shows FROZEN', await until(lap, () => document.getElementById('bkCard').classList.contains('frozen')));
  await shot('6-block');
  await tap('#bkFreeze');
  check('card unfrozen again', await until(lap, () => !document.getElementById('bkCard').classList.contains('frozen')));

  // ---- the fake "BoC" SMS (dashboard toggle → phone)
  await lap.click('#more');
  await lap.click('#dev input[data-k="boc_sms_link"]');
  await lap.click('#more');
  check('map: "Bank" SMS pattern lit', await until(lap, lit, 8000, 'sms_link'));
  check('SMS badge on Messages', await until(lap, () => !document.getElementById('msgBadge').hidden));
  check('the SMS raised the call tier: Fylax warning on the phone, acknowledged', await ack());
  await tap('#phHome');
  await tap('.hm-grid [data-open="messages"]');
  await tap('.mt.scam');
  check('scam thread shows the Fylax warning', await until(lap, () => !!document.querySelector('#msgThread .fy-warn')));
  await tap('#msgThread .lnk');
  check('tapping the link opens the Fylax sheet', await until(lap, isVisible, 8000, '#phSheet'));
  await sleep(450);
  await shot('7-sms');
  await tap('#shBtns .bk-btn.red');
  check('delete + report turns the dashboard signal off', await until(lap, () => !document.querySelector('#dev input[data-k="boc_sms_link"]').checked));
  check('map: SMS pattern marked resolved', await until(lap, resolved, 8000, 'sms_link'));

  // ---- remote-access toggle → icon on the phone → uninstall from the phone
  await lap.click('#more');
  await lap.click('#dev input[data-k="remote_app"]');
  await lap.click('#more');
  await ack();
  await tap('#phHome');
  check('RemoteDesk icon appears', await until(lap, isVisible, 8000, '#icRemote'));
  await tap('#icRemote');
  await tap('#shBtns .bk-btn.red');
  check('uninstall from the phone turns the signal off', await until(lap, () => !document.querySelector('#dev input[data-k="remote_app"]').checked));
  check('map: "Remote control active" seen, now resolved', await until(lap, resolved, 8000, 'remote_on'));

  // ---- hang up with the "what to do now" button on the Lemon side → the phone hangs up → wipe
  await shot('7b-level7');
  await lap.click('#actions [data-do="hangup"]');
  check('caller device sees the call end', await until(dev, () => document.getElementById('callerHint').textContent.includes('ended')));
  check('the action is marked done', await until(lap, () => !!document.querySelector('#actions .act.done [data-do="hangup"]')));
  check('wipe notice', await until(lap, isVisible, 8000, '#wipe'));
  check('caller quotes dropped from the map after the wipe', await until(lap, () => [...document.querySelectorAll('.m-leaf .mq')].every((q) => !q.textContent)));
  check('phone back on the home screen', await until(lap, () => document.querySelector('.app.home').classList.contains('on')));
  await tap('.hm-grid [data-open="phone"]');
  check('recents: call with the Fylax verdict', await until(lap, () => document.querySelector('#recents .rc')?.textContent.includes('NOT the bank')));
  await shot('8-after-call');

  // ---- a second screen opens the site: it must not steal the phone
  const lap2 = await lapCtx.newPage();
  lap2.on('pageerror', (e) => errors.push('laptop2: ' + e.message));
  await lap2.goto(`${BASE}/${K}`);
  check('second screen: phone shows "open on another screen"', await until(lap2, isVisible, 8000, '#phBusy'));
  check('first screen keeps the phone', await until(lap, () => document.getElementById('phBusy').hidden));
  await lap2.locator('#busyTake').click();
  check('take-over: first screen now shows the busy overlay', await until(lap, isVisible, 8000, '#phBusy'));
  await lap.locator('#busyTake').click();
  check('take back: first screen is the phone again', await until(lap, () => document.getElementById('phBusy').hidden && document.getElementById('phCap').textContent.includes('online')));
  await lap2.close();

  // ---- Call A: real agent → verified → T0 payment through SCA (mock in staging)
  await dev.click('#pick [data-s="A"]');
  check('caller pick A arms Call A', await until(lap, () => document.getElementById('callchip').textContent.includes('ready to ring') && document.querySelector('#scen .sel')?.dataset.s === 'A'));
  check('new call resets the map to level 1', await until(lap, () => document.getElementById('lvNum').textContent === '1' && !document.querySelector('.m-leaf.on')));
  await dev.click('#dial');
  check('rings again', await until(lap, isVisible, 8000, '#phRing'));
  await tap('#rgAnswer');
  check('Call A: verified banner', await until(lap, () => document.getElementById('clFy').classList.contains('verified')));
  check('map: "Bank call verified" lit, "Unexpected call" cleared, level 1', await until(lap, () => !!document.querySelector('.m-leaf[data-p="verified"].on') && !document.querySelector('.m-leaf[data-p="unexpected_call"].on') && document.getElementById('lvNum').textContent === '1'));
  await tap('#phHome');
  await tap('.hm-grid [data-open="bank"]');
  await tap('.bk-tabs [data-bv="pay"]');
  await tap('#bkPayees .py[data-id="p-eac"]');
  await phone('#fAmount').fill('86.40');
  await tap('#bkForm button[type="submit"]');
  check('electricity bill → T0', await until(lap, () => document.getElementById('bkResult').className.includes('t0')));
  const popP = lap.waitForEvent('popup', { timeout: 8000 });
  await tap('#rGo');
  const pop = await popP;
  await pop.waitForURL(/authorize|oauth|login/i, { timeout: 10000 }).catch(() => {});   // about:blank first, then the approval page
  await pop.waitForLoadState();
  const approve = pop.locator('a.btn.ok');
  if (await approve.count()) await approve.click();   // mock SCA (staging). On the real sandbox this is BoC's own login page.
  check('payment completed (CPLT) on the phone', await until(lap, () => document.getElementById('bkResult').textContent.includes('Paid'), 12000));
  check('map: "Usual payee & amount" lit, still level 1', await until(lap, () => !!document.querySelector('.m-leaf[data-p="normal_pay"].on') && document.getElementById('lvNum').textContent === '1'));
  await shot('9-call-A-paid');
  await tap('#bkResult #rHome');
  await tap('.bk-tabs [data-bv="home"]');
  check('bank activity lists the payment under its payee label', await until(lap, () => document.querySelector('#bkTx .tx')?.textContent.includes('Electricity'), 6000));
  await tap('#phPill');
  await tap('#clHang');
  check('hang-up from the simulated phone ends the call', await until(dev, () => document.getElementById('callerHint').textContent.includes('ended')));

  // ---- level pop-up: every pattern of a level, placeholders can be simulated (display only)
  await lap.click('#mapNodes .m-hub:nth-of-type(12)').catch(() => {});   // fallback below if the order changes
  if (!(await lap.evaluate(isVisible, '#lvPop'))) await lap.evaluate(() => [...document.querySelectorAll('.m-hub')].find((h) => h.textContent.includes('Money move'))?.click());
  check('level pop-up opens with the level\'s patterns', await until(lap, () => !document.getElementById('lvPop').hidden && document.querySelectorAll('#lvPop .pr').length >= 5));
  await lap.evaluate(() => { if (!document.querySelector('#lvPop [data-sim="slow_typing"]')) [...document.querySelectorAll('.m-hub')].find((h) => h.textContent.includes('Money move'))?.click(); });
  await lap.click('#lvPop [data-sim="slow_typing"]');
  check('simulate: placeholder "slow typing" lights up (demo) and raises the level to 6', await until(lap, () => !!document.querySelector('.m-leaf[data-p="slow_typing"].on.sim') && Number(document.getElementById('lvNum').textContent) >= 6));
  await sleep(700); await shot('9b-level-popup');
  await lap.click('#lvPop [data-sim="slow_typing"]');
  check('clear: the placeholder goes away again', await until(lap, () => !document.querySelector('.m-leaf[data-p="slow_typing"].on')));
  await lap.mouse.click(5, 300);

  // ---- reset + scenario player
  await lap.click('#reset');
  check('reset: back to level 1, nothing lit, no call', await until(lap, () => document.getElementById('lvNum').textContent === '1' && !document.querySelector('.m-leaf.on') && document.getElementById('callchip').textContent.includes('no call')));
  await lap.click('#scnBtn');
  check('scenario picker lists the scenarios', await until(lap, () => document.querySelectorAll('#scnPop .scn-item').length >= 6));
  await lap.click('#scnPop [data-scn="sim_swap"]');
  check('scenario bar shows the first step on its own', await until(lap, () => /step 1\/9/.test(document.getElementById('scnBar').textContent) && !!document.querySelector('.m-leaf[data-p="sms_link"].on'), 6000));
  for (let i = 0; i < 8; i++) { await lap.click('#scnBar [data-n]'); await sleep(250); }
  check('stepping through "SIM swap" ends at level 7', await until(lap, () => document.getElementById('lvNum').textContent === '7' && !!document.querySelector('.m-leaf[data-p="mule_velocity"].on')));
  await sleep(800); await shot('9c-scenario');
  await lap.click('#scnBar [data-n]');
  check('scenario finishes with a summary line', await until(lap, () => document.getElementById('scnBar').textContent.includes('Finished at level 7')));
  await lap.click('#reset');
  check('reset after a scenario: level 1 and the bar is gone', await until(lap, () => document.getElementById('lvNum').textContent === '1' && document.getElementById('scnBar').hidden));

  // ---- layouts
  await lap.setViewportSize({ width: 1440, height: 900 });
  await sleep(500); await shot('10-1440x900');
  check('1440x900: phone scaled to fit', await lap.evaluate(() => document.getElementById('phone').getBoundingClientRect().bottom <= innerHeight));
  check('1440x900: map labels do not overlap', await lap.evaluate(() => { const r = [...document.querySelectorAll('.m-leaf, .m-hub, .m-you')].map((e) => e.getBoundingClientRect()); return r.every((a, i) => r.every((b, j) => i >= j || a.right <= b.left + 1 || b.right <= a.left + 1 || a.bottom <= b.top + 1 || b.bottom <= a.top + 1)); }));
  await lap.setViewportSize({ width: 1180, height: 820 });
  await sleep(400); await shot('11-1180');
  const mob = await (await bDev.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })).newPage();
  await mob.goto(`${BASE}/${K}`);
  check('a phone opening / gets the "call the demo phone" landing', await until(mob, isVisible, 8000, '#mobile'));
  await mob.screenshot({ path: path.join(OUT, 'live-12-mobile-landing.png') });
  check('the landing does not take the customer phone slot', await until(lap, () => document.getElementById('phBusy').hidden && document.getElementById('phCap').textContent.includes('online')));
} catch (e) {
  check('no exception', false, e.message.split('\n').slice(0, 6).join(' / '));
  await shot('error').catch(() => {});
}
check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
await bLap.close(); await bDev.close();
const failed = checks.filter((c) => !c.ok).length;
console.log(`\n${checks.length - failed}/${checks.length} passed`);
process.exit(failed ? 1 : 0);
