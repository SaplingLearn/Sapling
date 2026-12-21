#!/usr/bin/env bash
#
# Bring the LOCAL Sapling stack up: start Supabase, apply migrations, seed.
#
#   scripts/local-up.sh
#
# Idempotent — safe to run any time. Migrations skip what's applied, the seed
# skips rows that exist. For a destructive clean slate use scripts/local-db-reset.sh.
#
# First-time setup on a new machine:
#   cp backend/.env.local.example backend/.env       # then fill in GEMINI_API_KEY (+ ANTHROPIC_API_KEY for any Claude feature)
#   cp frontend/.env.local.example frontend/.env.local
#   python -m venv backend/venv && backend/venv/bin/pip install -r backend/requirements.txt
#   set -Ux DOCKER_HOST "unix:///run/user/"(id -u)"/podman/podman.sock"   # fish
set -uo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"
# Deferred to set_docker_host_for_podman (below, after the source), which only
# exports the socket path when that socket actually exists — the unconditional
# export broke every supabase command on Windows, where the podman binary is
# present but the socket is not.

DB_CONTAINER="supabase_db_sapling"

# Shared migrate → ensure buckets → reload PostgREST → seed sequence (#10).
source "$REPO_ROOT/scripts/lib/local-common.sh"
set_docker_host_for_podman

# supabase/config.toml's [db] port, not a literal (#594): renumbering the band
# there — the documented no-admin workaround on a Windows box whose ephemeral
# range swallows 54288-54788 — must not leave this pointing at the old port.
LOCAL_DB_URL="$(local_db_url)" || exit 1

echo "▶ Starting local Supabase (no-op if already running)…"
supabase start || { echo "✗ supabase start failed"; exit 1; }

migrate_reload_seed

# Dev-only flag baseline (production's nav: Social, Grades, Course planner hidden); E2E never runs it.
echo "▶ Setting local dev feature flags…"
( cd backend && "$VENV_PY" -m db.seed_local_dev_flags ) || echo "  ⚠ dev flags not set (continuing)"

cat <<'NEXT'

✅ Local stack is up. Now run, in two terminals:
     cd backend  && python main.py     # :5000
     cd frontend && npm run dev         # :3000
   Then open http://localhost:3000 and sign in with Google
   (first local sign-in is auto-approved — no /pending wall).

   Google OAuth is the ONLY local sign-in path. To actually sign in you must
   fill GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET in backend/.env and register the
   localhost redirect URI — see the "Sign-in" section of docs/local-supabase.md.
   (Not needed to bring the stack up, but sign-in silently fails without it.)
NEXT
