// lemon guardian page: the person the customer chose beforehand. Lemon's level-7 requests arrive here
// (pattern labels + amount only, never call words); the answer goes straight back to the customer's phone.
// Nothing is stored in the browser.
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const eur = (n) => '€' + Number(n).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const first = (n) => String(n || '').split(' ')[0];
let ws, g = {}, ctx = null, ringT = null, agoT = null;
const hist = [];

function connect() {
  ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws/guardian');
  ws.onopen = () => { $('net').textContent = '● online'; $('net').className = 'on'; };
  ws.onclose = () => { $('net').textContent = '○ offline'; $('net').className = 'bad'; ring(false); setTimeout(connect, 1500); };
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.type === 'guardian') onGuardian(m); };
}
const send = (o) => ws && ws.readyState === 1 && ws.send(JSON.stringify(o));

function onGuardian(m) {
  const prev = g.req;
  g = m;
  const cname = m.customer || 'Andreas Michael', gname = m.guardian?.name || 'guardian';
  $('who').innerHTML = `You are <b>${esc(gname)}</b>, guardian for <b>${esc(cname)}</b> <span class="dim">(${esc(m.guardian?.relation || '')})</span>`;
  $('idleTxt').textContent = `Lemon rings this phone if ${first(cname)} needs a second opinion: a scam payment, or his phone in someone else's hands.`;
  const r = m.req;
  if (prev && prev.status === 'pending' && (!r || r.id !== prev.id || r.status !== 'pending')) {
    hist.unshift({ ...prev, status: r?.id === prev.id ? r.status : 'cleared', t2: Date.now() });
    renderHist();
  }
  if (r && r.status === 'pending') return showReq(r, cname, !prev || prev.id !== r.id);
  ring(false);
  $('req').hidden = true;
  if (r && ['approve', 'block'].includes(r.status)) return showDone(r, cname);
  $('done').hidden = true; $('idle').hidden = false;
}
function showReq(r, cname, fresh) {
  $('idle').hidden = true; $('done').hidden = true; $('req').hidden = false;
  $('rqTitle').textContent = `Lemon stopped something on ${first(cname)}'s phone`;
  $('rqWhy').textContent = r.why ? r.why[0].toUpperCase() + r.why.slice(1) + '.' : '';
  $('rqAmt').hidden = r.amount == null; if (r.amount != null) $('rqAmt').innerHTML = `payment: <b>${eur(r.amount)}</b>`;
  $('rqReasons').innerHTML = (r.reasons || []).map((x) => `<li>${esc(x)}</li>`).join('') || '<li>level 7: money about to leave the account</li>';
  $('rqCalling').hidden = !r.calling;
  $('rqCalling').textContent = `You said you'd call ${first(cname)}. His money stays locked until you approve or block.`;
  $('call').hidden = !!r.calling;
  clearInterval(agoT);
  const ago = () => { const s = Math.max(0, Math.round(Date.now() / 1000 - r.t)); $('rqAgo').textContent = s < 60 ? `${s} s ago` : `${Math.floor(s / 60)} min ago`; };
  ago(); agoT = setInterval(ago, 1000);
  if (fresh) { ring(true); try { navigator.vibrate?.([400, 200, 400, 200, 400]); } catch { /* none */ } }
}
function showDone(r, cname) {
  $('idle').hidden = true; $('done').hidden = false;
  const ok = r.status === 'approve';
  $('done').className = 'card done ' + (ok ? 'ok' : 'bad');
  $('done').innerHTML = `<div class="big-i">${ok ? '✓' : '✕'}</div><h2>${ok ? 'You approved it' : 'You blocked it'}</h2>` +
    `<p>${ok ? `${esc(first(cname))}'s phone is unlocked again.` : `Nothing can leave ${esc(first(cname))}'s account and his card is frozen. The bank's fraud team has been told.`}</p>` +
    (r.by && r.by !== 'guardian' ? `<p class="dim">answered from the demo dashboard</p>` : '');
}
function renderHist() {
  $('histBox').hidden = !hist.length;
  $('hist').innerHTML = hist.slice(0, 6).map((h) => `<div class="hi ${h.status}"><b>${{ approve: '✓ approved', block: '✕ blocked', cleared: '· cleared (demo reset)' }[h.status] || h.status}</b>` +
    `<span>${esc(h.why || 'level 7')}</span><small>${new Date(h.t * 1000).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</small></div>`).join('');
}
function answer(verdict) {
  if (!g.req) return;
  send({ op: 'answer', id: g.req.id, verdict });
  ring(false);
  if (verdict === 'call') { $('rqCalling').hidden = false; $('call').hidden = true; }
}
$('approve').onclick = () => answer('approve');
$('block').onclick = () => answer('block');
$('call').onclick = () => answer('call');

// ringer: needs one tap on this page (browsers block sound before that)
$('sound').onclick = () => {
  try { ctx = ctx || new (window.AudioContext || window.webkitAudioContext)(); ctx.resume(); } catch { /* none */ }
  $('sound').textContent = '🔔 ringer on'; $('sound').disabled = true;
};
function ring(on) {
  clearInterval(ringT); ringT = null;
  document.body.classList.toggle('ringing', on);
  if (!on || !ctx) return;
  const once = () => {
    const t = ctx.currentTime + 0.02;
    [[784, 0], [988, 0.18], [1175, 0.36]].forEach(([f, d]) => {
      const o = ctx.createOscillator(), a = ctx.createGain();
      o.frequency.value = f; o.connect(a); a.connect(ctx.destination);
      a.gain.setValueAtTime(0.0001, t + d); a.gain.exponentialRampToValueAtTime(0.18, t + d + 0.02); a.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.16);
      o.start(t + d); o.stop(t + d + 0.2);
    });
  };
  once(); ringT = setInterval(once, 1800);
}
connect();
