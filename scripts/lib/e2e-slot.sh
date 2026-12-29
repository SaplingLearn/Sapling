# shellcheck shell=bash
#
# E2E slots: isolated, numbered E2E stacks that can run side by side.
#
# Sourced by scripts/e2e-up.sh, scripts/e2e-down.sh, scripts/e2e-cycle.sh and
# scripts/explore.sh. A slot is everything one E2E run owns:
#
#   slot N (1..E2E_SLOTS_MAX)   frontend :310N  backend :510N
#                               Supabase project sapling-e2e-N, every port of
#                               supabase/config.toml shifted by +100·N
#                               (API :54321+100N, Postgres :54322+100N, …),
#                               its own containers and its own (throwaway)
#                               database volume
#
# There is no slot 0: the classic :3000 / :5000 / :54321 ports belong to the
# human dev stack — `npm run dev` on :3000 and the backend on :5000, which is
# the ONLY place Google sign-in can land (the OAuth redirect URI is
# http://localhost:5000/...). An E2E run that booted there would evict the dev
# servers and point a signed-in browser at a backend with placeholder OAuth
# credentials.
#
# Each slot has its own lock (/tmp/claude-<uid>/sapling-e2e-slot-N.lock), and
# only scripts/e2e-cycle.sh takes it: a cycle claims the first free slot (and
# its checkout's .e2e/cycle.lock) for the stack's whole life — a foreground
# up → test → down, or a held stack (`make e2e-up` / `make e2e-down`). So
# concurrent runs no longer queue behind a machine-wide lock, and exactly one
# process owns each stack.

# The slot band is config.toml's band plus 100·N, so the base ports are READ
# from supabase/config.toml rather than written down again here (#594).
# shellcheck source=scripts/lib/supabase-ports.sh
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/supabase-ports.sh"
# The slot and checkout locks (and the `flock`-less fallback Git Bash needs —
# #532). Sourced here so every script that reaches a lock through this file
# (e2e-cycle.sh, e2e-up.sh, e2e-down.sh, explore.sh) gets the same one.
# shellcheck source=scripts/lib/locks.sh
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/locks.sh"

# Five: what `make e2e SHARDS=N` can use. Past five shards the suite's slowest
# spec file sets the time, and each booted slot costs about 2 GB of memory.
E2E_SLOTS_MAX="${E2E_SLOTS_MAX:-5}"
# One directory for the whole machine: it is what makes a slot one run's at a
# time across checkouts. Overridable only so the lane's own tests
# (backend/tests/test_e2e_shards.py) never contend with a real run's locks.
E2E_LOCK_DIR="${E2E_LOCK_DIR:-/tmp/claude-$(id -u)}"

# Containers a slot never needs: the dashboard, mail catcher, log pipeline,
# edge functions and the connection pooler (disabled in config.toml anyway).
# Overridable (empty = start everything).
E2E_SUPABASE_EXCLUDE_DEFAULT="studio,postgres-meta,mailpit,logflare,vector,edge-runtime,supavisor"

e2e_slot_lock_file() { # slot → lock path
  echo "$E2E_LOCK_DIR/sapling-e2e-slot-$1.lock"
}

