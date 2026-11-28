// Lemon · the right-hand side of the split view: a one-row level bar, a behaviour map that grows
// as things happen, and "do this now". Fed by the same /ws/dashboard stream as the bank view.
// Levels, patterns and actions are data in levels.js. No browser storage is used; caller quotes
// live only in this page's memory and are dropped on the wipe event.
const { LEVELS, PATTERNS, ACTIONS, SOURCES, SCENARIOS = [], PREVENT = [], OWNER_LOCK = 40 } = window.LemonLevels;   // levels.js, a plain <script> stamped with ?v= by the server

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const eur = (n) => '€' + Number(n).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const emit = (name, detail) => window.dispatchEvent(new CustomEvent(name, { detail }));
const TIERNAME = { T0: 'no action', T1: 'gentle nudge', T2: 'questions + cooling-off', T3: 'payment on hold', T4: 'payment blocked' };
const LV = Object.fromEntries(LEVELS.map((l) => [l.n, l]));
const P = Object.fromEntries(PATTERNS.map((p) => [p.id, p]));
const tierN = (t) => Number(String(t || 'T0')[1]) || 0;
const icon = (p) => SOURCES[p.src]?.icon || '•';
const MAX_PER_LEVEL = 4;   // map shows at most this many patterns per level, then a "+N" chip
const MAX_PREVIEW = 3;     // "likely next" patterns shown for the next level

// ------------------------------------------------------------------ state for the current call
let ws, callState = {}, t0 = 0, scenario = 'B', payments = {}, device = {}, registry = null, risk = null, maxTier = 'T0';
let level = 1, shownLevel = 0, showAllActs = false, actsLevel = 0, popLevel = 0;
const riskCodes = new Set();      // signal codes in the latest risk update
const simulated = new Set();      // placeholder patterns switched on by hand (demo)
const fromScenario = new Set();   // ...or by the scenario player (its bar already says it's a simulation)
const seen = new Map();           // pattern id -> { rel, live, fresh }
const quotes = {};                // signal code -> latest caller quote (RAM only)
const done = new Set();           // action keys the user already did
const feed = [];
let lastSaid = '', narr = null;   // narr = the scenario line shown on every screen
const prevent = {};               // prevention step -> { status: on|wait|done|skip, note, rel } (reported by the phone)
let guardian = null, owner = 97, held = false;
function resetCall(why) {
  if (!play) { narr = null; renderScnBar(); }   // a scenario that's starting keeps its line
  for (const k in prevent) delete prevent[k];
  held = false; owner = 97;
  if (guardian) guardian = { ...guardian, req: null };
  if (why) emit('lemon:reset', { why });   // the phone clears its Lemon overlays + lock
  riskCodes.clear(); simulated.clear(); fromScenario.clear(); scnT0 = 0; seen.clear(); done.clear(); feed.length = 0; payments = {}; registry = null; risk = null; maxTier = 'T0'; device = {};
  for (const k in quotes) delete quotes[k];
  lastSaid = ''; $('said').hidden = true; $('wipe').hidden = true; showAllActs = false;
  renderPayments();
}
let scnT0 = 0;   // scenario clock (no call clock while a scenario plays)
const relNow = (ev) => (typeof ev?.rel === 'number' && ev.rel > 0 ? ev.rel : t0 ? (Date.now() - t0) / 1000 : scnT0 ? (Date.now() - scnT0) / 1000 : 0);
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
  if (narr && !narr.done && [...fromScenario].some((id) => P[id].src === 'call')) s.add('call_live');   // a scenario's call counts as a call
  if (fromScenario.has('verified')) s.add('call_verified');
  return s;
}

// ------------------------------------------------------------------ evaluate patterns -> level
function evaluate(replay, ev) {
  const live = liveSignals();
  for (const p of PATTERNS) {
    if ((p.unless || []).some((c) => live.has(c))) { seen.delete(p.id); continue; }   // e.g. the "unexpected" call was the bank
    const on = (p.signals || []).some((c) => live.has(c)) || simulated.has(p.id);
    const st = seen.get(p.id);
    if (on && !st) {
      seen.set(p.id, { rel: relNow(ev), live: true, fresh: !replay });
      addFeed({ rel: relNow(ev), lv: p.level, text: p.label + (simulated.has(p.id) && !fromScenario.has(p.id) ? ' (demo)' : ''), ok: p.level === 1 });
    } else if (st) {
      if (st.live && !on && p.level > 1) addFeed({ rel: relNow(ev), lv: p.level, text: `${p.label}: stopped`, ok: true });
      st.live = on;
    }
  }
  let lv = 1;
  for (const id of seen.keys()) if (P[id].level > lv) lv = P[id].level;
  if (tierN(maxTier) >= 3) lv = Math.max(lv, 6);
  if (tierN(maxTier) >= 4) lv = 7;
  if (lv > level && !replay) addFeed({ rel: relNow(ev), lv, text: `level ${lv} · ${LV[lv].name}`, up: true });
  level = lv;
  let own = 97;
  for (const id of seen.keys()) own -= P[id].own || 0;
  own = Math.max(3, Math.min(99, own));
  if (own < OWNER_LOCK && owner >= OWNER_LOCK && !replay) addFeed({ rel: relNow(ev), lv: Math.max(5, level), text: `owner match ${own}%: not Andreas`, up: true });
  owner = own;
  render(replay);
  // the phone (same page) runs the prevention ladder from this
  emit('lemon:level', { level, owner, replay: !!replay, seen: [...seen.keys()], callLive: liveSignals().has('call_live'),
    realCall: callState.state === 'connected', scenario: !!(narr && !narr.done), amount: lastAmount() });
}
const lastAmount = () => { const ps = Object.values(payments); return ps.length ? ps.at(-1).amount : null; };

