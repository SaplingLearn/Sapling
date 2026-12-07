# shellcheck shell=bash
# The `sec` profile of the E2E stack (docs/security/sec-range.md). Sourced by
# scripts/e2e-up.sh when E2E_PROFILE=sec, BEFORE it reads the model mode, so
# everything here is an export the rest of e2e-up sees. Every value respects
# one the caller already exported, so a single run can flip any of them.
#
# The default lane relaxes the stack for test throughput (raised rate limits,
# no worker, the hardening flags at their "off" default). The range does the
# opposite: it runs the hardened configuration, the one attacks should be
# measured against, with production's rate limits (e2e-up skips its raises
# under this profile).

# Deterministic and free by default: the scripted function-mode seam, the same
# handlers the E2E lane uses. Export SAPLING_MODEL_MODE=real (and a capped
# ANTHROPIC_API_KEY in backend/.env) for a prompt-injection run against Clov.
export SAPLING_MODEL_MODE="${SAPLING_MODEL_MODE:-function}"
if [ "$SAPLING_MODEL_MODE" = "function" ]; then
  export SAPLING_FUNCTION_HANDLERS="${SAPLING_FUNCTION_HANDLERS:-agents.function_handlers_e2e}"
fi

# The job worker runs beside the backend, so the queued upload/index/sync
# paths are the ones under attack (jobs_queue is on below).
export E2E_WORKER="${E2E_WORKER:-1}"

# The hardening flags, through their generic env override (SAPLING_FLAG_<KEY>,
# services/feature_flags.py), on the side production is converging on.
# db_user_scope=enforce runs every request's PostgREST calls as the student,
# so RLS is part of what an attack has to get past.
sec_flag() {
  local var="SAPLING_FLAG_$1"
  export "$var=${!var:-$2}"
  echo "  ℹ $var=${!var}"
}
echo "▶ sec profile: hardened flags, production rate limits, job worker on"
sec_flag JOBS_QUEUE on
sec_flag DB_USER_SCOPE enforce
sec_flag ASYNC_DB_CLIENT on
sec_flag STATELESS_RATE_LIMIT on
sec_flag STATELESS_LOCKS on
sec_flag STATELESS_TUTOR_SESSIONS on
sec_flag OPEN_ACCESS off
unset -f sec_flag

# The trust-boundary personas (backend/db/seed_sec_personas.py) are seeded on
# top of the rich dataset after migrate. The rich seed is what they extend.
export SEED_RICH=1
export SEED_SEC_PERSONAS=1
