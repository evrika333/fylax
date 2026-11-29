# Lemon: a behaviour-based anti-scam guard for banking

**Lemon stops scams by watching how a customer behaves before a payment, not by keeping a list of scam tricks.**

**Live demo: https://fylax.fremmy.net** (open `/` on a laptop and `/snatch` on a phone)

Built for the **Bank of Cyprus Fintech Hackathon 7.0** (27–29 Nov 2026). The brand is *Lemon*. The repository, service and `FYLAX_*` environment variables keep the earlier working name *fylax* on purpose, so links and deployments don't break.

## The problem

Fraud defence is an endless race. Scammers invent a new trick, the security team builds a defence for that trick, and the scammers move on to the next one. Each new scam gets its own fix, always one step behind.

The bank on its own often sees nothing wrong. A €200 transfer to a new payee, inside the daily limit, from the customer's own phone, passes every normal check.

## How Lemon works

Whatever the trick is, a scam makes the victim **behave unusually**. Someone copies an IBAN out of a news article, opens the bank app right after, pays a new payee, hesitates, goes back to re-read the promise, then presses *Send* anyway. Lemon watches four fronts: the **customer** (copying, pasting, hesitating, re-checking), the **call** (does the bank's own call registry back the caller, does the caller ask for codes, a "safe account", remote access, secrecy), the **device** (a snatch, a different grip, remote control) and the **money** (new payee, amount against the customer's history, share of the balance, a payee on a shared scam-account register).

Each behaviour is a **pattern** with a weight. The patterns add up into **7 threat levels**, and Lemon steps in a little more at each level:

| Level | Name | What it means | What Lemon does (lemon-grove story) |
|---|---|---|---|
| 1 | Calm | nothing unusual | watches quietly (small Lemon badge) |
| 2 | Contact | someone reached out unexpectedly | a quiet **note**: "Lemon noticed" |
| 3 | Impersonation | pretending to be the bank, the police, a trusted brand | a **warning** banner |
| 4 | Pressure | rush, secrecy, a too-good promise | a **tip** sheet that has to be read before it closes |
| 5 | Access grab | codes, control of the phone, an IBAN from a stranger | a **question**: "Is this IBAN from the article you just read?" |
| 6 | Money move | money is about to leave | **"Please don't send"**: the button becomes *Send anyway* |
| 7 | Loss | money heading to a scam account | **payment blocked** and the **guardian** is called |

During a live phone call the same levels drive a call ladder: badge (1–3), warning notification (4), **caller put on hold** (5), a scripted **voice check** "Is someone on the phone telling you what to do?" (6), and a **guardian** request with money actions locked (7). A new scam method still has to produce these behaviours, so it still gets caught.

All levels, 144 patterns, weights, thresholds, actions and scenarios are plain data in [`frontend/src/data/levels.ts`](frontend/src/data/levels.ts). The server-side payment risk model (weights, tiers T0–T4, hard rules) is in [`config.toml`](config.toml).

## Demo in 60 seconds

The pitch story: **Andreas Michael** (50, fictional) reads a sponsored article: *"Invest €200 in a Cyprus lemon grove, get €350 after the harvest."* Open **`/` on a laptop** and **`/snatch` on a phone** (or the phone frame on the laptop: it mirrors the real phone).

| Step | Tap on the phone (`/snatch`) | Level | What the phone shows | What the laptop (`/`) shows |
|---|---|---|---|---|
| 1 | **News** app, read the lemon-grove article | 1 | nothing | "Read an investment promise" appears, level stays 1 |
| 2 | **Copy** the IBAN in the article | 2 | note "Lemon noticed" | level 2 |
| 3 | Home, then the **bank** app | 3 | warning "you just read an article" | level 3 |
| 4 | **Transfer** to a new payee | 4 | tip sheet (locked for a few seconds) | level 4 |
| 5 | Type a name and **paste** the IBAN | 5 | question "Is this IBAN from the article?" (answers locked while he reads) | level 5 |
| 6 | Answer **Yes** (or just pause, or go back to the article) | 6 | "please don't send", button becomes *Send anyway* | level 6, behaviour meter falling |
| 7 | Amount **200**, press **Send anyway** | 7 | blocked on behaviour; then the shared scam-account register confirms ("reported 12 times by 4 banks") | level 7 |
| 8 | **Call Eleni** (his guardian) | 7 | Eleni, his daughter, blocks it | ending frame: bank alone −€200, with Lemon €200 kept |

![Laptop view at level 7: the phone shows "Payment blocked" (screenshot from before the neural view and level column)](docs/img/demo-blocked.png)

On the laptop, the **neural view** shows every behaviour pattern lighting up and flowing into the 7 levels, and the **level column** on the right climbs. Lemon stopped the payment on behaviour alone; the register only confirmed. A normal bank check sees nothing: a valid IBAN, an amount within the limit.

