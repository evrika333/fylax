// End-to-end SME mode test: the dashboard only (1920x1080), driven like the presenter would.
//   LD_LIBRARY_PATH=.chromelibs/root/usr/lib/x86_64-linux-gnu FONTCONFIG_FILE=.chromelibs/fonts.conf node run-sme.mjs
// Opens the supplier batch, marks the approver as on a call, runs the review, verifies the
// changed IBAN on the number on file, gets the second approval and sends the batch.
// Resets the batch at the end so the live demo starts clean.
import { chromium } from 'playwright-core';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';

const here = path.dirname(new URL(import.meta.url).pathname);
const ROOT = path.resolve(here, '../..');
const BASE = process.env.FYLAX_URL || 'http://127.0.0.1:3301';
const KEY = readFileSync(path.join(ROOT, 'data/access_key'), 'utf8').trim();
const SHOTS = process.env.SHOTS || path.join(here, 'out');
mkdirSync(SHOTS, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const events = [];
const checks = [];
const check = (name, ok, detail = '') => { checks.push({ name, ok: !!ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  · ' + detail : ''}`); };
const lastSme = () => [...events].reverse().find((e) => e.type === 'sme')?.sme;
const waitSme = async (pred, ms, label) => {
  const t = Date.now();
  while (Date.now() - t < ms) { const s = lastSme(); if (s && pred(s)) return s; await sleep(150); }
  throw new Error('timeout waiting for ' + label);
};
const line = (s, n) => s.lines.find((x) => x.n === n);

const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']   /* --disable-gpu crashed headless Chrome here (trap int3) */ });
const dash = await (await browser.newContext({ viewport: { width: 1920, height: 1080 } })).newPage();
dash.on('pageerror', (e) => { console.log('[dash pageerror]', e.message); check('no page errors', false, e.message); });
dash.on('websocket', (ws) => ws.on('framereceived', (f) => { try { const m = JSON.parse(f.payload); if (m.type !== 'snapshot') events.push(m); } catch { /* */ } }));

await dash.goto(`${BASE}/dashboard?k=${KEY}`);
await dash.waitForSelector('#nl-call');
await dash.waitForSelector('#live.on', { timeout: 15000 });
await sleep(300);
await dash.evaluate(() => document.getElementById('smeReset').click());   // start from a clean batch
await sleep(400);
await dash.click('#smeOpen');
let s = await waitSme((x) => x.loaded, 5000, 'batch loaded');
check('batch loaded from Jinius (mock)', s.lines.length === 7 && events.some((e) => e.type === 'api' && e.path.startsWith('/jinius/v1/invoices') && e.mock),
  `${s.lines.length} lines · €${s.total}`);
check('overlay visible', await dash.isVisible('#sme'));

await dash.check('#sme [data-sk="on_call"]');
await waitSme((x) => x.on_call, 3000, 'on_call');
await dash.click('#smeReview');
s = await waitSme((x) => x.reviewed, 8000, 'review');
const tiers = Object.fromEntries(s.lines.map((x) => [x.n, x.tier]));
check('clean lines stay T0 while the approver is on a call', [1, 2, 3, 7].every((n) => tiers[n] === 'T0'), JSON.stringify(tiers));
const t4 = line(s, 4);
check('changed supplier IBAN → T3 locked (HR_SME_IBAN_CHANGE)', t4.tier === 'T3' && t4.status === 'locked' && t4.hard_rules.some((h) => h.id === 'HR_SME_IBAN_CHANGE'),
  `score ${t4.score} · VoP ${t4.vop.result} · ${t4.reasons.map((c) => c.code).join(',')}`);
const t5 = line(s, 5);
check('approver on a call + above-normal amount → T2 second approver', t5.tier === 'T2' && t5.status === 'needs_2nd', `score ${t5.score}`);
const t6 = line(s, 6);
check('new beneficiary slipped into the batch → T1 confirm', t6.tier === 'T1' && t6.status === 'check');
check('VoP checked on every line', events.filter((e) => e.type === 'api' && e.path.startsWith('/mock/vop · line')).length === 7);
const risk = [...events].reverse().find((e) => e.type === 'risk' && String(e.why).startsWith('SME'));
check('risk gauge shows the worst line', risk && risk.tier === 'T3', risk?.why);
check('locked line auto-selected with verify-by-phone panel', await dash.isVisible('#smeDetail [data-call]'));
await sleep(600);
await dash.screenshot({ path: path.join(SHOTS, 'dashboard-SME-review-1920x1080.png') });

await dash.click('#smeDetail [data-call]');
await dash.click('#smeDetail [data-v="not_changed"]');
s = await waitSme((x) => line(x, 4).verified === 'not_changed', 5000, 'verify');
check('verified on the number on file: IBAN restored, line ready', line(s, 4).status === 'ready' && line(s, 4).tier === 'T0' && line(s, 4).iban === line(s, 4).iban_on_file,
  `score ${line(s, 4).score}`);
check('fake IBAN reported to the shared mule list (hashed)', events.some((e) => e.type === 'api' && e.path.includes('iban-report')));

await dash.click('#smeReq2');
await waitSme((x) => x.second_requested, 3000, '2nd requested');
await dash.click('#smeOk2');
s = await waitSme((x) => line(x, 5).approved2, 3000, '2nd approved');
check('second approver approves line 5', line(s, 5).status === 'ready');
await dash.click('#smeSubmit');
s = await waitSme((x) => x.submitted, 5000, 'submit');
check('bulk payment sent to BoC B2B (mock) · nothing held back', s.submitted.status === 'ACCEPTED' && s.submitted.lines === 7 && s.submitted.held === 0,
  `${s.submitted.bulk_id} · ${s.submitted.lines} lines €${s.submitted.total}`);
check('B2B calls in the API log', events.some((e) => e.type === 'api' && e.path === '/b2b/v1/bulk-payments') && events.some((e) => e.type === 'api' && e.path.endsWith('/authorize')));
await sleep(500);
await dash.screenshot({ path: path.join(SHOTS, 'dashboard-SME-sent-1920x1080.png') });

// leave the live demo clean
await dash.evaluate(() => document.getElementById('smeReset').click());
await sleep(500);
check('batch reset for the live demo', !lastSme().reviewed && !lastSme().submitted);
await dash.click('#smeClose');
await browser.close();

writeFileSync(path.join(here, 'out', 'events-SME.json'), JSON.stringify({ ran_at: new Date().toISOString(), checks, events }, null, 1));
const failed = checks.filter((c) => !c.ok);
console.log(`\n${checks.length - failed.length}/${checks.length} checks passed`);
process.exit(failed.length ? 1 : 0);
