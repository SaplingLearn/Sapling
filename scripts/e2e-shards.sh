#!/usr/bin/env bash
#
# `make e2e SHARDS=N`: the whole browser suite, split across N E2E slots that
# run at the same time. One merged Playwright report, one exit code.
#
#   make e2e SHARDS=3                              # the usual way in: shows what it will take, then asks
#   make e2e SHARDS=5 YES=1                        # no question (an agent, a script)
#   scripts/e2e-shards.sh 3 [--yes]                # the same two
#   scripts/e2e-shards.sh 2 -- e2e/quiz*.spec.ts   # a subset, sharded
#   scripts/e2e-shards.sh --recover                # stop stacks a killed run left (make e2e-down does this)
#   scripts/e2e-shards.sh --record-timings         # rewrite the timings the split uses, from the last run's report
#
# Why slots and not Playwright workers: every test's `resetDb` fixture
# truncates and reseeds its database, so two workers on one stack would wipe
# each other's data. A slot is a whole stack with its own database
# (scripts/lib/e2e-slot.sh), so each shard runs alone in a slot of its own: an
# ordinary cycle (scripts/e2e-cycle.sh) whose command is `playwright test` on
# that shard's spec files and then the oracles against that slot.
#
# What this script adds around those cycles:
#   • it holds this checkout's .e2e/cycle.lock (one run per checkout, sharded
#     or not) and claims the slots itself, BEFORE it starts anything: the
#     shard count has to be known up front, so with fewer free slots than
#     asked for it runs fewer shards. It never waits for a slot another run
#     holds unless none at all is free, and there is no slot 0 to take.
#   • the split. Spec files are dealt out by how long each took last time
#     (frontend/e2e/shard-timings.json, scripts/lib/e2e-shard-plan.mjs), not
#     by Playwright's `--shard`, which counts tests and left one shard of
#     three running half as long again as the others.
#   • it says what the run will take before it starts: slots, memory (about
#     2 GB a slot at the peak) and time. A person is asked to confirm; with
#     nobody to ask it needs --yes, and then refuses a run the machine has
#     not the memory for.
#   • ONE frontend build. `npm run build:test` bakes a slot's backend and
#     Supabase origins in and always writes frontend/.next, so it is built
#     once, with placeholder origins, while the slots boot; each shard serves
#     a copy with its own origins written in (scripts/e2e-up.sh,
#     scripts/lib/e2e-relocate-build.mjs).
#   • each cycle gets a directory of its own, .e2e/shards/shard-<i>/ (PIDs,
#     logs, manifest, test-results, its `run.log`), where a lone cycle uses
#     .e2e/ itself.
#   • the shards' blob reports are merged into frontend/playwright-report.
#   • ONE live view for the whole run (scripts/e2e-live/, via
#     scripts/lib/e2e-live.sh): once the run is confirmed it prints
#     "▶ Live view: http://127.0.0.1:319x/" (and opens it when stdout is a
#     terminal) — a card per shard with its phase, current test and a frame
#     of its browser, failures with where they happened and their
#     screenshot, the lines that matter from every run.log, and backend
#     errors tagged with the test running at the time. Each shard's cycle
#     writes its reporter events and frames to shard-<i>/live/ (E2E_LIVE_DIR)
#     and starts no server of its own; the plan goes to plan.tsv and the
#     run's exit code to `exit`, both in .e2e/shards/. E2E_LIVE=0 turns it
#     off, E2E_LIVE_OPEN=0/1 never/always opens the browser,
#     E2E_LIVE_FRAMES=0 drops the frames; it can never fail or hold up a run.
#
# Exit code: 0 when every shard's suite and oracles passed; 1 when any failed;
# 2 when it did not start (bad arguments, not confirmed, not enough memory);
# 3 when a shard's stack never came up; 130 when interrupted. Ctrl-C (or TERM)
# stops every shard and waits for each cycle's own teardown, so no slot stays
# booted. A run killed outright (SIGKILL, OOM) cannot do that: its cycles go on
# to finish and tear down on their own, and whatever a killed cycle leaves is
# stopped by the next sharded run or by `make e2e-down`.
#
# LOCAL ONLY, like every cycle. Slots and their ports: scripts/lib/e2e-slot.sh.
set -uo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT" || exit 1
source "$REPO_ROOT/scripts/lib/e2e-slot.sh"
source "$REPO_ROOT/scripts/lib/local-common.sh"
source "$REPO_ROOT/scripts/lib/e2e-live.sh"
E2E_DIR="$REPO_ROOT/.e2e"
RUN_DIR="$E2E_DIR/shards"
RUN_DIR_SHOWN=".e2e/shards"
CHECKOUT_LOCK="$E2E_DIR/cycle.lock"
SELF="$REPO_ROOT/scripts/e2e-shards.sh"
mkdir -p "$E2E_LOCK_DIR" "$E2E_DIR"

