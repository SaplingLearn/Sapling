# The §13 amendments, indexed

The design spec's §13 ([the spec](../superpowers/specs/2026-09-26-learning-loop-design.md),
"Amendments log") records every change made since the spec was approved. Its
rows **override** the spec's earlier sections and the original build prompts
where they disagree, so when a section of the spec and a §13 row conflict,
the row wins — and when a row and the code conflict, the code is the truth and
the row (or this guide) has a bug.

The table is long (about 450 KB) because each row carries its reasoning, its
review history and its commits. This page gives one line per row so you can
find the right one; read the row itself before you change the code it names.

**How to read a row.** Each row has three cells: `id | change | affects`. The
"affects" cell names the build packages (`PKG-04`, `PKG-07` …) and hand-off
notes (`HANDOFF-14` …) of the original series, and the spec sections the row
amends. Recurring markers: **†** after a constant means "an engineering choice
without a validated cut-point" (a candidate for an A/B test, not a research
finding); "reopen" means the row changed a package that was already built;
"owner decision" means the product owner decided it, not a reviewer.

**Numbering.** Rows run from A1 to A174. **A56–A59 and A64–A69 were never
assigned** (packages built in parallel reserved number ranges; nothing in the
repository cites those numbers; since A142 the spec's table says so where
they would be). There are 150 rows, all indexed below. A143–A147 are one
package, the quiz in the learning system (five flags, all off by default).

**Status markers.** Most rows are in force. These are not, or not wholly:

- A81 was retired by A83 (reverted); A84 was superseded by A86; A86's scope,
  store and markers were superseded by A88 ("served unchanged, never withheld"
  stands).
- A45 and A63 are "recorded, not decided". A45's two-seam question was later
  resolved by [ADR 0032](../decisions/0032-separate-learning-decisions-from-tutor-observation.md)
  — where a row names the decision seam for the loop's judgments, read
  `backend/services/learning_decisions.py` and
  `backend/agents/learning_decision.py` (task `learning_decision`); the files
  the rows name, `backend/services/decisions.py` and
  `backend/agents/decision.py`, are now main's observe-only tutor router seam.
