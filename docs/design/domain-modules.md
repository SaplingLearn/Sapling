# Domain modules (architecture-hardening Phase 4)

As of 2026-11-08; complexity ceiling tightened to 15 on 2026-11-25 (PR #866, see the note at the end). Tracked in Trov ticket #118. Plan: `docs/architecture-hardening-plan.md`, Phase 4, which is done when **no route file is over 600 lines and no function is over complexity 25**.

This page sets the target layout, lists what misses the target today, and gives the order to split it in. The ratchet in this PR stops the numbers from growing while the splits wait. It does not move any code out of the large route files.

## The ratchet

| What | Limit | Enforced by | Baseline |
| --- | --- | --- | --- |
| Function complexity (ruff `C901`, McCabe) | 25 | `ruff check .` for files with no baselined function; `tests/test_code_size_ratchet.py` for every function | `backend/code_size_baseline.json` → `complexity` (`<file>::<qualname>`: ceiling) |
| Route file length (`backend/routes/**/*.py`) | 600 lines | `tests/test_code_size_ratchet.py` | `backend/code_size_baseline.json` → `route_file_lines` (`<file>`: ceiling) |

The logic lives in `backend/scripts/code_size_ratchet.py`. The rules:

- A new function over 25 or a new route file over 600 lines fails, wherever it is.
- A baselined function or file fails if it goes over its own ceiling. A file at 3,145 lines may not reach 3,146.
- Functions are keyed by file and qualname: `Class.method` for a method, `outer.<locals>.inner` for a nested function. Two functions with the same name are each held to their own ceiling. Only a true redefinition (the same qualname twice in one file) is numbered, `name#2`, in source order.
- Going down is always allowed and never fails. The test warns (it does not fail, so two PRs that each shrink a file cannot leave main red between them) and asks you to lock the gain in: `python scripts/code_size_ratchet.py --shrink` (from `backend/`) lowers each entry to today's number and deletes the ones back under the limit. It never adds or raises one, and it exits 1 and prints any violation still left after the write.
- `--shrink` cannot re-key. A move-only split that renames a file or function must move its baseline key (and the file's `ruff.toml` `C901` entry) by hand in the same PR. Otherwise the moved code fails as a new offender and the old key reads as slack.
- Raising a ceiling is a hand edit to the JSON. The reviewer sees it in the diff and must accept it. Prefer moving the new code into a service module instead (layout below).
- ruff can only exempt whole files, so `ruff.toml` lists `C901` in `per-file-ignores` for each file that still holds a baselined function. The test fails if that list and the JSON disagree, so a cleaned-up file loses its exemption.
- The per-function check runs `ruff --isolated` with only `C901` selected and `# noqa` switched off, so nothing in `ruff.toml` (excludes, includes, per-file-ignores, `extend-per-file-ignores`, ignore lists) and no inline or file-level noqa can hide a function. A second test fails if `ruff.toml` gains any such setting, so plain `ruff check .` cannot be fooled either.
- Test code (`backend/tests/`) is out of scope for the complexity limit. `ruff.toml` exempts it with a `"tests/**"` entry, and the script excludes it from its ruff run.

### Which complexity number

The ratchet uses ruff's McCabe count because ruff already runs in CI. McCabe counts branches (`if`, loops, `except`, `with`, comprehensions). It does **not** count `and`/`or`, so it reads lower than radon or lizard on the same code. The plan's "12 functions above complexity 30" was a branch-plus-boolean count. An ad hoc estimate of that kind still gives 13 functions above 30 and 21 above 25. Under ruff's McCabe count only 2 functions are above 25 (table below).

So the complexity half of Phase 4 is nearly met under the metric CI can enforce. The hard part of Phase 4 is file length. Once the splits below land, lower `[lint.mccabe] max-complexity` in steps (for example 20, then 15), re-baselining each time, to get the intent of the original target.

### Frontend

The same complexity limit holds in `frontend/`, measured with ESLint's built-in `complexity` rule. Its "classic" count also scores `&&`, `||`, `??`, `?.`, default parameters and each `case`, so it reads higher than ruff's McCabe count on the same shape of code.

| What | Limit | Enforced by | Baseline |
| --- | --- | --- | --- |
| Function complexity (ESLint `complexity`) | 25 | `npx eslint .` for files with no baselined function; `frontend/scripts/complexity_ratchet.test.ts` (in `npm test`) for every function | `frontend/complexity-baseline.json` → `complexity` (`<path relative to frontend/>::<qualified name>`: ceiling) |

- The logic lives in `frontend/scripts/complexity_ratchet.mjs`. From `frontend/`, `npm run complexity` reports (exit 1 on a new offender or a function above its ceiling; slack is listed as `SHRINK`), and `npm run complexity:shrink` lowers entries and deletes the ones back under 25. The rules are the backend's: the baseline only shrinks, `--shrink` never adds, raises or re-keys an entry (and exits 1 if a violation remains), slack only warns in the test, and raising a ceiling is a hand edit the reviewer sees.
- What is measured: the files `eslint .` lints, restricted to git-tracked ones, test files included (they are part of `eslint .` too). The run forces `complexity` on at the configured limit for every file and ignores inline `eslint-disable` comments, so neither the config's per-file offs nor a comment can hide a function.
- Keys carry no line numbers. A named function is keyed by its name, a class or object member as `Owner.member`, and an anonymous function by its context: the variable, property or JSX attribute it is bound to (`const save = useCallback(() => …)` → `save`, `onClick={() => …}` → `onClick`), else the call it is passed to (`useEffect()`, `items.map()`, `sim.force('follow')`), else `(returned)`, `(jsx child)` or `(anonymous)`. Enclosing functions are prefixed with `>`: `src/components/screens/Dashboard.tsx::Dashboard>load`. A name that still repeats among one file's offenders is numbered `#2`, `#3` in source order.
- ESLint can only switch a rule off per file, so `eslint.config.mjs` turns `complexity` off for each file that still holds a baselined function. That block is generated from `complexity-baseline.json` when the config loads, so it shrinks with the baseline: delete a file's last entry and plain `eslint .` enforces 25 on it again. A test asserts the generated list equals the baseline's files. Complexity is never put in `eslint-suppressions.json`.
- `src/lib/landing/engine/**` (the marketing hero's animation engine) is exempt by decision of its owner (#118 phase 4). It is frame-loop and physics code, where one long tick is clearer than a split. The config turns the rule off there and the ratchet skips it; a test fails if a baseline key ever points into it.
- On 2026-11-09 the baseline held 25 functions in 20 files, from `QuizQuestion` (108) and `lib/quiz/machine.ts::reduce` (90) down to `Settings` (26). All 25 were refactored under the limit the same night with no behavior change. The baseline now holds one entry, `src/components/screens/Onboarding.tsx::Onboarding` (51): the v3 onboarding added it on main (9f070408) after this work started, and it stays baselined as a follow-up. `eslint .` enforces 25 on every file outside the landing engine and `Onboarding.tsx`.

## Current offenders (recorded ceilings, top of the wave-2 stack, 2026-11-08)

These are the numbers in `code_size_baseline.json`, recorded with every wave-2 PR applied. Wave 2 grew several of these files, and moved `routes/admin_analytics.py` over the limit.

### Route files over 600 lines

| File | Lines | Endpoints | Open work touching it | Notes |
| --- | ---: | ---: | --- | --- |
| `routes/quiz.py` | 3,150 | 7 | #750, #752, #673, #735, #801, wave-2 W7 | 48 top-level functions; `services/quiz_*.py` already holds 10 quiz modules |
| `routes/learn.py` | 2,011 | 11 | #751, #752, #673, #735, #801 | Tutor routes; streaming already lives in `services/chat_stream.py` |
| `routes/documents.py` | 1,500 | 7 | #717, #752, #755, #673, #735, #801, wave-2 W4, W6a, W7 | Upload pipeline; indexing already lives in `services/document_indexing.py` |
| `routes/auth.py` | 1,173 | 8 | #752, #801, wave-2 W5a | OAuth callback, pending/waitlist, test login, local seed |
| `routes/social.py` | 1,136 | 24 | #752, #801 | Rooms, room messages, matching, friends |
| `routes/admin.py` | 1,005 | 38 | #752, #801 | Roles, achievements, cosmetics, XP rules, users/allowlist, feedback, audit, analytics |
| `routes/profile.py` | 978 | 15 | #673, #735, #752, #801, wave-2 W4 | Profile, settings, cosmetics, achievements, account delete/export |
| `routes/gradescope.py` | 868 | 9 | #752, #801, wave-2 W6c | Credentials, course links, sync |
| `routes/admin_analytics.py` | 696 | 6 | #799, wave-2 W5b, W7 | Usage/cost rollups, errors, db-scope shadow report; was 495 before wave 2 |
| `routes/gradebook.py` | 649 | 12 | none | Categories, assignments, scale/curve, GPA; `services/gradebook_service.py` exists |
| `routes/flashcards.py` | 701 | 9 | #673, #735, #752, #801, wave-2 W4 | Generate/rate plus the import flow (`services/flashcard_import_service.py` exists) |

### Functions over complexity 25 (ruff McCabe)

| Function | Score | Open work touching the file |
| --- | ---: | --- |
| `services/graph_service.py::apply_graph_update` | 28 | #673, #735, #752, #801 |
| `services/achievement_service.py::_get_user_stat` | 26 | #673, #735, #752, #801 |

This PR took `scripts/migration_drift_report.py::main` from 29 to 12 by moving its ALREADY EXISTS and DATA BLOCKERS sections into their own functions. Byte-exact characterization tests in `tests/test_migration_drift_report.py` pin the output.

The next-highest functions, all between 20 and 25, are on the watch list. They pass today but have little room: `promotion/runner.py::run` (24), `services/gradescope_service.py::login_via_bu_sso`, `services/course_context_service.py::update_course_context`, `services/account_bundle.py::import_account` and `routes/quiz.py::_quiz_via_agent` (23 each), `routes/auth.py::google_callback` and `services/chat_stream.py::stream_agent_turn` (22 each), `services/mail/service.py::send_email` and `routes/documents.py::upload_document` (21 each), and `routes/quiz.py::submit_quiz` (20).

## Target layout

```
backend/
  routes/<area>.py            thin HTTP layer, 600 lines or fewer
  services/<domain>/
    __init__.py               the domain's public functions; routes import only these
    <topic>.py                logic and data access
```

A route handler does four things: it parses the request (Pydantic body and query params), checks the caller (`require_self` / `require_admin` / `require_flag`), calls one service function, and maps the result or domain error to a response or `HTTPException`. Everything else moves to the domain package: reading and writing rows, decrypting, assembling payloads, calling agents and emitting events.

Rules for the domain packages:

- **No `fastapi` imports in a domain package.** Raise a domain error (a small exception class in the package) and let the route map it to a status code. Nine flat `services/*.py` modules import `fastapi` today. They are moved over only when their domain is split, not in a separate pass.
- **The existing chokepoints still apply.** Use `table()` (or the `db/scope.py` user-scoped client when `db_user_scope` is on), `apply_graph_update`, `services/academics.py`, the encryption helpers and `report_empty_result`. A split moves code; it does not change how that code reaches the database or the models.
- **Domain packages do not import routes.** Cross-domain calls go through the other package's `__init__`.
- **Existing flat modules move into their package when the domain is split.** For example, `services/quiz_*.py` moves to `services/quiz/` in the quiz split. Keep no re-export shims. Update the imports and the test patch targets in the same PR.
- **Patch targets move with the code.** Route tests patch names on the route module (`patch("routes.gradebook.table", ...)`; the tests reference `routes.quiz.` about 400 times). A split must repoint each patch to where the name is now looked up, or the test silently stops intercepting. Moving a function without its patches is the most likely way for a split to break tests.

## Split order

Rule: **split a file only when no open PR touches it.** A split rewrites most of a file, so every open PR on that file would need a rebase. Check before starting:

```
gh pr list --state open --json number,files --jq '.[] | select(any(.files[]; .path == "backend/routes/<file>.py")) | .number'
```

(For PRs with more than 100 files, use `gh api --paginate repos/SaplingLearn/sapling/pulls/<n>/files`, because `gh pr list` truncates at 100.)

1. **`routes/gradebook.py` → `services/gradebook/`.** No open PR touches it. It is just over the limit (649), and `services/gradebook_service.py` already holds the grade math. Move the enrollment and ownership loaders (`_resolve_enrollment`, `_load_*`, `_owned_*`, `_enrollment_grade`) and the syllabus apply into the package. Good first split to prove the pattern and the patch-target migration.
2. **`routes/social.py` → `services/social/` (rooms, messages, friends, matching).** It has 24 endpoints in three clear groups. Today only #752 and #801 touch it. Split once those land.
3. **`routes/admin.py` → `services/admin/` (roles, achievements, cosmetics, users and allowlist).** It has 38 endpoints, all thin CRUD, so it splits mechanically. It waits on #752 and #801.
4. **`routes/gradescope.py` and `routes/flashcards.py`.** Both are just over the limit, and both have service modules already. They wait on #752, #801, wave-2 W6c (gradescope job) and W4 (flashcards).
5. **`routes/admin_analytics.py` → `services/admin/analytics/`.** Wave 2 took it from 495 to 696 lines (W5b's db-scope shadow report, W7's cost per active user). Its six endpoints are read-only rollups, so the aggregation helpers (`_scan_range`, the series builders, `_db_scope_key`) move out mechanically. It waits on #799 and on wave 2 landing; it can share a PR with the `routes/admin.py` split.
6. **`routes/profile.py`, then `routes/auth.py`.** Profile waits on #673, #735, #752, #801 and wave-2 W4. Auth waits on #752, #801 and wave-2 W5a. Keep `google_callback` (22) behaviour-pinned by the existing auth tests while splitting it.
7. **`routes/documents.py` → `services/documents/`.** The upload pipeline and scan-concepts move out. It waits on #673, #717, #735, #752, #755, #801 and wave-2 W4, W6a and W7.
8. **`routes/quiz.py` and `routes/learn.py`, last.** **These wait until #750, #751 and #752 and the learning-loop PRs (#673, #801, plus #735) have landed**, plus wave-2 W7 for quiz. They are the two largest files and the most actively edited, and each of those PRs edits one or both. Quiz becomes `services/quiz/` (absorbing the ten `services/quiz_*.py` modules). Learn becomes `services/tutor/` (next to `chat_stream.py`, `tutor_router.py` and `tutor_sessions.py`). Plan each as a series of PRs, one topic at a time, not one big move.

The two over-25 functions sit in `services/graph_service.py` and `services/achievement_service.py`. Four open PRs (#673, #735, #752, #801) touch both files, so leave them until those land. `apply_graph_update` is the graph-mutation chokepoint, so split it only with its full test file green and the E2E graph oracle run.

## Each split PR

- Move code only, with no behaviour change. If a bug turns up, fix it in a separate PR.
- Run `python scripts/code_size_ratchet.py --shrink` and commit the lower baseline. The ratchet test warns until you do.
- A move-only split must move the baseline key and the `ruff.toml` `C901` entry in the same PR. `--shrink` only lowers or deletes entries; it cannot re-key one. If a function over 25 moves from `services/graph_service.py` to `services/graph/update.py`, rename its `code_size_baseline.json` key to the new path and move the file's `C901` per-file-ignores line with it. A route file that is split below 600 lines just loses its entry (`--shrink` deletes it).
- Pass the hermetic suite, then the E2E lane and oracles for any file in E2E-covered territory (per `CLAUDE.md`).
- Move `CLAUDE.md` repo-map entries that name a moved function in the same PR.

## As built (wave 3)

Wave 3 (2026-11-09) split every route file over 600 lines and brought every function to complexity 25 or less: **`code_size_baseline.json` is empty and `ruff.toml` has no `C901` per-file ignore outside `tests/**`.** `apply_graph_update` validates a typed `GraphUpdate` (`services/graph_update_model.py`; dicts are still accepted, exactly as leniently as before), runs as phase helpers, and imports `academics` and `achievement_service` at module top; `course_context_service` (which runs the course-summary agent, and at module top would drag the agents stack into every importer and close an `agents.tools.graph` loop) is imported in `_refresh_touched_course_contexts`, outside its try, so a broken import still raises and only a failed context refresh is logged instead of swallowed. `_get_user_stat` went from 26 to a dispatch table (`_STAT_READERS`, one reader per trigger type), pinned by `tests/test_achievement_stat_characterization.py` (value and exact reads for every trigger type).

**Deviation from "keep no re-export shims".** Open teammate PRs (#673, #735, #752, #801) still import the old paths, so the splits kept them working. Each route re-imports every moved name (public and private) that other code or tests import from it (`# noqa: F401  (re-export, #118)`). Each flat module that moved into a package (`gradebook_service.py`, `flashcard_import_service.py`, `gradescope_service.py`, `gradescope_jobs.py`, the ten `quiz_*.py`) is a shim at its old path that aliases the new module, so a patch through either name reaches the code that runs. New code imports the package. Drop the shims once those PRs land.

*Update, 2026-12-29:* the flat-module aliases and every route's re-exports are gone, except `routes/documents.py`, which waits on #995 (`services/document_jobs.py` reads names through it).

Where each route's logic lives now (route file lines in brackets):

- gradebook [466]: `services/gradebook/` (`enrollments`, `grades` (was `gradebook_service.py`), `syllabus`, `errors`).
- social [272]: `services/social/` (`rooms`, `messages`, `friends`, `matching`, `directory`, `overview`, `errors`).
- admin [419]: `services/admin/` (`roles`, `achievements`, `cosmetics`, `xp_rules`, `users`, `allowlist`, `feedback`, `audit`, `overview`, `types`, `errors`).
- admin_analytics [377]: `services/admin/analytics/` (`scan`, `series`, `db_scope`, `models`).
- flashcards [316]: `services/flashcards/` (`cards`, `context`, `generation`, `import_flow` (the import handlers' bodies), `importing` (was `flashcard_import_service.py`), `sets`, `suggest`, `errors`). Since #870 every handler body is in the package; the route maps `FlashcardError` subclasses through `_flashcard_errors`.
- profile [492]: `services/profile/` (`account`, `achievements`, `cosmetics`, `public`, `users`, `errors`).
- auth [539]: `services/auth/` (`signin`, `oauth_state`, `pending`, `waitlist`, `accounts`, `dev_login`, `errors`).
- gradescope [538]: `services/gradescope/` (`credentials`, `links`, `sync`, `client` (was `gradescope_service.py`), `jobs` (was `gradescope_jobs.py`), `errors`).
- documents [528]: `services/documents/` (`upload`, `persistence`, `post_roll`, `library`, `scan`, `stream`, `errors`).
- learn [166]: `services/tutor/` (`run`, `course`, `messages`, `pending`, `turns`, `streams`, `sessions`, `errors`); `chat_stream.py`, `tutor_router.py` and `tutor_sessions.py` stay flat beside it (open PRs edit them; a shim would stop git's rename detection).
- learn_loop [315] (the follow-up below): `services/loop/` (`constants`, `flags`, `state`, `history`, `learner`, `context`, `continuation`, `served`, `reveals`, `guard`, `planning`, `cursor`, `pose`, `practice`, `turn`, `opener`, `runner`, `sessions`, `teach`, `claims`, `checkpoint`, `grading`, `reviews`, `reports`, `posttest_poses`, `posttest`, `attempts`, `prequestion`, `next_check`, `self_explain`, `closing`, `goal`, `probe`, `probe_grading`, `plan`, plus `posed` (was `services/loop_posed.py`) and `errors`).
- quiz [182]: `services/quiz/` (`generation`, `attempts`, `history`, `submission`, `wire`, `grounding`, `practice`, `limits`, plus the ten former `services/quiz_*.py`: `algebra`, `config`, `context`, `distractors`, `errors`, `grading`, `identity`, `repetition`, `reserve`, `signals`).
- study [42]: `services/study/` (`daily`, `goal`). Not a split: `routes/study.py` arrived with the v3 Study page (#870) and was built to this shape, so it has no re-exports and no shim. `daily.get_daily` is the estimated-minutes read (window, one bounded paged reader per source, buckets, rounding and wire shape); `goal` reads and writes `user_settings.daily_goal_minutes`.

**Domain errors.** Each package (except study, which needs none: neither of its handlers has a failure of its own) has an `errors.py` with a base error carrying `detail` and one subclass per failure. The route maps them back to the exact status and detail it answered with before the split, usually through one small helper (for example `routes/social.py::_social_errors`, a context manager over an `_ERROR_STATUS` table). `services/quiz/errors.py` is the old `quiz_errors.py` (`QuizAPIError`, an `HTTPException` subclass enveloped by `main.py`), so the quiz package keeps that one fastapi seam. Some moved handlers still take a starlette `Request`/`BackgroundTasks` or use `run_in_threadpool`.

**Test patches.** `tests/split_patches.py` is the one helper for every split: `patch_in(modules, name, ...)` patches a name with ONE mock in every listed module that has it, `setattr_in` is its `monkeypatch` twin, and each domain has a `<DOMAIN>_MODULES` tuple plus `patch_<domain>` conveniences (`patch_admin`, `patch_social`, `patch_profile_table`, `set_auth_table`/`set_auth_session_secret`, `patch_gradescope`, `patch_documents`, `patch_quiz`/`setattr_quiz`, `patch_tutor`/`setattr_tutor`, `patch_flashcards`). A tuple lists the route and the modules split out of it, never a module that existed before the split. A package that was never a route (study) has no entry there: its tests call `patch_in` with their own module tuple (`tests/test_study_daily.py::STUDY_TABLE_MODULES`).

**Import contracts.** `backend/.importlinter` (import-linter, `lint-imports` from `backend/`; a CI step after ruff and `tests/test_import_contracts.py`) holds two contracts:

- *Layering*: `routes | worker` (independent) over `services : agents : models` (they import each other today, so they share a layer) over `db`. Known exceptions are in `ignore_imports` with their reasons: `db/` reading request context and flags from `services/` (`request_context`, `auth_guard`, `feature_flags`, `events_service`), the `db/` seed and backfill CLIs encrypting through `services/`, `services.document_jobs -> routes.documents` (it reaches the documents helpers through the route's re-exports so test patches intercept). A stale entry fails the run.
- *Domain internals*: a `forbidden` contract over the eleven packages (including `services.tutor` and `services.study`; `tests/test_no_sync_db_in_async_handlers.py::DOMAIN_PACKAGES` is pinned to the same list): one domain may import another only through its package `__init__`, never `services.<other>.<module>`.

## The learning loop on this layout (#673, 2026-11-09)

The learning system (#673) was ported onto the wave-3 layout before it landed (learning-loop spec §13 A149 says where each piece went). Its additions to the split routes moved into the packages: the quiz's learning-system hooks into `services/quiz/` (plus a new `plan.py` for `GET /api/quiz/plan`; `services/quiz_learning.py` stays flat beside the package), the tutor's loop hand-off into `services/tutor/` (the route still evaluates the loop gate and hands the body the loop's handler), the upload's check-item drafting and prerequisite edges into `services/documents/post_roll.py` and `agents/document.py::run_document_agents`, the flashcard FSRS order and integrity guard into `services/flashcards/` (`cards`, `integrity`), and the loop's KPI endpoint body into `services/admin/analytics/learning_loop.py`. No function is over 25 and every route file but one is at 600 lines or fewer (`routes/notes.py` is exactly 600: the notes integrity guard's helpers went to `services/note_guard.py`). The import contracts pass with no new `ignore_imports` entry: the loop's posed-items read moved from `routes/learn_loop.py` to `services/loop_posed.py` (now `services/loop/posed.py`), `services/check_item_jobs.py` reaches `services.documents` instead of the route, the loop's three seed CLIs moved from `db/` to `scripts/`, and `services/chunk_ids.py` became `db/chunk_ids.py`.

**The loop split (follow-up, done).** `routes/learn_loop.py` (the loop's own router, new with #673) carried the one hand-edited `route_file_lines` ceiling (8,904) after the port. It is now split into the `services/loop/` domain package, one commit per area, and its entry is deleted: `code_size_baseline.json` is empty. The route (315 lines) keeps the crisis-screen dependencies (its kill-switch dependency went with the switch on 2026-11-30) and one thin wrapper per handler; the package holds every body and helper under its old name (module map in its `__init__` docstring), joins the `domains` contract and `DOMAIN_PACKAGES` in `tests/test_no_sync_db_in_async_handlers.py`, reaches the tutor's helpers through `services/tutor`'s `__init__`, and absorbs `services/loop_posed.py` as `services/loop/posed.py`. Unlike wave 3 it keeps no re-export shims: tests patch through `tests/split_patches.py::patch_loop`, and the one production importer outside the loop (the integrity guard's `posed_items`) imports the package. Every module logs as `routes.learn_loop`, the route's logger name. The loop's async handlers no longer make sync PostgREST calls on the event loop: each hops to a worker thread (`asyncio.to_thread`), the turn and opener are built off the loop, and `services/chat_stream.py::stream_structured_turn` runs its persist hook through `_run_on_complete`, as `stream_agent_turn` does.

**Left:** the shim and re-export removal once the open teammate PRs land, the `services.document_jobs -> routes.documents` exception, and lowering `max-complexity` in steps as planned above.

## Complexity ceiling 15 (2026-11-25, PR #866)

PR #866 brought every function it added or changed to McCabe complexity 15 or less (39 functions refactored into same-module private helpers, behaviour unchanged) and then lowered `ruff.toml`'s `max-complexity` from 25 to 15. The 22 functions that were already over 15 on main are baselined in `code_size_baseline.json` at their current scores, with a `C901` per-file ignore for each of their 21 files; `--shrink` lowers or deletes them as they are split. A new function over 15 fails `tests/test_code_size_ratchet.py`.

## Shared-infrastructure packages (2026-12-15)

Not every flat module belongs to a domain. Three groups of cross-cutting modules moved out of the flat `services/` root into packages of their own, with each module's prefix dropped:

| Package | Modules (old flat name → new module) |
| --- | --- |
| `services/crisis/` | `crisis_detection` → `detection`, `crisis_support` → `support`, `crisis_support_copy` → `support_copy` |
| `services/mail/` | `email_service` → `service`, `email_templates` → `templates`, `email_variables` → `variables`, `email_shape` → `shape` |
| `services/observability/` | `access_log`, `log_privacy`, `logfire_scrubber`, `ai_trace_privacy`, `ops_logging`, `otel_fastapi_compat`, `posthog_client` (names unchanged) |

`mail`, not `email`, so the package never reads like the stdlib one. These are infrastructure, not domains: they are not in the `domains` contract, their `__init__` re-exports nothing, and callers import the module they need (`from services.crisis import support as crisis_support`). Like the loop split, there are no shims: every import, test patch target, logger name in a test, doc path and `evals.yml` path filter moved in the same PR. Migrations, ADRs and dated audits keep the old paths (they are records).

Left flat on purpose for now: the `account_*` modules (open PRs edit `account_wipe`, `account_purge` and `account_bundle`), `auth_guard`, `request_limits` and `analytics_consent` (high fan-in; a route under active work imports them), and the budget modules (`services.ai_budget` has its own contract).
