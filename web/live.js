// fylax live demo: the dashboard half of the split view (same /ws/dashboard stream as /dashboard).
// Transcript text lives only in this page's DOM/memory and is cleared on the wipe event; no browser storage is used.
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const eur = (n) => '€' + Number(n).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const GLYPH = { pending: '·', running: '…', pass: '✓', warn: '!', fail: '✗', skip: '–' };
const TIERNAME = { T0: 'silent', T1: 'nudge', T2: 'questions + cooling-off', T3: 'HOLD before execute', T4: 'BLOCK + freeze card' };
const GROUPS = [['the call', ['call', 'callerid', 'registry', 'consent']], ['what the caller asks for', ['transcript', 'cues', 'llm']],
  ['the phone', ['device']], ['the payment', ['payment', 'boc', 'vop', 'mule']], ['decision', ['fusion', 'tier', 'action']], ['privacy', ['wipe']]];
const IDLE_RISK = { score: 0.047, tier: 'T0', tier_from_score: 'T0', contributions: [], hard_rules: [], why: 'idle', fusion_ms: 0, content_capped: false };

let ws, defs = [], nodes = {}, callState = {}, t0 = 0, scenario = 'B', payments = {}, lastPtAt = 0;
const tl = [], pts = [], cueEvidence = [], partialEls = {};
const emit = (name, detail) => window.dispatchEvent(new CustomEvent(name, { detail }));

// ------------------------------------------------------------------ layout: phone scale + landing on phones
const coarse = matchMedia('(pointer: coarse)').matches;
function fitPhone() {
  const stack = document.body.classList.contains('stack');
  const col = $('phoneCol');
  const capH = $('phCap').offsetHeight + 24;
  const availH = stack ? Math.min(innerHeight - 70, 864) : col.clientHeight - capH;
  const availW = stack ? innerWidth - 20 : Infinity;
  const s = Math.max(0.42, Math.min(1, availH / 864, availW / 410));
  document.documentElement.style.setProperty('--ps', s.toFixed(3));
  drawChart();
}
addEventListener('resize', fitPhone);
if (innerWidth <= 820) {
  document.body.classList.add('stack');
  if (coarse) $('mobile').hidden = false;   // a phone opened the site: offer to be the caller
}
$('mbAnyway').onclick = () => { $('mobile').hidden = true; fitPhone(); window.FylaxPhone?.start(); };
const host = location.host;
$('callUrl').textContent = host + '/call';
$('copyUrl').onclick = async () => {
  try { await navigator.clipboard.writeText(location.origin + '/call'); $('copyUrl').textContent = 'copied ✓'; }
  catch { $('copyUrl').textContent = 'select + copy'; }
  setTimeout(() => { $('copyUrl').textContent = 'copy'; }, 1600);
};

// ------------------------------------------------------------------ checks pipeline
function buildPipe() {
  const known = new Set(GROUPS.flatMap((g) => g[1]));
  const groups = [...GROUPS, ['other', defs.map((d) => d.id).filter((id) => !known.has(id))]];
  $('pipe').innerHTML = groups.filter((g) => g[1].length).map(([g, ids]) => `<div class="pg"><div class="pgh">${esc(g)}</div>${ids.map((id) => {
    const d = defs.find((x) => x.id === id); if (!d) return '';
    return `<div class="nd pending" id="nd-${d.id}"><i class="dot${d.mock ? ' mock' : ''}"></i><div class="nb"><div class="nh"><b>${esc(d.label)}</b>` +
      `${d.mock ? '<span class="tag-mock">MOCK</span>' : ''}<span class="st">· pending</span></div><div class="ev"></div></div></div>`;
  }).join('')}</div>`).join('');
}
function onNode(n, replay) {
  const prev = nodes[n.id]?.status;
  nodes[n.id] = n;
  const el = $('nd-' + n.id); if (!el) return;
  el.className = 'nd ' + n.status;
  el.querySelector('.st').textContent = `${GLYPH[n.status] || ''} ${n.status}${n.ms != null ? ' · ' + (n.ms < 10 ? n.ms.toFixed(1) : Math.round(n.ms)) + ' ms' : ''}`;
  el.querySelector('.ev').textContent = n.evidence || '';
  el.title = n.evidence || '';
  if (!replay && n.status !== 'pending' && (prev !== n.status || n.id === 'action' || n.id === 'payment')) {
    el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash');
    const box = $('pipe'), top = el.offsetTop - box.offsetTop;
    if (top < box.scrollTop || top > box.scrollTop + box.clientHeight - 30) box.scrollTo({ top: top - 40, behavior: 'smooth' });
  }
  if (n.id === 'action') {
    const tp = $('toPhone');
    tp.className = 'tophone ' + (n.status === 'pending' ? 'dim' : n.status);
    tp.textContent = n.status === 'pending' ? '→ phone: nothing sent yet' : '→ phone: ' + (n.evidence || n.status);
    if (!replay && n.status !== 'pending') { tp.classList.remove('hit'); void tp.offsetWidth; tp.classList.add('hit'); }
  }
}

