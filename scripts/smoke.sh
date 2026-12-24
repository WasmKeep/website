#!/usr/bin/env bash
# Runs the app with `wasmkeep dev` (which builds the site, the front and the
# room) on a fresh data directory, and checks it: scripts/check-site.py on
# the built pages, then scripts/smoke.py on the running site.
#
#   scripts/smoke.sh [arguments of smoke.py, such as --external]
#
# Environment:
#   WASMKEEP  the CLI (default: .cache/bin/wasmkeep, from
#             `scripts/fetch-components.sh --cli`, then `wasmkeep` on PATH)
#   PORT      the port to listen on, on 127.0.0.1 (default 18080)
# ZOLA or ZOLA_IMAGE are passed on to the build (scripts/build-site.sh).
set -euo pipefail

root=$(cd "$(dirname "$0")/.." && pwd)
cd "$root"
wasmkeep=${WASMKEEP:-}
if [[ -z $wasmkeep ]]; then
  if [[ -x .cache/bin/wasmkeep ]]; then
    wasmkeep=.cache/bin/wasmkeep
  else
    wasmkeep=wasmkeep
  fi
fi
port=${PORT:-18080}
base="http://127.0.0.1:$port"
[[ -f components/rust-counter.wasm ]] || {
  echo "components/ is empty: run scripts/fetch-components.sh first" >&2
  exit 1
}

data=$(mktemp -d)
log="$data/dev.log"
"$wasmkeep" dev --listen "127.0.0.1:$port" --data-dir "$data/state" >"$log" 2>&1 &
pid=$!
cleanup() {
  kill "$pid" 2>/dev/null || true
  wait "$pid" 2>/dev/null || true
  rm -rf "$data"
}
trap cleanup EXIT

# The first run builds the front: give it time.
for _ in $(seq 600); do
  if curl -fs -o /dev/null "$base/"; then break; fi
  if ! kill -0 "$pid" 2>/dev/null; then
    cat "$log" >&2
    echo "FAIL: wasmkeep dev exited" >&2
    exit 1
  fi
  sleep 1
done

python3 scripts/check-site.py
if ! python3 scripts/smoke.py "$base" --limits "$@"; then
  echo "--- wasmkeep dev log" >&2
  tail -50 "$log" >&2
  exit 1
fi
