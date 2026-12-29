# Chapter 2: exploratory testing

This is the runbook for Sapling's Chapter 2 — LLM-driven exploratory testing
of the running app. Read this before your first `make explore`.

## 1. What this is

Sapling has two E2E chapters, and they answer different questions.

| | Chapter 1 | Chapter 2 |
|---|---|---|
| What it is | Scripted, deterministic journeys | LLM-driven exploration |
| Where it lives | `frontend/e2e/*.spec.ts` (Playwright) | `scripts/explore.sh`, `.claude/skills/explore/`, `backend/e2e_oracles/` |
| Gates merge? | Yes — run locally in a slot before merge (`make e2e`); no CI job runs it | Never |
| Runs when | Before merging a substantive change | On demand, local-only (`make explore` / `/explore`) |
| Judge | Fixed assertions + `support/db.ts` raw SQL | The e2e oracles (`backend/e2e_oracles`) or a reproducible captured failure |

Chapter 1's suite runs one test at a time in a slot. `make e2e SHARDS=5`
splits it across up to five slots at once, with one merged report; how, and where
its logs go, is in `docs/local-supabase.md` ("Sharded runs").

Chapter 1 runs the learning loop in its one lane, `make e2e`. The
kill-switch and flag-off lanes (PKG-14b) were removed when the loop's flag
and the `LEARNING_LOOP_ENABLED` kill switch were retired on 2026-11-30: the
loop is always on.

Chapter 2 exists because a scripted suite only ever re-checks what someone
already thought to assert. An LLM with a real browser will click things,
double-submit forms, hit Back mid-flow, and generally behave like a curious
student — surfacing bugs nobody wrote a journey for yet.

The core rule, verbatim from the epic (#403), governs everything below:

> The LLM explores; only oracles (or a reproducible captured failure) make
> something a finding.

That's why every exploration session ends with a deterministic oracle pass,
and why the triage protocol (§7) insists on reproduction before anything
becomes a GitHub issue. The explorer's own prose is a lead, not a verdict.

## 2. Prerequisites

Everything Chapter 1's local stack needs (see
[local-supabase.md](local-supabase.md)), plus two things specific to Chapter 2:

- Supabase CLI on `PATH`
- Rootless Podman (documented) or Docker (auto-detected fallback)
- `backend/venv` (`python -m venv backend/venv && backend/venv/bin/pip install -r backend/requirements.txt`)
- `frontend/node_modules` (`cd frontend && npm ci`)
- `backend/.env` with `APP_ENV=local` (or `test`) — without it, `POST
  /api/auth/test-login` 404s and the harness can't mint a session
- The `claude` CLI on `PATH` (drives the headless explorer via `claude -p`)
- Network access for the first run — `npx` downloads and pins
  `@playwright/mcp@0.0.78` the first time it's invoked; afterward it's cached

You do **not** need to set a real `GEMINI_API_KEY` or `SEED_RICH` yourself —
`scripts/explore.sh` forces both. A real key in your shell is not
used and never billed by this harness.

## 3. Kick-off: headless

```bash
make explore
```

This runs the full pipeline: boot the stack, mint a session, hand the
explorer prompt to a Playwright-MCP-armed `claude -p`, run the oracle final
pass, then tear everything down. It holds an E2E slot for the whole run
(see §10). With warm caches (a repo you've already run
`make e2e-up` or `make explore` on before), the whole thing typically
finishes in a few minutes end-to-end; the first-ever run on a machine can
take closer to ~10 minutes (see §9's cost note — it's the `npx
@playwright/mcp` download plus a cold test-profile Next build, not the
exploration itself).

Env knobs (all optional, read by `scripts/explore.sh`):

| Knob | Default | Meaning |
|---|---|---|
| `EXPLORE_MAX_TURNS` | `40` | Turn budget passed to `claude -p --max-turns`. Bounds both wall-clock and token cost. |
| `EXPLORE_MODEL` | `sonnet` | Model alias passed to `claude -p --model`. |
| `EXPLORE_HEADED` | `0` | `1` = watch the browser drive itself (non-headless); `0` = headless. |
| `EXPLORE_USER` | `rich-user-active` | Which seeded `rich-*` user to sign in as. One of `rich-user-active`, `rich-user-second`, `rich-user-new`, `rich-user-pending`, `rich-user-admin`. |

Example: a slower, watchable run as a different seeded user:

```bash
EXPLORE_HEADED=1 EXPLORE_USER=rich-user-admin EXPLORE_MAX_TURNS=60 make explore
```

