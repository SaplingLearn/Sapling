#!/usr/bin/env bash
#
# One-command LOCAL E2E stack boot (#384).
#
#   make e2e-up          # a held cycle runs this (scripts/e2e-cycle.sh --background)
#   make e2e-down        # tear down — the cycle runs scripts/e2e-down.sh
#
# Sequence: supabase start → db.migrate → ensure Storage buckets →
# NOTIFY pgrst 'reload schema' → PostgREST poll → seed (demo + rich) →
# uvicorn backend → test-profile Next production build
# (`npm run build:test && npm run start:test`, #380) →
# health-check all four services (Postgres, PostgREST, backend, frontend).
#
# The stack boots in an E2E SLOT (scripts/lib/e2e-slot.sh): E2E_SLOT=N (1..5,
# chosen by the cycle that runs this) gets frontend :310N,
# backend :510N and its own Supabase project on ports shifted by +100·N, with a
# throwaway database. Slots never touch :3000/:5000/:54321 — those are the dev
# app's (Google sign-in can only land on :5000). This runs only inside
# scripts/e2e-cycle.sh, which claims the slot and this checkout for the
# stack's whole life.
#
# Idempotent — re-running restarts the app servers and re-applies the
# skip-if-done migrations/seeds. LOCAL ONLY — never touches staging/prod.
#
# First-time setup on a new machine (same as scripts/local-up.sh):
#   cp backend/.env.local.example backend/.env       # then fill in GEMINI_API_KEY (+ ANTHROPIC_API_KEY for real-model mode)
#   python -m venv backend/venv && backend/venv/bin/pip install -r backend/requirements.txt
#   cd frontend && npm ci
#
# Rootless Podman is the documented runtime; Docker also works — the runtime is
# auto-detected in scripts/lib/local-common.sh ($CONTAINER_CMD overrides).
#
# The servers run detached (setsid, so each PID is its process-group leader);
# PIDs and logs live in .e2e/ at the repo root. E2E harnesses sign in via
# POST /api/auth/test-login (#381) with the seeded rich-* users.
set -uo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT" || exit 1

# The slot decides every port, the Supabase project, DB_CONTAINER and
# LOCAL_DB_URL (scripts/lib/e2e-slot.sh). The slot's Supabase ports are READ
# from supabase/config.toml rather than written down again (#594), and a
# generated slot config that disagrees with them is refused instead of booting
# a stack nothing can reach. Windows reserves whole bands of the ephemeral
# range for WinNAT/Hyper-V (on this project's dev box TCP 54288-54788);
# E2E_SUPABASE_PORT_SHIFT moves every slot's Supabase ports past such a band.
source "$REPO_ROOT/scripts/lib/e2e-slot.sh"
resolve_e2e_slot "$REPO_ROOT" || exit 1
mapfile -t SUPABASE_ARGS < <(e2e_supabase_args)

# Shared migrate → ensure buckets → reload PostgREST → seed sequence (#10),
# plus $CONTAINER_CMD (podman/docker) detection, $VENV_PY resolution and
# set_docker_host_for_podman.
source "$REPO_ROOT/scripts/lib/local-common.sh"

# Point the Supabase CLI at the rootless podman socket when there is one.
# Moved below the source (and guarded on the socket existing) because the old
# inline form exported the Linux socket path on any machine with the podman
# binary — including Windows, where podman lives in a VM, the socket path does
# not exist, and every supabase command then failed with "Cannot connect to the
# Docker daemon". A pre-set DOCKER_HOST still always wins.
set_docker_host_for_podman

# setsid makes each server its own process-group leader, so e2e-down.sh can
# signal the whole tree with one group kill. Git Bash on Windows has no setsid;
# there the servers are plain background jobs and teardown falls back to a
# taskkill /T process-tree walk (see e2e-down.sh) to reach the same children.
if command -v setsid >/dev/null 2>&1; then
  DETACH="setsid"
else
  DETACH=""
  echo "  ℹ setsid not found (Git Bash?) — servers start as plain background jobs; e2e-down falls back to a process-tree kill"
fi

# Two more Git Bash adjustments, both no-ops elsewhere (local-common.sh):
#   • npm runs package.json scripts through this bash instead of cmd.exe
#     (#532 blocker 2);
#   • the harness and the oracles need the venv interpreter in a form node can
#     spawn, and in the Windows venv layout (#532 blocker 3). Set BEFORE
#     write_e2e_slot_manifest, which copies it into .e2e/env.sh.
set_npm_script_shell
export_e2e_seed_python

