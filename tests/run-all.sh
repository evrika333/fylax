#!/usr/bin/env bash
# Unit tests + both end-to-end calls + the SME batch against the running service (default http://127.0.0.1:3301, a local staging copy).
# Usage: tests/run-all.sh            or   FYLAX_URL=http://127.0.0.1:3302 tests/run-all.sh   (never a live server: the suites make payments)
set -e
cd "$(dirname "$0")/.."
.venv/bin/python -m pytest -q tests/
cd tests/e2e
export PATH=$HOME/.local/bin:$PATH
export LD_LIBRARY_PATH=$PWD/.chromelibs/root/usr/lib/x86_64-linux-gnu FONTCONFIG_FILE=$PWD/.chromelibs/fonts.conf
node run-call.mjs A el
node run-call.mjs B el
node run-sme.mjs