# Resolve E2E_SLOT (set by scripts/e2e-cycle.sh for the slot it claimed) and
# export everything that slot owns. Prints the reason and returns 1 when the
# slot is not allowed.
resolve_e2e_slot() { # repo_root
  local repo="$1" offset api_base db_base
  E2E_SLOT="${E2E_SLOT:-1}"
  case "$E2E_SLOT" in
    ''|*[!0-9]*) echo "✗ E2E_SLOT must be a slot number (1..$E2E_SLOTS_MAX), got '$E2E_SLOT'"; return 1 ;;
  esac
  if [ "$E2E_SLOT" = "0" ]; then
    echo "✗ E2E_SLOT=0 would be the classic :3000/:5000/:54321 ports — the dev app's (Google"
    echo "  sign-in can only land on :5000). Use a slot 1..$E2E_SLOTS_MAX, or scripts/e2e-cycle.sh,"
    echo "  which picks a free one."
    return 1
  fi
  if [ "$E2E_SLOT" -gt "$E2E_SLOTS_MAX" ]; then
    echo "✗ E2E_SLOT=$E2E_SLOT is past E2E_SLOTS_MAX=$E2E_SLOTS_MAX"
    return 1
  fi

  # supabase/config.toml's own [api]/[db] ports: the band every slot shifts
  # from (#594).
  api_base="$(supabase_port api)" || return 1
  db_base="$(supabase_port db)" || return 1

  # E2E_SUPABASE_PORT_SHIFT moves every slot's Supabase band further up, for
  # a machine that reserves the default one (Windows/WinNAT excludes TCP
  # 54288-54788 on this project's dev box: E2E_SUPABASE_PORT_SHIFT=1000 puts
  # slots at 55421…).
  offset=$((100 * E2E_SLOT + ${E2E_SUPABASE_PORT_SHIFT:-0}))
  FRONTEND_PORT=$((3100 + E2E_SLOT))
  BACKEND_PORT=$((5100 + E2E_SLOT))
  OBJECT_STORE_PORT=$((5200 + E2E_SLOT))
  SUPABASE_API_PORT=$((api_base + offset))
  SUPABASE_DB_PORT=$((db_base + offset))
  SUPABASE_WORKDIR="$repo/.e2e/supabase-slot-$E2E_SLOT"
  SUPABASE_PROJECT_ID="sapling-e2e-$E2E_SLOT"
  E2E_SUPABASE_EXCLUDE="${E2E_SUPABASE_EXCLUDE-$E2E_SUPABASE_EXCLUDE_DEFAULT}"
  E2E_SLOT_PORT_OFFSET="$offset"
  DB_CONTAINER="supabase_db_${SUPABASE_PROJECT_ID}"
  LOCAL_DB_URL="postgresql://postgres:postgres@127.0.0.1:$SUPABASE_DB_PORT/postgres"

  # What every process in the run reads. Exported, so each beats backend/.env
  # (python-dotenv never overrides an existing variable) and the test-profile
  # frontend build/start (package.json reads E2E_BACKEND_URL and
  # NEXT_PUBLIC_SUPABASE_URL) without anyone editing a file.
  export E2E_SLOT FRONTEND_PORT BACKEND_PORT OBJECT_STORE_PORT SUPABASE_API_PORT SUPABASE_DB_PORT
  export SUPABASE_WORKDIR SUPABASE_PROJECT_ID DB_CONTAINER LOCAL_DB_URL E2E_SUPABASE_EXCLUDE
  export SUPABASE_URL="http://127.0.0.1:$SUPABASE_API_PORT"
  export NEXT_PUBLIC_SUPABASE_URL="$SUPABASE_URL"
  export E2E_FRONTEND_URL="http://localhost:$FRONTEND_PORT"
  export E2E_BACKEND_URL="http://localhost:$BACKEND_PORT"
  export E2E_DB_URL="$LOCAL_DB_URL"
  # The backend's own links back to the app (emails, OAuth returns) point at
  # this slot's frontend, not the dev app's :3000.
  export FRONTEND_URL="$E2E_FRONTEND_URL"
}

# A slot's own copy of supabase/ with project_id = sapling-e2e-N and every
# `port`/`shadow_port`/`inspector_port` shifted by the slot's offset. Rewritten
# on every boot, so a config.toml change on the branch always reaches it.
write_e2e_slot_supabase_config() { # repo_root
  local repo="$1" slot_config
  rm -rf "$SUPABASE_WORKDIR/supabase"
  mkdir -p "$SUPABASE_WORKDIR"
  cp -R "$repo/supabase" "$SUPABASE_WORKDIR/supabase"
  awk -v off="$E2E_SLOT_PORT_OFFSET" -v pid="$SUPABASE_PROJECT_ID" '
    /^project_id[[:space:]]*=/ { print "project_id = \"" pid "\""; next }
    /^(port|shadow_port|inspector_port)[[:space:]]*=[[:space:]]*[0-9]+[[:space:]]*$/ {
      split($0, kv, "=")
      key = kv[1]; gsub(/[[:space:]]+$/, "", key)
      val = kv[2]; gsub(/[[:space:]]/, "", val)
      print key " = " (val + off)
      next
    }
    { print }
  ' "$repo/supabase/config.toml" >"$SUPABASE_WORKDIR/supabase/config.toml"

  # The generated config is what `supabase start` binds; $SUPABASE_API_PORT /
  # $SUPABASE_DB_PORT are what every process in the run connects to. They are
  # derived the same way from the same file, so disagreeing means the shift
  # arithmetic and the awk have parted company — say so instead of booting a
  # stack nothing can reach (#594).
  slot_config="$SUPABASE_WORKDIR/supabase/config.toml"
  supabase_assert_port "slot $E2E_SLOT Supabase API port" \
    "$SUPABASE_API_PORT" "$(supabase_port api "" "$slot_config")" \
    "offset $E2E_SLOT_PORT_OFFSET, generated config $slot_config" || return 1
  supabase_assert_port "slot $E2E_SLOT Supabase DB port" \
    "$SUPABASE_DB_PORT" "$(supabase_port db "" "$slot_config")" \
    "offset $E2E_SLOT_PORT_OFFSET, generated config $slot_config" || return 1
}

# The origins the ONE frontend build of a sharded run (scripts/e2e-shards.sh)
# bakes in, in place of a slot's: "slot 99", which no slot can be. Each shard
# then serves a copy of that build with its own slot's ports written over them
# (scripts/lib/e2e-relocate-build.mjs), a same-length swap — so both ports have
# as many digits as a real slot's. Nothing listens on either: an origin the
# swap missed fails its request instead of reaching another stack.
e2e_template_origins() {
  local api_base
  api_base="$(supabase_port api)" || return 1
  E2E_TEMPLATE_BACKEND_URL="http://localhost:5199"
  E2E_TEMPLATE_SUPABASE_URL="http://127.0.0.1:$((api_base + 9900))"
}

