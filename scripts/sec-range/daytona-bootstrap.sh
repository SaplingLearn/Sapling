#!/usr/bin/env bash
# Boot the security range (docs/security/sec-range.md) in a fresh Linux box:
# a Daytona sandbox driven through Trov's sandbox_* tools, or any Ubuntu VM.
# Idempotent: each step is skipped when already done, so a re-run after a
# failure picks up where it stopped.
#
#   scripts/sec-range/daytona-bootstrap.sh          # install, then make sec-up (held)
#   scripts/sec-range/daytona-bootstrap.sh --run    # install, then make sec (matrix + oracles, then down)
#
# Needs: Docker, or apt + sudo to install it (local Supabase runs in
# containers); about 4 CPUs and 8 GiB of memory (Supabase alone holds ~5 GiB),
# and ~10 GiB of disk for the venv, node_modules and a Next build plus
# Supabase's ~3 GB of images. In Daytona that is a `large` sandbox
# (daytona-large: 4 CPU / 8 GiB / 10 GiB): its /var/lib/docker is on the
# host's volume, so the images do not count against the 10 GiB. Outbound network
# to the package registries, GitHub releases and the container registries
# Supabase pulls from. It installs, when missing: uv (and Python 3.13 through
# it), Node 22, the Supabase CLI at the version CI pins.
#
# NEVER point this at real keys: backend/.env is the local example file with
# dummy model keys, the same as CI's E2E lane.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$REPO_ROOT"

MODE=hold
[ "${1:-}" = "--run" ] && MODE=run

SUPABASE_CLI_VERSION="2.116.0"   # .github/workflows/e2e.yml (supabase/setup-cli)
NODE_MAJOR="22"
SUDO=""
[ "$(id -u)" -ne 0 ] && command -v sudo >/dev/null 2>&1 && SUDO="sudo"
BIN="$HOME/.local/bin"
mkdir -p "$BIN"
# /usr/sbin: Debian keeps dockerd there and leaves it off a non-root user's
# PATH, so `command -v dockerd` missed the daemon apt had just installed and
# the first Daytona boot stopped at "no Docker daemon" (audit 12-03, phase 4).
export PATH="$BIN:$PATH:/usr/sbin:/sbin"

step() { echo; echo "▶ $*"; }

# ── Docker ───────────────────────────────────────────────────────────────────
step "Docker daemon"
# Daytona's default image (Debian, passwordless sudo, full capabilities under
# sudo) has no Docker but can run one: install it, start dockerd, open its
# socket to the sandbox user. The box is disposable, so a world-writable
# socket costs nothing a re-login into the docker group would buy.
if ! command -v dockerd >/dev/null 2>&1 && command -v apt-get >/dev/null 2>&1 \
   && { [ "$(id -u)" -eq 0 ] || [ -n "$SUDO" ]; }; then
  echo "  installing docker.io…"
  $SUDO apt-get update -qq
  $SUDO env DEBIAN_FRONTEND=noninteractive apt-get install -y -qq docker.io >/dev/null
fi
if ! $SUDO docker info >/dev/null 2>&1 && command -v dockerd >/dev/null 2>&1; then
  echo "  starting dockerd…"
  ($SUDO dockerd >/tmp/dockerd.log 2>&1 &)
  for _ in $(seq 1 30); do $SUDO docker info >/dev/null 2>&1 && break; sleep 1; done
fi
if ! $SUDO docker info >/dev/null 2>&1; then
  echo "✗ no Docker daemon. Create the sandbox from a Docker-capable image/snapshot"
  echo "  (Docker-in-Docker), or run this on a machine with Docker. dockerd log: /tmp/dockerd.log"
  exit 1
fi
if [ "$(id -u)" -ne 0 ] && ! docker ps >/dev/null 2>&1; then
  [ -n "$SUDO" ] && $SUDO chmod 666 /var/run/docker.sock
  docker ps >/dev/null 2>&1 || { echo "✗ docker needs root here: add $(id -un) to the docker group"; exit 1; }
fi
export CONTAINER_CMD=docker
echo "  ✓ $(docker version --format '{{.Server.Version}}')"

