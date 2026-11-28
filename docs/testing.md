# Testing

## Unit tests (Python)

```bash
python -m pytest -q tests/        # 111 tests, a few seconds, no network, no speech models
```

| File | What it checks |
|---|---|
| `tests/test_fusion.py` | the risk model on the report's scenarios (T0 usual payee, T1 new payee on a call, T2, T3, T4), the hard rules (call + new payee + large → at least T3 even at a low score; mule → T4; name mismatch + new payee → at least T1), the content cap, and "no single weak signal exceeds T1" |
| `tests/test_cues.py` | scam cues across Greek, Greek without accents, Greeklish, English and Russian; negations ("never give the code"); ASR noise; a benign real-bank call |
| `tests/test_sme.py` | the SME batch: tiers with and without a call, the IBAN-change lock at a low score, second approver, new beneficiary, verification outcomes, submit holding back locked lines, the full demo flow |

## End-to-end tests (Playwright, headless Chromium)

The scripts in `tests/e2e/` open the real pages in headless Chromium, click like a presenter and print `PASS`/`FAIL` per check. **Several of them make demo payments, so point them at a local copy, never at the live demo.** A local copy with `BOC_MODE=mock` never touches the BoC sandbox.

```bash
# terminal 1: a local copy
FYLAX_OPEN=1 BOC_MODE=mock uvicorn app.main:app --port 3301 --no-access-log   # add FYLAX_STT=0 for the tests that need no speech
# terminal 2
cd tests/e2e && npm ci && npx playwright-core install chromium
FYLAX_URL=http://127.0.0.1:3301 node run-invest.mjs
```

Most scripts default to `http://127.0.0.1:3301` (a second, staging copy) when `FYLAX_URL` is not set.

| Script | What it covers | Needs speech models |
|---|---|---|
| `run-invest.mjs` | the lemon-grove story on `/snatch` + `/`: each level 1→7, the note, warning, tip sheet, locked question, "please don't send", block on behaviour + register confirmation, guardian call, the Bank view's 0 alerts, the ending frame; then the hesitation path | no |
| `run-snatch.mjs` | stolen phone: synthetic motion events; walking and bumps ignored, a grab → lockdown, mirror on the laptop, guardian, unlock | no |
| `chk-patterns.mjs` | scripted scenarios (banking trojan, mule recruitment) play to level 7; the Bank view shows nothing from Lemon | no |
| `run-prevent.mjs` | the call ladder: warning, hold + scenario pause, voice check → scam verdict, guardian "I'll call him" → block → card frozen; stolen phone → voice check skipped, payment refused while locked, guardian approves | no |
| `run-sme.mjs` | the SME batch on `/dashboard`, clicked like the presenter; resets the batch at the end | no |
| `run-call.mjs A el` / `B el` | dashboard + two phones with **fake microphones fed the scripted calls**; checks caller ID, registry, transcript, cues, tiers, hold, block, wipe | yes, plus clips |
| `run-live.mjs` | the laptop view called from a second device on `/call`: ring, answer, registry banner, T3 hold + T4 block, fake SMS, remote-app uninstall, wipe, phone-slot takeover, layouts | yes, plus clips |
| `shot.mjs`, `shot-board.mjs` | screenshots only (output in `tests/e2e/out/`, not committed) | no |

The call tests use synthetic call audio made with Piper TTS: `python bench/make_clips.py` writes `bench/clips/script/*_caller.wav` and `*_customer.wav` (needs the `piper-tts` package and its voices in `bench/voices/`; both folders are git-ignored).

`run-call.mjs` records the dashboard's WebSocket stream with every transcript, cue and LLM text **redacted to length + hash** before it is saved (`tests/e2e/out/events-*.json`). The raw strings stay in memory and are piped to `tests/e2e/no-trace.sh`, which greps the project folder, `/tmp`, `/var/tmp` and the user journal for each exact transcript string and lists audio-like files written during the call. Result in our runs: nothing found.

`tests/run-all.sh` runs the unit tests, both calls and the SME test against a running service.

## Not yet covered

Most automated runs use headless browsers and synthetic audio. Real phones (iPhone Safari, Android Chrome) and real voices were tested by hand only.