Two things worth internalizing before your first run:

- **`.explore/` is wiped at `up`, but only once the stack is up and ours.** If
  you want to keep a previous run's findings, triage them (§7) before
  re-running — a second `make explore` deletes the prior artifacts.
- **A crashed run is recoverable.** If a prior `make explore` died mid-run
  (killed session, machine sleep, whatever), `make explore-down` (same as
  `scripts/explore.sh down`) runs the oracle final pass against whatever is
  still up, appends it to `findings.md`, tears the stack down, and releases
  the lock — safe to run even with nothing up.

## 4. Kick-off: interactive

```
/explore
```

Run this as a slash command in a Claude Code session opened on this repo.
Unlike `make explore`, you watch (and can steer) the exploration live:

1. The skill runs `scripts/explore.sh up` itself (this takes minutes —
   Supabase, migrations, seed, backend, a test-profile Next build — and takes
   the same stack lock `make explore` does; if another session holds it, the
   skill stops and tells you).
2. It opens a real browser tab (Playwright MCP if configured for the session,
   else the Claude-in-Chrome tools) at the slot's frontend (`http://127.0.0.1:310N`, printed by `up` — 127.0.0.1, so the seeded
   student's cookie never replaces the operator's dev-app sign-in on `localhost`) and signs in as
   `rich-user-active` by minting a session directly from the page.
3. It reads `scripts/explore/explorer-prompt.md` as its own mission briefing
   and starts exploring — narrating what it's trying so you can redirect it
   at any point. Same persona, same break-things mandate, same
   report-never-fix rule, same oracle cadence, same findings format as the
   headless run.
4. It finishes with `scripts/explore.sh down` — same oracle final pass,
   same teardown, same lock release.

The output is identical in shape to a headless run: `.explore/findings.md`
with explorer-written entries plus the harness-appended oracle pass. The only
difference is you're in the loop instead of reading a transcript after the
fact.

## 5. Outputs

Everything lands in `.explore/` at the repo root (gitignored in full):

| Path | What it is |
|---|---|
| `findings.md` | The running human-readable findings log — explorer-written `### F<N>:` entries plus a harness-appended `## Oracle final pass` section at teardown. Pre-created by the harness with a header so the explorer always has an existing file to append to. |
| `session.log` | The full headless-run transcript: `claude -p --output-format stream-json --verbose`, reformatted by `jq` into readable `[assistant]` / `[tool_use]` / `[tool_result]` / `[result]` lines (each truncated to 500 chars). |
| `session.stderr.log` | `claude -p`'s stderr, kept in its own file so it can never interleave with (and corrupt) the JSON stream `session.log` is parsed from. |
| `oracle-final.txt` / `oracle-final.json` | The final `python -m e2e_oracles` pass, run at teardown while the stack is still up, in both text and JSON form. |
| `traces/` | `@playwright/mcp` session-recording artifacts (page snapshots plus an MCP session directory) — these are MCP session recordings, not Playwright Trace Viewer `.zip` files. |
| `storageState.json`, `mcp.json` | Plumbing, not findings: the minted Playwright storage state and the `--mcp-config` fed to `claude -p`. Useful for debugging why the explorer couldn't reach a page, otherwise ignorable. |
| `cycle.pid` | The held E2E cycle this explore started; `down` stops only that one. Not a finding artifact. |

## 6. The oracles, standalone

The explorer runs the oracles as it goes, and the harness runs one final pass
at teardown — but you can also run them yourself against a stack that's
already up (e.g. mid-`/explore`, or after driving the app by hand):

```bash
cd backend && venv/bin/python -m e2e_oracles [--json] [--check ciphertext|counts|graph|logscan|orphans] [--user ID]
```

- `--check` is repeatable; omit it to run all five (default, sorted order).
- `--json` emits structured `Finding` records instead of the text report —
  useful when quoting evidence into a GitHub issue.
- `--user` selects which seeded user's data to check (default
  `rich-user-active`).
- Exit codes: `0` clean, `1` findings, `2` infra error (a check crashed, or
  itself returned an `oracle-error` finding — treat the whole run's other
  results as untrustworthy when this happens, not just the failing check).
- Needs the stack up (`make e2e-up` or `scripts/explore.sh up`) — it hits the
  local Postgres directly and the backend's `/api/health`-adjacent surface.
