# One seed: cloud and local sample data, married

Status: in build (branch `claude/seed-unification`).

Sapling fills an account with sample data in two places:

- **Cloud** — Admin → Users → Account tools → Seed (`POST /api/admin/accounts/{id}/seed`),
  any environment, prod included. Engine `services/account_seed/seeder.py` over the
  per-major packs in `services/account_seed/packs/`.
- **Local** — a developer's own stack, on a fresh Google sign-in
  (`services/local_seed_watcher.py` → `db/seed_local_rich.py::seed_owner`: the rich
  copy, then `db/seed_local_study.py`). Hold screen `/setting-up`.

They grew apart: different return shapes, no progress, a cloud seed that leaves the
Study hub, upcoming exams, flashcard decks and daily minutes empty, and two screens
that look nothing alike. This document is the one contract both now share.

## What does not change

- The fixed `rich-*` default dataset, `seed_learning_loop`, `seed_plans`,
  `seed_feature_flags`: E2E journeys, oracles and the integration suite assert on them
  row for row.
- The local-only guard (`seed_helpers.is_local_backend()`), the watcher's "seeded once
  = onboarding_completed" rule, the admin route's guards (`require_admin_recent`,
  `confirm="SEED"`, `account_op` lock, audit rows) and its error statuses.
- `seed_account`'s uuid4 ids and wipe-first semantics.

## 1. One source type: `SeedSource`

Everything that can fill an account is a **source**. A major pack is a source; the
local demo dataset (rich copy + study layer) is a source. The backend describes every
source with the same JSON, and the frontend renders every source with the same card.

```jsonc
// SeedSource
{
  "key": "cs",                    // pack key, or "local_demo"
  "kind": "major",                // "major" | "demo"
  "label": "Computer Science",
  "blurb": "Four CS courses mid-semester: a midterm next week, ...", // one sentence
  "courses": [{ "code": "CAS CS 111", "name": "Intro to CS 1" }],
  "contents": {                   // counts the source WILL write; keys omitted when 0
    "concepts": 64, "documents": 10, "assignments": 30, "flashcards": 80,
    "flashcard_sets": 4, "quizzes": 12, "study_guides": 4, "tutor_sessions": 6,
    "upcoming": 3                 // assignments due within the next 14 days
  },
  "local_only": false             // true for "local_demo"
}
```

Backend: `services/account_seed/sources.py::seed_sources(*, local: bool) -> list[dict]`
(majors always; `local_demo` only when `local`). Counts are computed from the pack /
dataset, never hardcoded.

- `GET /api/admin/accounts/meta` → `majors` stays (same `key/label/courses`, so old
  clients keep working) and gains the `SeedSource` fields; plus `sources` (the full
  list for this env).
- `GET /api/auth/local-seed/sources` (local only, 404 elsewhere) → `{"sources": [...]}`.

## 2. One result: `SeedResult`

```jsonc
{ "source": "cs", "wiped": { "documents": 3 }, "created": { "documents": 10, ... } }
```

`seed_account` keeps `major` in its dict too (back-compat). The local path returns the
same shape (rich copy + study layer counts merged into `created`).

Frontend groups tables into readable areas with ONE function
(`frontend/src/components/seed/seedSummary.ts`):
Courses (enrollments, courses) · Concepts (graph_nodes) · Materials (documents, notes) ·
Coursework (assignments, gradebook_categories) · Flashcards (flashcards, flashcard_sets) ·
Quizzes (quiz_attempts, quiz_v2_sessions) · Study guides · Tutor (sessions) · Other.

## 3. One set of stages

Both paths run the same stages, in order, and report the one they are on:

| key | label |
|---|---|
| `prepare` | Checking the account |
| `wipe` | Clearing old study data |
| `courses` | Enrolling in courses |
| `coursework` | Writing materials and coursework |
| `study` | Writing quizzes, flashcards, guides and tutor history |
| `finish` | Finishing up |

Backend: `services/account_seed/stages.py` (`STAGES`, `StageReporter`);
`seed_account(..., on_stage=None)` and `seed_owner(..., on_stage=None)` call it. A
local seed with nothing to wipe skips `wipe`.

## 4. Local status and reseed

`GET /api/auth/local-seed` →
`{"state": "pending|seeding|ready|failed", "error"?, "stage"?, "source"?, "result"?}`.
`stage` and `started_at` (ISO UTC) are present while `seeding`; `result` (a
`SeedResult`) once a run finished in this process (a bare `ready` after a restart).
`failed` carries `error` (short: class + first line), `error_detail` (the full text,
behind "Show details"), `attempt` and `retry_in_s` (seconds to the watcher's next try;
`null` when it will not retry, e.g. a failed reseed; `0` = due, the next poll wakes it).

The routes live in `routes/auth_local_seed.py` (mounted under `/api/auth`).

`POST /api/auth/local-seed` (local only; the caller's own account; 404 elsewhere)
body `{"source": "local_demo" | <major key>}` → 202 `{"state": "seeding", "source"}`;
409 while a run (or an admin account operation) is going — but not after a failure,
so the hold screen's "Retry now" works. `local_demo` = wipe + rich copy + study layer;
a major = `seed_account` on the caller. Progress is read through the GET above, which
reports the reseed run even though the account is already onboarded. The watcher and
the reseed take the same `account_op` lock.

## 5. Content parity

A cloud pack fills what the local study layer fills: upcoming work dated around today
(at least one exam in the next 14 days), a topic checklist under the real outline hash,
per-concept flashcard decks with review state and flashcard sets, open and abandoned
quizzes plus a `quiz_context` digest, and tutor sessions with one today.

## 6. One set of components

`frontend/src/components/seed/` — used by the admin Account tools dialog, the local
`/setting-up` hold screen, and the local-only Settings → Developer "Reseed my account"
card:

- `SeedSourcePicker` — choose a source (cards with label, blurb, course chips,
  `contents` counts).
- `SeedProgress` — the stage list (done / current / to do), live region.
- `SeedResultSummary` — `SeedResult` grouped by area.
- `seedSummary.ts`, `seedStages.ts` — the pure halves, unit tested.
