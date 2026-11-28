// lemon live-check dashboard: check pipeline as glowing nodes + nerves feeding a central risk core.
// Transcript text lives only in this page's DOM/memory and is cleared on the wipe event; no browser storage is used.
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const eur = (n) => '€' + Number(n).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const COL = { accent: [127, 211, 224], warn: [255, 201, 77], bad: [255, 95, 95], dim: [138, 154, 159], faint: [29, 58, 68], violet: [199, 179, 255], white: [241, 245, 246] };
const STC = { pending: COL.faint, running: COL.accent, pass: COL.accent, warn: COL.warn, fail: COL.bad, skip: COL.dim };
const GLYPH = { pending: '·', running: '…', pass: '✓', warn: '!', fail: '✗', skip: '–' };
const TIERNAME = { T0: 'silent', T1: 'nudge', T2: 'questions + cooling-off', T3: 'HOLD before execute', T4: 'BLOCK + freeze card' };
const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;

let ws, defs = [], nodes = {}, risk = null, callState = {}, t0 = 0, scenario = 'B';
const pulses = [], sparks = [];
let coreScore = 0.05, coreTarget = 0.05, coreHit = 0;

// ------------------------------------------------------------------ layout
const cv = $('net'), ctx = cv.getContext('2d');
let W, H, DPR, CX, CY, RX, RY, pos = {};
function layout() {
  DPR = Math.min(2, window.devicePixelRatio || 1);
  W = innerWidth; H = innerHeight;
  cv.width = W * DPR; cv.height = H * DPR;
  const L = 340 + 14, R = 440 + 14, B = 286 + 12 + 40;
  CX = L + (W - L - R) / 2; CY = 40 + (H - 40 - B) / 2 + 6;
  RY = Math.min((H - 40 - B) / 2 - 34, 330);
  RX = Math.min((W - L - R) / 2 - 270, RY * 1.05);
  placeNodes();
}
function placeNodes() {
  const left = defs.slice(0, 8), right = defs.slice(8);
  const span = 1.25; // radians from the horizontal
  const put = (list, side) => list.forEach((d, i) => {
    const a = -span + (2 * span) * (i / Math.max(1, list.length - 1));
    const x = CX + side * RX * Math.cos(a), y = CY + RY * Math.sin(a);
    pos[d.id] = { x, y, side };
    const el = labelEl(d);
    el.classList.toggle('left', side < 0);
    el.style.left = (side < 0 ? x - 18 - 270 : x + 18) + 'px';
    el.style.top = (y - 13) + 'px';
  });
  put(left, -1); put(right, 1);
  const cl = $('coreLab');
  if (cl) { cl.style.left = CX + 'px'; cl.style.top = CY + 'px'; }
}
addEventListener('resize', layout);

function labelEl(d) {
  let el = document.getElementById('nl-' + d.id);
  if (!el) {
    el = document.createElement('div');
    el.id = 'nl-' + d.id; el.className = 'nl pending';
    el.innerHTML = `<b>${esc(d.label)}</b> ${d.mock ? '<span class="tag-mock">MOCK</span> ' : ''}<span class="st">· pending</span><div class="ev"></div>`;
    $('labels').appendChild(el);
  }
  return el;
}
function ensureCore() {
  if ($('coreLab')) return;
  const c = document.createElement('div');
  c.id = 'coreLab'; c.className = 'core-lab';
  c.innerHTML = `<div class="cn">risk core</div><div class="cs" id="coreScore">0.05</div><div class="ct t0" id="coreTier">T0</div>`;
  $('labels').appendChild(c);
}

// ------------------------------------------------------------------ canvas
const stars = Array.from({ length: 160 }, () => ({ x: Math.random(), y: Math.random(), r: Math.random() * 1.2 + 0.2, p: Math.random() * 6 }));
function scoreColor(s) {
  const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
  if (s < 0.3) return COL.accent;
  if (s < 0.6) return mix(COL.accent, COL.warn, (s - 0.3) / 0.3);
  if (s < 0.8) return mix(COL.warn, [255, 140, 90], (s - 0.6) / 0.2);
  return mix([255, 140, 90], COL.bad, Math.min(1, (s - 0.8) / 0.1));
}
function ctrl(a, b, bend = 0.25) { // control point bending toward the core axis
  const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
  return { x: mx + (CX - mx) * bend, y: my + (CY - my) * bend };
}
function qpt(a, c, b, t) { const u = 1 - t; return { x: u * u * a.x + 2 * u * t * c.x + t * t * b.x, y: u * u * a.y + 2 * u * t * c.y + t * t * b.y }; }
function nerve(a, b, col, alpha, width, bend) {
  const c = ctrl(a, b, bend);
  ctx.strokeStyle = rgba(col, alpha); ctx.lineWidth = width;
  ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.quadraticCurveTo(c.x, c.y, b.x, b.y); ctx.stroke();
}
function addPulse(fromId, toId, col, speed = 1) {
  const a = fromId === 'core' ? { x: CX, y: CY } : pos[fromId], b = toId === 'core' ? { x: CX, y: CY } : pos[toId];
  if (!a || !b) return;
  pulses.push({ a, b, c: ctrl(a, b, toId === 'core' || fromId === 'core' ? 0.12 : 0.35), t: 0, col, speed: (0.012 + Math.random() * 0.004) * speed, toCore: toId === 'core' });
}
const core = () => ({ x: CX, y: CY });

