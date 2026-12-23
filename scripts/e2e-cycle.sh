#!/usr/bin/env bash
#
# The ONE way a local E2E stack exists: a cycle. It claims a free slot (and
# this checkout), runs e2e-up → <command> → e2e-down, and holds both locks for
# its whole life — so everything about who owns a stack lives in this process.
# Concurrent cycles (other worktrees, other sessions) take other slots.
#
#   scripts/e2e-cycle.sh                                   # full Playwright suite + oracles
#   scripts/e2e-cycle.sh -- bash -c 'cd frontend && npx playwright test e2e/quiz*.spec.ts'
#   scripts/e2e-cycle.sh --slot 2 -- <command>             # a specific slot (or E2E_SLOT=2)
#   scripts/e2e-cycle.sh --background                      # hold a stack for manual use (make e2e-up)
#   scripts/e2e-cycle.sh --stop                            # end this checkout's held stack (make e2e-down)
#
# <command> runs in the foreground (your terminal, your Ctrl-C) from the repo
# root with the slot's URLs exported (E2E_FRONTEND_URL, E2E_BACKEND_URL,
# E2E_DB_URL, SUPABASE_DB_URL, …). The cycle's exit code is the command's
# (teardown always runs); 3 means the stack never came up.
#
# --background starts a detached HOLD (a cycle whose command is "stay up";
# log .e2e/cycle.log) and returns once its stack is up; with --new it fails
# (exit 4) instead of reporting a stack this checkout already holds. --stop
# signals the hold and waits for its teardown — and when a hold died without
# one (SIGKILL, OOM), it tears down the stack the hold left behind.
#
# A run (not --background, not a shard of e2e-shards.sh, profile e2e) has a
# live view: a page on http://127.0.0.1:3190..3199 (printed as "▶ Live
# view: …", opened in the browser when stdout is a terminal) that shows the
# phase, the current test, a frame of the browser, failures with where they
# happened and their screenshot, and backend errors tagged with the test
# running at the time (scripts/e2e-live/, started via scripts/lib/e2e-live.sh).
# It reads what the cycle writes to .e2e/live/ — e2e-up's and the oracles'
# output (also shown here as ever), the reporter's events
# (frontend/e2e/support/live-reporter.ts), the frame — and .e2e/backend.log;
# the Playwright command keeps the terminal untouched. It keeps serving the
# result after the run, then exits on its own. E2E_LIVE=0 turns it off,
# E2E_LIVE_OPEN=0/1 never/always opens the browser, E2E_LIVE_FRAMES=0 drops
# the frames. It can never fail or hold up the cycle.
#
# Slots and their ports: scripts/lib/e2e-slot.sh. The dev app's :3000/:5000
# are never used. LOCAL ONLY — no CI job runs the browser lane; a cycle before
# merge is the gate.
set -uo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT" || exit 1
source "$REPO_ROOT/scripts/lib/e2e-slot.sh"
# $VENV_PY (either venv layout) and the Git Bash helpers: the locks come from
# scripts/lib/locks.sh via e2e-slot.sh, since `flock` does not exist there
# (#532 blocker 6).
source "$REPO_ROOT/scripts/lib/local-common.sh"
# The live view's launcher (see the header).
source "$REPO_ROOT/scripts/lib/e2e-live.sh"
# Where this cycle keeps its PIDs, logs, manifest and lock. Always .e2e/ —
# except for a shard of `make e2e SHARDS=N`: scripts/e2e-shards.sh holds this
# checkout's .e2e/cycle.lock itself and gives each of its cycles a directory of
# its own (.e2e/shards/shard-<i>), so several run here at once.
E2E_DIR="${E2E_STATE_DIR:-$REPO_ROOT/.e2e}"
mkdir -p "$E2E_LOCK_DIR" "$E2E_DIR"
CHECKOUT_LOCK="$E2E_DIR/cycle.lock"
# This script by absolute path: the cd above would break a relative $0.
SELF="$REPO_ROOT/scripts/e2e-cycle.sh"

MODE=run
NEW=0
WANT_SLOT="${E2E_SLOT:-}"
WAIT_S="${E2E_SLOT_WAIT_S:-3600}"
while [ $# -gt 0 ]; do
  case "$1" in
    --slot) WANT_SLOT="${2:-}"; shift; [ $# -gt 0 ] && shift ;;
    --background) MODE=background; shift ;;
    --new) NEW=1; shift ;;
    --stop) MODE=stop; shift ;;
    --hold) MODE=hold; shift ;;   # internal: what --background runs detached
    --) shift; break ;;
    -h|--help) sed -n '2,41p' "$SELF"; exit 0 ;;
    *) break ;;
  esac
