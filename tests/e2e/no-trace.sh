#!/usr/bin/env bash
# Prove a call left no audio or transcript behind.
#  stdin : exact transcript strings produced during the call (one per line; never written to a file)
#  $1    : look-back window in minutes for "recently written files"
# Checks: ~/fylax (incl. data/), /tmp, /var/tmp, the user's journal (fylax + everything else)
# for each string, and lists audio-like files written during the call.
set -u
MIN="${1:-15}"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"   # the repo root
fail=0
mapfile -t PROBES
echo "--- no-trace: ${#PROBES[@]} transcript strings, files changed in the last ${MIN} min"

# 1. files written during the call (excluding the test's own redacted output, node_modules, model caches)
mapfile -t RECENT < <(find "$ROOT" /tmp /var/tmp "$HOME/.cache" -xdev -type f -mmin "-$MIN" 2>/dev/null \
  | grep -v -E '/\.cache/pip/|/node_modules/|/tests/e2e/out/|/\.chromelibs/|/huggingface/|/__pycache__/|/\.pytest_cache/|/claude-1000/.*/tasks/' )
echo "recent files: ${#RECENT[@]}"
for f in "${RECENT[@]}"; do echo "   $f ($(stat -c %s "$f") B)"; done

# 2. any audio-like file at all
AUD=$(printf '%s\n' "${RECENT[@]}" | grep -i -E '\.(wav|pcm|raw|webm|ogg|opus|mp3|m4a|flac)$' || true)
if [ -n "$AUD" ]; then echo "FAIL audio-like files written during the call:"; echo "$AUD"; fail=1; else echo "ok   no audio-like file written during the call"; fi
# RIFF/WAVE headers in recently written files
for f in "${RECENT[@]}"; do
  if head -c 12 "$f" 2>/dev/null | grep -q -a 'WAVE'; then echo "FAIL WAV header in $f"; fail=1; fi
done

# 3. transcript strings: on disk (recent files + whole project + /tmp) and in the journal
JOURNAL=$(journalctl --user --since "-${MIN} min" --no-pager 2>/dev/null)
for s in "${PROBES[@]}"; do
  [ -z "$s" ] && continue
  # the static demo scripts (inputs) may legitimately contain a perfectly recognised line
  HITS=$(grep -r -F -l -s --exclude-dir=node_modules --exclude-dir=.venv --exclude-dir=out -- "$s" "$ROOT" /tmp /var/tmp 2>/dev/null \
    | grep -v -E '/claude-1000/.*/tasks/|^'"$ROOT"'/(bench/scripts\.py|bench/__pycache__/scripts\.cpython-[0-9]+\.pyc|bench/clips/script/index\.json|web/call\.js|README\.md)$' || true)
  if [ -n "$HITS" ]; then echo "FAIL transcript string (${#s} chars) found on disk in: $HITS"; fail=1; fi
  if printf '%s' "$JOURNAL" | grep -F -q -- "$s"; then echo "FAIL transcript string found in the journal"; fail=1; fi
done
[ $fail -eq 0 ] && echo "ok   none of the ${#PROBES[@]} transcript strings is on disk or in the user journal"
exit $fail
