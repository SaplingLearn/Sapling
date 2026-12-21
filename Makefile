# Sapling — repo-level entry points.
#
# E2E stack (#384): one command to boot / tear down the whole local test stack —
# Supabase (rootless Podman or Docker) → migrations → seed → uvicorn backend →
# test-profile Next production build — health-checked end to end. Every run
# boots in a numbered E2E SLOT with its own ports and Supabase project
# (scripts/lib/e2e-slot.sh), never on the dev app's :3000/:5000, so runs can go
# side by side. `make e2e` claims a free slot and does up → suite → down.
# See docs/local-supabase.md ("One-command E2E stack").
#
# E2E exploration (#399): boot that stack, hand a Playwright-MCP-armed Claude
# agent the explorer prompt, then run the oracle CLI. See docs/e2e-exploration.md.
#
# Staging -> production promotion (#516): preflight, migrate prod, confirm,
# merge main->production, wait for the deploy, smoke. One prompt, at the merge.
# See backend/promotion/README.md.
#
# Database backup (Trov #114): pg_dump (custom format, schema + data) of one
# environment into the gitignored backups/. `make promote` takes the same dump
# of production automatically before migrating. See backend/promotion/README.md.

.PHONY: e2e e2e-up e2e-down sec sec-up sec-down explore explore-down gallery-shots promote backup-db

# A whole cycle in a free slot: up → Playwright suite + oracles → down.
# A subset: scripts/e2e-cycle.sh -- bash -c 'cd frontend && npx playwright test e2e/quiz*.spec.ts'
# SHARDS=N (opt-in, up to 5): the suite split across N slots at once, each its
# own cycle, with one merged report (scripts/e2e-shards.sh). It says what the
# run takes (about 2 GB of memory a slot) and asks first; YES=1 skips the
# question. Without SHARDS, one cycle as ever.
# Either way it prints a live view's URL (http://127.0.0.1:319x, opened when at
# a terminal; E2E_LIVE=0 turns it off): scripts/e2e-live/.
e2e:
	$(if $(SHARDS),scripts/e2e-shards.sh $(SHARDS) $(if $(YES),--yes),scripts/e2e-cycle.sh)

# Hold a stack in a free slot (a background cycle owns it) / stop it.
e2e-up:
	@scripts/e2e-cycle.sh --background

e2e-down:
	@scripts/e2e-cycle.sh --stop

# Security range (docs/security/sec-range.md): the same stack in its `sec`
# profile (hardened flags, production rate limits, the worker, trust-boundary
# personas). `make sec` runs the access matrix + oracles and tears down;
# `make sec-up` holds it for an attacker (an agent, ZAP, you) to work against.
sec:
	E2E_PROFILE=sec scripts/e2e-cycle.sh -- scripts/sec-range/run.sh

sec-up:
	@E2E_PROFILE=sec scripts/e2e-cycle.sh --background

sec-down:
	scripts/e2e-cycle.sh --stop

# Capture the /gallery product screenshots (local only; runs in a free E2E slot).
gallery-shots:
	scripts/gallery-shots.sh

explore:
	scripts/explore.sh

explore-down:
	scripts/explore.sh down

promote:
	cd backend && venv/bin/dotenv -f .env.production run -- venv/bin/python -m promotion $(ARGS)

# make backup-db ENV=<staging|prod|local>. prod/staging read SUPABASE_DB_URL
# from the same env file `make promote` / the db/ scripts use; local is the
# local Supabase stack's fixed DB (scripts/local-db-reset.sh; the port comes
# from supabase/config.toml via scripts/lib/supabase-ports.sh, with
# SUPABASE_DB_PORT overriding it for a slot), never .env, so ENV=local cannot
# dump a remote.
backup-db:
	@case "$(ENV)" in \
	  prod) cd backend && venv/bin/dotenv -f .env.production run -- venv/bin/python -m promotion.backup --env prod ;; \
	  staging) cd backend && venv/bin/dotenv -f .env.staging run -- venv/bin/python -m promotion.backup --env staging ;; \
	  local) port="$${SUPABASE_DB_PORT:-$$(bash scripts/lib/supabase-ports.sh db)}" || exit 1; \
	    cd backend && SUPABASE_DB_URL="postgresql://postgres:postgres@127.0.0.1:$$port/postgres" venv/bin/python -m promotion.backup --env local ;; \
	  *) echo "usage: make backup-db ENV=<staging|prod|local>" >&2; exit 2 ;; \
	esac
