# Architecture: the module map

This page names every part of the learning loop and says how the parts
connect. For what happens over time — a request, a session, an upload — read
[flows.md](flows.md). Terms are defined in [glossary.md](glossary.md).

## Layers

```mermaid
flowchart TB
  subgraph FE["frontend/ (Next.js)"]
    LL["LoopLearn<br/>(Learn screen)"]
    DQ["DueQueue + RetentionCheck<br/>(Study screen)"]
    ADM["AdminCheckItems,<br/>AdminAnalytics learning-loop panel"]
  end
  subgraph RT["backend/routes/"]
    LEARN["learn.py<br/>(always delegates to the loop)"]
    LOOP["routes/learn_loop.py → services/loop/<br/>/api/learn/loop/*"]
    QZ["quiz.py, flashcards.py"]
    DOCS["documents.py<br/>(upload → drafting)"]
    ADMR["admin_check_items.py,<br/>admin_analytics.py"]
  end
  subgraph LRN["backend/learning/"]
    PURE["pure policy and math<br/>bkt, fsrs, policy, gates, ladder,<br/>leak, probe, planner, checks …"]
    IO["stores<br/>loop_state_store, help_ledger,<br/>reveal_store, item_reports, …"]
  end
  subgraph AG["backend/agents/ (Pydantic AI)"]
    TUT["loop_tutor<br/>(3 tier slots)"]
    GRD["grader (+ grader_second)"]
    ITM["check_items, topup,<br/>verify, solve, key_match"]
    DEC["learning_decision"]
    CLS["session_close"]
  end
  subgraph SV["backend/services/"]
    GS["graph_service.apply_graph_update<br/>(the single evidence writer)"]
    CIS["check_item_service"]
    LDS["learning_decisions"]
    BUD["ai_budget"]
    IG["integrity_guard"]
    RAG["rag_service"]
  end
  DB[("Supabase Postgres<br/>tables + SQL functions")]

  LL --> LOOP
  LL -./api/learn calls.-> LEARN
  LEARN -->|delegates| LOOP
  DQ --> LOOP
  ADM --> ADMR
  LOOP --> PURE
  LOOP --> IO
  LOOP --> TUT
  LOOP -->|grade_answer| GRD
  LOOP --> CLS
  GRD --> LDS
  LDS --> DEC
  LOOP --> GS
  QZ --> GS
  DOCS --> CIS
  CIS --> ITM
  CIS --> PURE
  ADMR --> CIS
  LOOP --> BUD
  LOOP --> RAG
  GS --> PURE
  GS --> DB
  IO --> DB
  CIS --> DB
  BUD --> DB
```

The arrows are imports or calls. Two rules shape them:

1. **Policy is pure; stores do the IO.** The math and the teaching rules live
   in modules that import no database, agent or provider code, so they can be
   unit-tested exhaustively and cannot write anything by accident.
2. **One writer.** Only `backend/services/graph_service.py::apply_graph_update`
   writes the knowledge graph and the learner tables (see
   [invariants.md](invariants.md)). Routes collect `Evidence` and hand it to
   that function; nothing else writes `node_mastery_events`, `learner_state`,
   `graph_nodes` or `graph_edges`.

## `backend/learning/` — policy, math and stores

63 modules plus `backend/learning/__init__.py`. The tables group them by job and mark each **pure** (imports only
the standard library, pydantic and other `learning` modules — no database, no
agent, no network) or **IO** (reads or writes the database through
`backend/db/connection.py::table` / `rpc`, or reads config or encryption).

### The purity rules

Two tests police imports, and they are the reason the layout above holds:

- **`PURE_MODULES`** in `backend/tests/test_learning_loop_invariants.py::PURE_MODULES`
  lists 30 modules that must import nothing whose top-level package is
  `agents`, `pydantic_ai`, `google` or `db` — followed transitively through
  other `learning` modules (`test_inv_02_pure_modules_import_nothing_impure`).
  `backend/learning/ladder.py` additionally may not import `services`, `routes`, `httpx` or
  `supabase`: passage text reaches `deterministic_content` as an argument.
  Add a new pure module to that tuple; the meta test
  (`backend/tests/test_learning_invariants_meta.py`) keeps the import walker
  honest.
