// lemon simulated customer phone (left half of the live page).
// It is a real customer-phone client: the same WebSocket (/ws/call/customer), audio path and payment
// API as /call/customer, inside a small clickable phone (home screen, Phone, Messages, the Bank of Cyprus demo app, Lemon).
// Nothing goes to localStorage/sessionStorage/IndexedDB. Recents and alerts live in this page's memory
// only, and they never hold transcript text (the phone never receives any).
const $ = (id) => document.getElementById(id);
const P = $('phone');
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const eur = (n) => '€' + Number(n).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const hhmm = (d = new Date()) => d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
const mmss = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); return `${String(s / 60 | 0).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; };
const LEVEL = { T0: ['all clear', 'όλα καλά'], T1: ['be careful', 'προσοχή'], T2: ['warning', 'προειδοποίηση'], T3: ['payments on hold', 'πληρωμές σε αναμονή'], T4: ['blocked', 'μπλοκαρίστηκε'] };
// the Lemon logo (one sprite for every copy: /static/lemon.svg) and the bank glyph, as inline SVG
const LEMON = '<svg class="lemon-i" viewBox="0 0 64 64" aria-hidden="true"><use href="/static/lemon.svg?v=1#lemon-app"/></svg>';
const BANK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5 2.5 7.5V9h19V7.5zM4.5 10.5h3V17h-3zm6 0h3V17h-3zm6 0h3V17h-3zM2.5 18.5h19V21h-19z"/></svg>';
const sid = Math.random().toString(36).slice(2, 12);   // lets this page reconnect to its own phone slot

let ws = null, st = {}, audio = null, muted = false, take = false, started = false, online = false;
let app = 'home', timerT = null, callT0 = 0, callRec = null, banner = null, riskTier = 'T0', device = {};
let payees = [], demo = {}, cust = {}, acct = null, acctAt = 0, current = null, coolT = null;
const recents = [], alerts = [];
let unseenAlerts = 0, missed = 0, declined = false;

// ------------------------------------------------------------------ navigation
const inCall = () => st.state === 'connected';
function pill() {   // like a real phone: the green call pill takes the clock's place while you're in another app
  const on = inCall() && app !== 'call';
  $('phPill').hidden = !on; $('sbTime').hidden = on;
}
function open(a) {
  if (a === 'call' && !inCall()) a = 'home';
  app = a;
  P.querySelectorAll('.app').forEach((s) => s.classList.toggle('on', s.dataset.app === a));
  pill();
  if (a === 'bank') { touchedApp(); loadAccount(); }
  if (a === 'messages') { msgView(null); }
  if (a === 'fylax') { unseenAlerts = 0; badges(); renderFylax(); }
  if (a === 'phone') { missed = 0; badges(); renderRecents(); }
}
P.addEventListener('click', (e) => {
  const b = e.target.closest('[data-open]');
  if (b && P.contains(b)) open(b.dataset.open);
});
$('phHome').onclick = () => { $('phSheet').hidden = true; open('home'); };
$('phPill').onclick = () => open('call');
function badges() {
  $('fyBadge').hidden = !unseenAlerts; $('fyBadge').textContent = unseenAlerts > 9 ? '9+' : String(unseenAlerts || '');
  $('phBadge').hidden = !missed; $('phBadge').textContent = String(missed);
  const unread = threads().filter((t) => t.unread).length;
  $('msgBadge').hidden = !unread; $('msgBadge').textContent = String(unread);
}

// ------------------------------------------------------------------ sounds (ringtone + consent beep)
let fx = null;   // small AudioContext for the ringer, unlocked by the first click anywhere on the page
document.addEventListener('pointerdown', () => { try { if (!fx) fx = new (window.AudioContext || window.webkitAudioContext)(); else fx.resume(); } catch { /* no audio */ } }, { capture: true });
function tone(ctx, f, at, dur, vol) {
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = 'sine'; o.frequency.value = f; o.connect(g); g.connect(ctx.destination);
  g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(vol, at + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  o.start(at); o.stop(at + dur + 0.02);
}
let ringT = null;
function ringer(on) {
  clearInterval(ringT); ringT = null;
  P.classList.toggle('buzz', on);
  if (!on || !fx) return;
  const ring = () => { if (fx.state !== 'running') return; const t = fx.currentTime + 0.02; [[659, 0], [988, .17], [784, .34], [988, .51]].forEach(([f, d]) => tone(fx, f, t + d, 0.15, 0.09)); };
  ring(); ringT = setInterval(ring, 2200);
}
function beep() {
  const ctx = audio?.ctx || fx; if (!ctx) return;
  [0, 0.32].forEach((d) => tone(ctx, 880, ctx.currentTime + d, 0.22, 0.22));
}
function ping(kind) {
  P.classList.remove('ping', 'ping-ok', 'ping-warn', 'ping-bad'); void P.offsetWidth;
  P.classList.add('ping', 'ping-' + kind);
}

// ------------------------------------------------------------------ notifications, sheets, alerts
function notify({ app: target, kind = '', icon = 'lemon', iconCls = '', title, body, sub }) {
  const n = document.createElement('button');
  n.type = 'button'; n.className = 'note ' + kind;
  const ic = icon === 'lemon' ? [LEMON, 'lemon'] : icon === 'bank' ? [BANK, 'bank'] : [esc(icon), iconCls];
  n.innerHTML = `<span class="ni ${ic[1]}">${ic[0]}</span><span class="nt">${esc(title)}<span>now</span></span><span class="nb2">${esc(body)}</span>${sub ? `<span class="ns">${esc(sub)}</span>` : ''}`;
  const kill = () => { n.classList.add('out'); setTimeout(() => n.remove(), 320); };
  n.onclick = () => { kill(); if (target) open(target); };
  $('phNotes').prepend(n);
  while ($('phNotes').children.length > 3) $('phNotes').lastChild.remove();
  setTimeout(kill, 6500);
}
function sheet(html, buttons) {
  $('shBody').innerHTML = html;
  $('shBtns').innerHTML = '';
  for (const [label, cls, fn] of [...buttons, ['close', 'ghost', null]]) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'bk-btn ' + cls; b.textContent = label;
    b.onclick = () => { $('phSheet').hidden = true; fn?.(); };
    $('shBtns').appendChild(b);
  }
  $('phSheet').hidden = false;
}
$('phSheet').addEventListener('click', (e) => { if (e.target === $('phSheet')) $('phSheet').hidden = true; });
function alert_(kind, title, sub) {
  alerts.unshift({ t: hhmm(), kind, title, sub });
  if (alerts.length > 40) alerts.pop();
  if (app !== 'fylax') { unseenAlerts++; badges(); } else renderFylax();
}

// ------------------------------------------------------------------ websocket (the customer phone)
function connect() {
  ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + `/ws/call/customer?sid=${sid}` + (take ? '' : '&claim=0'));
  ws.binaryType = 'arraybuffer';
  ws.onopen = () => { online = true; take = false; $('phBusy').hidden = true; net(); };
  ws.onclose = (e) => {
    online = false; net();
    if (e.code === 4001 || e.code === 4000) {   // another screen is (or just became) the customer phone
      $('busyText').textContent = e.code === 4001 ? 'The demo phone is open on another screen.' : 'Another screen took over the demo phone.';
      $('phBusy').hidden = false; ringer(false); stopAudio();
      return;
    }
    setTimeout(connect, 1200);
  };
  ws.onmessage = (e) => {
    if (e.data instanceof ArrayBuffer) { if (audio) audio.player.port.postMessage(e.data, [e.data]); return; }
    const m = JSON.parse(e.data);
    ({ state: (x) => onState(x.state), banner: (x) => setBanner(x.banner), consent: onConsent, nudge: onNudge, interstitial: onInter,
       payment: onPaymentUpdate, registry: onRegistry })[m.type]?.(m);
  };
}
const send = (o) => ws && ws.readyState === 1 && ws.send(JSON.stringify(o));
$('busyTake').onclick = () => { take = true; try { ws?.close(); } catch { /* closed */ } connect(); };
function net() {
  $('sbNet').classList.toggle('off', !online);
  $('phCap').innerHTML = `the customer's phone · <b>${esc(cust.name || 'Andreas Michael')}</b> · ` +
    (online ? '<span class="ok">● online</span>' : '<span class="bad">○ offline</span>') + ' · click anything';
}

