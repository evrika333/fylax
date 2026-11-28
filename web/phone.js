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
  callRec = null; banner = null; lem.held = false;
  const k = $('phLemon').dataset.kind;
  if (k === 'hold') { closeLemon(); report('hold', 'done', 'call ended'); }
  if (k === 'voice') { voiceRun++; stopListen(); try { speechSynthesis.cancel(); } catch { /* none */ } closeLemon(); report('voice', 'done', 'call ended during the check'); }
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
  if (lem.level > 1 || lem.locked) { txt = `level ${lem.level} of 7 · ${LVC[lem.level]?.name || ''}${lem.locked ? ' · 🔒 money locked' : ''}`; w.classList.add('bad'); }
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
  const lvlBar = () => { const L = LVC[lem.level] || {}; return `<div class="lvl l7">${[1, 2, 3, 4, 5, 6, 7].map((k) => `<i style="--c:${LVC[k]?.color}" class="${k <= lem.level ? 'on' : ''}"></i>`).join('')}</div>` +
    `<div class="fen">Lemon level now: <b style="color:${L.color}">${lem.level} of 7 · ${esc(L.name || '')}</b> · ${esc(L.el || '')}</div>`; };
  if (inCall()) {
    now.className = 'fy-now ' + (banner?.kind || '');
    now.innerHTML = `<div class="fk">on a call now · σε κλήση</div><div class="fn">${esc(st.caller_id)} <span>${esc(st.contact || 'unknown')}</span></div>` +
      (banner ? `<div class="fv">${esc(banner.el)}</div><div class="fen">${esc(banner.en)}</div>` : '<div class="fv">checking with the bank…</div>') + lvlBar();
  } else if (st.state === 'ringing') {
    now.className = 'fy-now';
    now.innerHTML = `<div class="fk">incoming call</div><div class="fn">${esc(st.caller_id)} <span>${esc(st.contact || '')}</span></div><div class="fen">Answer: Lemon checks with the bank whether it is really calling.</div>`;
  } else {
    now.className = 'fy-now';
    now.innerHTML = `<div class="fk">${lem.level > 1 ? 'Lemon noticed something · προσοχή' : 'no call right now · καμία κλήση'}</div><div class="fen">Lemon checks every call that claims to be the bank, and every payment you make during a call.</div>` + (lem.level > 1 ? lvlBar() : '');
  }
  // how Lemon steps in, level by level (the same ladder as the dashboard's prevention row)
  $('fyLadder').innerHTML = '<div class="fl-h">how Lemon protects you · πώς σας προστατεύει</div><div class="fl-goal">Every scam changes how things normally go. Lemon watches for that, whatever the trick, and steps in level by level.</div>' + (LL.PREVENT || []).map((x) => {
    const st = x.id === 'guardian' && guardianInfo?.req ? { status: guardianInfo.req.status === 'pending' ? 'wait' : 'done' } : lem.st[x.id];
    const cur = lem.level >= x.from && lem.level <= x.to;
    return `<div class="fl${cur ? ' cur' : ''}${st ? ' s-' + st.status : ''}" style="--c:${LVC[x.to]?.color}"><span class="fl-l">${x.from === x.to ? x.from : x.from + '-' + x.to}</span>` +
      `<span><b>${esc(x.name)}</b><small>${esc(st?.note || x.s)}</small></span><span class="fl-s">${st?.status === 'wait' ? '● now' : st?.status === 'skip' ? 'skipped' : st && x.id !== 'badge' ? '✓' : cur ? '●' : ''}</span></div>`;
  }).join('');
  const ow = lem.owner, oc = ow >= 75 ? '#2f9e5c' : ow >= (LL.OWNER_LOCK || 40) ? '#e09b00' : '#e5533d';
  $('fyOwner').innerHTML = `<div class="fo-h"><span>is it you? · owner match</span><b style="color:${oc}">${ow}%</b></div><div class="fo-bar"><i style="width:${ow}%;background:${oc}"></i></div>` +
    `<div class="fo-s">${ow >= 75 ? 'Typing rhythm, grip, app use and place look like you.' : ow >= (LL.OWNER_LOCK || 40) ? 'Some of how this phone is used doesn\'t look like you.' : 'This is not how you use your phone. Money actions are locked.'} <span class="dim">Computed on the phone; only the score leaves it.</span></div>`;
  $('fyAlerts').innerHTML = alerts.length ? alerts.map((a) => `<button type="button" class="al ${a.kind}"><span class="ad"></span><span>${esc(a.title)}</span><span class="at">${esc(a.t)}</span><span class="ax">${esc(a.sub || '')}</span></button>`).join('')
    : '<div class="empty">No alerts. Lemon stays quiet unless something looks wrong.</div>';
  $('fyAlerts').querySelectorAll('.al').forEach((b) => b.onclick = () => b.classList.toggle('open'));
  const g = guardianInfo?.guardian || (cust.trusted ? { name: cust.trusted.name, relation: cust.trusted.relation } : null);
  $('fyGuard').innerHTML = g ? `<span class="gd-av">${esc(first(g.name)[0] || '?')}</span><span><b>${esc(g.name)}</b> · ${esc(g.relation)}<small>At level 7, or if the phone isn't in your hands, Lemon asks ${esc(first(g.name))} to approve or block. ${guardianInfo?.online ? '<span class="ok">● her phone is connected</span>' : ''}</small></span><button type="button" id="gdEdit" class="pbtn-ph">change</button>` : '';
  $('gdEdit')?.addEventListener('click', guardianSheet);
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
  if (lem.locked) { $('fErr').textContent = `🔒 Locked by Lemon until ${first(gName())} answers · κλειδωμένο`; ping('bad'); return; }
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