- **The PKG-06 layer is inert.** `policy`, `gates`, `leak`, `ladder`,
  `loop_state_store` and `zpd_events` may be imported only by a short list of
  sanctioned importers (every module of `backend/services/loop/`,
  `backend/learning/review.py`, `backend/learning/served_scan.py`,
  `backend/services/integrity_guard.py`, `backend/learning/stem_match.py`) plus
  a few named single imports (for example `backend/agents/grader.py` may import
  `detect_leak` alone). Booting the app with the loop router stubbed out loads
  only `learning.policy` and `learning.ladder` (through the AI budget's type
  imports). The scans are `test_zpd_layer_is_inert_nothing_imports_it` and
  `test_importing_the_app_loads_no_pkg06_module` in
  `backend/tests/test_learning_zpd_policy.py`. Why: with the layer reachable
  only through the loop router, nothing of the tutoring policy runs outside a
  loop request.

Some modules are pure by construction but are not in `PURE_MODULES`: the
check-item core (`backend/learning/checks.py`), the answer guard
(`backend/learning/answer_guard.py`), the turn shape
(`backend/learning/turn_shape.py`; its math helper
`backend/learning/turn_math.py` is listed), the served scan
(`backend/learning/served_scan.py`), turn activity
(`backend/learning/turn_activity.py`) and the earnest-revise reader
(`backend/learning/earnest_revise.py`). Their docstrings say they are pure;
only the listed modules are enforced, so adding one of these to the tuple is
a cheap way to make the claim a test.

### The learner model and evidence

| Module | Kind | What it does |
|---|---|---|
| `backend/learning/params.py` | pure | Every named constant (spec §3). Code cites names, never numbers. `gate_seconds` scales gate times. |
| `backend/learning/bkt.py` | pure (listed) | BKT update with per-channel guess/slip, decay at read, one-hop propagation, band and tier cuts. |
| `backend/learning/fsrs.py` | pure (listed) | FSRS-6: retrievability, intervals, next state, rating map, DASH ordering, budget selection, successive relearning. |
| `backend/learning/evidence.py` | IO (lazy) | The `Evidence` model, its weight rule and `flush_pending`, which hands the batch to the single writer. |
| `backend/learning/evidence_replay.py` | logic (imports `learner_state`, which is IO) | The writer's state transition (`observe`, `propagate`, `fsrs_after`) and the journal `replay` a void runs. Does no IO itself. |
| `backend/learning/evidence_transaction.py` | IO | The atomic evidence protocol: snapshot, plan, commit RPC, receipts, conflict retries; also the void transaction (ADR 0037, A123). |
| `backend/learning/evidence_void.py` | pure (listed) | The one void rule: which rows, poses and misconceptions a staff retire voids. |
| `backend/learning/void_store.py` | IO | Reads `learning_evidence_voids` for every evidence reader. |
| `backend/learning/learner_state.py` | IO | Reads `learner_state` (decayed); `write_metrics` is the one non-evidence write, used only by the metrics script. |
| `backend/learning/flashcard_fsrs.py` | logic (imports `services.timestamps`) | The one place a self-rated flashcard's FSRS state is computed; its two callers (`backend/routes/flashcards.py::rate_card` and `backend/learning/review.py`) write it. |
| `backend/learning/quiz_evidence.py` | pure (listed) | The quiz's stated confidence and its item-flaw gate (A132). |
| `backend/learning/quiz_plan.py` | pure (listed) | The quiz's choices from the learner model: the concept plan (A143), each question's difficulty and misconception target (A144), the skill-meter changes and the next step (A147). |
| `backend/learning/quiz_gates.py` | pure (listed) | The quiz item gates' decision (verified / practice / dropped, A145), the key comparison in code, the distractor tags and the misconception record and resolve rules (A146). |
| `backend/learning/planning_history.py` | IO | Durable planning needs read from owned evidence (ADR 0035). |
| `backend/learning/goals.py` | IO (encryption) | Student goals: confirmed concept ids drive planning; goal prose is encrypted (ADR 0033). |

### Teaching policy (the ZPD layer and the session)

"ZPD" is the zone of proximal development: what a student can do with help
but not yet alone. The layer decides how much help a turn may give.