# .e2e/, or a shard's own directory (scripts/e2e-shards.sh; see e2e-cycle.sh).
# $E2E_DIR_SHOWN is the same directory as the messages below name it.
E2E_DIR="${E2E_STATE_DIR:-$REPO_ROOT/.e2e}"
E2E_DIR_SHOWN="${E2E_DIR#"$REPO_ROOT"/}"

# Poll a URL until it returns HTTP 200 (same curl style as local-common.sh),
# failing the boot if it never comes up — with a log tail when the caller has
# a logfile to tail (the app servers do; the PostgREST check passes "").
wait_for_http() { # name url attempts logfile [extra curl args…]
  local name="$1" url="$2" attempts="$3" logfile="$4" code=000
  shift 4
  for _ in $(seq 1 "$attempts"); do
    code="$(curl -s -o /dev/null -w '%{http_code}' "$@" "$url")"
    [ "$code" = "200" ] && { echo "  ✓ $name"; return 0; }
    sleep 1
  done
  echo "✗ $name did not become healthy (last HTTP $code from $url)"
  if [ -n "$logfile" ] && [ -f "$logfile" ]; then
    echo "  last lines of $logfile:"
    tail -n 20 "$logfile" | sed 's/^/    /'
  fi
  exit 1
}

# ── SESSION_SECRET preflight (#425) ─────────────────────────────────────────
# All four health checks are unauthenticated, so a backend/frontend
# SESSION_SECRET drift yields a "healthy" stack where every
# POST /api/auth/test-login session then fails signature verification in the
# frontend session route (frontend/src/app/api/auth/session/route.ts).
# Resolve the value each side will ACTUALLY use and fail fast on
# mismatch/empty. Only sha256 fingerprints are printed — never the secrets.

secret_fingerprint() { # value → first 8 hex chars of sha256, or "(empty)"
  [ -n "$1" ] || { echo "(empty)"; return; }
  printf '%s' "$1" | sha256sum | cut -c1-8
}

resolve_backend_session_secret() { # env_file → BACKEND_SECRET, BACKEND_SECRET_SRC
  # Mirrors backend/config.py: load_dotenv() never overrides existing env, so
  # an exported SESSION_SECRET beats the backend/.env line.
  local env_file="$1" val
  if [ -n "${SESSION_SECRET:-}" ]; then
    BACKEND_SECRET="$SESSION_SECRET"
    BACKEND_SECRET_SRC="exported SESSION_SECRET env (overrides $env_file)"
    return 0
  fi
  # python-dotenv accepts an optional `export ` prefix and we may be handed a
  # CRLF-edited .env — accept both, strip any trailing CR (PR #467 review).
  val="$(grep -E '^(export[[:space:]]+)?SESSION_SECRET=' "$env_file" 2>/dev/null | head -n1 | sed -E 's/^export[[:space:]]+//' | cut -d= -f2- | tr -d '\r')"
  # python-dotenv strips one layer of matching quotes; mirror that.
  case "$val" in
    \"*\") val="${val#\"}"; val="${val%\"}" ;;
    \'*\') val="${val#\'}"; val="${val%\'}" ;;
  esac
  BACKEND_SECRET="$val"
  BACKEND_SECRET_SRC="$env_file SESSION_SECRET="
}

resolve_frontend_session_secret() { # package_json → FRONTEND_SECRET, FRONTEND_SECRET_SRC
  # start:test bakes SESSION_SECRET in as a command-prefix assignment (#380),
  # which beats any inherited env — that literal is what `next start` sees.
  local package_json="$1" line
  line="$(grep -E '"start:test"[[:space:]]*:' "$package_json" 2>/dev/null | head -n1)"
  case "$line" in
    *SESSION_SECRET=*)
      FRONTEND_SECRET="$(printf '%s' "$line" | sed -E 's/.*SESSION_SECRET=([^ "]*).*/\1/')"
      FRONTEND_SECRET_SRC="$package_json \"start:test\" SESSION_SECRET="
      ;;
    *)
      FRONTEND_SECRET="${SESSION_SECRET:-}"
      FRONTEND_SECRET_SRC="inherited env (no SESSION_SECRET= in $package_json \"start:test\")"
      ;;
  esac
}