// ------------------------------------------------------------------ Lemon prevention ladder (levels 4-7)
// lemon.js (same page) computes the level from behaviour and sends 'lemon:level'. This phone acts on it:
//   1-3 a small Lemon badge · 4 a warning notification · 5 the caller is put on hold ·
//   6 a scripted AI voice check · 7 a request to the guardian (set up beforehand), money actions locked.
// Owner match below OWNER_LOCK (stolen phone) locks money actions and goes straight to the guardian.
// What it did is reported to the server (op 'prevent'), so every screen's prevention row follows.
const LL = window.LemonLevels || {};
const LVC = Object.fromEntries((LL.LEVELS || []).map((l) => [l.n, l]));
const PAT = Object.fromEntries((LL.PATTERNS || []).map((p) => [p.id, p]));
const lem = { level: 1, owner: 97, fired: new Set(), locked: false, held: false, st: {}, last: null };
let guardianInfo = null, voiceRun = 0, answerFn = null, rec = null;
const dash = (o) => window.dispatchEvent(new CustomEvent('fylax:dash', { detail: o }));
const first = (n) => String(n || '').split(' ')[0];
const gName = () => guardianInfo?.guardian?.name || cust.trusted?.name || 'your guardian';
const acting = () => started && online;   // only the screen that IS the customer phone runs the ladder
function report(step, status, note) { lem.st[step] = { status, note }; dash({ op: 'prevent', step, status, note }); if (app === 'fylax') renderFylax(); }
function holdCall(on) { lem.held = on; if (inCall()) dash({ op: 'hold', on }); }
// the behaviour patterns behind the current level, most serious first (labels only)
function reasonsFor(d, min = 1, n = 4) {
  return (d.seen || []).map((id) => PAT[id]).filter((p) => p && p.level >= min).sort((a, b) => b.level - a.level).slice(0, n);
}