// ------------------------------------------------------------------ render: level bar
function renderLevel(replay) {
  const L = LV[level];
  document.documentElement.style.setProperty('--lc', L.color);
  $('lvNum').textContent = level;
  $('lvName').innerHTML = `${esc(L.name)}<span>${esc(L.el)}</span>`;
  $('lvLine').textContent = L.line;
  if (!replay && shownLevel && level !== shownLevel) { const b = $('lvBadge'); b.classList.remove('up'); void b.offsetWidth; b.classList.add('up'); }
  shownLevel = level;
  $('ladder').innerHTML = LEVELS.map((l) => `<li style="--c:${l.color}" title="${l.n} · ${esc(l.name)} · ${esc(l.el)}" class="${l.n < level ? 'reached' : l.n === level ? 'current' : l.n === level + 1 ? 'next' : ''}">` +
    `${l.n}<span>${esc(l.name)}</span></li>`).join('');
  $('bankRisk').innerHTML = risk ? `<b>bank risk ${risk.score.toFixed(2)} · ${esc(risk.tier)}</b>${esc(TIERNAME[risk.tier] || '')}` : '';
  const oc = owner >= 75 ? '#2f9e5c' : owner >= OWNER_LOCK ? '#e09b00' : '#b71c1c';
  $('owner').style.setProperty('--oc', oc);
  $('owner').innerHTML = `<span class="ow-k">owner match</span><b>${owner}%</b><i><u style="width:${owner}%"></u></i><span class="ow-v">${owner >= 75 ? 'it\'s Andreas' : owner >= OWNER_LOCK ? 'not sure' : 'NOT Andreas · locked'}</span>`;
  $('owner').title = 'Is the person holding the phone Andreas? Typing rhythm, grip and tilt (gyro), how the apps are used, place and time.\nComputed on the phone; only this score leaves it. Below ' + OWNER_LOCK + '% Lemon locks money actions and asks the guardian.';
  renderPrevent();
}
// ------------------------------------------------------------------ render: prevention row (what Lemon did)
function renderPrevent() {
  const g = guardian?.req;
  $('prevent').innerHTML = PREVENT.map((x) => {
    let st = prevent[x.id], note = st?.note || x.s;
    if (x.id === 'badge') st = st || { status: 'on' };
    if (x.id === 'guardian' && g) { st = { status: g.status === 'pending' ? 'wait' : 'done' }; note = g.status === 'pending' ? (g.calling ? `${guardian.guardian.name.split(' ')[0]} is calling him` : `waiting for ${guardian.guardian.name.split(' ')[0]}`) : `${guardian.guardian.name.split(' ')[0]}: ${{ approve: 'approved ✓', block: 'blocked + card frozen', call: 'is calling him' }[g.status] || g.status}`; }
    if (x.id === 'hold' && held && (!st || st.status !== 'wait')) st = { status: 'wait' }, note = 'caller can\'t hear you';
    const cur = level >= x.from && level <= x.to;
    const cls = [st ? 's-' + st.status : '', cur ? 'cur' : '', level > x.to && !st && x.id !== 'badge' ? 'past' : ''].join(' ');
    const lv = x.from === x.to ? `${x.from}` : `${x.from}-${x.to}`;
    return `<li class="${cls}" style="--c:${LV[x.to].color}" title="level ${lv}: ${esc(x.s)}${st?.note ? '\n' + esc(st.note) : ''}">` +
      `<span class="pv-i">${esc(x.icon)}</span><span class="pv-t"><b><span class="pv-l">${lv}</span>${esc(x.name)}</b><small>${esc(note)}</small></span>` +
      `<span class="pv-s">${st?.status === 'wait' ? '● now' : st?.status === 'done' ? '✓' : st?.status === 'skip' ? 'skipped' : st?.status === 'on' && x.id !== 'badge' ? '✓' : ''}</span></li>`;
  }).join('');
}

