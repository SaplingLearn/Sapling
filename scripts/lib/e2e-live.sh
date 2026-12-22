#!/usr/bin/env bash
# The E2E live view (scripts/e2e-live/server.mjs + index.html): a page on
# http://127.0.0.1:3190..3199 that shows a run as it happens. Sourced by
# scripts/e2e-cycle.sh (a lone cycle) and scripts/e2e-shards.sh (a sharded
# run), which start ONE server per run; a shard's own cycle never starts one.
#
#   E2E_LIVE=0        no live view at all (no server, no reporter output, no frames)
#   E2E_LIVE_OPEN=1   open the browser even without a terminal; =0 never open it
#                     (unset: open it when stdout is a terminal)
#   E2E_LIVE_FRAMES=0 no live frames of the browser (frontend/e2e/support/liveFrames.ts)
#
# Nothing here can fail or hold up a run: no node, no server file, or a server
# that does not answer within 3 s costs one printed line, and the run goes on.
# The caller closes its lock fds before calling e2e_live_start (the server
# outlives the run, and must never keep a slot or the checkout taken).

e2e_live_on() {
  [ "${E2E_LIVE:-1}" != "0" ]
}

# Append a line to the live view's copy of a lone cycle's run (live dir
# empty = no live view: a hold, a shard — whose whole output is its run.log —
# or E2E_LIVE=0).
e2e_live_note() { # live_dir line
  [ -n "$1" ] && [ -d "$1" ] && printf '%s\n' "$2" >>"$1/run.log"
  return 0
}

# Wait (briefly) for a `> >(tee …)` to write its last lines, so they land
# before what the run prints next. Never longer than 2 s: a server the step
# started could hold the pipe open, and the run must not wait on it.
e2e_live_drain() { # pid
  local _
  for _ in $(seq 1 20); do
    kill -0 "$1" 2>/dev/null || return 0
    sleep 0.1
  done
  return 0
}

# A server an earlier run in this checkout left: stop it, so a new run's page
# never shows the old one. Only a process that IS the live view's server.
e2e_live_stop_previous() { # pidfile
  local pid args
  [ -f "$1" ] || return 0
  pid="$(tr -d '[:space:]' <"$1" 2>/dev/null)"
  case "$pid" in ''|*[!0-9]*) rm -f "$1"; return 0 ;; esac
  args="$(ps -p "$pid" -o args= 2>/dev/null)"
  case "$args" in
    *e2e-live/server.mjs*) kill -TERM "$pid" 2>/dev/null ;;
  esac
  rm -f "$1"
  return 0
}

# Start the live view's server and print its URL. mode: single | shards;
# dir: the run's state directory (.e2e, or .e2e/shards); pid: the process
# whose end is the run's end.
e2e_live_start() { # mode dir pid repo_root
  local mode="$1" dir="$2" pid="$3" root="$4"
  local server="$root/scripts/e2e-live/server.mjs"
  local pidfile="$root/.e2e/live-server.pid"
  local log="$dir/live-server.log" url="" spid _
  e2e_live_on || return 0
  [ -f "$server" ] || return 0
  if ! command -v node >/dev/null 2>&1; then
    echo "  ! live view: node is not on PATH — running without it"
    return 0
  fi
  mkdir -p "$root/.e2e" "$dir"
  e2e_live_stop_previous "$pidfile"
  local detach=()
  command -v setsid >/dev/null 2>&1 && detach=(setsid)
  "${detach[@]}" node "$server" --mode "$mode" --dir "$dir" --pid "$pid" --root "$root" --pidfile "$pidfile" \
    >"$log" 2>&1 </dev/null &
  spid=$!
  for _ in $(seq 1 30); do
    url="$(sed -n 's/^URL //p' "$log" 2>/dev/null | head -n 1)"
    [ -n "$url" ] && break
    kill -0 "$spid" 2>/dev/null || break
    sleep 0.1
  done
  if [ -z "$url" ]; then
    kill -TERM "$spid" 2>/dev/null
    echo "  ! live view did not start (log: ${log#"$root"/}) — running without it"
    return 0
  fi
  echo "▶ Live view: $url"
  if [ "${E2E_LIVE_OPEN:-}" != "0" ] && { [ "${E2E_LIVE_OPEN:-}" = "1" ] || [ -t 1 ]; }; then
    local opener=""
    if command -v xdg-open >/dev/null 2>&1; then opener=xdg-open
    elif command -v open >/dev/null 2>&1; then opener=open
    fi
    [ -n "$opener" ] && "${detach[@]}" "$opener" "$url" >/dev/null 2>&1 </dev/null &
  fi
  return 0
}
