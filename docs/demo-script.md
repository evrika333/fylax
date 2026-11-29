# Demo script

Everything here runs on the live demo at **https://fylax.fremmy.net** or on a local copy (`http://127.0.0.1:3300`). All people, accounts, payees and companies are fictional.

## Screens

| Screen | Path | Open it on |
|---|---|---|
| Live demo: the customer's phone (left) + the neural view and the vertical level column (right); **Logic** tab (key L) = the live mind map of the decision logic; key N = neural view ↔ simple line | `/` | the laptop / projector |
| Real-phone demo: News app, bank app, messages, motion sensors (lemon-grove story and stolen phone) | `/snatch` | a real phone (iPhone or Android) |
| Caller (a real BoC agent, or a scammer who spoofs BoC's number) | `/call` (= `/call/caller`) | a second phone |
| Customer phone on its own | `/call/customer` | a phone (the laptop `/` already includes one) |
| Guardian's phone (approve / block / "I'll call him first") | `/guardian` | a third phone |
| Bank's detailed view: 16 checks, score chart, transcript, API log, SME batch mode | `/dashboard` | the laptop (open `/dashboard` directly) |

**Access key.** With `FYLAX_OPEN=0`, open a link with `?k=<access key>` once on each device; that sets a cookie. The key is generated into `data/access_key` (or fixed with `FYLAX_KEY`). With `FYLAX_OPEN=1` no key is needed.

**Headphones** on both call phones. In Chromium browsers the far-end voice is routed through a local WebRTC loopback (`web/aec.js`) so Chrome's echo canceller can remove it ("echo cancelling on" on the in-call screen). Safari/iOS falls back to direct playback.

**One phone slot at a time.** `/` and `/call` don't take a phone slot another screen already holds; they offer "use this screen" instead, so a visitor can't steal the demo phone. A phone opening `/` gets a "call the demo phone" landing page.

## 1. The pitch story: the lemon-grove investment (about 60 s)

Open `/` on the laptop and `/snatch` on a phone. Press **reset** in the laptop's demo controls first.

Andreas Michael, 50, reads a sponsored article in the News app: *"Invest €200 in a Cyprus lemon grove, get €350 after the harvest"* (site "Cyprus Money Daily", payee "Golden Grove Citrus Ltd", reference `LEMON10`).

![Start: level 1, calm](img/demo-start.png)

| # | On the phone | Pattern (level) | Lemon on the phone | Laptop |
|---|---|---|---|---|
| 1 | Tap **News**, read the article | "Read an investment promise" (1) | nothing | the pattern appears, level 1 |
| 2 | Tap **Copy** next to the IBAN (or select and copy it) | "Copied an IBAN from an article" (2) | quiet note "Lemon noticed" | level 2 |
| 3 | Home bar, then the **bank** app | "Bank app opened right after the article" (3) | warning banner "you just read an article" | level 3 |
| 4 | **Transfer** | "From the article to a new recipient" (4) | tip sheet, closable after 4 s | level 4 |
| 5 | Type a payee name, **paste** the IBAN | "IBAN taken from the article" (5) | question "Is this IBAN from the article you just read?", answers locked for 8 s | level 5 |
| 6 | Answer **Yes**. (Alternatives that also reach 6: leave the form untouched for 8 s = "Hesitates on the transfer", or go back to the article = "Goes back to the article mid-transfer".) | "Confirms: the payee is from the article" (6) | "please don't send"; the button becomes **Send anyway** | level 6; the behaviour meter falls |
| 7 | Amount **200**, **Send anyway** | "New payee" (6), "Sends anyway after Lemon's warnings" (7) | **Payment blocked** on behaviour; then the shared scam-account register (mock) confirms: reported 12 times by 4 banks | level 7 |
| 8 | **Call Eleni** | | the guardian call screen; Eleni (stand-in when no `/guardian` page is open) blocks it | ending frame: bank alone −€200, with Lemon €200 kept, and every behaviour in order |

**Show the branches (optional).** At step 4 press **Stop, don't pay** instead: the transfer closes, "Good call", and the laptop's level column steps down 4 → 3 → 2 → 1. At step 6 press **Cancel payment**: it steps down from 6. Answer **No** at step 5 instead of Yes: Lemon saw the IBAN come from the article, so it goes to 6 anyway. Do nothing for a while: after 12 s quiet the suspicion fades and the level drops one step every 5 s. Switch to the **Logic** tab (key L) to show the decision tree with the answers taken lit up.

![Level 7: payment blocked (screenshot from before the neural view and level column)](img/demo-blocked.png)

![Ending frame: −€200 for the bank alone, €200 kept with Lemon](img/demo-ending.png)

What is real here: every tap, copy, paste and pause is real input on the real phone. The payment itself is simulated in the browser (no money moves). The register lookup is the mock endpoint `/mock/consortium/iban-risk`. Covered by `tests/e2e/run-invest.mjs`.

## 2. Stolen, unlocked phone (`/snatch`, real sensors)

1. On `/snatch`, use the phone normally (apps work; walking swings and bumps are ignored).
2. Grab it out of the hand quickly. The gyroscope + accelerometer detector (`frontend/src/core/snatch/detector.ts`) flags a snatch: full-screen **lockdown** asking for the passcode, the laptop's phone frame recoils and mirrors it, and the guardian is asked.
3. Without a snatch, a non-owner is still caught by behaviour: different grip, unfamiliar app use, typing rhythm. Each lowers the **behaviour meter** ("is this the owner?"). Below 40 % money actions lock with "This doesn't look like Andreas", the voice check is skipped (no point asking a thief), and the guardian decides.

iOS asks for motion-sensor permission on the first tap; the page must be served over HTTPS. Covered by `tests/e2e/run-snatch.mjs` (synthetic sensor events).

## 3. Live fake-bank call (real speech-to-text)

Before you start: `/dashboard` (or `/`) on the projector, the caller page on teammate A's phone, the customer phone on `/` or on teammate B's phone, headphones on, screens kept awake, all showing **● online**.

**Hook (talk).** Scammers and security teams are stuck in a race. Lemon ends it: any scam causes a behaviour anomaly. In July 2026 fraudsters spoofed BoC's real number 22128000.

**Call A: real BoC agent.**
1. Dashboard: **A · real BoC agent**, caller ID `22128000`, language `el` → **arm**. The log shows that BoC's contact centre registered the call (mock call registry).
2. The caller taps **call the customer**; the customer phone rings with "22128000 · Τράπεζα Κύπρου" → **answer**.
3. Both phones beep and say *"This call is analysed by Lemon for scam protection"*. The customer sees the green **Verified: Bank of Cyprus is calling you**.
4. Dashboard: caller ID pass, registry pass, transcript flowing, no scam cues, score ~0.05 (T0).
5. Optional: the customer pays Electricity €86.40 in the bank app → T0 → **continue to bank approval** opens BoC's own sandbox page (sandbox test login from BoC's guide) → Authorize → Submit → any OTP → Confirm → back in Lemon: completed with BoC's reference.
6. **end call** → the wipe card: audio buffers and transcript wiped from memory, nothing written to disk.

