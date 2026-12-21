/**
 * The ONE place Playwright touches the database (#385) — journeys never
 * hand-roll SQL plumbing. Direct Postgres via the `pg` devDependency (there
 * is no host `psql` in the documented setup; repo scripts run psql inside
 * the Supabase container, which the harness can't assume).
 *
 * Per-test isolation mirrors the #397 pytest integration fixtures
 * (backend/tests/integration/conftest.py — the authority for this pattern):
 * TRUNCATE every mutable public table RESTART IDENTITY CASCADE, preserving
 * the reference/catalog layer via a denylist, then restore the rich seed
 * baseline (db/seed_local_rich.py, deterministic `rich-*` ids).
 *
 * Safety (mirrors #397's non-negotiable): the truncate runs over a direct
 * Postgres connection, bypassing PostgREST entirely — so before any
 * connection opens, the DB URL host must be EXACTLY loopback. Raise loudly,
 * never skip: a silent skip would read as "safe" while a misconfigured
 * E2E_DB_URL wiped whatever it pointed at.
 */
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";

import { Client } from "pg";

const execFileAsync = promisify(execFile);

/**
 * The stack's Postgres and PostgREST: the env (E2E_DB_URL, exported by
 * scripts/e2e-cycle.sh), else .e2e/stack.json (the last `make e2e-up`). Never
 * the classic :54322: that is the DEV database, so with no slot booted DB_URL
 * stays empty and every connection is refused.
 *
 * Resolved here rather than imported from ./stack: e2e/figma/reset-db.ts loads
 * this module under plain Node ESM, which cannot resolve an extensionless
 * relative import.
 */
function readStackManifest(): { dbUrl?: string; supabaseUrl?: string } {
  try {
    const file = path.resolve(__dirname, "..", "..", "..", ".e2e", "stack.json");
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return {};
  }
}
const STACK = readStackManifest();
// Both URLs come from ONE source, so the reseed never pairs one slot's
// Postgres with another's PostgREST: a cycle exports E2E_DB_URL together with
// its SUPABASE_URL; without it, the manifest names both. An ambient
// SUPABASE_URL (a dev shell's) is never mixed with the manifest's database.
const FROM_ENV = Boolean(process.env.E2E_DB_URL?.trim());
const DB_URL = FROM_ENV ? process.env.E2E_DB_URL!.trim() : STACK.dbUrl || "";
/** The stack's PostgREST URL (for a Python fixture: pass it explicitly, never
 *  leave it to backend/.env, which names the dev database). */
export const SUPABASE_URL = FROM_ENV
  ? process.env.SUPABASE_URL?.trim() || (STACK.dbUrl === DB_URL ? STACK.supabaseUrl || "" : "")
  : STACK.supabaseUrl || "";

// Exact-match loopback hosts — deliberately stricter than a substring check,
// so `postgresql://…@127.0.0.1.evil.com/…` is rejected (same rationale as
// backend/tests/integration/conftest.py::_db_url_is_local).
const LOCAL_DB_HOSTS = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);

function requireLocalDbUrl(url: string): void {
  if (!url) {
    throw new Error(
      "REFUSING to open the E2E Postgres connection: no E2E stack (E2E_DB_URL unset, no " +
        ".e2e/stack.json). The classic 127.0.0.1:54322 is the DEV database, and " +
        "the per-test reset truncates it. Boot a slot first (scripts/e2e-cycle.sh or make e2e-up).",
    );
  }
  let host = "";
  try {
    host = new URL(url).hostname.trim().toLowerCase();
  } catch {
    host = "";
  }
  if (!LOCAL_DB_HOSTS.has(host)) {
    throw new Error(
      "REFUSING to open the E2E Postgres connection: DB URL host is not local " +
        `(got ${JSON.stringify(url)}). The truncate isolation bypasses PostgREST ` +
        "and would wipe whatever this points at. Point E2E_DB_URL at the local " +
        "E2E stack (an E2E slot's Postgres, 127.0.0.1) or unset it.",
    );
  }
}

