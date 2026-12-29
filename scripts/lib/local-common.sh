# Shared helpers for the LOCAL Sapling dev scripts.
#
# Sourced (never executed) by scripts/local-up.sh, scripts/local-db-reset.sh and
# scripts/e2e-up.sh so the identical "migrate → ensure buckets → reload
# PostgREST → seed" sequence lives in exactly one place (#10). LOCAL ONLY —
# never touches staging/prod.
#
# The caller is expected to have already:
#   • set -uo pipefail
#   • cd'd to the repo root
#   • set REPO_ROOT (used at source time to resolve the venv interpreter)
#   • exported DOCKER_HOST (rootless podman socket) when running under podman
#   • defined LOCAL_DB_URL and DB_CONTAINER before calling migrate_reload_seed
#     (`local_db_url` below builds the former out of supabase/config.toml)
#
# No shebang / +x needed — this file is meant to be `source`d.

# The local Supabase ports come from supabase/config.toml, never a literal
# (#594).
# shellcheck source=scripts/lib/supabase-ports.sh
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/supabase-ports.sh"

# The classic local stack's Postgres URL, built from config.toml's [db] port.
# The two local dev scripts share it; an E2E slot has its own (e2e-slot.sh).
local_db_url() {
  local port
  port="$(supabase_port db)" || return 1
  printf 'postgresql://postgres:postgres@127.0.0.1:%s/postgres\n' "$port"
}

# Container runtime used to `exec` into the Supabase DB container: rootless
# Podman is the documented default, Docker also works (#384). An explicit
# $CONTAINER_CMD wins; otherwise prefer podman, falling back to docker.
if [ -z "${CONTAINER_CMD:-}" ]; then
  if command -v podman >/dev/null 2>&1; then
    CONTAINER_CMD=podman
  else
    CONTAINER_CMD=docker
  fi
fi

# Python interpreter inside backend/venv. A POSIX venv puts it in bin/, a
# Windows venv (what `python -m venv` produces under Git Bash / MSYS) in
# Scripts/python.exe. Resolve it once here so every caller — the three dev
# scripts that source this file and e2e-up.sh's preflight — agrees on one
# answer instead of hardcoding the POSIX layout. Empty means "no venv", which
# callers report with the create-it instructions. $REPO_ROOT is set by the
# caller before sourcing. An explicit $VENV_PY wins.
if [ -z "${VENV_PY:-}" ]; then
  if [ -x "$REPO_ROOT/backend/venv/bin/python" ]; then
    VENV_PY="$REPO_ROOT/backend/venv/bin/python"
  elif [ -x "$REPO_ROOT/backend/venv/Scripts/python.exe" ]; then
    VENV_PY="$REPO_ROOT/backend/venv/Scripts/python.exe"
  else
    VENV_PY=""
  fi
fi

# ── Git Bash / Windows portability (#532) ───────────────────────────────────
#
# Everything below is a no-op on Linux and macOS. `cygpath` is the tell: it
# ships with Git Bash / MSYS2 and nowhere else, and it is also the translation.

# A path a NATIVE Windows program can open. Git Bash's /c/… is an MSYS
# invention that node, npm and the Supabase CLI see as a relative path that
# does not exist, so a POSIX path handed to the Playwright harness fails with
# a bare ENOENT. `-m` keeps forward slashes, which survive shell quoting and
# JSON alike.
native_path() { # path → the same path a Windows program can open
  if command -v cygpath >/dev/null 2>&1; then
    cygpath -m "$1" 2>/dev/null || printf '%s\n' "$1"
  else
    printf '%s\n' "$1"
  fi
}

# The one interpreter knob the TS harness reads: frontend/e2e/support/db.ts's
# re-seed and support/decrypt.ts both shell out to it, and the oracles run
# under it. $VENV_PY already accepts both venv layouts (above); this publishes
# it in a form node can actually spawn. An explicit E2E_SEED_PYTHON always
# wins, so CI and an unusual setup can still pin one.
export_e2e_seed_python() {
  [ -n "${E2E_SEED_PYTHON:-}" ] && return 0
  [ -n "${VENV_PY:-}" ] || return 0
  E2E_SEED_PYTHON="$(native_path "$VENV_PY")"
  export E2E_SEED_PYTHON
}