// ------------------------------------------------------------------ risk + chart
function onRisk(r, replay, track = true) {
  const tl0 = r.tier.toLowerCase();
  $('score').textContent = r.score.toFixed(2);
  $('tier').textContent = r.tier; $('tier').className = 'tierpill ' + tl0;
  $('tierName').textContent = TIERNAME[r.tier];
  $('needle').style.left = `calc(${(Math.min(0.995, r.score) * 100).toFixed(1)}% - 2px)`;
  $('why').textContent = `last update: ${r.why} · fusion ${r.fusion_ms} ms · prior b = −3.0` + (r.tier !== r.tier_from_score ? ` · score band ${r.tier_from_score}, raised by hard rule` : '');
  const rows = r.contributions.map((c) => `<div class="reason${c.group === 'content' && r.content_capped ? ' capped' : ''}"><span class="w ${c.group === 'content' ? 'c' : ''}">+${c.logodds.toFixed(2)}</span><span>${esc(c.el)}<div class="en">${esc(c.en)}${c.group === 'content' ? ' · call content' : ''}</div></span></div>`);
  const rules = r.hard_rules.map((h) => `<div class="rule">▲ ${esc(h.el)}<div class="dim small">${esc(h.en)}</div></div>`);
  const cap = r.content_capped ? `<div class="cap">content cap: call content can lift the score to T2 at most, never to a hold or block (counted ${r.content_applied.toFixed(2)} of ${r.content_logodds.toFixed(2)} log-odds)</div>` : '';
  $('reasons').innerHTML = rules.join('') + cap + (rows.join('') || '<div class="dim">prior only · no evidence yet</div>');
  $('callchip').classList.toggle('safe', r.score < 0.3);
  if (track && r.why !== 'idle' && r.why !== 'armed') { pts.push({ rel: r.rel || 0, score: r.score, tier: r.tier, why: r.why }); lastPtAt = Date.now(); if (!replay) drawChart(); }
  emit('fylax:risk', { tier: r.tier, score: r.score });
}
const BANDS = [[0, 0.3, [127, 211, 224]], [0.3, 0.6, [165, 232, 240]], [0.6, 0.8, [255, 201, 77]], [0.8, 0.9, [255, 138, 95]], [0.9, 1, [255, 95, 95]]];
const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
let geo = null;
function drawChart(hover) {
  const cv = $('chart'), w = cv.clientWidth, h = cv.clientHeight;
  if (!w || !h) return;
  const dpr = Math.min(2, devicePixelRatio || 1);
  if (cv.width !== Math.round(w * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
  const g = cv.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
  const L = 30, R = 8, T = 6, B = 16, pw = w - L - R, ph = h - T - B;
  const maxX = Math.max(60, ...pts.map((p) => p.rel)) * 1.06;
  const X = (r) => L + (r / maxX) * pw, Y = (s) => T + (1 - s) * ph;
  geo = { L, R, T, B, pw, ph, maxX, X, Y };
  g.font = '10.5px ui-monospace, monospace'; g.textBaseline = 'middle';
  for (const [a, b, c] of BANDS) {   // tier bands, recessive
    g.fillStyle = rgba(c, 0.07); g.fillRect(L, Y(b), pw, Y(a) - Y(b));
    g.fillStyle = 'rgba(138,154,159,.8)'; g.font = `${Math.min(10.5, Y(a) - Y(b) - 1).toFixed(1)}px ui-monospace, monospace`;
    g.fillText(`T${BANDS.findIndex((x) => x[0] === a)}`, 4, (Y(a) + Y(b)) / 2);
  }
  g.font = '10.5px ui-monospace, monospace';
  g.strokeStyle = 'rgba(29,58,68,.9)'; g.lineWidth = 1;
  g.beginPath(); g.moveTo(L, T + ph + 0.5); g.lineTo(L + pw, T + ph + 0.5); g.stroke();
  g.fillStyle = 'rgba(138,154,159,.8)'; g.textBaseline = 'top';
  [0, 0.5, 1].forEach((f) => { const s = `${Math.round(f * maxX)}s`; const x = L + f * pw; g.fillText(s, Math.min(x, L + pw - g.measureText(s).width), T + ph + 3); });
  if (!pts.length) {
    g.fillStyle = 'rgba(138,154,159,.7)'; g.textBaseline = 'middle';
    g.fillText('score over the call appears here', L + 8, T + ph / 2);
    return;
  }
  // step line: the score holds until the next update
  g.strokeStyle = '#f1f5f6'; g.lineWidth = 2; g.lineJoin = 'round'; g.shadowColor = 'rgba(241,245,246,.5)'; g.shadowBlur = 6;
  g.beginPath(); g.moveTo(X(pts[0].rel), Y(pts[0].score));
  for (let i = 1; i < pts.length; i++) { g.lineTo(X(pts[i].rel), Y(pts[i - 1].score)); g.lineTo(X(pts[i].rel), Y(pts[i].score)); }
  const lastRel = callState.state === 'connected' ? pts.at(-1).rel + (Date.now() - lastPtAt) / 1000 : pts.at(-1).rel;
  g.lineTo(X(Math.min(lastRel, maxX)), Y(pts.at(-1).score)); g.stroke(); g.shadowBlur = 0;
  const last = pts.at(-1), lc = BANDS.find(([a, b]) => last.score >= a && last.score < b + 1e-9)?.[2] || BANDS[4][2];
  g.fillStyle = rgba(lc, 1); g.strokeStyle = '#04090b'; g.lineWidth = 2;
  g.beginPath(); g.arc(X(last.rel), Y(last.score), 4.5, 0, Math.PI * 2); g.fill(); g.stroke();
  if (hover) {
    g.strokeStyle = 'rgba(241,245,246,.35)'; g.lineWidth = 1;
    g.beginPath(); g.moveTo(X(hover.rel) + 0.5, T); g.lineTo(X(hover.rel) + 0.5, T + ph); g.stroke();
    g.fillStyle = '#fff'; g.strokeStyle = '#04090b'; g.lineWidth = 2;
    g.beginPath(); g.arc(X(hover.rel), Y(hover.score), 4.5, 0, Math.PI * 2); g.fill(); g.stroke();
  }
}
$('chart').addEventListener('mousemove', (e) => {
  if (!geo || !pts.length) return;
  const rect = e.target.getBoundingClientRect(), x = e.clientX - rect.left;
  const rel = ((x - geo.L) / geo.pw) * geo.maxX;
  let best = pts[0];
  for (const p of pts) if (p.rel <= rel + 0.5) best = p;   // the score in force at that moment
  drawChart(best);
  const tip = $('chartTip');
  tip.innerHTML = `${fmtRel(best.rel)} · <b class="t${best.tier[1]}">${best.score.toFixed(2)} ${best.tier}</b> · ${esc(best.why)}`;
  tip.hidden = false;
  const tx = Math.min(Math.max(0, geo.X(best.rel) + 10), rect.width - tip.offsetWidth - 2);
  tip.style.left = tx + 'px'; tip.style.top = Math.max(0, geo.Y(best.score) - 30) + 'px';
});
$('chart').addEventListener('mouseleave', () => { $('chartTip').hidden = true; drawChart(); });

// ------------------------------------------------------------------ transcript, API, logs
function onTranscript(m) {
  const box = $('transcript');
  box.classList.remove('wiped');
  box.querySelector('.hint')?.remove();
  let el = partialEls[m.role + m.utt];
  if (!el) { el = document.createElement('div'); partialEls[m.role + m.utt] = el; box.appendChild(el); }
  el.className = 'l ' + m.role + (m.final ? '' : ' partial');
  el.innerHTML = `<span class="who">${m.role === 'caller' ? 'CALLER ›' : 'CUSTOMER ›'}</span><span class="txt">${esc(m.text)}</span>` +
    (m.final ? `<span class="lat">${(m.delay_ms / 1000).toFixed(1)} s · asr ${m.asr_ms} ms</span>` : ' <span class="cursor"></span>');
  if (m.final) { delete partialEls[m.role + m.utt]; highlight(el); }
  box.scrollTop = box.scrollHeight;
  while (box.children.length > 120) box.removeChild(box.firstChild);
}
function highlight(el) {
  const t = el.querySelector('.txt'); if (!t) return;
  for (const ev of cueEvidence) {
    const words = ev.split(/\s+/).filter((w) => w.length > 2).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    if (words.length) t.innerHTML = t.innerHTML.replace(new RegExp(`(${words.join('|')})`, 'gu'), '<mark>$1</mark>');
  }
}
function onCue(m) {
  cueEvidence.push(m.evidence);
  [...$('transcript').querySelectorAll('.l.caller:not(.partial)')].slice(-3).forEach((el) => { const t = el.querySelector('.txt'); t.textContent = t.textContent; highlight(el); });
  logLine(`cue ${m.code.replace('cue_', '')} (+${(m.w * m.confidence).toFixed(2)}) “${m.evidence}” · ${m.en}`, 'warn', m.rel, true);
}
function onApi(a) {
  const box = $('apilog'), el = document.createElement('div');
  el.className = 'l';
  el.innerHTML = `<span>${esc(a.method)}</span><span class="p" title="${esc(a.path)} ${esc(a.note || '')}">${esc(a.path)}${a.note ? ' <span class="dim">' + esc(a.note) + '</span>' : ''}</span>` +
    `<span class="s${String(a.status)[0]}">${esc(a.status)}</span><span class="dim">${a.ms < 10 ? Number(a.ms).toFixed(1) : Math.round(a.ms)} ms</span>${a.mock ? '<span class="m">MOCK</span>' : '<span class="r">REAL</span>'}`;
  box.appendChild(el); box.scrollTop = box.scrollHeight;
  while (box.children.length > 200) box.removeChild(box.firstChild);
}
const fmtRel = (r) => { r = Math.max(0, r || 0); return `+${String(Math.floor(r / 60)).padStart(2, '0')}:${(r % 60).toFixed(1).padStart(4, '0')}`; };
function logLine(msg, level, rel, evidence) {
  const box = $('eventlog'), el = document.createElement('div');
  el.className = 'l' + (evidence ? ' evid' : '');
  el.innerHTML = `<span class="ts">${fmtRel(rel)}</span><span class="${level || ''}">${esc(msg)}</span>`;
  box.appendChild(el); box.scrollTop = box.scrollHeight;
  while (box.children.length > 300) box.removeChild(box.firstChild);
}
function onTimeline(m) {
  const el = document.createElement('div');
  el.innerHTML = `<span class="t">${fmtRel(m.rel)}</span><span class="k-${m.kind}">${esc(m.label)}</span>`;
  el.title = m.label;
  $('timeline').appendChild(el); $('timeline').scrollTop = 1e9;
  tl.push(m);
}
document.querySelectorAll('#pLog .tabs button').forEach((b) => b.onclick = () => {
  document.querySelectorAll('#pLog .tabs button').forEach((x) => x.classList.toggle('on', x === b));
  document.querySelectorAll('#pLog .tabpane').forEach((p) => { p.hidden = p.id !== b.dataset.tab; });
  const p = $(b.dataset.tab); p.scrollTop = p.scrollHeight;
});

// ------------------------------------------------------------------ call state, payments, wipe
function onState(s) {
  callState = s; scenario = s.scenario || scenario;
  const chip = $('callchip');
  chip.className = 'chip ' + s.state + (chip.classList.contains('safe') ? ' safe' : '');
  if (s.state === 'connected' && !t0) t0 = Date.now();
  if (s.state !== 'connected') t0 = 0;
  chip.textContent = `${s.state === 'connected' ? '●' : '○'} ${s.state.toUpperCase()}${s.call_id ? ' · ' + s.call_id : ''} · Call ${s.scenario} · ${s.caller_id}`;
  const up = (r) => s.phones.includes(r);
  $('phones').innerHTML = `caller phone <span class="${up('caller') ? 'ok' : 'bad'}">${up('caller') ? '● connected' : '○ not open'}</span> · customer phone <span class="${up('customer') ? 'ok' : 'bad'}">${up('customer') ? '●' : '○'}</span>` +
    (s.consent.length ? ` · consent: ${s.consent.join(', ')}` : '');
  document.querySelectorAll('#scen .btn').forEach((b) => b.classList.toggle('sel', b.dataset.s === scenario));
  if (s.caller_id && document.activeElement !== $('cid')) $('cid').value = s.caller_id;
}
function onPayment(p) {
  payments[p.id] = p;
  $('payments').innerHTML = Object.values(payments).map((x) => `<div class="pay"><span class="t${x.tier.slice(1)}">${x.tier}</span> ${eur(x.amount)} → ${esc(x.name)} <span class="dim">${esc(x.iban.slice(0, 9))}…</span><br>
    <span class="${x.status === 'held' || x.status === 'blocked' ? 'bad' : x.status === 'completed' ? 'ok' : 'warn'}">${x.status.toUpperCase()}</span> · score ${x.score.toFixed(2)}${x.vop ? ' · VoP ' + esc(x.vop.result) : ''}${x.ref ? ' · ref ' + esc(x.ref) : ''}
    ${x.status === 'held' ? `<br><button class="btn ok" data-r="${x.id}" type="button">release (after call-back)</button><button class="btn bad" data-c="${x.id}" type="button">cancel</button>` : ''}</div>`).join('') || 'none yet';
  $('payments').querySelectorAll('[data-r]').forEach((b) => b.onclick = () => send({ op: 'release', id: b.dataset.r }));
  $('payments').querySelectorAll('[data-c]').forEach((b) => b.onclick = () => send({ op: 'cancel', id: b.dataset.c }));
}
function onWipe(w) {
  $('transcript').classList.add('wiped');
  setTimeout(() => { $('transcript').innerHTML = '<div class="l dim">— transcript wiped from memory —</div>'; $('transcript').classList.remove('wiped'); }, 1500);
  cueEvidence.length = 0;
  for (const k in partialEls) delete partialEls[k];
  document.querySelectorAll('#eventlog .evid').forEach((el) => { el.lastChild.textContent = el.lastChild.textContent.replace(/“[^”]*”/g, '“(wiped)”'); });
  const kb = (b) => b.toLocaleString('en-GB') + ' B';
  $('wipe').innerHTML = `<button class="x" type="button">[x]</button>
    <h3>✓ Audio buffers and transcript wiped from memory. Nothing written to disk.</h3>
    <div class="kv"><span>audio ring buffers zeroed (2 speakers)</span><b>${kb(w.ring_bytes)}</b>
    <span>transcript text dropped (${w.segments} segments)</span><b>${kb(w.transcript_bytes)}</b>
    <span>cue evidence + LLM notes dropped</span><b>${kb(w.cue_evidence_bytes + w.llm_bytes)}</b>
    <span class="acc">total cleared</span><b class="acc">${kb(w.total_cleared_bytes)}</b>
    <span class="dim">audio that streamed through (never stored)</span><b class="dim">${kb(w.audio_processed_bytes)}</b>
    <span class="dim">kept: score, tier, reason codes, timestamps, hashed payee</span><b class="dim">audit.jsonl</b></div>`;
  $('wipe').querySelector('.x').onclick = () => { $('wipe').hidden = true; };
  $('wipe').hidden = false;
  logLine(`memory wipe · ${kb(w.total_cleared_bytes)} cleared · ${w.history_events_purged} replay events purged`, 'ok', w.rel);
}
function resetView() {
  nodes = {}; payments = {}; tl.length = 0; pts.length = 0; cueEvidence.length = 0;
  for (const k in partialEls) delete partialEls[k];
  ['apilog', 'eventlog', 'timeline'].forEach((id) => { $(id).innerHTML = ''; });
  $('transcript').innerHTML = '<div class="hint">Both sides appear here while the call runs. Only the caller is scored.</div>';
  $('payments').textContent = 'none yet'; $('wipe').hidden = true;
  drawChart();
}

// ------------------------------------------------------------------ snapshot + dispatch
function onSnapshot(s) {
  defs = s.node_defs;
  resetView(); buildPipe();
  for (const d of defs) onNode(s.nodes[d.id] || { id: d.id, status: 'pending', evidence: '', mock: d.mock }, true);
  onState(s.state);
  bocStatus(s.boc);
  const stt = s.stt.label.includes('parakeet') ? 'parakeet-el + whisper-small · CPU' : s.stt.label;
  $('sttStat').textContent = `STT: ${stt}${s.stt.ready ? '' : ' (loading…)'}`; $('sttStat').title = s.stt.label;
  $('llmStat').textContent = s.llm.enabled ? `LLM: ${s.llm.model}` : 'LLM: off';
  for (const ev of s.history) dispatch(ev, true);
  onRisk(s.risk || IDLE_RISK, true, false);   // the gauge only: its point is already in the replayed history
  drawChart();
  (s.payments || []).forEach(onPayment);
  syncDevice(s.device || {}); syncClock(s.clock);
}
function bocStatus(b) {
  const real = b.mode === 'real';
  $('bocStat').innerHTML = `BoC: ${real ? '<span class="tag-real">REAL SANDBOX</span>' : '<span class="tag-mock">MOCK MODE</span>'}` +
    (b.mode === 'real-pending' ? ' <a href="/boc/connect" target="_blank">connect ▸</a>' : '') +
    (real ? ' <a href="/boc/connect" target="_blank" title="new sandbox subscription: resets its request cap (login 999999 / 112233)">renew ▸</a>' : '');
}
function syncDevice(d) { document.querySelectorAll('#dev input').forEach((i) => { i.checked = !!d[i.dataset.k]; }); emit('fylax:device', d); }
function syncClock(h) { document.querySelectorAll('#clk .btn').forEach((b) => b.classList.toggle('sel', String(h ?? '') === b.dataset.h)); }
function dispatch(ev, replay) {
  switch (ev.type) {
    case 'node': return onNode(ev, replay);
    case 'risk': return onRisk(ev, replay);
    case 'transcript': return onTranscript(ev);
    case 'cue': return onCue(ev);
    case 'api': return onApi(ev);
    case 'log': return logLine(ev.msg, ev.level, ev.rel);
    case 'timeline': return onTimeline(ev);
    case 'state':
      if (!replay && ev.state.state === 'armed' && callState.state !== 'armed') {
        resetView(); buildPipe();
        for (const d of defs) onNode({ id: d.id, status: 'pending', evidence: '', mock: d.mock }, true);
        onRisk({ ...IDLE_RISK, why: 'armed' }, true, false);
      }
      return onState(ev.state);
    case 'wipe': return replay ? null : onWipe(ev);
    case 'payment': return onPayment(ev.payment);
    case 'device': return syncDevice(ev.device);
    case 'clock': return syncClock(ev.hour);
    case 'boc': return bocStatus(ev);
  }
}

// ------------------------------------------------------------------ socket + controls
function connect() {
  ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws/dashboard');
  ws.onopen = () => { $('live').textContent = '● live'; $('live').className = 'on'; };
  ws.onclose = () => { $('live').textContent = '○ offline'; $('live').className = 'bad'; setTimeout(connect, 1500); };
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.type === 'snapshot') onSnapshot(m); else dispatch(m, false); };
}
const send = (o) => ws && ws.readyState === 1 && ws.send(JSON.stringify(o));
window.addEventListener('fylax:dash', (e) => send(e.detail));   // the phone asks (e.g. "uninstall RemoteDesk")
document.querySelectorAll('#scen .btn').forEach((b) => b.onclick = () => { scenario = b.dataset.s; document.querySelectorAll('#scen .btn').forEach((x) => x.classList.toggle('sel', x === b)); });
$('arm').onclick = () => send({ op: 'arm', scenario, caller_id: $('cid').value, lang: $('lang').value });
$('end').onclick = () => send({ op: 'end' });
document.querySelectorAll('#dev input').forEach((i) => i.onchange = () => send({ op: 'device', key: i.dataset.k, on: i.checked }));
document.querySelectorAll('#clk .btn').forEach((b) => b.onclick = () => send({ op: 'clock', hour: b.dataset.h === '' ? null : Number(b.dataset.h) }));
$('bocStat').addEventListener('click', (e) => { if (e.target.tagName !== 'A') send({ op: 'boc_probe' }); });
setInterval(() => {
  $('clock').textContent = new Date().toLocaleTimeString('en-GB');
  if (t0 && callState.state === 'connected') {
    $('callchip').textContent = $('callchip').textContent.replace(/ · \d\d:\d\d$/, '') + ' · ' + new Date(Date.now() - t0).toISOString().slice(14, 19);
    if ($('chartTip').hidden) drawChart();
  }
}, 1000);

resetView(); fitPhone(); connect();
if ($('mobile').hidden) window.FylaxPhone?.start();
requestAnimationFrame(fitPhone);
