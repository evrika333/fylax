// Lemon · the right-hand side of the split view: 7 behavioural levels, a behaviour map and
// "what to do now". Fed by the same /ws/dashboard stream as the bank view (/dashboard).
// The levels, patterns and actions are data in levels.js. No browser storage is used; caller
// quotes live only in this page's memory and are dropped on the wipe event.
import { LEVELS, PATTERNS, ACTIONS } from './levels.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const eur = (n) => '€' + Number(n).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const emit = (name, detail) => window.dispatchEvent(new CustomEvent(name, { detail }));
const TIERNAME = { T0: 'no action', T1: 'gentle nudge', T2: 'questions + cooling-off', T3: 'payment on hold', T4: 'payment blocked' };
const LV = Object.fromEntries(LEVELS.map((l) => [l.n, l]));
const tierN = (t) => Number(String(t || 'T0')[1]) || 0;

// ------------------------------------------------------------------ state for the current call
let ws, callState = {}, t0 = 0, scenario = 'B', payments = {}, device = {}, registry = null, risk = null, maxTier = 'T0';
let level = 1, shownLevel = 0;
const riskCodes = new Set();      // signal codes in the latest risk update
const seen = new Map();           // pattern id -> { rel, live }
const quotes = {};                // signal code -> latest caller quote (RAM only)
const done = new Set();           // action keys the user already did
const feed = [];
let lastSaid = '';
function resetCall() {
  riskCodes.clear(); seen.clear(); done.clear(); feed.length = 0; payments = {}; registry = null; risk = null; maxTier = 'T0'; device = {};   // a new call starts from a blank state on the server too
  for (const k in quotes) delete quotes[k];
  lastSaid = ''; $('said').hidden = true; $('wipe').hidden = true;
  renderPayments();
}
const relNow = (ev) => (typeof ev?.rel === 'number' ? ev.rel : t0 ? (Date.now() - t0) / 1000 : 0);
const fmtRel = (r) => { r = Math.max(0, r || 0); return `${String(Math.floor(r / 60)).padStart(2, '0')}:${String(Math.floor(r % 60)).padStart(2, '0')}`; };

// signals present right now: the risk model's + the ones read straight from call/device/payment state
function liveSignals() {
  const s = new Set(riskCodes);
  if (['ringing', 'connected'].includes(callState.state)) s.add('call_live');
  if (registry === 'pass') s.add('call_verified');
  if (device.remote_app || device.screen_share) s.add('remote_access');
  if (device.remote_app) s.add('remote_app');
  if (device.screen_share) s.add('screen_share');
  if (device.boc_sms_link) s.add('boc_sms_link');
  if (device.app_opened_mid_call) s.add('app_opened_mid_call');
  const pays = Object.values(payments);
  if (pays.some((p) => p.status === 'completed' && tierN(p.tier) === 0)) s.add('payment_ok');
  if (pays.some((p) => p.status === 'held' || p.status === 'blocked') || tierN(maxTier) >= 3) s.add('payment_held');
  if (risk?.hard_rules?.length) s.add('rule_hit');
  return s;
}

// ------------------------------------------------------------------ evaluate patterns -> level
function evaluate(replay, ev) {
  const live = liveSignals();
  for (const p of PATTERNS) {
    const cleared = (p.unless || []).some((c) => live.has(c));
    if (cleared) { seen.delete(p.id); continue; }   // e.g. the "unexpected" call turned out to be the bank
    const on = p.signals.some((c) => live.has(c));
    const st = seen.get(p.id);
    if (on && !st) {
      seen.set(p.id, { rel: relNow(ev), live: true, fresh: !replay });
      addFeed({ rel: relNow(ev), lv: p.level, text: p.label, ok: p.level === 1 });
    } else if (st) {
      if (st.live && !on && p.level > 1) addFeed({ rel: relNow(ev), lv: p.level, text: `${p.label}: stopped`, ok: true });
      st.live = on;
    }
  }
  let lv = 1;
  for (const p of PATTERNS) if (seen.has(p.id) && p.level > lv) lv = p.level;
  if (tierN(maxTier) >= 3) lv = Math.max(lv, 6);
  if (tierN(maxTier) >= 4) lv = 7;
  if (lv !== level && !replay && lv > level) addFeed({ rel: relNow(ev), lv, text: `now at level ${lv} · ${LV[lv].name}`, up: true });
  level = lv;
  render(replay);
}