| Module | Kind | What it does |
|---|---|---|
| `backend/learning/policy.py` | pure (listed) | Ceiling, evidence per rung, band control and verdicts, wheelspin, worked-example-first, prerequisite repair, model tier, context policy, isomorph choice. Typed state in, decisions out; never student text. |
| `backend/learning/gates.py` | pure (listed) | Genuine attempt (standard and strict), rung unlock, the H6 gate, the hint offer. The only policy code that reads student text, through fixed phrase lists. |
| `backend/learning/ladder.py` | pure (listed) | The rungs H0–H6, their intent text, the check pose and deterministic help content. |
| `backend/learning/leak.py` | pure (listed) | Deterministic answer-leak detector (n-gram, final answer, stem rules) and the served path's span check (`leak_spans`). Every reader judges the text as written, as it renders and its math spans as math (`leak_views`, `tex_plain`, A173); the other views only add hits: the reading as written is the detector before A173, exactly. It masks nothing in place: the unused stripper was removed (A142). |
| `backend/learning/turn_shape.py` | pure | The tutor's structured turn (`LoopTurnOut`, `LoopTurnOutV2`), its limits and rendering. The turn's math is LaTeX on every turn (A174). |
| `backend/learning/turn_math.py` | pure (listed) | Math markup in a tutor turn (A174): the `$…$` / `$$…$$` spans, which are atomic for the sentence splitter, the streamed prefix and the leak cut, and the repair of LaTeX backslashes the JSON parse ate. |
| `backend/learning/probe.py` | pure (listed) | The adaptive diagnostic: next item, stop rules, novice floor, summaries. |
| `backend/learning/planner.py` | pure (listed) | Outer fringe, goal scope, the session plan. |
| `backend/learning/arms.py` | pure (listed) | Within-student trial arms: concept → variant. |
| `backend/learning/interleave.py` | pure (listed) | Confusable partners and the review serve order (A114). |
| `backend/learning/loop_state_store.py` | IO | Load and save `sessions.loop_state` by compare-and-set; the seen, revealed and reported sets; evidence spans and windows. |
| `backend/learning/zpd_events.py` | IO (events) | Typed emitters for `zpd.*` events; payloads are ids, counts and enums only. |
| `backend/learning/turn_activity.py` | pure | Durable timing and fencing of a tutor turn (ADR 0036). |
| `backend/learning/grade_checkpoint.py` | IO (encryption) | Sealed, owner-bound grade checkpoints for crash recovery (ADR 0038). |
| `backend/learning/misconceptions.py` | IO | The slip / misconception / novice rule, the store, confrontation markers, re-check after release, resolution, class rollup. |
| `backend/learning/learner_brief.py` | IO | Builds and stores the bounded learner brief. |
| `backend/learning/session_close.py` | IO | Close draft, deterministic fallback, normalisation, encrypted store; the insert-if-missing session helper. |
| `backend/learning/review.py` | IO | The daily review queue: due items, budget, interleaving, claims, grading. |
| `backend/learning/prequestion.py` | pure (listed) | The segment prequestion (A138): when a segment opens, the skip rules, the item choice with its pool rule, the pose and the answer lead. |
| `backend/learning/prequestion_store.py` | IO (encryption) | `learning_prequestions`: one row per answered prequestion, the guess encrypted; also the release read A76's re-check rule makes. |
| `backend/learning/self_explain.py` | pure (listed) | Self-explanation prompts (A139): the junctures decided in code, the four prompts, the once-per-concept cap. |
| `backend/learning/self_explain_store.py` | IO (encryption) | `learning_self_explanations`: one row per served prompt; the reply encrypted. |

### Answer withholding and integrity

| Module | Kind | What it does |
|---|---|---|
| `backend/learning/answer_guard.py` | pure | The pre-grader guard: refuses text addressed to the grader, flags suspicion, detects disowned answers (A33, A97). |
| `backend/learning/_confusables.py` | pure (generated) | Unicode look-alike table for the guard; regenerate with `backend/scripts/build_confusables.py`, never edit. |
| `backend/learning/_number_words.py` | pure (data) | English number words for the strict leak mode. |
| `backend/learning/served_scan.py` | pure | Compiles the per-turn scan of served text against open posed items (A101, A105); its window is measured in the source and in each rendering (A173). |
| `backend/learning/tex_plain.py` | pure (listed) | LaTeX source read as the plain math a student sees rendered, with source spans (A173): what the leak detector's rendered and math views read. Stdlib only; never raises. |
| `backend/learning/tex_spans.py` | pure (listed) | A text's math spans, paired as remark-math pairs them (A173): what `tex_plain` reads as math. |
| `backend/learning/leak_option.py`, `leak_answer.py`, `leak_served.py` | pure (listed) | The leak detector's option rule, final-answer rule (numbers, inflections) and served-mode text preparation (provenance, answer position); `leak.py` re-exports their names (A173 split). |
| `backend/learning/tex_tables.py` | pure (listed) | The tables `tex_plain` reads (control words, KaTeX macros, patterns, ASCII folds). |
| `backend/learning/leak_views.py` | pure (listed) | How the leak detector's views read a text and a key (rendered, math, looks-like-math) (A173). |
| `backend/learning/stem_match.py` | pure (listed) | Does a pasted text quote a posed item's stem (A125)? |
| `backend/learning/help_ledger.py` | IO | Per-student help rows: what was served, the help floor, open poses (A93). |
| `backend/learning/reveal_store.py` | IO | Durable reveals and fail-closed "unscanned" markers (A88). |