window.addEventListener('lemon:level', (e) => {
  const d = e.detail; lem.last = d;
  const up = d.level > lem.level;
  const prevLevel = lem.level;
  lem.level = d.level; lem.owner = d.owner;
  renderBadge(); renderHome();
  if (app === 'fylax') renderFylax();
  if (d.replay || !acting()) return;
  if (d.owner < (LL.OWNER_LOCK || 40) && !lem.fired.has('owner')) return fireOwner(d);
  if (!up) return;
  if (d.level >= 4 && !lem.fired.has('warn')) fireWarn(d);
  if (d.level === 5 && !lem.fired.has('hold')) fireHold(d);
  if (d.level === 6 && !lem.fired.has('voice')) fireVoice(d);
  if (d.level === 7 && !lem.fired.has('guardian')) fireGuardian(d, prevLevel < 6 ? 'the money was heading to a scam account' : '');
});
window.addEventListener('lemon:reset', () => {
  voiceRun++; stopListen(); try { speechSynthesis.cancel(); } catch { /* none */ }
  Object.assign(lem, { level: 1, owner: 97, fired: new Set(), locked: false, held: false, st: {} });
  closeLemon(); renderBadge(); renderHome(); renderLock();
  $('phNotes').innerHTML = '';
  if (app === 'fylax') renderFylax();
});
window.addEventListener('lemon:guardian', (e) => {
  const m = e.detail;
  guardianInfo = m;
  if (app === 'fylax') renderFylax();
  if (m.replay || !acting() || !m.req) { renderGuardOverlay(); return; }
  if (['approve', 'block', 'call'].includes(m.status)) onGuardianAnswer(m);
  else renderGuardOverlay();
});

// ---- the badge (status bar) + lock
function renderBadge() {
  const b = $('lemBadge'), L = LVC[lem.level] || { color: '#2f9e5c', name: 'Calm' };
  b.style.setProperty('--c', L.color);
  b.querySelector('b').textContent = lem.locked ? '🔒' : lem.level;
  b.querySelector('span').textContent = lem.locked ? 'locked' : lem.level === 1 ? 'watching' : L.name;
  b.classList.toggle('hot', lem.level >= 4 || lem.locked);
  b.title = `Lemon · level ${lem.level} of 7 · ${L.name}` + (lem.locked ? ' · money actions locked' : '');
}
function renderLock() {
  let el = $('bkLock');
  if (!el) { el = document.createElement('div'); el.id = 'bkLock'; el.className = 'bk-lock'; $('bkPayHome').prepend(el); }
  el.hidden = !lem.locked;
  el.innerHTML = `🔒 <b>Locked by Lemon</b> until ${esc(first(gName()))} answers. Payments, new payees and limit changes are paused.<span class="en">Κλειδωμένο από το Lemon.</span>`;
}

// ---- overlay on the phone
function showLemon({ kind, level, icon, title, el = '', text = '', reasons = [], extra = '', buttons = [] }) {
  const box = $('phLemon');
  const L = LVC[level] || LVC[7] || { color: '#b71c1c' };
  box.className = 'ph-lemon k-' + kind; box.dataset.kind = kind;
  box.style.setProperty('--c', L.color);
  box.innerHTML = `<div class="pl-tag">${LEMON} lemon · level ${level} of 7</div><div class="pl-ic">${esc(icon)}</div>` +
    `<div class="pl-t">${esc(title)}</div>${el ? `<div class="pl-el">${esc(el)}</div>` : ''}${text ? `<div class="pl-p">${text}</div>` : ''}` +
    (reasons.length ? `<ul class="pl-r">${reasons.map((p) => `<li>${esc(p.label)}<span>${esc(p.hint)}</span></li>`).join('')}</ul>` : '') +
    extra + `<div class="pl-btns"></div>`;
  for (const [label, cls, fn, id] of buttons) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'bk-btn ' + (cls || ''); b.textContent = label; if (id) b.id = id;
    b.onclick = () => fn?.();
    box.querySelector('.pl-btns').appendChild(b);
  }
  box.hidden = false;
  P.classList.add('lemon-on');
}
function closeLemon() { $('phLemon').hidden = true; $('phLemon').dataset.kind = ''; P.classList.remove('lemon-on'); }