check_session_secrets() { # env_file package_json → 0 match, 1 empty/mismatch (message printed)
  resolve_backend_session_secret "$1"
  resolve_frontend_session_secret "$2"
  local why
  if [ -z "$BACKEND_SECRET" ] || [ -z "$FRONTEND_SECRET" ]; then
    why="empty on at least one side"
  elif [ "$BACKEND_SECRET" != "$FRONTEND_SECRET" ]; then
    why="mismatch"
  else
    return 0
  fi
  echo "✗ SESSION_SECRET $why — the stack would pass every health check (they're unauthenticated) while all test-login sessions silently fail signature verification (#425):"
  echo "    backend  ← $BACKEND_SECRET_SRC  (sha256 $(secret_fingerprint "$BACKEND_SECRET"))"
  echo "    frontend ← $FRONTEND_SECRET_SRC  (sha256 $(secret_fingerprint "$FRONTEND_SECRET"))"
  echo "  Fix: make both sides identical — SESSION_SECRET in backend/.env and the SESSION_SECRET=… baked into frontend/package.json's \"start:test\"."
  return 1
}

# ── Preflight ────────────────────────────────────────────────────────────────
# Fail fast with the exact fix before touching anything, so a clean machine
# gets one actionable message instead of a half-up stack.
echo "▶ Preflight…"
command -v supabase >/dev/null 2>&1 \
  || { echo "✗ supabase CLI not found. Install it first (Arch: paru -S supabase-bin) — see docs/local-supabase.md"; exit 1; }
[ -f backend/.env ] \
  || { echo "✗ backend/.env not found. Create it first: cp backend/.env.local.example backend/.env  (then fill in GEMINI_API_KEY (+ ANTHROPIC_API_KEY for real-model mode))"; exit 1; }
# $VENV_PY is resolved in local-common.sh and accepts both the POSIX
# (venv/bin/python) and Windows (venv/Scripts/python.exe) venv layouts.
[ -n "${VENV_PY:-}" ] \
  || { echo "✗ backend/venv not found. Create it first: python -m venv backend/venv && backend/venv/bin/pip install -r backend/requirements.txt"; exit 1; }
[ -d frontend/node_modules ] \
  || { echo "✗ frontend/node_modules not found. Install first: cd frontend && npm ci"; exit 1; }
# A step of scripts/e2e-cycle.sh, which claims the slot and this checkout
# for the stack's whole life and passes E2E_SLOT_LOCKED=1. Booting outside a
# cycle would leave a stack nothing owns. `make e2e-up` starts a held cycle.
if [ "${E2E_SLOT_LOCKED:-0}" != "1" ]; then
  echo "✗ e2e-up.sh is a step of an E2E cycle. Hold a stack with \`make e2e-up\`"
  echo "  (scripts/e2e-cycle.sh --background), or run one with \`make e2e\` / scripts/e2e-cycle.sh -- <command>."
  exit 1
fi
# Same class of baked-in constant: the frontend's SESSION_SECRET lives in
# package.json's start:test, the backend's in backend/.env — verify they agree
# up front, because no health check would ever notice the drift (#425).
check_session_secrets backend/.env frontend/package.json || exit 1
# The E2E sign-in seam POST /api/auth/test-login (#381) only exists when
# APP_ENV is exactly local or test — warn, the stack still boots without it.
grep -qE '^APP_ENV=(local|test)$' backend/.env \
  || echo "  ⚠ backend/.env APP_ENV is not local/test — /api/auth/test-login will 404 for E2E harnesses"
# The stack's profile: `e2e` (default) is the test lane; `sec` is the security
# range (docs/security/sec-range.md), sourced here so its exports precede the
# model-mode reads below.
E2E_PROFILE="${E2E_PROFILE:-e2e}"
case "$E2E_PROFILE" in
  e2e) ;;
  sec) source "$REPO_ROOT/scripts/sec-range/profile.sh" ;;
  *) echo "✗ E2E_PROFILE must be e2e or sec, got '$E2E_PROFILE'"; exit 1 ;;
