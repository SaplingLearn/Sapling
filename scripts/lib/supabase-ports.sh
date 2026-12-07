#!/usr/bin/env bash
# shellcheck shell=bash
#
# supabase/config.toml is the ONE source of truth for the local Supabase ports
# (#594). This reads them out of it so nothing else has to hardcode one.
#
# The ports used to be literals in five other places — scripts/lib/e2e-slot.sh,
# scripts/local-up.sh, scripts/local-db-reset.sh, this directory's
# local-common.sh and the Makefile — all of which matched config.toml only by
# coincidence. They drift the moment anyone renumbers the band, which
# scripts/e2e-up.sh's own header documents as the no-admin workaround on a
# Windows box whose ephemeral range swallows TCP 54288-54788. The failure mode
# is a connection refused, or worse, a connection to the WRONG database.
#
# Usage — sourced (bash):
#
#   source "$REPO_ROOT/scripts/lib/supabase-ports.sh"
#   api="$(supabase_port api)"            # [api] port
#   db="$(supabase_port db)"              # [db] port
#   shadow="$(supabase_port db shadow_port)"
#   supabase_port api "" "$other/config.toml"   # a copy of the config
#
# Usage — executed (anything, including a Makefile recipe under /bin/sh):
#
#   bash scripts/lib/supabase-ports.sh db
#
# Every lookup FAILS LOUDLY: a missing config, a missing section, a missing key
# or a value that is not a bare integer all print why on stderr and return
# non-zero. Nothing here falls back to a literal, because a guess that happens
# to be right most of the time is exactly what this replaces.
#
# $SUPABASE_CONFIG_TOML overrides the file, and is resolved from this script's
# own location so a caller does not have to be in the repo root (or to have set
# $REPO_ROOT) for a lookup to work.

if [ -z "${SUPABASE_CONFIG_TOML:-}" ]; then
  SUPABASE_CONFIG_TOML="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)/supabase/config.toml"
fi

# One port out of config.toml: `supabase_port <section> [key=port] [config]`.
#
# <section> is matched EXACTLY, so `db` never answers with [db.pooler]'s port.
# The parser is the lookup half of scripts/preflight-ports.sh's: whole-line
# comments and a trailing `# comment` are stripped, and TOML's digit separator
# (54_322) is accepted.
supabase_port() {
  local section="${1:-}" key="${2:-port}" config="${3:-$SUPABASE_CONFIG_TOML}" value
  if [ -z "$section" ]; then
    echo "✗ supabase_port: a section is required (e.g. \`supabase_port api\`)" >&2
    return 2
  fi
  if [ ! -r "$config" ]; then
    echo "✗ supabase_port: $config not found or unreadable (run from the repo, or set SUPABASE_CONFIG_TOML)" >&2
    return 1
  fi
  if ! value="$(awk -v want_sec="$section" -v want_key="$key" '
      /^[[:space:]]*#/ { next }
      /^[[:space:]]*\[/ {
        sec = $0
        sub(/^[[:space:]]*\[/, "", sec)
        sub(/\].*$/, "", sec)
        next
      }
      index($0, "=") == 0 { next }
      {
        k = $0; sub(/[[:space:]]*=.*$/, "", k); gsub(/[[:space:]]/, "", k)
        if (sec != want_sec || k != want_key) next
        v = $0; sub(/^[^=]*=[[:space:]]*/, "", v)
        sub(/[[:space:]]*#.*$/, "", v); gsub(/[[:space:]]/, "", v)
        gsub(/_/, "", v)                       # TOML allows 54_322
        print v
        exit
      }
    ' "$config")"; then
    echo "✗ supabase_port: could not parse $config" >&2
    return 1
  fi
  if [ -z "$value" ]; then
    echo "✗ supabase_port: no \`$key\` key under [$section] in $config" >&2
    echo "  (a renamed section or key means the scripts reading it must be updated too)" >&2
    return 1
  fi
  case "$value" in
    *[!0-9]*)
      echo "✗ supabase_port: [$section] $key = '$value' in $config is not a bare integer" >&2
      return 1
      ;;
  esac
  printf '%s\n' "$value"
}

# The drift guard: two ports that must agree, and a loud failure when they do
# not. `supabase_assert_port <label> <expected> <actual> [hint]`.
#
# Used where a port is DERIVED rather than read — a slot's +100·N arithmetic, an
# override in the environment — so the derived value is still checked against
# the config the stack actually boots from instead of being trusted.
supabase_assert_port() {
  local label="$1" expected="$2" actual="$3" hint="${4:-}"
  [ "$expected" = "$actual" ] && return 0
  echo "✗ Supabase port drift: $label is $expected but its config.toml says $actual." >&2
  [ -n "$hint" ] && echo "  $hint" >&2
  echo "  Refusing to continue: the scripts and the stack would point at different ports," >&2
  echo "  which connects to the wrong database rather than failing to connect." >&2
  return 1
}

# Executed rather than sourced: print one port, for callers that are not bash
# (the Makefile's recipes run under /bin/sh).
if [ "${BASH_SOURCE[0]}" = "${0}" ]; then
  set -uo pipefail
  supabase_port "$@"
fi