// ---- level 4: warning notification
function fireWarn(d) {
  lem.fired.add('warn');
  const top = reasonsFor(d, 4, 1)[0] || reasonsFor(d, 2, 1)[0];
  const what = top ? top.label : 'Something on this phone looks unusual';
  notify({ app: 'fylax', kind: 'warn', title: 'Lemon · warning', body: `${what}.`, sub: 'A real bank never rushes you or asks for secrecy. You can hang up. · Μπορείτε να κλείσετε.' });
  alert_('warn', `Level 4 warning: ${what}`, 'A real bank never rushes you or asks for secrecy.');
  ping('warn');
  report('warn', 'on', `warning shown: ${what.toLowerCase()}`);
}

// ---- level 5: put the caller on hold
function fireHold(d) {
  lem.fired.add('hold');
  const rs = reasonsFor(d, 5, 3), asked = rs.length ? rs.map((p) => p.label.toLowerCase()).join(', ') : 'access to your codes or your phone';
  if (d.callLive) {
    if (d.realCall) holdCall(true);
    report('hold', 'wait', 'caller put on hold');
    showLemon({ kind: 'hold', level: 5, icon: '❚❚', title: 'Lemon put the caller on hold', el: 'Η κλήση είναι σε αναμονή',
      text: `This call reached <b>access grab</b>: ${esc(asked)}.<br>Bank of Cyprus never asks for a code or for control of your phone. The caller can't hear you now.`,
      reasons: rs,
      buttons: [['hang up · κλείστε', 'red', () => { closeLemon(); if (inCall()) send({ op: 'hangup' }); report('hold', 'done', 'you hung up'); }],
        ['resume the call', 'ghost', () => { closeLemon(); holdCall(false); report('hold', 'done', 'call resumed by you'); }]] });
  } else {   // no call to cut: pause sign-ins and account changes, tell the customer (doesn't block the screen)
    report('hold', 'on', 'no call: sign-ins + account changes paused');
    notify({ app: 'fylax', kind: 'bad', title: 'Lemon · access paused', body: `${asked[0].toUpperCase() + asked.slice(1)}.`, sub: 'New sign-ins, password and limit changes are paused. · Παύση πρόσβασης.' });
  }
  ping('bad');
  alert_('bad', 'Level 5: ' + (d.callLive ? 'caller put on hold' : 'access paused'), asked);
}