# Children in their own session and process group where setsid exists, so one
# group signal reaches a whole cycle (its boot, its Playwright, its oracles).
# Same reasoning as scripts/e2e-cycle.sh; Git Bash has no setsid.
DETACH=()
command -v setsid >/dev/null 2>&1 && DETACH=(setsid)

MODE=run
WANT=""
case "${1:-}" in
  --recover) MODE=recover; shift ;;
  --record-timings) MODE=record; shift ;;
  -h|--help|"") sed -n '2,64p' "$SELF"; exit 0 ;;
  *) WANT="$1"; shift ;;
esac
YES=0
case "${1:-}" in
  -y|--yes) YES=1; shift ;;
esac
[ "${1:-}" = "--" ] && shift
PLAYWRIGHT_ARGS=("$@")
MEMINFO="${E2E_MEMINFO:-/proc/meminfo}"
# About what one slot adds at its peak: Supabase's containers 1.1 GB, the
# browser and Playwright 0.6, the backend and the frontend 0.2 each (measured
# 2026-12-10: three shards added 6.1 GB).
GB_PER_SLOT=2
TIMINGS="$REPO_ROOT/frontend/e2e/shard-timings.json"

span() { # seconds → 3m07s
  printf '%dm%02ds' $(( $1 / 60 )) $(( $1 % 60 ))
}

# The split is only as good as the timings it reads. They are a tracked file,
# so a run never rewrites them by itself: this does, from the last run's
# merged report (a whole-suite run, or the files a subset run covered).
if [ "$MODE" = "record" ]; then
  [ -f "$RUN_DIR/report.json" ] \
    || { echo "✗ no merged report at $RUN_DIR_SHOWN/report.json — run the suite first: make e2e SHARDS=N"; exit 1; }
  exec node "$REPO_ROOT/scripts/lib/e2e-shard-plan.mjs" record "$RUN_DIR/report.json" "$TIMINGS" "$REPO_ROOT/frontend/e2e"
fi

if [ "$MODE" = "run" ]; then
  case "$WANT" in
    *[!0-9]*) echo "✗ SHARDS must be a number of shards (1..$E2E_SLOTS_MAX), got '$WANT'"; exit 2 ;;
  esac
  if [ "$WANT" -lt 1 ] || [ "$WANT" -gt "$E2E_SLOTS_MAX" ]; then
    echo "✗ SHARDS must be 1..$E2E_SLOTS_MAX (one shard per E2E slot), got '$WANT'"
    exit 2
  fi
  if [ "${E2E_PROFILE:-e2e}" != "e2e" ] || [ "${E2E_FRONTEND:-test}" != "test" ]; then
    echo "✗ a sharded run is the test lane only: not E2E_PROFILE=${E2E_PROFILE:-e2e} or E2E_FRONTEND=${E2E_FRONTEND:-test}"
    exit 2
  fi
fi

exec 8>"$CHECKOUT_LOCK"
if ! e2e_lock_take 8 "$CHECKOUT_LOCK"; then
  echo "✗ an E2E cycle is already running in this checkout ($REPO_ROOT)."
  echo "  One run per checkout — wait for it, stop a held stack (make e2e-down), or use another worktree."
  exit 3
fi