esac
# Every request runs as the student (db/scope.py, Trov #199): the backend
# mints each student's PostgREST JWT with SUPABASE_JWT_SIGNING_KEY and sends
# SUPABASE_ANON_KEY beside it (the study-room Realtime token is signed with
# the same key). Without them every signed-in request answers 503. Every
# stack this script boots runs the Supabase CLI's default JWT secret and anon
# key, which backend/.env.local.example carries, so when neither the shell
# nor backend/.env sets one, export the demo value — the same way the slot
# setup exports its URLs (an exported variable beats backend/.env, since
# python-dotenv never overrides one). They are the public CLI demo values,
# never a real project's.
for DEMO_VAR in SUPABASE_JWT_SIGNING_KEY SUPABASE_ANON_KEY; do
  if [ -z "${!DEMO_VAR:-}" ] && ! grep -qE "^${DEMO_VAR}=.+" backend/.env; then
    DEMO_VALUE="$(grep -E "^${DEMO_VAR}=.+" backend/.env.local.example | tail -n1 | cut -d= -f2- | tr -d '\r')"
    if [ -z "$DEMO_VALUE" ]; then
      echo "✗ ${DEMO_VAR} is unset in backend/.env and missing from backend/.env.local.example — every signed-in request would 503. Set it in backend/.env."
      exit 1
    fi
    export "${DEMO_VAR}=${DEMO_VALUE}"
    echo "  ℹ ${DEMO_VAR} unset in backend/.env — using the local demo value from backend/.env.local.example"
  fi
done
# Function mode is detected the same way as the check above: the shell first,
# then backend/.env.
MODEL_MODE="${SAPLING_MODEL_MODE:-$(grep -E '^SAPLING_MODEL_MODE=' backend/.env | tail -n1 | cut -d= -f2- | tr -d '\r')}"
if [ "$MODEL_MODE" = "function" ]; then
  # Scripted models and 0.01x hint gates compress a full diagnostic/teaching
  # session (including grading subcalls and observer decisions) into seconds.
  # Give only this deterministic lane room for that burst. Real-model stacks
  # keep config.py's production default; an explicit caller cap (even 0) wins.
  export LEARN_RATE_LIMIT_PER_MIN="${LEARN_RATE_LIMIT_PER_MIN:-1000}"
  # Probe/goal/plan reads use a separate process-local resource guard. DB resets
  # do not clear that window either; fast adaptive journeys share one user.
  export LOOP_PROBE_PLAN_READS_PER_MIN="${LOOP_PROBE_PLAN_READS_PER_MIN:-1000}"
fi

mkdir -p "$E2E_DIR"
write_e2e_slot_manifest "$E2E_DIR"
echo "▶ E2E slot $E2E_SLOT: frontend :$FRONTEND_PORT, backend :$BACKEND_PORT, Supabase :$SUPABASE_API_PORT (db :$SUPABASE_DB_PORT, project $SUPABASE_PROJECT_ID)"

# Stop any servers a previous e2e-up left running (keeps re-runs clean).
"$REPO_ROOT/scripts/e2e-down.sh" --apps-only

# With our own tracked servers gone, the ports must be free — anything still
# listening is someone else's dev server and uvicorn/next would fail to bind.
if command -v ss >/dev/null 2>&1; then
  for port in "$BACKEND_PORT" "$FRONTEND_PORT" "$OBJECT_STORE_PORT"; do
    if ss -ltn 2>/dev/null | grep -q ":$port "; then
      echo "✗ port $port is already in use by an untracked process — a server left over from an earlier run on this slot, or someone else's:"
      ss -ltnp 2>/dev/null | grep ":$port " | sed 's/^/    /'
      echo "  Stop it (or pick another E2E_SLOT) and re-run."
      exit 1
    fi
  done
fi

# ── Database stack ───────────────────────────────────────────────────────────
echo "▶ Starting local Supabase (no-op if already running)…"
# From here on this checkout owns a stack on the slot: what a cycle's teardown
# (and e2e-down) may stop.
echo "$E2E_SLOT" >"$E2E_DIR/booted"
write_e2e_slot_supabase_config "$REPO_ROOT" || exit 1
EXCLUDE_ARGS=()
[ -n "$E2E_SUPABASE_EXCLUDE" ] && EXCLUDE_ARGS=(-x "$E2E_SUPABASE_EXCLUDE")
if ! supabase start "${SUPABASE_ARGS[@]}" "${EXCLUDE_ARGS[@]}"; then
  # A stale project (containers left 'exited', e.g. after a reboot) makes the
  # CLI claim it's "already running" and then fail — stop and retry once.
  # `supabase stop` keeps the DB volume, so no data is lost.
  echo "  ⚠ supabase start failed — retrying once after supabase stop"
  supabase stop "${SUPABASE_ARGS[@]}" >/dev/null 2>&1 || true
  supabase start "${SUPABASE_ARGS[@]}" "${EXCLUDE_ARGS[@]}" || { echo "✗ supabase start failed"; exit 1; }
