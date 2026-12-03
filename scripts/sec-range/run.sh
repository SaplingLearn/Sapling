#!/usr/bin/env bash
# The command `make sec` runs inside its cycle (docs/security/sec-range.md):
# the access matrix, then the E2E oracles, against the slot's stack. Runs from
# the repo root with the cycle's slot URLs exported (E2E_BACKEND_URL, …).
#
# Exit: 0 clean, 1 findings, 2 infra (the worse of the two runs). Reports land
# in .e2e/sec-matrix.json and .e2e/sec-oracles.json.
set -uo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$REPO_ROOT/backend" || exit 2
PY="venv/bin/python"
[ -x "$PY" ] || PY="venv/Scripts/python.exe"
[ -x "$PY" ] || { echo "✗ backend/venv not found"; exit 2; }
: "${E2E_BACKEND_URL:?run me through make sec (the cycle exports E2E_BACKEND_URL)}"

# A run that dies before writing its report must not leave the last run's
# report standing in for it.
rm -f "$REPO_ROOT/.e2e/sec-matrix.json" "$REPO_ROOT/.e2e/sec-oracles.json"

echo "▶ Access matrix (python -m sec_range)…"
"$PY" -m sec_range --base-url "$E2E_BACKEND_URL" --json-out "$REPO_ROOT/.e2e/sec-matrix.json"
matrix=$?

echo "▶ Oracles (python -m e2e_oracles)…"
"$PY" -m e2e_oracles --json >"$REPO_ROOT/.e2e/sec-oracles.json"
oracles=$?
"$PY" -c 'import json,sys; d=json.load(open(sys.argv[1])); print("  %d oracle finding(s)" % d["count"])' \
  "$REPO_ROOT/.e2e/sec-oracles.json" || echo "  (no oracle report: see the oracles' output above)"

rc=$matrix
[ "$oracles" -gt "$rc" ] && rc=$oracles
echo "▶ sec range: matrix exit $matrix, oracles exit $oracles → $rc"
exit "$rc"