function frame(ts) {
  const t = ts / 1000;
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  ctx.clearRect(0, 0, W, H);
  // stars
  for (const s of stars) { ctx.fillStyle = rgba(COL.accent, 0.08 + 0.08 * Math.sin(t * 0.7 + s.p)); ctx.fillRect(s.x * W, s.y * H, s.r, s.r); }
  coreScore += (coreTarget - coreScore) * 0.05;
  const cc = scoreColor(coreScore);
  // orbit rings around the core
  ctx.save(); ctx.translate(CX, CY);
  for (let k = 0; k < 3; k++) {
    ctx.rotate(t * (0.05 + k * 0.03) * (k % 2 ? -1 : 1));
    ctx.setLineDash([3, 9 + k * 6]); ctx.strokeStyle = rgba(cc, 0.18 - k * 0.04); ctx.lineWidth = 1;
    ctx.beginPath(); ctx.ellipse(0, 0, 120 + k * 46, 120 + k * 46, 0, 0, Math.PI * 2); ctx.stroke();
  }
  ctx.restore(); ctx.setLineDash([]);
  // nerves: chain along each arc + every node to the core
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < defs.length; i++) {
    const d = defs[i], p = pos[d.id]; if (!p) continue;
    const st = nodes[d.id]?.status || 'pending';
    const col = STC[st];
    const live = st !== 'pending';
    nerve(p, core(), col, live ? 0.22 : 0.06, live ? 1.6 : 1, 0.12);
    if (i < defs.length - 1 && i !== 7) nerve(p, pos[defs[i + 1].id], col, live ? 0.3 : 0.08, 1.2, 0.35);
  }
  // pulses
  for (let i = pulses.length - 1; i >= 0; i--) {
    const q = pulses[i]; q.t += q.speed;
    if (q.t >= 1) { pulses.splice(i, 1); if (q.toCore) { coreHit = Math.min(1.5, coreHit + 0.35); } continue; }
    for (let k = 0; k < 6; k++) {
      const tt = Math.max(0, q.t - k * 0.018), p = qpt(q.a, q.c, q.b, tt);
      ctx.fillStyle = rgba(q.col, 0.55 * (1 - k / 6)); ctx.beginPath(); ctx.arc(p.x, p.y, 4.2 - k * 0.5, 0, Math.PI * 2); ctx.fill();
    }
  }
  // nodes
  for (const d of defs) {
    const p = pos[d.id]; if (!p) continue;
    const n = nodes[d.id] || { status: 'pending' }, col = STC[n.status];
    const age = n._at ? (performance.now() - n._at) / 1000 : 9;
    const pulse = n.status === 'running' ? 0.5 + 0.5 * Math.sin(t * 5) : Math.max(0, 1 - age / 1.2);
    const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, 26 + pulse * 18);
    g.addColorStop(0, rgba(col, n.status === 'pending' ? 0.12 : 0.55)); g.addColorStop(1, rgba(col, 0));
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(p.x, p.y, 26 + pulse * 18, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = rgba(col, n.status === 'pending' ? 0.35 : 0.95);
    ctx.beginPath(); ctx.arc(p.x, p.y, n.status === 'pending' ? 5 : 8, 0, Math.PI * 2); ctx.fill();
    if (d.mock) { ctx.setLineDash([3, 3]); ctx.strokeStyle = rgba(COL.warn, 0.5); ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(p.x, p.y, 13, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]); }
    if (age < 1.2 && n.status !== 'pending') { ctx.strokeStyle = rgba(col, 1 - age / 1.2); ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(p.x, p.y, 10 + age * 40, 0, Math.PI * 2); ctx.stroke(); }
  }
  // the risk core
  coreHit *= 0.94;
  const breath = 0.5 + 0.5 * Math.sin(t * (1.2 + coreScore * 6));
  const R0 = 46 + coreScore * 34 + breath * 6 + coreHit * 14;
  for (let k = 3; k >= 1; k--) {
    const g = ctx.createRadialGradient(CX, CY, 0, CX, CY, R0 * (1 + k * 0.9));
    g.addColorStop(0, rgba(cc, 0.22 + coreScore * 0.25)); g.addColorStop(1, rgba(cc, 0));
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(CX, CY, R0 * (1 + k * 0.9), 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalCompositeOperation = 'source-over';
  const g2 = ctx.createRadialGradient(CX - R0 * 0.3, CY - R0 * 0.3, 2, CX, CY, R0);
  g2.addColorStop(0, rgba(COL.white, 0.25)); g2.addColorStop(0.35, rgba(cc, 0.35)); g2.addColorStop(1, rgba([0, 0, 0], 0.85));
  ctx.fillStyle = g2; ctx.beginPath(); ctx.arc(CX, CY, R0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = rgba(cc, 0.8); ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(CX, CY, R0, 0, Math.PI * 2); ctx.stroke();
  // ambient sparks around the core
  if (Math.random() < 0.15 + coreScore * 0.5) sparks.push({ a: Math.random() * Math.PI * 2, r: R0, v: 0.6 + Math.random() * 1.4, life: 1 });
  ctx.globalCompositeOperation = 'lighter';
  for (let i = sparks.length - 1; i >= 0; i--) {
    const s = sparks[i]; s.r += s.v; s.life -= 0.012;
    if (s.life <= 0) { sparks.splice(i, 1); continue; }
    ctx.fillStyle = rgba(cc, s.life * 0.6); ctx.fillRect(CX + Math.cos(s.a) * s.r, CY + Math.sin(s.a) * s.r, 1.6, 1.6);
  }
  ctx.globalCompositeOperation = 'source-over';
  requestAnimationFrame(frame);
}

// ------------------------------------------------------------------ events
function onNode(n, replay) {
  const prev = nodes[n.id]?.status;
  nodes[n.id] = { ...n, _at: replay ? 0 : performance.now() };
  const el = document.getElementById('nl-' + n.id); if (!el) return;
  el.className = 'nl ' + n.status + (pos[n.id]?.side < 0 ? ' left' : '');
  el.querySelector('.st').textContent = `${GLYPH[n.status]} ${n.status}${n.ms != null ? ' · ' + (n.ms < 10 ? n.ms.toFixed(1) : Math.round(n.ms)) + ' ms' : ''}`;
  el.querySelector('.ev').textContent = n.evidence || '';
  el.title = n.evidence || '';
  if (!replay && n.status !== 'pending' && prev !== n.status) {
    el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash');
    const col = STC[n.status];
    const i = defs.findIndex((d) => d.id === n.id);
    if (['fusion', 'tier', 'action'].includes(n.id)) addPulse('core', n.id, col, 1.3);
    else addPulse(n.id, 'core', col);
    if (i >= 0 && i < defs.length - 1 && i !== 7 && n.status !== 'running') addPulse(n.id, defs[i + 1].id, col, 0.8);
  }
}
function onRisk(r) {
  risk = r;
  coreTarget = r.score;
  const tl = r.tier.toLowerCase();
  $('score').textContent = r.score.toFixed(2);
  $('tier').textContent = r.tier; $('tier').className = 'tierpill ' + tl;
  $('tierName').textContent = TIERNAME[r.tier];
  $('needle').style.left = `calc(${(Math.min(0.995, r.score) * 100).toFixed(1)}% - 2px)`;
  $('coreScore').textContent = r.score.toFixed(2);
  $('coreTier').textContent = `${r.tier} · ${TIERNAME[r.tier]}`; $('coreTier').className = 'ct ' + tl;
  $('why').textContent = `last update: ${r.why} · fusion ${r.fusion_ms} ms · prior b = −3.0` + (r.tier !== r.tier_from_score ? ` · score band ${r.tier_from_score}, raised by hard rule` : '');
  const rows = r.contributions.map((c) => `<div class="reason${c.group === 'content' && r.content_capped ? ' capped' : ''}"><span class="w ${c.group === 'content' ? 'c' : ''}">+${c.logodds.toFixed(2)}</span><span>${esc(c.el)}<div class="en">${esc(c.en)}${c.group === 'content' ? ' · call content' : ''}</div></span></div>`);
  const rules = r.hard_rules.map((h) => `<div class="rule">▲ ${esc(h.el)}<div class="dim small">${esc(h.en)}</div></div>`);
  const cap = r.content_capped ? `<div class="cap">content cap: call content can lift the score to T2 at most, never to a hold/block (counted ${r.content_applied.toFixed(2)} of ${r.content_logodds.toFixed(2)} log-odds)</div>` : '';
  $('reasons').innerHTML = rules.join('') + cap + (rows.join('') || '<div class="dim">prior only · no evidence yet</div>');
  const chip = $('callchip'); chip.classList.toggle('safe', r.score < 0.3);
}
let txBytesShown = 0;
const partialEls = {};
function onTranscript(m) {
  const box = $('transcript');
  box.classList.remove('wiped');
  let el = partialEls[m.role + m.utt];
  if (!el) { el = document.createElement('div'); partialEls[m.role + m.utt] = el; box.appendChild(el); }
  el.className = 'l ' + m.role + (m.final ? '' : ' partial');
  el.innerHTML = `<span class="who">${m.role === 'caller' ? 'CALLER ›' : 'CUSTOMER ›'}</span><span class="txt">${esc(m.text)}</span>` +
    (m.final ? `<span class="lat">${(m.delay_ms / 1000).toFixed(1)} s · asr ${m.asr_ms} ms</span>` : ' <span class="cursor"></span>');
  if (m.final) delete partialEls[m.role + m.utt];
  if (m.final) highlight(el);
  box.scrollTop = box.scrollHeight;
  while (box.children.length > 120) box.removeChild(box.firstChild);
}
const cueEvidence = [];
function highlight(el) {
  const t = el.querySelector('.txt'); if (!t) return;
  for (const ev of cueEvidence) {
    const words = ev.split(/\s+/).filter((w) => w.length > 2).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    if (!words.length) continue;
    t.innerHTML = t.innerHTML.replace(new RegExp(`(${words.join('|')})`, 'gu'), '<mark>$1</mark>');
  }
}
function onCue(m) {
  cueEvidence.push(m.evidence);
  [...$('transcript').querySelectorAll('.l.caller:not(.partial)')].slice(-3).forEach((el) => { const t = el.querySelector('.txt'); t.textContent = t.textContent; highlight(el); });
  logLine(`cue ${m.code.replace('cue_', '')} (+${(m.w * m.confidence).toFixed(2)}) “${m.evidence}” · ${m.en}`, 'warn', m.rel, true);
}
function onApi(a) {
  const box = $('apilog');
  const el = document.createElement('div');
  const sc = String(a.status)[0];
  el.className = 'l';
  el.innerHTML = `<span>${esc(a.method)}</span><span class="p" title="${esc(a.path)} ${esc(a.note || '')}">${esc(a.path)}${a.note ? ' <span class="dim">' + esc(a.note) + '</span>' : ''}</span><span class="s${sc}">${esc(a.status)}</span><span class="dim">${a.ms < 10 ? a.ms.toFixed(1) : Math.round(a.ms)} ms</span>${a.mock ? '<span class="m">MOCK</span>' : '<span class="r">REAL</span>'}`;
  box.appendChild(el); box.scrollTop = box.scrollHeight;
  while (box.children.length > 200) box.removeChild(box.firstChild);
}
const fmtRel = (r) => { r = Math.max(0, r || 0); return `+${String(Math.floor(r / 60)).padStart(2, '0')}:${(r % 60).toFixed(1).padStart(4, '0')}`; };
function logLine(msg, level, rel, evidence) {
  const box = $('eventlog');
  const el = document.createElement('div');
  el.className = 'l' + (evidence ? ' evid' : '');
  el.innerHTML = `<span class="ts">${fmtRel(rel)}</span><span class="${level || ''}">${esc(msg)}</span>`;
  box.appendChild(el); box.scrollTop = box.scrollHeight;
  while (box.children.length > 300) box.removeChild(box.firstChild);
}
const tlEvents = [];
function onTimeline(m) {
  const el = document.createElement('div');
  el.innerHTML = `<span class="t">${fmtRel(m.rel)}</span><span class="k-${m.kind}">${esc(m.label)}</span>`;
  $('timeline').appendChild(el); $('timeline').scrollTop = 1e9;
  tlEvents.push(m); drawTrack();
}
function drawTrack() {
  const tr = $('track'); const max = Math.max(60, ...tlEvents.map((e) => e.rel || 0)) * 1.05;
  const colors = { bad: '#ff5f5f', warn: '#ffc94d', ok: '#7fd3e0', pay: '#c7b3ff', call: '#ffffff', info: '#8a9a9f' };
  tr.innerHTML = tlEvents.map((e) => `<i style="left:${(e.rel || 0) / max * 100}%;background:${colors[e.kind] || colors.info};color:${colors[e.kind] || colors.info}" title="${esc(e.label)}"></i>`).join('') +
    [0, 0.25, 0.5, 0.75, 1].map((f) => `<span style="left:${f * 100}%">${Math.round(f * max)}s</span>`).join('');
}
function onState(s) {
  callState = s; scenario = s.scenario || scenario;
  const chip = $('callchip');
  chip.className = 'chip ' + s.state;
  if (s.state === 'connected' && !t0) t0 = Date.now();
  if (s.state !== 'connected') t0 = 0;
  chip.textContent = `${s.state === 'connected' ? '●' : '○'} ${s.state.toUpperCase()}${s.call_id ? ' · ' + s.call_id : ''} · Call ${s.scenario} · ${s.caller_id}`;
  $('phones').innerHTML = `phones: caller <span class="${s.phones.includes('caller') ? 'ok' : 'bad'}">${s.phones.includes('caller') ? '●' : '○'}</span> · customer <span class="${s.phones.includes('customer') ? 'ok' : 'bad'}">${s.phones.includes('customer') ? '●' : '○'}</span> · consent: ${s.consent.join(', ') || '—'}`;
  document.querySelectorAll('#scen .btn').forEach((b) => b.classList.toggle('sel', b.dataset.s === scenario));
}
function onPayment(p) {
  payments[p.id] = p;
  const list = Object.values(payments);
  $('payments').innerHTML = list.map((x) => `<div class="pay"><span class="t${x.tier.slice(1)}">${x.tier}</span> ${eur(x.amount)} → ${esc(x.name)} <span class="dim">${esc(x.iban.slice(0, 9))}…</span><br>
    <span class="${x.status === 'held' || x.status === 'blocked' ? 'bad' : x.status === 'completed' ? 'ok' : 'warn'}">${x.status.toUpperCase()}</span> · score ${x.score.toFixed(2)}${x.vop ? ' · VoP ' + x.vop.result : ''}${x.ref ? ' · ref ' + esc(x.ref) : ''}
    ${x.status === 'held' ? `<br><button class="btn ok" data-r="${x.id}" type="button">release (after call-back)</button><button class="btn bad" data-c="${x.id}" type="button">cancel</button>` : ''}</div>`).join('') || 'none yet';
  $('payments').querySelectorAll('[data-r]').forEach((b) => b.onclick = () => send({ op: 'release', id: b.dataset.r }));
  $('payments').querySelectorAll('[data-c]').forEach((b) => b.onclick = () => send({ op: 'cancel', id: b.dataset.c }));
}
let payments = {};
function onWipe(w) {
  $('transcript').classList.add('wiped');
  setTimeout(() => { $('transcript').innerHTML = '<div class="l dim">— transcript wiped from memory —</div>'; $('transcript').classList.remove('wiped'); }, 1500);
  cueEvidence.length = 0;
  for (const k in partialEls) delete partialEls[k];
  // transcript-derived text elsewhere on the page goes too
  document.querySelectorAll('#eventlog .evid').forEach((el) => { el.lastChild.textContent = el.lastChild.textContent.replace(/“[^”]*”/g, '“(wiped)”'); });
  const llm = document.querySelector('#nl-llm .ev'); if (llm && nodes.llm?.status !== 'skip') llm.textContent = '(wiped)';
  const kb = (b) => b.toLocaleString('en-GB') + ' B';
  $('wipe').innerHTML = `<button class="x" type="button" onclick="this.parentNode.hidden=true">[x]</button>
    <h3>✓ Audio buffers and transcript wiped from memory. Nothing written to disk.</h3>
    <div class="kv"><span>audio ring buffers zeroed (2 speakers)</span><b>${kb(w.ring_bytes)}</b>
    <span>transcript text dropped (${w.segments} segments)</span><b>${kb(w.transcript_bytes)}</b>
    <span>cue evidence + LLM notes dropped</span><b>${kb(w.cue_evidence_bytes + w.llm_bytes)}</b>
    <span class="acc">total cleared</span><b class="acc">${kb(w.total_cleared_bytes)}</b>
    <span class="dim">audio that streamed through (never stored)</span><b class="dim">${kb(w.audio_processed_bytes)}</b>
    <span class="dim">kept: score, tier, reason codes, timestamps, hashed payee</span><b class="dim">audit.jsonl</b></div>`;
  $('wipe').hidden = false;
  logLine(`memory wipe · ${kb(w.total_cleared_bytes)} cleared · ${w.history_events_purged} replay events purged`, 'ok', w.rel);
}
function resetView() {
  nodes = {}; payments = {}; tlEvents.length = 0; cueEvidence.length = 0;
  ['transcript', 'apilog', 'eventlog', 'timeline'].forEach((id) => $(id).innerHTML = '');
  $('payments').textContent = 'none yet'; $('wipe').hidden = true; drawTrack();
}
function onSnapshot(s) {
  defs = s.node_defs;
  resetView();
  document.querySelectorAll('.nl').forEach((el) => el.remove());
  ensureCore(); layout();
  for (const d of defs) onNode(s.nodes[d.id] || { id: d.id, status: 'pending', evidence: '', mock: d.mock }, true);
  onState(s.state);
  bocStatus(s.boc);
  const stt = s.stt.label.includes('parakeet') ? 'parakeet-el + whisper-small · CPU' : s.stt.label;
  $('sttStat').textContent = `STT: ${stt}${s.stt.ready ? '' : ' (loading…)'}`; $('sttStat').title = s.stt.label;
  $('llmStat').textContent = s.llm.enabled ? `LLM: ${s.llm.model}` : 'LLM: off';
  for (const ev of s.history) dispatch(ev, true);
  if (s.risk) onRisk(s.risk); else onRisk({ score: 0.047, tier: 'T0', tier_from_score: 'T0', contributions: [], hard_rules: [], why: 'idle', fusion_ms: 0, content_capped: false });
  (s.payments || []).forEach(onPayment);
  syncDevice(s.device || {}); syncClock(s.clock);
  if (s.sme) {
    onSme(s.sme);
    if (firstSnap && s.sme.loaded) $('sme').hidden = false;
    if (!$('sme').hidden && !s.sme.loaded) send({ op: 'sme', act: 'load' });   // opened before the socket was up
  }
  firstSnap = false;
}
function bocStatus(b) {
  const real = b.mode === 'real';
  $('bocStat').innerHTML = `BoC: ${real ? '<span class="tag-real">REAL SANDBOX</span>' : '<span class="tag-mock">MOCK MODE</span>'}` +
    (real ? '' : ` <span class="dim" title="${esc(b.reason)}">${b.reason.includes('401') ? '(sandbox 401)' : ''}</span>`) +
    (b.mode === 'real-pending' ? ' <a href="/boc/connect" target="_blank">connect ▸</a>' : '') +
    (b.mode === 'real' ? ' <a href="/boc/connect" target="_blank" title="new sandbox subscription: resets its request cap (login 999999 / 112233)">renew ▸</a>' : '');
}
function syncDevice(d) { document.querySelectorAll('#dev input').forEach((i) => { i.checked = !!d[i.dataset.k]; }); }
function syncClock(h) { document.querySelectorAll('#clk .btn').forEach((b) => b.classList.toggle('sel', String(h ?? '') === b.dataset.h)); }

function dispatch(ev, replay) {
  switch (ev.type) {
    case 'node': return onNode(ev, replay);
    case 'risk': return onRisk(ev);
    case 'transcript': return onTranscript(ev);
    case 'cue': return onCue(ev);
    case 'api': return onApi(ev);
    case 'log': return logLine(ev.msg, ev.level, ev.rel);
    case 'timeline': return onTimeline(ev);
    case 'state': if (!replay && ev.state.state === 'armed' && callState.state !== 'armed') { resetView(); for (const d of defs) onNode({ id: d.id, status: 'pending', evidence: '', mock: d.mock }, true); onRisk({ score: 0.047, tier: 'T0', tier_from_score: 'T0', contributions: [], hard_rules: [], why: 'armed', fusion_ms: 0 }); }
      return onState(ev.state);
    case 'wipe': return replay ? null : onWipe(ev);
    case 'payment': return onPayment(ev.payment);
    case 'device': return syncDevice(ev.device);
    case 'clock': return syncClock(ev.hour);
    case 'boc': return bocStatus(ev);
    case 'sme': return onSme(ev.sme);
  }
}

// ------------------------------------------------------------------ SME mode (supplier batch)
let sme = null, smeSel = null, firstSnap = true;
const smeCalling = {};
const SME_ST = { pending: '· pending', ready: '✓ ready', check: '! confirm new payee', needs_2nd: '◐ needs 2nd approver',
  locked: '■ locked · verify by phone', blocked: '✗ blocked', sent: '✓ sent' };
const RANK = { T0: 0, T1: 1, T2: 2, T3: 3, T4: 4 };
const shortIban = (i) => { const c = String(i).replace(/ /g, ''); return `${c.slice(0, 4)} ${c.slice(4, 8)} … ${c.slice(-4)}`; };
function ibanBadge(l) {
  if (!l.supplier_id) return '<span class="badge new">NEW PAYEE</span>';
  if (l.verified === 'not_changed') return '<span class="badge fix">RESTORED</span>';
  if (l.iban !== l.iban_on_file) return '<span class="badge chg">CHANGED</span>';
  return '<span class="badge file">on file</span>';
}
function onSme(st) { sme = st; renderSme(); }
function renderSme() {
  const st = sme; if (!st) return;
  $('smeCo').textContent = st.company.name;
  $('smeMeta').innerHTML = `supplier batch <b>${esc(st.batch_id)}</b> · ${st.lines.length} lines · ${eur(st.total)} · Jinius e-invoices <span class="tag-mock">MOCK</span> → BoC B2B bulk payment <span class="tag-mock">MOCK</span> · same engine as retail`;
  $('smeApprover').innerHTML = `approver: <b>${esc(st.company.approver.name)}</b> <span class="dim">(${esc(st.company.approver.role)})</span>` +
    (st.on_call ? ` · <span class="bad">● ${esc(st.on_call_why)}</span>` : '');
  document.querySelectorAll('#sme [data-sk]').forEach((i) => { i.checked = !!st.toggles[i.dataset.sk]; });
  $('smeReview').textContent = st.reviewed ? 're-run checks ▸' : 'review with Lemon ▸';
  $('smeReview').disabled = !!st.submitted;
  if (st.reviewed && !st.lines.some((l) => l.id === smeSel)) {
    smeSel = [...st.lines].sort((a, b) => (RANK[b.tier] ?? -1) - (RANK[a.tier] ?? -1) || (b.score || 0) - (a.score || 0))[0].id;
  }
  if (!st.reviewed) smeSel = null;
  $('smeTable').tBodies[0].innerHTML = st.lines.map((l) => `<tr data-l="${l.id}" class="${l.id === smeSel ? 'sel' : ''}">
    <td class="dim">${l.n}</td><td class="payee" title="${esc(l.payee)}">${esc(l.payee)}</td><td class="dim">${esc(l.invoice)}</td>
    <td>${esc(shortIban(l.iban))}${ibanBadge(l)}</td><td class="num">${eur(l.amount)}</td>
    <td class="num">${l.score != null ? l.score.toFixed(2) : '–'}</td><td>${l.tier ? `<span class="t${l.tier[1]}">${l.tier}</span>` : '<span class="dim">–</span>'}</td>
    <td><span class="st-${l.status}">${SME_ST[l.status] || l.status}${l.approved2 && l.status !== 'needs_2nd' ? ' <span class="dim">(2nd ✓)</span>' : ''}</span></td></tr>`).join('');
  $('smeTable').tBodies[0].querySelectorAll('tr').forEach((tr) => tr.onclick = () => {
    smeSel = tr.dataset.l; renderSme(); if (sme.reviewed) send({ op: 'sme', act: 'select', line: smeSel });
  });
  const l = st.lines.find((x) => x.id === smeSel);
  $('smeDetail').innerHTML = l ? smeDetail(st, l) : `<div><h3>Before ${esc(st.company.approver.name)} releases the batch</h3>
    <p class="dim">Lemon checks every line against the supplier's verified profile (IBAN and phone number on file), the name check (VoP), the shared mule list and that supplier's own invoice history. It also checks whether the approver is on a call right now. A supplier IBAN change is never trusted from an email.</p></div>
    <div class="dim small"><p>Kept: score, tier, reason codes, hashed payee (audit.jsonl).</p><p>Tiers here: T0 ready · T1 confirm · T2 second approver · T3 locked until verified by phone · T4 blocked.</p></div>`;
  $('smeDetail').querySelectorAll('[data-call]').forEach((b) => b.onclick = () => { smeCalling[b.dataset.call] = true; renderSme(); });
  $('smeDetail').querySelectorAll('[data-v]').forEach((b) => b.onclick = () => send({ op: 'sme', act: 'verify', line: b.dataset.line, outcome: b.dataset.v }));
  const n = (s) => st.lines.filter((x) => x.status === s).length;
  const need2 = n('needs_2nd');
  $('smeReq2').disabled = !need2 || st.second_requested || !!st.submitted;
  $('smeOk2').disabled = !need2 || !st.second_requested;
  $('smeSubmit').disabled = !st.reviewed || !!st.submitted || !(n('ready') + n('check'));
  const sub = st.submitted;
  $('smeStatus').innerHTML = sub ? `<span class="ok">✓ bulk ${esc(sub.bulk_id)} ${esc(sub.status)} · ${sub.lines} lines ${eur(sub.total)} sent</span>` +
      (sub.held ? ` · <span class="bad">${sub.held} held back (${eur(sub.held_total)})</span>` : ' · nothing held back')
    : st.reviewed ? `<span class="ok">${n('ready') + n('check')} ready</span> · <span class="warn">${need2} 2nd approver</span> · <span class="t3">${n('locked')} locked</span>` + (n('blocked') ? ` · <span class="bad">${n('blocked')} blocked</span>` : '') : '';
}
function smeDetail(st, l) {
  const sec = st.company.second;
  const vop = l.vop ? esc(l.vop.result) + (l.vop.suggested_name ? ` · holder “${esc(l.vop.suggested_name)}”` : '') : '–';
  const left = `<h3>line ${l.n} · ${esc(l.payee)} · ${eur(l.amount)} <span class="t${(l.tier || 'T0')[1]}">${l.tier || ''}</span> <span class="dim small">${l.score != null ? l.score.toFixed(2) : ''}</span></h3>
    <div class="kv"><span>invoice</span><span>${esc(l.invoice)} · ${esc((l.facts || [])[0] || '')}</span>
    <span>IBAN to pay</span><span>${esc(l.iban)}${ibanBadge(l)}</span>` +
    (l.supplier_id ? `<span>IBAN on file</span><span>${esc(l.iban_on_file)} <span class="dim">· since ${l.since}</span></span><span>phone on file</span><span>${esc(l.phone_on_file)}</span>` : '') +
    `<span>name check</span><span class="${l.vop && l.vop.result !== 'MATCH' ? 'bad' : ''}">${vop} <span class="tag-mock">MOCK</span></span></div>`;
  const right = [];
  if (l.change && !l.verified) right.push(`<div class="mail">✉ ${esc(l.change.requested)} · ${esc(l.change.via)}<br>${esc(l.change.text_en)}</div>`);
  if (l.new_beneficiary) right.push(`<div class="mail" style="border-color:var(--warn);color:#ffe3a3;background:rgba(255,201,77,.05)">+ ${esc(l.new_beneficiary)}: not in the supplier master data. Confirm it is expected.</div>`);
  if (l.status === 'locked' && l.supplier_id) {
    right.push(`<div class="verify">Verify on the number <b>on file</b>: <b class="acc">☏ ${esc(l.phone_on_file)}</b>
      <div class="never">✗ never the number in the email (${esc(l.change?.phone_in_email || '')})</div>` +
      (smeCalling[l.id] ? `<div class="dim small" style="margin-top:4px">on the call, the supplier says:</div>
        <button type="button" class="btn bad" data-line="${l.id}" data-v="not_changed">“we did NOT change banks”</button><button type="button" class="btn" data-line="${l.id}" data-v="confirmed">“yes, we changed”</button>`
        : `<button type="button" class="btn ok" data-call="${l.id}">☏ call ${esc(l.phone_on_file)}</button>`) + '</div>');
  }
  if (l.verified === 'not_changed') right.push(`<div class="done">✓ Verified on ${esc(l.phone_on_file)}: the supplier did NOT change banks. The fake IBAN is rejected and reported to the shared mule list (hashed). The invoice goes to the IBAN on file.</div>`);
  if (l.verified === 'confirmed') right.push(`<div class="done">✓ Change confirmed on the number on file · supplier master data updated.</div>`);
  if (l.status === 'needs_2nd') right.push(`<div class="verify">Second approver needed: <b>${esc(sec.name)}</b> <span class="dim">(${esc(sec.role)})</span>${st.second_requested ? ' · <span class="warn">request sent (mock push)</span>' : ''}<div class="dim small">${esc(st.company.approver.name)} is on a call and this amount is above normal for this supplier.</div></div>`);
  if (l.status === 'blocked') right.push(`<div class="mail">✗ Blocked: removed from the batch and the fraud team alerted (mock).</div>`);
  if (!right.length) right.push(l.status === 'sent' ? '<div class="done">✓ sent in the bulk payment</div>' : `<div class="done">✓ Nothing unusual: matches the supplier's verified profile and history.</div>`);
  right.push('<div class="dim small">reasons and rules: right panel →</div>');
  return `<div>${left}</div><div>${right.join('')}</div>`;
}
$('smeOpen').onclick = () => { $('sme').hidden = false; if (!sme?.loaded) send({ op: 'sme', act: 'load' }); };
$('smeClose').onclick = () => { $('sme').hidden = true; };
$('smeReset').onclick = () => { for (const k in smeCalling) delete smeCalling[k]; smeSel = null; send({ op: 'sme', act: 'reset' }); send({ op: 'sme', act: 'load' }); };
$('smeReview').onclick = () => send({ op: 'sme', act: 'review' });
$('smeReq2').onclick = () => send({ op: 'sme', act: 'request_second' });
$('smeOk2').onclick = () => send({ op: 'sme', act: 'second_approves' });
$('smeSubmit').onclick = () => send({ op: 'sme', act: 'submit' });
document.querySelectorAll('#sme [data-sk]').forEach((i) => i.onchange = () => send({ op: 'sme', act: 'toggle', key: i.dataset.sk, on: i.checked }));

// ------------------------------------------------------------------ ws + controls
function connect() {
  ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws/dashboard');
  ws.onopen = () => { $('live').textContent = '● live'; $('live').className = 'on'; };
  ws.onclose = () => { $('live').textContent = '○ offline'; $('live').className = 'bad'; setTimeout(connect, 1500); };
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.type === 'snapshot') onSnapshot(m); else dispatch(m, false); };
}
const send = (o) => ws && ws.readyState === 1 && ws.send(JSON.stringify(o));
document.querySelectorAll('#scen .btn').forEach((b) => b.onclick = () => { scenario = b.dataset.s; document.querySelectorAll('#scen .btn').forEach((x) => x.classList.toggle('sel', x === b)); });
$('arm').onclick = () => { $('sme').hidden = true; send({ op: 'arm', scenario, caller_id: $('cid').value, lang: $('lang').value }); };
$('end').onclick = () => send({ op: 'end' });
document.querySelectorAll('#dev input').forEach((i) => i.onchange = () => send({ op: 'device', key: i.dataset.k, on: i.checked }));
document.querySelectorAll('#clk .btn').forEach((b) => b.onclick = () => send({ op: 'clock', hour: b.dataset.h === '' ? null : Number(b.dataset.h) }));
$('bocStat').addEventListener('click', (e) => { if (e.target.tagName !== 'A') send({ op: 'boc_probe' }); });
setInterval(() => { $('clock').textContent = new Date().toLocaleTimeString('en-GB'); if (t0 && callState.state === 'connected') $('callchip').textContent = $('callchip').textContent.replace(/ · \d\d:\d\d$/, '') + ' · ' + new Date(Date.now() - t0).toISOString().slice(14, 19); }, 1000);

ensureCore(); layout(); connect(); requestAnimationFrame(frame);
