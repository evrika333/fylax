# Lemon: anti-scam call centre + live check dashboard

Lemon (first called Fylakas, then Fylax).

## Goal: end the race between scammers and security teams

Right now fraud defence is an endless race. Scammers come up with a new trick, security teams build a defence for that trick, and the scammers move on to the next one. Lemon is built to end that race. It doesn't chase tricks. **Whatever the scam is, when something bad happens there is an anomaly in behaviour**: in how the customer acts, what the call asks for, how the phone is held and used, and where the money goes. Lemon watches that behaviour all the time, places it on **7 threat levels**, and takes the precaution that fits each level: a quiet badge, a warning, putting the caller on hold, a voice check, and finally a guardian's approval and locked payments. A new scam method still has to produce the anomaly, so it still gets caught. That breaks the cycle once and for all.

Hackathon MVP for the **Bank of Cyprus Fintech Hackathon 7.0** (27–29 Nov 2026).
The server **is the call centre**. Two phones join one call through it. A laptop dashboard shows every check that the call and the payment go through, live: caller-ID spoofing, BoC's own call registry, live Greek/English transcript, scam-cue detection, BoC sandbox calls, name check, mule list, fused risk score, friction tier, the action sent to the phone, and the end-of-call memory wipe.
**SME mode** (dashboard button **C · SME batch**) runs the same engine over a business's supplier payment batch: a supplier IBAN "changed" by email is locked until it is verified on the phone number on file, a new beneficiary slipped into the batch is flagged, and an approver who is on a call needs a second approver for above-normal amounts.

> Design source: the team's design notes (not in this repo).

## URLs

**Currently public: no key needed** (`FYLAX_OPEN=1` in `.env`). Anyone with the URL can open every page, arm calls and take a phone slot. To require the key again, set `FYLAX_OPEN=0` in `.env` and run `systemctl --user restart fylax`.

With the key required, open a link **with `?k=<access key>`** the first time on each device. That sets a cookie, and plain links work after that.
The key is in `data/access_key`.

| Screen | URL |
|---|---|
| **Split view** (laptop): the customer's phone, simulated and clickable, on the left + Lemon's 7 risk levels and behaviour map on the right | `https://fylax.fremmy.net/` |
| **Call that phone** from any other phone (short link, = the caller page) | `https://fylax.fremmy.net/call` |
| **Guardian's phone** (Lemon level 7: approve / block / call; open it on a second phone) | `https://fylax.fremmy.net/guardian` |
| Laptop dashboard (projector, 1920×1080, check network + SME mode) | `https://fylax.fremmy.net/dashboard?k=KEY` |
| Caller phone (teammate: scammer or BoC agent) | `https://fylax.fremmy.net/call/caller?k=KEY` |
| Customer phone | `https://fylax.fremmy.net/call/customer?k=KEY` |

Locally, `http://127.0.0.1:3300/...` works too (desktop browsers allow the mic on localhost).

**Use headphones on both phones.** Browsers don't echo-cancel audio played through Web Audio. On a loudspeaker, each phone's mic picks the other side up again.
Since 2026-11-28, the split view and the call pages route the far-end voice through a local WebRTC loopback (`web/aec.js`) in Chromium browsers (desktop Chrome/Edge, Android Chrome). Chrome's echo canceller then removes it, so the laptop can play the caller on its speakers. The in-call screen says "echo cancelling on" when this path is up. Safari/iOS and any failure fall back to the old direct playback.

### Split view: one laptop + one other phone