# The held cycle (make e2e-up's background hold) a checkout runs, if any —
# THE ownership test, shared by e2e-cycle.sh and explore.sh. Ownership is the
# checkout lock; .e2e/cycle.pid only says which process holds it, so a stale
# pid (a hold that died, its pid since reused) never counts: the lock must be
# held AND the pid must still be an e2e-cycle.sh.
e2e_held_cycle_pid() { # repo_root
  local dir="$1/.e2e" pid
  pid="$(cat "$dir/cycle.pid" 2>/dev/null)" || return 1
  [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null || return 1
  e2e_lock_free "$dir/cycle.lock" && return 1
  if [ -r "/proc/$pid/cmdline" ]; then
    tr '\0' ' ' <"/proc/$pid/cmdline" | grep -q 'e2e-cycle\.sh' || return 1
  fi
  echo "$pid"
}

# The slot of the stack .e2e/stack.json describes (empty when none is up).
e2e_manifest_slot() { # repo_root
  sed -n 's/^ *"slot": *\([0-9]*\).*/\1/p' "$1/.e2e/stack.json" 2>/dev/null
}

# The profile of the stack .e2e/stack.json describes: e2e or sec (a manifest
# written before profiles existed is the e2e lane's).
e2e_manifest_profile() { # repo_root
  local profile
  profile="$(sed -n 's/^ *"profile": *"\([a-z]*\)".*/\1/p' "$1/.e2e/stack.json" 2>/dev/null)"
  echo "${profile:-e2e}"
}

# Is anything listening on slot N's ports? A free slot LOCK with busy ports is
# a stack whose cycle died without its teardown (its servers and containers
# outlive it): a cycle skips that slot rather than failing its preflight.
e2e_slot_ports_busy() { # slot
  (
    E2E_SLOT="$1"
    resolve_e2e_slot "" >/dev/null 2>&1 || exit 1
    for p in "$FRONTEND_PORT" "$BACKEND_PORT" "$OBJECT_STORE_PORT" "$SUPABASE_API_PORT" "$SUPABASE_DB_PORT"; do
      if command -v ss >/dev/null 2>&1; then
        [ -n "$(ss -Hltn "sport = :$p" 2>/dev/null)" ] && exit 0
      else
        (exec 3<>"/dev/tcp/127.0.0.1/$p") 2>/dev/null && exit 0
      fi
    done
    exit 1
  )
}

# Write what the run resolved where the harnesses look for it, so
# `npx playwright test` and `python -m e2e_oracles` find this slot after a bare
# `make e2e-up` without anyone exporting anything (frontend/e2e/support/stack.ts
# reads .e2e/stack.json; .e2e/env.sh is for a shell: `source .e2e/env.sh`).
write_e2e_slot_manifest() { # e2e_dir
  local dir="$1"
  mkdir -p "$dir"
  cat >"$dir/stack.json" <<JSON
{
  "slot": $E2E_SLOT,
  "profile": "${E2E_PROFILE:-e2e}",
  "frontendUrl": "$E2E_FRONTEND_URL",
  "backendUrl": "$E2E_BACKEND_URL",
  "dbUrl": "$E2E_DB_URL",
  "supabaseUrl": "$SUPABASE_URL"
}
JSON
  cat >"$dir/env.sh" <<ENV
# E2E slot $E2E_SLOT — written by scripts/e2e-up.sh. \`source .e2e/env.sh\`
# (E2E_SLOT is deliberately not exported: a later cycle from this shell would
# then wait for this one slot instead of taking a free one.)
export E2E_FRONTEND_URL=$E2E_FRONTEND_URL
export E2E_BACKEND_URL=$E2E_BACKEND_URL
export E2E_DB_URL=$E2E_DB_URL
export SUPABASE_DB_URL=$E2E_DB_URL
export SUPABASE_URL=$SUPABASE_URL
ENV
  # The interpreter the TS harness shells out to and the oracles run under.
  # Written here too, so `source .e2e/env.sh && npx playwright test` after a
  # bare `make e2e-up` finds the Windows venv layout as well (#532 blocker 3).
  # Quoted: a native Windows path can contain spaces.
  if [ -n "${E2E_SEED_PYTHON:-}" ]; then
    printf 'export E2E_SEED_PYTHON="%s"\n' "$E2E_SEED_PYTHON" >>"$dir/env.sh"
  fi
}

# Arguments for `supabase start|stop|status` against this slot.
e2e_supabase_args() {
  printf '%s\n' --workdir "$SUPABASE_WORKDIR"
}