- The `logscan` allowlist is **empty on purpose** (#628). It used to suppress
  `[RAG] _index_document_chunks failed` as "#439 by-design noise", because
  function mode raised inside the indexer deliberately — and the same entry
  hid a real `TypeError` that kept every catalog-course upload out of
  retrieval for months. Function mode is now a quiet designed skip — the
  document ends `index_status='skipped'`, with an INFO line and no traceback —
  so any `[RAG] indexing doc … failed` traceback (from
  `services/document_indexing.py`, #482) is a genuine finding. The suppression mechanism remains ("N suppressed" in the summary
  line), but before adding an entry, make the by-design case stop logging a
  traceback instead — an allowlist can't tell the failure you expected from
  the one you didn't.

## 7. Triage protocol

For each entry in `findings.md` (explorer-written or oracle-appended):

1. **Reproduce it.** By hand in a browser, or by re-running the relevant
   oracle `--check`. Not reproducible → drop it, with a one-line note in your
   triage record of why. Part of reproducing it is asking whether the
   "wrong" output is actually the function-mode seam working as designed
   (see the worked example below) — that's a drop too, just a different
   reason than "couldn't reproduce."
2. **Reproducible and real** → `gh issue create` with the finding block
   (steps/expected/actual), the oracle JSON if there is any, and the
   `.explore/traces/` path attached. Label it as sourced from exploration so
   it's traceable back to a session.
3. **Already-known** (currently: #449 — `get_courses` per-enrollment fan-out
   produces duplicate `course_id` rows; Library's instance was fixed
   render-side in #451, but Tree/Dashboard/etc. and the
   `DocumentUploadModal` course picker still show it) → don't file a new
   issue. Add the new evidence as a comment on the existing issue only if
   it's actually new evidence (a different surface, a clearer repro, fresh
   oracle output) — otherwise it's just noise on an already-tracked bug.
4. **Noise the oracle wrongly flagged** → that's a bug in the oracle itself
   (a missing allowlist entry, or a judge that's too strict/wrong). Fix it as
   a normal PR against `backend/e2e_oracles/` — don't just delete the finding
   from `findings.md` and move on.

Two worked examples from this harness's own acceptance testing show the
difference between a genuine finding and noise the *harness itself*
(not the oracle) produced:

**Genuine, promotable (category 2).** Resuming a tutor session in one
acceptance run produced a real `500` on `POST
/api/graph/<user>/concept-description`, traced through the browser console →
network tab → backend log to `LookupError: SAPLING_MODEL_MODE=function but
no handler is registered for task 'concept_describe'` — `concept_describe`
genuinely has no handler in `backend/agents/function_handlers_e2e.py`. The
`logscan` oracle independently caught the same `500` and traceback in the
backend log, so this has both a UI-observed repro and oracle corroboration.
It isn't on the known-bugs list — exactly the kind of thing this chapter
exists to surface, and a strong promotion candidate (§8). (It was: filed as
#446, fixed, and promoted into `tutor.spec.ts` — the pipeline working
end-to-end.)

**Seam artifact — drop it, then improve the harness, not the app (still
category 1).** A different run's explorer flagged what looked like a
"wrong-data" bug: uploading a real syllabus PDF came back with a summary
about gradient descent, category "Lecture notes", and concepts "Gradient
Descent"/"Learning Rate" — content belonging to an entirely different,
already-uploaded document. Alarming-looking, but not a product bug: Chapter
2 always runs the document pipeline in function mode
(`SAPLING_MODEL_MODE=function` /
`SAPLING_FUNCTION_HANDLERS=agents.function_handlers_e2e`, forced by
`scripts/explore.sh`), and
`agents/function_handlers_e2e.py`'s classifier/summary/concepts handlers are
*designed* to return the same fixed constants
(`E2E_DOC_CATEGORY`/`E2E_DOC_ABSTRACT`/`E2E_DOC_CONCEPTS`) for every upload
regardless of the file's real content — the module's own docstring says so
("Fixed output... Echoing request content back would couple the constant to
route-side prompt assembly"). The pipeline was working exactly as designed;
the explorer just didn't know that. **The tell:** the "wrong" text is a
byte-for-byte match to one of `function_handlers_e2e.py`'s `E2E_DOC_*` (or
`E2E_TUTOR_REPLY`, `E2E_QUIZ_*`) constants — here, `E2E_DOC_ABSTRACT`'s
"gradient descent... loss surface... learning rate" wording and the fixed
`lecture_notes` category. If a finding's "wrong" content matches one of
those constants verbatim, it's the seam, not the app (likewise the quiz's
"Only 3 questions were ready for this concept" toast: the function-mode quiz handler always
returns exactly 3 questions, so any requested length above 3 is reported as a short delivery —
the honesty check working, not a generation bug) — drop it, and if it
recurs, improve `scripts/explore/explorer-prompt.md`'s ground rules to name
the pattern explicitly so a future explorer recognizes it before writing the
stub, rather than filing an issue against the harness's own known-fixed
output.

