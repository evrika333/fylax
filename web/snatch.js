// Lemon · /snatch: the stolen-phone demo on a REAL phone (iPhone Safari first, Android Chrome too).
//
// Real signals:
//   snatch            accelerometer jolt + gyro spin at the same moment (devicemotion)
//   new_place         step rhythm from the accelerometer right after the grab (walking / running);
//                     falls back to a scripted line after 10 s (no GPS used)
//   grip_unfamiliar   tilt (deviceorientation β/γ) of the new holder vs the 3-second grip learnt at Start
//   nav_unfamiliar    the first thing done in the bank app is Transfer or Limits (Andreas checks his statement first)
//   typing_unfamiliar real keystroke timing in the transfer form vs Andreas's demo profile
//   pasted_iban       the IBAN was pasted, not typed
// Each one goes to the server as a dashboard `pattern` op with narration (same path as the scenario
// player), so the split view's map, owner meter, prevention row and simulated phone all follow.
// The live sensor numbers go as `motion` ops (~12/s) for the split view's graph; the server
// relays them and never stores them.
(() => {
const LL = window.LemonLevels || { PATTERNS: [], OWNER_LOCK: 40 };
const PAT = Object.fromEntries(LL.PATTERNS.map((p) => [p.id, p]));
const OWNER_LOCK = LL.OWNER_LOCK || 40;
const SCN = 'Stolen phone · live iPhone sensors';
const OF = 8;
const BALANCE = 4820;
const ANDREAS_KEY_MS = 280;   // demo profile: Andreas's median time between keys
const KEY_BAND = 0.35;        // ±35% counts as "his" rhythm
const $ = (id) => document.getElementById(id);
// ?mirror=1: a display-only copy (the laptop's phone frame / the bank dashboard) that shows what the real phone shows
const MIRROR = new URLSearchParams(location.search).has('mirror');
const now = () => performance.now();

// ------------------------------------------------------------------ server link
let ws = null, online = false;
const outbox = [];
function connect() {
  ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws/dashboard');
  ws.onopen = () => { online = true; status(); while (outbox.length) ws.send(outbox.shift()); };
  ws.onclose = () => { online = false; status(); setTimeout(connect, 1200); };
  ws.onmessage = (e) => { try { onEvent(JSON.parse(e.data)); } catch { /* ignore */ } };
}
function send(o, queue = true) {
  const s = JSON.stringify(o);
  if (ws && ws.readyState === 1) ws.send(s); else if (queue) outbox.push(s);
}

// ------------------------------------------------------------------ demo state
const st = { phase: 'intro', step: 0, sent: new Set(), owner: 97, locked: false, guardian: null };
function pattern(id, note) {
  if (st.sent.has(id) || !PAT[id]) return;
  st.sent.add(id);
  st.step += 1;
  st.owner = Math.max(0, st.owner - (PAT[id].own || 0));
  send({ op: 'pattern', id, on: true, note, scenario: SCN, step: st.step, of: Math.max(OF, st.step) });
  status(PAT[id].label);
  if (st.owner < OWNER_LOCK && !st.locked) lockMoney();
  else if (st.locked) lockReasons();
}
// no data on the phone itself: it just looks like a phone. The Lemon card on the home screen says
// whether protection is on (and shows a problem if motion access fails).
function status() { /* the laptop shows the details */ }
function lemCard(state, sub) {
  const c = $('lemCard');
  c.className = 'lem-card ' + state;
  $('lemS').textContent = sub;
}
function show(id) { document.querySelectorAll('.scr').forEach((s) => s.classList.toggle('on', s.id === id)); window.scrollTo(0, 0); }

// ------------------------------------------------------------------ sensors
const sens = { a: 0, r: 0, b: null, g: null, peakA: 0, peakR: 0, grav: null, got: false };
function onMotion(e) {
  let a = 0;
  const la = e.acceleration;
  if (la && la.x != null) a = Math.hypot(la.x, la.y, la.z);
  else if (e.accelerationIncludingGravity && e.accelerationIncludingGravity.x != null) {   // no linear acceleration: high-pass the gravity one
    const g = e.accelerationIncludingGravity;
    if (!sens.grav) sens.grav = { x: g.x, y: g.y, z: g.z };
    sens.grav.x = 0.9 * sens.grav.x + 0.1 * g.x; sens.grav.y = 0.9 * sens.grav.y + 0.1 * g.y; sens.grav.z = 0.9 * sens.grav.z + 0.1 * g.z;
    a = Math.hypot(g.x - sens.grav.x, g.y - sens.grav.y, g.z - sens.grav.z);
  }
  const rr = e.rotationRate;
  const r = rr ? Math.hypot(rr.alpha || 0, rr.beta || 0, rr.gamma || 0) : 0;
  sens.a = a; sens.r = r; sens.got = true;
  sens.peakA = Math.max(sens.peakA, a); sens.peakR = Math.max(sens.peakR, r);
  tick(a, r, now());
}
function onOrient(e) { if (e.beta != null) { sens.b = e.beta; sens.g = e.gamma; } }

// rolling windows
const recent = [];   // {t, a, r} last ~1.5 s
const steps = [];    // step times after the grab
let lastStep = 0, aboveStep = false;
const tiltWin = [];  // {t, b, g} for grip
function tick(a, r, t) {
  recent.push({ t, a, r });
  while (recent.length && t - recent[0].t > 2500) recent.shift();
  // steps (any phase): upward crossings of 3 m/s², at least 280 ms apart. Used to ignore swings while walking.
  if (!aboveStep && a > 3 && t - lastStep > 280) { aboveStep = true; lastStep = t; steps.push(t); }
  if (a < 1.8) aboveStep = false;
  while (steps.length && t - steps[0] > 3000) steps.shift();
  if (sens.b != null) { tiltWin.push({ t, b: sens.b, g: sens.g, a }); while (tiltWin.length && t - tiltWin[0].t > 1500) tiltWin.shift(); }
  if (st.phase === 'learn') learnSample();
  if (st.phase === 'armed') armedSample(t);
  if (st.phase === 'stolen') stolenSample(a, t);
}

// ------------------------------------------------------------------ 1 · start: the first tap anywhere (iOS asks for motion access inside a tap)
let starting = false, myReset = 0;
async function start() {
  if (starting || st.phase !== 'intro') return;
  starting = true;
  try {
    if (typeof DeviceMotionEvent !== 'undefined' && typeof DeviceMotionEvent.requestPermission === 'function') {
      const p = await DeviceMotionEvent.requestPermission();
      if (p !== 'granted') throw new Error('motion access refused: Safari aA → Website Settings → Motion → Allow');
    }
    if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
      await DeviceOrientationEvent.requestPermission().catch(() => 'denied');
    }
  } catch (err) {
    starting = false; lemCard('off', err.message || String(err)); return;
  }
  window.addEventListener('devicemotion', onMotion);
  window.addEventListener('deviceorientation', onOrient);
  try { wake = await navigator.wakeLock?.request('screen'); } catch { /* not supported */ }
  myReset = Date.now();
  send({ op: 'reset' });
  begin();
  setTimeout(() => { if (!sens.got) { lemCard('off', 'no motion data: use Safari on https and allow Motion access'); } }, 2500);
}
// (re)start watching: learn the owner's grip silently for 3 s, then wait for a grab
function begin() {
  Object.assign(st, { phase: 'learn', step: 0, owner: 97, locked: false, lockdown: false, guardian: st.guardian }); st.sent.clear();
  learn.t0 = now(); learn.samples = []; learn.ok = false;
  lemCard('on', 'watching how this phone is held and used');
  setTimeout(() => pattern('usual_device', 'Andreas\'s own iPhone, unlocked, in his hand. Lemon learns how he holds it (real gyro, 3 s).'), 500);
}
// the laptop pressed reset: back to a fresh, protected phone (motion access stays granted)
function softReset() {
  clearTimeout(stolen.fallback);
  document.body.classList.remove('lockdown');
  $('lock').hidden = true; $('block').hidden = true; $('calling').hidden = true; pending = null;
  pin.v = ''; pin.wrong = 0; pinShow();
  msThread(-1);
  for (const id of ['tName', 'tIban', 'tAmt']) $(id).value = '';
  for (const id of ['sendMsg', 'limMsg']) $(id).hidden = true;
  firstAction = ''; keys.last = 0; keys.gaps = []; keys.judged = false; steps.length = 0;
  show('sHome'); bankView('home');
  begin();
}
let wake = null;
document.addEventListener('visibilitychange', async () => { if (document.visibilityState === 'visible' && st.phase !== 'intro' && !wake) { try { wake = await navigator.wakeLock?.request('screen'); } catch { /* */ } } });

// ------------------------------------------------------------------ 2 · learn the owner's grip (3 s, silent)
const learn = { t0: 0, samples: [], b: 0, g: 0, ok: false };
function learnSample() {
  const t = now() - learn.t0;
  if (sens.b != null) learn.samples.push({ b: sens.b, g: sens.g });
  if (t < 3000) return;
  const n = learn.samples.length || 1;
  learn.b = learn.samples.reduce((s, x) => s + x.b, 0) / n;
  learn.g = learn.samples.reduce((s, x) => s + x.g, 0) / n;
  learn.ok = learn.samples.length > 5;
  st.phase = 'armed'; armed.t0 = now();
}

// ------------------------------------------------------------------ 3 · armed: detect the snatch (jolt + spin together)
const armed = { t0: 0 };
const JOLT = 14, SPIN = 200;   // m/s² · °/s (a gentle put-down is ~3-6 m/s² and ~100 °/s)
// A snatch = (1) the phone was CALM for the second before (lying down or held still), (2) no walking
// rhythm, (3) a jolt + spin, and (4) the movement CARRIES ON afterwards (checked 700 ms later).
// So an arm swinging while walking (never calm, step rhythm), or a bump / drop on the table (no
// motion afterwards), doesn't trigger it.
const CALM_A = 3, CALM_R = 90;    // calm before: max m/s² · °/s
const AFTER_A = 1.2, AFTER_R = 120;   // still moving after: mean m/s² or max °/s
let pending = null;
const walking = () => steps.length / 3 >= 1.2;
function armedSample(t) {
  if (t - armed.t0 < 2000) return;   // time to put it down
  if (pending) {
    if (t - pending.t < 700) return;
    const after = recent.filter((x) => x.t > pending.t + 150);
    const meanA = after.reduce((s, x) => s + x.a, 0) / (after.length || 1), maxR = Math.max(0, ...after.map((x) => x.r));
    const p = pending; pending = null;
    if (meanA >= AFTER_A || maxR >= AFTER_R) snatched(p.pa, p.pr, false);
    else armed.ignored = { t, why: 'a bump: no movement after' };
    return;
  }
  const w = recent.filter((x) => t - x.t < 300);
  const pa = Math.max(0, ...w.map((x) => x.a)), pr = Math.max(0, ...w.map((x) => x.r));
  if (pa < JOLT || pr < SPIN) return;
  const before = recent.filter((x) => x.t < t - 300 && x.t > t - 1300);
  const calm = before.length > 10 && before.every((x) => x.a < CALM_A && x.r < CALM_R);
  if (calm && !walking()) pending = { t, pa, pr };
  else armed.ignored = { t, why: walking() ? 'walking: swing ignored' : 'already moving: ignored' };
}
function snatched(pa, pr, fake) {
  st.phase = 'stolen'; stolen.t0 = now(); steps.length = 0; pending = null;
  const when = new Date().toTimeString().slice(0, 5);
  pattern('snatch', fake
    ? `${when}. (simulated grab) The phone is grabbed off the table, still unlocked.`
    : `${when}. Real sensors: a jolt of ${pa.toFixed(1)} m/s² and a ${Math.round(pr)}°/s spin at the same moment. The phone was grabbed, still unlocked.`);
  if (fake) stolen.fake = true;
  firstAction = ''; keys.last = 0; keys.gaps = []; keys.judged = false;   // from here on, whoever holds it is checked
  lockdown();
  stolen.fallback = setTimeout(() => {
    if (!st.sent.has('new_place')) pattern('new_place', '(scripted) The phone moves fast across town, away from Andreas\'s usual places.');
  }, 10000);
}

// ------------------------------------------------------------------ 4 · after the grab: walking/running + the new grip
const stolen = { t0: 0, holdSince: 0, gripSince: 0, fallback: 0, fake: false };
function stolenSample(a, t) {
  const cadence = steps.length / 3;
  if (!st.sent.has('new_place') && t - stolen.t0 < 12000 && steps.length >= 5 && cadence >= 1.5) {
    clearTimeout(stolen.fallback);
    pattern('new_place', `Real accelerometer: ${cadence.toFixed(1)} steps a second, ${cadence >= 2.4 ? 'running' : 'walking fast'}, right after the grab. The phone is moving away from where Andreas left it.`);
  }
  // grip: once the phone is held fairly still, compare its tilt with the learnt one
  if (!learn.ok || st.sent.has('grip_unfamiliar') || t - stolen.t0 < 1500) return;
  const calm = tiltWin.length > 10 && tiltWin.every((x) => x.a < 1.6);
  if (!calm) { stolen.gripSince = 0; return; }
  const b = tiltWin.reduce((s, x) => s + x.b, 0) / tiltWin.length, g = tiltWin.reduce((s, x) => s + x.g, 0) / tiltWin.length;
  const d = Math.hypot(b - learn.b, g - learn.g);
  if (d > 22) {
    stolen.gripSince ||= t;
    if (t - stolen.gripSince > 1000) pattern('grip_unfamiliar', `Real gyro: now held at ${Math.round(b)}° tilt, ${Math.round(Math.abs(g))}° to the side. Andreas holds it at ${Math.round(learn.b)}° and ${Math.round(Math.abs(learn.g))}° (${Math.round(d)}° off).`);
  } else stolen.gripSince = 0;
}

// ------------------------------------------------------------------ 5 · the bank app
let firstAction = '';
function bankView(v) {
  document.querySelectorAll('#sBank .bv').forEach((x) => x.classList.toggle('on', x.id === 'bk' + v[0].toUpperCase() + v.slice(1)));
  $('bkBack').hidden = v === 'home';
}
function go(v) {
  if (!firstAction && st.phase === 'stolen') {
    firstAction = v;
    if (v === 'transfer' || v === 'limits') pattern('nav_unfamiliar', `First tap in the bank app: ${v === 'transfer' ? 'Transfer' : 'Limits'}. Andreas always opens his statement first.`);
    else if (v === 'statement') status('statement first: like Andreas');
  }
  bankView(v);
  if (v === 'transfer') setTimeout(() => $('tName').focus(), 50);
}

// keystroke timing across the transfer form (only single typed characters count)
const keys = { last: 0, gaps: [], field: '' };
function onKey(e) {
  if (st.phase !== 'stolen') return;   // the owner's own typing before a snatch isn't judged
  const t = now();
  if (e.inputType === 'insertFromPaste' && e.target.id === 'tIban') {
    pattern('pasted_iban', 'Real input: the IBAN was pasted in, not typed or picked from saved payees.');
    return;
  }
  if (e.inputType !== 'insertText' || !e.data || e.data.length !== 1) { keys.last = 0; return; }
  if (keys.last && keys.field === e.target.id && t - keys.last < 2000) keys.gaps.push(t - keys.last);
  keys.last = t; keys.field = e.target.id;
  if (keys.gaps.length >= 8 && !st.sent.has('typing_unfamiliar') && !keys.judged) {
    const g = [...keys.gaps].sort((x, y) => x - y), med = g[g.length >> 1];
    const off = Math.abs(med - ANDREAS_KEY_MS) / ANDREAS_KEY_MS;
    if (off > KEY_BAND) pattern('typing_unfamiliar', `Real keystrokes: ${Math.round(med)} ms between keys (${med < ANDREAS_KEY_MS ? 'faster' : 'slower'} than Andreas's ${ANDREAS_KEY_MS} ms). This is not his typing.`);
    else { keys.judged = true; status(`typing ${Math.round(med)} ms/key: close to Andreas`); }
  }
}

// the moment a snatch is detected: Lemon lockdown (money actions locked, guardian asked at once)
function lockdown() {
  st.locked = true; st.lockdown = true;
  document.body.classList.add('lockdown');
  send({ op: 'prevent', step: 'owner', status: 'on', note: 'LOCKDOWN: phone snatched, money actions locked' });
  send({ op: 'guardian_request', level: 7, reasons: ['Phone snatched'], why: 'Andreas\'s phone was snatched: Lemon put it in lockdown' });
  $('lkT').textContent = 'Lemon lockdown';
  lemCard('on', 'LOCKDOWN: phone blocked');
  lockReasons();
  guardianLine();
  $('calling').hidden = true;
  pin.v = ''; pin.wrong = 0; pinShow();
  $('blMsg').textContent = 'This phone was snatched. Enter the passcode to unlock it.';
  $('block').hidden = false;   // the whole phone is blocked until the passcode or the guardian
}
// passcode pad on the lockdown screen
const PIN = '1234';
const pin = { v: '', wrong: 0 };
function pinShow(bad) {
  const d = $('pinDots');
  d.querySelectorAll('i').forEach((x, i) => x.classList.toggle('f', i < pin.v.length));
  d.classList.remove('bad'); if (bad) { void d.offsetWidth; d.classList.add('bad'); }
}
function pinKey(k) {
  if (k === 'del') { pin.v = pin.v.slice(0, -1); return pinShow(); }
  if (pin.v.length >= 4) return;
  pin.v += k; pinShow();
  if (pin.v.length < 4) return;
  if (pin.v === PIN) return setTimeout(() => unlock('passcode'), 150);
  pin.wrong += 1; pin.v = '';
  setTimeout(() => pinShow(true), 120);
  $('blMsg').textContent = pin.wrong >= 3 ? 'Too many wrong tries. The phone stays locked.' : `Wrong passcode (${pin.wrong} of 3).`;
  if (pin.wrong === 2) pattern('wrong_pin', 'Two wrong passcodes on the lockdown screen: someone who doesn\'t know the code is trying to get in.');
}
// back to normal: the right passcode (the owner), or the guardian approved
function unlock(by) {
  st.locked = false; st.lockdown = false;
  document.body.classList.remove('lockdown');
  $('block').hidden = true; $('lock').hidden = true;
  lemCard('on', by === 'passcode' ? 'unlocked with the passcode · watching' : 'guardian approved · watching');
  send({ op: 'prevent', step: 'owner', status: 'done', note: by === 'passcode' ? 'owner unlocked the phone with the passcode' : 'guardian approved: lockdown lifted' });
  clearTimeout(stolen.fallback);
  st.phase = 'armed'; armed.t0 = now(); pending = null;   // keep watching for the next grab
  show('sHome');
}
function lockReasons() {
  const reasons = [...st.sent].map((id) => PAT[id]).filter((p) => p && p.own).map((p) => p.label);
  $('lkS').textContent = st.lockdown
    ? `${reasons.join(', ')}. This phone was snatched: payments, transfers and limit changes are locked, even though the phone and the bank app are unlocked.`
    : `${reasons.join(', ')}. Lemon locked money actions, even though the phone and the bank app are unlocked.`;
}
function lockMoney() {
  st.locked = true;
  const reasons = [...st.sent].map((id) => PAT[id]).filter((p) => p && p.own).map((p) => p.label);
  send({ op: 'guardian_request', level: 7, reasons, why: `the person using the phone doesn't match Andreas (owner match ${st.owner}%)` });
  $('lkT').textContent = 'This doesn\'t look like Andreas';
  $('lkS').textContent = `${reasons.join(', ')}. Lemon locked money actions, even though the phone and the bank app are unlocked.`;
  guardianLine();
  $('lock').hidden = false;
}
function guardianLine() {
  const g = st.guardian, who = g?.guardian ? `${g.guardian.name.split(' ')[0]} (${g.guardian.relation})` : 'the guardian';
  const s = g?.req?.status, el = $('lkG');
  el.style.color = '';
  let line;
  if (s === 'approve') { line = `${who} approved: unlocked.`; el.style.color = '#1f6e40'; }
  else if (s === 'block') line = `${who} blocked it and froze the card.`;
  else if (g?.req?.calling) line = `${who} is calling Andreas…`;
  else line = `${who} has been asked to approve or block.`;
  el.textContent = line; $('blG').textContent = line;
}
function refuse(el, text) { el.className = 'msg'; el.textContent = text; el.hidden = false; }

function sendMoney() {
  const name = $('tName').value.trim(), iban = $('tIban').value.trim(), amt = parseFloat($('tAmt').value.replace(',', '.')) || 0;
  const msg = $('sendMsg');
  if (!name || !iban || !amt) return refuse(msg, 'Fill in payee, IBAN and amount.');
  if (st.phase !== 'stolen') { msg.className = 'msg ok'; msg.textContent = 'Demo: would be sent. No real money moves.'; msg.hidden = false; return; }
  const pct = Math.round((amt / BALANCE) * 100);
  const eur = '€' + amt.toLocaleString('en-GB', { maximumFractionDigits: 2 });
  pattern('new_payee', `A new payee: "${name}". Never paid before.`);
  if (amt >= BALANCE * 0.8) pattern('drain', `${eur}, ${pct}% of the balance, to the new payee. ${st.locked ? 'Refused: payments are locked until the guardian answers.' : 'Lemon stops it and asks the guardian.'}`);
  else if (amt >= 1000) pattern('big_amount', `${eur} to a brand-new payee: far above Andreas's normal.`);
  if (st.locked && st.guardian?.req?.status !== 'approve') { $('lock').hidden = false; return refuse(msg, `Refused by Lemon: ${eur} not sent. Money actions are locked.`); }
  if (amt >= 1000) {
    send({ op: 'guardian_request', level: 7, reasons: ['New payee', `${eur} (${pct}% of the balance)`], why: 'a large payment to a new payee', amount: amt });
    return refuse(msg, `Held by Lemon: ${eur} waits for the guardian. (Demo: no real money moves.)`);
  }
  msg.className = 'msg ok'; msg.textContent = `Demo: ${eur} would be sent. No real money moves.`; msg.hidden = false;
}
function raiseLimit() {
  if (st.phase !== 'stolen') { const m = $('limMsg'); m.className = 'msg ok'; m.textContent = 'Limit raised to €10,000 (demo).'; m.hidden = false; return; }
  pattern('limit_raise', st.locked ? 'They try to raise the daily transfer limit. Locked by Lemon.' : 'The daily transfer limit is raised from €2,000 to €10,000, right after the grab.');
  const m = $('limMsg');
  if (st.locked && st.guardian?.req?.status !== 'approve') refuse(m, 'Locked by Lemon: limits can\'t change right now.');
  else { m.className = 'msg ok'; m.textContent = 'Limit raised to €10,000 (demo).'; m.hidden = false; }
}

// ------------------------------------------------------------------ the other apps (usable while not snatched)
const THREADS = [
  { name: 'Eleni Michael', msgs: [['Are you coming for dinner on Sunday?', 0], ['Yes! What time?', 1], ['See you at 7? 🙂', 0]] },
  { name: 'Kostas (work)', msgs: [['Did you get the numbers?', 0], ['Report is on the drive', 0]] },
  { name: 'Mum', msgs: [['Call me when you can', 0]] },
];
let thread = -1;
function msThread(i) {
  thread = i;
  $('msList').hidden = i >= 0; $('msThread').hidden = i < 0;
  if (i < 0) return;
  $('thName').textContent = THREADS[i].name;
  renderThread(THREADS[i].msgs);
}
function renderThread(msgs) {
  const b = $('thBody'); b.textContent = '';
  for (const [text, me] of msgs) { const p = document.createElement('p'); p.textContent = text; if (me) p.className = 'me'; b.appendChild(p); }
}
function msSend() {
  const v = $('msIn').value.trim(); if (!v || thread < 0) return;
  THREADS[thread].msgs.push([v.slice(0, 200), 1]); $('msIn').value = ''; renderThread(THREADS[thread].msgs);
}
function openApp(id) { if (st.lockdown) return; show(id); }

// ------------------------------------------------------------------ server events
function onEvent(ev) {
  if (MIRROR) {
    if (ev.type === 'mirror') applyMirror(ev.state);
    if (ev.type === 'mirror_tap') tapDot(ev.x, ev.y);
    return;
  }
  if (ev.type === 'snapshot' && ev.guardian) st.guardian = ev.guardian;
  if (ev.type === 'snapshot' && ev.reset && st.phase !== 'intro' && Date.now() - myReset > 3000) softReset();
  if (ev.type === 'guardian') {
    st.guardian = ev;
    if (st.locked) guardianLine();
    if (ev.status === 'approve' && st.locked) unlock('guardian');
    if (ev.status === 'block' && st.lockdown) $('blMsg').textContent = 'Blocked by the guardian. The card is frozen.';
  }
}

// ------------------------------------------------------------------ screen mirror (phone → laptop)
const M_TXT = ['lemS', 'lkT', 'lkS', 'lkG', 'sendMsg', 'limMsg', 'blMsg', 'blG', 'callWho', 'thName'];
const M_HID = ['lock', 'sendMsg', 'limMsg', 'bkBack', 'block', 'calling', 'msList', 'msThread'];
const M_VAL = ['tName', 'tIban', 'tAmt', 'msIn'];
function mirrorState() {
  const o = { scr: document.querySelector('.scr.on')?.id || '', bv: document.querySelector('#sBank .bv.on')?.id || '',
    ld: document.body.classList.contains('lockdown'), f: document.activeElement?.id || '', sy: Math.round(window.scrollY),
    t: {}, h: {}, v: {}, c: {}, w: {} };
  for (const id of M_TXT) o.t[id] = $(id).textContent;
  for (const id of M_HID) o.h[id] = $(id).hidden;
  for (const id of M_VAL) o.v[id] = $(id).value;
  for (const id of ['sendMsg', 'limMsg']) o.c[id] = $(id).className;
  o.w = { lkG: $('lkG').style.color, card: $('lemCard').className, pin: $('pinDots').className };
  o.pl = pin.v.length;
  o.th = thread >= 0 ? THREADS[thread].msgs.slice(-30) : null;
  return o;
}
let mLast = '', mBeat = 0;
function mirrorTick() {
  if (MIRROR || st.phase === 'intro') return;
  const o = mirrorState(), j = JSON.stringify(o), t = Date.now();
  if (j === mLast && t - mBeat < 2000) return;
  mLast = j; mBeat = t;
  send({ op: 'mirror', state: o }, false);
}
function applyMirror(o) {
  if (!o || !o.scr) return;
  show(o.scr);
  if (o.bv) document.querySelectorAll('#sBank .bv').forEach((x) => x.classList.toggle('on', x.id === o.bv));
  document.body.classList.toggle('lockdown', !!o.ld);
  for (const id of M_TXT) if (o.t?.[id] != null) $(id).textContent = o.t[id];
  for (const id of M_HID) if (o.h?.[id] != null) $(id).hidden = !!o.h[id];
  for (const id of M_VAL) if (o.v?.[id] != null) $(id).value = o.v[id];
  for (const id of ['sendMsg', 'limMsg']) if (o.c?.[id] != null) $(id).className = o.c[id];
  const w = o.w || {};
  $('lkG').style.color = w.lkG || ''; if (w.card) $('lemCard').className = w.card; $('pinDots').className = w.pin || 'pin-dots';
  $('pinDots').querySelectorAll('i').forEach((x, i) => x.classList.toggle('f', i < (o.pl || 0)));
  if (Array.isArray(o.th)) renderThread(o.th.filter((m) => Array.isArray(m)).map(([t, me]) => [String(t), !!me]));
  document.querySelectorAll('.mfocus').forEach((x) => x.classList.remove('mfocus'));
  if (o.f && $(o.f) && M_VAL.includes(o.f)) $(o.f).classList.add('mfocus');
  window.scrollTo(0, o.sy || 0);
}
function tapDot(x, y) {
  const d = document.createElement('i');
  d.className = 'mtap'; d.style.left = (x * innerWidth) + 'px'; d.style.top = (y * innerHeight) + 'px';
  document.body.appendChild(d); setTimeout(() => d.remove(), 700);
}

// ------------------------------------------------------------------ live sensor feed for the split view
setInterval(() => {
  if (st.phase === 'intro' || !sens.got) return;
  send({ op: 'motion', a: sens.peakA, r: sens.peakR, b: sens.b ?? undefined, g: sens.g ?? undefined, steps: st.phase === 'stolen' ? steps.length / 3 : 0, phase: st.phase === 'stolen' ? (firstAction ? 'thief in the bank app' : 'snatched') : st.phase === 'armed' && armed.ignored && now() - armed.ignored.t < 2500 ? armed.ignored.why : st.phase === 'armed' && walking() ? 'walking: swings ignored' : st.phase }, false);
  sens.peakA = 0; sens.peakR = 0;
}, 80);
function clock() { const d = new Date(), t = d.toTimeString().slice(0, 5); $('clk').textContent = t; $('hclk').textContent = t; document.querySelectorAll('.clk2').forEach((x) => x.textContent = t);
  $('hdate').textContent = d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }); }