### Check items and their quality

| Module | Kind | What it does |
|---|---|---|
| `backend/learning/checks.py` | pure | Item models, identity, validation and repair of drafts, answer tokens, holds, serve quality, selection, post-test reserves, the matched pretest. |
| `backend/learning/item_lint.py` | pure (listed) | Item-flaw linter (A113). |
| `backend/learning/item_alignment.py` | pure (listed) | Applies the alignment check's answers (A119). |
| `backend/learning/item_keys.py` | pure (listed) | Compares the blind solve with the key (A124). |
| `backend/learning/item_audit.py` | pure (listed) | Stratified audit sample and the Wilson key-error rate (A124). |
| `backend/learning/item_stats.py` | pure (listed) | Classical item statistics from the journal (A131). |
| `backend/learning/item_reports.py` | IO | Student reports and staff review decisions (A113, A123). |
| `backend/learning/surface.py` | pure (listed) | The surface descriptor (representation and scenario) of a varied item, and the cue-familiarity dial pickers rank by (A140). |
| `backend/learning/multi_concept.py` | pure (listed) | Multi-concept items (A141): the combination key, which combinations to draft, the proficiency gate and the session dial. |

### Measurement

| Module | Kind | What it does |
|---|---|---|
| `backend/learning/learning_gain.py` | pure (listed) | Post-test windows, pre/post pairs, the funnel, bootstrap intervals (A112, A126). |
| `backend/learning/posttest_store.py` | IO | Concept anchors through the `posttest_anchors` SQL function. |
| `backend/learning/calibration.py` | pure (listed) | BKT predictions against unassisted outcomes; stated-confidence calibration. |
| `backend/learning/help_abuse.py` | pure (listed) | Bottom-outs and their pace (A133). |
| `backend/learning/earnest_revise.py` | pure | The earnest-revise gate's reader (A109). |
| `backend/learning/cost_per_gain.py` | pure (listed) | Loop spend against learning-gain pairs (A137). |
| `backend/learning/self_explain_report.py` | pure (listed) | The self-explanation report: prompts shown, replied, skipped, and the next item's unassisted success after a reply or not (A139). |
| `backend/learning/multi_concept_report.py` | pure (listed) | Multi-concept items stored, held, served and answered, with a Wilson interval on the correct rate (A141). |

## `backend/routes/learn_loop.py` and `backend/services/loop/` — the loop's HTTP surface and its code

