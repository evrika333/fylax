# Architecture

Lemon is one Python server (FastAPI) and one web app (React). The server is the hub: phones and screens connect to it over WebSockets, it relays call audio, runs speech-to-text and the payment risk model, and broadcasts every event to every screen.

## Two scoring layers

| Layer | Where | Input | Output |
|---|---|---|---|
| **Payment and call risk model** | server: `app/fusion.py`, weights in `config.toml` | call, device, payment and content signals | a score 0–1 and a tier **T0–T4** (allow, note, warn, hold, block), plus hard rules |
| **Behaviour model, 7 levels** | browser: `frontend/src/core/session.ts`, data in `frontend/src/data/levels.ts` | 144 behaviour patterns: switched on by the server's live signals (21 patterns), by the real phone on `/snatch`, by scenarios, or by hand | level **1–7**, the behaviour meter, the prevention step |

The two are linked: a held payment (T3) raises the level to at least 6, a blocked one (T4) to 7.

### Risk fusion (server)

`score = sigmoid(prior + Σ wᵢ·sᵢ)`, `sᵢ ∈ [0, 1]`, in `app/fusion.py`. Weights are log-odds evidence from the team's simulator; they are illustrative, not trained.

- **Signals** (`config.toml [signals.*]`): call (no BoC registry token, caller-ID risk), device (remote access, bank app opened mid-call, "BoC" SMS with a link), payment (first-time payee, name-check mismatch, amount above the customer's 95th percentile, more than half the balance, unusual hour, payee on the mule list), SME (supplier IBAN changed, new beneficiary, approver on a call) and content (caller asks for an OTP, a "safe account", remote access, secrecy, urgency, a known pretext).
- **Content cap**: content cues are capped at `content_cap` log-odds and can lift the score at most to just below T3. **Call content alone never causes a hold or a block.**
- **Hard rules** (`[[hard_rules]]`) set a minimum tier, e.g. on a call with no BoC token + new payee + large amount → at least T3; payee on the mule list → T4.
- Every reason has a Greek and an English label for the screens.

### Behaviour levels (browser)

Each pattern has a level (1–7), a weight `w` and an optional `own` (how much it lowers the behaviour meter). The session's level is the highest level whose seen patterns' summed weight passes `LEVEL_THRESHOLD` (L2 0.5, L3 0.6, L4 0.9, L5–L7 1.2). Strong signals pass alone; weak ones have to combine.

Weights come from, in order: the server model's weight for the same signal (`wFrom: "model"`), the strength of the team's risk-signal research (`ref`, e.g. `DEV-05`; strong 1.8, medium 1.2, weak 0.7) or a per-level default. Research signals marked "never use" (inferred emotion, cognitive decline, personality traits, phone price tier) were left out on purpose.

The **behaviour meter** starts at 97 % and drops by each seen pattern's `own`. Below `OWNER_LOCK` (40 %) the level is at least 5 and money actions lock ("This doesn't look like Andreas").

To plug in new research, edit `frontend/src/data/levels.ts`: `LEVELS`, `PATTERNS`, `ACTIONS` ("do this now" steps), `PREVENT` (the call ladder), `VOICE` (the level-6 voice-check script), `SCENARIOS`.

### Prevention ladders

- **Live call** (`frontend/src/core/phone/guard.ts`, acts on level changes from `session.ts`): badge (1–3) → warning notification (4) → **caller on hold** (5; op `hold`, the server stops relaying audio both ways while speech checks continue) → **voice check** (6; scripted questions answered by voice through the browser's speech recognition, or by buttons) → **guardian request** (7; money actions locked, `/guardian` rings with pattern labels and amount, never call words). Each step is reported with op `prevent`.
- **Lemon-grove story** (`frontend/src/core/snatch/snatchModel.ts`): note (2) → warning banner (3) → tip sheet (4) → IBAN question (5) → "please don't send" (6) → blocked + guardian call (7). The block comes from behaviour; the shared scam-account register (`/mock/consortium/iban-risk`) is checked afterwards as a confirmation only.

## Server (`app/`)

| File | Role |
|---|---|
| `main.py` | FastAPI app: pages, access key / cookie, WebSockets, payment API, BoC OAuth callback, mock endpoints |
| `session.py` | the `Hub`: one session, call state, audio relay, transcript pipeline, payments, prevention, guardian, end-of-call wipe, audit |
| `stt.py` | WebRTC VAD chunking, per-speaker RAM ring buffers, Parakeet (Greek) and faster-whisper (other languages) on CPU |
| `cues.py` | scam-cue rules: Greek with/without accents, Greeklish, English, Russian, negations, fuzzy against ASR errors |
| `fusion.py` | log-odds fusion, content cap, hard rules, tiers |
| `judge.py` | optional LLM judge (off without `ANTHROPIC_API_KEY`) |
| `boc.py` | BoC PSD2/B2B sandbox client with caching and labelled mock fallback ([boc-sandbox.md](boc-sandbox.md)) |
| `ledger.py` | synthetic 6-month history for the fictional customer, hashed payees, p95/median/hour profile |
| `mocks.py` | name check (VoP), BoC call registry, telco caller-ID risk, shared mule list, card freeze |
| `sme.py` | SME supplier batch: master data, line scoring, verification, B2B submit (mock) |
| `texts.py` | screen texts (Greek / English) |

### Endpoints

- Pages: `/` and `/live` (React live demo), `/snatch` (React real-phone demo), `/dashboard`, `/call`, `/call/{caller|customer}`, `/guardian` (from `web/`), `/healthz`.
- WebSockets: `/ws/dashboard` (every watching screen and the `/snatch` phone; ops such as `arm`, `pattern`, `motion`, `mirror`, `prevent`, `hold`, `guardian_*`, `reset`, `sme`), `/ws/call/{role}` (audio + call control for caller and customer), `/ws/guardian`.
- Payment API: `/api/account`, `/api/payees`, `/api/pay/check`, `/api/pay/{id}/confirm|cancel`, `/api/card/freeze|unfreeze`.
- BoC: `/boc/connect`, `/boc/callback`. Mocks: `/mock/...`, all labelled as mock on the screens.

The typed protocol is in `frontend/src/core/protocol.ts`.

## Web app (`frontend/`)

React 19 + TypeScript + Vite + Tailwind 4, built into `frontend/dist` and served by FastAPI.

```
src/data/      levels.ts (levels, patterns, actions, prevention, voice script, scenarios) · types.ts
src/core/      no React: protocol.ts · socket.ts · session.ts (signals → patterns → level, behaviour meter)
               scenarioPlayer.ts · phone/ (phoneModel.ts simulated customer phone · guard.ts call ladder · overlay.ts)
               snatch/ (detector.ts gyro/accelerometer snatch detection · snatchModel.ts the real phone, lemon-grove story)
               audio/ (call audio, echo cancelling, tones) · voice.ts (speech synthesis + recognition for the voice check)
src/features/  live/ (LevelHero, LemonView, BankView, StoryEnding, ControlBar, ...) · phone/ (simulator screens)
               news/ (the lemon-grove article) · snatch/ (SnatchPhone)
src/pages/     live/ (/) · snatch/ (/snatch)
src/ui/        PhoneFrame, ThreatLevelBar, AmbientThreatGlow, LevelFlash, Badge, Button, Card, Transcript, Logo, iOS kit
src/styles/    app.css: design tokens; the page darkens and glows as the level rises
```

The laptop view `/`: the customer's phone on the left (a simulated phone, or a live mirror of the real `/snatch` phone), and on the right the 7 levels with the behaviour meter, the **Lemon view** (a line climbing through the level bands, one marker per behaviour) and the **Bank view** (the account as the bank sees it without Lemon). An ending frame compares the bank alone with Lemon.

Why each dependency: React + TypeScript for typed components; Vite for hashed asset names (a CDN never mixes old and new files); Tailwind for one token file; Motion for spring animations that respect reduced motion; lucide-react for icons; JetBrains Mono (self-hosted).

```bash
cd frontend && npm ci && npm run build   # type-check, then build frontend/dist
npm run dev                              # Vite dev server, proxied to the backend on :3300
```

## Older pages (`web/`)

Plain HTML/JS not yet moved to React: `dashboard.*` (bank's detailed view: 16 checks, score chart, transcript, API log, SME), `call.*` (caller and customer call pages), `guardian.*`, `audio-worklet.js` (16 kHz capture and jitter-buffered playback), `aec.js` (echo-cancelling loopback), `mirror.js` (live mirror of `/snatch` in the bank view).

## Data on disk

`data/` (git-ignored) holds `ledger.json` (synthetic history), `audit.jsonl` (time, score, tier, reason codes, salted payee hash, outcome), `salt` and `access_key`. No audio, no transcripts.

## Privacy implementation

- **Audio**: one fixed-size 12 s `int16` ring buffer per speaker, in RAM. Each speech-to-text job's copy is zeroed after use, and the rings are zeroed in place at call end (the byte count is shown). The engines take numpy arrays; no audio file is ever created.
- **Transcript and cue evidence**: RAM only, dropped at call end and purged from the dashboard replay history. Phones never receive transcripts. Nothing goes to browser storage; pages are served with `Cache-Control: no-store`.
- **Logs**: event types only. Run uvicorn with `--no-access-log` (as the public demo does) so request URLs are not logged.
- **Consent**: a beep and a spoken notice on both call pages; both acknowledgements are shown on the dashboard.
- **Only the caller side is scored.** No emotion, stress, voice or speaker-identity analysis.
- **LLM judge** (off by default): when enabled it sends the last ~30 s of transcript to Anthropic's API. Leave `ANTHROPIC_API_KEY` empty to keep everything local.
- Honest limit: Python strings can't be overwritten securely, so transcript text is dropped and garbage-collected rather than zeroed. Audio also passes through OS socket buffers (never disk).

## Deployment

The server listens on `127.0.0.1:3300`. Put any HTTPS reverse proxy or tunnel that passes WebSockets in front of it (the public demo runs behind a Cloudflare Tunnel). Static files from `web/` are stamped with their modification time (`?v=...`) and served `no-cache`, so edits reach users through a CDN at once; the React app's hashed assets are cached for good.