// ------------------------------------------------------------------ render: behaviour map (grows)
const nodes = {};   // id -> element: you, L1..L7, every pattern, more1..more7
function buildMap() {
  const box = $('mapNodes');
  box.innerHTML = '';
  const add = (id, cls, html, c) => { const el = document.createElement('div'); el.className = cls; el.innerHTML = html; if (c) el.style.setProperty('--c', c); box.appendChild(el); nodes[id] = el; return el; };
  add('you', 'm-you', `${$('top').querySelector('.lemon-logo')?.outerHTML || ''}<b>you</b>`);
  for (const l of LEVELS) {
    const h = add('L' + l.n, 'm-hub mini', `<i>${l.n}</i><span>${esc(l.name)}</span><em></em>`, l.color);
    h.title = `level ${l.n} · ${l.name}: click for all its patterns`;
    h.onclick = (e) => { e.stopPropagation(); openPop(l.n); };
    const m = add('more' + l.n, 'm-more gone', '', l.color);
    m.onclick = (e) => { e.stopPropagation(); openPop(l.n); };
  }
  for (const p of PATTERNS) {
    const el = add(p.id, 'm-leaf gone', `<span class="si">${icon(p)}</span><b>${esc(p.label)}</b><span class="mq"></span>`, LV[p.level].color);
    el.dataset.p = p.id;
  }
}
// which nodes are on the map right now
function visibleSet() {
  const vis = [], more = {};
  for (const l of LEVELS) {
    const s = PATTERNS.filter((p) => p.level === l.n && seen.has(p.id)).sort((a, b) => seen.get(b.id).rel - seen.get(a.id).rel);
    if (s.length > MAX_PER_LEVEL) { vis.push(...s.slice(0, MAX_PER_LEVEL - 1)); more[l.n] = s.length - (MAX_PER_LEVEL - 1); } else vis.push(...s);
  }
  if (level < 7) {   // likely next: the next level's patterns that have a live source first
    const nx = PATTERNS.filter((p) => p.level === level + 1 && !seen.has(p.id)).sort((a, b) => (b.signals ? 1 : 0) - (a.signals ? 1 : 0));
    vis.push(...nx.slice(0, MAX_PREVIEW));
  }
  return { vis, more };
}
let geo = null, lastVisKey = '';
function layoutMap(force) {
  const map = $('map'), W = map.clientWidth, H = map.clientHeight;
  if (!W || !H) return;
  const { vis, more } = visibleSet();
  const key = vis.map((p) => p.id).join() + '|' + JSON.stringify(more) + '|' + W + 'x' + H + '|' + level;
  if (!force && key === lastVisKey) return;
  lastVisKey = key;
  for (const p of PATTERNS) nodes[p.id].classList.toggle('gone', !vis.includes(p));
  for (const l of LEVELS) { const m = nodes['more' + l.n]; m.classList.toggle('gone', !more[l.n]); m.textContent = more[l.n] ? `+${more[l.n]} more` : ''; }
  // hubs: names only for levels that matter now
  for (const l of LEVELS) nodes['L' + l.n].classList.toggle('mini', !(seen.size && PATTERNS.some((p) => p.level === l.n && seen.has(p.id))) && l.n !== level && l.n !== level + 1);

  const cx = W / 2, cy = H / 2, lw = 134, lh = 40;
  const rxo = Math.max(60, W / 2 - lw / 2 - 6), ryo = Math.max(40, H / 2 - lh / 2 - 6);
  const items = [{ id: 'you', x: cx, y: cy, fixed: true }];
  const ang = (n) => -Math.PI / 2 + ((n - 1) * 2 * Math.PI) / 7;
  for (const l of LEVELS) {
    const a = ang(l.n);
    items.push({ id: 'L' + l.n, x: cx + rxo * 0.56 * Math.cos(a), y: cy + ryo * 0.56 * Math.sin(a), mob: 0.35 });
    const kids = vis.filter((p) => p.level === l.n).map((p) => p.id);
    if (more[l.n]) kids.push('more' + l.n);
    const step = Math.min(0.42, 1.4 / Math.max(1, kids.length));
    kids.forEach((id, i) => {
      const t = a + (i - (kids.length - 1) / 2) * step, rf = kids.length > 2 && i % 2 ? 0.8 : 0.97;
      items.push({ id, x: cx + rxo * rf * Math.cos(t), y: cy + ryo * rf * Math.sin(t), mob: 1 });
    });
  }
  for (const it of items) { const el = nodes[it.id]; it.w = el.offsetWidth + 8; it.h = el.offsetHeight + 6; }
  relax(items, W, H);
  const pos = {};
  for (const it of items) { pos[it.id] = it; const el = nodes[it.id]; el.style.left = it.x + 'px'; el.style.top = it.y + 'px'; }
  geo = { pos, W, H };
  animateEdges();
}
// push overlapping nodes apart (the centre never moves; hubs move less than leaves), keep inside the box
function relax(items, W, H) {
  for (let it = 0; it < 220; it++) {
    let moved = false;
    for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) {
      const a = items[i], b = items[j];
      const ox = (a.w + b.w) / 2 - Math.abs(a.x - b.x), oy = (a.h + b.h) / 2 - Math.abs(a.y - b.y);
      if (ox <= 0 || oy <= 0) continue;
      moved = true;
      const ma = a.fixed ? 0 : a.mob, mb = b.fixed ? 0 : b.mob, sum = ma + mb || 1;
      if (ox < oy) { const d = Math.sign(b.x - a.x || 1) * (ox + 0.5); a.x -= d * ma / sum; b.x += d * mb / sum; }
      else { const d = Math.sign(b.y - a.y || 1) * (oy + 0.5); a.y -= d * ma / sum; b.y += d * mb / sum; }
    }
    for (const n of items) if (!n.fixed) { n.x = Math.min(W - n.w / 2 + 4, Math.max(n.w / 2 - 4, n.x)); n.y = Math.min(H - n.h / 2 + 3, Math.max(n.h / 2 - 3, n.y)); }
    if (!moved) break;
  }
}
// edges follow the nodes while they glide to their new places
let edgeRaf = 0;
function animateEdges() {
  cancelAnimationFrame(edgeRaf);
  const t = performance.now();
  const step = () => { drawEdges(true); if (performance.now() - t < 650) edgeRaf = requestAnimationFrame(step); else drawEdges(false); };
  step();
}
function drawEdges(animating) {
  if (!geo) return;
  const at = (id) => {
    const el = nodes[id];
    if (!animating) return geo.pos[id];
    const cs = getComputedStyle(el);
    return { x: parseFloat(cs.left), y: parseFloat(cs.top) };
  };
  const curve = (a, b, k) => {
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2, dx = b.x - a.x, dy = b.y - a.y;
    return `M${a.x.toFixed(1)},${a.y.toFixed(1)} Q${(mx - dy * k).toFixed(1)},${(my + dx * k).toFixed(1)} ${b.x.toFixed(1)},${b.y.toFixed(1)}`;
  };
  const you = at('you');
  let out = '';
  for (const l of LEVELS) {
    const hub = at('L' + l.n);
    const hubOn = PATTERNS.some((p) => p.level === l.n && seen.has(p.id));
    out += `<path d="${curve(you, hub, 0.06)}" class="${hubOn ? 'on' + (l.n === level ? ' flow' : '') : l.n === level + 1 ? 'next' : ''}" style="--c:${l.color}"/>`;
    for (const id of [...PATTERNS.filter((p) => p.level === l.n).map((p) => p.id), 'more' + l.n]) {
      if (nodes[id].classList.contains('gone')) continue;
      const st = seen.get(id);
      const cls = id.startsWith('more') ? 'on' : st ? 'on' + (st.live && l.n === level ? ' flow' : '') : 'next';
      out += `<path d="${curve(hub, at(id), 0.1)}" class="${cls}" style="--c:${l.color}"/>`;
    }
  }
  $('mapEdges').innerHTML = out;
}
function renderMap() {
  nodes.you?.classList.toggle('alert', level > 1);
  for (const l of LEVELS) {
    const h = nodes['L' + l.n]; if (!h) continue;
    const n = PATTERNS.filter((p) => p.level === l.n && seen.has(p.id)).length;
    h.classList.toggle('current', l.n === level);
    h.classList.toggle('reached', n > 0 && l.n !== level);
    h.classList.toggle('next', l.n === level + 1);
    h.querySelector('em').textContent = n || '';
  }
  for (const p of PATTERNS) {
    const el = nodes[p.id], st = seen.get(p.id); if (!el) continue;
    const q = (p.signals || []).map((c) => quotes[c]).find(Boolean);
    el.querySelector('.mq').textContent = q ? `“${q}”` : '';
    el.classList.toggle('on', !!st);
    el.classList.toggle('resolved', !!st && !st.live && p.level > 1);
    el.classList.toggle('sim', simulated.has(p.id) && !fromScenario.has(p.id));
    el.classList.toggle('next', !st && p.level === level + 1);
    if (st?.fresh) { st.fresh = false; el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop'); setTimeout(() => el.classList.remove('pop'), 1300); }
    el.title = `level ${p.level} · ${LV[p.level].name} · ${SOURCES[p.src]?.name || p.src}\n${p.label}: ${p.hint}` + (p.ref ? `\nresearch: ${p.ref}` : '') +
      (st ? `\nseen at ${fmtRel(st.rel)}${st.live ? '' : ' · no longer active'}` : !p.signals ? '\n(placeholder: not wired to a live source yet)' : '') + (q ? `\ncaller: “${q}”` : '');
  }
  layoutMap();
  drawEdges(false);
  if (popLevel) renderPop();
}

// ------------------------------------------------------------------ level pop-up: every pattern of one level
function openPop(n) { popLevel = popLevel === n ? 0 : n; renderPop(); }
function renderPop() {
  const pop = $('lvPop');
  if (!popLevel) { pop.hidden = true; return; }
  const l = LV[popLevel], ps = PATTERNS.filter((p) => p.level === popLevel);
  pop.style.setProperty('--c', l.color);
  pop.innerHTML = `<h4><i>${l.n}</i>${esc(l.name)} <span class="dim">${esc(l.el)}</span><button type="button" data-x title="close">✕</button></h4><div class="pl">${esc(l.line)}</div>` +
    ps.map((p) => {
      const st = seen.get(p.id), live = !!p.signals;
      const right = st && !simulated.has(p.id) ? `<span class="tag on">${st.live ? '● now' : '✓ seen'}</span>`
        : live ? '<span class="tag">live signal</span>'
        : `<button type="button" class="pbtn xs" data-sim="${p.id}">${simulated.has(p.id) ? 'clear' : 'simulate'}</button>`;
      return `<div class="pr${st ? ' on' : ''}"><span class="si">${icon(p)}</span><span><b>${esc(p.label)}</b><small>${esc(p.hint)}${p.ref ? ` <em class="ref">${esc(p.ref)}</em>` : ''}</small></span>${right}</div>`;
    }).join('') +
    `<div class="srcs">${Object.values(SOURCES).map((s) => `${s.icon} ${esc(s.name)}`).join(' · ')}<br>"simulate" = demo of a pattern that isn't wired to a live source yet (shown, not scored).</div>`;
  pop.querySelector('[data-x]').onclick = () => { popLevel = 0; renderPop(); };
  pop.querySelectorAll('[data-sim]').forEach((b) => b.onclick = () => send({ op: 'pattern', id: b.dataset.sim, on: !simulated.has(b.dataset.sim) }));
  // place it next to the level's bubble, inside the map
  const hub = geo?.pos['L' + popLevel], W = $('map').clientWidth, H = $('map').clientHeight;
  pop.hidden = false;
  const pw = pop.offsetWidth, ph = pop.offsetHeight;
  const hw = hub ? hub.w / 2 + 10 : 0, x = hub ? (hub.x < W / 2 ? hub.x + hw : hub.x - pw - hw) : 8, y = hub ? hub.y - ph / 2 : 8;
  pop.style.left = Math.max(6, Math.min(W - pw - 6, x)) + 'px';
  pop.style.top = Math.max(6, Math.min(H - ph - 6, y)) + 'px';
}
document.addEventListener('click', (e) => { if (popLevel && !e.target.closest('#lvPop')) { popLevel = 0; renderPop(); } });

// ------------------------------------------------------------------ scenario player (display only)
// Plays one of SCENARIOS step by step: reset, then every STEP_MS it lights the next pattern
// through the server (op "pattern" with a line of narration), so every open screen follows.
const STEP_MS = 2600;
let play = null;   // { s, i, timer, paused } on the page that plays it
function renderScnPop() {
  $('scnPop').innerHTML = `<div class="scn-h"><b>Play a scenario</b><span>resets to level 1, then lights one behaviour every ${STEP_MS / 1000} s (display only, not scored)</span></div>` +
    `<div class="scn-list">${SCENARIOS.map((x) => {
      const top = Math.max(...x.steps.map(([id]) => P[id]?.level || 1));
      return `<button type="button" class="scn-item" data-scn="${x.id}" style="--c:${LV[top].color}"><span class="scn-lv">${top}</span><span><b>${esc(x.name)}</b><small>${esc(x.blurb)}</small></span><span class="scn-n">${x.steps.length} steps ▸</span></button>`;
    }).join('')}</div>`;
  $('scnPop').querySelectorAll('[data-scn]').forEach((b) => b.onclick = () => startScenario(b.dataset.scn));
}
function startScenario(id) {
  const sc = SCENARIOS.find((x) => x.id === id); if (!sc) return;
  if (['ringing', 'connected'].includes(callState.state) && !confirm('A call is running. The scenario ends it and starts from level 1. Go ahead?')) return;
  stopScenario();
  $('scnPop').hidden = true;
  send({ op: 'reset' });
  play = { s: sc, i: 0, timer: 0, paused: false };
  play.timer = setTimeout(stepScenario, 900);   // give the reset snapshot time to arrive
  narrate({ scenario: sc.name, step: 0, of: sc.steps.length, note: sc.blurb, lv: 1 });
}
const phoneWaiting = () => Object.values(prevent).some((x) => x.status === 'wait') || guardian?.req?.status === 'pending';
function scnWaitCheck() {
  if (!play || play.paused) return;
  if (phoneWaiting()) { if (!play.waiting) { play.waiting = true; clearTimeout(play.timer); renderScnBar(); } }
  else if (play.waiting) { play.waiting = false; clearTimeout(play.timer); play.timer = setTimeout(stepScenario, 1400); renderScnBar(); }
}
function stepScenario(force) {
  if (!play) return;
  clearTimeout(play.timer);
  if (!force && phoneWaiting()) { play.waiting = true; renderScnBar(); return; }   // resumes when the phone is done
  const { s: sc } = play;
  if (play.i >= sc.steps.length) { finishScenario(); return; }
  const [id, note] = sc.steps[play.i++];
  send({ op: 'pattern', id, on: true, note, scenario: sc.name, step: play.i, of: sc.steps.length });
  if (!play.paused) play.timer = setTimeout(stepScenario, STEP_MS);
}

function finishScenario() {
  const sc = play.s; play = null;
  narrate({ scenario: sc.name, step: sc.steps.length, of: sc.steps.length, note: `Finished at level ${level} · ${LV[level].name}. "Do this now" shows how Lemon would protect the customer.`, lv: level, done: true });
}
function stopScenario() { if (play) { clearTimeout(play.timer); play = null; } renderScnBar(); }
function narrate(n) { narr = n; renderScnBar(); }
function renderScnBar() {
  const bar = $('scnBar');
  if (!narr) { bar.hidden = true; return; }
  const mine = !!play, pct = narr.of ? Math.round((narr.step / narr.of) * 100) : 0;
  bar.style.setProperty('--c', LV[narr.lv]?.color || 'var(--lc)');
  bar.innerHTML = `<span class="sb-k">${narr.done ? '✓' : '▶'} ${esc(narr.scenario)}</span><span class="sb-s">${narr.step ? `step ${narr.step}/${narr.of}` : 'starting'}</span>` +
    `<span class="sb-n">${esc(narr.note || '')}${play?.waiting ? ' <em class="sb-w">· waiting for the phone (Lemon is asking the customer)</em>' : ''}</span>` +
    (mine ? `<span class="sb-c"><button type="button" class="pbtn xs" data-p>${play.paused ? '▶ play' : '❚❚ pause'}</button><button type="button" class="pbtn xs" data-n>next ▸</button><button type="button" class="pbtn xs" data-s>■ stop</button></span>`
      : `<span class="sb-c"><button type="button" class="pbtn xs" data-x title="hide">✕</button></span>`) +
    `<i class="sb-bar" style="width:${pct}%"></i>`;
  bar.hidden = false;
  bar.querySelector('[data-p]')?.addEventListener('click', () => { play.paused = !play.paused; clearTimeout(play.timer); if (!play.paused) play.timer = setTimeout(stepScenario, 400); renderScnBar(); });
  bar.querySelector('[data-n]')?.addEventListener('click', () => { play.waiting = false; stepScenario(true); });
  bar.querySelector('[data-s]')?.addEventListener('click', () => { stopScenario(); narr = null; renderScnBar(); });
  bar.querySelector('[data-x]')?.addEventListener('click', () => { narr = null; renderScnBar(); });
}

// ------------------------------------------------------------------ render: do this now + what happened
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
  if (actsLevel !== level) { showAllActs = false; actsLevel = level; }
  $('actFor').textContent = `level ${level} · ${L.name}`;
  const list = (ACTIONS[level] || []).filter((a) => !a.when || live.has(a.when) || done.has(a.do));
  const shown = showAllActs ? list : list.slice(0, 2);
  let html = shown.map((a, i) => {
    const isDone = a.do && done.has(a.do);
    return `<div class="act${i === 0 ? ' top' : ''}${isDone ? ' done' : ''}"><span class="n">${isDone ? '✓' : i + 1}</span><b>${esc(a.t)}</b>` +
      (a.do ? `<button type="button" class="pbtn sm ${i === 0 ? 'go' : ''}" data-do="${a.do}"${isDone ? ' disabled' : ''}>${isDone ? 'done ✓' : esc(a.btn) + ' ▸'}</button>` : '<span></span>') +
      (a.s ? `<span class="s">${esc(a.s)}</span>` : '') + '</div>';
  }).join('');
  if (list.length > 2) html += `<button type="button" class="act-more" data-more>${showAllActs ? '▴ fewer steps' : `▾ ${list.length - 2} more step${list.length - 2 > 1 ? 's' : ''}`}</button>`;
  const nx = LV[level + 1], na = nx && (ACTIONS[level + 1] || [])[0];
  if (na) html += `<div class="act-next">if it reaches <b>${nx.n} · ${esc(nx.name)}</b>: ${esc(na.t.toLowerCase())}</div>`;
  if (html === lastActions) return;   // unchanged: don't restart animations on every event
  lastActions = html;
  $('actions').innerHTML = html;
  $('actions').querySelector('[data-more]')?.addEventListener('click', () => { showAllActs = !showAllActs; renderActions(); });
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
  $('feedN').textContent = feed.length ? `${feed.length} event${feed.length > 1 ? 's' : ''}` : '';
  $('feed').innerHTML = feed.length ? feed.slice().reverse().map((f) => `<div class="f${f.ok ? ' ok' : ''}" style="--c:${LV[f.lv]?.color}"><span class="t">${fmtRel(f.rel)}</span>` +
    `<span class="l">${f.ok ? '✓' : f.lv}</span><span>${f.up ? '<b>' + esc(f.text) + '</b>' : esc(f.text)}</span></div>`).join('')
    : '<div class="fempty">Quiet so far. Call the phone and watch the map grow.</div>';
}
function render(replay) { renderLevel(replay); renderMap(); renderActions(); renderFeed(); }