// ------------------------------------------------------------------ audio (same path as /call/customer)
async function startAudio() {
  if (audio) { await audio.ctx.resume(); return; }
  const ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' });
  await ctx.audioWorklet.addModule('/static/audio-worklet.js');
  let stream = null;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
  } catch (e) { $('clAudio').textContent = `no microphone (${e.name || e.message}): you can listen, not talk`; }
  const player = new AudioWorkletNode(ctx, 'fylax-player', { numberOfInputs: 0, outputChannelCount: [2] });
  player.connect(ctx.destination);
  let cap = null;
  if (stream) {
    cap = new AudioWorkletNode(ctx, 'fylax-capture', { numberOfOutputs: 0 });
    ctx.createMediaStreamSource(stream).connect(cap);
    cap.port.onmessage = (e) => {
      if (e.data instanceof ArrayBuffer) { if (inCall() && ws.readyState === 1) ws.send(e.data); return; }
      if (e.data.level !== undefined) $('clLvl').style.width = Math.min(100, e.data.level * 220) + '%';
    };
  }
  // laptop loudspeakers: route the caller's voice through Chrome's echo canceller once that path is up
  const aecP = window.FylaxAEC ? window.FylaxAEC.route(ctx, player) : Promise.resolve({ mode: 'direct', close() {} });
  aecP.then((r) => { if (audio && stream) $('clAudio').textContent = r.mode === 'aec' ? 'speaker on · echo cancelling on' : 'speaker on · headphones avoid echo'; });
  await ctx.resume();
  audio = { ctx, stream, cap, player, aecP };
  if (muted) cap?.port.postMessage({ mute: true });
}
function stopAudio() {
  if (!audio) return;
  const a = audio; audio = null;
  a.aecP.then((r) => r.close());
  a.player.port.postMessage('flush');
  a.stream?.getTracks().forEach((t) => t.stop());
  a.ctx.close();
  $('clLvl').style.width = '0';
}
$('clMute').onclick = () => {
  muted = !muted; audio?.cap?.port.postMessage({ mute: muted });
  $('clMute').classList.toggle('on', muted); $('clMute').querySelector('span').textContent = muted ? 'unmute' : 'mute';
};