// ------------------------------------------------------------------ render: level + ladder
function renderLevel(replay) {
  const L = LV[level];
  document.documentElement.style.setProperty('--lc', L.color);
  $('lvBadge').style.setProperty('--lc', L.color);
  $('lvNum').textContent = level;
  $('lvName').innerHTML = `${esc(L.name)}<span>${esc(L.el)}</span>`;
  $('lvLine').textContent = L.line;
  if (!replay && shownLevel && level !== shownLevel) { const b = $('lvBadge'); b.classList.remove('up'); void b.offsetWidth; b.classList.add('up'); }
  shownLevel = level;
  $('ladder').innerHTML = LEVELS.map((l) => `<li style="--c:${l.color}" class="${l.n < level ? 'reached' : l.n === level ? 'current' : l.n === level + 1 ? 'next' : ''}">` +
    `<b>${l.n} · ${esc(l.name)}</b><i>${esc(l.el)}</i></li>`).join('');
  const r = risk;
  $('bankRisk').innerHTML = r ? `<b>bank risk ${r.score.toFixed(2)} · ${esc(r.tier)}</b>${esc(TIERNAME[r.tier] || '')}` : '<b>bank risk —</b>waiting for a call';
}

// ------------------------------------------------------------------ render: behaviour map
const nodes = {};   // id -> element
function buildMap() {
  const box = $('mapNodes');
  box.innerHTML = '';
  const you = document.createElement('div');
  you.className = 'm-you'; you.id = 'mYou';
  you.innerHTML = `${$('top').querySelector('.lemon-logo')?.outerHTML || ''}<b>you</b>`;
  box.appendChild(you); nodes.you = you;
  for (const l of LEVELS) {
    const h = document.createElement('div');
    h.className = 'm-hub'; h.style.setProperty('--c', l.color);
    h.innerHTML = `<i>${l.n}</i><span>${esc(l.name)}</span>`; h.title = `level ${l.n} · ${l.name}`;
    box.appendChild(h); nodes['L' + l.n] = h;
  }
  for (const p of PATTERNS) {
    const el = document.createElement('div');
    el.className = 'm-leaf'; el.dataset.p = p.id; el.style.setProperty('--c', LV[p.level].color);
    el.innerHTML = `<b>${esc(p.label)}</b><span class="mq"></span>`;
    el.title = `level ${p.level} · ${LV[p.level].name}\n${p.label}: ${p.hint}`;
    box.appendChild(el); nodes[p.id] = el;
  }
  layoutMap();
}