fi

# Seed the rich dataset by default (#363): E2E harnesses sign in via
# /api/auth/test-login, which needs the seeded rich-* users. SEED_RICH=0 skips.
export SEED_RICH="${SEED_RICH:-1}"
migrate_reload_seed
# The sec profile's trust-boundary personas, on top of the rich dataset.
if [ "${SEED_SEC_PERSONAS:-0}" = "1" ]; then
  echo "▶ Seeding security-range personas (db.seed_sec_personas)…"
  ( cd backend && SUPABASE_DB_URL="$LOCAL_DB_URL" "$VENV_PY" -m db.seed_sec_personas ) \
    || { echo "✗ persona seed failed"; exit 1; }
fi

# ── Object store (document originals) ────────────────────────────────────────
# Uploads keep their original file only where a store is configured
# (backend/services/blob_store.py). A small local one, never the bucket
# backend/.env may name: exported, so each beats that file.
echo "▶ Starting object store (:$OBJECT_STORE_PORT, log: $E2E_DIR_SHOWN/objects.log)…"
rm -rf "$E2E_DIR/objects"
$DETACH "$VENV_PY" "$REPO_ROOT/scripts/lib/e2e_object_store.py" "$OBJECT_STORE_PORT" "$E2E_DIR/objects" \
  >"$E2E_DIR/objects.log" 2>&1 8>&- 9>&- &
echo $! >"$E2E_DIR/objects.pid"
wait_for_http "object store (:$OBJECT_STORE_PORT)" "http://127.0.0.1:$OBJECT_STORE_PORT/" 15 "$E2E_DIR/objects.log"
export ORIGINALS_R2_ENDPOINT="http://127.0.0.1:$OBJECT_STORE_PORT"
export ORIGINALS_R2_ACCOUNT_ID=e2e ORIGINALS_R2_ACCESS_KEY_ID=e2e
export ORIGINALS_R2_SECRET_ACCESS_KEY=e2e ORIGINALS_R2_BUCKET=e2e-originals

# ── Backend (uvicorn) ────────────────────────────────────────────────────────
# Same app entry as `python main.py` but without --reload: a file-watcher
# restarting mid-test would make E2E runs nondeterministic.
echo "▶ Starting backend (uvicorn on :$BACKEND_PORT, log: $E2E_DIR_SHOWN/backend.log)…"
# #537: raise the quiz-generation rate limit for the lane. The guard
# (services/quiz_config.py::QUIZ_GENERATE_RATE_LIMIT, 8 per 300s) keeps its
# sliding window in a module-level dict, so it is neither per-test nor
# per-spec: ONE Playwright run shares a single window across every worker,
# and the per-test TRUNCATE + re-seed does not reset it — only a backend
# restart does. The redesigned quiz lane makes ~20 real generations, so the
# production number 429s the specs that happen to run last (alphabetically:
# quiz.spec.ts after quiz-errors/quiz-integration). Under function mode a
# generation is a scripted constant that costs nothing, which is the only
# thing the limit exists to bound. Exported, so it beats backend/.env
# (python-dotenv never overrides existing env); overridable for anyone who
# wants to exercise the real guard.
# The sec profile keeps every production limit: a rate limit is one of the
# things the range attacks. Its `else` runs to the abuse multiplier below.
if [ "$E2E_PROFILE" = "sec" ]; then
  echo "  ℹ sec profile: production rate limits (QUIZ_/STUDY_GUIDE_ limits and ABUSE_RATE_LIMIT_MULTIPLIER not raised)"