// ------------------------------------------------------------------ call state
function onState(s) {
  const prev = st.state; st = s;
  const ringing = s.state === 'ringing';
  $('phRing').hidden = !ringing;
  if (ringing && prev !== 'ringing') {
    $('rgNum').textContent = s.caller_id || '';
    $('rgContact').textContent = s.contact || 'unknown · άγνωστος';
    ringer(true);
  }
  if (!ringing) ringer(false);
  if (s.state === 'connected' && prev !== 'connected') callStarted();
  if (prev === 'connected' && s.state !== 'connected') callEnded();
  if (prev === 'ringing' && s.state !== 'connected') {
    recents.unshift({ num: s.caller_id, contact: s.contact, t: hhmm(), missed: !declined, declined, dur: 0 });
    if (!declined) {
      if (app !== 'phone') { missed++; badges(); }
      notify({ app: 'phone', icon: '☏', iconCls: 'call', title: 'Missed call · αναπάντητη', body: `${s.caller_id} ${s.contact || ''}` });
    }
  }
  if (s.state === 'ringing') declined = false;
  if (inCall() && s.banner && !banner) setBanner(s.banner);
  renderCall(); renderHome();
  if (app === 'fylax') renderFylax();
  if (app === 'phone') renderRecents();
}
$('rgAnswer').onclick = async () => {
  ringer(false);
  try { await startAudio(); } catch (e) { $('clAudio').textContent = 'audio failed: ' + e.message; }
  send({ op: 'answer' });
};
$('rgDecline').onclick = () => { declined = true; ringer(false); send({ op: 'hangup' }); };
$('clHang').onclick = () => send({ op: 'hangup' });

function callStarted() {
  callT0 = Date.now(); banner = null;
  callRec = { num: st.caller_id, contact: st.contact, t: hhmm(), dur: 0, verdict: null, tier: 'T0' };
  $('clNudge').hidden = true; $('clConsent').textContent = '';
  clearInterval(timerT);
  timerT = setInterval(() => { const t = mmss(Date.now() - callT0); $('clTimer').textContent = t; $('phPillT').textContent = t; }, 500);
  if (!audio) $('clAudio').innerHTML = '<button type="button" id="clResume">🔊 tap for call audio</button>';
  open('call');
}
P.addEventListener('click', async (e) => {
  if (e.target.id !== 'clResume') return;
  $('clAudio').textContent = '';
  try { await startAudio(); } catch (err) { $('clAudio').textContent = 'audio failed: ' + err.message; }
});
function callEnded() {
  clearInterval(timerT); timerT = null;
  stopAudio();
  $('phInter').hidden = true; $('clNudge').hidden = true;
  if (callRec) { callRec.dur = Date.now() - callT0; recents.unshift(callRec); }
  notify({ app: 'phone', icon: '☏', iconCls: 'call', title: 'Call ended · τέλος κλήσης', body: `${st.caller_id} · ${mmss(Date.now() - callT0)}`,
    sub: 'Lemon wiped the call audio and transcript from memory.' });
  callRec = null; banner = null;
  if (app === 'call') open('home'); else pill();
}
function renderCall() {
  $('clNum').textContent = st.caller_id || '';
  $('clContact').textContent = st.contact || 'unknown · άγνωστος';
  $('clAv').textContent = st.contact ? 'BoC' : '?';
  const fy = $('clFy');
  if (banner) {
    fy.className = 'cl-fy ' + banner.kind;
    fy.innerHTML = `<span class="fy-dot"></span><span><span class="el">${esc(banner.el)}</span><span class="en">${esc(banner.en)}</span>` +
      `<span class="sub">${banner.kind === 'verified' ? `agent: ${esc(banner.agent)} · ` : ''}checked with the bank's own call registry, not the caller ID</span></span>`;
  } else {
    fy.className = 'cl-fy checking';
    fy.innerHTML = '<span class="fy-dot"></span><span><b>Lemon</b> is checking this call with the bank…</span>';
  }
}
function setBanner(b) {
  if (!b || !inCall()) return;
  const fresh = !banner || banner.kind !== b.kind;
  banner = b;
  if (callRec) callRec.verdict = b.kind;
  renderCall(); renderHome();
  if (app === 'fylax') renderFylax();
  if (!fresh) return;
  const ok = b.kind === 'verified';
  ping(ok ? 'ok' : 'bad');
  alert_(ok ? 'ok' : 'bad', b.en, b.el);
  if (app !== 'call') notify({ app: 'call', kind: ok ? 'ok' : 'bad', title: 'Lemon', body: b.el, sub: b.en });
}
function onConsent(m) {
  beep();
  $('clConsent').innerHTML = `${LEMON} ${esc(m.text.el)} · ${esc(m.text.en)}`;
  notify({ app: 'fylax', title: 'Lemon', body: m.text.el, sub: m.text.en });
  send({ op: 'consent_ack' });
}
function onNudge(m) {
  const el = $('clNudge');
  el.innerHTML = `${esc(m.el)}<span class="en">${esc(m.en)}</span>`; el.hidden = false;
  ping('warn');
  alert_('warn', m.en, m.el);
  if (app !== 'call') notify({ app: 'call', kind: 'warn', title: 'Lemon · careful', body: m.el, sub: m.en });
}
function onInter(m) {
  const el = $('phInter');
  el.querySelector('.in-el').textContent = m.title.el; el.querySelector('.in-en').textContent = m.title.en;
  $('inNudge').innerHTML = `${esc(m.nudge.el)}<span class="en">${esc(m.nudge.en)}</span>`;
  $('inReasons').innerHTML = m.reasons.map((r) => `<li>${esc(r.el)}<span class="en">${esc(r.en)}</span></li>`).join('');
  el.hidden = false;
  const nudge = $('clNudge'); nudge.innerHTML = `${esc(m.nudge.el)}<span class="en">${esc(m.nudge.en)}</span>`; nudge.hidden = false;
  if (callRec) callRec.tier = m.tier;
  ping('bad');
  alert_('bad', `${m.title.en} (${m.tier})`, m.nudge.en);
}
$('inOk').onclick = () => { $('phInter').hidden = true; };
$('inHang').onclick = () => { $('phInter').hidden = true; send({ op: 'hangup' }); };

