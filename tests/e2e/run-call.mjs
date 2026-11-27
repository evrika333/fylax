// End-to-end call test: dashboard + caller + customer in headless Chromium, fake mics fed
// with the synthetic call scripts (bench/clips/script/<script>_<role>.wav).
//
//   LD_LIBRARY_PATH=.chromelibs/root/usr/lib/x86_64-linux-gnu FONTCONFIG_FILE=.chromelibs/fonts.conf \
//     node run-call.mjs B el        # or: A el, B en
//
// Records the dashboard WebSocket stream. Before anything is saved, transcript / cue /
// LLM text is REDACTED to {len, sha} so this test never writes a transcript to disk.
// Raw ASR strings stay in memory and are handed to the disk-grep check (no-trace.sh) via
// a pipe at the end, never as a file.
import { chromium } from 'playwright-core';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import path from 'node:path';

const here = path.dirname(new URL(import.meta.url).pathname);
const ROOT = path.resolve(here, '../..');
const BASE = process.env.FYLAX_URL || 'http://127.0.0.1:3300';
const KEY = readFileSync(path.join(ROOT, 'data/access_key'), 'utf8').trim();
const scenario = process.argv[2] || 'B';
const lang = process.argv[3] || 'el';
const SHOTS = process.env.SHOTS || path.join(here, 'out');
mkdirSync(path.join(here, 'out'), { recursive: true });
const clip = (role) => path.join(ROOT, `bench/clips/script/${scenario}_${lang}_${role}.wav`);
const sha = (s) => createHash('sha256').update(s).digest('hex').slice(0, 12);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const args = (wav) => ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required',
  '--disable-gpu', ...(wav ? [`--use-file-for-fake-audio-capture=${wav}`] : [])];

