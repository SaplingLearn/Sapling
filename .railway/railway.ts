// Railway Infrastructure as Code for the backend's services (#114 / #116).
//
// UNVERIFIED AGAINST A LIVE PROJECT. Written from Railway's IaC docs
// (docs.railway.com/infrastructure-as-code, read 2026-11-08) without access
// to the Railway project. Read docs/deploy/railway.md before running
// anything; `railway config plan` must be read line by line before any apply.
//
// Why this and not railway.toml: Railway deprecated config-as-code
// (railway.toml / railway.json); those files stop being read on 2026-12-01.
// IaC is a TypeScript program; this file is the only one in .railway/.
//
// What it manages. It is a PARTIAL (`export const partial`): an apply only
// creates, changes or deletes resources this file declares and owns. Other
// services in the project (the frontend, anything created in the UI) are not
// touched. As committed it declares NOTHING: the API service is declared only
// when MANAGE_API is true, because declaring an existing service makes this
// partial own it, and the first apply would then delete any of its variables
// the file does not list. (It used to declare a `worker` service for the job
// queue, which was dropped on 2026-12-20; no worker runs anywhere.)

import { defineRailway, github, project, service } from "railway/iac";

export const partial = "sapling-backend";

// ── Confirm these against the Railway project before the first plan ────────

/** The GitHub repository the backend services build from. */
const REPO = "saplinglearn/sapling";
/** The Railway project's name, as shown in the dashboard. */
const PROJECT = "sapling";
/** The existing API service's name (Service > Settings > Name). */
const API_SERVICE = "backend";
/** Branch per Railway environment: `main` deploys staging, `production`
 * deploys production (backend/promotion/README.md). */
const BRANCH_FOR: Record<string, string> = { production: "production" };
const DEFAULT_BRANCH = "main";
/** Keep false until this partial should own the API service
 * (docs/deploy/railway.md, "Managing the API service"). */
const MANAGE_API = false;
/** API replicas (#117). Stays 1 until the LAST cut-over step: the first
 * `MANAGE_API = true` apply must keep one replica. Change it to 2 only after
 * the flags in docs/deploy/railway.md "Two API replicas" are on, in order
 * (stateless_rate_limit, stateless_locks, stateless_tutor_sessions;
 * async_db_client optional), as that section's final step. With any of them
 * off, a second replica splits that state per process (rate budgets double,
 * locks stop excluding, tutor sessions 404 on the other replica).
 * Rollback = set this back to 1. Applies only with MANAGE_API. */
const API_REPLICAS = 1;

// ── Services ────────────────────────────────────────────────────────────────

export default defineRailway((ctx) => {
  const branch = BRANCH_FOR[ctx.environmentName] ?? DEFAULT_BRANCH;
  const source = github(REPO, { branch, rootDirectory: "backend" });

  const resources: ReturnType<typeof service>[] = [];

  if (MANAGE_API) {
    // The API service as it should be described. Before flipping MANAGE_API,
    // paste the API's CURRENT variables into `env` below (`railway config
    // pull` writes them as preserve() entries), or the apply deletes them.
    const api = service(API_SERVICE, {
      source,
      start: "uvicorn main:app --host 0.0.0.0 --port 5000",
      healthcheck: "/api/health",
      // 1 until the cut-over flags are on; see API_REPLICAS.
      replicas: API_REPLICAS,
      env: {
        // `full` (the default when unset): uploads extract text (OCR) and the
        // Gradescope BU SSO login drives Chromium in the API's own requests.
        SAPLING_IMAGE_TARGET: "full",
        // ...the pulled preserve() entries go here.
      },
    });
    resources.push(api);
  }

  return project(PROJECT, { resources });
});