else
export QUIZ_GENERATE_RATE_LIMIT="${QUIZ_GENERATE_RATE_LIMIT:-1000}"
echo "  ℹ QUIZ_GENERATE_RATE_LIMIT=$QUIZ_GENERATE_RATE_LIMIT for this stack (production default is 8; #537)"
# The study-guide limits (services/study_guides/limits.py: 20 generations, 40
# block rewrites and 60 new guides an hour) are counted the same way, and a
# held stack re-runs its journeys inside one hour. Same reasoning, same value.
export STUDY_GUIDE_GENERATE_RATE_LIMIT="${STUDY_GUIDE_GENERATE_RATE_LIMIT:-1000}"
export STUDY_GUIDE_BLOCK_RATE_LIMIT="${STUDY_GUIDE_BLOCK_RATE_LIMIT:-1000}"
export STUDY_GUIDE_CREATE_RATE_LIMIT="${STUDY_GUIDE_CREATE_RATE_LIMIT:-1000}"
echo "  ℹ STUDY_GUIDE_{GENERATE,BLOCK,CREATE}_RATE_LIMIT=$STUDY_GUIDE_GENERATE_RATE_LIMIT/$STUDY_GUIDE_BLOCK_RATE_LIMIT/$STUDY_GUIDE_CREATE_RATE_LIMIT for this stack (production defaults are 20/40/60)"
# The Tutor plans' budget (backend/services/plans/service.py: 120 previews,
# creates and edits an hour, together) is counted the same way: New plan
# previews on every change. Same reasoning, same value.
export PLAN_RATE_LIMIT="${PLAN_RATE_LIMIT:-1000}"
echo "  ℹ PLAN_RATE_LIMIT=$PLAN_RATE_LIMIT for this stack (production default is 120)"
# The abuse limits (backend/services/abuse_limits.py: tutor turns, note AI,
# uploads, room messages, feedback, the public forms) are counted the same way,
# and every journey runs as one seeded student from one address. One knob
# scales them all; production sets none.
export ABUSE_RATE_LIMIT_MULTIPLIER="${ABUSE_RATE_LIMIT_MULTIPLIER:-100}"
echo "  ℹ ABUSE_RATE_LIMIT_MULTIPLIER=$ABUSE_RATE_LIMIT_MULTIPLIER for this stack (production: 1)"
# Spec §13 A5: the E2E env scales every GATE_* seconds constant (the ZPD hint
# gates' independent-work and dwell times) by 0.01, so a journey waits a
# fraction of a second where a student waits a minute. Production never sets it
# (config.LEARNING_GATE_TIME_SCALE defaults to 1.0); only the loop reads it.
# Not in the sec profile, which keeps production's timings with its limits.
export LEARNING_GATE_TIME_SCALE="${LEARNING_GATE_TIME_SCALE:-0.01}"
echo "  ℹ LEARNING_GATE_TIME_SCALE=$LEARNING_GATE_TIME_SCALE for this stack (spec §13 A5; production is 1.0)"
fi
# ADR 0029 §9: the backend caches the flag snapshot (30 s) and each user's
# roles (60 s) per process, and the per-test TRUNCATE + re-seed writes the DB
# directly, which clears neither — one journey's rules would leak into the
# next, and a retried feature-flags.spec.ts would fail its baseline. TTL 0 =
# every resolution reads the DB. Unconditional: a local lane has no load for
# the cache to save.
export FEATURE_FLAGS_SNAPSHOT_TTL_S=0
export FEATURE_FLAGS_ROLES_TTL_S=0
echo "  ℹ FEATURE_FLAGS_SNAPSHOT_TTL_S=0, FEATURE_FLAGS_ROLES_TTL_S=0 for this stack (ADR 0029)"
# ADR 0028: this stack must never send to PostHog, whatever backend/.env
# holds. The seam is also off under any non-real SAPLING_MODEL_MODE, but this
# script does NOT force function mode (it only prints a notice when it is
# unset) and runs APP_ENV=local — so say it explicitly rather than rely on
# that inference: blank the project token, and no PostHog client is built.
# Erasure is not capture (account deletion still calls PostHog's bulk_delete
# when a personal key is configured), so blank the personal key too: an E2E
# account-deletion journey must never reach a real PostHog project. Exported
# empty, each beats backend/.env (python-dotenv never overrides an existing
# variable). Unconditional: there is no reason to send from a local lane.
export POSTHOG_PROJECT_TOKEN=
export POSTHOG_PERSONAL_API_KEY=
echo "  ℹ POSTHOG_PROJECT_TOKEN and POSTHOG_PERSONAL_API_KEY blank for this stack (ADR 0028)"
# Uploaded files go to a folder of this stack, never to the bucket backend/.env
# may name: the Library's document page shows them. Emptied on every boot,
# because the database that names them is new.
rm -rf "${E2E_DIR:?}/originals"
export ORIGINALS_LOCAL_DIR="$E2E_DIR/originals"
export ORIGINALS_R2_ACCOUNT_ID= ORIGINALS_R2_ACCESS_KEY_ID= ORIGINALS_R2_SECRET_ACCESS_KEY= ORIGINALS_R2_BUCKET=
echo "  ℹ ORIGINALS_LOCAL_DIR=$ORIGINALS_LOCAL_DIR for this stack"
# Finding M13 (docs/security/encryption-aad-plan.md): the lane seeds a fresh
# database, so it writes the row-bound v2 envelope everywhere. The
# `ciphertext` oracle opens each value under its own row's binding, and run
# with ENCRYPTION_WRITE_V2=on it also refuses legacy v1. Production turns
# this on only after its readers ship.
export ENCRYPTION_WRITE_V2="${ENCRYPTION_WRITE_V2:-on}"
echo "  ℹ ENCRYPTION_WRITE_V2=$ENCRYPTION_WRITE_V2 for this stack (production: off until the AAD rollout)"
# The servers never inherit the cycle's locks (fds 8/9, scripts/e2e-cycle.sh):
# a server that outlived its teardown would otherwise hold the slot's lock
# forever and the slot would silently drop out of rotation. Without them, a
# leftover server fails the next boot's port check loudly instead.
# `setsid <simple command> &` is load-bearing: bash fork+execs the simple
# command directly, so $! is setsid's PID, which becomes the new session's
# process-group leader — the PID e2e-down.sh kills as a group. (Backgrounding a
# `cd … && setsid …` list instead records a wrapper-subshell PID and teardown
# would orphan the server.)
(
  cd backend || exit 1
  # Keep-alive well past a pause in a test: uvicorn's default 5 s closes a
  # connection just as Next's proxy reuses it, and that request answers 500.
  $DETACH "$VENV_PY" -m uvicorn main:app --host 0.0.0.0 --port "$BACKEND_PORT" --timeout-keep-alive 75 \
    >"$E2E_DIR/backend.log" 2>&1 8>&- 9>&- &
  echo $! >"$E2E_DIR/backend.pid"
) || { echo "✗ could not start backend"; exit 1; }
wait_for_http "backend (uvicorn :$BACKEND_PORT)" \
  "http://127.0.0.1:$BACKEND_PORT/api/health" 30 "$E2E_DIR/backend.log"

