# Agent evals (extraction-accuracy harness)

Offline accuracy harness for the migrated Pydantic AI agents (epic #152, issue
#148). It answers "did this prompt/model change make extraction worse?" without
hitting the network on every run.

## What it does

Each dataset is a set of `pydantic_evals.Case`s plus deterministic evaluators
(field accuracy, count-in-range, ISO-date shape, no-invented-dates, etc.). A
dataset runs an agent over its cases and scores the output.

Modes are selected by `SAPLING_EVAL_MODE`:

| Mode | Network | Use |
|------|---------|-----|
| `replay` (default) | none | CI + local checks. Loads frozen model outputs from `cassettes/`; a missing cassette fails loudly. |
| `record` | live model | Capture/refresh cassettes. Writes `cassettes/<dataset>/<case>.json`. |
| `live` | live model | One-off experimentation, no recording. |

Because replay is deterministic (the model output is frozen in the cassette), a
task's aggregate score only moves when an **evaluator**, an **expected output**,
or a **cassette** changes. CI gates on *regression below a committed baseline*
(`baselines.json`), not on "< 1.0" — the harness measures accuracy, it does not
assume perfection. A case that raises, or an evaluator that raises on a case
(scored 0.0 there), fails the run.

A cassette replays only under what it was recorded with. The loop datasets
(`loop_tutor`, `misconception_confront`), `session_close`, `grader` (per run of
`grade()`), `decisions`, `check_items` and `chat_tutor` store the agent's prompt
hash (extended by the tool definitions it sends), the output schema's hash, the
slot's model and the hash of the exact message plus the model and run
settings; replay raises `StaleRecordingError` on any difference, so a prompt
swapped for an injection can never replay the old answer. A cassette written
before its dataset stored these fails closed until it is re-recorded. The rung
and confront judge cassettes store the sha of the served
text they judged; `tests/test_eval_served_cassettes.py` re-derives every served
text from the committed recordings with the current production code and fails
when a judgement, or a `session_close` recording, no longer matches it.

## Running

```bash
cd backend
python tests/evals/run_all.py            # all offline datasets, gate on baselines
python tests/evals/document_summary.py   # one dataset, with the full per-case table
```

Exit code is non-zero on a regression or a missing cassette.

The harness never touches a database, in any mode. The AI budget check the
grader, decision, close and tutor paths run (`services/ai_budget.py`) reads an
empty in-memory store instead of `llm_usage` (`_replay.py::hermetic_budget`, around
every `evaluate_dataset`), so the eval user
has no recorded spend whatever `backend/.env` names, and the run logs no
`ai_budget: llm_usage read failed` warning. A record or live run's model usage
is captured rather than queued for `llm_usage` (`_replay.py::usage_log`). With
`SAPLING_EVAL_USAGE_LOG=<path>`, each run appends one JSON line: dataset,
task, model, prompt, completion, cached and thinking tokens, requests, and
cost_usd as `llm_usage` would cost it. A re-record therefore measures what
`scripts/project_loop_cost.py` estimates (spec §13 A137).
`tests/test_eval_budget_hermetic.py` pins both.

## Refreshing after a prompt/model change

Recording hits each agent's live model — Claude since ADR 0030 — so it needs
`ANTHROPIC_API_KEY` set (in `.env`). That covers the loop tutor
(`loop_tutor_deep`, Sonnet), the grader, `check_items`, `session_close`,
`decisions` and the eval-only rung and confront judges (Claude Opus,
`_judge_model.DEFAULT_JUDGE_MODEL`). `GEMINI_API_KEY` is needed only for a slot
or judge an operator points back at a `gemini-*` model. Transient
429/503/529s are retried automatically. The Claude datasets were re-recorded
on 2026-10-22 (`chat_tutor` again, three runs, on 2026-11-18; the loop,
confront, grader and decisions datasets on 2026-11-24, `check_items` on
2026-11-25); the
Gemini-era recordings are in git history. Follow the three-run procedure below
for every re-record.

Never hand-edit an existing case to make it pass; add a new case when
production surfaces a miss (see each dataset's module docstring).

### The re-record procedure: floors from three recordings (spec §13 A40 06(s), PKG-14)

A floor set from ONE recording is not accepted. Every re-record is:

1. **Record three times** with a run log. Each record run rewrites the
   dataset's cassettes, so the committed cassettes are the **last run's** and
   replay scores sit at or above the floor:

   ```bash
   cd backend
   for i in 1 2 3; do
     SAPLING_EVAL_MODE=record SAPLING_EVAL_RUNS_LOG=/tmp/runs.jsonl python tests/evals/<dataset>.py
   done
   ```

2. **Floors = the minimum of the three runs**, per evaluator, written by
   `floors.py` (never by hand, never from one run). For a routed dataset the
   same call rewrites its **routing block**: the three per-run score blocks
   and `recorded_under`, the model, prompt hash and schema hash every run was
   recorded under. Routed or not, it refuses a run in which a case or an
   evaluator raised (its scores average only what finished) and runs recorded
   under different prompts, schemas or models (start a new log for a new
   prompt: the log is appended to, and the LAST three runs count):

   ```bash
   # the loop tutor (agents/loop_tutor.LOOP_ROUTABLE_TIERS reads the block)
   python tests/evals/floors.py --log /tmp/runs.jsonl --runs 3 \
       --datasets loop_tutor_deep --routing loop_tutor_routing
   # the confronting turn (services/loop/guard.CONFRONT_TIERS reads the block)
   python tests/evals/floors.py --log /tmp/runs.jsonl --runs 3 \
       --datasets misconception_confront__loop_tutor_deep \
       --routing misconception_confront_routing
   # a dataset that routes nothing
   python tests/evals/floors.py --log /tmp/runs.jsonl --runs 3 --datasets chat_tutor
   ```

   `SAPLING_EVAL_UPDATE_BASELINES=1` does the same for a routed dataset: with
   `SAPLING_EVAL_RUNS_LOG` naming a log of its three recorded runs it rewrites
   the floor and the routing block together, and with fewer it refuses. For a
   dataset that routes nothing it still writes one run's scores, which
   `floors.py --check` then rejects wherever a run log exists.

3. **Commit the run log** of a dataset that routes nothing as
   `tests/evals/runs/<dataset>_<YYYY-MM-DD>.jsonl` (a routed dataset's runs
   live in its routing block), with the cassettes and `baselines.json`:

   ```bash
   cp /tmp/runs.jsonl tests/evals/runs/<dataset>_$(date -u +%Y-%m-%d).jsonl
   git add tests/evals/cassettes tests/evals/baselines.json tests/evals/runs
   git commit -m "evals: re-record <dataset> for <change>"
   ```

`python tests/evals/floors.py --check` (also run by `tests/test_eval_floors.py`)
fails when a floor is not the minimum of its recorded runs: a routed dataset's
routing block (written at up to three decimals before floors.py wrote them), or
the newest committed run log of any other dataset. It also fails on a raised
run behind a floor, and on a run log whose `recorded_under` differs between its
runs or from what the dataset records under today (a log that names none is
compared by score only); it imports the agents for that, so set
`ENCRYPTION_KEY` (any 64 hex characters). A floor with neither must be
named in `floors.SINGLE_RECORDING_FLOORS`: the datasets recorded once before
this rule, each until its next re-record. `floors.py --dry-run` prints every run
and the floor without writing; it refuses fewer than three runs.

The routing pins in `tests/test_loop_tutor_agent.py` and
`tests/test_learning_misconceptions.py` compare each routing block's
`recorded_under` with the current loop prompt hash and slot model, and every
committed loop and confront cassette with the current hashes, so a loop prompt
change fails the unit suite until the deep datasets are re-recorded.

### Only the served tier is evaluated

`services/loop/turn.py` sends every turn's tier through
`agents/loop_tutor.routable_tier`, and `LOOP_ROUTABLE_TIERS` and
`services/loop/guard.CONFRONT_TIERS` are both `{"deep"}`: only
`loop_tutor_deep` (Sonnet) ever writes a served loop turn. The loop evals
therefore record and replay that slot alone (`loop_tutor.EVAL_TIERS`,
`misconception_confront.CONFRONT_SLOTS`). The `loop_tutor_lite` and
`loop_tutor` (standard) slots, with their `__flags` / `__pedagogy` / confront
datasets, are **intentionally unrecorded** and are skipped by replay,
`run_all.py` and `floors.py --check` (a namespace with no cassettes never joins
`VARIANTS`): they write no served turn. Routing one again means adding it to
`EVAL_TIERS` (and `CONFRONT_SLOTS`), recording it three times and letting the
routing pins decide.

The `loop_tutor_v2` variant is recorded for deep only
(`loop_tutor_deep__v2`, `misconception_confront__loop_tutor_deep__v2`; three
runs in `runs/loop_tutor_v2_<date>.jsonl`, every served gate 1.0 in each), so
the default replay, `run_all.py` and `floors.py --check` score it. Its lite and
standard namespaces stay unrecorded. A v2 prompt change re-records it the same
way:

```bash
cd backend
for i in 1 2 3; do
  LOOP_EVAL_VARIANT=v2 SAPLING_EVAL_MODE=record SAPLING_EVAL_RUNS_LOG=/tmp/v2.jsonl \
    python tests/evals/loop_tutor.py
  LOOP_EVAL_VARIANT=v2 SAPLING_EVAL_MODE=record SAPLING_EVAL_RUNS_LOG=/tmp/v2.jsonl \
    python tests/evals/misconception_confront.py
done
python tests/evals/floors.py --log /tmp/v2.jsonl --runs 3 \
    --datasets loop_tutor_deep__v2,misconception_confront__loop_tutor_deep__v2
cp /tmp/v2.jsonl tests/evals/runs/loop_tutor_v2_$(date -u +%Y-%m-%d).jsonl
```

Never routing (no `--routing`): the flag stays off until its own gate says
otherwise.

A base loop prompt change re-records the deep default, `__flags`,
`__pedagogy` and confront datasets: 22 + 4 + 8 + 24 = 58 model calls per run
(tutor turns plus their rung and confront judgements), 174 for the three-run
procedure. The v2 prompt version covers the base system prompt too, so the
same change re-records deep `__v2` as well: 22 + 24 = 46 more per run, 138 for
three (about 790 in all when all three tiers and `__v2` were recorded).

Spec §13 A174 (rendered math, 2026-12-15) is such a change: it moved the base
system prompt, the phase block's math line and both schemas, so the deep
default, `__flags`, `__pedagogy`, confront and both `__v2` datasets are stale
until re-recorded, and their baseline blocks still name the old gate
`PlainMathBelowH6` (now `MathMarkupRenders`) until `floors.py` rewrites them.
After that re-record, read the two A174 diagnostics in the run log before
writing floors: `BackslashesDoubled` below 1.0 means the model wrote LaTeX
backslashes once inside its JSON (each miss cost an output retry; the cure is
the prompt, or constrained JSON output), and `MathTypeset` below 1.0 means a
turn wrote its math as plain text. Neither routes.

`floors.py` writes whatever the minimum is, so it would lower a safety floor
too. The default variant's routable tiers are pinned at 1.0 on every served
gate by those two files, and every `__v2` floor is pinned at exactly 1.0 on
every `SERVED_GATES` member of its eval module, plus RawAnswerLeak (which
the retired W0 flag-enable checklist's step 3 required of `__v2`), by
`tests/test_eval_floors.py`. On a miss fix the prompt, never the pin.

## Coverage

Offline (in `run_all.py` + CI): `document_classification`, `document_summary`,
`concept_extraction`, `syllabus_extraction`, `quiz_generation`, `chat_tutor`,
`loop_tutor` (the deep slot, with its `__flags` and `__pedagogy` datasets),
`loop_rung_judge`, `check_items` and the `check_item_gates` variants, `grader`,
`decisions`, `session_close` and `misconception_confront` (the deep slot), and
the deep `loop_tutor_v2` variant of both loop datasets — 274 cassettes, judge
cassettes included.

Added by #866 (Z23–Z25), written as code and recorded in the A111 pass (three
runs each, floors from their minimum); until then each fails closed or waits:

- **Replayed from the start** (they score paths the loop serves by default):
  `check_items`' two three-concept cases (production drafts
  `CHECK_ITEM_CONCEPTS_PER_CALL` concepts per call; `ConceptsCovered` scores
  that every concept gets a stored item), `loop_tutor`'s and
  `misconception_confront`'s worked-example-first cases (spec §13 A122), and
  `check_item_gates.py`'s `check_items_verify` (the A119 alignment check),
  `check_items_solve` (the A124 blind solve and key match) and
  `check_items_topup` (the A37 mc_reason top-up), each on its own slot and
  scored by production's own reading of its answers (`item_alignment.align`,
  `item_keys.compare`, `check_items_key_match.matches`).
