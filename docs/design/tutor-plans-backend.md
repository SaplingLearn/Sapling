# Tutor plans: building the backend (criteria and interfaces)

The plan layer: a plan is a stored goal worked through in a few tutor
sessions. Product spec (owner-approved, 2026-12-05): the "Tutor plans: backend
spec" doc; its content is restated here so this file is self-contained. The
frontend contract is `frontend/src/lib/plans/types.ts`; the backend's JSON
must match it field for field. UI criteria: `docs/design/tutor-plans-ui.md`.

## Decisions (the spec's open questions, settled)

- One **active** plan per course per student. Creating another while one is
  active is a 409 (`plan_active`); the student stops or finishes it first.
- Planned days never shift on their own. A day passing with no session
  changes nothing; nothing is late, missed or due.
- The practice exam uses the loop's own `check_items` (no quiz generator).
- A finished plan is listed on the Plans page; the course page shows only a
  count of finished plans.
- Artifact concept tags: out of scope.
- A target's title and date are copied into the plan at creation; a later
  syllabus change does not move the plan.
- An exam or assignment the syllabus links no concept to picks nothing: a
  draft for it with no `concept_ids` is a 422 ("Your syllabus doesn't list
  topics for <title> yet. Pick the concepts it covers."), never the whole
  course. New plan opens it with nothing picked and says the same (owner,
  2026-12-06).
- A target due today (the student's local day, `tz_offset_min`) or already
  past leaves only today: a new plan for it is one session, today, whatever
  `session_count` says (no practice exam), and an edit that would plan more
  than one open session for it is a 422. New plan says so in its Sessions
  step (owner, 2026-12-06).
- A practice exam is a sample of the plan, not all of it: its `concept_ids`
  are the plan's weakest (every one below Proficient before a Proficient one),
  taken in turns across the plan's learn sessions, up to
  `PLAN_PRACTICE_CAPACITY` (45) at practice cost and `PROBE_SESSION_CAP`
  concepts (`plan_split.practice_sample`, `services/plans/split.py::
  exam_sample`), so it stays the same size however big the plan is.
  The sample is what the live exam asks: its goal's targets are the
  session's `concept_ids`, and the loop's probe serves a practice exam over
  its goal's targets (`services/loop/probe.py::_probe_skills`); the loop's
  `plan_concept_ids` stay the whole plan (its "Practice again" order). Every
  replan (an edit, each session's close) samples it again (owner,
  2026-12-06).

## Repo rules that bind this work (CLAUDE.md)

- Routes thin, logic in the domain package `services/plans/` (#118): a route
  maps the package's `errors.py` domain errors to HTTP. No route file over 600
  lines, no function over complexity 25 (`tests/test_code_size_ratchet.py`).
- `.importlinter`: `routes` over `services : agents : models` over `db`; reach
  another domain package only through its `__init__`. Add any needed
  `ignore_imports` exception with its reason.
- DB access only through `db/connection.py::table()` (and the async twins).
  The loop's handlers are sync `def` (they run in the threadpool): the plan
  routes are sync `def` too, so sync `table()` calls are correct. Never a sync
  verb inside an `async def`.
- Schema: one new append-only migration, `backend/db/migrations/<UTC
  timestamp>_tutor_plans.sql` (`date -u +%Y%m%d%H%M%S`), `IF NOT EXISTS`,
  service-only (match how the learning-system migration revokes access / sets
  RLS for its tables; copy that pattern exactly).
- Encryption: `plans.note` is a 🔒 column. Register `("plans", "note")` in
  `services/encryption.py::ENCRYPTED_COLUMNS` with row key `id`; mint the id in
  Python before the insert; seal with `encrypt_if_present(..., bind=bind("plans",
  "note", row))`, open with `decrypt_if_present(..., bind=...)`.
  `tests/test_encryption_aad_inventory.py` must pass.
- Account lifecycle: every per-user table is wiped (`services/account_wipe.py`),
  bundled (`services/account_bundle.py`), and purged or named
  (`services/account_purge.py`); `tests/test_account_wipe.py`,
  `tests/test_account_purge.py`, the bundle tests must pass.
- Rate limits only through `services/request_limits.py`.
- Crisis screen on the free-text note: `services/crisis_support.screen`, as
  `services/loop/goal.py::set_goal` does for goal text.
- Knowledge-graph reads as the loop does them; never write `graph_nodes`.
- No feature flag (PR #866 ships the learning system unflagged).
- No LLM calls anywhere in the plan layer.
- Tests in `backend/tests/`, fixtures from `tests/conftest.py` and
  `tests/db_fakes.py`. Every module ships its tests.

## Data model

`plans`

| column | type | notes |
|---|---|---|
| id | text PK | minted in Python (uuid4 hex) |
| user_id | text NOT NULL FK users(id) | |
| course_id | text NOT NULL FK courses(id) | the abstract course |
| target_kind | text NOT NULL CHECK in (exam, assignment, course, custom) | |
| target_ref | text NULL | exam/assignment id |
| target_title | text NOT NULL | copied at creation |
| target_date | date NULL | copied at creation |
| status | text NOT NULL DEFAULT 'active' CHECK in (active, finished, stopped) | |
| concept_ids | text[] NOT NULL | learning order |
| prerequisite_ids | text[] NOT NULL DEFAULT '{}' | subset of concept_ids |
| note | text NULL | 🔒 |
| session_minutes | smallint NOT NULL DEFAULT 30 CHECK in (20, 30, 45) | unread since 2026-12-06 (New plan no longer asks a length); kept, append-only |
| check_in | boolean NOT NULL | |
| practice_exam | boolean NOT NULL | |
| readiness_start | jsonb NOT NULL DEFAULT '{}' | node_id -> belief or null |
| readiness_end | jsonb NULL | |
| created_at | timestamptz NOT NULL DEFAULT now() | |
| ended_at | timestamptz NULL | |

Unique partial index `(user_id, course_id) WHERE status = 'active'`; index
`(user_id, created_at DESC)`.

`plan_sessions` — PK `(plan_id, idx)`; `plan_id` FK plans ON DELETE CASCADE;
`idx smallint` (1-based; `index` is reserved-ish, use `idx` in SQL and
`index` on the wire); `kind` text CHECK in (learn, practice_exam);
`planned_date date NULL`; `concept_ids text[] NOT NULL`; `check_in boolean
NOT NULL DEFAULT false`; `session_id text NULL UNIQUE` FK sessions(id) ON
DELETE SET NULL; `finished_at timestamptz NULL`.

`sessions.plan_id text NULL` FK plans(id) ON DELETE SET NULL, indexed.

## Interfaces (fixed: each agent builds its side to these signatures)

### `models/plans.py` (owned by the store agent)

Pydantic models mirroring `frontend/src/lib/plans/types.ts` exactly:
`PlanTarget`, `PlanSession` (wire field `index`), `Plan`, `PlanList`,
`PlanOptions`, `PlanDraft` (validated: 1..12 `concept_ids` for `custom`,
0..40 otherwise; `session_count` 1..8; no session length, asked or shown:
no session is timed, so none carries an estimate (owner, 2026-12-06);
`dates` 0..8 ISO dates, distinct, ascending, none before today is NOT
enforced server-side beyond "valid date"; `note` ≤ 500 chars, stripped;
`excluded_ids` 0..40, distinct, never a picked id, default empty: the
prerequisites the student dropped on New plan, so `scope_order` runs over
the edges minus those out of an excluded id and neither it nor what is
reached only through it is added, for preview and create alike),
`PlanPreview`, `PlanPatch`, `PlanSessionStart`. Request bodies also carry
`user_id` the way the loop's bodies do (see `models/__init__.py::LoopGoalBody`).

### `learning/plan_split.py` (owned by the split agent; pure, no I/O)

```python
@dataclass(frozen=True)
class SplitConcept:
    node_id: str
    belief: float | None      # decayed skill; None = not started

@dataclass(frozen=True)
class SplitResult:
    sessions: list[list[str]]  # one list of node ids per LEARN session, in order
    tight: bool                # some session went over its capacity

def scope_order(picked: list[str], edges: list[tuple[str, str]], course_order: list[str]) -> tuple[list[str], list[str]]:
    """(all concepts in learning order, the added prerequisites). edges are
    (prerequisite, dependent). Transitive prerequisites of `picked` are added;
    order is topological, ties by course_order."""

def split(concepts: list[SplitConcept], edges: list[tuple[str, str]], learn_sessions: int, capacity: int) -> SplitResult: ...

def plan_days(count: int, today: date, target_date: date | None, chosen: list[date]) -> list[date]:
    """chosen if len(chosen) == count; else spread evenly from today to the day
    before target_date (inclusive), or every other day from today with no
    target date (or a target date too close: then consecutive days from today).
    A target due today or past leaves only today: [today] for one session,
    ValueError for more."""

def practice_sample(concepts: Sequence[SplitConcept], groups: Sequence[Sequence[str]], capacity: int) -> list[str]:
    """A practice exam's concepts: the weakest first, in turns across groups
    (the learn sessions), up to capacity at practice cost and PROBE_SESSION_CAP;
    at least one; in plan order."""
```

Costs and caps go in `learning/params.py`: `PLAN_COST_NEW = 10`,
`PLAN_COST_STARTED = 7`, `PLAN_COST_PROFICIENT = 3` (Proficient = belief ≥
`BAND_DEVELOP_MAX`, the existing band cut), reuse `PLAN_MAX_CONCEPTS`. The
costs are unitless and internal: they size sessions, nothing shows them. Rules:
fill sessions in order up to `capacity` and `PLAN_MAX_CONCEPTS`; keep a
prerequisite with its dependent when both fit; overflow spreads evenly and
sets `tight`; with fewer concepts than sessions, later sessions repeat the
weakest concepts as practice (never an empty learn session). Property tests
(hypothesis if the repo already uses it, else seeded random): every concept
planned once (except the practice repeats), prerequisites never after their
dependents, caps respected unless `tight`.

### `services/plans/store.py` (owned by the store agent; sync, `table()` only)

```python
def new_plan_id() -> str
def insert_plan(row: dict, sessions: list[dict]) -> dict          # row includes plaintext note; seals it
def get_plan(user_id: str, plan_id: str) -> dict | None           # decrypted, sessions attached (ordered)
def list_plans(user_id: str, course_id: str | None) -> list[dict] # active first, then ended; newest first; sessions attached
def active_plan(user_id: str, course_id: str) -> dict | None
def update_plan(user_id: str, plan_id: str, fields: dict) -> dict # seals note if present
def replace_open_sessions(plan_id: str, sessions: list[dict]) -> None   # rewrites sessions with no session_id and no finished_at
def set_session_started(plan_id: str, index: int, session_id: str) -> None  # also sets sessions.plan_id
def set_session_finished(plan_id: str, index: int, at: datetime) -> None
def plan_for_session(session_id: str) -> tuple[dict, int] | None  # (plan, index) for a tutor session
```

`get_plan`/`list_plans` return wire-shaped dicts (`index`, `date`, `state`
derived: `done` if finished_at, else the first not-done is `next`, the rest
`upcoming`). Unique-violation on insert → raise `services/plans/errors.py::
PlanActive`. Errors module (owned by the store agent): `PlanError` base,
`PlanNotFound` (404), `PlanActive` (409 `plan_active`), `PlanInvalid` (422),
`PlanEnded` (409 `plan_ended`), `PlanSessionLocked` (409: starting session n
while an earlier one is not done is ALLOWED — do not use this for that; it is
for starting a done session).

### `services/plans/` service functions (owned by the routes agent)

```python
def options(user_id: str, course_id: str) -> dict                     # PlanOptions
def preview(user_id: str, draft: PlanDraft) -> dict                   # PlanPreview, saves nothing
def create(user_id: str, draft: PlanDraft, request) -> dict           # Plan (crisis-screens the note)
def list_for(user_id: str, course_id: str | None) -> dict             # PlanList
def get(user_id: str, plan_id: str) -> dict                           # Plan
def patch(user_id: str, plan_id: str, patch: PlanPatch, request) -> dict  # Plan; replans open sessions; "stopped" snapshots readiness_end
```

Options: the course's upcoming exams and assignments with their linked
concepts, from the same sources the Study hub's readiness and the study
guides' scope picker read (find them: `services/study_guides/options.py`, the
Study hub's outline/exam endpoints); then `{kind: course}` (all course
concepts) and `{kind: custom}`. Default: next exam, else next assignment,
else course. Defaults `session_count` 4, `check_in`
true, `practice_exam` true when the target is an exam. Allowed counts
`[3,4,5,6]`. The split fills each learn session up to
`PLAN_SESSION_CAPACITY` (30, the old default) and `PLAN_MAX_CONCEPTS`.

Beliefs: read the student's decayed skills the way `GET /api/graph` computes
`skill` (find the helper the graph route uses for the loop's skill) — one read
per request.

### `services/plans/sessions.py` (owned by the loop-integration agent)

```python
def start_plan_session(user_id: str, plan_id: str, index: int, request) -> dict  # PlanSessionStart
def after_session(session_id: str) -> None   # called from the loop's close; never raises (logs)
```

`start_plan_session` opens a loop session the same way the Tutor's start
does (find the start path: `services/tutor/turns.py` / the loop's start with
a `goal`): `goal = LoopGoal(target_node_ids=<that session's concepts, ≤12>,
text=<plan note>)`, records `set_session_started`, sets the session's
loop_state flags: `plan_id`, `plan_index`, `skip_probe` (true unless the plan
session's `check_in`), `practice_exam` (kind). Returns the already-open
session for that plan session if there is one.

Loop changes (same agent, minimal and tested):
- the probe honours `skip_probe` (goes straight to the plan from stored beliefs);
- in a plan session, due reviews of the plan's concepts are offered as
  "Practice again" items inside the plan, ordered by plan order; reviews of
  concepts outside the plan are not added (planner change behind the
  session's `plan_id`; non-plan sessions unchanged);
- `practice_exam`: the session serves mixed check items over its sample of
  the plan's concepts (its goal's targets; see Decisions), no teaching between, graded as evidence like any check; reuse the
  existing check/probe item machinery;
- the loop's close calls `services.plans.after_session(session_id)` once
  (idempotent): sets `finished_at`, replans the open sessions with
  `plan_split.split` over concepts still below Proficient, finishes the plan
  after its last session (`status=finished`, `readiness_end`, `ended_at`).

### Routes (owned by the routes agent): `routes/learn_plans.py`

Mounted in `main.py` at `/api/learn/plans` beside the loop's router, with the
same auth dependencies the loop router has. Handlers are sync `def`, call
`require_self`-equivalent auth exactly as `routes/learn_loop.py` does, and
map `PlanError` subclasses to status + detail code.

| method | path | handler |
|---|---|---|
| GET | `` (query user_id, course_id?) | list_for |
| GET | `/options` (query user_id, course_id) | options |
| POST | `/preview` | preview |
| POST | `` | create |
| GET | `/{plan_id}` (query user_id) | get |
| PATCH | `/{plan_id}` | patch |
| POST | `/{plan_id}/sessions/{index}/start` | sessions.start_plan_session |

Rate limit: preview + create + patch share a per-student budget of 120/hour
via `request_limits` (env `PLAN_RATE_LIMIT`, raised in `scripts/e2e-up.sh`
like the study-guide limits).

## Gates (run from `backend/` before reporting)

```
python -m pytest tests/<your tests> -q
python -m pytest tests/test_code_size_ratchet.py tests/test_encryption_aad_inventory.py tests/test_account_wipe.py tests/test_account_purge.py tests/test_domain_shims.py -q
ruff check .
python scripts/lint_ratchet.py
lint-imports
python scripts/type_ratchet.py
```

Other agents edit other files in this checkout at the same time: judge only
failures in files you touched, and name others you saw.

## Rules for every agent

- Only your own files (named in your brief). Need a change in another's
  file → stop and report it.
- No commits or git state changes. No E2E slots, dev servers, or DB
  migrations applied (write the migration; don't run it).
- No frontend changes.
- Report: files, the exact public functions, decisions you made, gate
  results with any failure pasted, open questions.