// ------------------------------------------------------------------ home + recents
function renderHome() {
  const w = P.querySelector('.hm-widget');
  w.classList.remove('bad', 'ok2');
  let txt = 'no call · nothing to check';
  if (st.state === 'ringing') txt = `incoming call from ${st.caller_id}…`;
  if (inCall()) {
    txt = banner ? `on a call · ${banner.en}` : 'on a call · checking…';
    if (banner) w.classList.add(banner.kind === 'verified' ? 'ok2' : 'bad');
  }
  $('hmFy').textContent = txt;
  $('icRemote').hidden = !device.remote_app;
  $('sbShare').hidden = !device.screen_share;
}
function renderRecents() {
  $('recents').innerHTML = recents.length ? recents.map((r, i) => {
    const v = r.missed || r.declined ? '' : r.verdict === 'verified' ? '<span class="ok">✓ Lemon: the bank was calling</span>'
      : r.verdict === 'not_calling' ? '<span class="bad">⚠ Lemon: NOT the bank (caller ID faked)</span>' : '';
    return `<button type="button" class="rc${r.missed ? ' missed' : ''}" data-i="${i}"><span class="ri">${r.missed ? '↙' : r.declined ? '✕' : '☏'}</span>
      <span class="rn">${esc(r.num)}</span><span class="rt">${esc(r.t)}<br>${r.missed ? 'missed' : r.declined ? 'declined' : mmss(r.dur)}</span>
      <span class="rs">${esc(r.contact || 'unknown')}${v ? ' · ' + v : ''}</span>
      <span class="rv ${r.verdict === 'not_calling' ? 'bad' : 'ok'}">${r.missed || r.declined ? 'Not answered. If it was "the bank", Lemon can tell you whether the bank really called: ask in the Lemon app.'
        : `highest warning on this call: ${esc(r.tier || 'T0')} (${LEVEL[r.tier || 'T0'][0]}). Audio and transcript were wiped at hang-up.`}</span></button>`;
  }).join('') : `<div class="empty">No calls yet.<br>Open <b>${esc(location.host)}/call</b> on another phone and call this one.</div>`;
  $('recents').querySelectorAll('.rc').forEach((b) => b.onclick = () => b.classList.toggle('open'));
}

// ------------------------------------------------------------------ Lemon app
function renderFylax() {
  const now = $('fyNow');
  const lvlBar = (t) => { const n = Number(t[1]); return `<div class="lvl">${[0, 1, 2, 3, 4].map((k) => `<i class="${k <= n ? 'on t' + n : ''}"></i>`).join('')}</div>` +
    `<div class="fen">warning level now: <b class="t${n}">${t}</b> · ${LEVEL[t][0]} · ${LEVEL[t][1]}</div>`; };
  if (inCall()) {
    now.className = 'fy-now ' + (banner?.kind || '');
    now.innerHTML = `<div class="fk">on a call now · σε κλήση</div><div class="fn">${esc(st.caller_id)} <span>${esc(st.contact || 'unknown')}</span></div>` +
      (banner ? `<div class="fv">${esc(banner.el)}</div><div class="fen">${esc(banner.en)}</div>` : '<div class="fv">checking with the bank…</div>') + lvlBar(riskTier);
  } else if (st.state === 'ringing') {
    now.className = 'fy-now';
    now.innerHTML = `<div class="fk">incoming call</div><div class="fn">${esc(st.caller_id)} <span>${esc(st.contact || '')}</span></div><div class="fen">Answer: Lemon checks with the bank whether it is really calling.</div>`;
  } else {
    now.className = 'fy-now';
    now.innerHTML = `<div class="fk">no call right now · καμία κλήση</div><div class="fen">Lemon checks every call that claims to be the bank, and every payment you make during a call.</div>`;
  }
  $('fyAlerts').innerHTML = alerts.length ? alerts.map((a) => `<button type="button" class="al ${a.kind}"><span class="ad"></span><span>${esc(a.title)}</span><span class="at">${esc(a.t)}</span><span class="ax">${esc(a.sub || '')}</span></button>`).join('')
    : '<div class="empty">No alerts. Lemon stays quiet unless something looks wrong.</div>';
  $('fyAlerts').querySelectorAll('.al').forEach((b) => b.onclick = () => b.classList.toggle('open'));
  const tc = cust.trusted;
  $('fyTrusted').innerHTML = tc ? `trusted contact: <b>${esc(tc.name)}</b> (${esc(tc.relation)}). Told if a payment is held.` : '';
}
$('fyAsk').onclick = () => {
  $('fyAskRes').hidden = false; $('fyAskRes').className = 'fy-askres'; $('fyAskRes').textContent = 'asking the bank…';
  send({ op: 'registry_check' });
};
function onRegistry(m) {
  const r = m.registry, el = $('fyAskRes');
  el.hidden = false; el.className = 'fy-askres ' + (r.boc_calling ? 'yes' : 'no');
  el.innerHTML = r.boc_calling
    ? `<b>✓ ${esc(m.text.el)}</b><span class="en">${esc(m.text.en)} · agent ${esc(r.agent)}</span>`
    : `<b>✗ ${esc(m.text.el)}</b><span class="en">${esc(m.text.en)}. If someone says they are the bank, hang up and use the call-back below.</span>`;
  ping(r.boc_calling ? 'ok' : 'bad');
}
$('fyCb').onclick = () => {
  send({ op: 'callback' });
  $('fyCb').classList.add('done'); $('fyCb').innerHTML = '✓ call-back requested<small>the bank calls you inside the app</small>';
  alert_('ok', 'In-app call-back requested', 'A bank agent calls you back inside the app (demo: agent queue mock).');
};
$('fyFreeze').onclick = () => freezeCard(true);

