// /snatch: the stolen-phone demo with real phone sensors. Headless Chrome has no motion sensors, so this
// feeds synthetic DeviceMotionEvent / DeviceOrientationEvent into the phone page and checks that the
// split view (laptop) and /dashboard follow: apps usable before a snatch, swings while walking and
// bumps ignored, a real grab → full-screen lockdown asking for the passcode, mirror, guardian, unlock.
// Doesn't make payments; still, point it at a staging copy:  FYLAX_URL=http://127.0.0.1:3301 node run-snatch.mjs
import { chromium } from 'playwright-core';
import path from 'node:path';
import { mkdirSync } from 'node:fs';
const BASE = process.env.FYLAX_URL || 'http://127.0.0.1:3301';
const OUT = path.join(path.dirname(new URL(import.meta.url).pathname), 'out'); mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (n, ok, d = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d ? '  · ' + d : ''}`); };
async function until(page, fn, ms = 8000, arg) { const t = Date.now(); while (Date.now() - t < ms) { if (await page.evaluate(fn, arg).catch(() => false)) return true; await sleep(150); } return false; }
const errs = [];
const b = await chromium.launch({ args: ['--disable-gpu'] });
const lap = await b.newPage({ viewport: { width: 1920, height: 1080 } });
const dash = await b.newPage({ viewport: { width: 1600, height: 1000 } });
const ph = await (await b.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })).newPage();
for (const [n, p] of [['laptop', lap], ['dashboard', dash], ['phone', ph]]) p.on('pageerror', (e) => errs.push(`${n}: ${e.message}`));
await lap.goto(BASE + '/'); await sleep(2500);
await lap.click('[data-mode="2d"]'); await sleep(300);   // the network map (the 3D chart is the default)
await lap.click('#ctlToggle');   // expand the demo controls
await dash.goto(BASE + '/dashboard'); await sleep(1500);
await ph.goto(BASE + '/snatch'); await sleep(800);
const mir = (page, fn, arg) => until(page, ([src, arg]) => { const box = document.querySelector('.mir-in:not([hidden])'); if (!box) return false; const f = box.querySelector('iframe'); const root = f ? f.contentDocument : box; if (!root) return false; const d = { getElementById: (id) => root.querySelector('#' + id), querySelector: (q) => root.querySelector(q), querySelectorAll: (q) => root.querySelectorAll(q) }; return eval(src)(d, arg); }, 8000, [fn.toString(), arg]);

// feed sensors for `ms` at 60 Hz: f(t) -> { a, r, b, g }
async function feed(ms, f) {
  await ph.evaluate(async ([ms, src]) => {
    const fn = eval(src), t0 = performance.now();
    while (performance.now() - t0 < ms) {
      const t = performance.now() - t0, v = fn(t);
      window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', { alpha: 0, beta: v.b, gamma: v.g }));
      window.dispatchEvent(new DeviceMotionEvent('devicemotion', { acceleration: { x: v.a, y: 0, z: 0 }, accelerationIncludingGravity: { x: v.a, y: 0, z: 9.8 }, rotationRate: { alpha: v.r, beta: 0, gamma: 0 }, interval: 16 }));
      await new Promise((r) => setTimeout(r, 16));
    }
  }, [ms, f.toString()]);
}
const lit = (id) => until(lap, (id) => !!document.querySelector(`.m-leaf[data-p="${id}"].on`), 8000, id);
const snatchLit = () => lap.evaluate(() => !!document.querySelector('.m-leaf[data-p="snatch"].on'));
const onScr = (id) => until(ph, (id) => !!document.getElementById(id), 4000, id);

// ---- starts as a plain phone
check('phone page opens straight on the phone home screen (no intro, no sensor data)', await until(ph, () => !!document.getElementById('sHome') && !/m\/s²|°\/s/.test(document.body.innerText)));
check('home screen: Lemon card asks for one tap', /tap to turn on/.test(await ph.textContent('#lemS')));
await ph.tap('#lemCard');
await feed(3400, () => ({ a: 0.2, r: 5, b: 40, g: 2 }));   // held normally: 40° tilt
check('phone: Lemon protection on', await until(ph, () => document.getElementById('lemCard').classList.contains('on')));
check('laptop: "Usual phone & place" lit + narration bar', await lit('usual_device') && await until(lap, () => /live iPhone sensors/.test(document.getElementById('scnBar').textContent)));
check('laptop: the phone frame mirrors the real phone', await mir(lap, (d) => !!d.getElementById('sHome') && d.getElementById('lemCard').classList.contains('on')));

// ---- apps work while the phone is not snatched
await ph.tap('#aMsgs');
check('Messages opens', await onScr('sMsgs'));
await ph.tap('[data-thread="0"]');
await ph.tap('#msIn'); await ph.keyboard.type('On my way!'); await ph.tap('#msSend');
check('Messages: a thread opens and a sent message appears', await until(ph, () => [...document.querySelectorAll('#thBody p.me')].some((p) => p.textContent === 'On my way!')));
check('laptop mirror: the Messages thread with the new message', await mir(lap, (d) => !!d.getElementById('sMsgs') && [...d.querySelectorAll('#thBody p.me')].some((p) => p.textContent === 'On my way!')));
await ph.tap('[aria-label="home"]');
await ph.tap('#aPhone'); await ph.tap('[data-call="Eleni Michael"]');
check('Phone: calling a contact', await until(ph, () => !!document.getElementById('calling') && document.getElementById('callWho').textContent === 'Eleni Michael'));
check('laptop mirror: the call screen', await mir(lap, (d) => !!d.getElementById('calling')));
await ph.tap('#callEnd'); await ph.tap('[aria-label="home"]');
await ph.tap('#aPhotos');
check('Photos opens', await onScr('sPhotos'));
await ph.tap('[aria-label="home"]');
check('home bar goes back to the home screen', await onScr('sHome'));
check('using the apps did not count as anything suspicious', !(await lap.evaluate(() => ['snatch', 'nav_unfamiliar', 'typing_unfamiliar'].some((id) => document.querySelector(`.m-leaf[data-p="${id}"].on`)))));

// ---- false alarms: walking with the phone swinging in the hand, a bump on the table
await feed(6000, (t) => { const ph = (t % 560) / 560; return ph < 0.25 ? { a: 17, r: 380, b: 20, g: 30 } : { a: 2.5, r: 140, b: 60, g: 10 }; });   // arm swing at walking pace
check('walking with the phone swinging in the hand: NO snatch', !(await snatchLit()));
check('laptop motion strip says the swings are ignored', await until(lap, () => /ignored/.test(document.getElementById('motion')?.textContent || '')));
await feed(1500, () => ({ a: 0.1, r: 2, b: 0, g: 0 }));    // put down, still
await feed(1200, (t) => (t < 120 ? { a: 20, r: 300, b: 0, g: 0 } : { a: 0.1, r: 2, b: 0, g: 0 }));   // a bump on the table, then still
check('a bump on the table (no movement after): NO snatch', !(await snatchLit()));

// ---- the real grab: calm → jolt + spin → keeps moving
await feed(1300, () => ({ a: 0.1, r: 2, b: 0, g: 0 }));
await feed(1000, (t) => (t < 150 ? { a: 21, r: 420, b: 30, g: 10 } : { a: (t % 400) < 120 ? 6 : 1.5, r: 150, b: 50, g: 10 }));
check('laptop: "Phone snatched" lit from the real jolt + spin', await lit('snatch') && await until(lap, () => /jolt of 21\.0 m\/s²/.test(document.getElementById('scnBar').textContent)));
check('phone: full-screen LOCKDOWN asking for the passcode', await until(ph, () => !!document.getElementById('block') && /passcode/.test(document.getElementById('blMsg').textContent)));
check('phone: apps are blocked (the lockdown covers the screen)', await ph.evaluate(() => { const r = document.getElementById('aBank').getBoundingClientRect(); const el = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return !!el.closest('#block'); }));
check('guardian asked right at the snatch', await until(ph, () => /asked to approve or block/.test(document.getElementById('blG')?.textContent || '')));
check('laptop: owner meter says NOT Andreas', await until(lap, () => /NOT Andreas/.test(document.body.textContent)));
check('laptop mirror: the lockdown screen', await mir(lap, (d) => !!d.getElementById('block')));
check('/dashboard: floating mirror shows the lockdown too', await mir(dash, (d) => !!d.getElementById('block')));
await feed(3600, (t) => ({ a: (t % 400) < 120 ? 6 : 0.5, r: 60, b: 60, g: 15 }));   // running away: 2.5 steps/s
check('laptop: "Unfamiliar place" lit from the step rhythm', await lit('new_place'));
await feed(3500, () => ({ a: 0.3, r: 8, b: 75, g: 22 }));  // held still, differently
check('laptop: "Held differently" lit from the real tilt', await lit('grip_unfamiliar'));
await shotL('snatch-1-lockdown');

// ---- the thief tries passcodes
for (const code of ['0000', '5555']) for (const k of code) await ph.tap(`.pad [data-k="${k}"]`);
check('phone: wrong passcodes refused', await until(ph, () => /Wrong passcode \(2 of 3\)/.test(document.getElementById('blMsg').textContent) && !!document.getElementById('block')));
check('passcode dots cleared after a wrong code', await until(ph, () => document.querySelectorAll('#pinDots i.f').length === 0));
check('laptop: "Wrong passcode tries" lit', await lit('wrong_pin'));
check('laptop mirror: wrong-passcode message', await mir(lap, (d) => /Wrong passcode/.test(d.getElementById('blMsg').textContent)));
await ph.screenshot({ path: path.join(OUT, 'snatch-phone-lockdown.png') });
await dash.screenshot({ path: path.join(OUT, 'snatch-dashboard-mirror.png') });
await lap.evaluate(() => { const s = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws/dashboard'); s.onopen = () => s.send(JSON.stringify({ op: 'guardian_answer', id: '', verdict: 'block' })); });
check('phone: guardian blocked → shown on the lockdown screen', await until(ph, () => /froze the card/.test(document.getElementById('blG').textContent) && /Blocked by the guardian/.test(document.getElementById('blMsg').textContent)));

// ---- the owner gets it back: right passcode
for (const k of '1234') await ph.tap(`.pad [data-k="${k}"]`);
check('right passcode: lockdown lifted, home screen', await until(ph, () => !document.getElementById('block') && !document.querySelector('.ld-banner') && !!document.getElementById('sHome')));
await ph.tap('#aPhotos');
check('apps usable again after unlocking', await onScr('sPhotos'));
check('laptop mirror follows the unlock', await mir(lap, (d) => !d.getElementById('block') && !!d.getElementById('sPhotos')));

// ---- reset from the laptop
await lap.evaluate(() => { const s = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws/dashboard'); s.onopen = () => s.send(JSON.stringify({ op: 'reset' })); });
check('laptop reset → the phone is back to a fresh, protected home screen', await until(ph, () => !document.getElementById('block') && !document.querySelector('.ld-banner') && !!document.getElementById('sHome') && document.getElementById('lemCard').classList.contains('on')));
await sleep(500);
check('no page errors', !errs.length, errs.join(' | '));
await b.close();
console.log(`\n${pass}/${pass + fail} passed`);
process.exit(fail ? 1 : 0);
async function shotL(n) { await sleep(600); await lap.screenshot({ path: path.join(OUT, n + '.png') }); }