# ── stacks a killed run left behind ─────────────────────────────────────────
# A shard's cycle that died without its teardown leaves its `booted` marker,
# naming its slot, and its servers and containers running. Stop each the way
# its cycle would have, under the slot's lock.
recover_orphans() {
  local marker dir slot lock fd rc=0
  for marker in "$RUN_DIR"/shard-*/booted; do
    [ -f "$marker" ] || continue
    dir="$(dirname "$marker")"
    slot="$(tr -d '[:space:]' <"$marker")"
    case "$slot" in
      ''|*[!0-9]*) echo "✗ $marker does not name a slot — inspect it by hand"; rc=1; continue ;;
    esac
    lock="$(e2e_slot_lock_file "$slot")"
    exec {fd}>"$lock"
    if ! e2e_lock_take "$fd" "$lock"; then
      exec {fd}>&-
      echo "✗ an earlier sharded run left a stack in slot $slot, and another run holds slot $slot now —"
      echo "  not touching it. Once that run ends: make e2e-down"
      rc=1
      continue
    fi
    echo "▶ An earlier sharded run died without its teardown — stopping the stack it left in slot $slot…"
    ( export E2E_SLOT="$slot" E2E_SLOT_LOCKED=1 E2E_STATE_DIR="$dir"; "$REPO_ROOT/scripts/e2e-down.sh" ) || rc=1
    e2e_lock_drop "$fd" "$lock"
    exec {fd}>&-
  done
  return $rc
}

if [ "$MODE" = "recover" ]; then
  recover_orphans
  rc=$?
  e2e_lock_drop 8 "$CHECKOUT_LOCK"
  exit $rc
fi

if [ -f "$E2E_DIR/booted" ]; then
  echo "✗ a cycle that died left a stack in this checkout — stop it first: make e2e-down"
  e2e_lock_drop 8 "$CHECKOUT_LOCK"
  exit 3
fi
recover_orphans || { e2e_lock_drop 8 "$CHECKOUT_LOCK"; exit 3; }

command -v node >/dev/null 2>&1 && [ -d frontend/node_modules ] \
  || { echo "✗ frontend/node_modules not found. Install first: cd frontend && npm ci"; e2e_lock_drop 8 "$CHECKOUT_LOCK"; exit 1; }

# ── what there is to run ────────────────────────────────────────────────────
# Asked of Playwright itself, with the caller's own filters, so the plan holds
# exactly the files a plain run would have run. No stack is needed to list.
rm -rf "$RUN_DIR"
mkdir -p "$RUN_DIR"
if ! ( cd frontend && npx playwright test --list --reporter=json "${PLAYWRIGHT_ARGS[@]}" ) \
     >"$RUN_DIR/list.json" 2>"$RUN_DIR/list.err"; then
  echo "✗ Playwright could not list the tests to run:"
  { cat "$RUN_DIR/list.err"; grep -m5 '"message"' "$RUN_DIR/list.json"; } 2>/dev/null | head -n 20 | sed 's/^/    /'
  e2e_lock_drop 8 "$CHECKOUT_LOCK"
  exit 1
fi
FILES="$(node "$REPO_ROOT/scripts/lib/e2e-shard-plan.mjs" count "$RUN_DIR/list.json")" \
  || { e2e_lock_drop 8 "$CHECKOUT_LOCK"; exit 1; }
if [ "$FILES" -lt 1 ]; then
  echo "✗ no test matches — nothing to run"
  e2e_lock_drop 8 "$CHECKOUT_LOCK"
  exit 1
fi
# A spec file is never split across shards, so there is no use for more
# shards than files.
if [ "$FILES" -lt "$WANT" ]; then
  echo "  ! $FILES spec file(s) to run — $FILES shard(s), not $WANT"
  WANT="$FILES"
fi