The route is mounted at `/api/learn/loop` by `backend/main.py` and is thin
(#118): one wrapper per handler that keeps the FastAPI signature, the
dependencies and the docstring OpenAPI publishes, and calls the same-named
function in the `backend/services/loop/` package. The package's docstring
(`backend/services/loop/__init__.py`) states the rules; the main ones:

- Every route is `require_self` (the session user must be the `user_id` in the
  request; `backend/services/loop/state.py::_gate`). There is no loop gate any
  more: since 2026-11-30 the loop is on for every student, and no route
  answers 404 for "learning loop not enabled".
- Every route that can run a model carries the rate limit
  (`_RATE_LIMITED`); routes that take student text also run the crisis screen
  first (`_screened`). Both stay in the route.
- `loop_state` is written only through `update_loop_state` (compare-and-set)
  with a closure that has no side effects; events and message rows follow the
  save.
- Evidence is written only by the explicit-submission handlers (A16,
  invariant 26). The active item's reference answer lives only on the turn
  object (`_LoopTurn`) — never in deps, the prompt prefix, a log line or an
  event.
- The async handlers make no sync PostgREST call on the event loop: each
  hops to a worker thread (#117), pinned by
  `backend/tests/test_loop_handlers_off_loop.py`.

The package's modules, lowest first (each imports only the ones above it):

| Module | Main contents |
|---|---|
| `constants`, `flags` | Fixed texts and details; `flags` keeps the loop-state keys, claims, 409 details and `[ACTION: ...]` cues (its per-student flags were retired) |
| `state` | The route-entry gate, `_load_loop_state`, `_update_loop_state`, phase helpers, `_require_no_pending_feedback`, the closing and grading guards |
| `history`, `learner` | The turn's history and learner brief; `_learner_view`, `_band_for`, `_ceiling_for`, `_genuine` |
| `context`, `continuation` | `_context_blocks`, `_prepare_loop_run`, failed-retrieval notices (A128); the tool-less continuation |
| `served`, `reveals`, `guard` | `served_model_text`, `served_template`, `loop_leak_rung` — what the student actually receives (A48); `_persist_reveals`, `_reveal_floor` (A88, A93); the leak guard and the misconception confrontation line |
| `posed` | The scan set itself, `posed_items` (A149: the integrity guard reads it too) |
| `planning`, `cursor`, `pose`, `practice` | Goal, probe and plan state shared across paths; `_advance_cursor`; the segment prequestion's pose (A138) and the self-explanation prompts (A139); `_activate_next_item`, `_isomorph_after_unknown` (A27), `_apply_band_control`, `_repair_cursor`, `plan_focus` (A122) |
| `turn`, `opener`, `runner` | `_LoopTurn` (one turn, JSON and streamed); `_LoopOpener`; the run sites `_run_turn_json`, `_stream_turn`, `_continue_turn` — where models actually run, each after `ai_budget.check` |
| `sessions`, `teach` | `GET /status`, `GET /sessions`; chat, action and session start |
| `claims`, `checkpoint`, `grading` | The submission's claim and misconceptions; the grade checkpoint and band verdict; `_grade_submission` and `POST /check/answer` |
| `reviews`, `reports`, `posttest_poses`, `posttest` | `/review/*`; rating and report; the post-test's poses and handlers |
| `attempts`, `prequestion`, `next_check`, `self_explain` | Attempts and hints; the prequestion's answer; the next check; the self-explanation reply |
| `closing`, `goal`, `probe`, `probe_grading`, `plan` | The session close (`close_session`, `served_close`); the goal; the probe and its grader; the plan |

### Routes

| Route | Handler | Purpose |
|---|---|---|
| `GET /status` | `status` | Restore a session's phase, plan, pending check and budget |
| `GET /sessions` | `list_open_sessions` | Open loop sessions, for resume |
| `POST /start-session`, `/start-session/stream` | `start_session`, `start_session_stream` | Open a session and serve the opener (probe or plan) |
| `POST /goal` | `set_goal` | Confirm the session's goal concepts (ADR 0033) |
| `POST /probe/next`, `/probe/answer` | `probe_next`, `probe_answer` | The diagnostic check-in; answers are graded evidence |
| `GET /plan`, `POST /plan/approve` | `plan_get`, `plan_approve` | Show and approve the plan; builds the learner brief |
| `POST /chat`, `/chat/stream` | `chat`, `chat_stream` | A teach turn (never graded) |
| `POST /check/next` | `check_next` | "Check me": pose the current concept's next item; no model call |
| `POST /step/attempt` | `step_attempt` | Record a hint-unlocking attempt (never graded) |
| `POST /hint` | `hint` | Grant the next rung if the gates allow it |
| `POST /check/answer`, `/check/answer/stream` | `check_answer`, `check_answer_stream` | Grade an explicit answer; the loop chat's only evidence path |
| `POST /action` | `action` | An `[ACTION: …]` turn (never graded) |
| `POST /rating` | `rating` | The student's "too easy / about right / too hard" rating |
| `POST /report` | `report_item` | "Report this question" (A113, A123) |
| `POST /close` | `close` | Close the session (summary, self-evaluation, if-then plan) |
| `GET /review/next`, `POST /review/answer` | `review_next`, `review_answer` | The daily review queue |
| `GET /review/summary` | `review_summary` | Read-only summary |
| `POST /posttest/start`, `/posttest/answer`, `/posttest/shown` | `posttest_start`, `posttest_answer`, `posttest_shown` | The delayed, tool-removed post-test |
| `GET /posttest/due` | `posttest_due` | Is a retention check due (A126) |
| `POST /prequestion/answer`, `/prequestion/answer/stream` | `prequestion_answer`, `prequestion_answer_stream` | Record the segment prequestion's guess (never graded) and serve the turn that explains the answer (A138) |
| `POST /self-explain` | `self_explain_reply` | Store a reply to a self-explanation prompt, or a skip (never graded; A139) |

The `/api/learn` turn routes (`start-session`, `chat`, `chat/stream`,
`start-session/stream`) always hand the tutor
body in `backend/services/tutor/` (main's #118 layout, spec §13 A149) the
loop handler of the same name, built by
`backend/routes/learn.py::_loop_delegate`; the body calls it after its crisis
screen, entry checks and rate-limit read. The spec's §9 route table predates
`/goal`, `/report`, `/posttest/shown` and `/posttest/due`.

## `backend/agents/` — the loop's model slots

Every LLM call is a Pydantic AI agent; a **slot** (task) names a model role.
`backend/agents/_providers.py` holds the defaults (`_DEFAULTS`), the Claude
effort per slot (`_ANTHROPIC_EFFORT`), the loop slots whose Claude eval pass
is still pending (`LOOP_SLOTS_PENDING_CLAUDE_EVAL`; every loop slot defaults to
Claude since 2026-11-19, and the boot guard warns until each is re-recorded) and the evidence slots
(`EVIDENCE_SLOTS`). A slot's model can be overridden with
`SAPLING_MODEL_<SLOT>` (for example `SAPLING_MODEL_GRADER`).

| Slot | Agent module | Job | Default model | Claude effort | Pending Claude eval | Function-mode handler |
|---|---|---|---|---|---|---|
| `check_items` | `backend/agents/check_items.py` | Draft items for up to three concepts per call. Four more drafters ride this slot: the `mc_reason` top-up (`backend/agents/check_items_topup.py`), and behind their flags the varied drafter and its top-up (`backend/agents/check_items_varied.py`, `backend/agents/check_items_varied_topup.py`, A140) and the combination drafter (`backend/agents/check_items_combo.py`, A141) | `claude-sonnet-5-5` (off the Haiku its checks were accepted on, A124) | medium | yes | `_check_items_handler` (fixed items; varied surfaces and combinations when asked) |
| `check_items_verify` | `backend/agents/check_items_verify.py` | Alignment check: is each rubric criterion asked; which concept does the item test. The combination check (`backend/agents/check_items_combo_verify.py`, A141: is every component needed?) rides this slot | `claude-haiku-5-5` | low | no | `_verify_handler` (both) |
| `check_items_solve` | `backend/agents/check_items_solve.py` | Blind solve of each drafted item (never sees the key); the free-text key match (`backend/agents/check_items_key_match.py`) rides this slot | `claude-haiku-5-5` | medium | no | `_solve_handler` (both) |
| `grader` | `backend/agents/grader.py` | Rubric grading, one yes/no per criterion, with quoted support | `claude-haiku-5-5` | low | yes | `_grader_handler` |
| `grader_second` | `backend/agents/grader.py` (same agent) | The second opinion and the span checks, on a different model | `claude-sonnet-5-5` | low | yes | `_grader_handler` |
| `learning_decision` | `backend/agents/learning_decision.py` | The loop's typed closed judgments (reason correct? which wrong key?) | `claude-haiku-5-5` | low | yes | `_decision_handler` |
| `loop_tutor_lite` | `backend/agents/loop_tutor.py` | Tutor tier "lite" (not routable today: lite turns route up) | `claude-haiku-5-5` | low | yes | `_loop_tutor_handler` |
| `loop_tutor` | `backend/agents/loop_tutor.py` | Tutor tier "standard" | `claude-haiku-5-5` | medium | yes | `_loop_tutor_handler` |
| `loop_tutor_deep` | `backend/agents/loop_tutor.py` | Tutor tier "deep": novice teach turns, H4/H5 hints, an active misconception, two or more failed genuine attempts | `claude-sonnet-5-5` | low | yes | `_loop_tutor_handler` |
| `session_close` | `backend/agents/session_close.py` | The close: summary, one self-evaluation question, one if-then plan | `claude-haiku-5-5` | low | yes | `_structured_output` (fixed close) |

The quiz (not the loop) adds one slot and one agent (A144, A145): the
planned quiz writer `backend/agents/quiz_planned.py` rides the quiz's own
`quiz` slot (`claude-haiku-5-5`; its handler `_quiz_handler` answers both
schemas), and `quiz_check` (`claude-sonnet-5-5`, effort low) runs the A119
alignment agent, the A124 solve and the key match on generated quiz
questions — a model other than the one that wrote them (the `quiz` slot's
or the request's fast/smart override), which A124 requires
(`backend/services/quiz_learning.py::checks_independent`). Neither is a loop
slot: their spend is the quiz's, outside the loop's session cost.

Handlers live in `backend/agents/function_handlers_e2e.py`; they return fixed
constants that the E2E specs assert verbatim. The observe-only `decision` slot
(`backend/agents/decision.py`, main's tutor router, ADR 0027) is not part of
the loop: the loop's judgments run on `learning_decision` through
`backend/services/learning_decisions.py` (ADR 0032).

Rules every loop agent module follows (spec §8 invariant 12): exactly one
system prompt and one `Agent(` construction per module; tier and
second-opinion slots pick the model per run. The tutor's rules ride
`instructions=` so they reach every turn (A61), and student text reaches it
only inside a nonce-delimited envelope (`backend/agents/loop_tutor.py::student_envelope`, A51).
Wave 4 added two flag-on prompt lines to the tutor, both unrecorded in the
evals so far: `backend/agents/loop_tutor.py::PREQUESTION_LINE` for the turn
that explains a prequestion's answer (with the answer as data in
`prequestion_answer_block`, A138) and
`backend/agents/loop_tutor.py::SELF_EXPLAIN_ACK_LINE`, which acknowledges a
self-explanation reply once (A139). The self-explanation prompt itself is
served by code and changes no request.

Two non-agent helpers matter as much as the agents:

- `backend/agents/tools/check.py::grade_answer` — the single grading helper.
  Routes call it; it is not a tool the tutor can call. It runs the grader
  through the decision seam, then code's checks (the `mc_reason` option
  compare and the numeric gate, A22), which can only turn a "correct" into an
  "incorrect", and appends one `Evidence` to `deps.pending_evidence`. It
  never persists.
- `backend/agents/usage.py::record_agent_usage` — every run's tokens and cost
  go to `llm_usage` (with `session_id` and `course_id` where known).

## `backend/services/` — what the loop depends on

| Service | Role in the loop |
|---|---|
| `backend/services/graph_service.py` | `apply_graph_update`, the single writer of evidence, learner state and the graph mirror; `_apply_void` for voids. |
| `backend/services/check_item_service.py` | Check-item storage (encrypted columns), drafting pipeline, holds on read, retire and confirm, drafting status; the drafting flags read once per run (`drafting_flags`) and the surfaces a concept's items use (`concept_surfaces`). |
| `backend/services/varied_practice.py` | The two wave-4 practice dials for the student being served: the cue-familiarity order (`varied_on`, `familiarity_for`, A140) and the multi-concept pick (`multi_concept_on`, `multi_concept_pick`, A141). Each fails to the plain pick on a read error. |
| `backend/services/learning_decisions.py` | The loop's typed decision seam; backends and Jev shadowing; `evidence_backend` names the grader provenance. |
| `backend/services/ai_budget.py` | Per-student caps, degradation ladder, rate limit, daily tutor-call count. Checked before every loop model run. |
| `backend/services/integrity_guard.py` | Guards the AI surfaces outside the loop against posed items (A125). |
| `backend/services/rag_service.py` | Course retrieval; `chunks_for_ids` is the only visibility-aware reader of an item's source chunks. |
| `backend/services/chat_stream.py` | `stream_structured_turn`: streams the structured tutor turn through the route's leak-cut transform, with `retract` events. |
| `backend/services/prompt_safety.py` | The untrusted-content envelope for course text and student-derived text. |
| `backend/services/quiz_ask.py` | The quiz "Ask about this" session, which starts in teach on the quiz's concept (A99). |
| `backend/services/quiz_learning.py` | The quiz in the learning system (A143–A147): the concept plan, the generation plan, the item gates on `quiz_check`, the misconception record and resolve after submit, and the results block. |
| `backend/services/concept_prereqs.py` | Prerequisite edges from every upload (A118). |
| `backend/services/session_modes.py` | `NOT_REVIEW`: keeps review sessions out of tutor-session readers (A73). |
| `backend/services/exam_proximity.py` | Days to the next exam: retention target and brief goal line (A13). |
| `backend/services/events_service.py` | `EVENT_TAXONOMY` and `log_event`; every `zpd.*`, `learn.*`, `review.*` event goes through it. |
| `backend/services/feature_flags.py` | The learning flags (see [operations.md](operations.md)). |
| `backend/services/encryption.py` | Column encryption at the read and write boundaries. |
| `backend/services/course_context_service.py` | With the loop on, the class summary is numbers only (A35). |

## Frontend

| File | Role |
|---|---|
| `frontend/src/components/screens/Learn.tsx` | The Learn screen: renders LoopLearn (the legacy tutor is gone). |
| `frontend/src/components/learn/LoopLearn.tsx` | The loop screen: composition and layout only. The phase is server-driven; answers go only to `/check/answer/stream`; no model toggle is sent. Its render branches are `LoopTail` / `LoopConversation` / `LoopCheckCard` / `LoopPages` / `LoopSidebars` beside it. |
| `frontend/src/lib/learn/` | Everything LoopLearn knows, in the shape of `lib/quiz/`. Pure (no React, each with a colocated test): `machine` (the reducer over loop events, `reduceLoopEvent` — was `components/learn/loopState.ts`), `types`, `predicates`, `copy`, `messages`, `composer`, `chatLog`, `graphView`, `focus`, `notices`, `panels`. State hooks, one per concern: `useLoopCore` (the gen/epoch refs every concern checks before it writes), `useLoopShell`, `useLoopPicker`, `useLoopGraph`, `useLoopDegraded`, `useLoopSession`, `useLoopGoal`, `useLoopProbe`, `useLoopPlan`, `useLoopAttempt`, `useLoopChat`, `useLoopPrompts`, `useLoopClose`. Flow hooks over them, each owning its routes: `useLoopSync` (the reads + the one error router), `useLoopTurns` (every SSE turn), `useLoopSessionFlow` (start / resume / list / wrap up), `useLoopAnswers` (probe, goal, plan), `useLoopChecks` (check/next, hint, answer, skip, the saved-grade recovery), `useLoopPrompting` (A138, A139). |
| `frontend/src/components/learn/LearningScope.tsx` | Goal editor and diagnosis summary. |
| `frontend/src/components/learn/ConfidenceControl.tsx` | The 3-point stated confidence (A127). |
| `frontend/src/components/learn/ReportQuestion.tsx` | "Report this question" (A113). |
| `frontend/src/components/learn/PrequestionCard.tsx` | The segment prequestion card: "Not graded · Quick guess" over the lead "Take a guess first.", a choice or a text box, "No idea" (A138). |
| `frontend/src/components/learn/SelfExplainCard.tsx` | The reply box for a "why does this follow?" prompt, with a skip (A139). |
| `frontend/src/components/learn/OptionList.tsx` | The multiple-choice options as one accessible radio group, shared by the cards (A135, A138). |
| `frontend/src/components/learn/BudgetPausedBanner.tsx` | The budget-pause banner (A20, A26). |
| `frontend/src/components/learn/DueQueue.tsx` | The daily review queue on Study. |
| `frontend/src/components/learn/RetentionCheck.tsx` | The delayed post-test on Study; records page-visibility telemetry (A126). |
| `frontend/src/context/RetentionDueContext.tsx`, `frontend/src/components/RetentionDueDot.tsx` | The "retention check due" badge (A126). |
| `frontend/src/components/screens/Study.tsx` | The Study hub; its review slot (`learn/review/ReviewSlot.tsx`) mounts DueQueue and RetentionCheck. |
| `frontend/src/components/screens/AdminCheckItems.tsx` | The staff review queue: flagged, reported and held items; approve, retire, audit, statistics. A multi-concept item reads "Combines A + B" (A141). |
| `frontend/src/components/screens/AdminAnalytics.tsx` | The admin learning-loop panel (`GET /api/admin/analytics/learning-loop`), with `frontend/src/components/screens/admin/HelpAbusePanel.tsx`, `frontend/src/components/screens/AdminLoopCost.tsx`, `frontend/src/components/screens/admin/SelfExplanationPanel.tsx` ("Do students explain their steps?", A139) and `frontend/src/components/screens/admin/MultiConceptPanel.tsx` (A141). |
| `frontend/src/lib/api.ts` | Every `/api/learn/loop/*` call. |
| `frontend/src/lib/quiz/useQuizHome.ts`, `frontend/src/lib/quiz/proposals.ts` | The quiz home: the proposals and the due queue from `GET /api/quiz/plan` (A143). |
| `frontend/src/components/quiz/results/LearningBlock.tsx` | The quiz results' skill meters, due line and next step (A147). |

## How the pieces connect

- **No gate.** The loop is on for every student (the `learning_loop` flag,
  its sub-flags and the `LEARNING_LOOP_ENABLED` kill switch were retired on
  2026-11-30). See [flows.md](flows.md#7-the-loop-is-always-on-the-retired-gate).
- **State.** A session's state is `sessions.loop_state` (JSON, versioned by
  `loop_state_rev`); a student's knowledge is `learner_state` plus the
  `node_mastery_events` journal. The first is per session and saved by
  compare-and-set; the second changes only through the single writer.
- **Models.** Routes pick the tier in code (`policy.model_tier`), check the
  budget (`ai_budget.check`) in the same function, then run the agent. The
  check pose and the H2/H4/H6 help are assembled by code, not a model.
- **Items.** Uploads draft items in a background pool
  (`check_item_service.queue_generation_for_document`). Every read for a
  student drops held items; every picker excludes the student's seen,
  revealed and reported items and the post-test reserves.
- **Measurement.** Events (`zpd.*`, `learn.*`, `review.*`) and the journal
  feed the admin KPI report and `backend/scripts/derive_zpd_metrics.py`; the
  delayed post-test feeds the learning-gain report.