// ---- level 6: scripted AI voice check (browser speech; English)
let voices = [];
try { voices = speechSynthesis.getVoices(); speechSynthesis.onvoiceschanged = () => { voices = speechSynthesis.getVoices(); }; } catch { /* no speech */ }
function say(text, my) {
  const cap = $('vcCap'); if (cap) { cap.textContent = text; cap.classList.remove('in'); void cap.offsetWidth; cap.classList.add('in'); }
  $('phLemon').classList.add('speaking');
  return new Promise((res) => {
    let done = false;
    const end = () => { if (done) return; done = true; $('phLemon').classList.remove('speaking'); res(); };
    setTimeout(end, Math.max(2200, text.length * 85));   // speech may be blocked (no tap on this page yet) or have no voice
    try {
      if (!('speechSynthesis' in window) || my !== voiceRun) return;
      const u = new SpeechSynthesisUtterance(text);
      const v = voices.find((x) => x.lang === 'en-GB' && /female|natural|google/i.test(x.name)) || voices.find((x) => x.lang === 'en-GB') || voices.find((x) => x.lang?.startsWith('en'));
      if (v) u.voice = v;
      u.lang = 'en-GB'; u.rate = 1.02; u.pitch = 1.05;
      u.onend = end; u.onerror = () => setTimeout(end, Math.min(2500, text.length * 45));
      speechSynthesis.cancel(); speechSynthesis.speak(u);
    } catch { /* captions only */ }
  });
}
const YES = /^(yes|yeah|yep|yup|sure|correct|right|ναι|they did|i do|he did|she did)\b/i, NO = /^(no|nope|nah|not|never|όχι|oxi|don't|didn't|i don't)\b/i;
function listen(done) {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  $('vcMic').textContent = SR ? '🎙 listening… say yes or no, or tap' : 'tap yes or no';
  if (!SR) return;
  try {
    rec = new SR(); rec.lang = 'en-GB'; rec.interimResults = true; rec.maxAlternatives = 3;
    rec.onresult = (e) => {
      const r = e.results[e.results.length - 1], t = r[0].transcript.trim();
      $('vcHeard').textContent = `you: “${t}”`;
      const v = YES.test(t) ? true : NO.test(t) ? false : null;
      if (v !== null) done(v);
    };
    rec.onerror = () => { $('vcMic').textContent = 'tap yes or no'; };
    rec.start();
  } catch { $('vcMic').textContent = 'tap yes or no'; }
}
function stopListen() { try { rec?.abort(); } catch { /* none */ } rec = null; }
function waitAnswer(ms, my) {
  return new Promise((res) => {
    const done = (v) => { if (answerFn !== done) return; clearTimeout(t); answerFn = null; stopListen(); vcButtons(false); res(my === voiceRun ? v : undefined); };
    const t = setTimeout(() => done(null), ms);
    answerFn = done; vcButtons(true); listen(done);
  });
}
function vcButtons(on) { ['vcYes', 'vcNo'].forEach((id) => { const b = $(id); if (b) b.disabled = !on; }); if (!on && $('vcMic')) $('vcMic').textContent = ''; }
function vcLog(who, text) { const l = $('vcLog'); if (l) l.insertAdjacentHTML('beforeend', `<div class="${who}"><b>${who === 'ai' ? 'Lemon' : 'you'}</b> ${esc(text)}</div>`); }
async function fireVoice(d) {
  lem.fired.add('voice');
  const my = ++voiceRun, V = LL.VOICE;
  const fill = (t) => t.replaceAll('{name}', first(cust.name || 'Andreas')).replaceAll('{guardian}', first(gName()));
  const aborted = () => my !== voiceRun;
  if (d.realCall && !lem.held) holdCall(true);
  report('voice', 'wait', 'AI voice check: talking to the customer');
  ping('bad');
  showLemon({ kind: 'voice', level: 6, icon: '∿', title: 'Lemon voice check', el: 'Φωνητικός έλεγχος · 30 δευτερόλεπτα',
    text: d.callLive ? 'Money is about to move during this call. Lemon put the caller on hold and talks to you first.' : 'Money is about to move. Lemon talks to you first.',
    extra: '<div class="vc"><div class="vc-orb"><i></i><i></i><i></i><i></i><i></i></div><div id="vcCap" class="vc-cap"></div><div id="vcMic" class="vc-mic"></div><div id="vcHeard" class="vc-heard"></div><div id="vcLog" class="vc-log"></div></div>',
    buttons: [['yes · ναι', 'pri', () => answerFn?.(true), 'vcYes'], ['no · όχι', '', () => answerFn?.(false), 'vcNo']] });
  vcButtons(false);
  await say(fill(V.intro), my); if (aborted()) return;
  let q = V.questions[0], outcome = 'none';
  while (q) {
    vcLog('ai', q.say);
    const sp = say(q.say, my);
    let v = await waitAnswer(V.answer_s * 1000, my);
    if (v === undefined || aborted()) return;
    if (v === null) { await sp; await say('Sorry, I didn\'t catch that. ' + q.say, my); if (aborted()) return; v = await waitAnswer(V.answer_s * 1000, my); if (v === undefined || aborted()) return; }
    try { speechSynthesis.cancel(); } catch { /* none */ }
    if (v === null) break;
    vcLog('me', v ? 'yes' : 'no');
    const nx = v ? q.yes : q.no;
    if (nx === 'scam' || nx === 'ok') { outcome = nx; break; }
    q = V.questions.find((x) => x.id === nx);
  }
  const box = $('phLemon');
  box.querySelector('.pl-btns').innerHTML = '';
  if (outcome === 'ok') {
    report('voice', 'done', 'AI check: customer says it is fine');
    await say(fill(V.ok), my); if (aborted()) return;
    if (lem.held) holdCall(false);
    closeLemon();
    return;
  }
  if (outcome === 'none') {
    report('voice', 'done', 'no answer: asking the guardian');
    await say(fill(V.none), my); if (aborted()) return;
    return fireGuardian(lem.last || d, 'no answer to the voice check');
  }
  report('voice', 'done', 'AI check: scam confirmed, told to hang up');
  box.classList.add('k-scam');
  box.querySelector('.pl-t').textContent = 'Lemon: this is a scam';
  box.querySelector('.pl-el') && (box.querySelector('.pl-el').textContent = 'Πρόκειται για απάτη. Κλείστε το τηλέφωνο.');
  const btns = box.querySelector('.pl-btns');
  const add = (label, cls, fn) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'bk-btn ' + cls; b.textContent = label; b.onclick = fn; btns.appendChild(b); };
  add('hang up · κλείστε', 'red', () => { closeLemon(); if (inCall()) send({ op: 'hangup' }); });
  add(`ask ${first(gName())} to check`, '', () => fireGuardian(lem.last || d, 'the voice check found a scam pattern'));
  add('continue anyway (not advised)', 'ghost', () => { closeLemon(); if (lem.held) holdCall(false); });
  ping('bad');
  await say(fill(V.scam), my);
}