let geo = null;
function layoutMap() {
  const map = $('map'), W = map.clientWidth, H = map.clientHeight;
  if (!W || !H) return;
  const leaves = PATTERNS.map((p) => nodes[p.id]);
  // sizes: normal, then smaller, then tiny; one empty slot between levels when there's room
  let slots, gaps = false;
  for (const [sz, g] of [['m', true], ['m', false], ['s', true], ['s', false], ['xs', true], ['xs', false]]) {
    map.dataset.sz = sz;
    const lw = Math.max(...leaves.map((el) => el.offsetWidth)), lh = Math.max(...leaves.map((el) => el.offsetHeight)) + 2;
    slots = perimeterSlots(W, H, lw, lh, sz === 'm' ? 10 : 6);
    gaps = g;
    if (slots.length >= PATTERNS.length + (g ? LEVELS.length : 0)) break;
  }
  if (slots.length < PATTERNS.length) {   // still too small: grow the map (the panel scrolls), the ResizeObserver lays it out again
    const lw = Math.max(...leaves.map((el) => el.offsetWidth)), lh = Math.max(...leaves.map((el) => el.offsetHeight)) + 2;
    const nt = Math.max(1, Math.floor((W - 8 + 6) / (lw + 6))), ns = Math.ceil((PATTERNS.length + 2 - 2 * nt) / 2);
    const need = Math.ceil(2 * (lh + 10) + ns * (lh + 6) + 8);
    map.style.minHeight = need + 'px';
    if (!document.body.classList.contains('stack') && innerWidth > 1240) $('dash').style.gridTemplateRows = `auto ${need + $('mapBox').offsetHeight - H}px auto`;
    return;
  }
  // items in level order with one empty slot between levels when there's room
  const items = [];
  for (const l of LEVELS) {
    PATTERNS.filter((p) => p.level === l.n).forEach((p) => items.push(p));
    if (gaps) items.push(null);
  }
  const pos = {};
  items.forEach((p, j) => { if (p) pos[p.id] = slots[Math.floor((j * slots.length) / items.length)] || slots[slots.length - 1]; });
  const cx = W / 2, cy = H / 2;
  pos.you = { x: cx, y: cy };
  // hubs sit between the centre and their leaves; pull them further in if they still collide
  let best = null;
  map.classList.remove('mini');
  for (const [f, mini] of [[0.5], [0.44], [0.38], [0.56], [0.5, 1], [0.42, 1], [0.6, 1]]) {
    if (mini) map.classList.add('mini');   // last resort: hubs show only their number (names are on the ladder)
    const tryPos = { ...pos };
    for (const l of LEVELS) {
      const ps = PATTERNS.filter((p) => p.level === l.n).map((p) => pos[p.id]);
      const mx = ps.reduce((a, b) => a + b.x, 0) / ps.length, my = ps.reduce((a, b) => a + b.y, 0) / ps.length;
      tryPos['L' + l.n] = { x: cx + (mx - cx) * f, y: cy + (my - cy) * f };
    }
    const left = relaxHubs(tryPos, W, H);
    if (!best || left < best.left) best = { left, tryPos };
    if (!left) break;
  }
  Object.assign(pos, best.tryPos);
  for (const id in pos) { const el = nodes[id]; if (el) { el.style.left = pos[id].x + 'px'; el.style.top = pos[id].y + 'px'; } }
  geo = { pos, W, H };
  drawEdges();
}
// push level hubs apart until none overlaps another hub or the centre node (small boxes crowd them)
function relaxHubs(pos, W, H) {
  const fixed = new Set(['you', ...PATTERNS.map((p) => p.id)]);
  const ids = ['you', ...PATTERNS.map((p) => p.id), ...LEVELS.map((l) => 'L' + l.n)];
  const size = Object.fromEntries(ids.map((id) => [id, { w: nodes[id].offsetWidth + 10, h: nodes[id].offsetHeight + 8 }]));
  for (let it = 0; it < 120; it++) {
    let moved = false;
    for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
      if (fixed.has(ids[i]) && fixed.has(ids[j])) continue;
      const a = pos[ids[i]], b = pos[ids[j]], sa = size[ids[i]], sb = size[ids[j]];
      const ox = (sa.w + sb.w) / 2 - Math.abs(a.x - b.x), oy = (sa.h + sb.h) / 2 - Math.abs(a.y - b.y);
      if (ox <= 0 || oy <= 0) continue;
      moved = true;
      if (fixed.has(ids[i]) && ids[i] !== 'you') {   // a hub on a leaf slides toward the centre
        const vx = W / 2 - b.x, vy = H / 2 - b.y, d = Math.hypot(vx, vy) || 1;
        b.x += (vx / d) * 6; b.y += (vy / d) * 6; continue;
      }
      // move along the axis that needs less; the centre node never moves
      const horiz = (it < 40 ? ox < oy * 1.5 : ox < oy), dx = Math.sign(b.x - a.x || 1), dy = Math.sign(b.y - a.y || 1);
      const k = fixed.has(ids[i]) ? [0, 1] : [0.5, 0.5];
      if (horiz) { a.x -= dx * ox * k[0]; b.x += dx * ox * k[1]; } else { a.y -= dy * oy * k[0]; b.y += dy * oy * k[1]; }
    }
    for (const id of ids.filter((x) => !fixed.has(x))) { const p = pos[id], z = size[id]; p.x = Math.min(W - z.w / 2, Math.max(z.w / 2, p.x)); p.y = Math.min(H - z.h / 2, Math.max(z.h / 2, p.y)); }
    if (!moved) return 0;
  }
  let left = 0;
  for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
    if (fixed.has(ids[i]) && fixed.has(ids[j])) continue;
    const a = pos[ids[i]], b = pos[ids[j]], sa = size[ids[i]], sb = size[ids[j]];
    if ((sa.w + sb.w) / 2 - 10 > Math.abs(a.x - b.x) && (sa.h + sb.h) / 2 - 8 > Math.abs(a.y - b.y)) left++;
  }
  return left;
}
// slots around a rounded rectangle, clockwise from the top centre: rows of leaves on top and
// bottom, columns on the sides, so labels never overlap
function perimeterSlots(W, H, lw, lh, gap) {
  const mx = lw / 2 + 4, my = lh / 2 + 4;
  const nt = Math.max(1, Math.floor((W - 8 + gap) / (lw + gap)));
  const y0 = lh + 4 + gap, span = H - 2 * y0;   // the sides, between the top and bottom rows
  const ns = Math.max(0, Math.floor((span + gap) / (lh + gap)));
  const row = (y, n) => Array.from({ length: n }, (_, i) => ({ x: n === 1 ? W / 2 : mx + (i * (W - 2 * mx)) / (n - 1), y }));
  const col = (x, n) => Array.from({ length: n }, (_, i) => ({ x, y: y0 + ((i + 0.5) * span) / n }));
  const top = row(my, nt), bottom = row(H - my, nt).reverse(), right = col(W - mx, ns), left = col(mx, ns).reverse();
  const ring = [...top, ...right, ...bottom, ...left];
  const start = Math.floor(nt / 2);
  return [...ring.slice(start), ...ring.slice(0, start)];
}
function drawEdges() {
  if (!geo) return;
  const { pos } = geo, cur = level, svg = $('mapEdges');
  const curve = (a, b, k = 0.18) => {
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2, dx = b.x - a.x, dy = b.y - a.y;
    return `M${a.x.toFixed(1)},${a.y.toFixed(1)} Q${(mx - dy * k).toFixed(1)},${(my + dx * k).toFixed(1)} ${b.x.toFixed(1)},${b.y.toFixed(1)}`;
  };
  let out = '';
  for (const l of LEVELS) {
    const hubOn = PATTERNS.some((p) => p.level === l.n && seen.has(p.id));
    const cls = hubOn ? 'on' + (l.n === cur ? ' flow' : '') : l.n === cur + 1 ? 'next' : '';
    out += `<path d="${curve(pos.you, pos['L' + l.n], 0.08)}" class="${cls}" style="--c:${l.color}"/>`;
    for (const p of PATTERNS.filter((x) => x.level === l.n)) {
      const st = seen.get(p.id);
      const c2 = st ? 'on' + (st.live && l.n === cur ? ' flow' : '') : l.n === cur + 1 ? 'next' : '';
      out += `<path d="${curve(pos['L' + l.n], pos[p.id], 0.12)}" class="${c2}" style="--c:${l.color}"/>`;
    }
  }
  svg.innerHTML = out;
}
function renderMap(replay) {
  nodes.you?.classList.toggle('alert', level > 1);
  for (const l of LEVELS) {
    const h = nodes['L' + l.n]; if (!h) continue;
    const on = PATTERNS.some((p) => p.level === l.n && seen.has(p.id));
    h.className = 'm-hub' + (l.n === level && level > 1 ? ' current' : on ? ' reached' : l.n === level + 1 ? ' next' : '');
    if (l.n === 1 && level === 1) h.className = 'm-hub current';
  }
  for (const p of PATTERNS) {
    const el = nodes[p.id], st = seen.get(p.id); if (!el) continue;
    const q = p.signals.map((c) => quotes[c]).find(Boolean);
    el.querySelector('.mq').textContent = q ? `“${q}”` : '';
    let cls = 'm-leaf';
    if (st) cls += ' on' + (st.live || p.level === 1 ? '' : ' resolved');
    else if (p.level === level + 1) cls += ' next';
    if (st?.fresh) { cls += ' pop'; st.fresh = false; setTimeout(() => el.classList.remove('pop'), 1300); }
    el.className = cls;
    el.title = `level ${p.level} · ${LV[p.level].name}\n${p.label}: ${p.hint}` + (st ? `\nseen at ${fmtRel(st.rel)}${st.live ? '' : ' · no longer active'}` : '') + (q ? `\ncaller: “${q}”` : '');
  }
  drawEdges();
}