# ── claim the slots ─────────────────────────────────────────────────────────
# Each lock is taken on an fd of its own and handed to that shard's cycle (as
# its fd 9, E2E_SLOT_LOCK_INHERITED=1), which gives it back in its teardown —
# so a slot frees as soon as its stack is down, not when the whole run ends.
SLOTS=()
SLOT_FDS=()
claim_slots() {
  local n fd file
  for n in $(seq 1 "$E2E_SLOTS_MAX"); do
    [ "${#SLOTS[@]}" -ge "$WANT" ] && break
    file="$(e2e_slot_lock_file "$n")"
    exec {fd}>"$file"
    if ! e2e_lock_take "$fd" "$file"; then
      exec {fd}>&-
      continue
    fi
    if e2e_slot_ports_busy "$n"; then
      echo "  ! slot $n is unlocked but its ports are in use (a stack left by a cycle that died?) — skipping it"
      e2e_lock_drop "$fd" "$file"
      exec {fd}>&-
      continue
    fi
    SLOTS+=("$n")
    SLOT_FDS+=("$fd")
  done
}

PIDS=()
BUILD_PID=""
INTERRUPTED=0
# A slot's lock is shared with its cycle once that has started, and dropping
# it here would free the slot under a cycle that is still running: leave it to
# the cycle. (Every exit below comes after the cycles have ended; this guards
# the ones that do not.)
release() {
  local i pid
  for i in "${!SLOTS[@]}"; do
    pid="${PIDS[$i]:-}"
    [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null && continue
    e2e_lock_drop "${SLOT_FDS[$i]}" "$(e2e_slot_lock_file "${SLOTS[$i]}")"
  done
  e2e_lock_drop 8 "$CHECKOUT_LOCK"
}
trap release EXIT

signal_tree() { # pid — TERM a child and everything it started
  kill -0 "$1" 2>/dev/null || return 0
  if [ ${#DETACH[@]} -gt 0 ]; then kill -TERM -- "-$1" 2>/dev/null; else kill -TERM "$1" 2>/dev/null; fi
}

# Signalled ONCE: a cycle's teardown ignores INT/TERM, but a second group
# signal would still cut short whatever its command was doing on the way out.
interrupt() {
  [ "$INTERRUPTED" = "1" ] && return 0
  INTERRUPTED=1
  echo
  echo "✗ interrupted — stopping every shard; each cycle tears its slot down (about a minute)…"
  local pid
  [ -n "$BUILD_PID" ] && signal_tree "$BUILD_PID"
  for pid in "${PIDS[@]}"; do signal_tree "$pid"; done
}
trap interrupt INT TERM

# `wait` returns early (>128) when a trapped signal arrives; the child is
# still running then, so wait again for its real exit code.
wait_for() { # pid
  local rc
  while :; do
    wait "$1"
    rc=$?
    if [ "$rc" -gt 128 ] && kill -0 "$1" 2>/dev/null; then continue; fi
    return "$rc"
  done
}

deadline=$(( $(date +%s) + ${E2E_SLOT_WAIT_S:-3600} ))
announced=0
while :; do
  claim_slots
  [ "${#SLOTS[@]}" -gt 0 ] && break
  [ "$INTERRUPTED" = "1" ] && exit 130
  if [ "$(date +%s)" -ge "$deadline" ]; then
    echo "✗ no E2E slot came free within ${E2E_SLOT_WAIT_S:-3600}s"
    exit 3
  fi
  if [ "$announced" = "0" ]; then
    echo "… every E2E slot is busy (1..$E2E_SLOTS_MAX); waiting for one to free up"
    announced=1
  fi
  sleep 5
done
TOTAL="${#SLOTS[@]}"
if [ "$TOTAL" -lt "$WANT" ]; then
  echo "  ! only $TOTAL of the $WANT slots asked for are free — running $TOTAL shard(s)"
fi

# ── the plan, and what it will take ─────────────────────────────────────────
mapfile -t PLAN < <(node "$REPO_ROOT/scripts/lib/e2e-shard-plan.mjs" plan "$TOTAL" "$TIMINGS" "$RUN_DIR/list.json" "$RUN_DIR")
[ "${#PLAN[@]}" = "$TOTAL" ] || { echo "✗ could not plan the shards"; exit 1; }
PLANNED=()
slowest=0
echo "▶ Sharded E2E run: $TOTAL shard(s) in slot(s) ${SLOTS[*]}"
for i in "${!SLOTS[@]}"; do
  read -r plan_files plan_tests plan_seconds <<<"${PLAN[$i]}"
  PLANNED+=("$plan_seconds")
  [ "$plan_seconds" -gt "$slowest" ] && slowest="$plan_seconds"
  slot="${SLOTS[$i]}"
  echo "    shard $((i + 1))/$TOTAL  slot $slot (frontend :$((3100 + slot)), backend :$((5100 + slot)))  $plan_files files, $plan_tests tests, about $(span "$plan_seconds")"
  # The live view's copy of the plan: shard, of, slot, files, tests, seconds.
  printf '%s\t%s\t%s\t%s\t%s\t%s\n' "$((i + 1))" "$TOTAL" "$slot" "$plan_files" "$plan_tests" "$plan_seconds" >>"$RUN_DIR/plan.tsv"
done
need_gb=$((TOTAL * GB_PER_SLOT))
avail_gb=""
[ -r "$MEMINFO" ] && avail_gb="$(awk '/^MemAvailable:/ { printf "%d", $2 / 1048576 }' "$MEMINFO")"
echo "    memory  about $need_gb GB at the peak ($GB_PER_SLOT GB a slot)${avail_gb:+; $avail_gb GB available now}"
echo "    time    about $(span $((slowest + 60))): the slowest shard, plus about a minute to boot and tear down"
echo "    each slot is its own Supabase stack, backend and frontend; the dev app's :3000/:5000 are not touched"
short=0
if [ -n "$avail_gb" ] && [ "$avail_gb" -lt "$need_gb" ]; then
  short=1
  echo "    ⚠ that is more memory than is available: tests that pass alone would time out, or the machine would run out"
fi

# Each slot is a whole stack, so a person is told what the run takes and asked;
# without a terminal there is nobody to ask, and the caller says --yes itself.
if [ "$YES" = "1" ]; then
  if [ "$short" = "1" ]; then
    echo "✗ not started: $TOTAL shards need about $need_gb GB and $avail_gb GB is available. Ask for fewer SHARDS."
    exit 2
  fi
elif [ -t 0 ]; then
  answer=""
  read -r -t 300 -p "  Start it? [y/N] " answer || echo
  [ "$INTERRUPTED" = "1" ] && exit 130
  case "$answer" in
    y|Y|yes|YES) ;;
    *) echo "  not started."; exit 2 ;;
  esac
else
  echo "✗ not started: there is no terminal to ask at. Once you have read the above, run it with YES=1"
  echo "  (make e2e SHARDS=$TOTAL YES=1) or scripts/e2e-shards.sh $TOTAL --yes."
  exit 2
fi

STARTED="$(date +%s)"
export_e2e_seed_python
set_npm_script_shell
e2e_template_origins || exit 1
echo "▶ Starting (logs: $RUN_DIR_SHOWN/shard-<i>/run.log)"

# ── the one frontend build ──────────────────────────────────────────────────
# Started first and left to run while the slots boot Supabase, migrate and
# seed; every shard's e2e-up.sh waits for build.status before it copies.
echo "▶ Building the test-profile frontend once (log: $RUN_DIR_SHOWN/frontend-build.log)…"
# No lock fd reaches a child that is not the cycle owning it.
close_lock_fds() { # [keep]
  local other
  for other in "${SLOT_FDS[@]}"; do
    [ "$other" = "${1:-}" ] || eval "exec $other>&-"
  done
  exec 8>&-
}
(
  close_lock_fds
  unset E2E_NEXT_DIST_DIR
  export E2E_BACKEND_URL="$E2E_TEMPLATE_BACKEND_URL" NEXT_PUBLIC_SUPABASE_URL="$E2E_TEMPLATE_SUPABASE_URL"
  cd frontend || exit 1
  exec "${DETACH[@]}" npm run build:test
) >"$RUN_DIR/frontend-build.log" 2>&1 </dev/null &
BUILD_PID=$!

# ── the live view ───────────────────────────────────────────────────────────
# One server for the whole run, watching this process (see the header); it
# gets none of the lock fds. Each shard's cycle only writes its live/ files.
LIVE=0
if e2e_live_on; then
  LIVE=1
  ( close_lock_fds; e2e_live_start shards "$RUN_DIR" "$$" "$REPO_ROOT" )
fi
# The run's exit code, for the live view, then the exit itself.
finish() { # code
  [ "$LIVE" = "1" ] && echo "$1" >"$RUN_DIR/exit"
  exit "$1"
}

# ── one cycle per shard ─────────────────────────────────────────────────────
# What each cycle runs once its stack is up: its own files of the suite (the
# plan's tests.txt; the caller's filters still apply on top), then the oracles
# against its own slot. The times and the two exit codes are left in
# the shard's directory for the summary.
# The live view's reporter rides along (inert without E2E_LIVE_DIR); a path
# in --reporter's list is resolved from frontend/.
SHARD_COMMAND='
echo "▶ Running the tests…"
date +%s >"$E2E_STATE_DIR/tests.start"
cd frontend || exit 1
npx playwright test --test-list "$E2E_STATE_DIR/tests.txt" --reporter=list,blob,./e2e/support/live-reporter.ts --output="$E2E_STATE_DIR/test-results" "$@"
pw=$?
date +%s >"$E2E_STATE_DIR/tests.end"
echo "▶ Running the oracles…"
cd ../backend || exit 1
"${E2E_SEED_PYTHON:-venv/bin/python}" -m e2e_oracles --log "$E2E_STATE_DIR/backend.log"
or=$?
date +%s >"$E2E_STATE_DIR/oracles.end"
echo "$pw $or" >"$E2E_STATE_DIR/result"
[ "$pw" -ne 0 ] && exit "$pw"
exit "$or"
'

for i in "${!SLOTS[@]}"; do
  shard=$((i + 1))
  slot="${SLOTS[$i]}"
  fd="${SLOT_FDS[$i]}"
  dir="$RUN_DIR/shard-$shard"
  mkdir -p "$dir"
  (
    # This cycle gets its own slot's lock, as fd 9, and no other.
    close_lock_fds "$fd"
    exec 9>&"$fd"
    eval "exec $fd>&-"
    unset E2E_SLOT
    export E2E_SHARD="$shard/$TOTAL" E2E_STATE_DIR="$dir" E2E_SHARDS_DIR="$RUN_DIR" E2E_SLOT_LOCK_INHERITED=1
    export PLAYWRIGHT_BLOB_OUTPUT_DIR="$dir/blob-report" PLAYWRIGHT_BLOB_OUTPUT_NAME="report-shard-$shard.zip"
    if [ "$LIVE" = "1" ]; then
      mkdir -p "$dir/live"
      export E2E_LIVE_DIR="$dir/live"
    else
      unset E2E_LIVE_DIR
    fi
    exec "${DETACH[@]}" "$REPO_ROOT/scripts/e2e-cycle.sh" --slot "$slot" -- \
      bash -c "$SHARD_COMMAND" e2e-shard "${PLAYWRIGHT_ARGS[@]}"
  ) >"$dir/run.log" 2>&1 </dev/null &
  PIDS+=("$!")
done

wait_for "$BUILD_PID"
build_rc=$?
BUILD_PID=""
BUILD_S=$(( $(date +%s) - STARTED ))
echo "$build_rc" >"$RUN_DIR/build.status.tmp" && mv "$RUN_DIR/build.status.tmp" "$RUN_DIR/build.status"
if [ "$build_rc" = "0" ]; then
  echo "  ✓ frontend built in ${BUILD_S}s — shards start as their slots come up"
elif [ "$INTERRUPTED" = "0" ]; then
  echo "✗ frontend build failed — no shard can start:"
  tail -n 20 "$RUN_DIR/frontend-build.log" | sed 's/^/    /'
fi

RCS=()
for i in "${!PIDS[@]}"; do
  wait_for "${PIDS[$i]}"
  RCS+=("$?")
  echo "  shard $((i + 1))/$TOTAL finished (exit ${RCS[$i]})"
done
ENDED="$(date +%s)"

# ── summary ─────────────────────────────────────────────────────────────────
stamp() { # file → its epoch seconds, or empty
  cat "$1" 2>/dev/null | tr -d '[:space:]'
}

echo
echo "── make e2e SHARDS=$TOTAL ─────────────────────────────────────────────"
exit_code=0
stale=0
for i in "${!SLOTS[@]}"; do
  shard=$((i + 1))
  dir="$RUN_DIR/shard-$shard"
  rc="${RCS[$i]}"
  verdict="passed"
  if [ -f "$dir/result" ]; then
    read -r pw or <"$dir/result"
    [ "$pw" != "0" ] && verdict="FAILED — Playwright exit $pw"
    if [ "$or" != "0" ]; then
      [ "$verdict" = "passed" ] && verdict="FAILED —" || verdict="$verdict,"
      verdict="$verdict oracles exit $or"
    fi
  elif [ "$rc" = "3" ]; then
    verdict="FAILED — its stack never came up"
  elif [ "$rc" != "0" ]; then
    verdict="FAILED — stopped before its suite finished (exit $rc)"
  fi
  [ "$rc" != "0" ] && [ "$exit_code" != "3" ] && exit_code=1
  [ "$rc" = "3" ] && exit_code=3
  times=""
  t0="$(stamp "$dir/tests.start")"; t1="$(stamp "$dir/tests.end")"; t2="$(stamp "$dir/oracles.end")"
  [ -n "$t0" ] && times="boot $(span $((t0 - STARTED)))"
  if [ -n "$t0" ] && [ -n "$t1" ]; then
    times="$times · tests $(span $((t1 - t0))) (planned $(span "${PLANNED[$i]}"))"
    # Half as long again as planned, and by more than a minute: the timings
    # no longer describe the suite.
    [ $((t1 - t0)) -gt $(( PLANNED[i] * 3 / 2 + 60 )) ] && stale=1
  fi
  [ -n "$t1" ] && [ -n "$t2" ] && times="$times · oracles $(span $((t2 - t1)))"
  echo "  shard $shard/$TOTAL  slot ${SLOTS[$i]}  $verdict"
  echo "      ${times:+$times · }log $RUN_DIR_SHOWN/shard-$shard/run.log"
done

# One report from every shard's blob. A missing report never turns a failed
# run green or a green run red: the exit code is the shards'.
mkdir -p "$RUN_DIR/blob-report"
cp "$RUN_DIR"/shard-*/blob-report/*.zip "$RUN_DIR/blob-report/" 2>/dev/null
if [ "$INTERRUPTED" = "1" ]; then
  echo "  interrupted — no merged report"
elif compgen -G "$RUN_DIR/blob-report/*.zip" >/dev/null; then
  if ( cd frontend && PLAYWRIGHT_HTML_OPEN=never PLAYWRIGHT_HTML_OUTPUT_DIR="$REPO_ROOT/frontend/playwright-report" \
         PLAYWRIGHT_JSON_OUTPUT_FILE="$RUN_DIR/report.json" \
         npx playwright merge-reports --reporter=html,json "$RUN_DIR/blob-report" ) >"$RUN_DIR/merge.log" 2>&1; then
    node "$REPO_ROOT/scripts/lib/e2e-shard-summary.mjs" "$RUN_DIR/report.json"
    echo "  Report: frontend/playwright-report (cd frontend && npx playwright show-report)"
  else
    echo "  ⚠ could not merge the shards' reports — see $RUN_DIR_SHOWN/merge.log; each shard's own results are in its run.log"
  fi
else
  echo "  ⚠ no shard wrote a Playwright report — see each shard's run.log"
fi
[ "$stale" = "1" ] && [ "$INTERRUPTED" = "0" ] \
  && echo "  ! a shard ran far longer than planned — refresh the split's timings: scripts/e2e-shards.sh --record-timings"
echo "  Wall clock: $(span $((ENDED - STARTED))) (frontend build ${BUILD_S}s, alongside the slots' boot)"

[ "$INTERRUPTED" = "1" ] && finish 130
finish "$exit_code"