# ── Python 3.13 (via uv) + backend venv ──────────────────────────────────────
step "Python 3.13 + backend venv"
if ! command -v uv >/dev/null 2>&1; then
  curl -LsSf https://astral.sh/uv/install.sh | env UV_INSTALL_DIR="$BIN" INSTALLER_NO_MODIFY_PATH=1 sh
fi
# The patch release the image runs (backend/Dockerfile), not whichever 3.13
# this uv resolves: the audit's range ran 3.13.11 against the image's 3.13.18
# and ranked AUD-P5-10 on behaviour production's interpreter does not have.
PY_VERSION="$(sed -n 's/^FROM python:\([0-9][0-9.]*\)-slim.*/\1/p' backend/Dockerfile | head -n1)"
PY_VERSION="${PY_VERSION:-3.13}"
if [ ! -x backend/venv/bin/python ]; then
  uv python install "$PY_VERSION"
  uv venv --python "$PY_VERSION" --seed backend/venv
fi
backend/venv/bin/pip install --quiet --require-hashes -r backend/requirements.lock
[ -f backend/.env ] || cp backend/.env.local.example backend/.env
echo "  ✓ $(backend/venv/bin/python --version)"

# ── Node 22 + frontend deps ──────────────────────────────────────────────────
step "Node $NODE_MAJOR + frontend deps"
if ! command -v node >/dev/null 2>&1 || [ "$(node -p 'process.versions.node.split(".")[0]')" != "$NODE_MAJOR" ]; then
  arch="$(uname -m)"; case "$arch" in x86_64) arch=x64 ;; aarch64) arch=arm64 ;; esac
  ver="$(curl -fsSL https://nodejs.org/dist/index.json | backend/venv/bin/python -c \
    "import json,sys; print(next(r['version'] for r in json.load(sys.stdin) if r['version'].startswith('v$NODE_MAJOR.')))")"
  curl -fsSL "https://nodejs.org/dist/$ver/node-$ver-linux-$arch.tar.xz" | tar -xJ -C "$HOME/.local"
  ln -sf "$HOME/.local/node-$ver-linux-$arch/bin/"* "$BIN/"
  hash -r
fi
# frontend/.npmrc pins npm 10.9.x (engine-strict); Node 22 ships it.
( cd frontend && npm ci --no-audit --no-fund )
echo "  ✓ node $(node --version), npm $(npm --version)"

# ── Supabase CLI ─────────────────────────────────────────────────────────────
step "Supabase CLI $SUPABASE_CLI_VERSION"
if ! supabase --version 2>/dev/null | grep -q "$SUPABASE_CLI_VERSION"; then
  arch="$(uname -m)"; case "$arch" in x86_64) arch=amd64 ;; aarch64) arch=arm64 ;; esac
  curl -fsSL "https://github.com/supabase/cli/releases/download/v$SUPABASE_CLI_VERSION/supabase_linux_$arch.tar.gz" \
    | tar -xz -C "$BIN" supabase
fi
echo "  ✓ supabase $(supabase --version)"

# ── The range ────────────────────────────────────────────────────────────────
# Dummy model keys, as CI's E2E lane: function mode never dials a model, and a
# real-mode run must be a deliberate edit of backend/.env with a capped key.
export GEMINI_API_KEY="${GEMINI_API_KEY:-e2e-dummy-key-no-billing}"
export ANTHROPIC_API_KEY="${ANTHROPIC_API_KEY:-e2e-dummy-key-no-billing}"

if [ "$MODE" = run ]; then
  step "make sec (boot, access matrix + oracles, tear down)"
  make sec
else
  step "make sec-up (held; stop with make sec-down)"
  make sec-up
  # shellcheck source=/dev/null
  [ -f .e2e/env.sh ] && source .e2e/env.sh
  cat <<EOF

✅ Security range is up.
   frontend  ${E2E_FRONTEND_URL:-see .e2e/stack.json}
   backend   ${E2E_BACKEND_URL:-see .e2e/stack.json}
   In a Daytona sandbox, open the frontend through a preview URL for its port
   (Trov: sandbox_preview_url). Sign in as a persona with
   POST \$E2E_BACKEND_URL/api/auth/test-login {"user_id": "sec-user-outsider"}
   (personas: backend/sec_range/personas.py). Matrix any time:
   cd backend && venv/bin/python -m sec_range --base-url \$E2E_BACKEND_URL
EOF
fi