// ------------------------------------------------------------------ render: what to do now + feed
const PHONE = {
  open(appName) { document.querySelector(`#phone [data-open="${appName}"]`)?.click(); },
  ask() { PHONE.open('fylax'); setTimeout(() => $('fyAsk')?.click(), 250); },
  hangup() { $('clHang')?.click(); },
  callback() { PHONE.open('fylax'); setTimeout(() => $('fyCb')?.click(), 250); },
  freeze() { PHONE.open('fylax'); setTimeout(() => $('fyFreeze')?.click(), 250); },
  uninstall() { send({ op: 'device', key: 'remote_app', on: false }); },
  stopshare() { send({ op: 'device', key: 'screen_share', on: false }); },
  deletesms() { send({ op: 'device', key: 'boc_sms_link', on: false }); },
};
let lastActions = '', lastFeed = -1;
function renderActions() {
  const live = liveSignals(), L = LV[level];
  $('actFor').innerHTML = `level ${level} · ${esc(L.name)}`;
  const list = (ACTIONS[level] || []).filter((a) => !a.when || live.has(a.when) || done.has(a.do));
  let html = list.map((a, i) => {
    const isDone = a.do && done.has(a.do);
    return `<div class="act${i === 0 ? ' top' : ''}${isDone ? ' done' : ''}"><span class="n">${isDone ? '✓' : i + 1}</span><b>${esc(a.t)}</b>` +
      (a.do ? `<button type="button" class="pbtn sm ${i === 0 ? 'go' : ''}" data-do="${a.do}"${isDone ? ' disabled' : ''}>${isDone ? 'done' : esc(a.btn)} ${isDone ? '✓' : '▸'}</button>` : '<span></span>') +
      (a.s ? `<span class="s">${esc(a.s)}</span>` : '') + '</div>';
  }).join('');
  const nx = LV[level + 1], na = nx && (ACTIONS[level + 1] || [])[0];
  if (na) html += `<div class="act later"><span class="n">${nx.n}</span><b>If it gets to “${esc(nx.name)}”</b><span></span><span class="s">${esc(na.t)}. ${esc(na.s)}</span></div>`;
  if (html === lastActions) return;   // unchanged: don't restart the fade-in on every event
  lastActions = html;
  $('actions').innerHTML = html;
  $('actions').querySelectorAll('[data-do]').forEach((b) => b.onclick = () => {
    const k = b.dataset.do; PHONE[k]?.(); done.add(k);
    addFeed({ rel: relNow(), lv: level, text: `you: ${b.textContent.replace(/[▸✓]/g, '').trim()}`, ok: true });
    renderActions(); renderFeed();
  });
}
function addFeed(f) { feed.push(f); if (feed.length > 80) feed.shift(); }
function renderFeed() {
  const key = feed.length ? feed.length + '|' + feed.at(-1).text : 0;
  if (key === lastFeed) return;
  lastFeed = key;
  $('feed').innerHTML = feed.length ? feed.slice().reverse().map((f) => `<div class="f${f.ok ? ' ok' : ''}" style="--c:${LV[f.lv]?.color}"><span class="t">${fmtRel(f.rel)}</span>` +
    `<span class="l">${f.ok ? '✓' : f.lv}</span><span>${f.up ? '<b>' + esc(f.text) + '</b>' : esc(f.text)}</span></div>`).join('')
    : '<div class="fempty">Nothing yet. Call the phone and watch the map light up.</div>';
}
function render(replay) { renderLevel(replay); renderMap(replay); renderActions(); renderFeed(); }

