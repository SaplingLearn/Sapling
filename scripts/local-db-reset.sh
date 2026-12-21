#!/usr/bin/env bash
#
# Reset the LOCAL Supabase database to a clean, fully-seeded state.
#
#   scripts/local-db-reset.sh
#
# Recreates the database, replays every migration with db.migrate, nudges
# PostgREST to reload its schema cache, waits until the new tables are exposed,
# then loads the demo dataset. Safe to run any time you want a clean slate.
#
# Requires: the local Supabase stack running (`supabase start`) and the backend
# venv at backend/venv. Targets local ONLY — never staging/prod.
set -uo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

# Point the Supabase CLI / podman at the rootless socket (matches the DOCKER_HOST
# universal var); harmless if it's already set.
# Deferred to set_docker_host_for_podman (below, after the source) — see the
# guard's comment in local-common.sh for why the unconditional export broke
# Windows, where podman exists but its socket path does not.

DB_CONTAINER="supabase_db_sapling"

# Shared migrate → ensure buckets → reload PostgREST → seed sequence (#10).
source "$REPO_ROOT/scripts/lib/local-common.sh"
set_docker_host_for_podman

# supabase/config.toml's [db] port, not a literal (#594): renumbering the band
# there — the documented no-admin workaround on a Windows box whose ephemeral
# range swallows 54288-54788 — must not leave this pointing at the old port.
LOCAL_DB_URL="$(local_db_url)" || exit 1

echo "▶ Recreating local database (empty)…"
if ! supabase db reset --no-seed; then
  # `db reset` can fail HALFWAY (seen on Windows 10 + rootless Podman as
  # "Initialising schema... error running container: exit 1" — #532 blocker 4).
  # That is worse than a refusal: the storage schema is left half-built, so the
  # next db.migrate dies with `column "public" of relation "buckets" does not
  # exist`, which reads like a migration bug and is not one. Recreating the
  # volume is the documented recovery and this script's own contract anyway —
  # a clean slate. It also drops any Storage OBJECTS the local stack held,
  # which a plain reset would have kept; LOCAL_DB_RESET_RECREATE=0 refuses
  # instead. The underlying container failure needs the Windows box to
  # diagnose; this only stops it leaving an unusable database behind.
  echo "  ⚠ supabase db reset failed — the database may be half-initialised."
  if [ "${LOCAL_DB_RESET_RECREATE:-1}" != "1" ]; then
    echo "✗ supabase db reset failed (LOCAL_DB_RESET_RECREATE=0, not recreating the volume)"
    echo "  Recover by hand: supabase stop --no-backup && supabase start"
    exit 1
  fi
  echo "    Recreating the volume instead (supabase stop --no-backup + supabase start);"
  echo "    local Storage objects go with it. Migrations then replay from empty."
  supabase stop --no-backup >/dev/null 2>&1 || true
  supabase start || { echo "✗ supabase start failed after a failed db reset"; exit 1; }
fi

migrate_reload_seed

# Dev-only flag baseline (production's nav: Social, Grades, Course planner hidden); E2E never runs it.
echo "▶ Setting local dev feature flags…"
( cd backend && "$VENV_PY" -m db.seed_local_dev_flags ) || echo "  ⚠ dev flags not set (continuing)"

echo
echo "✅ Local database reset + seeded."
echo "   Start the app (python main.py + npm run dev), then sign in with Google at http://localhost:3000"
