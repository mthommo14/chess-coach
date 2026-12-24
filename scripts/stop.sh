#!/usr/bin/env bash
# Stops what scripts/start.sh started. Analysis jobs that are still running finish by themselves.
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
port=8000
pid_file="$root/logs/web.pid"
pid="$(cat "$pid_file" 2>/dev/null || true)"

# The number in the file can belong to another program after a restart of the computer.
ours() {
  [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null && ps -p "$pid" | grep -Eqw 'uv|nohup'
}

# The Windows process id of the server itself.
listening() {
  netstat -ano -p TCP | tr -d '\r' | awk -v at="127.0.0.1:$port" '$2 == at && $4 == "LISTENING" { print $5; exit }'
}

if ! ours; then
  rm -f "$pid_file"
  echo "Chess Coach was not running."
  exit 0
fi

case "$(uname -s)" in
  MINGW* | MSYS* | CYGWIN*)
    # Git Bash cannot signal a Windows program or see its children. Ending the server also ends uv, which waits
    # for it. One that does not listen yet is ended together with uv.
    server="$(listening)"
    if [ -n "$server" ]; then
      taskkill //F //PID "$server" >/dev/null 2>&1 || true
    else
      taskkill //F //T //PID "$(cat "/proc/$pid/winpid")" >/dev/null 2>&1 || true
    fi
    ;;
  *)
    # uv runs the server as its child, and both must end.
    pkill -TERM -P "$pid" 2>/dev/null || true
    kill -TERM "$pid" 2>/dev/null || true
    ;;
esac

for _ in $(seq 20); do
  if ! ours; then
    rm -f "$pid_file"
    echo "Chess Coach has stopped."
    exit 0
  fi
  sleep 0.5
done
echo "Chess Coach is still running, as process $pid." >&2
exit 1