done
case "$WANT_SLOT" in
  *[!0-9]*) echo "✗ --slot / E2E_SLOT must be a slot number (1..$E2E_SLOTS_MAX), got '$WANT_SLOT'"; exit 2 ;;
esac
if [ -n "$WANT_SLOT" ] && { [ "$WANT_SLOT" -lt 1 ] || [ "$WANT_SLOT" -gt "$E2E_SLOTS_MAX" ]; }; then
  echo "✗ --slot / E2E_SLOT must be 1..$E2E_SLOTS_MAX (the dev app owns the classic ports), got '$WANT_SLOT'"
  exit 2
fi

# Detach children into their own session (and process group) where setsid
# exists, so one group signal reaches a whole step. A background child of a
# non-interactive shell is never a group leader, so setsid execs in place and
# $! stays the child's pid. Git Bash has no setsid: plain children there.
DETACH=()
command -v setsid >/dev/null 2>&1 && DETACH=(setsid)

checkout_busy() { ! e2e_lock_free "$CHECKOUT_LOCK"; }

# Stacks a sharded run left behind when it was killed outright: its own
# script stops them (the same recovery its next run starts with).
shard_orphans() { compgen -G "$E2E_DIR/shards/shard-*/booted" >/dev/null; }

held_pid() { e2e_held_cycle_pid "$REPO_ROOT"; }

# A cycle that died without its teardown (SIGKILL, OOM) leaves .e2e/booted
# behind, naming its slot — and its servers and containers keep running.
# Tear that stack down the way the cycle would have: under the slot's lock.
# The caller holds this checkout's lock (fd 8), so no live cycle here owns it.
recover_orphan() {
  local slot rc lock
  slot="$(tr -d '[:space:]' <"$E2E_DIR/booted")"
  case "$slot" in ''|*[!0-9]*) echo "✗ .e2e/booted does not name a slot — inspect .e2e/ by hand"; return 1 ;; esac
  lock="$(e2e_slot_lock_file "$slot")"
  exec 9>"$lock"
  if ! e2e_lock_take 9 "$lock"; then
    exec 9>&-
    echo "✗ a cycle that died left its stack in slot $slot, and another run holds slot $slot now —"
    echo "  not touching it. Once that run ends: make e2e-down"
    return 1
  fi
  echo "▶ A cycle here died without its teardown — stopping the stack it left in slot $slot…"
  ( export E2E_SLOT="$slot" E2E_SLOT_LOCKED=1; "$REPO_ROOT/scripts/e2e-down.sh" )
  rc=$?
  e2e_lock_drop 9 "$lock"
  exec 9>&-
  return $rc
}

# ── --stop: end this checkout's held stack ───────────────────────────────────
if [ "$MODE" = "stop" ]; then
  if pid="$(held_pid)"; then
    echo "▶ Stopping the held E2E stack (cycle pid $pid; teardown log: .e2e/cycle.log)…"
    kill -TERM "$pid" 2>/dev/null
    for _ in $(seq 1 300); do
      kill -0 "$pid" 2>/dev/null || break
      sleep 1
    done
    if kill -0 "$pid" 2>/dev/null; then
      echo "✗ the cycle did not finish its teardown within 5 minutes (pid $pid) — see .e2e/cycle.log"
      exit 1
    fi
    tail -n 2 "$E2E_DIR/cycle.log" 2>/dev/null | sed 's/^/  /'
    exit 0
  fi
  if checkout_busy; then
    echo "✗ a foreground E2E cycle is running in this checkout — it tears down when its command ends (Ctrl-C it)."
    exit 1
  fi
  rm -f "$E2E_DIR/cycle.pid" "$E2E_DIR/cycle.profile" "$E2E_DIR/ready"
  if [ ! -f "$E2E_DIR/booted" ]; then
    shard_orphans && exec "$REPO_ROOT/scripts/e2e-shards.sh" --recover
    echo "✓ no held E2E stack in this checkout — nothing to stop."
    exit 0
  fi
  exec 8>"$CHECKOUT_LOCK"
  e2e_lock_take 8 "$CHECKOUT_LOCK" \
    || { echo "✗ a cycle just started in this checkout — try again once it is done"; exit 1; }
  recover_orphan
  rc=$?
  e2e_lock_drop 8 "$CHECKOUT_LOCK"
  exec 8>&-
  if shard_orphans; then
    "$REPO_ROOT/scripts/e2e-shards.sh" --recover || rc=1
  fi
  exit $rc
