#!/usr/bin/env bash
# Starts Chess Coach in the background on Linux, macOS or Git Bash on Windows, for a browser on this computer.
# Running it again while it runs changes nothing. scripts/stop.sh stops it.
#   --build   build the web app again even if it looks up to date
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
url="http://localhost:8000"
logs="$root/logs"
pid_file="$logs/web.pid"

fail() {
  echo "$1" >&2
  exit 1
}

command -v uv >/dev/null || fail "uv was not found. Install it from https://docs.astral.sh/uv/."
command -v node >/dev/null || fail "Node.js was not found. Install Node.js 24."
command -v curl >/dev/null || fail "curl was not found."
[ -d "$root/engine/node_modules/stockfish" ] || fail "Stockfish is missing. Run 'npm ci' in $root/engine."

if curl -fsS "$url/api/health" >/dev/null 2>&1; then
  # The phone's backend asks for a token, which the page in a browser does not have.
  [ "$(curl -s -o /dev/null -w '%{http_code}' "$url/api/jobs")" != 401 ] ||
    fail "Chess Coach is already running for the phone. Stop it with scripts/stop.ps1 in PowerShell, then start again."
  echo "Chess Coach is already running: $url"
  exit 0
fi

data="${CHESS_COACH_DATA_DIR:-$root/engine/data}"
[ -f "$data/coach.duckdb" ] || fail "There are no analysed games yet. Run 'uv run chess-coach refresh --days 7' in $root/engine."

page="$root/app/dist/index.html"
if [ "${1:-}" = "--build" ] || [ ! -f "$page" ] ||
  [ -n "$(find "$root/app/src" "$root/app/public" "$root/app/assets" "$root/app/package.json" -newer "$page" -print -quit)" ]; then
  [ -d "$root/app/node_modules/expo" ] || fail "The app's packages are missing. Run 'npm ci' in $root/app."
  echo "Building the web app. This takes a minute or two."
  mkdir -p "$logs"
  (cd "$root/app" && npm run build:web) >"$logs/build.log" 2>&1 || fail "The build failed. See $logs/build.log."
fi

mkdir -p "$logs"
cd "$root/engine"
nohup uv run chess-coach serve >"$logs/backend.log" 2>&1 </dev/null &
echo $! >"$pid_file"

for _ in $(seq 60); do
  if curl -fsS "$url/api/health" >/dev/null 2>&1; then
    echo "Chess Coach is running: $url"
    echo "On another computer, forward the port first: ssh -L 8000:localhost:8000 <this machine>"
    exit 0
  fi
  kill -0 "$(cat "$pid_file")" 2>/dev/null || break
  sleep 1
done
tail -n 15 "$logs/backend.log" >&2
fail "The backend did not start. The lines above are the end of $logs/backend.log."