clock(); setInterval(clock, 1000);

// ------------------------------------------------------------------ wiring
if (MIRROR) { document.body.classList.add('mirror'); connect(); return; }
setInterval(mirrorTick, 120);
document.addEventListener('pointerdown', (e) => {
  if (st.phase !== 'intro' || starting) send({ op: 'mirror_tap', x: +(e.clientX / innerWidth).toFixed(3), y: +(e.clientY / innerHeight).toFixed(3) }, false);
}, true);
document.addEventListener('click', () => { if (st.phase === 'intro') start(); }, true);   // first tap anywhere turns Lemon on
let clockTaps = [];   // hidden fallback: triple-tap the big clock = simulate the grab (sensors not reacting)
$('hclk').addEventListener('click', () => { const t = Date.now(); clockTaps = [...clockTaps.filter((x) => t - x < 900), t]; if (clockTaps.length >= 3 && st.phase === 'armed') snatched(0, 0, true); });
$('aBank').onclick = () => { if (st.lockdown) return; show('sBank'); bankView('home'); };
$('aPhone').onclick = () => openApp('sPhone');
$('aMsgs').onclick = () => { openApp('sMsgs'); msThread(-1); };
$('aPhotos').onclick = () => openApp('sPhotos');
document.querySelectorAll('.homebar').forEach((b) => b.onclick = () => show('sHome'));
document.querySelectorAll('[data-call]').forEach((li) => li.onclick = () => { $('callWho').textContent = li.dataset.call; $('calling').hidden = false; });
$('callEnd').onclick = () => { $('calling').hidden = true; };
document.querySelectorAll('[data-thread]').forEach((li) => li.onclick = () => msThread(+li.dataset.thread));
$('msBack').onclick = () => msThread(-1);
$('msSend').onclick = msSend;
$('msIn').addEventListener('keydown', (e) => { if (e.key === 'Enter') msSend(); });
document.querySelectorAll('.pad [data-k]').forEach((b) => b.onclick = () => pinKey(b.dataset.k));
$('bkBack').onclick = () => bankView('home');
document.querySelectorAll('[data-go]').forEach((b) => b.onclick = () => go(b.dataset.go));
['tName', 'tIban', 'tAmt'].forEach((id) => $(id).addEventListener('input', onKey));
$('bSend').onclick = sendMoney;
$('bLimit').onclick = raiseLimit;
$('lkOk').onclick = () => { $('lock').hidden = true; };
connect();
status();
})();