const events = [];         // full stream, in memory
const asrStrings = [];     // raw transcript strings for the no-trace grep (memory only)
const checks = [];
const check = (name, ok, detail = '') => { checks.push({ name, ok: !!ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  · ' + detail : ''}`); };
const waitFor = async (pred, ms, label) => {
  const t = Date.now();
  while (Date.now() - t < ms) { const e = events.find(pred); if (e) return e; await sleep(200); }
  throw new Error('timeout waiting for ' + label);
};

const bDash = await chromium.launch({ args: args(null) });
const bCaller = await chromium.launch({ args: args(clip('caller')) });
const bCust = await chromium.launch({ args: args(clip('customer')) });
const dash = await (await bDash.newContext({ viewport: { width: 1920, height: 1080 } })).newPage();
const caller = await (await bCaller.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })).newPage();
const custCtx = await bCust.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const cust = await custCtx.newPage();
for (const [n, p] of [['dash', dash], ['caller', caller], ['cust', cust]]) p.on('pageerror', (e) => console.log(`[${n} pageerror]`, e.message));

dash.on('websocket', (ws) => ws.on('framereceived', (f) => {
  try {
    const m = JSON.parse(f.payload);
    if (m.type === 'snapshot') return;
    events.push(m);
    if (m.type === 'transcript' && m.final) asrStrings.push(m.text);
  } catch { /* binary */ }
}));

const T0 = Date.now();
await dash.goto(`${BASE}/dashboard?k=${KEY}`);
await dash.waitForSelector('#nl-call');
await cust.goto(`${BASE}/call/customer?auto=1&k=${KEY}`);
await caller.goto(`${BASE}/call/caller?auto=1&k=${KEY}`);
await sleep(800);
await dash.click(`#scen [data-s="${scenario}"]`);
await dash.selectOption('#lang', lang);
await dash.fill('#cid', '22128000');
await dash.click('#arm');

const conn = await waitFor((e) => e.type === 'node' && e.id === 'registry' && (e.status === 'pass' || e.status === 'fail'), 20000, 'registry');
check('call connected via auto-dial/auto-answer', events.some((e) => e.type === 'node' && e.id === 'call' && e.status === 'pass'));
check(`registry ${scenario === 'A' ? 'PASS (BoC token)' : 'FAIL (no token)'}`, conn.status === (scenario === 'A' ? 'pass' : 'fail'), conn.evidence);
const cli = events.find((e) => e.type === 'node' && e.id === 'callerid' && ['pass', 'fail'].includes(e.status));
check(`caller-ID ${scenario === 'A' ? 'pass' : 'spoofed'}`, cli && cli.status === (scenario === 'A' ? 'pass' : 'fail'), cli?.evidence);
await waitFor((e) => e.type === 'node' && e.id === 'consent' && e.status === 'pass', 10000, 'consent');
check('consent beep + notice acknowledged by both phones', true);
await cust.waitForSelector('#banner:not([hidden])');
await sleep(700);
const bannerText = await cust.textContent('#banner .b-el');
check('customer banner', scenario === 'A' ? bannerText.includes('Επαληθεύτηκε') : bannerText.includes('ΔΕΝ σας καλεί'), bannerText);
await cust.screenshot({ path: path.join(SHOTS, `phone-customer-${scenario}-banner.png`) });
await caller.screenshot({ path: path.join(SHOTS, `phone-caller-${scenario}.png`) });

// let the scripted conversation play (≈ 40-50 s of audio incl. 4 s lead-in)
const scriptLen = scenario === 'A' ? 32000 : 52000;
const firstTx = await waitFor((e) => e.type === 'transcript' && e.final, 30000, 'first final transcript');
check('live transcript (first final segment)', !!firstTx, `delay ${firstTx.delay_ms} ms · asr ${firstTx.asr_ms} ms · ${firstTx.audio_s}s audio`);
await sleep(Math.max(0, scriptLen - (Date.now() - T0)));
if (scenario === 'B') {
  const otp = await waitFor((e) => e.type === 'cue' && e.code === 'cue_otp', 25000, 'otp cue').catch(() => null);
  const safe = await waitFor((e) => e.type === 'cue' && e.code === 'cue_safe_account', 15000, 'safe-account cue').catch(() => null);
  check('cue: OTP/code request detected', !!otp);
  check('cue: "safe account" detected', !!safe);
  const risk = [...events].reverse().find((e) => e.type === 'risk');
  check('call-phase tier reaches T2 from content (capped, no payment yet)', risk && risk.tier === 'T2', `score ${risk?.score} capped=${risk?.content_capped}`);
  check('T2 interstitial shown on the customer phone', await cust.isVisible('#inter'));
  await cust.screenshot({ path: path.join(SHOTS, `phone-customer-B-interstitial.png`) });
  await cust.click('#interOk');
} else {
  const cues = events.filter((e) => e.type === 'cue' && ['cue_otp', 'cue_safe_account', 'cue_remote_access', 'cue_secrecy'].includes(e.code));
  check('no scam-request cues in a real BoC call', cues.length === 0, cues.map((c) => c.code).join(','));
}
const finals = events.filter((e) => e.type === 'transcript' && e.final);
const delays = finals.map((e) => e.delay_ms).sort((a, b) => a - b);
const med = delays[Math.floor(delays.length / 2)], p90 = delays[Math.floor(delays.length * 0.9)];
check('transcript segments from both sides', new Set(finals.map((e) => e.role)).size === 2, `${finals.length} finals · end-to-end delay median ${med} ms, p90 ${p90} ms`);
check('end-to-end transcript delay under ~3 s (median)', med < 3000, `${med} ms`);

// ---- payments on the customer phone
async function pay(name, iban, amount) {
  await cust.evaluate(() => { document.getElementById('result').hidden = true; document.getElementById('appHome').hidden = false; });
  await cust.click('#newPayee');
  await cust.fill('#fName', name); await cust.fill('#fIban', iban); await cust.fill('#fAmount', String(amount)); await cust.fill('#fRef', 'test');
  const n = events.filter((e) => e.type === 'payment').length;
  await cust.click('#payForm button[type=submit]');
  await waitFor((e) => e.type === 'payment' && events.filter((x) => x.type === 'payment').indexOf(e) >= n, 15000, 'payment event');
  await sleep(400);
  return [...events].reverse().find((e) => e.type === 'payment').payment;
}
const payees = await (await cust.request.get(`${BASE}/api/payees`)).json();
if (scenario === 'B') {
  const p1 = await pay(payees.demo.safe_account.name, payees.demo.safe_account.iban, 2000);
  check('safe-account transfer €2,000 → T3 HOLD', p1.tier === 'T3' && p1.status === 'held', `${p1.tier} ${p1.status} score ${p1.score} vop ${p1.vop?.result}`);
  check('BoC /payments/initiate called, /execute withheld', !!p1.boc_payment_id && !events.some((e) => e.type === 'api' && e.path.includes('/execute')));
  const rule = [...events].reverse().find((e) => e.type === 'risk');
  check('hard rule HR_CALL_NEWPAYEE_LARGE fired', rule.hard_rules.some((h) => h.id === 'HR_CALL_NEWPAYEE_LARGE'));
  await cust.screenshot({ path: path.join(SHOTS, `phone-customer-B-hold.png`) });
  await dash.addStyleTag({ content: '#transcript .txt{filter:blur(7px)}' });   // screenshots never show transcript text
  await dash.screenshot({ path: path.join(SHOTS, 'dashboard-B-hold-1920x1080.png') });
  const p2 = await pay(payees.demo.mule.name, payees.demo.mule.iban, 2700);
  check('"other account" on mule list → T4 BLOCK', p2.tier === 'T4' && p2.status === 'blocked', `${p2.tier} ${p2.status} score ${p2.score}`);
  await cust.click('#rFreeze');
  await waitFor((e) => e.type === 'api' && e.path.includes('/freeze'), 5000, 'freeze');
  check('card freeze (mock) called', true);
  await cust.screenshot({ path: path.join(SHOTS, `phone-customer-B-block.png`) });
  await dash.screenshot({ path: path.join(SHOTS, 'dashboard-B-block-1920x1080.png') });
  await cust.request.post(`${BASE}/api/pay/${p1.id}/cancel`);
  await waitFor((e) => e.type === 'payment' && e.payment.id === p1.id && e.payment.status === 'cancelled', 5000, 'cancel');
  check('held payment cancelled: money never left', true);
} else {
  const eac = payees.payees.find((p) => p.id === 'p-eac');
  const p = await pay(eac.name, eac.iban, 86.4);
  check('known payee, usual amount → T0', p.tier === 'T0', `${p.tier} score ${p.score} vop ${p.vop?.result}`);
  const popup = custCtx.waitForEvent('page');
  await cust.click('#rGo');
  const sca = await popup;
  await sca.waitForURL(/authorize/, { timeout: 10000 });
  check('SCA redirect opened in a new tab (call keeps running)', sca.url().includes('/authorize'), sca.url().replace(/code=[^&]+/, 'code=…'));
  await sca.click('a.btn.ok');
  await waitFor((e) => e.type === 'payment' && e.payment.status === 'completed', 15000, 'execute');
  const done = [...events].reverse().find((e) => e.type === 'payment').payment;
  check('BoC /execute → CPLT', done.status === 'completed', `ref ${done.ref}`);
  await sleep(500);
  await cust.screenshot({ path: path.join(SHOTS, `phone-customer-A-paid.png`) });
  await dash.addStyleTag({ content: '#transcript .txt{filter:blur(7px)}' });
  await dash.screenshot({ path: path.join(SHOTS, 'dashboard-A-paid-1920x1080.png') });
  const maxRisk = Math.max(...events.filter((e) => e.type === 'risk').map((e) => e.score));
  check('Call A stays green (max score < 0.30)', maxRisk < 0.3, `max ${maxRisk.toFixed(3)}`);
}

// ---- end of call + wipe
await dash.click('#end');
const wipe = await waitFor((e) => e.type === 'wipe', 10000, 'wipe');
check('wipe: audio rings zeroed + transcript dropped', wipe.ring_bytes > 0 && wipe.transcript_bytes > 0,
  `${wipe.total_cleared_bytes} B cleared (ring ${wipe.ring_bytes}, transcript ${wipe.transcript_bytes}, ${wipe.segments} segs), ${wipe.audio_processed_bytes} B audio streamed`);
await sleep(1800);
await dash.screenshot({ path: path.join(SHOTS, `dashboard-${scenario}-wipe-1920x1080.png`) });
// a fresh dashboard must not be able to replay any transcript
const snap = await dash.evaluate(async () => {
  return await new Promise((res) => { const w = new WebSocket(location.origin.replace('http', 'ws') + '/ws/dashboard'); w.onmessage = (e) => { res(e.data); w.close(); }; });
});
const snapObj = JSON.parse(snap);
const leaked = snapObj.history.filter((e) => e.type === 'transcript' || e.type === 'cue').length;
check('replay history after wipe holds no transcript/cue events', leaked === 0, `${snapObj.history.filter((e) => e.type === 'wiped').length} events purged`);
await Promise.all([bDash.close(), bCaller.close(), bCust.close()]);

// ---- save the REDACTED stream
const redact = (e) => {
  const o = { ...e };
  for (const k of ['text', 'evidence']) if (typeof o[k] === 'string' && (o.type === 'transcript' || o.type === 'cue')) o[k] = { len: o[k].length, sha: sha(o[k]) };
  if (o.type === 'node' && (o.id === 'cues' || o.id === 'llm')) o.evidence = '(redacted)';
  return o;
};
const outFile = path.join(here, 'out', `events-${scenario}-${lang}.json`);
writeFileSync(outFile, JSON.stringify({ scenario, lang, ran_at: new Date().toISOString(), checks, events: events.map(redact) }, null, 1));
console.log(`\nwrote redacted event stream (${events.length} events) → ${path.relative(ROOT, outFile)}`);

// ---- prove nothing was written: grep disk + logs for the exact ASR strings (passed via stdin)
const probes = [...new Set(asrStrings.filter((s) => s.length >= 12))].slice(0, 30);
const g = spawnSync('bash', [path.join(here, 'no-trace.sh'), String(Math.ceil((Date.now() - T0) / 60000) + 2)], { input: probes.join('\n') + '\n', encoding: 'utf8' });
process.stdout.write(g.stdout); process.stderr.write(g.stderr);
check('no transcript string or audio file found on disk / in logs', g.status === 0);
const failed = checks.filter((c) => !c.ok);
console.log(`\n${checks.length - failed.length}/${checks.length} checks passed`);
process.exit(failed.length ? 1 : 0);