By contrast, #355 (the graph's duplicated CS subject-root hub) used to show
up in the graph oracle on essentially every run against the rich seed data —
that was the known-not-new case category 3 above exists for, back when #355
was still open (it's since been fixed by #447; see the §8 note on its
`graph.spec.ts` assertion).

## 8. Promotion pipeline

Triage produces GitHub issues; the pipeline that actually matters is turning
the *right* ones into permanent regression coverage. The epic bar (#403):
**at least 3 findings promoted into Chapter 1 regressions in the first
month.**

Promotion path: issue → a scripted journey in `frontend/e2e/*.spec.ts`,
written in the existing specs' style —

- Fixtures-based `test` (see `frontend/e2e/support/fixtures.ts`), not raw
  Playwright boilerplate.
- Assertions against the database go through `support/db.ts` (raw SQL over a
  direct Postgres connection) — journeys never hand-roll DB plumbing.
- Any new `data-testid` follows `docs/frontend-testids.md`'s naming
  convention; see that doc's "Adding a surface" section for the doc-row +
  `eslint.config.mjs` `files`-array update a new surface needs.
  `npm run lint:baseline` is only for clearing legacy debt in
  `eslint-suppressions.json`, not something a new surface should lean on.

If the promoted journey documents a bug that's still open and must stay red,
ride it in on `test.fixme` with the bug number — exactly how
`frontend/e2e/graph.spec.ts` carried its `#355` assertion (marked `fixme`,
not relaxed, with companion tests asserting everything #355 did *not*
corrupt) until the fix landed in #447 and the test was un-`fixme`'d — the
intended lifecycle.

## 9. Cadence + cost

Suggested cadence: one bounded headless run a week, plus one after any merge
you'd call risky (auth, graph, upload/extraction, or anything touching the
Gemini/function-handler seam).

Cost is bounded but real: each run spends actual Claude tokens (bounded by
`EXPLORE_MAX_TURNS` — the default 40-turn budget is the knob to shrink if
you're cost-conscious). Wall-clock is warm-cache-dependent: observed full
runs (boot → explore → oracle → teardown) land in the 2-4 minute range with
a warm Next build and an already-cached `@playwright/mcp`; budget closer to
~10 minutes for the very first run on a machine, which additionally pays for
the `npx @playwright/mcp` download and a cold test-profile Next build (see
§3).

## 10. Slots & hygiene

Each local E2E stack runs in a numbered **slot** with its own ports and its
own Supabase project (`scripts/lib/e2e-slot.sh`; table in
`docs/local-supabase.md`). `scripts/explore.sh up` starts a cycle held in the
background (`scripts/e2e-cycle.sh --background`, the same owner as
`make e2e-up`), which takes the first free slot (or `E2E_SLOT`) and keeps it
for the entire session (both the headless full pipeline and the interactive
`up`/`down` pair); the browser targets that slot's frontend (printed by `up`),
never the dev app's :3000. `down` stops that cycle, which tears the stack down.

Rules that follow from that:

- **Explorations and Playwright cycles can run side by side**, up to the
  number of slots (5). When every slot is busy, `up` waits for one to free
  up; it touches nothing of another session's.
- **One stack per checkout** — `.explore/` and `.e2e/` are per checkout, so
  `up` refuses while the checkout holds a stack (`make e2e-up`, another
  explore). Explore from another worktree, or `make e2e-down` first.
  `down` only ever stops the cycle its own `up` started.
- **A sharded run takes several slots.** `make e2e SHARDS=N` claims up to N
  of them for its whole run, so an exploration started meanwhile gets what is
  left, or waits.
- **Always end a session via `down`.** For `make explore` this happens
  automatically. For `/explore` or a manual `scripts/explore.sh up`, that
  means `make explore-down` (or `scripts/explore.sh down`) — every time,
  even after an error. Skipping it leaves the stack running and its slot
  taken until someone runs `explore-down` by hand.

## 11. Troubleshooting

- **"this checkout already holds an E2E stack"** — `make e2e-up` or another
  explore is running in this checkout. Finish it (`make e2e-down` /
  `make explore-down`), or explore from another worktree.
- **`POST /api/auth/test-login` 404s** — `backend/.env`'s `APP_ENV` is not
  `local` or `test`. This route is hard-gated on that check; fix `.env` and
  restart the backend.
- **The explorer never seemed to drive the browser** (`session.log` has no
  `[tool_use] mcp__playwright__*` lines) — check `.explore/mcp.json`'s flags
  against `npx -y @playwright/mcp@0.0.78 --help`; in particular confirm
  `--isolated` is present (without it, the MCP server reuses one persistent
  Chrome profile per repo path and silently ignores `--storage-state` on a
  reused context — the historical #399 follow-up bug this harness had to
  fix).
- **Oracle exits 2** — either the stack isn't actually up (`make e2e-up`
  first, or check `.e2e/*.log`), or the DB URL the oracle resolved isn't
  pointed at the local stack. Re-run with `--json` to see which check raised.