/**
 * Tables the reset must NOT truncate: the migration ledger plus
 * migration-seeded reference/catalog tables that `seed_local_rich` does not
 * restore (or re-upserts idempotently). KEEP IN SYNC with
 * backend/tests/integration/conftest.py::_TRUNCATE_DENYLIST — that list is
 * the authority; a new migration-seeded reference table must be added in
 * both places or its rows vanish on the first reset.
 */
const TRUNCATE_DENYLIST = [
  "schema_migrations",
  "terms",
  "roles",
  "achievements",
  "achievement_triggers",
  "cosmetics",
  "schools",
  "courses",
  "course_offerings",
  "growth_stages",
  "xp_rules",
  "ai_tiers",
  "journal_articles",
];

// One DO block = one statement: enumerate the mutable public tables and
// truncate them together, so mutual FKs among the targets can't order-fail
// and CASCADE only ever reaches tables that are themselves targets.
const TRUNCATE_SQL = `
DO $$
DECLARE
  targets text;
BEGIN
  SELECT string_agg(format('%I', tablename), ', ')
    INTO targets
    FROM pg_tables
   WHERE schemaname = 'public'
     AND tablename NOT IN (${TRUNCATE_DENYLIST.map((t) => `'${t}'`).join(", ")});
  IF targets IS NOT NULL THEN
    EXECUTE 'TRUNCATE ' || targets || ' RESTART IDENTITY CASCADE';
  END IF;
END
$$;
`;