# npm on Windows runs every package.json script through cmd.exe. The scripts
# this lane runs (`build:test` / `start:test`) no longer need a POSIX shell:
# they go through frontend/scripts/with-env.mjs, which works from either.
#
# This still points npm's script-shell at the bash we are already running in,
# because that is the setup the lane has actually been brought up with on
# Windows (#532 blocker 2). npm spawns that shell as a native Windows process,
# so the path has to be native: /usr/bin/bash means nothing to it.
#
# This is deliberately NOT `script-shell` in frontend/.npmrc: that would also
# redirect a PowerShell or cmd.exe user's `npm run build`, where no bash is
# necessarily on PATH.
set_npm_script_shell() {
  [ -n "${npm_config_script_shell:-}" ] && return 0
  command -v cygpath >/dev/null 2>&1 || return 0
  local sh
  sh="$(command -v bash 2>/dev/null)" || return 0
  [ -n "$sh" ] || return 0
  # MSYS resolves a bare `bash` to bash.exe; be explicit for CreateProcess.
  [ -f "$sh.exe" ] && sh="$sh.exe"
  sh="$(native_path "$sh")"
  [ -n "$sh" ] || return 0
  export npm_config_script_shell="$sh"
  echo "  ℹ npm script-shell → $sh (Git Bash: npm would run package.json scripts through cmd.exe)"
}

# The Windows pid listening on a TCP port, or nothing. Only ever answers on
# Windows (`taskkill` is the tell): Linux has a `netstat` too, with other
# columns. Native programs end their lines in CRLF, and a pid that carries the
# CR matches nothing.
windows_port_owner() { # port
  command -v taskkill >/dev/null 2>&1 && command -v netstat >/dev/null 2>&1 || return 0
  netstat -ano -p tcp 2>/dev/null | tr -d '\r' \
    | awk -v p=":$1" '$2 ~ p"$" && $4 == "LISTENING" {print $5; exit}'
}

# Point the Supabase CLI at the rootless podman socket, but ONLY when that
# socket actually exists. Sourced by the callers that used to inline this.
#
# The old form was `export DOCKER_HOST="${DOCKER_HOST:-unix:///run/user/$(id -u)/podman/podman.sock}"`,
# which exported the Linux socket path whenever the podman BINARY was present.
# On Windows podman is present but the socket is not (podman runs in a VM the
# CLI reaches through its own default connection), so that export pointed the
# Supabase CLI at a nonexistent socket and every command failed with
# "Cannot connect to the Docker daemon". Guarding on the socket file leaves
# DOCKER_HOST unset there, which is exactly what the Windows setup needs.
#
# A DOCKER_HOST already in the environment always wins and is never recomputed,
# so a machine with both runtimes can pin the real Docker socket.
set_docker_host_for_podman() {
  [ -n "${DOCKER_HOST:-}" ] && return 0
  command -v podman >/dev/null 2>&1 || return 0
  local sock="unix:///run/user/$(id -u)/podman/podman.sock"
  [ -S "/run/user/$(id -u)/podman/podman.sock" ] || return 0
  export DOCKER_HOST="$sock"
}