- **Stale `.explore/` from a previous run** — don't worry about manually
  cleaning it; the next `up` wipes it before writing fresh artifacts. Triage anything you care about first (§7).

## 12. Windows + Git Bash (#532)

The lane was written on Linux and parts of it assumed Linux. What has been
changed for Git Bash, and how far each one is actually trusted:

| Thing | Where | State |
| --- | --- | --- |
| `flock` does not exist | `scripts/lib/locks.sh` | **Fixed, logic tested on Linux.** The slot and checkout locks go through `e2e_lock_take`/`_drop`/`_free`; without `flock` they fall back to an atomic `mkdir` keyed on the holder's pid, so a dead holder's lock is stolen rather than held forever. Both implementations are held to one contract by `backend/tests/test_windows_e2e_portability.py`. Pid reuse is the fallback's one blind spot: a genuinely stuck lock is `rm -rf <lockfile>.d`. |
| npm runs package.json scripts through `cmd.exe` | `frontend/scripts/with-env.mjs`, used by `build:test` / `start:test` | **Fixed, unverified on Windows.** The scripts no longer open with POSIX `VAR=value` prefixes, so they run from cmd.exe, PowerShell or a POSIX shell, by hand or in the lane. `frontend/scripts/with_env.test.ts` runs both the way each shell would. The lane also still exports `npm_config_script_shell` (`set_npm_script_shell` in `scripts/lib/local-common.sh`), the issue's own workaround. `build-storybook` keeps its prefix: it is a Cloudflare build command and not on this lane. |
| Windows venvs are `venv/Scripts/python.exe` | `$VENV_PY` (`local-common.sh`), `export_e2e_seed_python`, `venvPython()` in `frontend/e2e/support/db.ts` + `decrypt.ts` | **Fixed, unverified on Windows.** The harness tries both layouts, and the cycle exports `E2E_SEED_PYTHON` in native form (node cannot spawn a `/c/…` MSYS path) — also written into `.e2e/env.sh`. `scripts/explore.sh`, `gallery-shots.sh` and `figma-capture.sh` still name `venv/bin/python` directly: those lanes remain POSIX-only. |
| `setsid` does not exist / teardown leaks `next start` | `scripts/e2e-up.sh` (port-owner pid), `scripts/e2e-down.sh` (`taskkill //T`) | **Fixed, tested on Linux with stubs, unverified on Windows.** `e2e-up` records the pid that owns the frontend port, which is a Windows pid; bash's `kill -0` cannot see those, so teardown took the live server for dead and skipped it. It now asks `netstat` whether that pid still owns the port, and if so runs `taskkill`. |
| `supabase db reset` fails half-way | `scripts/local-db-reset.sh` | **Recovery only.** A failed reset used to leave a half-built storage schema, so the next `db.migrate` died on `column "public" of relation "buckets" does not exist` — which reads like a migration bug. The script now recreates the volume instead (`LOCAL_DB_RESET_RECREATE=0` to refuse); this costs local Storage objects. Why the reset's container fails at all is undiagnosed and needs the Windows box. The E2E lane is unaffected: it never calls `db reset` (a slot's volume is dropped on teardown). |
| Playwright workers die with `STATUS_HEAP_CORRUPTION` | — | **Open, needs a Windows box.** `frontend/playwright.config.ts` already pins `workers: 1`, which is the only lever in the repo; the rest is a Node/Playwright/Win10 investigation. |

Nothing in this section has been executed on Windows. Treat the "unverified"
rows as plausible-and-reviewed, not as proven, and update this table the first
time someone runs the lane there.
