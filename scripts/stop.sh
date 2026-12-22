#!/usr/bin/env bash
# Stops what scripts/start.sh started. Analysis jobs that are still running finish by themselves.
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
pid_file="$root/logs/web.pid"

if [ ! -f "$pid_file" ] || ! kill -0 "$(cat "$pid_file")" 2>/dev/null; then
  rm -f "$pid_file"
  echo "Chess Coach was not running."
  exit 0
fi
pid="$(cat "$pid_file")"
# uv runs the server as its child, and both must end.
pkill -TERM -P "$pid" 2>/dev/null || true
kill -TERM "$pid" 2>/dev/null || true
for _ in $(seq 20); do
  kill -0 "$pid" 2>/dev/null || break
  sleep 0.5
done
rm -f "$pid_file"
echo "Chess Coach has stopped."