`/` shows the customer's phone (left) next to a compact live dashboard (right). The phone is a real customer-phone client (same socket, audio and payment API as `/call/customer`) inside a small clickable phone:
- **Home**: clock, a Lemon widget (call verdict), apps: Phone (recents with Lemon's verdict), Messages, Bank of Cyprus (icon label "BoC"), Lemon. The bar at the bottom = home. A green pill in the status bar returns to a running call.
- **Incoming call** (rings and buzzes once the page has had any click) → answer → in-call screen with the registry banner, nudges, mic level, mute, hang up. T2+ warnings cover the phone until acknowledged.
- **Bank of Cyprus** (demo bank app): balance (the same cached BoC read the payment check uses, labelled REAL sandbox / MOCK), recent activity (Lemon ledger, synthetic), pay (saved payees, new payee + demo shortcuts, every tier's screen, SCA in a small popup window), card (freeze/unfreeze, mock).
- **Lemon app**: the call right now + warning level, **"Is Bank of Cyprus calling me right now?"** (asks the call registry, logged on the dashboard), alerts, in-app call-back, freeze card, trusted contact, what Lemon checks.
- **Messages**: the dashboard toggle *"BoC" SMS with a link* delivers a fake SMS. Tapping the link shows Lemon's sheet, and "delete and report" switches the signal off. *Remote-access app* puts a RemoteDesk icon on the home screen and *screen sharing* puts a red pill in the status bar. Both can be removed from the phone.

**The right side (since 2026-11-28): Lemon's 7 behavioural levels**, compact and incremental: it starts almost empty and grows as the scam progresses.
- **Level bar** (one row): the current level (1 Calm · 2 Contact · 3 Impersonation · 4 Pressure · 5 Access grab · 6 Money move · 7 Loss), one line on what it means, and a 7-step bar. The next level is outlined.
- **Behaviour map**: "you" in the middle and the 7 levels around it. Only what matters is drawn: patterns seen in this call (max 4 per level, then a "+N more" chip) and the next level's 3 most likely patterns, dashed. New patterns pop in, with the caller's words when they came from speech, and get a ✓ when they stop. Each pattern has a source icon (☎ call · ✉ messages · ▣ app use · ◎ phone sensors · ⌨ typing · ↪ login · ⚙ account · € payment). **Click a level** to see all its patterns, live or placeholder.
- **135 patterns** in `frontend/src/data/levels.ts` (11-33 per level), each with a log-odds **weight** (from the bank model, the research strength, or a level default) shown in the level list. Since 2026-11-28 most come from the risk-signal research (`fylax-risk-signals.md` / `signals.csv`: 59 signals in 5 families, BEH- behaviour, DEV- device, CALL- telco, TXN- transaction, CTX- context); each such pattern carries a `ref` (e.g. `DEV-05`), shown as a tag in the level list and in the tooltip. Signals the research marks NEVER USE (phone price tier, inferred emotion, cognitive decline, personality traits) were left out on purpose. About 20 have a live source (speech cues, registry, caller ID, device toggles, payment checks). The rest are triggered by scenarios, by the real phone on `/snatch`, or by hand (e.g. phone held at the ear while paying via gyro + proximity, slow/hesitant typing, IBAN pasted or dictated, SIM swap, accessibility access, new-device login, limit raised, savings broken, crypto payee, split payments). The level list has a **simulate** button for them (dashboard op `pattern` → event `pattern`, cleared when a new call is armed). Device and typing patterns are meant to be computed on the phone; only the yes/no code would leave it.
- **Do this now**: the top 2 steps for the level (more behind "▾ N more steps") and one line on the next level. Steps with a button do it on the demo phone (hang up, ask Lemon, call-back, freeze card, uninstall the remote app, stop sharing, delete the SMS).
- **What happened**: a short log of patterns and level changes for this call.
- **▶ scenarios** (bottom bar): plays a scam type step by step on the map (not scored by the bank's model). **Since 2026-11-28 evening it also drives the phone's prevention ladder** (below), and it pauses while the phone waits for the customer or the guardian. It resets first, then lights one pattern every 2.6 s through the server (op `pattern` with `note`/`scenario`/`step`/`of`), so every open screen shows the same narration bar (pause, next, stop on the screen that plays it). 10 scenarios in `frontend/src/data/levels.ts` (`SCENARIOS`): banking trojan (fake app: sideload → accessibility → overlay → remote taps → instant payment), money-mule recruitment, fake bank call → "safe account" (16 steps), remote-access "tech support", SIM swap takeover, investment/crypto, "police" + courier card collection, late-night "family emergency", **stolen, unlocked phone**, and a real bank call that stays at level 1. A scenario's call steps count as an ongoing call (so "hang up" is offered).
- **↺ reset** (bottom bar): dashboard op `reset` → ends any call, blank session (level 1, no payments, no simulated patterns, real clock), unfreezes the demo card and sends a fresh snapshot to every screen. Asks first if a call is running.
- **Demo controls** (bottom bar): call link, scenario A/B, arm, end; "demo controls ▴" opens caller ID, language, phone signals, demo clock, held payments (release/cancel), system status.

Your level = the highest level with a pattern seen in this call, raised to at least 6 when the bank holds a payment (T3) and to 7 when it blocks one (T4). A verified bank call clears "unexpected call", and opening the bank app during a verified call doesn't count. **Levels, patterns and actions are plain data in `frontend/src/data/levels.ts`**: edit that file to plug in new behavioural research; the React app draws everything from it. The bank's detailed view (the 16 checks, score chart, transcript, API log, SME mode) is `/dashboard` ("bank view ↗" in the top bar).

### The interface (React rewrite, 2026-11-28)

- **The page darkens as the threat rises.** Calm is a bright, light UI; Loss is deep dark. The colour tokens are registered CSS
  properties, so the browser interpolates them smoothly; text flips from dark to light between levels 4 and 5, where the
  background is still mid-tone, so contrast stays readable in every state.
- **Ambient threat glow**: an edge vignette in the level colour whose strength and pulse rate rise with the level (none at Calm,
  a fast red pulse at Loss), on the page and inside the phone frame. Off with `prefers-reduced-motion`.
- **Readable from the back of the room**: the level number and name, what Lemon is doing right now, and the owner match.
- **Realistic iPhone frame** (Dynamic Island, iOS status bar, home indicator) with a subtle cursor-follow tilt; it holds still
  while you use it, and recoils when the real phone on `/snatch` is snatched.
- **Lemon view**: a heartbeat monitor of the session. It beats faster as the level rises, spikes when a suspicious behaviour
  fires, and climbs through the level lines (a level is reached when its patterns' summed weight passes its threshold).
- **Bank view**: the account as the bank sees it without Lemon: only account activity, nothing from Lemon.
- **Scenario picker as cards** (target level, steps, play), staggered "do this now" steps, a spring-animated level change.
- **One component draws the snatch phone** everywhere: on the iPhone itself, mirrored in the laptop's phone frame, and in the bank view.

### The core idea: behaviour, not scam lists

Scam scripts change every month: new stories, new apps, AI voices. Lemon doesn't keep a list of tricks. It watches **how the customer and the phone behave**: who is calling and whether the bank's registry backs it, what the caller asks for, how the phone is held and typed on, how the apps are used, where, when, and what the payment looks like. A new script still has to make the customer do unusual things (stay on the line, open the bank app mid-call, type a dictated IBAN, pay a new payee far above normal), and those show up. The same works without any call at all: a **stolen, unlocked phone** with the bank app open is still used by someone whose typing rhythm, grip and app use aren't the owner's. The **owner match** drops and Lemon locks money actions. (Live sources today: speech cues, registry, caller ID, device toggles, payments. Sensor and typing patterns are placeholders, meant to be computed on the phone, with only the score leaving it. A trained model would replace the hand-set weights.)

### Prevention ladder: what Lemon does on the phone at each level (2026-11-28)

| Level | On the phone | Details |
|---|---|---|
| 1-3 | **Lemon badge** in the status bar (lemon + level number, colour of the level) | the home widget and the Lemon app show the level too |
| 4 Pressure | **Warning notification** ("Lemon · warning: time pressure…") | goes into the Lemon app's alerts |
| 5 Access grab | **Lemon puts the caller on hold**: full screen, "This caller asked for a code…", **hang up** / resume | real call: op `hold` → the server stops relaying audio both ways (speech checks continue) and the caller page shows "On hold". No call (e.g. SIM swap): a notification "access paused" instead |
| 6 Money move | **AI voice check** (scripted, English, browser speech): "Is someone on the phone with you, telling you what to do?" → bank/police? → secrecy/hurry? → do you know the payee? Answer by **voice** (Chrome speech recognition: yes/no) or the yes/no buttons | the call stays on hold during the check. Scam → "This is a scam… hang up" (+ ask the guardian / continue anyway). OK → call resumes. No answer twice → the guardian |
| 7 Loss | **Guardian request**: money actions locked (the bank app refuses payments), the guardian's phone (`/guardian`) rings with what Lemon noticed (pattern labels + amount, never call words): **approve** (unlocks) · **block** (freezes the card) · **I'll call him first** (stays locked, then approve/block) | if no guardian screen is open, the phone overlay offers "demo: approve / block as guardian" |
| owner < 40% | "This doesn't look like Andreas": money locked even though the phone and the bank app are unlocked, voice check **skipped** (no point asking the thief), straight to the guardian | owner match = 97 minus the `own` weight of each pattern seen (snatch, unfamiliar place, grip, app use, typing rhythm, remote control) |

- Data in `frontend/src/data/levels.ts`: `PREVENT` (the row), `VOICE` (the script), `OWNER_LOCK`, `own` per pattern, new patterns *Phone snatched, Unfamiliar place, Held differently, Unfamiliar app use, Typing rhythm not yours*.
- Code: `frontend/src/core/phone/guard.ts` (the prevention ladder) acts on the level updates from `frontend/src/core/session.ts` and reports each step (op `prevent` → event `prevent`). Only the screen that holds the customer phone acts. The right side shows a **"Lemon steps in" row** under the level bar (● now / ✓ / skipped, with what happened) and the **owner match** meter. The Lemon app has "how Lemon protects you", "is it you? owner match" and **your guardian** (set up beforehand, **change** → op `guardian_set`).
- Server (`app/session.py`): `Hub.set_hold`, `prevent`, `guardian_request/answer/set/clear`; `/ws/guardian`; reset and arm clear the request.
- Live Call B: a T3 hold already counts as level 7 ("payment stopped"), so the guardian is asked there and payments lock. Approve on the guardian phone to go on to the T4 mule transfer, or block to end the story there.

**Calling it from another device**: open `fylax.fremmy.net/call` on any phone → pick **real BoC agent** (Call A) or **scammer, spoofs BoC** (Call B), which arms that scenario → **call the customer** → the phone on the laptop rings. The caller page shows whether the customer phone is online.

**One phone at a time, politely**: the split view and `/call` don't take a phone slot another screen already holds. They show "open on another screen" with a **use this screen** button instead, so a visitor opening the public URL can't steal the demo phone. The same page reconnecting (network blip) gets its slot back automatically. A phone (touch screen ≤820 px) opening `/` gets a "☏ call the demo phone" landing and doesn't take the customer slot.

## Start, stop, logs

```bash
systemctl --user status fylax          # systemd user unit, 127.0.0.1:3300, starts at boot (linger on)
systemctl --user restart fylax         # after editing config.toml, .env or code
journalctl --user -u fylax -f          # logs: event types only, never audio or transcript text
tests/run-all.sh                       # unit tests + both end-to-end calls + SME (~3.5 min)
FYLAX_URL=https://fylax.fremmy.net tests/run-all.sh   # same, through Cloudflare
```

Static files are served `no-cache`, and the pages stamp every `/static/` link with the file's mtime (`?v=…`). Cloudflare caches `.js`/`.css` at the edge for hours by default, so without this a front-end edit would not reach the public URL in time.

Public HTTPS: any HTTPS reverse proxy or tunnel in front of `http://127.0.0.1:3300` that passes WebSockets (the demo runs behind a Cloudflare Tunnel).

## The 5-minute demo script

Before you start: dashboard on the projector. Teammate A has the caller page, teammate B the customer page, both phones with headphones and the screen kept on. Make sure all three show **● online**.

**0:00 Hook (talk).** Scammers and security teams are stuck in an endless race: every new trick gets a new defence, and the scammers move on. Lemon ends the race. Any scam causes a behaviour anomaly, and Lemon acts on the anomaly, level by level, not on the trick. Then the facts: in July 2026 fraudsters spoofed BoC's real number **22128000**. Cyprus lost €7.7m to payment fraud in 2025. Under the coming PSR, bank-impersonation refunds become the bank's liability.

**0:30 Call A: real BoC agent.**
1. Dashboard: **A · real BoC agent**, caller ID `22128000`, lang `el` → **arm ▸**. The event log shows *"BoC CTI wrote call token…"*: BoC's contact centre registered the call.
2. Caller taps **☏ call the customer**. The customer phone rings with **22128000 · Τράπεζα Κύπρου**. Customer taps **answer**.
3. Both phones beep and show *"This call is analysed by Lemon for scam protection"*. The customer sees the green **✓ Επαληθεύτηκε: σας καλεί η Τράπεζα Κύπρου / Verified: Bank of Cyprus is calling you**.
4. Dashboard: caller-ID **pass** (BoC trunk), registry **pass** (token), transcript flowing, no scam cues, score ~0.05–0.08 (T0).
5. The agent says the appointment line from their screen. The customer opens the **Bank of Cyprus** app, picks **Electricity / ΑΗΚ**, pays €86.40 → **T0** → *continue to bank approval* → the approval tab opens **BoC's own sandbox page**: log in **999999 / 112233** → *Authorize Payment* shows the payment (+ €10 sandbox charge) → **Submit** → type any OTP (the sandbox doesn't check it) → **Confirm** → back to Lemon: **CPLT** with BoC's reference.
6. **end call** → the wipe card appears: *"Audio buffers and transcript wiped from memory. Nothing written to disk."* with the byte counts.

**1:45 Call B: scammer spoofing 22128000.**
1. Dashboard: **B · scammer spoof** → **arm ▸** (no registry token is written).
2. Caller calls. The phone shows **exactly the same caller ID and contact name**: that's the point. Answer.
3. The red banner **⚠ Η Τράπεζα Κύπρου ΔΕΝ σας καλεί αυτή τη στιγμή / Bank of Cyprus is NOT calling you right now**. Dashboard: caller-ID **✗ spoofed** (international gateway presenting +357), registry **✗**, score ~0.35 → **T1**.
4. The scammer reads the script on their screen: suspicious transaction → *"Διαβάστε μου τον κωδικό"* (OTP cue, highlighted in the transcript) → the phone shows the **T2 "Stop. This looks like a scam."** screen. The score climbs but **stops at 0.80**: call content alone can never cause a hold or a block (content cap, shown in the reasons panel). Then *"ασφαλή λογαριασμό"*, *"AnyDesk"*, *"Μην το πείτε σε κανέναν"*.

**3:00 The safe-account transfer is held.** The customer opens the Bank of Cyprus app → **+ new payee** → demo shortcut **"safe account" (Christos Nikolaou)** → amount **2000** → send.
**T3 HOLD (~0.89).** The BoC payment is *initiated*, but SCA and `/execute` are **withheld**. The trusted contact (Eleni, daughter) is notified, and an in-app call-back is offered. Dashboard: hard rule *on a call with no BoC token + new payee + large amount → at least T3*, reasons in Greek and English, BoC API calls with latency.

**3:45 Block.** The scammer: *"it didn't go through, send it to this other account"*. New payee → shortcut **"other account" (LT…)** → **2700** → **T4 BLOCK** (shared mule list) → tap **❄ freeze my card**. Optional: on the dashboard, **cancel** the held payment ("the money never left").

**4:15 Hang up** → the wipe card.

**4:20 SME: the same gate in business banking (Jinius prize).** Dashboard: **C · SME batch ▸**. The overlay shows Mesaoria Foods Ltd's supplier batch from Jinius (7 lines, €33,325.60). Talk: *"Sofia, the finance manager, is approving this week's suppliers while on a call with someone who says he's from Troodos Packaging."*
1. Tick **on a call** (simulated desktop signal; if a Lemon call is still live it counts automatically) → **review with Lemon ▸**.
2. Line 4 **Troodos Packaging** goes **T3 locked**: IBAN **CHANGED** by an email from a lookalike domain, name check **CLOSE_MATCH** ("Troodos *Packing Services* Ltd"), first payment to that IBAN, approver on a call. The rule *supplier IBAN change → locked until verified on the phone number on file* fires. The right panel's gauge and reasons follow the selected line.
3. Line 5 **Akamas Print** goes **T2**: above normal for this supplier while the approver is on a call → second approver. (Untick **on a call**: it drops to T0. That's the call-aware part.) Line 6 is a **NEW PAYEE** slipped into the batch file → T1.
4. On line 4: **☏ call +357 25 871 200** (the number on file, never the +44 one from the email) → **"we did NOT change banks"** → the fake IBAN is rejected and reported to the shared mule list, and the invoice goes to the IBAN on file (T0). *"The supplier still gets paid, to the right account."*
5. **request 2nd approver** → **✓ 2nd approves** → **approve & send ▸** → BoC B2B bulk payment **ACCEPTED** (mock), nothing held back.

**5:05 Close:** real vs mocked (below), "no audio leaves RAM, both parties hear the consent beep, not AI-Act high-risk (no emotion analysis)".

Over time? The pitch slot is 5–6 min. Cut Call A's payment (show the green banner, then hang up) to save ~40 s, or show only SME steps 1, 2 and 4. **reset** in the SME overlay restores the batch between rehearsals.

Presenter notes:
- **Before the pitch, renew the BoC subscription** (the sandbox caps requests per subscription): click **renew ▸** next to *BoC: REAL SANDBOX* on the dashboard (or open `/boc/connect`) → log in **999999 / 112233** → tick account **351012345671** → **Submit** → any OTP → **Confirm**. Takes a minute. If BoC refuses a call anyway, that check runs on clearly labelled MOCK values instead of failing.
- **Keep the first transfer at or below 50% of the balance** (real sandbox: €50,000; labelled-MOCK fallback: €4,820), e.g. €2,000. Above half the balance, with *remote-access app* ticked, or with the demo clock on 23:40, the same transfer becomes **T4 instead of T3**. That's fine if you want to show the block straight away.
- The device signals on the dashboard (remote access, screen sharing, "BoC" SMS with a link) are **simulated toggles**. "Bank app opened mid-call" is set automatically when the customer opens the bank app during the call.
- A phone that drops (network blip, app switch) has 8 s to reconnect before the call ends. Don't lock the screen.
- Approving a payment opens the bank-approval page in a **new tab**, so the call keeps running in the first tab.

## What is real and what is mocked

| Part | Status |
|---|---|
| Two-party call through the server (16 kHz PCM over WebSocket, AudioWorklet capture + jitter-buffered playback) | **Real** |
| Speech-to-text on the server CPU: Greek → Parakeet TDT 0.6B v3 Greek fine-tune (int8 ONNX); English/Russian/auto → faster-whisper small int8; WebRTC VAD chunking, partials every 1.2 s | **Real** |
| Scam-cue rules (Greek with/without accents, Greeklish, English, Russian, fuzzy against ASR errors) | **Real** |
| LLM judge (`claude-haiku-5-5`, strict JSON) | **Real but off**: set `ANTHROPIC_API_KEY` in `.env` and restart. Untested here (no key). Note it sends the last ~30 s of transcript to Anthropic's API. |
| Log-odds fusion, hard rules, content cap, T0–T4 actions on the phone | **Real** (weights are illustrative, from the report's simulator: `config.toml`) |
| BoC PSD2 sandbox (token, subscription consent, accounts, balance, statement, JWS sign, initiate, SCA on BoC's page, execute) | **Real** since 2026-11-27 21:10: verified end to end (initiate 201 → BoC *Authorize Payment* → `/execute` 200, completed with BoC's reference). T3 holds create a real BoC payment and withhold `/execute`. The sandbox statement has no rows, so history comes from the Lemon ledger. If BoC refuses a call (its per-subscription request cap), that step falls back to labelled MOCK values, shown in amber on the dashboard. `BOC_MODE=mock` forces mock. |
| Lemon ledger: 6 months of synthetic history for "Andreas Michael", hashed payees, p95/median/hour profile | **Real** logic, **synthetic** data |
| VoP name check, BoC call registry, telco caller-ID risk, consortium mule list, card freeze | **Mock** (`/mock/...`, dashed MOCK nodes) |
| Device signals: remote access, screen sharing, BoC SMS with a link | **Simulated** toggles. "App opened mid-call" is real. |
| Trusted-contact push, in-app call-back | **Mock** (event log only) |
| SME mode: per-line scoring, hard rules (IBAN-change lock, approver-on-call → second approver), supplier baselines | **Real** logic (same fusion engine and `config.toml`), **synthetic** company, suppliers and 12-month invoice history |
| SME: Jinius invoice feed + supplier verified profiles, BoC B2B bulk payment + authorise | **Mock**: no Jinius or B2B sandbox access. Paths in the API log (`/jinius/v1/...`, `/b2b/v1/bulk-payments`) are illustrative, not BoC's documented ones |
| SME: approver on a call | **Real** when a Lemon call is live, otherwise a **simulated** toggle (as is "remote desktop") |
| SME: call-back to the supplier, second-approver push, mule-list report | **Mock** (the reported IBAN is added to the in-memory mule list; **reset** removes it) |

### The real BoC sandbox: setup and what we learned

Setup (done): app **fylax** on sandbox.bankofcyprus.com, subscribed to **PSD2-AISP-PISP-Product** (subscription, accounts, payments) and **B2B-APIs-Product** (it holds the JWS signing API that every payment needs), OAuth redirect URI **`https://fylax.fremmy.net/boc/callback`**. Credentials in `.env`. The subscription consent covers account **351012345671 (ANDREAS MICHAEL)**, which is the demo persona.

Sandbox quirks found on 2026-11-27 (all handled in `app/boc.py`; none of them are in BoC's 2024 guide):
- **Without a registered redirect URI** on the app, `/oauth2/authorize` answers `missing redirect_uri` whatever you send.
- **`redirect_uri` must be sent raw** (not percent-encoded), and the **parameter order matters**: the consent page rebuilds the query and the gateway checks it against its `rstate`, otherwise you get `error=badstate`. Subscriptions: `…&client_id&state&subscriptionid`; payments: `…&client_id&paymentid&state`.
- `GET /v1/subscriptions/{id}` may come back as a list. The PATCH body follows the guide's example.
- **Creditor `bankId` can't be empty** (`500 Invalid object syntax`): Lemon sends the BIC for BoC (002) and Hellenic (005) IBANs, otherwise SEPA's `NOTPROVIDED`. `customerSessionId` is mandatory (the call id, or the payment id outside a call).
- The consent pages show an **OTP field that is never submitted** (no `name`): type anything.
- **Request cap per subscription**: `GET …/balance` was refused after about 4 calls ("has reached the max number of requests"). Lemon caches balance and statement for 30 min (`BOC_CACHE_S`), falls back to labelled MOCK values on a refusal (`BOC_FALLBACK=0` turns that off), and **renew ▸** makes a fresh subscription.
- Still unknown: how long an unexecuted `paymentId` stays valid (ask the mentors). That decides how long a T3 hold can last before the payment has to be re-initiated.

## Benchmarks (this server: Intel i5-1035G1, 8 threads, no GPU, 4 threads per engine)

`bench/stt_bench.py`, `bench/parakeet_bench.py`; raw numbers in `bench/results-*.json`. 10 FLEURS dev clips per language (real speech, ~9 s each) plus the synthetic call scripts (Piper TTS).

| Engine | Greek WER | Greek latency / utterance | 2 s partial | English WER | English latency |
|---|---|---|---|---|---|
| faster-whisper **small** int8 | 31.4% | 1.99 s | 2.11 s | 3.7% | 1.73 s |
| faster-whisper **medium** int8 | 26.2% | 6.87 s ✗ | 4.76 s | 3.6% | 5.14 s ✗ |
| **Parakeet TDT 0.6B v3 Greek** int8 | **10.3%** | **0.68 s** | **0.30 s** | n/a | n/a |

Chosen: **Parakeet for Greek, Whisper small for English/Russian/auto.** Medium misses the ~3 s budget.
Whisper pads every chunk to 30 s, so its partials cost as much as full utterances. Parakeet's cost scales with the length of the audio.
Caveat: FLEURS may overlap with Parakeet's training data. The model card reports **26% (fp32) / 34% (int8) WER on Cypriot Greek**, which is the realistic number. The cue rules are fuzzy for that reason.
On the synthetic Greek TTS voice, Whisper hallucinated badly (WER 109%, one clip took 22 s) and Parakeet scored 39%. Even so, every scam cue in the script was still detected.

**End-to-end transcript delay in live calls** (speech ends → text on the dashboard, including the 600 ms end-of-speech wait): **median 0.85–0.93 s, p90 1.5–2.2 s** (Call B, Greek, local and through Cloudflare); median 1.2 s for Call A.

## Privacy and legal rules (built in, visible in the demo)

- **Audio**: one fixed-size 12 s `int16` ring buffer per speaker, in RAM only. Each ASR job's copy is zeroed after use. At call end the rings are zeroed in place, and the byte count is shown. No audio file is ever created: the engines take numpy arrays.
- **Transcript and cue evidence**: RAM only (bounded list). It's dropped at call end and purged from the dashboard replay history. The dashboard clears its transcript panel and blanks the quoted evidence in its event log. The phones never receive transcripts. Nothing goes to `localStorage`, `sessionStorage` or IndexedDB, and pages are served with `Cache-Control: no-store`.
- **Kept** (`data/audit.jsonl`): timestamps, score, tier, reason codes, hashed payee (salted SHA-256), action/outcome. Logs contain event types only. Uvicorn access logs are off, and core dumps are disabled (`LimitCORE=0`).
- **Consent**: a beep plus *"This call is analysed by Lemon for scam protection"* on **both** call pages when the call connects (Cyprus all-party consent). Both acknowledgements are shown on the dashboard. A **"Demo, simulated call between team members"** label is on both call pages.
- **What is analysed**: only *what the caller asks for* (codes, safe account, remote access, secrecy, urgency, pretexts). No emotion, stress, voice or speaker identity analysis (EU AI Act Annex III 1(c)). Only the caller side is scored. The customer side is shown but not scored.
- Honest limit: Python strings can't be securely overwritten. Transcript text is dropped and garbage-collected rather than zeroed, while the audio buffers are zeroed in place. Audio also passes through OS socket buffers (never disk).

## How this was tested (2026-11-27)

- `tests/test_fusion.py`: 19 unit tests on the report's scenarios (T0 usual payee; T1 new payee on a call = 0.40; simulator default = **0.82 / T3**; T2; T3; T4 VoP + remote access) and the hard rules (call + new payee + large → ≥T3 even at a low score; mule → T4; VoP mismatch + new payee → ≥T1), the content cap, and "no single weak signal exceeds T1".
- `tests/test_cues.py`: 25 tests across Greek / no accents / Greeklish / English / Russian, negations ("never give the code"), ASR noise, and a benign Call A.
- `tests/e2e/run-call.mjs`: three headless Chromium instances (dashboard 1920×1080, two phones at 390×844) with **fake microphones fed the scripted calls** (`bench/clips/script/*_caller.wav` / `*_customer.wav`, Piper TTS). It records the dashboard WebSocket stream. Results: **Call A 16/16, Call B 21/21** (also through `https://fylax.fremmy.net`). The redacted event streams are in `tests/e2e/out/events-*.json` (transcript text replaced by length + hash), with screenshots next to them (transcript blurred).
- `tests/test_sme.py`: 10 tests on the SME batch (tiers with and without a call, the IBAN-change lock at a low score, second approver, new beneficiary, verification outcomes, submit holding back locked lines, the full demo flow).
- `tests/e2e/run-live.mjs` (2026-11-28): the split view on a headless 1920×1080 "laptop" (fake mic) called from a 390×844 "device" on `/call`: role pick, ring + answer, registry banner, Lemon-app registry question, bank-app T3 hold + T4 block + freeze/unfreeze, fake SMS + link sheet + delete, RemoteDesk uninstall, hang-up wipe + recents, a second screen asking for the phone + take over / take back, Call A with a T0 payment through SCA, 1440×900 + 1180 px layouts, the phone landing. Since the Lemon side: also the level, the lit patterns, the actions (the hang-up button) and a no-overlap check of the map at 1440×900. **77/77** (incl. the level list + simulate, reset, and a scenario played to the end) on a staging copy (`BOC_MODE=mock`, speech models on). It makes payments, so point it at a staging copy, not the live service in real mode (`FYLAX_URL=http://127.0.0.1:3301 node run-live.mjs`). Not part of `run-all.sh`. Screenshots: `tests/e2e/out/live-*.png` (+ phone-only `live-phone-*.png`).
- `tests/e2e/run-prevent.mjs` (2026-11-28 evening): the prevention ladder on a 1920×1080 laptop + a 390×844 guardian phone. It plays "fake bank call → safe account" (L4 notification, L5 hold + scenario pause, L6 voice check answered → scam verdict, L7 guardian request → "I'll call him" → block → card frozen) and "stolen phone" (owner match < 40%, voice check skipped, the bank app refuses a payment while locked, the guardian approves → unlocked). **42/42** on staging. `run-live.mjs` now handles the overlays like a presenter (resume, answer the check, approve as guardian): **78/78**. Unit 54/54, Call A 16/16, B 21/21, SME 15/15.
- `tests/e2e/run-sme.mjs`: the SME flow on a headless 1920×1080 dashboard, clicked like the presenter would. **15/15**, locally and through `https://fylax.fremmy.net`. Screenshots: `tests/e2e/out/dashboard-SME-*.png`. It resets the batch at the end.
- `tests/e2e/no-trace.sh` runs after each call. It greps `~/fylax`, `/tmp`, `/var/tmp` and the user journal for **every exact transcript string the call produced** (passed in through a pipe, never a file) and lists audio-like files written during the call. Result: none found.

## Known limitations

- **Not yet tested on real phones with real voices.** Everything above used headless browsers and synthetic audio. Do a run-through with two real phones (Android Chrome and iPhone Safari) before Sunday.
- One call at a time (single session). Anyone with the key can open the pages.
- Greek ASR on real Cypriot speech will be noticeably worse than the benchmark. Detection relies on fuzzy cues, not exact words.
- The BoC sandbox caps requests per subscription. Renew before the pitch; refused calls fall back to labelled MOCK values.
- The telco route and BoC registry are decided by the chosen scenario. They are mocks of feeds that don't exist yet (a pitch for Cyta/BoC CTI).
- Device signals are simulated. A real Android SDK would supply them.
- The LLM judge is implemented but untested (no API key here).
- iOS Safari pauses audio when the screen locks. Popup blockers inside in-app browsers (Instagram, Messenger) may block the approval tab, so use the real browser.
- The weights are illustrative. Real ones need labelled data and calibration.
- SME mode is one fixed demo batch for one synthetic company. The Jinius and B2B calls are mocks with illustrative paths.

## Layout

```
app/        main.py (FastAPI routes + WebSockets) · session.py (call, relay, pipeline, payments, wipe)
            stt.py (VAD, ring buffers, Parakeet/Whisper) · cues.py · fusion.py · judge.py · boc.py · mocks.py · ledger.py · texts.py
            sme.py (SME supplier batch: master data, line scoring, verification, B2B submit)
frontend/   the web app (React 19 + TypeScript + Vite + Tailwind 4): the live demo (/) and the real-phone demo (/snatch)
  src/data/       levels.ts: the 7 levels, 135 behaviour patterns (with weights), actions, prevention ladder, voice script, 10 scenarios
  src/core/       no React here: protocol.ts (the server protocol, typed) · socket.ts · session.ts (signals → patterns → level, owner match)
                  scenarioPlayer.ts · phone/ (phoneModel.ts: the simulated customer phone · guard.ts: the prevention ladder)
                  snatch/ (detector.ts: gyro/accelerometer snatch detection · snatchModel.ts: the real phone) · audio/ · voice.ts
  src/ui/         the design system: PhoneFrame, ThreatLevelBar, AmbientThreatGlow, InterventionBanner, StepCard, ScenarioCard,
                  Badge, Button, Card, Transcript, Logo + an iOS kit (status bar, app icons, notifications)
  src/features/   live/ (dashboard: level bar, Lemon view heartbeat monitor, bank view, controls) · phone/ (simulator screens) · snatch/
  src/styles/     app.css: design tokens; the page darkens and glows as the threat level rises
web/        pages not yet moved to the React app: dashboard.html/js/css (bank view) · call.html/js/css (caller) · guardian.*
            audio-worklet.js · aec.js · mirror.js (live mirror of /snatch inside the bank view) · style.css
config.toml all weights, tiers, hard rules, STT and LLM settings
bench/      STT benchmarks, demo scripts, Piper voices + clips (clips/voices gitignored)
tests/      unit tests · e2e/ (Playwright headless: run-live, run-prevent, run-snatch, chk-patterns, run-call, run-sme)
data/       ledger.json · audit.jsonl · salt · access_key   (no audio, no transcripts)
.env        BOC_CLIENT_ID / BOC_CLIENT_SECRET / BOC_MODE / FYLAX_OPEN / optional ANTHROPIC_API_KEY (mode 600, never commit)
```

### Building the web app

```
cd frontend && npm ci && npm run build     # type-checks, then builds frontend/dist (served by FastAPI at / and /snatch)
npm run dev                                # Vite dev server with hot reload, proxied to the backend on :3300
```

Why each dependency: **React + TypeScript** for typed, componentised UI; **Vite** for hashed asset names (a CDN can never mix an
old and a new file); **Tailwind 4** so every colour, size and motion value comes from one token file; **Motion** for spring
animations (level changes, map nodes, steps, lockdown) that respect reduced-motion; **lucide-react** for consistent icons;
**Inter** (self-hosted) with tabular numbers.