// ---- level 7 (and owner mismatch): the guardian
function fireOwner(d) {
  lem.fired.add('owner'); lem.locked = true; renderBadge(); renderLock();
  report('owner', 'on', `owner match ${d.owner}%: not Andreas, money locked`);
  if (!lem.fired.has('voice')) { lem.fired.add('voice'); report('voice', 'skip', 'skipped: the person holding the phone is not Andreas'); }
  notify({ kind: 'bad', title: 'Lemon · this isn\'t Andreas', body: 'Payments are locked on this phone.', sub: `${first(gName())} has been asked to check.` });
  fireGuardian(d, `the person using the phone doesn't match Andreas (owner match ${d.owner}%)`, true);
}
function fireGuardian(d, why = '', owner = false) {
  lem.fired.add('guardian'); lem.locked = true; lem.ownerLock = owner || lem.ownerLock;
  voiceRun++; stopListen();
  renderBadge(); renderLock();
  const rs = reasonsFor(d, 4, 5);
  dash({ op: 'guardian_request', level: Math.max(7, d.level), why: why || `level ${d.level}: ${LVC[d.level]?.name || ''}`, reasons: rs.map((p) => p.label), amount: d.amount ?? undefined });
  alert_('bad', `Level 7: ${first(gName())} asked to check`, why || 'Money actions locked until your guardian answers.');
  ping('bad');
  renderGuardOverlay(rs, why);
}
function renderGuardOverlay(rs, why) {
  if (!lem.fired.has('guardian')) return;
  const box = $('phLemon');
  const kind = box.dataset.kind;
  if (kind && kind !== 'guardian' && !rs) return;        // a presence update: don't replace another overlay
  if (!rs && box.hidden) return;                           // minimised: stay minimised
  const req = guardianInfo?.req, pending = !req || req.status === 'pending';
  if (!pending) return;
  const g = guardianInfo?.guardian || { name: gName(), relation: '' };
  const nobody = guardianInfo && !guardianInfo.online;
  rs = (rs || reasonsFor(lem.last || {}, 4, 3)).slice(0, 3);
  showLemon({ kind: 'guardian', level: 7, icon: '♥',
    title: lem.ownerLock ? 'This doesn\'t look like Andreas' : `Lemon asked ${first(g.name)} to check`,
    el: lem.ownerLock ? 'Δεν μοιάζει με τον Ανδρέα · πληρωμές κλειδωμένες' : 'Ειδοποιήθηκε ο κηδεμόνας σας',
    text: (lem.ownerLock ? `Typing rhythm, grip and app use don't match. Lemon locked money actions, <b>even though the phone and the bank app are unlocked</b>, and asked ${esc(g.name)} (${esc(g.relation)}) to check.`
      : `Money actions are locked until <b>${esc(g.name)}</b> (${esc(g.relation || 'guardian')}) approves or blocks. She sees what Lemon noticed, never your call.`) +
      `<div class="pl-wait"><i></i><span>waiting for ${esc(first(g.name))}…${nobody ? '<small>no guardian screen open: open /guardian on another phone, or answer below (demo)</small>' : ''}</span></div>`,
    reasons: rs,
    buttons: [[`☏ call ${first(g.name)}`, '', () => notify({ icon: '☏', iconCls: 'call', title: `Calling ${g.name}…`, body: g.phone || '', sub: 'demo: no real call is made' })],
      ...(nobody ? [['demo: approve as guardian', 'ghost', () => dash({ op: 'guardian_answer', id: req?.id || '', verdict: 'approve' })],
        ['demo: block as guardian', 'ghost', () => dash({ op: 'guardian_answer', id: req?.id || '', verdict: 'block' })]] : []),
      ['minimise (stays locked)', 'ghost', () => closeLemon()]] });
}
function onGuardianAnswer(m) {
  const g = m.guardian, v = m.status, nm = first(g.name);
  if (v === 'approve') { lem.locked = false; lem.ownerLock = false; }
  if (v === 'block') { if (acct) acct.card_frozen = true; loadAccount(true); }
  renderBadge(); renderLock();
  const T = {
    approve: [`${nm} approved`, 'Εγκρίθηκε', `${esc(g.name)} confirmed it's really you and it's OK. Money actions are unlocked.`, 'ok'],
    block: [`${nm} blocked it`, 'Μπλοκαρίστηκε από τον κηδεμόνα', 'Nothing can leave the account and the card is frozen. The bank\'s fraud team has been told.', 'bad'],
    call: [`${nm} is calling you`, 'Σας καλεί', `${esc(g.name)} wants to talk first. Money actions stay locked until she approves.`, 'warn'],
  }[v];
  showLemon({ kind: 'gdone', level: 7, icon: v === 'approve' ? '✓' : v === 'block' ? '✕' : '☏', title: T[0], el: T[1], text: T[2],
    buttons: [...(inCall() && v !== 'approve' ? [['hang up · κλείστε', 'red', () => { closeLemon(); send({ op: 'hangup' }); }]] : []), ['ok', 'pri', () => closeLemon()]] });
  $('phLemon').classList.add('r-' + v);
  notify({ kind: T[3], title: `Lemon · guardian`, body: T[0], sub: T[1] });
  alert_(T[3] === 'warn' ? 'warn' : T[3], `Guardian: ${T[0]}`, T[1]);
  ping(T[3]);
  if (v === 'approve') setTimeout(() => { if ($('phLemon').dataset.kind === 'gdone') closeLemon(); }, 6000);
}
function guardianSheet() {
  const g = guardianInfo?.guardian || { name: gName(), relation: 'daughter', phone: '' };
  sheet(`<h3>${LEMON} Your guardian</h3><p>Someone you trust, chosen <b>before</b> anything happens. At level 7, or if the phone isn't in your hands, Lemon asks them to approve or block. They see what Lemon noticed, never your calls or messages.</p>
    <label class="sh-f">name<input id="gdName" maxlength="40" value="${esc(g.name)}"></label><label class="sh-f">relation<input id="gdRel" maxlength="30" value="${esc(g.relation)}"></label>
    <label class="sh-f">phone<input id="gdPhone" maxlength="20" value="${esc(g.phone || '')}"></label>`,
  [['save guardian', 'pri', () => dash({ op: 'guardian_set', name: $('gdName').value, relation: $('gdRel').value, phone: $('gdPhone').value })]]);
}

// ------------------------------------------------------------------ clock + start
function tick() {
  const d = new Date();
  $('sbTime').textContent = hhmm(d); $('hmTime').textContent = hhmm(d);
  $('hmDate').textContent = d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
}
setInterval(tick, 5000); tick();
$('hmUrl').textContent = location.host + '/call';
renderHome(); renderFylax(); net(); renderBadge();

window.FylaxPhone = {
  start() {   // live.js calls this (not on the phone landing screen, so a visitor's phone never takes the slot)
    if (started) return; started = true;
    connect(); loadPayees(); loadAccount(true);
  },
};
