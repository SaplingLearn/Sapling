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
supabase db reset --no-seed || { echo "✗ supabase db reset failed"; exit 1; }

migrate_reload_seed

echo
echo "✅ Local database reset + seeded."
echo "   Start the app (python main.py + npm run dev), then sign in with Google at http://localhost:3000"
