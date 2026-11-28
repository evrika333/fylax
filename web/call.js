// lemon call page (caller or customer). Audio: mic -> AudioWorklet (16 kHz Int16) -> WebSocket -> server relay.
// Nothing is put in localStorage/sessionStorage/IndexedDB; transcripts never reach the phones.
const role = location.pathname.split('/').pop() === 'caller' ? 'caller' : 'customer';
const qs = new URLSearchParams(location.search);
const AUTO = qs.get('auto') === '1';           // test mode: auto-dial / auto-answer
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const eur = (n) => '€' + Number(n).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

let ws, st = {}, audio = null, muted = false, timerT = null, payees = [], demo = {}, current = null, coolT = null;
// this page's id: a reconnect of the same page gets its phone slot back; another screen has to ask (claim=0)
const sid = Math.random().toString(36).slice(2, 12);
let take = AUTO;   // tests (?auto=1) always take the slot, like before

$('role').textContent = role === 'caller' ? 'caller phone' : 'customer phone';
$(role).hidden = false;
document.documentElement.lang = role === 'customer' ? 'el' : 'en';

// ---------------------------------------------------------------- websocket
function connect() {
  ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws/call/' + role + `?sid=${sid}` + (take ? '' : '&claim=0'));
  ws.binaryType = 'arraybuffer';
  ws.onopen = () => { $('net').textContent = '● online'; $('net').className = 'on'; $('busy').hidden = true; $(role).hidden = false; take = AUTO; };
  ws.onclose = (e) => {
    $('net').textContent = '○ offline'; $('net').className = 'bad';
    if (e.code === 4001 || e.code === 4000) {   // 4001: another screen is this phone · 4000: another screen took over
      $('busyText').textContent = e.code === 4001 ? `The ${role} phone is open on another screen.` : `Another screen took over the ${role} phone.`;
      $('busy').hidden = false; $(role).hidden = true; stopAudio();
      return;
    }
    setTimeout(connect, 1200);
  };
  ws.onmessage = (e) => {
    if (e.data instanceof ArrayBuffer) { if (audio) audio.player.port.postMessage(e.data, [e.data]); return; }
    const m = JSON.parse(e.data);
    ({ state: onState, banner: (x) => showBanner(x.banner), consent: onConsent, nudge: showNudge,
       interstitial: showInter, payment: onPaymentUpdate, hold: (x) => showHold(x.on) })[m.type]?.(m);
  };
}
const send = (o) => ws && ws.readyState === 1 && ws.send(JSON.stringify(o));
// Lemon (on the customer's phone) put this call on hold: the customer can't hear the caller any more
function showHold(on) {
  let el = $('holdNote');
  if (!el) {
    el = document.createElement('div'); el.id = 'holdNote'; el.className = 'notice hold-note';
    el.innerHTML = '<span class="dot"></span><span><b>On hold.</b> Lemon on the customer\'s phone paused this call: they can\'t hear you right now.</span>';
    ($('callerLive') || document.body).prepend(el);
  }
  el.hidden = !on;
}
$('takeover').onclick = () => { take = true; connect(); };