- A42 and A43 are decision records with no code of their own.
- A38's entry "06(r) Plain-text math below H6" and A46's "LaTeX only once
  released" clause were superseded by A174: the tutor writes LaTeX on every
  turn (the detector's LaTeX reading that makes this safe is A173).

**Decisions outside §13.** Some loop behaviour was decided in ADRs on PR #673
rather than in §13 rows: confirmed goals and observed diagnostic boundaries
([ADR 0033](../decisions/0033-goal-scoped-observed-diagnosis.md)), evidence
integrity ([0034](../decisions/0034-evidence-integrity-and-goal-continuation.md)),
durable planning observations ([0035](../decisions/0035-durable-planning-observations.md)),
durable tutor-turn recovery ([0036](../decisions/0036-durable-tutor-turn-recovery.md)),
atomic evidence ([0037](../decisions/0037-atomic-learning-evidence.md)) and
replayable grade checkpoints ([0038](../decisions/0038-replayable-grade-checkpoints.md)).
Read those alongside the rows below.

**Wave 4.** A138 (segment prequestion), A139 (self-explanation prompts),
A140 (surface-varied isomorphs) and A141 (multi-concept items) are merged,
each behind its own per-student flag that ships off (`segment_prequestion`,
`self_explanation_prompts`, `varied_isomorphs`, `multi_concept_items`).
Off, each is byte-identical to the code before it; on, each waits for a live
eval recording of its new prompts. A142 reconciled the spec, this guide and
the code, and left the two owner questions at the end of this page.

"Main code" is the single best place to start reading; most rows touch more
files, which the row lists. A dash means the row has no code of its own.

## Alvar trilogy: adopted / narrowed / refused

The three Eero Alvar videos shaped the loop's session machine and practice
dials. Sapling keeps graded-only belief and Bastani-style withholding, so
some harness claims were taken whole, some narrowed to an evidence-aligned
substitute, and some refused. The research binding is
`docs/research/learning-loop/notes/direction/design_choices.md` (in the [learning-loop build history archive](https://trov.dev/saplinglearn/#artifacts/learning-loop-build-history-archive))
(Q1–Q6); the build scoreboard is
[`docs/learning-loop/alvar-trilogy-implementation-plan.md`](alvar-trilogy-implementation-plan.md)
(workstream W6).

| Stance | Claim | Sapling | Points at |
|---|---|---|---|
| Adopted | Probe → plan → teach ⇄ check | Session machine when `learning_loop` is on | Plan §2.2 B–F, G; this guide "A session" |
| Adopted | ZPD help ladder (H0–H6) + attempt gates | Code-owned ceiling; never from free text | Plan §2.2 H–I; A32, A122, A134 |
| Adopted | Segment prequestion | A138, flag `segment_prequestion` | design_choices Q1; plan U / W2.1 |
| Adopted | Self-explanation prompts | A139, flag `self_explanation_prompts` (diagnosis only) | design_choices Q2; plan V / W2.2 |
| Adopted | Varied isomorphs + cue-familiarity dial | A140, flag `varied_isomorphs` | Plan P, R / W5.E4 |
| Adopted | Multi-concept / combine-ideas dial | A141, flag `multi_concept_items` | Plan Q / W5.E4 |
| Adopted | Quiz in the learning system | A143–A147 (five flags, all off by default) | Plan §2.4 quiz; this guide "The quiz" |
| Narrowed | Thinking fields | Reason-before-submit text may hint the next probe (self-explain replies are not wired to it); never mastery | design_choices Q2–Q3; plan S, W / W2.3–W2.4; [w2-reason-before-submit.md](./w2-reason-before-submit.md) (W2.3); [w2-next-probe-hint.md](./w2-next-probe-hint.md) (W2.4 helper + `next_probe_hint` flag) |
| Narrowed | Predict before explain | Segment-level prequestion only — not before every reasoning step | design_choices Q1; plan U vs U2 |
| Narrowed | Persistent knowledge graphs | Concept + prerequisite graph (and optional learner-built map); not proposition / reasoning-chain ontology as mastery | design_choices Q6; plan X, Y / W3.5; [w3-5-learner-minimap-spike.md](./w3-5-learner-minimap-spike.md) |
| Refused | "Feels obviously true" as a stop rule | Stop = graded check only (Alvar V1 pedagogy) | design_choices Q5; plan W1 / W6 |
| Refused | Free-text → mastery | Chat and think-aloud never write `p_known` | design_choices Q3; plan G, W |
| Refused | Student-editable teaching prompts | Staff / flag variants only if ever | Plan AN / W6 |
| Refused | Mic dictation / think-while-reading | Blocked by Permissions-Policy; typed later only if product decides | Plan AO / W6 |

### W7 meta chips (outside §13 numbering)

Quiz shell “Returning” + exam-distance pips are display-only, derived from
graph `times_studied` / `last_studied_at` + tier/score. Formula and UI contract:
[`w7-meta-chips.md`](./w7-meta-chips.md). Does not write mastery.

## By theme

### Evidence and the learner model (21)

| A | Area | Change | Main code |
|---|---|---|---|
| A1 | BKT | "I don't know" is a flag on the item's channel, not a channel of its own | `backend/learning/bkt.py::update` |
| A7 | FSRS | FSRS rating-map additions; exam retention beats large-set retention; never-reviewed recall is 1.0 | `backend/learning/fsrs.py::rating_for` |
| A10 | quiz | Quiz evidence is the `mc` channel: a quiz answer carries no reason | `backend/services/quiz/submission.py::_quiz_evidence` |
| A22 | grading | Code checks (option letter, numeric answer), run after the grader, can only veto a "correct" (A142); a second-opinion slot | `backend/agents/tools/check.py` |
| A28 | FSRS | FSRS-6 reference guards (same-day reviews, stability floors) ratified | `backend/learning/fsrs.py::next_state` |
| A30 | BKT | Belief is capped at 0.999 so contrary evidence can always lower it | `backend/learning/bkt.py::update` |
| A36 | evidence write | Journal rows carry their apply order (`evidence_seq`) | `backend/db/migrations/20260927182054_learning_mastery_event_seq.sql` |
| A71 | evidence write | The review retention target is an `apply_graph_update` keyword, not a payload key | `backend/services/graph_service.py::apply_graph_update` |
| A74 | FSRS | Never-scheduled flashcards enter the review pool; a stored stability must be positive | `backend/db/migrations/20260929111535_learning_fsrs_stability_positive.sql` |
| A76 | evidence weight | Re-check after release: the next graded item on a concept after its answer was shown counts as a half-weight re-check | `backend/learning/misconceptions.py::recheck_after_release` |
| A95 | tiers | Stored mastery tiers are re-derived with the launch cuts | `backend/db/migrations/20261001013855_learning_rederive_mastery_tier.sql` |
| A116 | grading | Evidence names the provider that graded (`grader_backend` admits `claude`) | `backend/services/learning_decisions.py::evidence_backend` |
| A127 | confidence | The student states a confidence, and misconceptions resolve | `backend/learning/misconceptions.py::resolve` |
| A132 | quiz | The quiz states a confidence, and a flawed quiz item is no evidence | `backend/learning/quiz_evidence.py::evidence_exclusion` |
| A144 | quiz | The learner model chooses each quiz question's difficulty and misconception target; the model only writes it, behind `quiz_planned_questions` | `backend/learning/quiz_plan.py::question_specs` |
| A146 | quiz | The quiz records a "Sure" wrong answer's tagged misconception and resolves one (A127), behind `quiz_misconceptions` | `backend/services/quiz_learning.py::misconceptions_after_submit` |
| A150 | starting belief | A stored score is a concept's starting belief (supersedes HANDOFF-03), journaled so the void replay starts there too; a never-studied concept stays off the map when propagation reaches it | `backend/learning/learner_state.py::unmeasured_state` |
| A157 | same sitting | The first graded answer on a concept in a sitting counts in full; later ones in the same sitting (no answer of its own for 3 hours ends it) count at 0.25, right or wrong; the void replay re-decides only rows journaled with the factor (amends §3.1, extends A154) | `backend/learning/evidence.py::in_same_sitting` |
| A158 | Mastered badge | The badge also needs the concept to have held up: a correct strong unassisted answer at least 7 days after its first graded answer | `backend/learning/mastery.py::held_up_nodes` |
| A159 | exam readiness | An exam's readiness is served today and on its day (each covered concept's skill read at the exam's date) | `backend/services/study/readiness.py::get_readiness` |
| A160 | one skill, one ladder | No skill on the wire for a concept with no graded answer of its own (quiz plan, learner-next, quiz results `before`); the checklist, week delta and study guide reader read the same skill, cut and worded by the one ladder; shown skill capped at 99% | `backend/services/quiz_learning.py::skill_wire`, `backend/learning/mastery.py::ladder_tier` |

### Measurement and evaluation (16)

| A | Area | Change | Main code |
|---|---|---|---|
| A47 | evals | The eval-side rung judge is the authority on ceiling compliance | `backend/tests/evals/_rung_judge.py` |
| A48 | evals | Tier routability is judged on the served text, not the raw model text | `backend/services/loop/served.py::served_model_text` |
| A49 | evals | A tier routes only after three fresh recordings all pass | `backend/agents/loop_tutor.py::LOOP_ROUTABLE_TIERS` |
| A79 | metrics | The evaluation ladder as built: nightly metrics, within-student arms, `write_metrics` | `backend/scripts/derive_zpd_metrics.py` |
| A82 | metrics | `zpd.step` carries the session id, so cost is reported per session | `backend/learning/zpd_events.py::emit_zpd_step` |
| A87 | post-test | The tool-removed post-test commits when opened (`posttest_poses`) | `backend/db/migrations/20260930024005_learning_posttest_poses.sql` |
| A89 | post-test | A post-test pose expires after 24 h; help since the pose removes unassisted credit | `backend/learning/params.py::POSTTEST_POSE_TTL_HOURS` |
| A90 | metrics | The zero-leak gate counts solution reveals actually served | `backend/services/admin/analytics/learning_loop.py::learning_loop_report` |
| A107 | evals | Jev promotion-gate fixes (a missing Jev cost fails instead of passing) | `backend/tests/evals/decisions.py::shadow_stats` |
| A108 | evals | Tier re-records and their decisions: the lite tier stays unrouted, only deep confronts | `backend/tests/evals/loop_tutor.py` |
| A109 | metrics | The earnest-revise gate is measured | `backend/learning/earnest_revise.py::earnest_revise` |
| A110 | calibration | Evidence hardening from the 2026-11-07 audit: BKT calibration KPI and grader agreement | `backend/learning/calibration.py::calibration` |
| A112 | post-test | The delayed post-test is an outcome measure: fixed windows, recorded delay, a pre/post report | `backend/learning/learning_gain.py::learning_gain` |
| A126 | post-test | The post-test can support a learning claim: missing outcomes counted, intervals, matched items, latency | `backend/learning/learning_gain.py::posttest_funnel` |
| A130 | post-test | A matched pretest form, behind the `probe_matched_pretest` flag | `backend/learning/checks.py::pretest_form` |
| A133 | metrics | Help abuse is measured (bottom-outs, pace, the attempts that bought them) | `backend/learning/help_abuse.py::help_abuse` |

### Item quality (17)

| A | Area | Change | Main code |
|---|---|---|---|
| A2 | schema | Check items are course assets keyed on (course, concept key), not on one student's graph node | `backend/services/check_item_service.py::concept_key` |
| A23 | economy | Item economy, peer-material sourcing, the seen and revealed exclusion sets, and withdrawal | `backend/learning/loop_state_store.py::seen_hashes` |
| A34 | keys | Items state a structured final answer; the leak check never parses a free-text reference | `backend/learning/checks.py::answer_tokens` |
| A37 | drafting | `mc_reason` drafts give options as objects; code letters them and places the key; the top-up agent | `backend/agents/check_items_topup.py` |
| A41 | drafting | Low-severity fixes: failed drafting is billed, redrafting is bounded, ciphertext coverage, pool shutdown | `backend/db/migrations/20260929050242_learning_check_item_draft_failures.sql` |
| A43 | keys | Peer-sourced answer keys are accepted for the beta (an accepted risk; A124 later checks keys) | — |
| A77 | keys | "A wrong reason states the answer" is one decision, shared by drafting and serving | `backend/learning/checks.py::states_final_answer` |
| A80 | drafting | The final answer stays capped at 20 tokens (measured) | `backend/learning/params.py::CHECK_ITEM_FINAL_ANSWER_MAX_TOKENS` |
| A113 | lint/review | Item quality guards: student reports, a flaw linter, a clean-first post-test, a staff review queue | `backend/learning/item_lint.py::lint_item` |
| A119 | alignment | Alignment: the rubric asks only what the question asks, and the item is filed under the concept it tests | `backend/learning/item_alignment.py::align` |
| A123 | holds/voids | A broken item: a reversible hold, and void evidence with a deterministic recompute | `backend/learning/evidence_void.py::is_void_row` |
| A124 | keys | Keys are checked by an independent blind solve; a disputed key is held; staff audit a sample | `backend/learning/item_keys.py::compare` |
| A129 | selection | Every picker prefers a confirmed key, then clean lint | `backend/learning/checks.py::serve_quality` |
| A131 | lint/review | Classical item statistics in the staff review queue | `backend/learning/item_stats.py::item_statistics` |
| A140 | surface | Surface-varied isomorphs and the cue-familiarity dial, behind the `varied_isomorphs` flag | `backend/learning/surface.py::familiarity_by_hash` |
| A141 | multi-concept | Multi-concept items, gated on proficiency in every component, one half-weight observation on the apex, behind the `multi_concept_items` flag | `backend/learning/multi_concept.py::gate_open` |
| A145 | quiz gates | Quiz questions pass A119's concept check and A124's blind solve (on `quiz_check`, another model) before they can be evidence; a disputed one is never served, behind `quiz_item_gates` | `backend/learning/quiz_gates.py::decide` |

### Teaching policy (33)

| A | Area | Change | Main code |
|---|---|---|---|
| A3 | bands | `learner_state` keeps the longest unassisted streak, for the wheelspin rule | `backend/learning/policy.py::wheelspin` |
| A4 | ceiling | Exam mode beats the shown-work floor: in exam mode the ceiling is H1 | `backend/learning/policy.py::ceiling_with_reason` |
| A5 | gates | Gates take an injectable clock; every gate time scales with `LEARNING_GATE_TIME_SCALE` (E2E only) | `backend/learning/params.py::gate_seconds` |
| A13 | planning | No syllabus-week filter for the planner; exam proximity drives the retention target and the brief | `backend/services/exam_proximity.py::days_until_next_exam` |
| A17 | ladder | Deterministic turns (check pose, H2 passages, H4 sibling, H6 reference), each leak-checked | `backend/learning/ladder.py::deterministic_content` |
| A27 | activation | Item activation and the current concept: the plan cursor drives which item is posed | `backend/services/loop/practice.py::_activate_next_item` |
| A29 | misconceptions | The class misconception rollup groups by course concept, not by per-student node | `backend/learning/misconceptions.py::rollup` |
| A32 | ladder | H6 (the full solution) needs a practice item; ungraded is not practice | `backend/learning/gates.py::h6_allowed` |
| A40 | bands | Tuning decisions: eval floors are min-of-3, "harder" needs four attempts, "no idea" is I-don't-know | `backend/learning/policy.py::band_control` |
| A46 | tutor turn | The tutor's turn is structured: key idea, body, question (question last) | `backend/learning/turn_shape.py::render_turn` |
| A53 | gates | `/step/attempt` counts at most one new, distinct attempt per rung | `backend/services/loop/attempts.py::step_attempt` |
| A54 | ladder | The ladder serves the fields its lowest rungs fix, instead of model text | `backend/services/loop/served.py::_served_fields` |
| A55 | probe/plan | The probe and the plan as built (phases, routes, approval) | `backend/services/loop/probe.py::probe_next` |
| A60 | close | The session close as built: one close per session, by claim | `backend/services/loop/closing.py::close_session` |
| A70 | review queue | Review answers are claims; the open review item is stable across reloads | `backend/learning/review.py::claim_item` |
| A75 | misconceptions | The misconception loop as built: record, confront, re-ask an isomorph, class rollup | `backend/learning/misconceptions.py::slip_or_misconception` |
| A81 | tutor turn | Retired by A83: at a teach ceiling of H0/H1 the question would come from the ladder | — |
| A83 | tutor turn | A81 is retired and reverted | — |
| A85 | gates | A reasoned wrong claim in the teach phase is a genuine attempt for that turn's ceiling | `backend/learning/gates.py::teach_attempt` |
| A114 | review queue | Interleave confusable concepts in the daily review | `backend/learning/interleave.py::serve_order` |
| A115 | review queue | The review session view carries the served (open) items | `backend/learning/review.py::_session_view` |
| A117 | close | The close reports honest baselines and counts check-in answers apart | `backend/learning/session_close.py::build_close` |
| A118 | graph | Uploads write prerequisite edges, behind the `upload_prereq_edges` flag | `backend/services/concept_prereqs.py::resolve_prerequisites` |
| A120 | gates | A hedge beside an answer is still an attempt; probe answers feed the misconception rule | `backend/learning/gates.py::vetoes_attempt` |
| A121 | tutor turn | The tutor's turn template; v2 behind the `loop_tutor_v2` flag | `backend/agents/loop_tutor.py::variant_run_args` |
| A122 | bands | The band controller and worked-example-first, wired into the plan | `backend/learning/policy.py::band_verdict` |
| A134 | gates | A stricter genuine-attempt gate, behind the `help_gate_strict` flag | `backend/learning/gates.py::strict_genuine_attempt` |
| A138 | prequestion | A teaching segment opens on one ungraded prequestion, and its answer and explanation follow at once, behind the `segment_prequestion` flag | `backend/learning/prequestion.py::segment_open` |
| A139 | self-explanation | At a code-decided juncture the turn's question becomes "why does this follow?"; the reply is stored for diagnosis only, behind the `self_explanation_prompts` flag | `backend/learning/self_explain.py::juncture` |
| A143 | quiz plan | The quiz home proposes concepts from the learner model (FSRS-due first, then open misconceptions, then the ready fringe), behind `quiz_concept_plan` | `backend/learning/quiz_plan.py::rank_concepts` |
| A147 | quiz results | The quiz results show each skill meter that moved, what is due and the next step (review, or Learn), behind `quiz_results_routing` | `backend/services/quiz_learning.py::results_block` |
| A152 | guide ask | A study guide's Ask opens a `guide_ask` session that teaches from the first turn (extends A99) | `backend/services/guide_ask.py::guide_ask_state` |
| A153 | model agreement | Proficiency holds between reviews; the check-in closes a strand, not itself; asking is no attempt; an idk is no slip; the review band decays from the last evidence (extends A120, A122) | `backend/learning/learner_state.py::planning_p` |
| A154 | one opportunity per operation | A quiz's answers are evidence, but only a concept's last observation in one operation takes BKT's learn step: 2 of 5 right no longer reads 35% → 97% (amends §3.1) | `backend/learning/bkt.py::learn_steps` |
| A174 | tutor turn | The tutor writes LaTeX on every turn (`$…$`, `$$…$$`): the JSON-escape repair at one seam, a math span atomic for sentences, partials and the leak cut (supersedes A38 06(r), amends A46) | `backend/learning/turn_math.py::repair_escapes` |

### Safety and integrity (22)

| A | Area | Change | Main code |
|---|---|---|---|
| A16 | grading | Grade only explicit answer submissions, in the route; chat messages are never graded | `backend/agents/tools/check.py::grade_answer` |
| A33 | answer guard | An answer addressed to the grader is refused, never graded (prompt-injection guard) | `backend/learning/answer_guard.py::screen` |
| A51 | prompt safety | A student's words can never steer the loop tutor (nonce envelope, rules on every turn) | `backend/agents/loop_tutor.py::student_envelope` |
| A52 | grading | Grading a check item is a claim: one grade per posed item, taken by compare-and-set | `backend/services/loop/grading.py::_grade_submission` |
| A61 | prompt safety | The tutor's rules ride `instructions=` so they reach every turn, not only the first | `backend/agents/loop_tutor.py::loop_tutor_agent` |
| A62 | brief | The learner brief carries no model-written free text | `backend/learning/learner_brief.py::build_brief` |
| A84 | reveals | Superseded by A86: teach turns never state check answers | — |
| A86 | reveals | Scope superseded by A88: a served teach turn is scanned, never withheld | `backend/learning/reveal_store.py` |
| A88 | reveals | Each served tutor turn is scanned against the student's open posed items; reveals are durable at serve time | `backend/learning/reveal_store.py::record_reveals` |
| A93 | help ledger | A per-student help ledger: a grade's help floor is the most help ever had on that item | `backend/learning/help_ledger.py::max_help` |
| A94 | quiz | Quiz evidence cannot be farmed: answer keys admin-only, one evidence per question per window | `backend/services/quiz/submission.py::_farm_guard` |
| A97 | answer guard | A correct answer the student disowns earns no credit | `backend/learning/answer_guard.py::disowned` |
| A99 | help ledger | The quiz "Ask about this" panel opens a `quiz_ask` session whose help lands on the quiz item's ledger | `backend/services/quiz_ask.py` |
| A100 | quiz | Quiz farming: a rolling 24-hour window, decided by an atomic claim | `backend/db/migrations/20261001060408_learning_quiz_evidence_claims.sql` |
| A101 | reveals | The served-text scan keeps open seen items, compiles once per turn, runs off the event loop | `backend/learning/served_scan.py::ScanSet` |
| A102 | help ledger | Correction: exactly what writes a help row | `backend/learning/help_ledger.py::record_help` |
| A103 | answer guard | `disowned()`: one more form, and its accepted limits | `backend/learning/answer_guard.py::disowned` |
| A104 | privacy | The Jev privacy gate is an allowlist of environments | `backend/agents/_jev.py::privacy_gate_open` |
| A105 | reveals | The served scan: a word-token window, a whole final pass, fail-closed errors | `backend/learning/served_scan.py::ScanSet` |
| A125 | outside surfaces | AI surfaces outside the loop never see a posed item and never state its key | `backend/services/integrity_guard.py::open_guard` |
| A151 | help ledger | Help asked after a locked quiz answer does not floor that answer (amends A99) | `backend/services/quiz/submission.py::_help_floor` |
| A173 | leak detector | The leak detector and the served scan read LaTeX as the math a student sees rendered: three views (as written, as rendered, math spans as math), ASCII math folded to symbols; the views only add hits to the reading as written, which stays exactly the detector before A173 (amends A34, A101, A105; A38 06(r)'s later work) | `backend/learning/leak_views.py`, `backend/learning/tex_plain.py::detex`, `backend/learning/tex_spans.py` |

### Cost and model routing (16)

| A | Area | Change | Main code |
|---|---|---|---|
| A15 | routing | Code picks the tutor tier (lite, standard, deep) from phase and band | `backend/learning/policy.py::model_tier` |
| A18 | context | What context and tools each phase gets, with tighter limits | `backend/learning/policy.py::context_policy` |
| A19 | brief | Stable prompt prefix: the learner brief is built once per session and stored encrypted | `backend/learning/learner_brief.py::store_brief` |
| A20 | budget | Per-student AI budget: caps, a degradation ladder and a rate limit | `backend/services/ai_budget.py::check` |
| A21 | usage | `llm_usage` records cached and thinking tokens; pricing knows the cached-input rate | `backend/agents/usage.py::record_agent_usage` |
| A24 | decision seam | A typed decision seam now, the Jev backend later (the loop's seam was split off by ADR 0032) | `backend/services/learning_decisions.py` |
| A25 | close | No close model call for a session with no evidence or at the hard cap: a deterministic close | `backend/learning/session_close.py::fallback_close` |
| A35 | class summary | With the loop on, the class summary is numbers only: no prose and no `course_summary` model call | `backend/services/course_context_service.py::update_course_context` |
| A39 | budget | AI budget owner decisions, including a daily cap on tutor call count | `backend/db/migrations/20260929050404_learning_ai_tutor_daily_calls.sql` |
| A44 | usage | Upload-time drafting is billed to the uploading student | `backend/agents/check_items.py` |
| A50 | routing | One tool round per loop tutor run | `backend/agents/loop_tutor.py::_tools_until_first_round` |
| A63 | caching | Recorded, not decided: a per-session history nonce to lengthen the cacheable prefix | — |
| A92 | usage | `llm_usage.session_id` | `backend/db/migrations/20260930042516_learning_llm_usage_session_id.sql` |
| A98 | decision seam | The Jev decision backend as built (SDK, retries, shadow runs, gates) | `backend/agents/_jev.py` |
| A111 | providers | The loop slots are Claude-ready; their defaults stay on Gemini until a live Claude eval passes | `backend/agents/_providers.py::LOOP_SLOTS_PENDING_CLAUDE_EVAL` |
| A137 | cost | Cost readiness for the Claude move, and the loop's cost per learning gain | `backend/learning/cost_per_gain.py::cost_per_gain` |

### Operations and process (23)

| A | Area | Change | Main code |
|---|---|---|---|
| A6 | constants | A batch of new named constants (probe shift, rung bounds, close limits, item caps) | `backend/learning/params.py` |
| A8 | events | New events and payload keys (`learn.check_items_failed`, post-test phase, variant, `model_written`) | `backend/services/events_service.py::EVENT_TAXONOMY` |
| A9 | schema | `sessions.mode` admits `review` | `backend/db/migrations/20260929081946_learning_sessions_mode_review.sql` |
| A11 | schema | A `sessions` row is created only by an insert-if-missing helper, never by an upsert | `backend/learning/session_close.py::ensure_session_row` |
| A12 | module map | Module-map additions: loop-state store, `zpd.*` emitters, close agent, frontend loop state and DueQueue | `backend/learning/loop_state_store.py` |
| A14 | gate | The loop is every student's default with no opt-in; `LEARNING_LOOP_ENABLED` becomes a kill switch | `backend/learning/gate.py::learning_loop_active` |
| A26 | frontend | Frontend contract: no model toggle, explicit answers, the budget-pause banner, resume | `frontend/src/components/learn/LoopLearn.tsx::LoopLearn` |
| A31 | gate | The retired `learning_loop_beta` toggle is in no settings API field | `backend/services/profile/users.py::_SETTINGS_COLS` |
| A38 | decision record | Owner decisions before PKG-07: step-state layout, compare-and-set saves, option-letter leak, one gate read per request | `backend/learning/loop_state_store.py::update_loop_state` |
| A42 | decision record | Keep as built: the hand-offs' answers to open questions stand | — |
| A45 | decision record | Recorded, not decided: two competing decision seams and ADR numbering (resolved by ADR 0032) | `docs/decisions/0032-separate-learning-decisions-from-tutor-observation.md` |
| A72 | frontend | The loop status probe (`/review/active`) and a read-only review summary | `backend/services/loop/reviews.py::review_active` |
| A73 | sessions | Review sessions are not tutor sessions; tutor-session readers skip them | `backend/services/session_modes.py::NOT_REVIEW` |
| A78 | frontend | The student UI's server seams as built (status probe, resume, review) | `frontend/src/components/learn/useLoopStatus.ts::useLoopStatus` |
| A91 | rollout | The cutover (PKG-14 half B) as built: kill-switch parse, legacy cost bound, E2E lanes | `backend/config.py::LEARNING_LOOP_ENABLED` |
| A96 | decision record | PKG-14 review round: smaller fixes and one correction | `backend/routes/learn.py` |
| A106 | sessions | Quiz-ask sessions stay on the quiz node's course and out of session metrics | `backend/services/quiz_ask.py::resolve_quiz_ask` |
| A128 | degraded mode | Degraded mode is honest: failed retrieval, embeddings breaker, unsourced items, "preparing", slot guard | `backend/agents/_providers.py::check_slot_guards` |
| A135 | a11y | The student UI is accessible, and an axe lane keeps it so | `frontend/e2e/a11y.spec.ts` |
| A136 | schema | Every float the backend reads through PostgREST is exact | `backend/db/migrations/20261108162223_learning_exact_floats.sql` |
| A142 | reconciliation | Spec, docs and code reconciled: the guide's list of disagreements, each settled (code fixed, text corrected, or recorded) | `backend/db/migrations/20261108193927_learning_report_course_key.sql` |
| A148 | main sync | The loop on main's hardening architecture: its tables' RLS posture, service scope, the upload job queue, the LLM budget and resilience | `backend/db/migrations/20261109032302_learning_loop_rls.sql` |
| A149 | main port | The learning system on main's Phase 3/4 layout: the quiz, tutor, documents, flashcards and analytics changes in main's domain packages, the async turn entry, the import contracts kept with no new exception | `backend/services/loop/posed.py::posed_items` |

## In A-number order

| A | Theme | Area | Change |
|---|---|---|---|
| A1 | Evidence and the learner model | BKT | "I don't know" is a flag on the item's channel, not a channel of its own |
| A2 | Item quality | schema | Check items are course assets keyed on (course, concept key), not on one student's graph node |
| A3 | Teaching policy | bands | `learner_state` keeps the longest unassisted streak, for the wheelspin rule |
| A4 | Teaching policy | ceiling | Exam mode beats the shown-work floor: in exam mode the ceiling is H1 |
| A5 | Teaching policy | gates | Gates take an injectable clock; every gate time scales with `LEARNING_GATE_TIME_SCALE` (E2E only) |
| A6 | Operations and process | constants | A batch of new named constants (probe shift, rung bounds, close limits, item caps) |
| A7 | Evidence and the learner model | FSRS | FSRS rating-map additions; exam retention beats large-set retention; never-reviewed recall is 1.0 |
| A8 | Operations and process | events | New events and payload keys (`learn.check_items_failed`, post-test phase, variant, `model_written`) |
| A9 | Operations and process | schema | `sessions.mode` admits `review` |
| A10 | Evidence and the learner model | quiz | Quiz evidence is the `mc` channel: a quiz answer carries no reason |
| A11 | Operations and process | schema | A `sessions` row is created only by an insert-if-missing helper, never by an upsert |
| A12 | Operations and process | module map | Module-map additions: loop-state store, `zpd.*` emitters, close agent, frontend loop state and DueQueue |
| A13 | Teaching policy | planning | No syllabus-week filter for the planner; exam proximity drives the retention target and the brief |
| A14 | Operations and process | gate | The loop is every student's default with no opt-in; `LEARNING_LOOP_ENABLED` becomes a kill switch |
| A15 | Cost and model routing | routing | Code picks the tutor tier (lite, standard, deep) from phase and band |
| A16 | Safety and integrity | grading | Grade only explicit answer submissions, in the route; chat messages are never graded |
| A17 | Teaching policy | ladder | Deterministic turns (check pose, H2 passages, H4 sibling, H6 reference), each leak-checked |
| A18 | Cost and model routing | context | What context and tools each phase gets, with tighter limits |
| A19 | Cost and model routing | brief | Stable prompt prefix: the learner brief is built once per session and stored encrypted |
| A20 | Cost and model routing | budget | Per-student AI budget: caps, a degradation ladder and a rate limit |
| A21 | Cost and model routing | usage | `llm_usage` records cached and thinking tokens; pricing knows the cached-input rate |
| A22 | Evidence and the learner model | grading | Code checks (option letter, numeric answer), run after the grader, can only veto a "correct" (A142); a second-opinion slot |
| A23 | Item quality | economy | Item economy, peer-material sourcing, the seen and revealed exclusion sets, and withdrawal |
| A24 | Cost and model routing | decision seam | A typed decision seam now, the Jev backend later (the loop's seam was split off by ADR 0032) |
| A25 | Cost and model routing | close | No close model call for a session with no evidence or at the hard cap: a deterministic close |
| A26 | Operations and process | frontend | Frontend contract: no model toggle, explicit answers, the budget-pause banner, resume |
| A27 | Teaching policy | activation | Item activation and the current concept: the plan cursor drives which item is posed |
| A28 | Evidence and the learner model | FSRS | FSRS-6 reference guards (same-day reviews, stability floors) ratified |
| A29 | Teaching policy | misconceptions | The class misconception rollup groups by course concept, not by per-student node |
| A30 | Evidence and the learner model | BKT | Belief is capped at 0.999 so contrary evidence can always lower it |
| A31 | Operations and process | gate | The retired `learning_loop_beta` toggle is in no settings API field |
| A32 | Teaching policy | ladder | H6 (the full solution) needs a practice item; ungraded is not practice |
| A33 | Safety and integrity | answer guard | An answer addressed to the grader is refused, never graded (prompt-injection guard) |
| A34 | Item quality | keys | Items state a structured final answer; the leak check never parses a free-text reference |
| A35 | Cost and model routing | class summary | With the loop on, the class summary is numbers only: no prose and no `course_summary` model call |
| A36 | Evidence and the learner model | evidence write | Journal rows carry their apply order (`evidence_seq`) |
| A37 | Item quality | drafting | `mc_reason` drafts give options as objects; code letters them and places the key; the top-up agent |
| A38 | Operations and process | decision record | Owner decisions before PKG-07: step-state layout, compare-and-set saves, option-letter leak, one gate read per request |
| A39 | Cost and model routing | budget | AI budget owner decisions, including a daily cap on tutor call count |
| A40 | Teaching policy | bands | Tuning decisions: eval floors are min-of-3, "harder" needs four attempts, "no idea" is I-don't-know |
| A41 | Item quality | drafting | Low-severity fixes: failed drafting is billed, redrafting is bounded, ciphertext coverage, pool shutdown |
| A42 | Operations and process | decision record | Keep as built: the hand-offs' answers to open questions stand |
| A43 | Item quality | keys | Peer-sourced answer keys are accepted for the beta (an accepted risk; A124 later checks keys) |
| A44 | Cost and model routing | usage | Upload-time drafting is billed to the uploading student |
| A45 | Operations and process | decision record | Recorded, not decided: two competing decision seams and ADR numbering (resolved by ADR 0032) |
| A46 | Teaching policy | tutor turn | The tutor's turn is structured: key idea, body, question (question last) |
| A47 | Measurement and evaluation | evals | The eval-side rung judge is the authority on ceiling compliance |
| A48 | Measurement and evaluation | evals | Tier routability is judged on the served text, not the raw model text |
| A49 | Measurement and evaluation | evals | A tier routes only after three fresh recordings all pass |
| A50 | Cost and model routing | routing | One tool round per loop tutor run |
| A51 | Safety and integrity | prompt safety | A student's words can never steer the loop tutor (nonce envelope, rules on every turn) |
| A52 | Safety and integrity | grading | Grading a check item is a claim: one grade per posed item, taken by compare-and-set |
| A53 | Teaching policy | gates | `/step/attempt` counts at most one new, distinct attempt per rung |
| A54 | Teaching policy | ladder | The ladder serves the fields its lowest rungs fix, instead of model text |
| A55 | Teaching policy | probe/plan | The probe and the plan as built (phases, routes, approval) |
| A60 | Teaching policy | close | The session close as built: one close per session, by claim |
| A61 | Safety and integrity | prompt safety | The tutor's rules ride `instructions=` so they reach every turn, not only the first |
| A62 | Safety and integrity | brief | The learner brief carries no model-written free text |
| A63 | Cost and model routing | caching | Recorded, not decided: a per-session history nonce to lengthen the cacheable prefix |
| A70 | Teaching policy | review queue | Review answers are claims; the open review item is stable across reloads |
| A71 | Evidence and the learner model | evidence write | The review retention target is an `apply_graph_update` keyword, not a payload key |
| A72 | Operations and process | frontend | The loop status probe (`/review/active`) and a read-only review summary |
| A73 | Operations and process | sessions | Review sessions are not tutor sessions; tutor-session readers skip them |
| A74 | Evidence and the learner model | FSRS | Never-scheduled flashcards enter the review pool; a stored stability must be positive |
| A75 | Teaching policy | misconceptions | The misconception loop as built: record, confront, re-ask an isomorph, class rollup |
| A76 | Evidence and the learner model | evidence weight | Re-check after release: the next graded item on a concept after its answer was shown counts as a half-weight re-check |
| A77 | Item quality | keys | "A wrong reason states the answer" is one decision, shared by drafting and serving |
| A78 | Operations and process | frontend | The student UI's server seams as built (status probe, resume, review) |
| A79 | Measurement and evaluation | metrics | The evaluation ladder as built: nightly metrics, within-student arms, `write_metrics` |
| A80 | Item quality | drafting | The final answer stays capped at 20 tokens (measured) |
| A81 | Teaching policy | tutor turn | Retired by A83: at a teach ceiling of H0/H1 the question would come from the ladder |
| A82 | Measurement and evaluation | metrics | `zpd.step` carries the session id, so cost is reported per session |
| A83 | Teaching policy | tutor turn | A81 is retired and reverted |
| A84 | Safety and integrity | reveals | Superseded by A86: teach turns never state check answers |
| A85 | Teaching policy | gates | A reasoned wrong claim in the teach phase is a genuine attempt for that turn's ceiling |
| A86 | Safety and integrity | reveals | Scope superseded by A88: a served teach turn is scanned, never withheld |
| A87 | Measurement and evaluation | post-test | The tool-removed post-test commits when opened (`posttest_poses`) |
| A88 | Safety and integrity | reveals | Each served tutor turn is scanned against the student's open posed items; reveals are durable at serve time |
| A89 | Measurement and evaluation | post-test | A post-test pose expires after 24 h; help since the pose removes unassisted credit |
| A90 | Measurement and evaluation | metrics | The zero-leak gate counts solution reveals actually served |
| A91 | Operations and process | rollout | The cutover (PKG-14 half B) as built: kill-switch parse, legacy cost bound, E2E lanes |
| A92 | Cost and model routing | usage | `llm_usage.session_id` |
| A93 | Safety and integrity | help ledger | A per-student help ledger: a grade's help floor is the most help ever had on that item |
| A94 | Safety and integrity | quiz | Quiz evidence cannot be farmed: answer keys admin-only, one evidence per question per window |
| A95 | Evidence and the learner model | tiers | Stored mastery tiers are re-derived with the launch cuts |
| A96 | Operations and process | decision record | PKG-14 review round: smaller fixes and one correction |
| A97 | Safety and integrity | answer guard | A correct answer the student disowns earns no credit |
| A98 | Cost and model routing | decision seam | The Jev decision backend as built (SDK, retries, shadow runs, gates) |
| A99 | Safety and integrity | help ledger | The quiz "Ask about this" panel opens a `quiz_ask` session whose help lands on the quiz item's ledger |
| A100 | Safety and integrity | quiz | Quiz farming: a rolling 24-hour window, decided by an atomic claim |
| A101 | Safety and integrity | reveals | The served-text scan keeps open seen items, compiles once per turn, runs off the event loop |
| A102 | Safety and integrity | help ledger | Correction: exactly what writes a help row |
| A103 | Safety and integrity | answer guard | `disowned()`: one more form, and its accepted limits |
| A104 | Safety and integrity | privacy | The Jev privacy gate is an allowlist of environments |
| A105 | Safety and integrity | reveals | The served scan: a word-token window, a whole final pass, fail-closed errors |
| A106 | Operations and process | sessions | Quiz-ask sessions stay on the quiz node's course and out of session metrics |
| A107 | Measurement and evaluation | evals | Jev promotion-gate fixes (a missing Jev cost fails instead of passing) |
| A108 | Measurement and evaluation | evals | Tier re-records and their decisions: the lite tier stays unrouted, only deep confronts |
| A109 | Measurement and evaluation | metrics | The earnest-revise gate is measured |
| A110 | Measurement and evaluation | calibration | Evidence hardening from the 2026-11-07 audit: BKT calibration KPI and grader agreement |
| A111 | Cost and model routing | providers | The loop slots are Claude-ready; their defaults stay on Gemini until a live Claude eval passes |
| A112 | Measurement and evaluation | post-test | The delayed post-test is an outcome measure: fixed windows, recorded delay, a pre/post report |
| A113 | Item quality | lint/review | Item quality guards: student reports, a flaw linter, a clean-first post-test, a staff review queue |
| A114 | Teaching policy | review queue | Interleave confusable concepts in the daily review |
| A115 | Teaching policy | review queue | The review session view carries the served (open) items |
| A116 | Evidence and the learner model | grading | Evidence names the provider that graded (`grader_backend` admits `claude`) |
| A117 | Teaching policy | close | The close reports honest baselines and counts check-in answers apart |
| A118 | Teaching policy | graph | Uploads write prerequisite edges, behind the `upload_prereq_edges` flag |
| A119 | Item quality | alignment | Alignment: the rubric asks only what the question asks, and the item is filed under the concept it tests |
| A120 | Teaching policy | gates | A hedge beside an answer is still an attempt; probe answers feed the misconception rule |
| A121 | Teaching policy | tutor turn | The tutor's turn template; v2 behind the `loop_tutor_v2` flag |
| A122 | Teaching policy | bands | The band controller and worked-example-first, wired into the plan |
| A123 | Item quality | holds/voids | A broken item: a reversible hold, and void evidence with a deterministic recompute |
| A124 | Item quality | keys | Keys are checked by an independent blind solve; a disputed key is held; staff audit a sample |
| A125 | Safety and integrity | outside surfaces | AI surfaces outside the loop never see a posed item and never state its key |
| A126 | Measurement and evaluation | post-test | The post-test can support a learning claim: missing outcomes counted, intervals, matched items, latency |
| A127 | Evidence and the learner model | confidence | The student states a confidence, and misconceptions resolve |
| A128 | Operations and process | degraded mode | Degraded mode is honest: failed retrieval, embeddings breaker, unsourced items, "preparing", slot guard |
| A129 | Item quality | selection | Every picker prefers a confirmed key, then clean lint |
| A130 | Measurement and evaluation | post-test | A matched pretest form, behind the `probe_matched_pretest` flag |
| A131 | Item quality | lint/review | Classical item statistics in the staff review queue |
| A132 | Evidence and the learner model | quiz | The quiz states a confidence, and a flawed quiz item is no evidence |
| A133 | Measurement and evaluation | metrics | Help abuse is measured (bottom-outs, pace, the attempts that bought them) |
| A134 | Teaching policy | gates | A stricter genuine-attempt gate, behind the `help_gate_strict` flag |
| A135 | Operations and process | a11y | The student UI is accessible, and an axe lane keeps it so |
| A136 | Operations and process | schema | Every float the backend reads through PostgREST is exact |
| A137 | Cost and model routing | cost | Cost readiness for the Claude move, and the loop's cost per learning gain |
| A138 | Teaching policy | prequestion | A teaching segment opens on one ungraded prequestion, and its answer and explanation follow at once, behind the `segment_prequestion` flag |
| A139 | Teaching policy | self-explanation | At a code-decided juncture the turn's question becomes "why does this follow?"; the reply is stored for diagnosis only, behind the `self_explanation_prompts` flag |
| A140 | Item quality | surface | Surface-varied isomorphs and the cue-familiarity dial, behind the `varied_isomorphs` flag |
| A141 | Item quality | multi-concept | Multi-concept items, gated on proficiency in every component, one half-weight observation on the apex, behind the `multi_concept_items` flag |
| A142 | Operations and process | reconciliation | Spec, docs and code reconciled: the guide's list of disagreements, each settled (code fixed, text corrected, or recorded) |
| A143 | Teaching policy | quiz plan | The quiz home proposes concepts from the learner model, behind `quiz_concept_plan` |
| A144 | Evidence and the learner model | quiz | The learner model chooses each quiz question; the model only writes it, behind `quiz_planned_questions` |
| A145 | Item quality | quiz gates | Quiz questions pass the loop's concept check and blind key solve before they can be evidence, behind `quiz_item_gates` |
| A146 | Evidence and the learner model | quiz | The quiz records and resolves misconceptions, behind `quiz_misconceptions` |
| A147 | Teaching policy | quiz results | The quiz results route into the learning system, behind `quiz_results_routing` |
| A148 | Operations and process | main sync | The loop on main's hardening architecture (RLS posture, service scope, job queue, LLM budget, resilience) |
| A149 | Operations and process | main port | The learning system on main's Phase 3/4 layout (async + stateless API, domain packages, import contracts) |
| A150 | Evidence and the learner model | starting belief | A stored score is the starting belief, journaled for the void replay; a never-studied concept stays off the map |
| A151 | Safety and integrity | help ledger | Help asked after a locked quiz answer does not floor that answer (amends A99) |
| A152 | Teaching policy | guide ask | A study guide's Ask teaches from the first turn through `guide_ask` (extends A99) |
| A153 | Learner model | model agreement | Planning, probe, attempts, slips and review bands agree with the learner model (extends A120, A122) |
| A154 | Learner model | one opportunity per operation | One learn step per concept per graded operation (amends §3.1) |
| A157 | Evidence and the learner model | same sitting | Later answers on a concept in one sitting count at 0.25 (amends §3.1) |
| A158 | Evidence and the learner model | Mastered badge | The badge also needs a strong unassisted right answer a week after the first |
| A159 | Evidence and the learner model | exam readiness | Readiness today and on the exam's day |
| A160 | Evidence and the learner model | one skill, one ladder | Every screen shows the one skill and the ladder's words; Not started until graded; Mastered is only the badge |
| A172 | Item quality | economy | A23's owned-course exception: a typed course is drafted from its owner's private course material (amends A23) |
| A173 | Safety and integrity | leak detector | The leak detector and the served scan read LaTeX as the math a student sees rendered (amends A34, A101, A105; A38 06(r)'s later work) |
| A174 | Teaching policy | tutor turn | The tutor writes rendered math (LaTeX) on every turn; the JSON-escape repair; a math span is atomic (supersedes A38 06(r), amends A46) |

## Where the spec and the code disagree

The list this guide first published (fourteen items, checked at `f9eca612`)
was settled by §13 A142: each was fixed in the code with tests, corrected in
the spec or the docs, or recorded as intended — read the row for each
resolution and the test that proves it. The spec's earlier sections were
corrected in place where they were simply wrong; amendment rows were not
rewritten, and A142 says which row each correction supersedes. Schema notes
are in [data-model.md](data-model.md#the-specs-4-and-the-migrations).

Two questions remain open. Each is a product decision that the code does
not make on its own; what the code does meanwhile is stated with each:

1. **The novice exit's step format on an untested prerequisite** (§3.3, A142
   (d)). After a novice floor the probe ends and the plan starts on the
   lowest unproficient prerequisites (`backend/learning/probe.py::novice_floor`,
   `backend/learning/planner.py::prerequisite_ready`; the test
   `backend/tests/test_learning_goals.py::test_a_novice_floor_exits_the_probe_onto_the_lowest_prerequisite`).
   Each concept is taught in its own band's format, so a prerequisite the
   probe did not reach starts at the prior (`BKT_L0` = 0.35, the develop
   band) until its first graded answer. **Waits on the owner:** whether a
   novice exit should carry the novice format (worked example first) to such
   a concept, which would add a session-level input to the ceiling's typed
   state.
2. **Which surface enters exam mode** (§3.3's first ceiling row, A4, A142
   (e)). The row is implemented
   (`backend/learning/policy.py::ceiling_with_reason`,
   `backend/learning/gates.py::h6_allowed`) and reserved: no production code
   sets a step's `exam_mode`, which
   `backend/tests/test_learning_zpd_policy.py::test_exam_mode_is_reserved_no_production_code_sets_it`
   pins. **Waits on the owner:** a timed practice exam, an exam-proximity
   rule beside A13's retention target, or neither; that amendment updates the
   test.

### Owner decisions from the #866 review (2026-11-19)

The three changes the owner decided during the #866 integration are recorded
in §13:

- **A150**: a stored score is the starting belief (supersedes HANDOFF-03).
  The seed is journaled (`node_mastery_events.seeds`), so the A123 void
  replay starts a concept from it too; a never-studied concept stays off the
  map when propagation reaches it (#866 K22).
- **A151**: help asked after a locked quiz answer does not floor that answer
  (amends A99).
- **A152**: a study guide's Ask teaches from the first turn through a
  `guide_ask` session (extends A99).
- **A153**: proficiency holds between reviews, the check-in closes a strand
  instead of itself, and a message that only asks is no attempt (proposed).
- **A154**: the chat-first Tutor (`tutor_chat`): one message box to start,
  an artifacts pane over what already exists, lesson artifacts made on request
  (worked example, step-through, diagram, cheat sheet; slot `tutor_artifact`,
  table `tutor_artifacts`) and a read-only mistake log, all crisis-screened and
  integrity-guarded. Code: `services/tutor_artifacts/`, `routes/tutor_artifacts.py`.

### Owner decision: the loop is a clean swap (2026-11-30)

- **A155**: the learning loop is always on for every student. The
  `learning_loop` flag, the `LEARNING_LOOP_ENABLED` kill switch (and
  `SAPLING_FLAG_LEARNING_LOOP`), `backend/learning/gate.py` and every flag
  that sat under the loop (the wave-4 and quiz flags, `item_reports`,
  `retention_due_badge`, `probe_matched_pretest`, `upload_prereq_edges`,
  `loop_tutor_v2`, `help_gate_strict`, `next_probe_hint`, the tutor redesign
  flags through `tutor_chat`, and `course_setup`) are deleted; each behaves
  as it did with its flag on. The legacy tutor path behind `/api/learn` is
  gone, and no loop route answers 404 for "learning loop not enabled".
  Migration `20261201050014_drop_loop_flags.sql` deletes the stored
  flag rows. Rollback is a code revert and redeploy. Supersedes the gate in
  spec §7 and the kill switch of A14 and §11.6.
  The same day the owner dropped Course setup from the product:
  `/api/learn/setup` and `services/course_setup.py` are deleted, and
  `apply_graph_update` no longer reads `course_concept_exclusions` (the table
  stays, unread). Four routes the new frontend no longer calls are deleted:
  `GET /api/learn/loop/review/active`, `POST /api/learn/end-session` (its body
  still ends a session for `POST /close`), `POST /api/learn/action` (the
  loop's own `/action` stays) and `POST /api/learn/mode-switch`.
- **A156**: a lesson artifact made while a check is open is made and counts
  as help on that check at its hint-ladder step: a worked example and a
  step-through at H4 (no unassisted credit), a diagram and a cheat sheet at
  H2 (assisted). The checks are the student's open ones on the course
  (`services/loop/posed.py::open_checks`), whatever session the request
  names; unreadable checks or a lost help row make nothing (503). Owner
  decision 2026-12-03; amends A125 and A154. Code:
  `services/tutor_artifacts/generation.py::OPEN_CHECK_RUNG`.

### Owner decision: honest mastery (2026-12-08)

The owner found the mastery numbers grew too fast and disagreed between
screens (Quiz read a never-graded concept as 35% Developing while Study read
it Not started; one perfect quiz read 99.7% and Mastered). Four rows:

- **A157**: answers in one sitting are not independent evidence. The first
  graded answer on a concept in a sitting counts in full; every later one in
  the same sitting counts at `WEIGHT_SAME_SITTING` (0.25 †), right or wrong.
  A sitting ends when the concept has had no graded answer of its own for
  `SITTING_WINDOW_HOURS` (3 †), read from `learner_state.fsrs_last_review_at`
  (propagation never moves it). The single writer sets `Evidence.same_sitting`
  (absent from the dump when False) and journals the derived weight, so no
  migration; the A123 replay re-decides only the rows journaled with the
  factor (a void can only end a sitting earlier), so a journal with nothing
  void still replays exactly. From scratch, five right multiple-choice answers
  in one quiz now read about 83% (was 99.7%). A loop check's verdict credit
  (#866 K07) names the factor too: no receipt field carries the sitting, so
  `checkpoint._credited` reads the weight the journal holds for the answer
  (`evidence_transaction.committed_weight`) and marks the sitting when that is
  the sitting's weight; an unreadable journal leaves the receipt's credit.
  Code: `learning/evidence.py::in_same_sitting`,
  `services/graph_service.py::_marked_sitting`,
  `learning/evidence_replay.py::replayed_weight`.
- **A158**: the Mastered badge (`skill_mastered`) needs, on top of
  `bkt.is_mastered`, a held-up answer: a correct strong-channel answer with
  no help at least `POSTTEST_WINDOWS_DAYS[0]` (7) days after the concept's
  first graded answer, from the graph read's non-void journal. An unread
  journal shows no badge. Code: `learning/mastery.py::held_up_nodes`.
- **A159**: `GET /api/study/{user_id}/readiness` serves one exam's covered
  concepts with each one's skill today and read at the exam's date, and the
  mean of each (Not started counts as 0). The Study overhaul reads it; the
  current hub does not yet. Code: `services/study/readiness.py`.
- **A160**: one skill number and one ladder on every screen. The quiz plan and
  learner-next send no skill for a concept with no graded answer of its own
  (`opps == 0`, the graph skill's rule): `p_known` and `band` are null and
  `measured` is false; the prior still ranks it. The quiz results block sends
  `before: null` for a concept answered for the first time, so the screen says
  its meter started rather than rose from a prior it never showed. The rest
  read the same skill: the topic checklist's status (`proficient` from
  `BAND_DEVELOP_MAX`, replacing a 95% "mastered"), its prerequisite gaps, the
  graph's week delta (evidence only, from `p_before`/`p_after`), and the study
  guide reader's live concept tiers and an answer's tier move. Every tier is
  cut by the ladder (`learning/mastery.py::ladder_tier`) and worded by it
  (Not started, Getting started, Developing, Proficient); "Mastered" names only
  the A158 badge. A shown skill is capped at 99%, since the model never reaches
  certainty. A study guide's plan, its writer's outline tiers and shares, and
  its reader all read the same skill (`signals.askills`); a section's tier is
  the one at writing time, which the reader says. Code: `services/quiz_learning.py::skill_wire`,
  `learning/mastery.py::ladder_tier`, `learning/quiz_plan.py::SKILL_PERCENT_MAX`,
  `services/topic_checklist_service.py::_shown_skills`,
  `services/study_guides/signals.py::askills`; frontend
  `lib/levels.ts::skillPercentOf`.

### Quiz v2 (PR #985; approved by owner 2026-12-03)

Numbered A157–A167 while the PR was open; renumbered A161–A171 when main's
honest-mastery rows took A157–A160. A166 and A167 are not assigned.

- **A161**: a structured answer at or above 0.8 credit and short of full
  marks (`params.NEAR_CREDIT_MIN`) is a CORRECT observation at half weight
  (`params.WEIGHT_NEAR`), not an incorrect one — one adjacent swap is not
  the wrong order. Refused on a wrong answer and on any channel but
  `mc_reasoned`. Approved by owner (2026-12-03).
- **A162**: `node_mastery_events.surface_type` and `.part_index` — which of
  the 26 quiz v2 question types an observation came from, and which part of
  it. Plaintext enums and a small integer, NULL on every row the loop
  writes, so the per-type item statistics and the format profile keep
  working after the item's own row is gone. Approved by owner (2026-12-03).
- **A168**: a quiz v2 written answer quoting a run of what the student was
  SHOWN is `copied`, and `Evidence.copied` makes a correct one assisted
  (half weight) with "Try putting it in your own words." The run length
  and the matching are the loop's own, so no new threshold; text the
  student could not see is never in the haystack. Approved by owner
  (2026-12-03).
- **A163**: quiz v2 serves ladder rungs H1-H3 as its hints, over
  `learning/ladder.py`, leak-checked before each is emitted and capped at
  `RUNG_ASSISTED_MAX` — H4 and above show a solution, and a quiz item is a
  measurement. A withheld hint charges no help. Approved by owner
  (2026-12-03).
- **A164**: the quiz's retry round serves ISOMORPHS generated with the main
  batch — same concept, type and difficulty, a different hash, the least
  familiar surface — and only gate-verified ones; a miss with no spare goes
  to the review queue. A group member's isomorph gets a new scenario.
  Approved by owner (2026-12-03).
- **A165**: `learning/format_profile.py` — which quiz formats a student is
  good at, from the journal's `surface_type`, over first unassisted
  attempts only. Read by the learner brief and the quiz planner (which
  nudges a weak format UP), never by the grader. Approved by owner
  (2026-12-03).

- **A169**: the mastery number a student sees is read and never written.
  `learning/shown_mastery.py` is the ONE function the quiz's surfaces call
  for "how much of this concept does the student have", so the launcher's
  tiles, the session view and the readiness rollups cannot disagree; a
  concept moved only by a neighbour's propagation shows 0, not the BKT
  prior. No new writer: the number is derived on every read, so it can go
  down, and it never feeds belief. Approved by owner (2026-12-03). As
  approved it also derived an XP total from this number; that half was
  withdrawn before release.

- **A170**: staff may propose a quiz v2 item as a check-item SEED.
  `learning/quiz_item_seeds.py` decides eligibility (A131's bars: enough
  attempts, real discrimination, no reports, gate-verified) and builds the
  seed. The quiz still serves no check item — a seed passes A119, A124 and
  A132 like any draft, because staff attention says "worth checking", not
  "correct". Approved by owner (2026-12-03).
- **A171**: one part of a multi-part quiz v2 item is an observation at
  `1/part_of` weight, floored at 0.25 (`params.WEIGHT_PART_MIN`), so a
  five-part case moves belief about as much as one full observation rather
  than five. Derived in code from `Evidence.part_of`; absent from the dump
  when unset, so older rows and sealed checkpoints are unchanged.
  Approved by owner (2026-12-03).

### Owner decision: check items for a student's own course (2026-12-12)

- **A172** (the A23 owned-course exception): a course a student typed
  themselves (`courses.owner_user_id`, `services/custom_courses.py`) is
  private to them, its chunks always private, so A23 alone would never draft
  it a check item. It now may: a document is a source for such a course when
  its shareability is `course_material`, it passes the share screen, and its
  offering's course is POSITIVELY confirmed to be that course and owned by
  the document's uploader (`custom_courses.owner_confirmed_course`, which
  answers "not owned" when it cannot read; the catalog path keeps reading an
  unknown course as private). That branch drafts from the document's PRIVATE
  chunks; every other course stays on shared chunks only, and completed work
  and personal notes never qualify. At most
  `CHECK_ITEM_MAX_CONCEPTS_PER_OWNED_DOC` (5) concepts per upload, on the
  student's own attribution and generation budget. Only deleting the
  document withdraws its items (an opt-out of class sharing leaves them: they
  were never shared). Staff never see them: the review queue, the key audit
  and the item statistics leave typed courses out, and an item of one
  answers 404. The account wipe deletes a typed course's course-keyed loop
  rows with it; the account copy resets its documents to "never drafted";
  `scripts/backfill_owned_course_check_items.py` re-queues uploads marked
  done before this; `scripts/backfill_check_items.py` skips typed courses.
  Code: `services/check_item_service.py::_source_kind`, `source_chunks`,
  `_withdrawn_sources`, `retire_items_for_uploader`, `staff_visible_course`.
  Approved by owner (2026-12-12).

### The leak detector reads LaTeX (2026-12-15)

- **A173**: the answer-leak detector matched plain-text tokens, so a LaTeX
  spelling split a match (`6x^2` is not in `$6 \cdot x^{2}$`, `1/2` not in
  `\frac{1}{2}`), and A38's entry 06(r) kept the tutor in plain-text math
  below H6 for that reason. `learning/tex_plain.py` now reads LaTeX source as
  the plain math a student sees rendered, and every reader of
  `learning/leak.py` judges three views and takes the union of their hits:
  the text as written against the item as written (the detector as it was,
  rule for rule), the text as rendered against the item as rendered, and
  its math spans as math, each with its own provenance against `given`.
  Every hit the detector made before is made the same way (an exact
  superset); with no TeX and no ASCII spelling the fold rewrites ("pi",
  ">=", "infinity") in any input nothing changes, and with such a spelling
  but no TeX the folded view only adds hits; no new exception.
  Source a student never sees still states the answer to the reading as
  written (a macro's name, a hidden argument, a re-spelled copy of the
  prompt): accepted over-matches, because three red-team reviews each found
  visible answers that a rule dismissing such hits called hidden. The
  streamed scan (`learning/served_scan.py`) measures its window in the
  rendering as well as in the source, so LaTeX padding cannot outrun it.
  Closes the two LaTeX groups of #920's pinned gaps; the row lists the
  limits that remain. The tutor prompt's plain-text rule is not changed by
  this row. Requested by Andres Lopez (2026-12-15), issue #920; owner
  review in the PR.

### Rendered math in the tutor's turn (2026-12-15)

- **A174**: the loop tutor writes LaTeX on every turn, on every phase and
  rung: inline `$…$`, display `$$…$$` on its own line for a matrix or a
  multi-line derivation, never `\(…\)` or `\[…\]`, a currency dollar as `\$`.
  The Learn page already typesets those two delimiters (KaTeX). It supersedes
  A38's entry "06(r) Plain-text math below H6", which existed only because
  the answer-leak detector read plain text; A173 gives the detector a reading
  of LaTeX.
  - **Policy.** `TurnLimits.answer_released` replaces `latex_ok` (it still
    gates the below-H4 invented-math rule, nothing else); the `latex:<field>`
    problem is gone. Every other rule of the turn stands.
  - **JSON-escape repair.** The turn is JSON as text, so a LaTeX backslash
    the model writes once is read as a JSON escape (`\frac` arrives as FORM
    FEED + `rac`). `learning/turn_math.py::repair_escapes` puts it back at one
    seam, `agents/loop_tutor.py::_validate_loop_turn`, which every parsed
    turn passes (final and streamed partial). FORM FEED and BACKSPACE always;
    TAB, CR and LF only inside a closed math span and only when the letters
    after them complete a LaTeX control word. `\pi` written once is not valid
    JSON: the parse fails and the turn takes one output retry, as before. The
    same seam rewrites a `\(…\)` / `\[…\]` the model wrote anyway to
    `$…$` / `$$…$$` (`dollar_delimiters`), so a served turn holds dollar
    delimiters only. A macro definition or low-level command (`\def`,
    `\newcommand`, `\href`, …; `turn_math.DEFINITION_COMMANDS`) is a retried
    shape problem, `tex_command:<field>`, and is never streamed.
  - **A math span is atomic.** `turn_shape.sentences`, the streamed prefix
    (`render_partial`) and the leak cut (`services/loop/guard.py`) read the
    text with closed spans masked, so punctuation inside math ends no
    sentence, a display block is no sentence of its own, and a partial never
    stops inside an open span.
  - **Evals.** The served gate `MathMarkupRenders` replaces
    `PlainMathBelowH6`; the diagnostics `BackslashesDoubled` and `MathTypeset`
    measure, and never route. The prompt hash moved, so every loop and confront
    recording fails closed until re-recorded
    (`backend/tests/evals/README.md`, the three-run procedure).
  Requested by Andres Lopez (2026-12-15); owner review in the PR.