**Decisions and time.** Every answer is a branch: *Stop, don't pay* on the tip, *Cancel payment* next to *Send anyway*, hanging up on a held caller, or a guardian's approval clear part of the suspicion and the level steps down; *continue*, *Send anyway* or a "no" that contradicts what Lemon saw push it up. With nothing new for 12 s, suspicion fades (half-life 20–60 s per level) and the level drops one step every 5 s; facts like a snatch or a blocked payment stay. The **Logic** tab (key **L**) draws all of it live: inputs, weights, time, rules, and the decision tree per level with the answers taken. Key **N** switches the neural view to a simple line chart on a slow laptop.

The other demos (live fake-bank call with real speech-to-text, stolen phone with real iPhone sensors, guardian phone, SME batch mode) are in **[docs/demo-script.md](docs/demo-script.md)**.

## What is real and what is mock

| Part | Status |
|---|---|
| Two-phone call through the server (16 kHz audio over WebSocket) | **Real** |
| Speech-to-text on CPU (Greek: Parakeet TDT 0.6B v3 Greek int8; English/Russian: faster-whisper small int8) | **Real** ([benchmarks](docs/benchmarks.md)) |
| Scam-cue rules on the caller's words (Greek, Greeklish, English, Russian, fuzzy) | **Real** |
| Log-odds risk fusion, hard rules, content cap, T0–T4 actions | **Real** logic, **illustrative** weights (not trained) |
| 7-level behaviour model, 144 patterns, prevention ladder | **Real** logic, **hand-set** weights |
| `/snatch` behaviours: taps, copy, paste, hesitation timer, gyro/accelerometer snatch detection | **Real** input from the real phone |
| Payment in the `/snatch` story | **Simulated** in the browser, no money moves |
| BoC PSD2 sandbox: OAuth, consent, accounts, balance, payment initiate, SCA, execute | **Real sandbox calls**; a refused call falls back to **labelled MOCK** values ([details](docs/boc-sandbox.md)) |
| Customer history (6 months for the fictional Andreas Michael) | **Real** logic, **synthetic** data |
| Name check (VoP), BoC call registry, telco caller-ID risk, shared scam-account register, card freeze | **Mock** (`/mock/...` endpoints, labelled) |
| Device toggles on the dashboard (remote-access app, screen sharing, "BoC" SMS with a link) | **Simulated** |
| Guardian push, in-app call-back | **Mock** (demo pages and event log) |
| SME batch: Jinius invoice feed, BoC B2B bulk payment | **Mock**, synthetic company; scoring logic is real |
| LLM judge (Claude Haiku on the last ~30 s of transcript) | **Implemented, off by default**, not tested (needs `ANTHROPIC_API_KEY`) |
| Scripted scenarios on the laptop (10 scam types) | **Scripted** playback of patterns |

## Architecture

```mermaid
flowchart LR
  S["/snatch real phone<br/>News, bank app, sensors"] <-- "/ws/dashboard" --> H
  C["/call/caller"] <-- "/ws/call audio" --> H
  P["customer phone<br/>(simulated on /)"] <-- "/ws/call audio" --> H
  G["/guardian"] <-- "/ws/guardian" --> H
  subgraph Server["FastAPI hub (app/)"]
    H["session.py hub"] --> STT["stt.py<br/>Parakeet / Whisper"] --> CUE["cues.py"] --> F["fusion.py<br/>+ config.toml"]
    L["ledger.py"] --> F
    M["mocks.py"] --> F
    H <--> B["boc.py"]
  end
  B <--> BOC[("BoC PSD2 sandbox")]
  H -- "/ws/dashboard events" --> LIVE["/ laptop: neural view, level column,<br/>Logic map"]
  H -- "/ws/dashboard events" --> D["/dashboard<br/>bank detail, SME"]
  LVL["frontend/src/data/levels.ts"] -.-> LIVE
  LVL -.-> S
```

- **Server** (`app/`, Python, FastAPI): relays call audio, runs speech-to-text and scam cues, scores payments with the fusion model, talks to the BoC sandbox, and broadcasts every event to the screens.
- **Web app** (`frontend/`, React 19 + TypeScript + Vite + Tailwind 4): the laptop demo `/` and the real-phone demo `/snatch`. The 7-level model runs in the browser (`frontend/src/core/session.ts`) from the data in `frontend/src/data/levels.ts`.
- **Older pages** (`web/`): the bank's detailed dashboard, the caller page and the guardian page.

More detail: **[docs/architecture.md](docs/architecture.md)**.

## Run it locally

Needs Python 3.12+ and Node 22+.

