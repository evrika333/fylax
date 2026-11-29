#!/usr/bin/env bash
# Run the Lemon demo on this Mac, without the server: ./run-mac.sh   (then open http://localhost:3300)
# Mock bank, no speech models, no access key. The prebuilt website is in frontend/dist (no Node needed).
set -euo pipefail
cd "$(dirname "$0")"
PY=""
for c in python3.14 python3.13 python3.12 python3; do
  if command -v "$c" >/dev/null 2>&1 && "$c" -c 'import sys; sys.exit(0 if sys.version_info >= (3, 12) else 1)'; then PY="$c"; break; fi
done
if [ -z "$PY" ]; then
  echo "Needs Python 3.12 or newer. Install it with:  brew install python@3.12   (or from python.org), then run this again."
  exit 1
fi
# .venv-mac/.ok marks a finished install: a half-done one (no network…) is redone on the next run
if [ ! -f .venv-mac/.ok ]; then
  echo "First run: setting up Python packages (about a minute, needs internet once)…"
  rm -rf .venv-mac
  "$PY" -m venv .venv-mac
  .venv-mac/bin/python -m pip install --quiet --upgrade pip
  if ! .venv-mac/bin/python -m pip install --quiet -r requirements-mac.txt; then
    echo "Package install failed (internet?). Fix that and run ./run-mac.sh again."
    exit 1
  fi
  touch .venv-mac/.ok
fi
PORT="${PORT:-3300}"
IP="$(ipconfig getifaddr en0 2>/dev/null || ipconfig getifaddr en1 2>/dev/null || true)"
echo
echo "  Lemon is starting on this Mac:"
echo "    laptop (split view):  http://localhost:$PORT"
[ -n "$IP" ] && echo "    phone on the same Wi-Fi:  http://$IP:$PORT/snatch   (caller page: http://$IP:$PORT/call)"
echo "  Stop with Ctrl+C."
echo
( sleep 2; open "http://localhost:$PORT" >/dev/null 2>&1 || true ) &
export BOC_MODE=mock FYLAX_STT=0 FYLAX_OPEN=1 HF_HUB_OFFLINE=1 PYTHONUNBUFFERED=1
exec .venv-mac/bin/python -m uvicorn app.main:app --host 0.0.0.0 --port "$PORT" --log-level warning