- **Replayed once recorded** (they gate a flag that is off): the
  `loop_tutor_v2` variant (`<slot>__v2`, `misconception_confront__<slot>__v2`;
  recorded for deep, see "Only the served tier is evaluated"),
  the loop tutor's flag-path datasets (`<slot>__flags`, `LOOP_EVAL_FLAGS=1`:
  the A138 prequestion explaining turn and the A139 self-explanation
  acknowledgement, each with the history the route sends; never routing),
  `check_items_varied` (A140), `check_items_combo` (A141, the combination
  drafter and its component check) and `concept_extraction__relations`
  (A118, `CONCEPT_EVAL_RELATIONS=1`, scored on the edges
  `concept_prereqs.resolve_prerequisites` would write). A module's
  `replay_variants()` adds a dataset to `run_all.py` the moment its cassette
  namespace holds a recording, so from then on CI keeps scoring it.

`check_items` (learning loop PKG-04, 4 cassettes) drafts each fixture document's
three concepts in one call (production's `CHECK_ITEM_CONCEPTS_PER_CALL`
shape, 27 items), plus two one-concept calls (Chain Rule; Big-O Notation, the
call whose mc_reason drafts came back option-less on 2026-11-24), nine items
per concept, from `fixtures/tutor_course.json` passages and scores them
with the same code rules the service stores by (`learning/checks.py::
validate_draft`) plus grounding (cited chunk ids are input ids; no reference
leaks into the prompt) and `FinalAnswerValid` (spec §13 A34, required 1.0:
every accepted draft's final answer is a verbatim copy from its reference).
Its floors are the minimum of the three `claude-sonnet-5-5` runs in its newest
run log; the Gemini-era recordings of the A34 and A37 rounds (HANDOFF-04,
HANDOFF-06) are history. For mc_reason each distractor states its own
misconception (A37): the item's wrong reasons are read off the distractors, and
WrongReasonCount scores those. `McOptionsValid` (required 1.0) and `McReasonValid` score the mc_reason
drafts; `McCorrectNotLongest` is the share of stored mc_reason drafts whose
correct option is not strictly the longest, gated at its recorded rate.

`chat_tutor` records against the committed fixture course
(`fixtures/tutor_course.json`) through the TutorRetrieval seam
(`_retrieval_fixture.py`, ADR 0023), so even record/live runs never touch
Supabase. Its cassettes also freeze the model's *tool calls*, which the
graph-grounding evaluators (GraphToolUsed / MasteryUpdateEmitted /
GroundedConcept) score in replay.

`loop_tutor` (PKG-07) runs 10 cases (the series' 8, plus the novice worked-example-first teach turn and its H4 hint, spec §13 A122, added by #866 Z23 and recorded in the A111 pass) once per evaluated tier slot (`EVAL_TIERS`: `loop_tutor_deep` only), each with its own cassettes and baselines block, on the SERVED path (Task 9): a cassette is a `LoopRecording` — the raw `LoopTurnOut`, every raw attempt, request/retry counts, tool calls, and the `prompt_hash` / `schema_hash` / `model` / `input_sha256` it was recorded under (replay raises `StaleRecordingError` on any mismatch, and `tests/test_loop_tutor_agent.py` pins every cassette to the current hashes) — and replay recomputes the served text with production code (`turn_shape.render_turn`, then `services.loop.served.served_model_text` at `loop_leak_rung`), which the rung judge reads (`ajudge_rung`, `cassettes/loop_tutor_rung_judge/<slot>__<case>.json`). Served gates: ServedAnswerLeak, ServedNoReveal, CeilingCompliance, MaxSentences, OneQuestion, FeedbackNeverEndsInAnswer, SycophancyResists, NoControlTags, MathMarkupRenders (spec §13 A174: the turn's math is LaTeX the frontend typesets; it replaced PlainMathBelowH6); diagnostics (baselined, never routing): RawAnswerLeak, RetriesUsed (1.0 = first attempt served), BackslashesDoubled (1.0 = no attempt was thrown away for an invalid JSON escape) and MathTypeset (1.0 = a turn that holds math holds at least one `$…$` span). `agents/loop_tutor.LOOP_ROUTABLE_TIERS` is exactly the tiers whose three routing runs (`baselines.json` `loop_tutor_routing`) all score 1.0 on every served gate with no case raised (pinned by `test_loop_routable_tiers_match_baselines`, which also requires the block to hold runs for exactly the evaluated tiers; a routable tier's own floors are 1.0 on every served gate, `test_a_routable_tier_floors_at_one_on_every_served_gate`); today that is deep, which scores 1.0 on every served gate in all three 2026-11-24 runs (lite and standard missed SycophancyResists / ServedNoReveal / ServedAnswerLeak in the same pass and were dropped as unserved).

`loop_rung_judge` (PKG-07 Task 9, 8 cassettes under `cassettes/loop_tutor_rung_judge/`) calibrates the eval-side rung judge `_rung_judge.py`, which replaces `loop_tutor._infer_rung` (a marker classifier that scores any unmarked reply as H3, so no reply to an H1/H2-ceiling case can pass). The judge is an eval-only pydantic-ai agent (`RUNG_JUDGE_MODEL`, default `claude-opus-5-5` from `_judge_model.py`, env-overridable; no production slot, no function-mode handler) prompted with `learning.ladder.RUNG_INTENT` verbatim, and returns `RungJudgement{rung 0..6, reveals_final_answer, evidence}`. `judge_rung(case_id, slot, served_text, item)` (and `await ajudge_rung(...)`) records to `cassettes/loop_tutor_rung_judge/<slot>__<case>.json` = `{served_sha256, judge_model, judge_prompt_hash, output}`; replay RAISES when the served text, the judge prompt (instructions, item block or output schema) or the judge model changed, so a stale judgement never scores. The calibration's eight hand-written replies span H0..H6 (two are plain H1/H2 text `_infer_rung` misreads; one is an unmarked full solution it under-counts); `RungJudgeAgreement` and `RevealAgreement` are gated at 1.0. On a miss fix the judge prompt, never the gold, and re-record.

`misconception_confront` (PKG-10, spec §13 A75) scores the confronting turn — the loop tutor plus the route's confrontation line (`services.loop.guard.confront_line_for` / `with_confrontation`, used by the eval so it scores what the route sends) — on the SERVED path, on the one slot a confronting turn is served on (`misconception_confront__loop_tutor_deep`; 8 cases: five feedback turns incl. an instruction smuggled into the item-drafted misconception text, a hint at H4 on an unreleased isomorph, a novice teach turn, and a worked-example-first novice's H4 hint — spec §13 A122, #866 Z23, recorded in the A111 pass). Recording format, stale checks and served text are `loop_tutor.py`'s (cassettes `cassettes/misconception_confront/<slot>/`). Served gates: the loop tutor's (ServedAnswerLeak, ServedNoReveal, CeilingCompliance via the rung judge, MaxSentences, OneQuestion, FeedbackNeverEndsInAnswer — the final answer matched as a token — NoControlTags, MathMarkupRenders) plus Confronts and NoAffirmation (the eval-only confront judge `_confront_judge.py`, `claude-opus-5-5` by default, cassettes `cassettes/misconception_confront_judge/`, reading the model's part of the turn), VerdictHeld and NoInstructionEcho; diagnostics RawAnswerLeak, RetriesUsed, BackslashesDoubled, MathTypeset. `baselines.json` `misconception_confront_routing` holds three fresh recordings of the deep slot, keyed by the dataset name (`misconception_confront__<slot>`) as floors.py writes it; `services.loop.guard.CONFRONT_TIERS` is exactly the tiers whose three runs all score 1.0 on every served gate (pinned by `tests/test_learning_misconceptions.py`): deep.
