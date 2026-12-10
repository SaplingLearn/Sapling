/**
 * The already-booted local E2E stack (#384) that this harness targets.
 *
 * Which stack, in order: the env (E2E_FRONTEND_URL / E2E_BACKEND_URL —
 * scripts/e2e-cycle.sh exports them for its slot), else the manifest the last
 * `make e2e-up` in this checkout wrote (.e2e/stack.json,
 * scripts/lib/e2e-slot.sh). There is no fallback to the classic :3000/:5000:
 * those are the DEV app, whose database the per-test reset truncates, so with
 * no slot booted the harness refuses (requireStackUp).
 */
import fs from "node:fs";
import path from "node:path";

interface StackManifest {
  slot?: number;
  frontendUrl?: string;
  backendUrl?: string;
  dbUrl?: string;
  supabaseUrl?: string;
}

function readManifest(): StackManifest {
  try {
    const file = path.resolve(__dirname, "..", "..", "..", ".e2e", "stack.json");
    return JSON.parse(fs.readFileSync(file, "utf8")) as StackManifest;
  } catch {
    return {};
  }
}

const manifest = readManifest();

export const FRONTEND_URL = process.env.E2E_FRONTEND_URL?.trim() || manifest.frontendUrl || "";

export const BACKEND_URL = process.env.E2E_BACKEND_URL?.trim() || manifest.backendUrl || "";

/** Which shard this run is ("2" of E2E_SHARD=2/3), or "" for an ordinary run.
 * `make e2e SHARDS=N` (scripts/e2e-shards.sh) runs N of these at once from this
 * one directory, each against its own slot, so a file a run writes for itself
 * is named for its shard. */
export const SHARD = (process.env.E2E_SHARD ?? "").split("/")[0].trim();

/** The primary seeded user (db/seed_local_rich.py); mirrors the #397 pytest
 * integration fixtures' USER_ACTIVE. */
export const USER_ACTIVE = "rich-user-active";

/** The second seeded user (db/seed_local_rich.py, "Sam Second") — approved,
 * onboarded, and a member of the seeded study room alongside USER_ACTIVE.
 * Multi-user journeys (#394) sign this user into a second browser context
 * via support/session.ts. */
export const USER_SECOND = "rich-user-second";

/** The seeded user who has NOT completed onboarding (db/seed_local_rich.py:
 * onboarding_completed=False, is_approved=True) — the state a real student is
 * in the first time they reach the funnel.
 *
 * Onboarding is enforced (2026-11-12): middleware.ts gates /onboarding like
 * the shell and, off the same GET /api/auth/me read, sends this user from any
 * app page to /onboarding (and an onboarded one from /onboarding to
 * /dashboard). So this user sees the funnel and nothing of the app until it
 * is finished. */
export const USER_NEW = "rich-user-new";

/** The seeded loop users (db/seed_local_rich.py::seed_learning_loop). After
 * PKG-14b they are ordinary students — the loop is everyone's default and the
 * build-phase staff/QA toggle is retired (nothing reads it). "Lou Loop" walks
 * the loop and resume journeys; "Casey Cap" carries today's spend past the
 * novice budget allowance and one due flashcard (spec §13 A26, the budget-cap
 * journey). */
export const USER_LOOP = "rich-user-loop";
export const USER_CAPPED = "rich-user-capped";

async function isUp(url: string): Promise<boolean> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(3_000) });
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * Fail fast — with the exact fix — when the stack is not up. The harness
 * never boots servers itself (that is #384's `make e2e-up` contract), so a
 * down stack must be a clear error, not a hang or a cryptic ECONNREFUSED
 * mid-spec.
 */
export async function requireStackUp(): Promise<void> {
  if (!FRONTEND_URL || !BACKEND_URL) {
    throw new Error(
      "No E2E stack to target: E2E_FRONTEND_URL / E2E_BACKEND_URL are unset and there is " +
        "no .e2e/stack.json. The classic :3000/:5000 are the DEV app, whose " +
        "database every test would truncate — refusing. Boot a slot first: " +
        "`scripts/e2e-cycle.sh -- <command>`, or `make e2e-up` (docs/local-supabase.md).",
    );
  }
  const checks: Array<[name: string, url: string]> = [
    ["backend (uvicorn)", `${BACKEND_URL}/api/health`],
    ["frontend (next start)", `${FRONTEND_URL}/`],
  ];
  const down: string[] = [];
  for (const [name, url] of checks) {
    if (!(await isUp(url))) down.push(`${name} at ${url}`);
  }
  if (down.length > 0) {
    throw new Error(
      `E2E stack is not up — unreachable: ${down.join(", ")}.\n` +
        "Boot it first from the repo root — `scripts/e2e-cycle.sh -- <command>` " +
        "claims a free slot and runs the whole cycle, or `make e2e-up` " +
        "(see docs/local-supabase.md) — then re-run `npx playwright test`.",
    );
  }
}
