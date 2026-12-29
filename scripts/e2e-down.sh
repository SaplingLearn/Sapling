#!/usr/bin/env bash
#
# Tear down the LOCAL E2E stack booted by scripts/e2e-up.sh (#384).
#
#   make e2e-down                     # (via scripts/e2e-cycle.sh --stop) stop uvicorn + next,
#                                     # then the slot's Supabase
#   scripts/e2e-down.sh --apps-only   # stop only the tracked app servers, keep
#                                     # Supabase up (e2e-up.sh uses this so
#                                     # re-runs start from clean processes)
#
# Server PIDs are tracked in .e2e/*.pid. Each server was started under setsid,
# so the recorded PID is its process-group leader and one group signal takes
# down the whole tree (npm → next-server, etc.). Stale or missing PID files are
# cleaned up silently. Runs only inside a cycle — see below. LOCAL ONLY.
set -uo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT" || exit 1

# $CONTAINER_CMD / $VENV_PY / set_docker_host_for_podman. Sourced (rather than
# inlining the DOCKER_HOST export as before) so up and down agree exactly on
# which daemon they talk to — see the guard's comment in local-common.sh for
# why exporting the Linux socket path unconditionally broke Windows.
source "$REPO_ROOT/scripts/lib/local-common.sh"
set_docker_host_for_podman

# A step of scripts/e2e-cycle.sh, which owns the stack (its slot and its
# checkout locks) and calls this from its teardown with E2E_SLOT_LOCKED=1 —
# so this never has to guess whose stack it is stopping. To end a stack you
# hold: `make e2e-down` (= scripts/e2e-cycle.sh --stop).
source "$REPO_ROOT/scripts/lib/e2e-slot.sh"
# .e2e/, or a shard's own directory (scripts/e2e-shards.sh; see e2e-cycle.sh).
E2E_DIR="${E2E_STATE_DIR:-$REPO_ROOT/.e2e}"
if [ "${E2E_SLOT_LOCKED:-0}" != "1" ]; then
  echo "✗ e2e-down.sh is a step of an E2E cycle. Stop this checkout's held stack with"
  echo "  \`make e2e-down\` (scripts/e2e-cycle.sh --stop); a foreground cycle tears down when it ends."
  exit 1
fi
resolve_e2e_slot "$REPO_ROOT" || exit 1
mapfile -t SUPABASE_ARGS < <(e2e_supabase_args)

APPS_ONLY=0
[ "${1:-}" = "--apps-only" ] && APPS_ONLY=1

# Stop the process group recorded in a PID file: SIGTERM, wait up to 10s for a
# graceful exit, then SIGKILL. Tolerates stale/missing PID files.
stop_tracked() { # name pidfile port
  local name="$1" pidfile="$2" port="$3" pid winpid
  [ -f "$pidfile" ] || return 0
  pid="$(cat "$pidfile" 2>/dev/null)"
  if [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null; then
    echo "▶ Stopping $name (pid $pid)…"
    kill -TERM -- "-$pid" 2>/dev/null || kill -TERM "$pid" 2>/dev/null
    for _ in $(seq 1 10); do
      kill -0 "$pid" 2>/dev/null || break
      sleep 1
    done
    if kill -0 "$pid" 2>/dev/null; then
      echo "  still running — sending SIGKILL"
      kill -KILL -- "-$pid" 2>/dev/null || kill -KILL "$pid" 2>/dev/null
    fi
    # Windows fallback. Without setsid (Git Bash) the recorded PID leads no
    # process group, so both group kills above no-op and a plain SIGKILL to the
    # `npm run start:test` wrapper leaves the real next-server child running
    # and holding its port — the next e2e-up then fails its port preflight. Walk
    # the actual process tree instead. Only reached when the PID survived the
    # POSIX path, so it never fires on Linux.
    if kill -0 "$pid" 2>/dev/null && command -v taskkill >/dev/null 2>&1; then
      echo "  still running — taskkill /T (no setsid on this platform)"
      # $pid is Git Bash's own number for the process; taskkill wants Windows'.
      winpid="$(cat "/proc/$pid/winpid" 2>/dev/null)"
      taskkill //T //F //PID "${winpid:-$pid}" >/dev/null 2>&1 || true
    fi
  # The other Windows case: e2e-up.sh recorded the port's owner, a WINDOWS pid.
  # Bash's `kill -0` only knows its own pids, so it calls a live server dead,
  # and teardown used to leave it holding the port (#532 blocker 5). Ask the
  # port instead: a pid that still owns it is the server we recorded, never an
  # unrelated process that was given a stale number. Always empty on Linux.
  elif [ -n "$pid" ] && [ "$(windows_port_owner "$port")" = "$pid" ]; then
    echo "▶ Stopping $name (Windows pid $pid, taskkill /T)…"
    taskkill //T //F //PID "$pid" >/dev/null 2>&1 \
      || echo "  ⚠ taskkill failed — pid $pid may still hold :$port"
  fi
  rm -f "$pidfile"
}

stop_tracked "frontend (next start)" "$E2E_DIR/frontend.pid" "$FRONTEND_PORT"
stop_tracked "backend (uvicorn)" "$E2E_DIR/backend.pid" "$BACKEND_PORT"
stop_tracked "object store" "$E2E_DIR/objects.pid" "$OBJECT_STORE_PORT"

[ "$APPS_ONLY" = "1" ] && exit 0

rm -rf "$E2E_DIR/objects"

# A slot's database is throwaway: dropping its volume means the next run on
# the slot migrates and seeds from empty, so no run inherits another branch's
# tables or another checkout's ENCRYPTION_KEY canary.
echo "▶ Stopping Supabase (slot $E2E_SLOT, project $SUPABASE_PROJECT_ID)…"
rc=0
supabase stop "${SUPABASE_ARGS[@]}" --no-backup || { echo "✗ supabase stop failed"; rc=1; }

# The manifest pointed the harnesses at this stack; it is gone now — even when
# the stop failed. .e2e/booted stays when it failed: it is what lets
# `make e2e-down` (or this checkout's next cycle) find the stack and retry.
rm -f "$E2E_DIR/stack.json" "$E2E_DIR/env.sh"
[ "$rc" = "0" ] && rm -f "$E2E_DIR/booted"
# A shard served its own copy of the frontend build (e2e-up.sh); nothing reads
# it once its server is stopped.
[ -n "${E2E_STATE_DIR:-}" ] && rm -rf "$REPO_ROOT/frontend/.next-e2e-$E2E_SLOT"

[ "$rc" = "0" ] && echo "✅ E2E stack (slot $E2E_SLOT) is down. Logs from the last run are kept in .e2e/."
exit "$rc"