// ------------------------------------------------------------------ Messages
const BASE_THREADS = [
  { id: 'eleni', from: 'Eleni (κόρη)', av: 'E', unread: false, msgs: [{ in: true, text: 'Μπαμπά, θα περάσω την Κυριακή για καφέ ☕', t: 'yesterday' }, { in: false, text: 'Τέλεια! Σε περιμένω 🙂', t: 'yesterday' }] },
  { id: 'cyta', from: 'CYTA', av: 'C', unread: false, msgs: [{ in: true, text: 'Your November bill is €44.80, due 15/12. Pay it in your banking app.', t: 'Thu' }] },
];
const SCAM = { id: 'scam', from: 'BOC-Info', av: '!', scam: true, unread: true, msgs: [{ in: true, t: '', link: 'boc-secure-verify.example/a7',
  text: 'Τράπεζα Κύπρου: εντοπίσαμε ύποπτη συναλλαγή. Επιβεβαιώστε τα στοιχεία σας εδώ: ' }] };
let threadOpen = null;
const threads = () => (device.boc_sms_link ? [SCAM] : []).concat(BASE_THREADS);
function msgView(id) {
  threadOpen = id;
  const t = threads().find((x) => x.id === id);
  $('msgList').hidden = !!t; $('msgThread').hidden = !t;
  $('msgTitle').textContent = t ? t.from : 'Messages';
  if (!t) {
    $('msgList').innerHTML = threads().map((x) => `<button type="button" class="mt${x.scam ? ' scam' : ''}${x.unread ? ' unread' : ''}" data-t="${x.id}"><span class="ma">${esc(x.av)}</span>
      <span class="mn">${esc(x.from)}</span><span class="mtm">${esc(x.msgs.at(-1).t || 'now')}</span><span class="mp">${esc(x.msgs.at(-1).text)}${x.msgs.at(-1).link ? esc(x.msgs.at(-1).link) : ''}</span></button>`).join('');
    $('msgList').querySelectorAll('.mt').forEach((b) => b.onclick = () => msgView(b.dataset.t));
    return;
  }
  t.unread = false; badges();
  $('msgThread').innerHTML = (t.scam ? `<div class="fy-warn">${LEMON} <b>Lemon</b>: Η Τράπεζα Κύπρου δεν στέλνει ποτέ SMS με συνδέσμους.<span class="en">Bank of Cyprus never sends SMS messages with links. Don't tap it.</span></div>` : '') +
    t.msgs.map((m) => `${m.t ? `<div class="bub-t">${esc(m.t)}</div>` : ''}<div class="bub ${m.in ? 'in' : 'out'}">${esc(m.text)}${m.link ? `<button type="button" class="lnk">${esc(m.link)}</button>` : ''}</div>`).join('') +
    (t.scam ? `<button type="button" class="bk-btn red" id="scamDel">delete and report · διαγραφή</button>` : '');
  $('msgThread').querySelector('.lnk')?.addEventListener('click', () => sheet(
    `<h3>${LEMON} Lemon kept this link closed</h3><p>It is not a Bank of Cyprus address. In this demo the link goes nowhere.</p>
     <p class="dim">A "bank" SMS with a link on the phone is one of Lemon's risk signals during a call (simulated: the toggle on the dashboard).</p>`,
    [['delete and report the message', 'red', deleteScam]]));
  $('scamDel')?.addEventListener('click', deleteScam);
}
function deleteScam() {
  window.dispatchEvent(new CustomEvent('fylax:dash', { detail: { op: 'device', key: 'boc_sms_link', on: false } }));
  device = { ...device, boc_sms_link: false };
  msgView(null);
  notify({ app: 'fylax', kind: 'ok', title: 'Lemon', body: 'Message deleted and reported.', sub: 'Διαγράφηκε και αναφέρθηκε.' });
}
$('msgBack').onclick = () => { if (threadOpen) msgView(null); else open('home'); };

// device signals come from the dashboard (simulated toggles there); the phone shows them
window.addEventListener('fylax:device', (e) => {
  const d = e.detail || {}, prev = device;
  device = { ...d };
  if (d.boc_sms_link && !prev.boc_sms_link) {
    SCAM.unread = true; SCAM.msgs[0].t = hhmm();
    notify({ app: 'messages', icon: '✉', iconCls: 'msg', title: 'BOC-Info', body: SCAM.msgs[0].text + SCAM.msgs[0].link });
  }
  if (d.remote_app && !prev.remote_app) notify({ kind: 'bad', title: 'RemoteDesk installed', body: 'A remote-access app is on this phone (simulated).', sub: 'Someone could see and control your screen.' });
  badges(); renderHome();
  if (app === 'messages') msgView(threads().some((t) => t.id === threadOpen) ? threadOpen : null);
});
window.addEventListener('fylax:risk', (e) => {
  riskTier = e.detail?.tier || 'T0';
  P.dataset.tier = (inCall() || current) ? riskTier : 'T0';
  if (callRec && Number(riskTier[1]) > Number((callRec.tier || 'T0')[1])) callRec.tier = riskTier;
  if (app === 'fylax') renderFylax();
});
const setDevice = (key, on) => window.dispatchEvent(new CustomEvent('fylax:dash', { detail: { op: 'device', key, on } }));
$('icRemote').onclick = () => sheet(`<h3>RemoteDesk <span class="tag-demo">simulated</span></h3><p>A remote-access app. Whoever is connected can see and control this phone, including your bank app.</p>
  <p class="dim">Lemon treats it as a strong risk signal during a call. No bank ever asks you to install one.</p>`, [['uninstall RemoteDesk', 'red', () => setDevice('remote_app', false)]]);
