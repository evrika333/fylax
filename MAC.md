# Run Lemon on a Mac (backup if the server is down)

This branch (`offline-mac`) has the website already built (`frontend/dist`), so you only need Python.

## 1. Download
- **With git:** `git clone -b offline-mac https://github.com/evrika333/fylax.git && cd fylax`
- **Without git:** on GitHub switch the branch selector to `offline-mac` → green **Code** button →
  **Download ZIP**, unzip it, open Terminal in that folder (`cd ~/Downloads/fylax-offline-mac`).

## 2. Run
```bash
./run-mac.sh
```
The first run sets up the Python packages (~1 minute, needs internet once). Then it opens
http://localhost:3300 (the split view). Stop with **Ctrl+C**; run it again any time (fast after the first).

Needs **Python 3.12+**. If the script says it's missing: `brew install python@3.12` (or python.org).
Do the first run **before the pitch** (it downloads packages). If it ever gets stuck: `rm -rf .venv-mac` and run again.
If macOS refuses to run the script: `chmod +x run-mac.sh` or run `bash run-mac.sh`.

## 3. Using it
- Laptop: http://localhost:3300 (Live / Logic tabs top-right; keys **L** = Logic map, **N** = neural
  view ↔ simple line chart if the laptop struggles).
- Phone on the **same Wi-Fi**: the script prints `http://<your-mac-ip>:3300/snatch`. On the first run macOS asks
  whether Python may **accept incoming connections**: click **Allow**, or the phone can't connect.
- Differences from the server: the bank is **mock** (no Bank of Cyprus sandbox), **no live call
  transcripts** (speech models are off), and the phone page is plain http, so iOS may not give
  motion-sensor access (the investment-article story works without it). Microphone calls from
  another device need https, so the `/call` page works only on the Mac itself.
- Another port: `PORT=8080 ./run-mac.sh`.