# ── Frontend (test-profile production build, #380) ───────────────────────────
# `start:test` prints a "next start does not work with output: standalone"
# warning — expected and harmless, see docs/local-supabase.md.
if [ "${E2E_FRONTEND:-test}" = "dev" ]; then
  # For a HUMAN looking at a branch in a slot: `next dev` (hot reload, real
  # motion — the test-profile build sets NEXT_PUBLIC_TEST_MODE, which turns
  # animations off), proxying to this slot's backend. Not for test runs.
  echo "▶ Starting frontend (next dev on :$FRONTEND_PORT, E2E_FRONTEND=dev, log: $E2E_DIR_SHOWN/frontend.log)…"
  (
    cd frontend || exit 1
    # Same environment as start:test where it matters: same-origin API, no
    # PostHog (ADR 0028 — E2E stacks never send), and the SESSION_SECRET the
    # preflight verified (start:test's), not whatever .env.local holds.
    BACKEND_URL="$E2E_BACKEND_URL" NEXT_PUBLIC_API_URL= NEXT_PUBLIC_POSTHOG_KEY= \
      SESSION_SECRET="$FRONTEND_SECRET" \
      $DETACH npx next dev -p "$FRONTEND_PORT" >"$E2E_DIR/frontend.log" 2>&1 8>&- 9>&- &
    echo $! >"$E2E_DIR/frontend.pid"
  ) || { echo "✗ could not start frontend"; exit 1; }
elif [ -n "${E2E_SHARD:-}" ]; then
# A shard of `make e2e SHARDS=N` does not build. The build bakes in this slot's
# backend and Supabase origins, and every build writes frontend/.next, so
# scripts/e2e-shards.sh builds ONCE, with placeholder origins, while the slots
# boot. Here that build is copied and this slot's origins written into the
# copy, which `next start` serves through E2E_NEXT_DIST_DIR (next.config.ts).
echo "▶ Waiting for the sharded run's frontend build (log: ${E2E_SHARDS_DIR#"$REPO_ROOT"/}/frontend-build.log)…"
for _ in $(seq 1 900); do
  [ -f "$E2E_SHARDS_DIR/build.status" ] && break
  sleep 1
done
if [ "$(cat "$E2E_SHARDS_DIR/build.status" 2>/dev/null)" != "0" ]; then
  echo "✗ the sharded run's frontend build failed or never finished"
  tail -n 20 "$E2E_SHARDS_DIR/frontend-build.log" 2>/dev/null | sed 's/^/    /'
  exit 1