// ------------------------------------------------------------------ what the caller just said
function onTranscript(m) {
  if (m.role !== 'caller' || !m.final || !m.text) return;
  lastSaid = m.text; showSaid();
}
function showSaid() {
  if (!lastSaid) { $('said').hidden = true; return; }
  let h = esc(lastSaid);
  for (const q of Object.values(quotes)) {
    const words = q.split(/\s+/).filter((w) => w.length > 2).map((w) => esc(w).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    if (words.length) h = h.replace(new RegExp(`(${words.join('|')})`, 'gu'), '<mark>$1</mark>');
  }
  $('said').innerHTML = `<b>caller</b>${h}`; $('said').hidden = false;
}
function onCue(m, replay) {
  if (m.evidence) quotes[m.code] = m.evidence;
  riskCodes.add(m.code);   // the risk update follows; this lights the pattern at once
  showSaid(); evaluate(replay, m);
}

// ------------------------------------------------------------------ risk, nodes, state, payments
function onRisk(r, replay) {
  risk = r;
  riskCodes.clear(); (r.contributions || []).forEach((c) => riskCodes.add(c.code));
  if (r.why !== 'idle' && r.why !== 'armed' && tierN(r.tier) > tierN(maxTier)) maxTier = r.tier;
  $('callchip').classList.toggle('safe', r.score < 0.3);
  emit('fylax:risk', { tier: r.tier, score: r.score });
  evaluate(replay, r);
}
function onNode(n, replay) {
  if (n.id === 'registry' && n.status !== 'pending' && n.status !== 'running') { registry = n.status; evaluate(replay, n); }
}
function onState(s, replay) {
  const prev = callState.state;
  callState = s; scenario = s.scenario || scenario;
  if (s.state === 'connected' && !t0) t0 = Date.now();
  if (s.state !== 'connected' && s.state !== 'ringing') t0 = 0;
  const chip = $('callchip');
  chip.className = 'chip ' + s.state + (risk && risk.score < 0.3 ? ' safe' : '');
  const label = { idle: 'no call', armed: 'ready to ring', ringing: 'ringing', connected: 'on a call', ended: 'call ended' }[s.state] || s.state;
  chip.textContent = `${s.state === 'connected' ? '●' : '○'} ${label}${s.caller_id && s.state !== 'idle' ? ' · ' + s.caller_id : ''}`;
  const up = (r) => (s.phones || []).includes(r);
  $('phones').innerHTML = `caller <span class="${up('caller') ? 'ok' : 'bad'}">${up('caller') ? '●' : '○'}</span> · phone <span class="${up('customer') ? 'ok' : 'bad'}">${up('customer') ? '●' : '○'}</span>`;
  document.querySelectorAll('#scen .pbtn').forEach((b) => b.classList.toggle('sel', b.dataset.s === scenario));
  if (s.caller_id && document.activeElement !== $('cid')) $('cid').value = s.caller_id;
  if (!replay && prev && prev !== s.state) {
    if (s.state === 'connected') addFeed({ rel: 0, lv: 2, text: `call connected · ${s.caller_id || 'unknown number'}` });
    if (s.state === 'ended' || (s.state === 'idle' && prev === 'connected')) addFeed({ rel: relNow(), lv: 1, text: 'call ended', ok: true });
  }
  evaluate(replay, s);
}
function onPayment(p, replay) {
  payments[p.id] = p;
  if (tierN(p.tier) > tierN(maxTier) && (p.status === 'held' || p.status === 'blocked')) maxTier = p.tier;
  renderPayments();
  evaluate(replay, p);
}
function renderPayments() {
  $('payments').innerHTML = Object.values(payments).map((x) => `<div class="pay">${esc(x.tier)} · ${eur(x.amount)} → ${esc(x.name)}<br>
    <span class="${x.status === 'held' || x.status === 'blocked' ? 'bad' : x.status === 'completed' ? 'ok' : 'warn'}">${esc(x.status)}</span> · score ${x.score.toFixed(2)}${x.ref ? ' · ref ' + esc(x.ref) : ''}
    ${x.status === 'held' ? `<br><button class="pbtn sm" data-r="${x.id}" type="button">release (after call-back)</button><button class="pbtn sm" data-c="${x.id}" type="button">cancel</button>` : ''}</div>`).join('') || 'none yet';
  $('payments').querySelectorAll('[data-r]').forEach((b) => b.onclick = () => send({ op: 'release', id: b.dataset.r }));
  $('payments').querySelectorAll('[data-c]').forEach((b) => b.onclick = () => send({ op: 'cancel', id: b.dataset.c }));
}
function onDevice(d, replay) {
  device = { ...d };
  document.querySelectorAll('#dev input').forEach((i) => { i.checked = !!d[i.dataset.k]; });
  emit('fylax:device', d);
  evaluate(replay, d);
}
function onWipe(w) {
  for (const k in quotes) delete quotes[k];
  lastSaid = ''; showSaid(); renderMap(true);
  const kb = (b) => b.toLocaleString('en-GB') + ' B';
  $('wipe').innerHTML = `<button class="x" type="button">✕</button><h3>✓ Call audio and transcript wiped from memory</h3>
    <div class="kv"><span>audio buffers zeroed</span><b>${kb(w.ring_bytes)}</b><span>transcript dropped (${w.segments} lines)</span><b>${kb(w.transcript_bytes)}</b>
    <span>caller quotes dropped</span><b>${kb(w.cue_evidence_bytes + w.llm_bytes)}</b><span>kept: levels, reason codes, times</span><b>no words</b></div>`;
  $('wipe').querySelector('.x').onclick = () => { $('wipe').hidden = true; };
  $('wipe').hidden = false;
  setTimeout(() => { $('wipe').hidden = true; }, 12000);
}
function bocStatus(b) {
  const real = b.mode === 'real';
  $('bocStat').innerHTML = `Bank of Cyprus API: ${real ? '<span class="tag-real">REAL SANDBOX</span>' : '<span class="tag-mock">MOCK</span>'}` +
    (b.mode === 'real-pending' ? ' <a href="/boc/connect" target="_blank">connect ▸</a>' : '') +
    (real ? ' <a href="/boc/connect" target="_blank" title="new sandbox subscription: resets its request cap (login 999999 / 112233)">renew</a>' : '');
}
function syncClock(h) { document.querySelectorAll('#clk .pbtn').forEach((b) => b.classList.toggle('sel', String(h ?? '') === b.dataset.h)); }

// ------------------------------------------------------------------ snapshot + dispatch
function onSnapshot(s) {
  resetCall();
  callState = {}; device = s.device || {};
  for (const id in s.nodes || {}) onNode(s.nodes[id], true);
  for (const ev of s.history || []) dispatch(ev, true);
  if (s.risk) onRisk(s.risk, true);
  (s.payments || []).forEach((p) => onPayment(p, true));
  onDevice(s.device || {}, true);
  onState(s.state, true);
  syncClock(s.clock); bocStatus(s.boc);
  const stt = s.stt.label.includes('parakeet') ? 'speech-to-text: Parakeet (Greek) + Whisper, on this server\'s CPU' : 'speech-to-text: ' + s.stt.label;
  $('sttStat').textContent = stt + (s.stt.ready ? '' : ' (loading…)');
  $('llmStat').textContent = s.llm.enabled ? `AI judge: ${s.llm.model}` : 'AI judge: off';
}
function dispatch(ev, replay) {
  switch (ev.type) {
    case 'node': return onNode(ev, replay);
    case 'risk': return onRisk(ev, replay);
    case 'transcript': return onTranscript(ev);
    case 'cue': return onCue(ev, replay);
    case 'state':
      if (!replay && ev.state.state === 'armed' && callState.state !== 'armed') resetCall();
      return onState(ev.state, replay);
    case 'wipe': return replay ? null : onWipe(ev);
    case 'payment': return onPayment(ev.payment, replay);
    case 'device': return onDevice(ev.device, replay);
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
document.querySelectorAll('#scen .pbtn').forEach((b) => b.onclick = () => { scenario = b.dataset.s; document.querySelectorAll('#scen .pbtn').forEach((x) => x.classList.toggle('sel', x === b)); });
$('arm').onclick = () => send({ op: 'arm', scenario, caller_id: $('cid').value, lang: $('lang').value });
$('end').onclick = () => send({ op: 'end' });
$('more').onclick = () => { const m = $('ctlMore'); m.hidden = !m.hidden; $('more').setAttribute('aria-expanded', String(!m.hidden)); $('more').textContent = m.hidden ? 'demo controls ▴' : 'demo controls ▾'; requestAnimationFrame(layoutMap); };
document.querySelectorAll('#dev input').forEach((i) => i.onchange = () => send({ op: 'device', key: i.dataset.k, on: i.checked }));
document.querySelectorAll('#clk .pbtn').forEach((b) => b.onclick = () => send({ op: 'clock', hour: b.dataset.h === '' ? null : Number(b.dataset.h) }));
$('bocStat').addEventListener('click', (e) => { if (e.target.tagName !== 'A') send({ op: 'boc_probe' }); });
$('callUrl').textContent = location.host + '/call';
$('copyUrl').onclick = async () => {
  try { await navigator.clipboard.writeText(location.origin + '/call'); $('copyUrl').textContent = 'copied ✓'; }
  catch { $('copyUrl').textContent = 'select + copy'; }
  setTimeout(() => { $('copyUrl').textContent = 'copy'; }, 1600);
};
setInterval(() => { $('clock').textContent = new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }); }, 1000);

// ------------------------------------------------------------------ layout: phone scale + phones landing
const coarse = matchMedia('(pointer: coarse)').matches;
function fitPhone() {
  const stack = document.body.classList.contains('stack');
  const col = $('phoneCol');
  const capH = $('phCap').offsetHeight + 24;
  const availH = stack ? Math.min(innerHeight - 70, 864) : col.clientHeight - capH;
  const availW = stack ? innerWidth - 20 : Infinity;
  const s = Math.max(0.42, Math.min(1, availH / 864, availW / 410));
  document.documentElement.style.setProperty('--ps', s.toFixed(3));
}
let rz;
addEventListener('resize', () => { fitPhone(); $('map').style.minHeight = ''; $('dash').style.gridTemplateRows = ''; clearTimeout(rz); rz = setTimeout(layoutMap, 80); });
if (innerWidth <= 820) {
  document.body.classList.add('stack');
  if (coarse) $('mobile').hidden = false;   // a phone opened the site: offer to be the caller
}
$('mbAnyway').onclick = () => { $('mobile').hidden = true; fitPhone(); layoutMap(); window.FylaxPhone?.start(); };
new ResizeObserver(() => { clearTimeout(rz); rz = setTimeout(layoutMap, 60); }).observe($('map'));

buildMap(); fitPhone(); render(true); connect();
if ($('mobile').hidden) window.FylaxPhone?.start();
requestAnimationFrame(() => { fitPhone(); layoutMap(); });