$('sbShare').onclick = () => sheet(`<h3>Your screen is being shared <span class="tag-demo">simulated</span></h3><p>Someone can see everything on this phone, including codes and your bank app.</p>`,
  [['stop sharing', 'red', () => setDevice('screen_share', false)]]);

// ------------------------------------------------------------------ Bank of Cyprus (demo bank app)
function bankView(v) {
  P.querySelectorAll('.bk-view').forEach((x) => x.classList.toggle('on', x.dataset.v === v));
  P.querySelectorAll('.bk-tabs button').forEach((x) => x.classList.toggle('on', x.dataset.bv === v));
  if (v === 'pay' && !current) payHome();
  if (v === 'card') renderCard();
}
P.querySelectorAll('[data-bv]').forEach((b) => b.onclick = () => { bankView(b.dataset.bv); if (b.dataset.bv === 'pay') payHome(); });   // a tap on "pay" always starts a new payment
function touchedApp() { if (inCall()) send({ op: 'opened_app' }); }
P.querySelector('.app.bank').addEventListener('pointerdown', touchedApp);
$('bkRefresh').onclick = () => loadAccount(true);

async function loadAccount(force) {
  if (!force && acct && Date.now() - acctAt < 30000) return renderAccount();
  try {
    const r = await fetch('/api/account'); if (!r.ok) return;
    acct = await r.json(); acctAt = Date.now();
  } catch { return; }
  renderAccount();
}
function renderAccount() {
  if (!acct) return;
  $('bkFirst').textContent = acct.name.split(' ')[0];
  $('bkIban').textContent = acct.iban;
  $('bkBal').textContent = acct.balance == null ? '—' : eur(acct.balance);
  const src = acct.balance_source || '';
  const real = src === 'real' || src.startsWith('cache');
  $('bkSrc').innerHTML = `available balance · ${real ? '<span class="real">BoC sandbox (real API)</span>' : '<span class="mock">MOCK value</span>'}${src.includes('refused') ? ' · BoC refused, fallback' : ''}`;
  $('bkTx').innerHTML = acct.transactions.map((t) => {
    const d = new Date(t.ts);
    return `<button type="button" class="tx"><span>${esc(t.label)}<br><span class="td">${d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })}</span></span><span class="ta">−${eur(t.amount)}</span>
      <span class="tm">${d.toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })} · ${t.source === 'fylax' ? 'paid in the Bank of Cyprus app · checked by Lemon' : 'demo history (synthetic)'}</span></button>`;
  }).join('');
  $('bkTx').querySelectorAll('.tx').forEach((b) => b.onclick = () => b.classList.toggle('open'));
  renderCard();
}
function renderCard() {
  const frozen = !!acct?.card_frozen;
  $('bkCard').classList.toggle('frozen', frozen);
  if (cust.name) $('bcName').textContent = cust.name.toUpperCase();
  $('bkCardSt').innerHTML = frozen ? '<span class="bad">❄ card frozen</span> · no card payments or withdrawals' : '<span class="ok">● card active</span>';
  $('bkFreeze').textContent = frozen ? 'unfreeze card · ξεπάγωμα' : '❄ freeze card · πάγωμα';
  $('bkFreeze').className = 'bk-btn' + (frozen ? '' : ' red');
}
async function freezeCard(on) {
  const r = await (await fetch(on ? '/api/card/freeze' : '/api/card/unfreeze', { method: 'POST' })).json();
  if (acct) acct.card_frozen = r.status === 'FROZEN'; else await loadAccount(true);
  renderCard();
  alert_(on ? 'ok' : 'warn', on ? `Card ${r.cardId} frozen` : `Card ${r.cardId} active again`, on ? 'Η κάρτα πάγωσε. No card payments until you unfreeze it.' : 'Η κάρτα ενεργοποιήθηκε.');
  notify({ app: 'bank', icon: 'bank', kind: on ? 'ok' : '', title: on ? 'Card frozen · η κάρτα πάγωσε' : 'Card active · ενεργή', body: `card ${r.cardId} (mock)` });
  return r;
}
$('bkFreeze').onclick = () => freezeCard(!acct?.card_frozen);