fi
e2e_template_origins || exit 1
export E2E_NEXT_DIST_DIR=".next-e2e-$E2E_SLOT"
node "$REPO_ROOT/scripts/lib/e2e-relocate-build.mjs" frontend/.next "frontend/$E2E_NEXT_DIST_DIR" \
  "${E2E_TEMPLATE_BACKEND_URL#http://}=${E2E_BACKEND_URL#http://}" \
  "${E2E_TEMPLATE_SUPABASE_URL#http://}=${SUPABASE_URL#http://}" \
  || exit 1
else
echo "▶ Building test-profile frontend (npm run build:test, log: $E2E_DIR_SHOWN/frontend-build.log)…"
( cd frontend && npm run build:test ) >"$E2E_DIR/frontend-build.log" 2>&1 \
  || { echo "✗ frontend build failed"; tail -n 20 "$E2E_DIR/frontend-build.log" | sed 's/^/    /'; exit 1; }
fi

if [ "${E2E_FRONTEND:-test}" != "dev" ]; then
echo "▶ Starting frontend (next start on :$FRONTEND_PORT, log: $E2E_DIR_SHOWN/frontend.log)…"
# Same setsid-simple-command shape as the backend launch above.
(
  cd frontend || exit 1
  $DETACH npm run start:test -- --port "$FRONTEND_PORT" >"$E2E_DIR/frontend.log" 2>&1 8>&- 9>&- &
  echo $! >"$E2E_DIR/frontend.pid"
) || { echo "✗ could not start frontend"; exit 1; }
fi

# ── Health-check all four services ───────────────────────────────────────────
echo "▶ Health-checking all services…"
if "$CONTAINER_CMD" exec "$DB_CONTAINER" pg_isready -U postgres -d postgres >/dev/null 2>&1; then
  echo "  ✓ Postgres (:$SUPABASE_DB_PORT)"
else
  echo "✗ Postgres health check failed ($CONTAINER_CMD exec $DB_CONTAINER pg_isready)"
  exit 1
fi
KEY="$(grep -E '^SUPABASE_SERVICE_KEY=' backend/.env | head -n1 | cut -d= -f2-)"
wait_for_http "Supabase REST / PostgREST (:$SUPABASE_API_PORT)" \
  "http://127.0.0.1:$SUPABASE_API_PORT/rest/v1/terms?select=id&limit=1" 30 "" \
  -H "apikey: $KEY" -H "Authorization: Bearer $KEY"
wait_for_http "backend (uvicorn :$BACKEND_PORT)" \
  "http://127.0.0.1:$BACKEND_PORT/api/health" 15 "$E2E_DIR/backend.log"
wait_for_http "frontend (:$FRONTEND_PORT)" \
  "http://127.0.0.1:$FRONTEND_PORT/" 120 "$E2E_DIR/frontend.log" -L

# Without setsid, $! is the `npm` wrapper, and npm EXITS once next-server is
# spawned. e2e-down then finds a dead PID, skips (kill -0 fails, so even the
# taskkill fallback never runs), and next-server survives holding the port —
# observed exactly once, orphaning :3001 through a clean `e2e-down`.
#
# The server is healthy by this line, so the process listening on the port is
# unambiguously ours: record THAT pid instead. Only on the no-setsid path —
# under setsid the recorded pid leads the process group and is already right.
# It is a WINDOWS pid, which bash's own `kill` cannot see; e2e-down.sh stops it
# by asking the port again.
if [ -z "$DETACH" ]; then
  owner="$(windows_port_owner "$FRONTEND_PORT")"
  if [ -n "$owner" ]; then
    echo "$owner" >"$E2E_DIR/frontend.pid"
    echo "  ↳ tracking frontend by port owner (pid $owner); npm wrapper has exited"
  fi
fi

cat <<DONE

✅ E2E stack is up (slot $E2E_SLOT).
     frontend  http://localhost:$FRONTEND_PORT   (test-profile production build)
     backend   http://localhost:$BACKEND_PORT   (health: /api/health)
     Supabase  http://127.0.0.1:$SUPABASE_API_PORT  (project $SUPABASE_PROJECT_ID)
   PIDs + logs: $E2E_DIR_SHOWN/          Torn down by its cycle (a held stack: make e2e-down)
   Harnesses read $E2E_DIR_SHOWN/stack.json; a shell can \`source $E2E_DIR_SHOWN/env.sh\`.
   Harness sign-in: POST /api/auth/test-login with a seeded rich-* user (#381).
DONE
