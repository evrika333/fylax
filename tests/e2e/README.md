# End-to-end suites (Playwright)

These scripts drive headless Chromium against a **running** Lemon server. They are not part of CI
(CI runs the unit tests in `tests/` and the frontend typecheck/build), because they need a server,
a browser and, for the voice calls, the speech models.

Several suites make (mock) payments, freeze the mock card or reset demo state, so always point them
at a **local staging server**, never at a live deployment.

## 1. Start a staging server

From the repository root, on a spare port (the scripts default to `3301`):

```bash
make build                       # builds frontend/dist, which the server serves at / and /snatch
FYLAX_STT=0 BOC_MODE=mock FYLAX_OPEN=1 \
  .venv/bin/python -m uvicorn app.main:app --host 127.0.0.1 --port 3301
```

- `FYLAX_STT=0` skips the ~2 GB speech models (calls then get no transcript; fine for every suite
  except `run-call.mjs` / `run-live.mjs`, which check transcripts and need `FYLAX_STT=1`).
- `BOC_MODE=mock` never calls the Bank of Cyprus sandbox.
- `FYLAX_OPEN=1` disables the access key. Without it, the server writes a key to `data/access_key`,
  which `run-call.mjs`, `run-sme.mjs` and `run-live.mjs` read from the same checkout.

## 2. Install the browser driver

```bash
cd tests/e2e
npm ci
npx playwright-core install chromium     # downloads Playwright's Chromium build
```

If Chromium fails to start because system libraries are missing and you cannot install them system
wide (no root), unpack the needed `.deb` packages into `tests/e2e/.chromelibs/root/` and add a
`tests/e2e/.chromelibs/fonts.conf`, then export (from `tests/e2e/`):

```bash
export LD_LIBRARY_PATH="$PWD/.chromelibs/root/usr/lib/x86_64-linux-gnu"
export FONTCONFIG_FILE="$PWD/.chromelibs/fonts.conf"
```

`.chromelibs/` is gitignored.

## 3. Run a suite

```bash
cd tests/e2e
FYLAX_URL=http://127.0.0.1:3301 node run-invest.mjs     # investment-scam story: warn, pause, ask, stop, tell the guardian
FYLAX_URL=http://127.0.0.1:3301 node run-prevent.mjs    # prevention ladder L4-L7 + stolen phone, with the /guardian phone
FYLAX_URL=http://127.0.0.1:3301 node run-snatch.mjs     # /snatch stolen-phone demo with synthetic motion sensors
FYLAX_URL=http://127.0.0.1:3301 node chk-patterns.mjs   # behaviour scenarios play to level 7, pattern chips
FYLAX_URL=http://127.0.0.1:3301 node run-sme.mjs        # SME supplier-payment review flow on /dashboard
FYLAX_URL=http://127.0.0.1:3301 node run-live.mjs       # full split view + /call (needs FYLAX_STT=1 and the clips)
FYLAX_URL=http://127.0.0.1:3301 node run-call.mjs A el  # scripted voice call A or B (needs FYLAX_STT=1 and the clips)
FYLAX_URL=http://127.0.0.1:3301 node shot-board.mjs     # screenshots only, at projector sizes
```

Each script prints one `PASS` / `FAIL` line per check and exits non-zero on a failure (`shot*.mjs` only take screenshots).

`run-call.mjs` and `run-live.mjs` feed fake microphones with the synthetic call audio in
`bench/clips/script/*.wav`. Those files are gitignored; generate them with `bench/make_clips.py`
(Piper TTS voices in `bench/voices/`).

`no-trace.sh` checks that a call left no audio or transcript on disk or in the user journal
(transcript strings on stdin, look-back window in minutes as `$1`).

## Output

Screenshots go to `tests/e2e/out/` (override with `OUT=` or `SHOTS=`). PNGs there are gitignored;
the redacted event streams `out/events-*.json` (transcript text replaced by length + hash) are kept
in the repository as evidence of the call runs.
