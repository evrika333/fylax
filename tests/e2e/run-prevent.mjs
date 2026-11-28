// End-to-end test of Lemon's prevention ladder: the split view (laptop) + the guardian's phone (/guardian).
// Plays scenarios (they drive the phone): L4 warning notification, L5 caller on hold, L6 scripted AI voice
// check, L7 guardian request answered on the guardian phone; then the stolen-phone scenario (owner match
// drops → money locked → guardian). Also checks each step's status in the phone's Lemon app ladder.
//   FYLAX_URL=http://127.0.0.1:3301 node run-prevent.mjs     (staging copy: it freezes the mock card)
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

const here = path.dirname(new URL(import.meta.url).pathname);
const BASE = process.env.FYLAX_URL || 'http://127.0.0.1:3301';
const OUT = path.join(here, 'out'); mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const checks = [], errors = [];
const check = (name, ok, detail = '') => { checks.push({ name, ok: !!ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  · ' + detail : ''}`); };
async function until(page, fn, ms = 8000, arg) {
  const t = Date.now();
  while (Date.now() - t < ms) { try { const v = await page.evaluate(fn, arg); if (v) return v; } catch { /* navigating */ } await sleep(150); }
  return false;
}
const kind = () => { const e = document.getElementById('phLemon'); return e.hidden ? '' : e.dataset.kind; };
const row = (id) => { const i = ['badge', 'warn', 'hold', 'voice', 'guardian'].indexOf(id); const li = document.querySelectorAll('#fyLadder .fl')[i]; return li ? li.className : ''; };

const b = await chromium.launch({ args: ['--disable-gpu', '--autoplay-policy=no-user-gesture-required'] });
const lap = await (await b.newContext({ viewport: { width: 1920, height: 1080 } })).newPage();
const gd = await (await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })).newPage();
for (const [n, p] of [['laptop', lap], ['guardian', gd]]) {
  p.on('pageerror', (e) => { errors.push(`${n}: ${e.message}`); console.log(`[${n} pageerror]`, e.message); });
  p.on('console', (m) => { if (m.type() === 'error') console.log(`[${n} console]`, m.text()); });
}
const shot = (name) => Promise.all([lap.screenshot({ path: path.join(OUT, `prev-${name}.png`) }), lap.locator('#phone').screenshot({ path: path.join(OUT, `prev-phone-${name}.png`) }).catch(() => {})]);
const play = async (id) => { await lap.click('#scnBtn'); await lap.click(`#scnPop [data-scn="${id}"]`); };
const pbtn = (txt) => lap.locator('#phLemon .pl-btns button', { hasText: txt });

try {
  await lap.goto(`${BASE}/`);
  check('laptop: phone online', await until(lap, () => document.getElementById('phCap').textContent.includes('online')));
  lap.on('dialog', (d) => d.accept());
  await lap.click('#reset'); await sleep(1200);   // start from a blank state (a previous run may have left one)
  check('phone ladder has 5 steps (L1-3 badge first)', await until(lap, () => document.querySelectorAll('#fyLadder .fl').length === 5 && document.querySelector('#fyLadder .fl .fl-l').textContent === '1-3'));
  check('owner match shows 97%', (await lap.textContent('#owner')).includes('97%'));
  check('status-bar badge: level 1 watching', (await lap.textContent('#lemBadge')).includes('watching'));
  await gd.goto(`${BASE}/guardian`);
  check('guardian page online + idle', await until(gd, () => document.getElementById('net').textContent.includes('online') && !document.getElementById('idle').hidden));
  check('guardian page knows who it guards', (await gd.textContent('#who')).includes('Andreas'));
  check('dashboard sees the guardian screen', await until(lap, () => document.getElementById('gdOnline').textContent.includes('1 open')));
  await lap.click('#phone [data-open="lemon"]');
  check('Lemon app: protection ladder + owner + guardian', await until(lap, () => document.querySelectorAll('#fyLadder .fl').length === 5 && /owner match/.test(document.getElementById('fyOwner').textContent) && /Eleni/.test(document.getElementById('fyGuard').textContent)));
  await shot('0-app');
  await lap.click('#phHome');

  // ---- scenario 1: fake bank call → safe account
  await play('safe_account');
  check('L4: warning notification on the phone', await until(lap, () => [...document.querySelectorAll('#phNotes .note')].some((n) => n.textContent.includes('Lemon · warning')), 30000));
  check('row: warning step done', await until(lap, (f) => eval(f)('warn').includes('s-on'), 5000, row.toString()));
  check('L5: caller on hold overlay', await until(lap, kind, 25000).then(async () => (await lap.evaluate(kind)) === 'hold'));
  check('row: hold step "now" (waiting)', await until(lap, (f) => eval(f)('hold').includes('s-wait'), 5000, row.toString()));
  const stepAt = await lap.textContent('#scnBar .sb-s');
  await sleep(4000);
  check('scenario pauses while the phone waits', (await lap.textContent('#scnBar .sb-s')) === stepAt && (await lap.textContent('#scnBar')).includes('waiting for the phone'), stepAt);
  await shot('1-hold');
  await pbtn('resume').click();
  check('row: hold done after resume', await until(lap, (f) => eval(f)('hold').includes('s-done'), 5000, row.toString()));
  check('L6: AI voice check overlay', await until(lap, () => document.getElementById('phLemon').dataset.kind === 'voice' && !document.getElementById('phLemon').hidden, 30000));
  check('voice check asks the first question', await until(lap, () => !document.getElementById('vcYes')?.disabled, 25000));
  await shot('2-voice');
  await lap.click('#vcYes');
  check('voice check: second question (bank / police?)', await until(lap, () => !document.getElementById('vcYes')?.disabled && /bank, or from the police/.test(document.getElementById('vcCap').textContent), 15000));
  await lap.click('#vcYes');
  check('voice check: scam verdict', await until(lap, () => document.getElementById('phLemon').classList.contains('k-scam'), 8000));
  check('row: voice done', await until(lap, (f) => eval(f)('voice').includes('s-done'), 5000, row.toString()));
  await shot('3-scam');
  await pbtn('continue anyway').click();
  check('L7: guardian overlay on the phone', await until(lap, () => document.getElementById('phLemon').dataset.kind === 'guardian' && !document.getElementById('phLemon').hidden, 30000));
  check('phone: money locked (badge)', await until(lap, () => document.getElementById('lemBadge').textContent.includes('locked')));
  check('guardian phone rings with the request', await until(gd, () => !document.getElementById('req').hidden && document.getElementById('rqReasons').children.length > 0, 8000));
  check('guardian request carries no call words (labels only)', !(await gd.textContent('#req')).match(/read me the code|Good afternoon/));
  check('row: guardian "now"', await until(lap, (f) => eval(f)('guardian').includes('s-wait'), 5000, row.toString()));
  await gd.screenshot({ path: path.join(OUT, 'prev-guardian-req.png') });
  await shot('4-guardian');
  await gd.click('#call');
  check('guardian "I\'ll call him" → phone shows the guardian is calling', await until(lap, () => /is calling you/.test(document.getElementById('phLemon').textContent)));
  check('request stays open on the guardian phone', await until(gd, () => !document.getElementById('req').hidden && !document.getElementById('rqCalling').hidden));
  await gd.click('#block');
  check('guardian blocks → phone shows "blocked"', await until(lap, () => document.getElementById('phLemon').classList.contains('r-block')));
  check('guardian page: done (blocked)', await until(gd, () => !document.getElementById('done').hidden && document.getElementById('done').classList.contains('bad')));
  check('row: guardian blocked', await until(lap, () => /blocked \+ froze the card/.test(document.getElementById('feed').textContent)));
  check('card frozen by the guardian', await until(lap, async () => (await (await fetch('/api/account')).json()).card_frozen, 5000));
  await shot('5-blocked');
  await pbtn('ok').click();
  check('scenario runs to the end', await until(lap, () => document.getElementById('scnBar').textContent.includes('✓'), 40000));

  // ---- scenario 2: stolen, unlocked phone
  await play('stolen');
  check('reset: overlays gone, level 1, unlocked', await until(lap, () => document.getElementById('phLemon').hidden && document.getElementById('lvNum').textContent === '1' && !document.getElementById('lemBadge').textContent.includes('locked'), 6000));
  check('guardian page back to idle after the reset', await until(gd, () => !document.getElementById('idle').hidden));
  check('owner match drops below 40% → "NOT Andreas"', await until(lap, () => /NOT Andreas/.test(document.getElementById('owner').textContent), 40000));
  check('phone: "This doesn\'t look like Andreas" + locked', await until(lap, () => /doesn't look like Andreas/.test(document.getElementById('phLemon').textContent) && document.getElementById('lemBadge').textContent.includes('locked'), 6000));
  check('row: voice check skipped (not the owner)', await until(lap, (f) => eval(f)('voice').includes('s-skip'), 5000, row.toString()));
  check('guardian phone gets the stolen-phone request', await until(gd, () => !document.getElementById('req').hidden && /doesn't match Andreas/.test(document.getElementById('rqWhy').textContent), 8000));
  await shot('6-stolen');
  // the bank app refuses payments while locked
  await pbtn('minimise').click();
  await lap.click('#phone .hm-grid [data-open="bank"]');
  await lap.click('#phone .bk-tabs [data-bv="pay"]');
  check('bank app shows the Lemon lock', await until(lap, () => !document.getElementById('bkLock').hidden));
  await lap.click('#bkNew');
  await lap.fill('#fName', 'Test'); await lap.fill('#fIban', 'CY17002001280000001200527600'); await lap.fill('#fAmount', '50');
  await lap.click('#bkForm button[type="submit"]');
  check('payment refused while locked', await until(lap, () => /Locked by Lemon/.test(document.getElementById('fErr').textContent)));
  await gd.click('#approve');
  check('guardian approves → unlocked', await until(lap, () => !document.getElementById('lemBadge').textContent.includes('locked') && document.getElementById('bkLock').hidden));
  await shot('7-approved');
  await lap.click('#phHome');
  await lap.click('#reset');
  check('reset: back to level 1, row clear', await until(lap, (f) => document.getElementById('lvNum').textContent === '1' && !eval(f)('hold').split(' ').some((c) => c.startsWith('s-')), 6000, row.toString()));
} catch (e) {
  check('no exception', false, e.message);
} finally {
  check('no page errors', errors.length === 0, errors.join(' | '));
  const bad = checks.filter((c) => !c.ok).length;
  console.log(`\n${checks.length - bad}/${checks.length} passed`);
  await b.close();
  process.exit(bad ? 1 : 0);
}