// ------------------------------------------------------------------ what the caller just said
function onTranscript(m) {
  if (m.role !== 'caller' || !m.final || !m.text) return;
  lastSaid = m.text; showSaid();
}
function showSaid() {
  const was = $('said').hidden;
  if (!lastSaid) { $('said').hidden = true; if (!was) layoutMap(true); return; }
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
function onPattern(m, replay) {
  if (!P[m.id]) return;
  if (m.on) simulated.add(m.id); else { simulated.delete(m.id); seen.delete(m.id); }
  if (m.scenario) { fromScenario.add(m.id); if (Number(m.step) === 1 || !scnT0) scnT0 = Date.now(); }
  if (m.scenario) narrate({ scenario: m.scenario, step: Number(m.step), of: Number(m.of), note: m.note, lv: P[m.id].level });
  evaluate(replay, m);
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
    if (s.state === 'ended') addFeed({ rel: relNow(), lv: 1, text: 'call ended', ok: true });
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
function onPrevent(m, replay) {
  const was = prevent[m.step]?.status;
  prevent[m.step] = { status: m.status, note: m.note || '', rel: m.rel };
  if (!replay && m.status !== was && m.note) addFeed({ rel: relNow(m), lv: { warn: 4, hold: 5, voice: 6, guardian: 7, owner: 5 }[m.step] || level, text: `Lemon: ${m.note}`, ok: m.status === 'done' });
  renderPrevent(); renderFeed();
  scnWaitCheck();
}
function onGuardian(m, replay) {
  guardian = { guardian: m.guardian, req: m.req, online: m.online, customer: m.customer };
  $('gdOnline').textContent = m.online ? `● ${m.online} open` : '○ not open';
  $('gdOnline').className = m.online ? 'ok' : 'dim';
  if (!replay && m.req && ['approve', 'block', 'call'].includes(m.status)) addFeed({ rel: relNow(m), lv: 7, text: `guardian ${m.guardian.name}: ${{ approve: 'approved', block: 'blocked + froze the card', call: 'is calling Andreas' }[m.status]}`, ok: true });
  renderPrevent(); renderFeed();
  emit('lemon:guardian', { ...m, replay: !!replay });
  scnWaitCheck();
}
function onWipe(w) {
  for (const k in quotes) delete quotes[k];
  lastSaid = ''; showSaid(); renderMap();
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
  resetCall(s.reset || !(s.history || []).length ? 'fresh' : '');   // a reconnect mid-call keeps the phone's Lemon state
  callState = {}; device = s.device || {};
  if (s.guardian) onGuardian({ type: 'guardian', status: 'snapshot', ...s.guardian }, true);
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
    case 'pattern': return onPattern(ev, replay);
    case 'prevent': return onPrevent(ev, replay);
    case 'guardian': return onGuardian(ev, replay);
    case 'hold': held = !!ev.on; renderPrevent(); return emit('lemon:hold', { on: held });
    case 'state':
      if (!replay && ev.state.state === 'armed' && callState.state !== 'armed') resetCall('arm');
      if (ev.state.state !== 'connected') held = false;
      return onState(ev.state, replay);
    case 'wipe': return replay ? null : onWipe(ev);
    case 'payment': return onPayment(ev.payment, replay);
    case 'device': return onDevice(ev.device, replay);
    case 'clock': return syncClock(ev.hour);
    case 'boc': return bocStatus(ev);
    case 'motion': return onMotion(ev);
  }
}

// ------------------------------------------------------------------ live sensors from a real phone on /snatch
const motion = { pts: [], last: 0, el: null, timer: 0 };
function onMotion(m) {
  if (!motion.el) {
    motion.el = document.createElement('div');
    motion.el.id = 'motion'; motion.el.className = 'motion';
    motion.el.innerHTML = '<div class="mo-h"><b>◎ real phone sensors</b><span class="mo-ph"></span></div><canvas width="900" height="110"></canvas>' +
      '<div class="mo-v"><span class="mo-a">movement <b></b> m/s²</span><span class="mo-r">spin <b></b> °/s</span><span class="mo-t">tilt <b></b></span><span class="mo-s">steps <b></b>/s</span></div>';
    $('map').before(motion.el);   // a strip above the map: the map shrinks instead of being covered
  }
  motion.el.hidden = false; motion.last = Date.now();
  motion.pts.push({ a: m.a || 0, r: m.r || 0 });
  if (motion.pts.length > 120) motion.pts.shift();   // ~10 s at 12/s
  const q = (c) => motion.el.querySelector(c);
  q('.mo-ph').textContent = { learn: 'learning the owner\'s grip', armed: 'on the table · waiting for a grab', snatched: 'SNATCHED', 'thief in the bank app': 'thief in the bank app' }[m.phase] || m.phase || '';
  q('.mo-ph').classList.toggle('bad', m.phase === 'snatched' || m.phase === 'thief in the bank app');
  q('.mo-a b').textContent = (m.a || 0).toFixed(1);
  q('.mo-r b').textContent = Math.round(m.r || 0);
  q('.mo-t b').textContent = m.b != null ? `${Math.round(m.b)}° / ${Math.round(m.g || 0)}°` : '–';
  q('.mo-s b').textContent = (m.steps || 0).toFixed(1);
  const cv = q('canvas'), c = cv.getContext('2d'), W = cv.width, H = cv.height;
  c.clearRect(0, 0, W, H);
  c.strokeStyle = 'rgba(0,0,0,.08)'; c.lineWidth = 1;
  for (const y of [0.25, 0.5, 0.75]) { c.beginPath(); c.moveTo(0, H * y); c.lineTo(W, H * y); c.stroke(); }
  const line = (key, max, color) => {
    c.beginPath(); c.strokeStyle = color; c.lineWidth = 3; c.lineJoin = 'round';
    motion.pts.forEach((p, i) => { const x = (i / 119) * W, y = H - 4 - Math.min(1, p[key] / max) * (H - 8); i ? c.lineTo(x, y) : c.moveTo(x, y); });
    c.stroke();
  };
  line('r', 600, '#e09b00');
  line('a', 25, '#de4b2b');
  clearTimeout(motion.timer);
  motion.timer = setTimeout(() => { if (Date.now() - motion.last > 9000 && motion.el) motion.el.hidden = true; }, 10000);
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
$('arm').onclick = () => { stopScenario(); send({ op: 'arm', scenario, caller_id: $('cid').value, lang: $('lang').value }); };
$('reset').onclick = () => {
  if (['ringing', 'connected'].includes(callState.state) && !confirm('A call is running. Reset ends it and starts again from level 1. Go ahead?')) return;
  stopScenario(); send({ op: 'reset' });
};
$('end').onclick = () => send({ op: 'end' });
$('scnBtn').onclick = () => { const m = $('scnPop'); m.hidden = !m.hidden; $('ctlMore').hidden = true; $('scnBtn').setAttribute('aria-expanded', String(!m.hidden)); if (!m.hidden) renderScnPop(); };
$('more').onclick = () => { $('scnPop').hidden = true; const m = $('ctlMore'); m.hidden = !m.hidden; $('more').setAttribute('aria-expanded', String(!m.hidden)); $('more').textContent = m.hidden ? 'demo controls ▴' : 'demo controls ▾'; };
document.querySelectorAll('#dev input').forEach((i) => i.onchange = () => send({ op: 'device', key: i.dataset.k, on: i.checked }));
document.querySelectorAll('#clk .pbtn').forEach((b) => b.onclick = () => send({ op: 'clock', hour: b.dataset.h === '' ? null : Number(b.dataset.h) }));
$('bocStat').addEventListener('click', (e) => { if (e.target.tagName !== 'A') send({ op: 'boc_probe' }); });
$('callUrl').textContent = location.host + '/call';
$('gdUrl').textContent = location.host + '/guardian';
if ($('snUrl')) $('snUrl').textContent = location.host + '/snatch';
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
addEventListener('resize', () => { fitPhone(); clearTimeout(rz); rz = setTimeout(() => layoutMap(true), 80); });
if (innerWidth <= 820) {
  document.body.classList.add('stack');
  if (coarse) $('mobile').hidden = false;   // a phone opened the site: offer to be the caller
}
$('mbAnyway').onclick = () => { $('mobile').hidden = true; fitPhone(); layoutMap(true); window.FylaxPhone?.start(); };
new ResizeObserver(() => { clearTimeout(rz); rz = setTimeout(() => layoutMap(true), 60); }).observe($('map'));

buildMap(); fitPhone(); render(true); connect();
if ($('mobile').hidden) window.FylaxPhone?.start();
requestAnimationFrame(() => { fitPhone(); layoutMap(true); });