async function loadPayees() {
  const r = await fetch('/api/payees'); if (!r.ok) return;
  const d = await r.json(); payees = d.payees; demo = d.demo; cust = d.customer;
  $('bkPayees').innerHTML = payees.map((p) => `<button class="py" data-id="${p.id}" type="button"><span class="pa">${esc(p.name.split(' ').map((w) => w[0]).join('').slice(0, 2))}</span>
    <span>${esc(p.label)}<br><span class="pn">${esc(p.name)}</span></span><span class="pi">${esc(p.iban.slice(0, 9))}…</span></button>`).join('');
  $('bkPayees').querySelectorAll('.py').forEach((b) => b.onclick = () => openForm(payees.find((x) => x.id === b.dataset.id)));
  $('fDemo').innerHTML = `demo shortcuts: <button type="button" data-k="safe_account">"safe account" · ${esc(demo.safe_account.name)}</button><button type="button" data-k="mule">"other account" · ${esc(demo.mule.iban.slice(0, 4))}…</button>`;
  $('fDemo').querySelectorAll('button').forEach((s) => s.onclick = () => { const x = demo[s.dataset.k]; $('fName').value = x.name; $('fIban').value = x.iban; $('fAmount').focus(); });
  net(); renderFylax();
}
function payHome() {
  current = null; clearInterval(coolT);
  $('bkPayHome').hidden = false; $('bkForm').hidden = true; $('bkResult').hidden = true;
  P.dataset.tier = inCall() ? riskTier : 'T0';
}
function openForm(p) {
  touchedApp();
  $('bkPayHome').hidden = true; $('bkResult').hidden = true; $('bkForm').hidden = false; $('fErr').textContent = '';
  $('fName').value = p?.name || ''; $('fIban').value = p?.iban || ''; $('fAmount').value = ''; $('fRef').value = p ? p.label.split(' /')[0] : '';
  (p ? $('fAmount') : $('fName')).focus();
}
$('bkNew').onclick = () => openForm(null);
$('fBack').onclick = payHome;
$('bkForm').onsubmit = async (e) => {
  e.preventDefault();
  $('fErr').textContent = 'checking… · έλεγχος…';
  const body = { name: $('fName').value, iban: $('fIban').value, amount: $('fAmount').value, details: $('fRef').value };
  let d;
  try { d = await (await fetch('/api/pay/check', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json(); }
  catch (err) { $('fErr').textContent = 'network error: ' + err.message; return; }
  if (d.error) { $('fErr').textContent = `${d.el || ''} · ${d.en || d.error}`; return; }
  $('fErr').textContent = '';
  render(d);
};

const reasonsHtml = (rs) => `<ul class="rs">${(rs || []).slice(0, 4).map((r) => `<li>${esc(r.el)}<span class="en">${esc(r.en)}</span></li>`).join('')}</ul>`;
function head(d, title) {
  const p = d.payment;
  return `<div class="rh">${eur(p.amount)} → ${esc(p.name)} · ${esc(p.iban)}</div><h3><span class="tierb">${d.tier}</span>${title}</h3>` +
    (d.not_calling ? '<div class="bnr"><b>Η Τράπεζα Κύπρου ΔΕΝ σας καλεί αυτή τη στιγμή</b>Bank of Cyprus is NOT calling you right now</div>' : '') +
    (p.vop ? `<div class="rh">name check · έλεγχος ονόματος: <b class="${p.vop.result === 'MATCH' ? 'ok' : 'warn'}">${esc(p.vop.result)}</b> ${esc(p.vop.description)}</div>` : '');
}
function render(d) {
  current = d;
  const el = $('bkResult');
  $('bkForm').hidden = true; $('bkPayHome').hidden = true; el.hidden = false;
  el.className = 'bk-result ' + d.tier.toLowerCase();
  P.dataset.tier = d.tier;
  const m = d.msg || {};
  const cancel = '<button class="bk-btn" id="rCancel" type="button">cancel · ακύρωση</button>';
  if (d.action === 'proceed' || d.action === 'nudge') {
    el.innerHTML = head(d, d.action === 'proceed' ? 'OK' : 'Careful · Προσοχή') + `<p>${esc(m.el)}<br><span class="en">${esc(m.en)}</span></p>` +
      (d.action === 'nudge' ? reasonsHtml(d.reasons) : '') + `<div class="btns"><button class="bk-btn pri" id="rGo" type="button">continue to bank approval</button>${cancel}</div>`;
  } else if (d.action === 'questions') {
    el.innerHTML = head(d, esc(d.cooling.en)) + `<p>${esc(m.el)}<br><span class="en">${esc(m.en)}</span></p>` + reasonsHtml(d.reasons) +
      d.questions.map((q) => `<div class="q" data-q="${q.id}">${esc(q.el)}<div class="en">${esc(q.en)}</div><div class="yn"><button type="button" class="yes" data-v="1">yes · ναι</button><button type="button" data-v="0">no · όχι</button></div></div>`).join('') +
      `<div class="count" id="count">${d.cooling_off_s}</div><div class="count-l">${esc(d.cooling.el)}</div>` +
      `<div class="btns"><button class="bk-btn pri" id="rGo" type="button" disabled>continue</button>${cancel}</div>`;
    const answers = {};
    let left = d.cooling_off_s;
    const gate = () => { const g = $('rGo'); if (g) g.disabled = left > 0 || Object.keys(answers).length < d.questions.length; };
    el.querySelectorAll('.q').forEach((q) => q.querySelectorAll('button').forEach((b) => b.onclick = () => {
      answers[q.dataset.q] = b.dataset.v === '1';
      q.querySelectorAll('button').forEach((x) => x.classList.toggle('sel', x === b)); gate();
    }));
    clearInterval(coolT);
    coolT = setInterval(() => { left--; const c = $('count'); if (c) c.textContent = Math.max(0, left); if (left <= 0) { clearInterval(coolT); if (c) c.textContent = '✓'; } gate(); }, 1000);
    current.answers = answers;
  } else if (d.action === 'hold') {
    el.innerHTML = head(d, 'Payment on hold · Σε αναμονή') + `<p>${esc(m.el)}<br><span class="en">${esc(m.en)}</span></p>` + reasonsHtml(d.reasons) +
      '<p class="en">The bank has the payment but will not send it until an agent calls you back inside the app.</p>' +
      '<div class="btns"><button class="bk-btn pri" id="rCb" type="button">☏ in-app call-back from the bank</button><button class="bk-btn red" id="rCancel" type="button">cancel payment</button></div>';
    $('rCb').onclick = () => { send({ op: 'callback' }); $('rCb').disabled = true; $('rCb').textContent = 'call-back requested ✓'; };
    alert_('bad', `Payment of ${eur(d.payment.amount)} on hold (T3)`, m.en);
  } else if (d.action === 'block') {
    el.innerHTML = head(d, 'Blocked · Μπλοκαρίστηκε') + `<p><b>${esc(m.el)}</b><br><span class="en">${esc(m.en)}</span></p>` + reasonsHtml(d.reasons) +
      '<div class="btns"><button class="bk-btn red" id="rFreeze" type="button">❄ freeze my card · πάγωμα κάρτας</button><button class="bk-btn" id="rHang" type="button">hang up · κλείστε</button></div><div id="frz" class="rh"></div>';
    $('rFreeze').onclick = async () => { const r = await freezeCard(true); $('frz').innerHTML = `<span class="ok">✓ card ${esc(r.cardId)} frozen · η κάρτα πάγωσε</span>`; $('rFreeze').disabled = true; };
    $('rHang').onclick = () => send({ op: 'hangup' });
    alert_('bad', `Payment of ${eur(d.payment.amount)} blocked (T4)`, m.en);
  } else {
    el.innerHTML = `<p class="bad">${esc(m.en || 'error')}</p><div class="btns"><button class="bk-btn" id="rHome" type="button">back</button></div>`;
  }
  $('rCancel')?.addEventListener('click', async () => { await fetch(`/api/pay/${d.payment.id}/cancel`, { method: 'POST' }); });
  $('rGo')?.addEventListener('click', () => go(d));
  $('rHome')?.addEventListener('click', payHome);
}
async function go(d) {
  const w = window.open('about:blank', 'fylax-sca', 'popup=yes,width=430,height=820');   // inside the tap, so it isn't blocked
  const x = await (await fetch(`/api/pay/${d.payment.id}/confirm`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ answers: d.answers || null }) })).json();
  if (x.action === 'sca') { if (w) w.location = x.url; showSca(x); return; }
  w?.close();
  if (x.tier) return render(x);
  $('bkResult').insertAdjacentHTML('beforeend', `<p class="bad">${esc(x.error)}${x.left ? ` (${x.left}s)` : ''}</p>`);
}
function showSca(x) {
  const el = $('bkResult');
  el.className = 'bk-result t0';
  el.innerHTML = `<div class="rh">${eur(x.payment.amount)} → ${esc(x.payment.name)}</div><h3>Approve with the bank · Εγκρίνετε</h3>
    <p class="en">The bank's approval page opened in a small window (sandbox login 999999 / 112233). This screen updates when it's done.</p>
    <div class="btns"><a class="bk-btn pri" href="${esc(x.url)}" target="fylax-sca" rel="noopener">open the approval page</a><button class="bk-btn" id="rHome" type="button">back to payees</button></div>`;
  $('rHome').onclick = payHome;
}
function onPaymentUpdate(m) {
  const p = m.payment, el = $('bkResult');
  if (!['released', 'completed', 'cancelled'].includes(m.update)) return;
  if (app !== 'bank') open('bank');
  bankView('pay'); $('bkPayHome').hidden = true; $('bkForm').hidden = true; el.hidden = false;
  if (m.update === 'released') {
    showSca(m);
    el.insertAdjacentHTML('afterbegin', '<p class="ok">✓ A bank agent called you back and released the hold.</p>');
    notify({ app: 'bank', icon: 'bank', kind: 'ok', title: 'Bank of Cyprus', body: 'Hold released after the call-back.', sub: 'Approve the payment with the bank.' });
    return;
  }
  if (m.update === 'completed') {
    el.className = 'bk-result t0';
    el.innerHTML = `<h3>✓ Paid · Πληρώθηκε</h3><p>${eur(p.amount)} → ${esc(p.name)}<br><span class="en">bank ref ${esc(p.ref)} · status CPLT</span></p><div class="btns"><button class="bk-btn" id="rHome" type="button">done</button></div>`;
    $('rHome').onclick = payHome;
    notify({ app: 'bank', icon: 'bank', kind: 'ok', title: 'Bank of Cyprus', body: `Paid ${eur(p.amount)} → ${p.name}`, sub: `ref ${p.ref}` });
    loadAccount(true);
  }
  if (m.update === 'cancelled') {
    el.className = 'bk-result t0';
    el.innerHTML = `<h3>Payment cancelled · Ακυρώθηκε</h3><p>The money never left your account.<br><span class="en">Τα χρήματα δεν έφυγαν από τον λογαριασμό σας.</span></p><div class="btns"><button class="bk-btn" id="rHome" type="button">done</button></div>`;
    $('rHome').onclick = payHome;
    alert_('ok', `Payment of ${eur(p.amount)} cancelled`, 'The money never left your account.');
  }
}

// ------------------------------------------------------------------ clock + start
function tick() {
  const d = new Date();
  $('sbTime').textContent = hhmm(d); $('hmTime').textContent = hhmm(d);
  $('hmDate').textContent = d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
}
setInterval(tick, 5000); tick();
$('hmUrl').textContent = location.host + '/call';
renderHome(); renderFylax(); net();

window.FylaxPhone = {
  start() {   // live.js calls this (not on the phone landing screen, so a visitor's phone never takes the slot)
    if (started) return; started = true;
    connect(); loadPayees(); loadAccount(true);
  },
};