fi

# ── --background: start a hold detached, return once it is up ───────────────
if [ "$MODE" = "background" ]; then
  OURS=1
  if pid="$(held_pid)"; then
    if [ "$NEW" = "1" ]; then
      echo "✗ this checkout already holds an E2E stack (cycle pid $pid) — stop it first (make e2e-down)."
      exit 4
    fi
    # Someone else's hold: report it once it is up, never before (a caller
    # that runs Playwright next needs the stack, not just the process).
    OURS=0
    held_profile="$(cat "$E2E_DIR/cycle.profile" 2>/dev/null || echo e2e)"
    if [ "$held_profile" != "${E2E_PROFILE:-e2e}" ]; then
      echo "✗ this checkout holds an E2E stack in the '$held_profile' profile, not '${E2E_PROFILE:-e2e}'."
      echo "   Stop it first (make e2e-down / make sec-down), then start the one you want."
      exit 4
    fi
    echo "✓ this checkout already holds an E2E stack (cycle pid $pid)…"
  else
    if checkout_busy; then
      echo "✗ an E2E cycle is running in this checkout — wait for it, or hold a stack from another worktree."
      exit 3
    fi
    printf '\n── hold started %s ──\n' "$(date -Iseconds)" >>"$E2E_DIR/cycle.log"
    "${DETACH[@]}" "$SELF" ${WANT_SLOT:+--slot "$WANT_SLOT"} --hold >>"$E2E_DIR/cycle.log" 2>&1 </dev/null &
    pid=$!
    # Leaving early (Ctrl-C) or giving up must not strand a hold that is
    # still booting: it would come up later with nobody waiting for it.
    trap 'kill -TERM "$pid" 2>/dev/null; echo; echo "✗ interrupted — the hold is tearing down (log: .e2e/cycle.log)"; exit 130' INT TERM
    echo "▶ Holding an E2E stack in the background (cycle pid $pid, log: .e2e/cycle.log)…"
  fi
  # The hold writes its own pid into .e2e/ready once its stack is up, so a
  # ready file left by an earlier hold never passes for this one. Waiting for
  # a slot is bounded by the hold itself (E2E_SLOT_WAIT_S); the boot after it
  # gets 20 more minutes.
  deadline=$(( $(date +%s) + WAIT_S + 1200 ))
  told=0
  while [ "$(cat "$E2E_DIR/ready" 2>/dev/null)" != "$pid" ]; do
    if ! kill -0 "$pid" 2>/dev/null; then
      echo "✗ the cycle exited before its stack came up:"
      tail -n 25 "$E2E_DIR/cycle.log" | sed 's/^/    /'
      exit 3
    fi
    if [ "$told" = "0" ] && tail -n 5 "$E2E_DIR/cycle.log" 2>/dev/null | grep -q 'every E2E slot is busy'; then
      echo "  … every E2E slot is busy — waiting for one to free up (up to ${WAIT_S}s)"
      told=1
    fi
    if [ "$(date +%s)" -ge "$deadline" ]; then
      [ "$OURS" = "1" ] && kill -TERM "$pid" 2>/dev/null
      echo "✗ the stack did not come up in time — see .e2e/cycle.log"
      exit 3
    fi
    sleep 1
  done
  slot="$(e2e_manifest_slot "$REPO_ROOT")"
  # A held stack is reused only in the profile asked for: `make sec-up` on an
  # ordinary `make e2e-up` hold would otherwise report a stack without the
  # hardened flags or the personas (and the reverse).
  held_profile="$(e2e_manifest_profile "$REPO_ROOT")"
  if [ "$held_profile" != "${E2E_PROFILE:-e2e}" ]; then
    echo "✗ this checkout holds an E2E stack in the '$held_profile' profile, not '${E2E_PROFILE:-e2e}'."
    echo "   Stop it first (make e2e-down / make sec-down), then start the one you want."
    exit 4
  fi
  # shellcheck disable=SC1091
  source "$E2E_DIR/env.sh"
  echo "✅ E2E slot $slot is up: $E2E_FRONTEND_URL (backend $E2E_BACKEND_URL)"
  echo "   In a browser use http://127.0.0.1:${E2E_FRONTEND_URL##*:} — a localhost cookie would sign the dev app out."
  echo "   Harnesses read .e2e/stack.json; a shell can \`source .e2e/env.sh\`. Stop it: make e2e-down"
  exit 0