async function withDb<T>(fn: (client: Client) => Promise<T>): Promise<T> {
  requireLocalDbUrl(DB_URL);
  const client = new Client({ connectionString: DB_URL });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

/** Truncate all mutable tables (catalog layer preserved via the denylist). */
export async function truncateMutable(): Promise<void> {
  await withDb((client) => client.query(TRUNCATE_SQL));
}

/**
 * The backend venv's interpreter. $E2E_SEED_PYTHON wins (scripts/e2e-cycle.sh
 * exports it for its slot, and .e2e/env.sh carries it; CI can pin one);
 * otherwise take whichever layout is actually on disk — a POSIX venv puts the
 * interpreter in bin/, a Windows venv in Scripts/python.exe. The bin/ fallback
 * alone failed every spec in reseedBaseline on Git Bash (#532 blocker 3). Same
 * resolution as $VENV_PY in scripts/lib/local-common.sh; falling back to the
 * POSIX path when neither exists keeps the "no venv" error familiar.
 *
 * Resolved here rather than shared from ./stack for the reason
 * readStackManifest gives above: e2e/figma/reset-db.ts loads this module under
 * plain Node ESM. support/decrypt.ts keeps the same copy.
 */
function venvPython(backendDir: string): string {
  const pinned = process.env.E2E_SEED_PYTHON?.trim();
  if (pinned) return pinned;
  const posix = path.join(backendDir, "venv", "bin", "python");
  const windows = path.join(backendDir, "venv", "Scripts", "python.exe");
  if (fs.existsSync(posix)) return posix;
  if (fs.existsSync(windows)) return windows;
  return posix;
}

/**
 * Restore the rich seed baseline by running the canonical seeder — not a
 * reimplementation: `db/seed_local_rich.py` owns the dataset (encrypted
 * columns included, which plain SQL could not reproduce). Runs the backend
 * venv's python from backend/ so backend/.env (local Supabase URL + keys,
 * ENCRYPTION_KEY) is picked up, exactly like `make e2e-up`'s seed step.
 */
export async function reseedBaseline(): Promise<void> {
  const repoRoot = path.resolve(__dirname, "..", "..", "..");
  const backendDir = path.join(repoRoot, "backend");
  const python = venvPython(backendDir);
  try {
    await execFileAsync(python, ["-m", "db.seed_local_rich"], {
      cwd: backendDir,
      timeout: 120_000,
      // The stack's DB, explicitly: left to backend/.env, the seeder would
      // write to the dev database whenever the harness targets an E2E slot.
      env: { ...process.env, SUPABASE_DB_URL: DB_URL, SUPABASE_URL },
    });
  } catch (err) {
    const e = err as { stdout?: string; stderr?: string; message?: string };
    throw new Error(
      `re-seed failed (${python} -m db.seed_local_rich):\n` +
        `${e.stderr || e.stdout || e.message}`,
    );
  }
}

/**
 * Per-test DB isolation (#385): truncate + re-seed BEFORE each test, so a
 * prior test's writes (or a crash) can never leak forward. Wired up as an
 * automatic fixture in e2e/support/fixtures.ts.
 */
export async function resetDb(): Promise<void> {
  await truncateMutable();
  await reseedBaseline();
}

/** Opt-in question assets for the goal-continuation/readiness journeys.
 * Diagnostic/readiness/unavailable run before any learner session; practice
 * runs only after the real probe plan. Unavailable retains protected items
 * without writing priors or other learner records.
 * Canonical Python helpers encrypt/hash the asset variants. This writes no
 * attempts, evidence, releases or earned proficiency; the .99 initial prior is
 * a test input expressly challenged by subsequent real route grading. */
export async function seedGoalContinuationItems(stage: "diagnostic" | "practice" | "readiness" | "unavailable"): Promise<void> {
  requireLocalDbUrl(DB_URL);
  const backendDir = path.resolve(__dirname, "..", "..", "..", "backend");
  const python = process.env.E2E_SEED_PYTHON?.trim() || path.join(backendDir, "venv", "bin", "python");
  await execFileAsync(python, ["-m", "scripts.seed_learning_goal_journey", stage], {
    cwd: backendDir,
    timeout: 30_000,
  });
}

/**
 * Switch a feature flag for ONE student (#620's per-user rule) straight in
 * `feature_flag_targets` — the rule the admin flags API writes, without an
 * admin session. The flag row is created "off" by default when the per-test
 * reset left none (it truncates both tables), so only this student is on.
 * The stack's flag cache TTL is 0, so the next request reads the rule.
 * Cleanup is the per-test reset.
 */
export async function setUserFlag(key: string, userId: string, variant: string): Promise<void> {
  await withDb(async (client) => {
    await client.query(
      `INSERT INTO feature_flags (key, default_variant) VALUES ($1, 'off')
       ON CONFLICT (key) DO NOTHING`,
      [key],
    );
    await client.query(
      `INSERT INTO feature_flag_targets (flag_key, target_type, target_id, variant)
       VALUES ($1, 'user', $2, $3)
       ON CONFLICT (flag_key, target_type, target_id) DO UPDATE SET variant = EXCLUDED.variant`,
      [key, userId, variant],
    );
  });
}

/**
 * Set a flag's DEFAULT variant for everyone (a global flag such as
 * `open_access`, where per-user rules do not apply), straight in
 * `feature_flags`. The stack's flag cache TTL is 0, so the next request reads
 * it. Cleanup is the per-test reset (it truncates `feature_flags`).
 */
export async function setFlagDefault(key: string, variant: string): Promise<void> {
  await withDb((client) =>
    client.query(
      `INSERT INTO feature_flags (key, default_variant) VALUES ($1, $2)
       ON CONFLICT (key) DO UPDATE SET default_variant = EXCLUDED.default_variant`,
      [key, variant],
    ),
  );
}

/**
 * A launch promo card (/card, backend services/promo_cards) for `code`, as
 * `scripts/create_promo_card.py` / Admin → Promos make one: only the code's
 * sha256 is stored. `code` "launch-card" is the bare /card link. Cleanup is
 * the per-test reset.
 */
export async function createPromoCard(
  code: string,
  opts: { tier?: string; premiumSlots?: number; premiumClaimed?: number; active?: boolean } = {},
): Promise<void> {
  const codeHash = createHash("sha256").update(code).digest("hex");
  await withDb((client) =>
    client.query(
      `INSERT INTO promo_cards (code_hash, label, tier, premium_slots, premium_claimed, active)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [codeHash, `E2E ${code}`, opts.tier ?? "pro", opts.premiumSlots ?? 100,
       opts.premiumClaimed ?? 0, opts.active ?? true],
    ),
  );
}

/**
 * An onboarded Google account in one of the waitlist gate's states
 * (backend services/open_access.py): `approved` (an admin's yes),
 * `open_gate` (came in through the open gate: `open_access_at` set, not
 * approved, so it has access only while `open_access` is on) or `removed`
 * (neither: an admin took its access away). A fresh id per call, because the
 * backend caches an account's access state for 30 s per process. Cleanup is
 * the per-test reset.
 */
export async function insertAccountInGateState(
  googleId: string,
  state: "approved" | "open_gate" | "removed",
): Promise<string> {
  const userId = `user_${googleId}`;
  await withDb((client) =>
    client.query(
      `INSERT INTO users (id, google_id, is_approved, onboarding_completed, open_access_at)
       VALUES ($1, $2, $3, true, $4)`,
      [userId, googleId, state === "approved", state === "open_gate" ? new Date().toISOString() : null],
    ),
  );
  return userId;
}

/** Spec §13 A138's journey assets: for each seeded loop concept, three
 *  `mc_reason` check items (`rich-check-<slug>-mc-pq1` d1, `-pq2` d1, `-pq3`
 *  d2; options A–D, B correct) written by the canonical Python helper
 *  (`scripts.seed_learning_teach_prompts`: encrypted columns, hashes). Run AFTER the
 *  probe, like the goal journeys' practice stage, so the check-in still sees
 *  only the seeded free-text items; the segment's guess then has a fresh,
 *  multiple-choice pool to draw from. Writes no learner rows. */
export async function seedTeachPromptItems(): Promise<void> {
  requireLocalDbUrl(DB_URL);
  const backendDir = path.resolve(__dirname, "..", "..", "..", "backend");
  const python = process.env.E2E_SEED_PYTHON?.trim() || path.join(backendDir, "venv", "bin", "python");
  await execFileAsync(python, ["-m", "scripts.seed_learning_teach_prompts"], {
    cwd: backendDir,
    timeout: 30_000,
  });
}

/** W1.3 close-beat journey: one fresh free + teachback per loop concept after
 *  the diagnostic (probe keeps a single practice reserve). Run AFTER the probe
 *  so check-in still sees only the rich free-text bank; Check me then has a
 *  generative pool for LOOP_CHECKS_PER_CONCEPT=2. Writes no learner rows. */
export async function seedCloseBeatItems(): Promise<void> {
  requireLocalDbUrl(DB_URL);
  const backendDir = path.resolve(__dirname, "..", "..", "..", "backend");
  const python = process.env.E2E_SEED_PYTHON?.trim() || path.join(backendDir, "venv", "bin", "python");
  await execFileAsync(python, ["-m", "scripts.seed_learning_close_beat"], {
    cwd: backendDir,
    timeout: 30_000,
  });
}

/** Opt-in synthetic assets for the W1.3 close-beat and W2.3 reason-before-submit
 * journeys: `python -m scripts.seed_learning_check_beats <stage>` adds concepts
 * whose check formats the journey controls (through the graph writer and the
 * encrypted check-item write) and one teach-phase session planned on them,
 * printing the ids the journey drives the real UI with. Local stack only. */
export async function seedCheckBeats(stage: "close" | "reason"): Promise<Record<string, unknown>> {
  requireLocalDbUrl(DB_URL);
  const backendDir = path.resolve(__dirname, "..", "..", "..", "backend");
  const python = process.env.E2E_SEED_PYTHON?.trim() || path.join(backendDir, "venv", "bin", "python");
  const { stdout } = await execFileAsync(python, ["-m", "scripts.seed_learning_check_beats", stage], {
    cwd: backendDir,
    timeout: 30_000,
  });
  const lines = stdout.trim().split("\n");
  return JSON.parse(lines[lines.length - 1]) as Record<string, unknown>;
}

/** Opt-in synthetic assets for the varied-practice journeys (spec §13 A140,
 * A141): `python -m scripts.seed_learning_varied_practice <stage>` through the
 * canonical app writers (graph writer, encrypted check-item write), printing
 * the ids the journey drives the real routes with. Local stack only. */
export async function seedVariedPractice(stage: "varied" | "multi"): Promise<Record<string, unknown>> {
  requireLocalDbUrl(DB_URL);
  const backendDir = path.resolve(__dirname, "..", "..", "..", "backend");
  const python = process.env.E2E_SEED_PYTHON?.trim() || path.join(backendDir, "venv", "bin", "python");
  const { stdout } = await execFileAsync(python, ["-m", "scripts.seed_learning_varied_practice", stage], {
    cwd: backendDir,
    timeout: 30_000,
  });
  const lines = stdout.trim().split("\n");
  return JSON.parse(lines[lines.length - 1]) as Record<string, unknown>;
}

/**
 * Raw-SQL readback for journey assertions (#392): journeys write through the
 * app and assert directly against Postgres (the #397 posture), so the read
 * must bypass PostgREST/the API entirely. Parameterized ($1, $2, …) SELECTs
 * only — mutations stay the fixtures' job. Runs behind the same
 * loopback-host guard as the reset.
 */
export async function queryRaw(
  sql: string,
  params: unknown[] = [],
): Promise<Record<string, unknown>[]> {
  return withDb(async (client) => (await client.query(sql, params)).rows);
}

/**
 * Mark a student's stored quiz v2 items as verified and keyed from course
 * material.
 *
 * Only a verified item whose key was written from course material is
 * evidence (Trov #175, `services/quiz_v2/evidence.py::exclusions`). The
 * function-mode stack has no retrieval, so the scripted writer's items are
 * stored `gate: practice`, `key_source: ungrounded`, and rightly move
 * nothing. A journey that covers the path a student is on
 * (answer, evidence, mastery line) stores what a real generation over the
 * course's material stores, here, after the items exist and before the
 * answer.
 */
export async function markQuizV2ItemsCourseMaterial(userId: string): Promise<void> {
  await withDb(async (client) => {
    await client.query(
      "update quiz_v2_items i set generation_meta = "
      + "coalesce(i.generation_meta, '{}'::jsonb) "
      + "|| '{\"key_source\": \"course_material\", \"gate\": \"verified\"}'::jsonb "
      + "from quiz_v2_sessions s where s.id = i.session_id and s.user_id = $1",
      [userId],
    );
  });
}


/**
 * Insert a users row exactly as a first Google sign-in leaves it (#715):
 * `user_<google id>` id, google_id set, approved, NOT onboarded, no profile.
 * That is the account shape the local-seed watcher
 * (backend/services/local_seed_watcher.py) copies the sample dataset onto —
 * real OAuth cannot be driven headlessly, so local-seed.spec.ts creates the
 * row here and gets it a session through test-login. Cleanup is the per-test
 * reset: `users` (and every row the seed hangs off it) is not in the
 * TRUNCATE_DENYLIST, so the next test starts without it.
 */
export async function insertGoogleAccount(userId: string, googleId: string): Promise<void> {
  if (!userId.startsWith("user_")) {
    throw new Error(`insertGoogleAccount: ${userId} is not a user_<google id> account id`);
  }
  await withDb((client) =>
    client.query(
      `INSERT INTO users (id, google_id, is_approved, onboarding_completed)
       VALUES ($1, $2, true, false)`,
      [userId, googleId],
    ),
  );
}

/**
 * Mint XP the same way the app does — for journeys that need "the user just
 * earned XP" without driving a real quiz/session/upload through the UI
 * (gamification.spec.ts, Task 17).
 *
 * This is a straight port of `backend/services/xp_service.py::award_xp`,
 * NOT a call into the API (there is no XP-grant endpoint — every real award
 * happens as a side effect of some other action). Keep it in lock-step with
 * that module if the award path changes:
 *   1. resolve the amount from `xp_rules` (unless the caller overrides it —
 *      mirrors how achievement rewards pass an explicit `amount`);
 *   2. insert one `xp_events` row keyed on the same idempotency key
 *      (`rule_key:source_type:source_id`, `-` for a missing leg) via
 *      `ON CONFLICT (user_id, idempotency_key) DO NOTHING` (the ledger's
 *      per-student unique key) — the JS equivalent of
 *      catching the Postgres 409 the Python side handles;
 *   3. on a fresh insert (not a duplicate), recompute `users.total_xp` /
 *      `users.level` from the ledger and write them back — `level` walks
 *      the `growth_stages` curve exactly like `services/growth.py::level_for_xp`
 *      (this is why `growth_stages`/`xp_rules` were added to
 *      TRUNCATE_DENYLIST above: they're migration-seeded reference tables
 *      `db/seed_local_rich.py` never re-inserts, so without the denylist
 *      entry every per-test reset would leave both tables empty and this
 *      helper — and the real HeroCard/LeaderboardTab/ActivityTab UI — with
 *      no curve/rules to read).
 */
export async function awardXp(
  userId: string,
  ruleKey: string,
  sourceType: string | null = null,
  sourceId: string | null = null,
  amount?: number,
): Promise<{
  awarded: number;
  totalXp: number;
  level: number;
  leveledUp: boolean;
  duplicate: boolean;
}> {
  return withDb(async (client) => {
    const value = amount ?? (await ruleAmount(client, ruleKey));
    const priorState = await userXpState(client, userId);
    if (value <= 0) {
      return { awarded: 0, totalXp: priorState.totalXp, level: priorState.level, leveledUp: false, duplicate: false };
    }

    const idempotencyKey = `${ruleKey}:${sourceType ?? "-"}:${sourceId ?? "-"}`;
    const inserted = await client.query(
      `INSERT INTO xp_events (user_id, rule_key, amount, source_type, source_id, idempotency_key)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (user_id, idempotency_key) DO NOTHING`,
      [userId, ruleKey, value, sourceType, sourceId, idempotencyKey],
    );
    if (inserted.rowCount === 0) {
      // Already paid out — same as award_xp's 409 branch: report current
      // state, don't touch the cache.
      return { awarded: 0, totalXp: priorState.totalXp, level: priorState.level, leveledUp: false, duplicate: true };
    }

    const totalXp = priorState.totalXp + value;
    const level = await levelForXp(client, totalXp);
    await client.query("UPDATE users SET total_xp = $1, level = $2 WHERE id = $3", [
      totalXp,
      level,
      userId,
    ]);
    return { awarded: value, totalXp, level, leveledUp: level > priorState.level, duplicate: false };
  });
}

async function ruleAmount(client: Client, ruleKey: string): Promise<number> {
  const rows = (
    await client.query<{ amount: number; enabled: boolean }>(
      "SELECT amount, enabled FROM xp_rules WHERE key = $1",
      [ruleKey],
    )
  ).rows;
  if (rows.length === 0 || !rows[0].enabled) return 0;
  return Number(rows[0].amount) || 0;
}

async function userXpState(
  client: Client,
  userId: string,
): Promise<{ totalXp: number; level: number }> {
  const rows = (
    await client.query<{ total_xp: number | null; level: number | null }>(
      "SELECT total_xp, level FROM users WHERE id = $1",
      [userId],
    )
  ).rows;
  if (rows.length === 0) return { totalXp: 0, level: 1 };
  return { totalXp: Number(rows[0].total_xp) || 0, level: Number(rows[0].level) || 1 };
}

/**
 * Mirrors `services/growth.py::level_for_xp` — walk the `growth_stages`
 * curve from level 1, spending XP per band, until it runs out or the
 * terminal (highest `min_level`) band is reached. Bands are read fresh
 * every call rather than cached: this is test-only code where a handful of
 * extra round trips per journey is not a real cost, and staying uncached
 * sidesteps ever needing an invalidation story here.
 */
async function levelForXp(client: Client, totalXp: number): Promise<number> {
  const rows = (
    await client.query<{ min_level: number; xp_to_complete: number | null }>(
      "SELECT min_level, xp_to_complete FROM growth_stages ORDER BY min_level ASC",
    )
  ).rows;
  if (rows.length === 0) return 1;

  const maxLevel = rows[rows.length - 1].min_level;
  const bands = rows.map((stage, i) => {
    const next = rows[i + 1];
    const span = next ? next.min_level - stage.min_level : 0;
    const cost = stage.xp_to_complete;
    return {
      minLevel: stage.min_level,
      perLevel: cost && span ? Math.floor(cost / span) : 0,
    };
  });
  const xpForLevel = (level: number): number => {
    let band: { minLevel: number; perLevel: number } | null = null;
    for (const b of bands) {
      if (level >= b.minLevel) band = b;
      else break;
    }
    return band ? band.perLevel : 0;
  };

  let level = 1;
  let spent = 0;
  while (level < maxLevel) {
    const cost = xpForLevel(level);
    if (cost <= 0 || spent + cost > totalXp) break;
    spent += cost;
    level += 1;
  }
  return level;
}