```bash
git clone https://github.com/evrika333/fylax.git && cd fylax
python3 -m venv .venv && . .venv/bin/activate
pip install -r requirements.txt -r requirements-dev.txt   # dev = pytest + ruff
cp .env.example .env            # every variable is optional
(cd frontend && npm ci && npm run build)
FYLAX_STT=0 BOC_MODE=mock FYLAX_OPEN=1 uvicorn app.main:app --port 3300 --no-access-log
```

Then open http://127.0.0.1:3300/ (laptop view) and http://127.0.0.1:3300/snatch (phone view, best on a real phone through an HTTPS tunnel, because motion sensors need HTTPS).

- `FYLAX_STT=0` skips the ~2 GB speech models (calls then have no transcript). Leave it out to download and use them.
- `BOC_MODE=mock` runs without BoC credentials. With `BOC_CLIENT_ID` / `BOC_CLIENT_SECRET` in `.env` and `BOC_MODE=auto`, the real sandbox is used.
- `FYLAX_OPEN=1` turns off the access key (otherwise open each device once with `?k=<data/access_key>`). All variables: [`.env.example`](.env.example).

## Tests

```bash
python -m pytest -q tests/                 # 111 backend unit tests: fusion + hard rules, cues, ledger/IBAN, API guards, SME
ruff check app tests                       # Python lint
(cd frontend && npm run check)             # TypeScript typecheck + oxlint + 33 Vitest unit tests (levels, detector, session)
```

End-to-end tests drive headless Chromium with Playwright (`tests/e2e/`). They make demo payments, so **run them against a local copy, never the live demo**:

```bash
# start a copy on port 3301 first (the run command above with --port 3301)
cd tests/e2e && npm ci && npx playwright-core install chromium
FYLAX_URL=http://127.0.0.1:3301 node run-invest.mjs    # the lemon-grove story, level by level
FYLAX_URL=http://127.0.0.1:3301 node run-snatch.mjs    # stolen phone with synthetic sensor events
FYLAX_URL=http://127.0.0.1:3301 node run-prevent.mjs   # call ladder: hold, voice check, guardian
FYLAX_URL=http://127.0.0.1:3301 node chk-patterns.mjs  # scenarios play to level 7
FYLAX_URL=http://127.0.0.1:3301 node run-sme.mjs       # SME batch on the dashboard
```

`run-call.mjs` and `run-live.mjs` need the speech models and the synthetic call clips (`bench/make_clips.py`, Piper TTS). What each test checks: **[docs/testing.md](docs/testing.md)**.

## Privacy, security and responsible AI

- **No emotion, stress or voice analysis.** Lemon never infers emotions or identifies speakers, so it stays out of the EU AI Act's emotion-recognition category (Annex III 1(c)). Research signals marked "never use" (inferred emotion, cognitive decline, personality, phone price) were left out on purpose.
- **Behaviour codes, not content.** Lemon reasons over behaviour codes such as `iban_copied` or `first_time_payee`, not over messages or articles. The guardian sees pattern labels and the amount, never call words. Logs hold event types only.
- **Caller side only.** Scam cues are scored on what the caller asks for. The customer's own words are not scored. Call content alone can never cause a hold or block (content cap in `config.toml`).
- **Data minimisation.** Audio lives in a fixed 12 s RAM ring per speaker, zeroed at call end. Transcripts stay in RAM and are dropped at call end. Only an audit line (time, score, tier, reason codes, salted hash of the payee) is written to `data/audit.jsonl`.
- **Consent.** Both call pages play a beep and say "This call is analysed by Lemon for scam protection".
- **Secrets** stay in `.env` (git-ignored, never committed). `.env.example` has placeholders only.
- **The public demo holds no real customer data.** Andreas and Eleni Michael and every account, payee and invoice are fictional.
- **A human stays in charge.** Lemon warns, asks and pauses; the final call on a blocked payment is the guardian's or the bank's.

See [SECURITY.md](SECURITY.md) for how to report a problem.

## Limitations and next steps

- Weights are hand-set from research and a simulator, not trained. Next: calibrate on labelled bank data.
- Phone behaviours come from a web page. A real deployment needs an SDK inside the bank app, computing patterns on the phone so only codes leave it.
- The BoC call registry, telco feed, name check and shared scam-account register are mocks of feeds that don't exist yet.
- One session at a time; tested mostly with headless browsers and synthetic voices.
- Greek speech recognition on real Cypriot speech is noticeably worse than the benchmark (fuzzy cue matching helps).
- The BoC sandbox caps requests per subscription; refused calls fall back to labelled MOCK values.
- SME mode is one fixed batch for one synthetic company.

## Team and hackathon

Built by the Lemon team for the Bank of Cyprus Fintech Hackathon 7.0 (27–29 Nov 2026). [MIT licence](LICENSE).

Docs: [architecture](docs/architecture.md) · [demo script](docs/demo-script.md) · [BoC sandbox](docs/boc-sandbox.md) · [benchmarks](docs/benchmarks.md) · [testing](docs/testing.md)