fi

# ── a cycle: run (foreground command) or hold (for --background) ────────────
# The interpreter the cycle's command and the TS harness shell out to: either
# venv layout, in a form node can spawn (#532 blocker 3 — the POSIX-only
# venv/bin/python failed every spec in reseedBaseline on Git Bash). Exported,
# so the command below, frontend/e2e/support/db.ts and support/decrypt.ts all
# read the same one.
export_e2e_seed_python

DEFAULT_COMMAND=0
if [ "$MODE" = "run" ] && [ $# -eq 0 ]; then
  # The default: the whole browser suite, then the deterministic judges. With
  # a live view the oracles' output also goes to its copy of the run.
  DEFAULT_COMMAND=1
  set -- bash -c '
note() { [ -n "${E2E_LIVE_DIR:-}" ] && printf "%s\n" "$1" >>"$E2E_LIVE_DIR/run.log"; return 0; }
note "▶ Running the Playwright suite…"
cd frontend && npx playwright test; pw=$?
note "▶ Running the oracles…"
cd ../backend || exit 1
if [ -n "${E2E_LIVE_DIR:-}" ]; then
  "${E2E_SEED_PYTHON:-venv/bin/python}" -m e2e_oracles 2>&1 | tee -a "$E2E_LIVE_DIR/run.log"; or=${PIPESTATUS[0]}
else
  "${E2E_SEED_PYTHON:-venv/bin/python}" -m e2e_oracles; or=$?
fi
[ $pw -ne 0 ] && exit $pw; exit $or'
fi

# The deterministic lane by default: function-mode agents replaying the E2E_*
# handler constants (what explore.sh runs too). A caller that exports
# SAPLING_MODEL_MODE (e.g. =real, to look at a branch with live models) keeps it.
export SAPLING_MODEL_MODE="${SAPLING_MODEL_MODE:-function}"
if [ "$SAPLING_MODEL_MODE" = "function" ]; then
  export SAPLING_FUNCTION_HANDLERS="${SAPLING_FUNCTION_HANDLERS:-agents.function_handlers_e2e}"
fi

# One cycle per CHECKOUT: .e2e/ (server PIDs, logs, manifest) and the
# frontend's .next build are per checkout, so two cycles here would stop each
# other's servers and overwrite each other's build. Concurrent cycles come
# from separate worktrees — each takes its own slot. Held on fd 8 for the life
# of this process, like the slot lock on fd 9.
exec 8>"$CHECKOUT_LOCK"
if ! e2e_lock_take 8 "$CHECKOUT_LOCK"; then
  echo "✗ an E2E cycle is already running in this checkout ($REPO_ROOT)."
  echo "  .e2e/ and frontend/.next are per checkout — run concurrent cycles from separate worktrees,"
  echo "  or stop this checkout's held stack first (make e2e-down)."
  exit 3
fi
[ "$MODE" = "hold" ] && echo "$$" >"$E2E_DIR/cycle.pid"
# The live view (see the header): a run's, never a hold's or a shard's (the
# sharded run starts one for all its shards). Started now, with the checkout
# ours, so the page shows the wait for a slot too. Its files start empty.
LIVE=""
if [ "$MODE" = "run" ] && [ -z "${E2E_SHARD:-}" ] && [ "${E2E_PROFILE:-e2e}" = "e2e" ] && e2e_live_on; then
  LIVE="$E2E_DIR/live"
  rm -rf "$LIVE"
  mkdir -p "$LIVE"
  export E2E_LIVE_DIR="$LIVE"
  e2e_live_start single "$E2E_DIR" "$$" "$REPO_ROOT" 8>&- 9>&-
  e2e_live_note "$LIVE" "▶ Claiming an E2E slot…"
fi
# The hold's profile, beside its pid: a --background caller compares it at
# once instead of after the hold's whole boot.
[ "$MODE" = "hold" ] && echo "${E2E_PROFILE:-e2e}" >"$E2E_DIR/cycle.profile"
# A stack a dead cycle left here would be clobbered by this one's boot (same
# .e2e/ PID files and markers) and then never torn down: stop it first.
if [ -f "$E2E_DIR/booted" ]; then
  if [ "${E2E_SLOT_LOCK_INHERITED:-0}" = "1" ]; then
    # recover_orphan takes the slot's lock on fd 9, which is this shard's
    # inherited one. scripts/e2e-shards.sh recovers its own leftovers first.
    echo "✗ $E2E_DIR/booted: a stack an earlier shard left behind — stop it with \`make e2e-down\`"
    exit 3
  fi
  recover_orphan || exit 3
fi

# Claim a slot: the requested one (waiting for it), else the first free one
# (waiting until any frees up). The lock fd stays open for the rest of this
# process, so the slot is ours until we exit.
SLOT_LOCK=""
claim() { # slot → 0 claimed
  local file
  file="$(e2e_slot_lock_file "$1")"
  exec 9>"$file"
  if e2e_lock_take 9 "$file"; then
    CLAIMED="$1"
    SLOT_LOCK="$file"
    return 0
  fi
  exec 9>&-
  return 1
}

# Give a slot back moments after claiming it. Closing fd 9 is what released an
# flock; the `flock`-less fallback has to be told (scripts/lib/locks.sh).
unclaim() {
  [ -n "$SLOT_LOCK" ] && e2e_lock_drop 9 "$SLOT_LOCK"
  SLOT_LOCK=""
  CLAIMED=""
  exec 9>&-
}

CHILD=""
teardown() {
  local rc=$?
  # Once teardown starts it finishes: a second TERM (another --stop, a
  # second Ctrl-C) must not cut it short before e2e-down has run.
  trap '' INT TERM
  if [ -n "$CHILD" ]; then
    if [ ${#DETACH[@]} -gt 0 ]; then kill -TERM -- "-$CHILD" 2>/dev/null; else kill -TERM "$CHILD" 2>/dev/null; fi
    wait "$CHILD" 2>/dev/null
  fi
  rm -f "$E2E_DIR/ready"
  if [ -f "$E2E_DIR/booted" ]; then
    if [ -n "$LIVE" ]; then
      e2e_live_note "$LIVE" "▶ Tearing down slot ${CLAIMED:-?}…"
      "$REPO_ROOT/scripts/e2e-down.sh" 8>&- 9>&- > >(exec tee -ia "$LIVE/run.log" 8>&- 9>&-) 2>&1 || true
      e2e_live_drain $!
    else
      "$REPO_ROOT/scripts/e2e-down.sh" || true
    fi
  elif [ -n "${CLAIMED:-}" ]; then
    echo "  (nothing booted by this cycle — no teardown)"
  fi
  [ "$MODE" = "hold" ] && [ "$(cat "$E2E_DIR/cycle.pid" 2>/dev/null)" = "$$" ] && rm -f "$E2E_DIR/cycle.pid"
  # The live view's end of the run: its exit code (the cycle's, unchanged).
  # Before the checkout lock goes back: the next cycle recreates $LIVE, and a
  # late write would end ITS view with this run's code.
  [ -n "$LIVE" ] && echo "$rc" >"$LIVE/exit"
  # Both locks go back LAST, after e2e-down: the kernel would have dropped an
  # flock when this process exits, but the mkdir fallback has nothing to do
  # that for it (scripts/lib/locks.sh). A cycle killed outright skips this —
  # the fallback then detects the dead holder and lets the next taker steal it.
  [ -n "${SLOT_LOCK:-}" ] && e2e_lock_drop 9 "$SLOT_LOCK"
  e2e_lock_drop 8 "$CHECKOUT_LOCK"
  return 0
}
trap teardown EXIT
trap 'exit 130' INT TERM

CLAIMED=""
# A shard of `make e2e SHARDS=N`: scripts/e2e-shards.sh claimed every slot
# before it knew how many shards to run, and hands this cycle its slot's lock
# already taken, on fd 9. From here the lock is this cycle's like any other:
# held for its whole life, given back by teardown.
if [ "${E2E_SLOT_LOCK_INHERITED:-0}" = "1" ]; then
  if [ -z "$WANT_SLOT" ] || ! { : >&9; } 2>/dev/null; then
    echo "✗ E2E_SLOT_LOCK_INHERITED is for scripts/e2e-shards.sh: it needs --slot and the slot's lock on fd 9"
    exit 2
  fi
  CLAIMED="$WANT_SLOT"
  SLOT_LOCK="$(e2e_slot_lock_file "$WANT_SLOT")"
fi
deadline=$(( $(date +%s) + WAIT_S ))
announced=0
while [ -z "$CLAIMED" ]; do
  if [ -n "$WANT_SLOT" ]; then
    claim "$WANT_SLOT" && break
  else
    for n in $(seq 1 "$E2E_SLOTS_MAX"); do
      claim "$n" || continue
      # A free lock over busy ports: a stack whose cycle died without its
      # teardown. Leave it (its checkout's next cycle or make e2e-down
      # recovers it) and try the next slot.
      if e2e_slot_ports_busy "$n"; then
        echo "  ! slot $n is unlocked but its ports are in use (a stack left by a cycle that died?) — skipping it"
        unclaim
        continue
      fi
      break
    done
    [ -n "$CLAIMED" ] && break
  fi
  if [ "$(date +%s)" -ge "$deadline" ]; then
    echo "✗ no E2E slot came free within ${WAIT_S}s"
    exit 3
  fi
  if [ "$announced" = "0" ]; then
    echo "… every E2E slot is busy (${WANT_SLOT:-1..$E2E_SLOTS_MAX}); waiting for one to free up"
    e2e_live_note "$LIVE" "… every E2E slot is busy; waiting for one to free up"
    announced=1
  fi
  sleep 5
done

export E2E_SLOT="$CLAIMED"
export E2E_SLOT_LOCKED=1
resolve_e2e_slot "$REPO_ROOT" || exit 3
# Oracles and pytest read SUPABASE_DB_URL; the cycle's command gets this slot's.
export SUPABASE_DB_URL="$E2E_DB_URL"
echo "▶ E2E cycle in slot $E2E_SLOT ($E2E_FRONTEND_URL)"
e2e_live_note "$LIVE" "▶ E2E cycle in slot $E2E_SLOT ($E2E_FRONTEND_URL)"

# Tear down only what this cycle booted. e2e-up writes .e2e/booted just
# before it starts Supabase, so a boot refused at preflight (a port held by
# someone else's server, say) never makes this cycle stop a project — and drop
# a database — that isn't its own.
rm -f "$E2E_DIR/booted"

if [ "$MODE" = "hold" ]; then
  # A hold has no terminal and must answer --stop at any point, booting
  # included. Bash runs a trap only between commands, so each step runs in the
  # background in its own group and the hold WAITS on it: `wait` returns as
  # soon as the TERM arrives, and teardown signals the whole step.
  # Children never inherit the lock fds (8, 9): only this process may hold
  # them, so a hold killed outright (SIGKILL, OOM) frees its slot and its
  # checkout at once, and the next cycle or --stop can recover its stack.
  step() { "${DETACH[@]}" "$@" 8>&- 9>&- & CHILD=$!; wait "$CHILD"; local rc=$?; CHILD=""; return $rc; }
  step "$REPO_ROOT/scripts/e2e-up.sh" || exit 3
  echo "$$" >"$E2E_DIR/ready"
  # Stay up. Short sleeps rather than one long child: nothing outlives a
  # killed hold by more than a few seconds, and a TERM interrupts the wait.
  while :; do
    sleep 5 8>&- 9>&- &
    wait $!
  done
fi

# A run is the user's: the command keeps the terminal (stdin, Ctrl-C reaches
# its whole tree), and teardown follows when it ends either way. Like a
# hold's steps it never inherits the lock fds, so a child that outlives the
# cycle (an orphaned oracle, say) cannot keep the slot or the checkout taken.
#
# With a live view, e2e-up's output also goes to its copy of the run, through
# a process substitution rather than a pipe: the cycle never waits on the tee
# (a server the boot started could hold its end open), the exit code is
# e2e-up's own, and `tee -i` lets e2e-up's own Ctrl-C handling be logged.
# The command itself is never piped: Playwright's terminal output stays as is.
if [ -n "$LIVE" ]; then
  "$REPO_ROOT/scripts/e2e-up.sh" 8>&- 9>&- > >(exec tee -ia "$LIVE/run.log" 8>&- 9>&-) 2>&1
  up=$?
  e2e_live_drain $!
  [ "$up" -eq 0 ] || exit 3
  if [ "$DEFAULT_COMMAND" != "1" ]; then
    command_line="$*"
    [ "${#command_line}" -gt 160 ] && command_line="${command_line:0:157}…"
    e2e_live_note "$LIVE" "▶ Running: $command_line"
  fi
else
  "$REPO_ROOT/scripts/e2e-up.sh" 8>&- 9>&- || exit 3
fi
"$@" 8>&- 9>&-
exit $?