**Call B: scammer spoofing 22128000.**
1. Dashboard: **B · scammer spoof** → **arm** (no registry token is written).
2. The phone shows the **same caller ID and name**: that is the point. Answer.
3. Red banner **Bank of Cyprus is NOT calling you right now**. Dashboard: caller ID spoofed (international gateway), registry fail, score ~0.35 → T1.
4. The scammer reads the script: suspicious transaction → asks for the code (OTP cue highlighted) → the phone shows the T2 "Stop. This looks like a scam." screen. The score stops at 0.80: **call content alone can never cause a hold or block** (content cap). Then "safe account", "AnyDesk", "don't tell anyone".
5. On the phone the call ladder runs: level 4 warning, level 5 **caller put on hold** (the server stops relaying audio both ways), level 6 **voice check** (yes/no by voice or buttons), level 7 **guardian request**.
6. **Safe-account transfer**: bank app → new payee → shortcut "safe account" (Christos Nikolaou) → **2000** → **T3 hold**: the BoC payment is initiated but SCA and `/execute` are withheld; the trusted contact is notified. Hard rule: on a call with no BoC token + new payee + large amount → at least T3.
7. **Block**: "send it to this other account" → shortcut "other account" (LT…) → **2700** → **T4 block** (shared mule list) → **freeze my card**.
8. Hang up → the wipe card.

Covered by `tests/e2e/run-call.mjs`, `run-live.mjs` and `run-prevent.mjs`.

## 4. SME: the same engine for business payments

Dashboard: **C · SME batch**. Mesaoria Foods Ltd's supplier batch from Jinius (mock feed, 7 lines, €33,325.60). The finance manager approves suppliers while on a call with someone claiming to be from Troodos Packaging.

1. Tick **on a call** (a simulated desktop signal; a live Lemon call counts automatically) → **review with Lemon**.
2. Line 4 **Troodos Packaging** → **T3 locked**: IBAN changed by an email from a lookalike domain, name check CLOSE_MATCH, first payment to that IBAN, approver on a call. Rule: supplier IBAN change → locked until verified on the phone number on file.
3. Line 5 **Akamas Print** → **T2**: above normal for this supplier while on a call → second approver. Untick "on a call" and it drops to T0. Line 6 is a **new payee** slipped into the batch → T1.
4. Line 4: **call the number on file** (never the one in the email) → "we did NOT change banks" → the fake IBAN is rejected and reported, the invoice goes to the IBAN on file.
5. **request 2nd approver** → **2nd approves** → **approve & send** → BoC B2B bulk payment ACCEPTED (mock). **reset** in the overlay restores the batch.

Covered by `tests/e2e/run-sme.mjs`.

## 5. Scripted scenarios

The laptop's demo controls can play 10 scam types step by step (patterns only, not scored by the server's payment model): fake bank call → "safe account", remote-access "tech support", SIM swap takeover, investment/crypto, "police" + courier card collection, late-night "family emergency", stolen unlocked phone, banking trojan (fake app), money-mule recruitment, and a real bank call that stays at level 1. Every open screen shows the same narration. Defined in `SCENARIOS` in `frontend/src/data/levels.ts`.

## Presenter notes

- **BoC sandbox requests are capped per subscription.** Before a pitch click **renew** next to "BoC: REAL SANDBOX" on the dashboard (or open `/boc/connect`) and complete the consent with the sandbox test user. If BoC refuses a call anyway, that check runs on clearly labelled MOCK values.
- Keep the first Call B transfer at or below 50 % of the balance (e.g. €2,000) to show T3 before T4.
- The dashboard device toggles (remote access, screen sharing, "BoC" SMS with a link) are simulated. "Bank app opened mid-call" is set automatically.
- A phone that drops has 8 s to reconnect before the call ends. Don't lock the screen.
- Approving a payment opens BoC's approval page in a new tab, so the call keeps running.
- **reset** (laptop demo controls) ends any call and clears the session on every screen.