# Ensure the Supabase Storage buckets the app expects exist locally (#2).
#
# Without this, only `avatars` gets created (by migration 0011), so
# issue-screenshot uploads fail on a fresh local stack. Avatars, issue
# screenshots and admin cosmetic images are written through the backend service
# role (which bypasses Storage RLS); Admin.tsx no longer uploads to a
# `cosmetic-assets` bucket from the browser with the anon key. One anon-key
# upload remains: Social chat images (Social.tsx) go from the browser to a
# `chat-images` bucket, which neither this script nor any migration creates
# (docs/security/storage-hardening-plan.md), so that upload fails here as it
# does on the hosted projects. No anon storage policy is created for it, and
# the one earlier versions of this script created is dropped.
ensure_storage_buckets() {
  local sql
  sql="$(cat <<'SQL'
-- Buckets the app expects. `avatars` mirrors migration 0011's column list;
-- the other is otherwise never created locally. NULL size/mime keeps
-- local uploads frictionless. ON CONFLICT never clobbers a tuned bucket.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  ('avatars',            'avatars',            true,  5242880, ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif']),
  ('issues-media-files', 'issues-media-files', false, NULL,    NULL)
ON CONFLICT (id) DO NOTHING;

-- No bucket created here takes anon writes (they go through the backend
-- service role; see the note above on Social's `chat-images`), so the blunt
-- permissive policy older versions created is removed from any existing
-- local stack.
DROP POLICY IF EXISTS "local dev storage open" ON storage.objects;
SQL
)"
  if "$CONTAINER_CMD" exec "$DB_CONTAINER" psql -U postgres -d postgres \
       -v ON_ERROR_STOP=1 -c "$sql" >/dev/null 2>&1; then
    echo "  ensured storage buckets"
  else
    echo "  ⚠ storage bucket setup hit an error (continuing)"
  fi
}

# Apply pending migrations, ensure local Storage buckets, nudge PostgREST to
# reload its schema cache, wait until the schema is exposed, then seed demo data.
# This is the verbatim-shared sequence extracted from both local dev scripts.
migrate_reload_seed() {
  # Fail fast with a clear message if the backend venv is missing — every step
  # below shells out to backend/venv/bin/python, so without it the migrate step
  # dies with a confusing "venv/bin/python: No such file or directory" and leaves
  # the stack half-up. $REPO_ROOT is set by both caller scripts before sourcing.
  if [ -z "${VENV_PY:-}" ]; then
    echo "✗ backend/venv not found. Create it first: python -m venv backend/venv && backend/venv/bin/pip install -r backend/requirements.txt"
    echo "  (on Windows the interpreter lands in backend/venv/Scripts/python.exe — both layouts are accepted)"
    return 1
  fi

  echo "▶ Applying pending migrations…"
  ( cd backend && SUPABASE_DB_URL="$LOCAL_DB_URL" "$VENV_PY" -m db.migrate ) \
    || { echo "✗ migrations failed"; exit 1; }

  echo "▶ Ensuring local Storage buckets…"
  ensure_storage_buckets

  echo "▶ Reloading PostgREST schema cache…"
  "$CONTAINER_CMD" exec "$DB_CONTAINER" psql -U postgres -d postgres \
    -c "NOTIFY pgrst, 'reload schema';" >/dev/null 2>&1 || true

  echo "▶ Waiting for PostgREST to expose the schema…"
  local KEY code api_port
  KEY="$(grep -E '^SUPABASE_SERVICE_KEY=' backend/.env | cut -d= -f2-)"
  # An E2E slot exports its own SUPABASE_API_PORT; the local scripts take
  # config.toml's (#594 — this default used to be a literal 54321).
  api_port="${SUPABASE_API_PORT:-}"
  [ -n "$api_port" ] || api_port="$(supabase_port api)" || return 1
  for _ in $(seq 1 30); do
    code="$(curl -s -o /dev/null -w '%{http_code}' \
      "http://127.0.0.1:$api_port/rest/v1/terms?select=id&limit=1" \
      -H "apikey: $KEY" -H "Authorization: Bearer $KEY")"
    [ "$code" = "200" ] && { echo "  ready"; break; }
    sleep 1
  done

  echo "▶ Seeding demo data…"
  ( cd backend && "$VENV_PY" -m db.seed_staging ) || { echo "✗ seed failed"; exit 1; }

  # Optional rich local dataset (#363): opt-in via SEED_RICH=1.
  if [ "${SEED_RICH:-0}" = "1" ]; then
    echo "▶ Seeding rich local dataset (SEED_RICH=1)…"
    ( cd backend && SUPABASE_DB_URL="$LOCAL_DB_URL" "$VENV_PY" -m db.seed_local_rich ) \
      || { echo "✗ rich seed failed"; exit 1; }
  fi
}