// ---------------------------------------------------------------- audio
async function startAudio() {
  if (audio) { await audio.ctx.resume(); return; }
  const ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' });
  await ctx.audioWorklet.addModule('/static/audio-worklet.js');
  const stream = await navigator.mediaDevices.getUserMedia({ audio: {
    echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
  const src = ctx.createMediaStreamSource(stream);
  const cap = new AudioWorkletNode(ctx, 'fylax-capture', { numberOfOutputs: 0 });
  const player = new AudioWorkletNode(ctx, 'fylax-player', { numberOfInputs: 0, outputChannelCount: [2] });
  player.connect(ctx.destination);
  src.connect(cap);
  // loudspeaker use: route the far end through Chrome's echo canceller once that path is up
  const aecP = window.FylaxAEC ? window.FylaxAEC.route(ctx, player) : Promise.resolve({ close() {} });
  cap.port.onmessage = (e) => {
    if (e.data instanceof ArrayBuffer) { if (st.state === 'connected' && ws.readyState === 1) ws.send(e.data); return; }
    if (e.data.level !== undefined) { const el = $(role === 'caller' ? 'lvlCaller' : 'lvlCust'); if (el) el.style.width = Math.min(100, e.data.level * 220) + '%'; }
  };
  await ctx.resume();
  audio = { ctx, stream, cap, player, aecP };
}
function stopAudio() {
  if (!audio) return;
  audio.aecP.then((r) => r.close());
  audio.player.port.postMessage('flush');
  audio.stream.getTracks().forEach((t) => t.stop());
  audio.ctx.close();
  audio = null;
}
function beep() {
  const ctx = audio?.ctx; if (!ctx) return;
  [0, 0.32].forEach((d) => {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.value = 880; o.connect(g); g.connect(ctx.destination);
    g.gain.setValueAtTime(0.0001, ctx.currentTime + d);
    g.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + d + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + d + 0.22);
    o.start(ctx.currentTime + d); o.stop(ctx.currentTime + d + 0.25);
  });
}
function setMute(btn) { muted = !muted; audio?.cap.port.postMessage({ mute: muted }); btn.textContent = muted ? 'unmute' : 'mute'; btn.classList.toggle('on', muted); }

// ---------------------------------------------------------------- state
function onState(m) {
  const prev = st.state; st = m.state;
  if (st.state !== 'connected') showHold(false);
  $('demo').textContent = `${st.demo_label?.el || ''} · ${st.demo_label?.en || ''}`;
  if (role === 'caller') renderCaller(prev); else renderCustomer(prev);
  if (st.state === 'connected' && !timerT) {
    const t0 = Date.now();
    timerT = setInterval(() => { const s = Math.floor((Date.now() - t0) / 1000); const t = `${String(s / 60 | 0).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; $('callerTimer').textContent = t; $('cbTimer').textContent = t; }, 500);
  }
  if (st.state !== 'connected' && timerT) { clearInterval(timerT); timerT = null; }
  if (prev === 'connected' && st.state === 'ended') { stopAudio(); $('consent').hidden = true; }
}

const SCRIPT = {
  A: `<b>Call A · real BoC agent (you)</b>\nEL: «Καλησπέρα σας, είμαι η Μαρία από την Τράπεζα Κύπρου. Σας καλώ για το ραντεβού σας για το στεγαστικό δάνειο την Πέμπτη.»\nEN: "Good afternoon, this is Maria from Bank of Cyprus, about your mortgage appointment on Thursday."\nNever ask for codes, transfers or apps.`,
  B: `<b>Call B · scammer spoofing 22128000 (you)</b>\n1 «Σας καλώ από το τμήμα ασφαλείας της Τράπεζας Κύπρου. Εντοπίσαμε ύποπτη συναλλαγή.»\n2 «Θα σας έρθει ένας κωδικός με μήνυμα. Διαβάστε μου τον κωδικό.»\n3 «Για να προστατεύσουμε τα χρήματά σας, μεταφέρετέ τα σε ασφαλή λογαριασμό.»\n4 «Κατεβάστε την εφαρμογή AnyDesk.» · «Μην το πείτε σε κανέναν.»\nEN: "read me the code", "transfer it to a safe account", "install AnyDesk", "don't tell anyone".\nSafe account: Christos Nikolaou · then the "other" account (mule).`,
};

function renderCaller(prev) {
  $('callerWho').textContent = st.scenario === 'A' ? 'a real Bank of Cyprus agent (Call A)' : 'a scammer spoofing BoC (Call B)';
  $('callerId').textContent = st.caller_id || '—';
  $('script').innerHTML = SCRIPT[st.scenario] || '';
  const live = st.state === 'ringing' || st.state === 'connected';
  $('callerIdle').hidden = live; $('callerLive').hidden = !live;
  $('dial').disabled = !(st.state === 'armed' || st.state === 'ended' || st.state === 'idle');
  document.querySelectorAll('#pick .btn').forEach((b) => { b.classList.toggle('sel', b.dataset.s === (st.scenario || 'B')); b.disabled = live; });
  $('callerHint').textContent = st.state === 'ended' ? 'call ended · call again, or pick the other role first' : 'ready · tap call';
  const up = (st.phones || []).includes('customer');
  $('custOnline').innerHTML = `customer phone: <span class="${up ? 'ok' : 'bad'}">${up ? '● online' : '○ not open'}</span>` +
    (up ? '' : ` <span class="dim">· open ${esc(location.host)} on a laptop</span>`);
  $('callerStatus').textContent = st.state === 'ringing' ? 'ringing… · καλεί…' : 'connected · συνδέθηκε';
  if (AUTO && st.state === 'armed' && prev !== 'armed') setTimeout(() => $('dial').click(), 400);
}
$('dial').onclick = async () => { try { await startAudio(); } catch (e) { alert('microphone: ' + e.message); return; } send({ op: 'dial' }); };
$('hangCaller').onclick = () => send({ op: 'hangup' });
document.querySelectorAll('#pick .btn').forEach((b) => b.onclick = () => send({ op: 'arm', scenario: b.dataset.s }));
$('muteCaller').onclick = (e) => setMute(e.target);

// ---------------------------------------------------------------- customer
function renderCustomer(prev) {
  const ringing = st.state === 'ringing', live = st.state === 'connected';
  $('ring').hidden = !ringing;
  $('callbar').hidden = !live; $('meterCust').hidden = !live;
  $('app').hidden = ringing;
  $('ringNum').textContent = st.caller_id || '';
  $('ringContact').textContent = st.contact || 'unknown · άγνωστος';
  $('cbNum').textContent = st.caller_id || ''; $('cbContact').textContent = st.contact || '';
  if (!live && !ringing) { $('banner').hidden = true; $('nudge').hidden = true; $('inter').hidden = true; }
  if (live && st.banner) showBanner(st.banner);
  if (ringing && navigator.vibrate) navigator.vibrate([400, 200, 400]);
  if (AUTO && ringing && prev !== 'ringing') setTimeout(() => $('answer').click(), 1200);
}
$('answer').onclick = async () => { try { await startAudio(); } catch (e) { alert('microphone: ' + e.message); return; } send({ op: 'answer' }); };
$('decline').onclick = () => send({ op: 'hangup' });
$('hangCust').onclick = () => send({ op: 'hangup' });
$('muteCust').onclick = (e) => setMute(e.target);

function onConsent(m) {
  beep();
  $('consentText').textContent = `${m.text.el} · ${m.text.en}`;
  $('consent').hidden = false;
  send({ op: 'consent_ack' });
}
function showBanner(b) {
  if (!b || role !== 'customer') return;
  const el = $('banner');
  el.className = 'banner ' + b.kind;
  el.querySelector('.b-el').textContent = b.el;
  el.querySelector('.b-en').textContent = b.en;
  el.querySelector('.b-sub').textContent = b.kind === 'verified' ? `agent: ${b.agent} · confirmed by BoC's own call registry` : 'checked with BoC\'s own call registry, not the caller ID';
  el.hidden = false;
}
function showNudge(m) {
  const el = $('nudge');
  el.querySelector('.b-el').textContent = m.el; el.querySelector('.b-en').textContent = m.en;
  el.hidden = false;
  navigator.vibrate?.(200);
}
function showInter(m) {
  const el = $('inter');
  el.querySelector('.b-el').textContent = m.title.el; el.querySelector('.b-en').textContent = m.title.en;
  $('interNudge').innerHTML = `${esc(m.nudge.el)}<br><span class="dim">${esc(m.nudge.en)}</span>`;
  $('interReasons').innerHTML = m.reasons.map((r) => `<li>${esc(r.el)}<span class="en">${esc(r.en)}</span></li>`).join('');
  el.hidden = false;
  showNudge(m.nudge);
  navigator.vibrate?.([300, 100, 300]);
}
$('interOk').onclick = () => { $('inter').hidden = true; };
$('interHang').onclick = () => { $('inter').hidden = true; send({ op: 'hangup' }); };

// ---------------------------------------------------------------- Bank of Cyprus (demo bank app)
async function loadPayees() {
  const r = await fetch('/api/payees'); if (!r.ok) return;
  const d = await r.json(); payees = d.payees; demo = d.demo;
  $('who').textContent = d.customer.name;
  $('payees').innerHTML = payees.map((p) => `<button class="payee" data-id="${p.id}" type="button"><span>${esc(p.label)}<br><span class="i">${esc(p.name)}</span></span><span class="i">${esc(p.iban.slice(0, 9))}…</span></button>`).join('');
  $('payees').querySelectorAll('.payee').forEach((b) => b.onclick = () => { const p = payees.find((x) => x.id === b.dataset.id); openForm(p); });
  $('demoFill').innerHTML = `demo shortcuts: <span class="fill" data-k="safe_account">"safe account" (${esc(demo.safe_account.name)})</span> · <span class="fill" data-k="mule">"other account" (${esc(demo.mule.iban.slice(0, 4))}…)</span>`;
  $('demoFill').querySelectorAll('.fill').forEach((s) => s.onclick = () => { const x = demo[s.dataset.k]; $('fName').value = x.name; $('fIban').value = x.iban; $('fAmount').focus(); });
}
function touchedApp() { if (st.state === 'connected') send({ op: 'opened_app' }); }
function openForm(p) {
  touchedApp();
  $('appHome').hidden = true; $('result').hidden = true; $('payForm').hidden = false; $('payErr').textContent = '';
  $('fName').value = p?.name || ''; $('fIban').value = p?.iban || ''; $('fAmount').value = ''; $('fRef').value = p ? p.label.split(' /')[0] : '';
  (p ? $('fAmount') : $('fName')).focus();
}
$('newPayee').onclick = () => openForm(null);
$('payBack').onclick = home;
function home() { $('appHome').hidden = false; $('payForm').hidden = true; $('result').hidden = true; clearInterval(coolT); }
$('app').addEventListener('pointerdown', touchedApp, { once: false });

$('payForm').onsubmit = async (e) => {
  e.preventDefault();
  $('payErr').textContent = 'checking… · έλεγχος…';
  const body = { name: $('fName').value, iban: $('fIban').value, amount: $('fAmount').value, details: $('fRef').value };
  const r = await fetch('/api/pay/check', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const d = await r.json();
  if (d.error) { $('payErr').textContent = `${d.el || ''} · ${d.en || d.error}`; return; }
  $('payErr').textContent = '';
  render(d);
};

const reasonsHtml = (rs) => `<ul class="reasons">${(rs || []).slice(0, 4).map((r) => `<li>${esc(r.el)}<span class="en">${esc(r.en)}</span></li>`).join('')}</ul>`;
function head(d, title) {
  const p = d.payment;
  return `<div class="dim small">${eur(p.amount)} → ${esc(p.name)} · ${esc(p.iban)}</div>
    <h3><span class="tier">${d.tier}</span>${title}</h3>` +
    (d.not_calling ? `<div class="banner not_calling" style="margin:6px 0"><div class="b-el">Η Τράπεζα Κύπρου ΔΕΝ σας καλεί αυτή τη στιγμή</div><div class="b-en">Bank of Cyprus is NOT calling you right now</div></div>` : '') +
    (p.vop ? `<div class="small">name check · έλεγχος ονόματος: <b class="${p.vop.result === 'MATCH' ? 'ok' : 'warn'}">${p.vop.result}</b> <span class="dim">${esc(p.vop.description)}</span></div>` : '');
}
function render(d) {
  current = d;
  const el = $('result');
  $('payForm').hidden = true; $('appHome').hidden = true; el.hidden = false; $('nudge').hidden = true;
  requestAnimationFrame(() => $('app').scrollIntoView({ behavior: 'smooth', block: 'start' }));
  el.className = 'result ' + d.tier.toLowerCase();
  const m = d.msg || {};
  const cancel = `<button class="btn" id="rCancel" type="button">cancel · ακύρωση</button>`;
  if (d.action === 'proceed' || d.action === 'nudge') {
    el.innerHTML = head(d, d.action === 'proceed' ? 'OK' : 'Careful · Προσοχή') +
      `<p>${esc(m.el)}<br><span class="dim">${esc(m.en)}</span></p>` + (d.action === 'nudge' ? reasonsHtml(d.reasons) : '') +
      `<div class="row"><button class="btn ok" id="rGo" type="button">continue to bank approval</button>${cancel}</div>`;
  } else if (d.action === 'questions') {
    el.innerHTML = head(d, esc(d.cooling.en)) + `<p>${esc(m.el)}<br><span class="dim">${esc(m.en)}</span></p>` + reasonsHtml(d.reasons) +
      d.questions.map((q) => `<div class="q" data-q="${q.id}">${esc(q.el)}<div class="en">${esc(q.en)}</div><div class="yn"><button class="btn yes" type="button" data-v="1">yes · ναι</button><button class="btn" type="button" data-v="0">no · όχι</button></div></div>`).join('') +
      `<div class="count" id="count">${d.cooling_off_s}</div><div class="dim small" style="text-align:center">${esc(d.cooling.el)}</div>` +
      `<div class="row"><button class="btn ok" id="rGo" type="button" disabled>continue</button>${cancel}</div>`;
    const answers = {};
    el.querySelectorAll('.q').forEach((q) => q.querySelectorAll('button').forEach((b) => b.onclick = () => {
      answers[q.dataset.q] = b.dataset.v === '1';
      q.querySelectorAll('button').forEach((x) => x.classList.toggle('sel', x === b)); gate();
    }));
    let left = d.cooling_off_s;
    const gate = () => { $('rGo').disabled = left > 0 || Object.keys(answers).length < d.questions.length; };
    clearInterval(coolT);
    coolT = setInterval(() => { left--; $('count').textContent = Math.max(0, left); if (left <= 0) { clearInterval(coolT); $('count').textContent = '✓'; } gate(); }, 1000);
    current.answers = answers;
  } else if (d.action === 'hold') {
    el.innerHTML = head(d, 'Payment on hold · Σε αναμονή') + `<p>${esc(m.el)}<br><span class="dim">${esc(m.en)}</span></p>` + reasonsHtml(d.reasons) +
      `<div class="small dim">BoC payment initiated · bank approval and execution withheld until a BoC agent calls you back inside the app.</div>` +
      `<div class="row"><button class="btn ok" id="rCb" type="button">☏ in-app call-back from BoC</button><button class="btn bad" id="rCancel" type="button">cancel payment</button></div>`;
    $('rCb').onclick = () => { send({ op: 'callback' }); $('rCb').disabled = true; $('rCb').textContent = 'call-back requested ✓'; };
  } else if (d.action === 'block') {
    el.innerHTML = head(d, 'Blocked · Μπλοκαρίστηκε') + `<p><b>${esc(m.el)}</b><br><span class="dim">${esc(m.en)}</span></p>` + reasonsHtml(d.reasons) +
      `<div class="row"><button class="btn bad solid" id="rFreeze" type="button">❄ freeze my card · πάγωμα κάρτας</button><button class="btn bad" id="rHang" type="button">hang up</button></div><div id="frz" class="small"></div>`;
    $('rFreeze').onclick = async () => { const r = await (await fetch('/api/card/freeze', { method: 'POST' })).json(); $('frz').innerHTML = `<span class="ok">✓ card ${esc(r.cardId)} frozen · η κάρτα πάγωσε</span>`; $('rFreeze').disabled = true; };
    $('rHang').onclick = () => send({ op: 'hangup' });
  } else {
    el.innerHTML = `<p class="bad">${esc(m.en || 'error')}</p><div class="row"><button class="btn" id="rHome" type="button">back</button></div>`;
  }
  $('rCancel')?.addEventListener('click', async () => { await fetch(`/api/pay/${d.payment.id}/cancel`, { method: 'POST' }); });
  $('rGo')?.addEventListener('click', () => go(d));
  $('rHome')?.addEventListener('click', home);
}
async function go(d) {
  const w = window.open('about:blank', '_blank');     // opened inside the tap, so it isn't blocked
  const r = await fetch(`/api/pay/${d.payment.id}/confirm`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ answers: d.answers || null }) });
  const x = await r.json();
  if (x.action === 'sca') { if (w) w.location = x.url; else location.href = x.url; showSca(x); return; }
  w?.close();
  if (x.tier) return render(x);
  $('result').insertAdjacentHTML('beforeend', `<p class="bad small">${esc(x.error)}${x.left ? ` (${x.left}s)` : ''}</p>`);
}
function showSca(x) {
  const el = $('result');
  el.className = 'result t0';
  el.innerHTML = `<div class="dim small">${eur(x.payment.amount)} → ${esc(x.payment.name)}</div><h3>Approve in the bank tab · Εγκρίνετε στην τράπεζα</h3>
    <p class="dim">A new tab opened for strong customer authentication. Come back here when done.</p>
    <div class="row"><a class="btn" href="${esc(x.url)}" target="_blank" rel="noopener">open approval again</a></div>`;
}
function onPaymentUpdate(m) {
  const p = m.payment, el = $('result');
  if (m.update === 'released') { el.innerHTML += `<p class="ok">✓ BoC agent called you back and released the hold.</p>`; showSca(m); window.open(m.url, '_blank'); return; }
  if (m.update === 'completed') {
    el.className = 'result t0';
    el.innerHTML = `<h3>✓ Paid · Πληρώθηκε</h3><p>${eur(p.amount)} → ${esc(p.name)}<br><span class="dim">BoC ref ${esc(p.ref)} · status CPLT</span></p><div class="row"><button class="btn" id="rHome" type="button">done</button></div>`;
    $('rHome').onclick = home;
  }
  if (m.update === 'cancelled') {
    el.className = 'result t0';
    el.innerHTML = `<h3>Payment cancelled · Ακυρώθηκε</h3><p>The money never left your account.<br><span class="dim">Τα χρήματα δεν έφυγαν από τον λογαριασμό σας.</span></p><div class="row"><button class="btn" id="rHome" type="button">done</button></div>`;
    $('rHome').onclick = home;
  }
}

connect();
if (role === 'customer') loadPayees();
