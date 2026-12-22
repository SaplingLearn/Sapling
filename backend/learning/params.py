"""Learning loop named constants — the single source (spec §3).

Every number the loop uses lives here under the spec's name; code cites the
name. A numeric literal in loop code is a review failure (series README).
Stdlib only: the pure modules (bkt, fsrs, policy, gates, ladder, leak) depend
on this one and are forbidden any dependency on agents/, pydantic_ai, google,
db/ (spec §8 invariant 2), so nothing impure may enter here either.

Legend in comments: † = engineering choice without a validated cut-point
(first A/B candidates); ‡ = value from the spec, name assigned by PKG-01.
Spec: docs/superpowers/specs/2026-09-26-learning-loop-design.md §3.1–§3.4.
"""

from __future__ import annotations

import math
from collections.abc import Mapping

# --------------------------------------------------------------- §3.1 BKT
BKT_L0 = 0.35
BKT_T = 0.15
BKT_G_MAX = 0.30
BKT_S_MAX = 0.30
BKT_PROFICIENT = 0.95
BKT_MASTERED = 0.98
BKT_MASTERED_MIN_STRONG = 3
# A concept with an unresolved planning miss is capped this far below
# BKT_PROFICIENT, so the planner keeps it on the fringe (learning/planner.py).
PLANNING_MISS_BELOW_PROFICIENT = 0.01
# † Ceiling on bkt.update's output (not a spec §3.1 name; spec §13 row
# pending). Without it back-to-back corrects round p to exactly 1.0, where the
# incorrect posterior is 1·S/(1·S + 0) = 1 and no wrong answer or idk moves it.
# Keeps belief interior so contrary evidence always lowers it; must stay above
# BKT_MASTERED so mastery is still reachable (from the cap one wrong
# free_response stays mastered, two do not). Inputs up to 1.0 remain valid.
BKT_P_MAX = 0.999
BAND_NOVICE_MAX = 0.30
BAND_DEVELOP_MAX = 0.80
TIER_UNEXPLORED_MAX = 0.10
WEIGHT_ASSISTED = 0.5
WEIGHT_SAME_SESSION_RECHECK = 0.5  # † half-weight recheck is a heuristic, not a research finding
WEIGHT_PROPAGATION = 0.5
WEIGHT_LOW_CONFIDENCE = 0.5
# † spec §13 A141: a multi-concept item's observation on its apex concept. The
# answer also depends on the item's other components and on combining them, so
# under a conjunctive model (DINA; Koedinger et al. 2011's conjunctive knowledge
# tracing) the apex's effective slip exceeds the item channel's: a partial
# observation, at the loop's one partial weight.
WEIGHT_MULTI_CONCEPT = 0.5
# † spec §13 A171 (quiz v2 §8.2): one PART of a multi-part item — a case's
# sub-question, a worked problem's step, a design's role. Each part is its own
# observation on its own channel, but answering five parts of one case is not
# five independent measurements of the concept: the parts share a stem, a
# setup and whatever the student decided first. The weight is 1/part_of so an
# n-part item is worth about one full observation, floored at
# WEIGHT_PART_MIN so a six-part case's parts do not vanish into noise.
WEIGHT_PART_MIN = 0.25
# † spec §13 A161 (quiz v2 §8.2): a structured answer whose credit is at or
# above NEAR_CREDIT_MIN but short of full marks — an order with one adjacent
# swap, a sort with one item in the wrong bucket. "Almost the right order" is
# not the same kind of not-knowing as "the wrong order": it is counted as a
# CORRECT observation at half weight rather than as an incorrect one, because
# treating it as a miss would lower belief for a student who has the idea.
WEIGHT_NEAR = 0.5
# † The credit a structured answer needs before `near` applies. The quiz's
# graders read it from here so the flag and the threshold cannot drift apart.
NEAR_CREDIT_MIN = 0.8
# † spec §13 A171: an item with fewer than this many parts has no parts, so
# `part_of` would multiply by 1 — a flag that says nothing is a flag that
# will be set by mistake.
EVIDENCE_MIN_PARTS = 2
# † spec §13 A162: the longest quiz v2 type key the journal's `surface_type`
# accepts. A bound, not a meaning: the column is text and the real list lives
# in services/quiz_v2/catalog.py, which grows with the product.
SURFACE_TYPE_MAX_CHARS = 40
# † Same sitting (owner decision 2026-12-08, spec §13 A157): answers on one
# concept close together are not independent evidence — BKT reads five right
# answers in one quiz as five separate proofs (35% → 99.7%). The first graded
# answer on a concept in a sitting counts in full; every later one in the same
# sitting counts at this weight, right or wrong. A sitting ends when the
# concept has had no graded answer of its own for SITTING_WINDOW_HOURS. A
# heuristic product choice, not a research finding.
WEIGHT_SAME_SITTING = 0.25
SITTING_WINDOW_HOURS = 3.0
S_IDK = 0.02

# Per-channel guess/slip (KT-IDEM). `idk` is NOT a row: it is the idk=True
# flag on bkt.update, which uses the item channel's G with S_IDK.
CHANNELS: dict[str, dict[str, float | bool]] = {
    "free_response": {"G": 0.08, "S": 0.10, "strong": True},
    "mc_reasoned": {"G": 0.10, "S": 0.10, "strong": True},
    "mc": {"G": 0.25, "S": 0.10, "strong": False},
    "teachback_llm": {"G": 0.25, "S": 0.20, "strong": False},
    "chat_turn": {"G": 0.30, "S": 0.30, "strong": False},
}
STRONG_CHANNELS = frozenset(k for k, v in CHANNELS.items() if v["strong"])  # ‡
PROPAGATION_CHANNEL = "chat_turn"  # ‡ spec §3.1: "chat_turn-strength observation"
EDGE_PREREQ_SOURCE_IS_PREREQ = True  # PKG-08 verifies against live data

# ------------------------------------------------------------ §3.2 FSRS-6
FSRS_W = (
    0.212,
    1.2931,
    2.3065,
    8.2956,
    6.4133,
    0.8334,
    3.0194,
    0.001,
    1.8722,
    0.1666,
    0.796,
    1.4835,
    0.0614,
    0.2629,
    1.6483,
    0.6014,
    1.8729,
    0.5425,
    0.0912,
    0.0658,
    0.1542,
)
FSRS_RETENTION_DEFAULT = 0.90
FSRS_RETENTION_LARGE_SET = 0.85
FSRS_LARGE_SET_CONCEPTS = 150
FSRS_RETENTION_EXAM = 0.95
FSRS_EXAM_WINDOW_DAYS = 14
FSRS_S0_GOOD = FSRS_W[2]
REVIEW_ORDER_THRESHOLD = 0.33  # DASH selection policy (Lindsey et al. 2014; see fsrs.order_due)
REVIEW_DAILY_BUDGET_MIN = 12
REVIEW_SECONDS_PER_CHECK = 45
MC_STABILITY_GAIN_CAP = 2.0
# FSRS-6 reference floor on every new stability, in days (py-fsrs 6.3.2
# STABILITY_MIN, same weights as FSRS_W). Spec §3.2's transcription omits it;
# added by PKG-02 (fsrs.next_state), HANDOFF-02 Deviations / Open question (4).
FSRS_STABILITY_MIN = 0.001
SR_INITIAL_CRITERION = 3
SR_RELEARN_SESSIONS = 3
# spec §3.2: each relearn (and done) session needs one correct recall (PKG-12)
SR_RELEARN_SESSION_TARGET = 1
# PKG-11 † — flashcard UI rating (1 forgot / 2 hard / 3 easy, routes/flashcards.py)
# → FSRS rating (1 Again / 2 Hard / 3 Good; learning.fsrs.Rating, which this
# module cannot import: fsrs imports params). Easy(4) is never emitted in v1
# (spec §3.2 rating map). Engineering choice: the spec has no flashcard row;
# §13 A6 records the value.
FLASHCARD_RATING_TO_FSRS: dict[int, int] = {1: 1, 2: 2, 3: 3}

# ------------------------------------- §3.3 ladder, ceiling, gates, bands
GATE_INDEPENDENT_MIN_S = 45  # †
GATE_INDEPENDENT_MIN_S_NOVICE = 90  # †
GATE_RUNG_DWELL_MIN_S = 8  # †
# † W2.5 / Alvar sensing: after a high-confidence wrong answer, Continue / Next
# holds for this long so the student attends to corrective feedback
# (Butterfield & Metcalfe hypercorrection). Same cut as the hint-rung dwell;
# A/B candidate. Scaled by LEARNING_GATE_TIME_SCALE via gate_seconds.
GATE_HYPERCORRECTION_FEEDBACK_DWELL_S = 8  # †
MS_PER_SECOND = 1000  # a unit conversion, not a tunable
H6_MIN_GENUINE_ATTEMPTS = 2
OFFER_BANDS = frozenset({"novice"})
BAND_WINDOW = 8
# † Owner decision A38 06(m): band_control moves difficulty up (HARDER) only on
# at least this many first attempts in the window; fewer high ones HOLD.
BAND_CONTROL_HARDER_MIN_ATTEMPTS = 4
PROBE_TARGET_LO = 0.50
PROBE_TARGET_HI = 0.62
ACQ_TARGET_LO = 0.75
ACQ_TARGET_HI = 0.90
PRACTICE_TARGET_LO = 0.65
PRACTICE_TARGET_HI = 0.85
EXAM_TARGET_LO = 0.70
EXAM_TARGET_HI = 0.85
PI_LO = 0.35
PI_HI = 0.70
PI_MIN_ROOM = 5
WHEELSPIN_OPPS = 10
MISCONCEPTION_CONFIDENCE = 0.7
NOVICE_FLOOR_MISSES = 3
# PKG-10 (spec §3.3 "wrong on >= 2 isomorphs with the same wrong_key").
MISCONCEPTION_MIN_ISOMORPHS = 2
# PKG-10 † (spec §13 A6): spec §3.3 says "wrong with low confidence -> gap" with
# no cut-point. Student-stated confidence at or below this is "low"; above it
# and below MISCONCEPTION_CONFIDENCE is "unknown" (re-ask an isomorph). A/B
# candidate. Read on the served path since spec §13 A127 (the 3-point control).
GAP_CONFIDENCE_MAX = 0.4
# † Spec §13 A127: the student's stated confidence — "Guessing" / "Fairly sure"
# / "Sure" on the loop's check and probe cards, on the review card and (A132) on
# every quiz question (never the post-test) — on the 0..1 scale the §3.3 rule
# reads (Attempt.confidence) and the evidence journal keeps
# (node_mastery_events.student_confidence). Each
# label is the midpoint of the rule's band it stands for: "guessing" of
# [0, GAP_CONFIDENCE_MAX] (a wrong answer → gap), "fairly_sure" of
# (GAP_CONFIDENCE_MAX, MISCONCEPTION_CONFIDENCE) (→ unknown), "sure" of
# [MISCONCEPTION_CONFIDENCE, 1] (→ misconception). A skipped control is absent
# (None), never a default level. The labels are the body models' enum (pinned
# by tests/test_learning_confidence_resolve.py). A/B candidate.
STUDENT_CONFIDENCE_LEVELS: dict[str, float] = {
    "guessing": 0.2,
    "fairly_sure": 0.55,
    "sure": 0.85,
}
# PKG-10: the longest wrong_key the misconception store keeps and the learner
# brief renders (an identifier: [a-z0-9][a-z0-9_]*; PKG-09's brief pattern).
MISCONCEPTION_KEY_MAX_CHARS = 64
# PKG-10 (spec §13 A75): the lowest model ceiling a confrontation turn may run
# at while the answer is unreleased. A confrontation poses a concrete case the
# belief gets wrong — a different problem of the concept, H4 content in
# ladder.RUNG_INTENT (the misconception_confront eval's rung judge read every
# H3-ceiling confrontation as H4) — so below H4 the ceiling wins and the
# confrontation marker waits.
MISCONCEPTION_CONFRONT_MIN_RUNG = 4
# PKG-10 fix round (F6) †: the learner brief and the session close list an open
# misconception only when it was seen within this many days, so one the student
# never meets again stops re-listing. Spec §13 A127 closes a misconception on a
# correct unassisted answer to an isomorph (misconceptions.resolve); the window
# still bounds one with no such answer. A/B candidate.
MISCONCEPTION_RECENT_DAYS = 30
# PKG-10 (spec §13 A76) †: a release (a wrong/idk answer, or a worked answer
# shown) on a concept in ANOTHER session makes the next graded item on that
# concept a re-check when it was journaled within this many hours (the
# session-hop half of the copy-risk rule).
RECHECK_RELEASE_WINDOW_HOURS = 24
# Spec §3.2 rating map / §3.3 evidence mapping: correct after H1..H3 is "assisted"
# (FSRS Hard, WEIGHT_ASSISTED); correct after H4..H6 is FSRS Again. Name from
# §13 A6, added by PKG-02 (fsrs.rating_for); PKG-03 Evidence.assisted and
# PKG-06 evidence_for_rung cite it.
RUNG_ASSISTED_MAX = 3
# PKG-03 (§13 A6 names). Rungs H1..H6 unlock in order (PKG-06 gates), so any
# rung >= RUNG_ASSISTED_MIN means help was used (Evidence.assisted); a correct
# answer after a rung >= RUNG_NO_CREDIT_MIN (H4 worked example..H6) is "no
# upward BKT evidence" (spec §3.3); Evidence.max_rung is bounded by
# LADDER_MAX_RUNG (spec §5 "0..6"), which PKG-06's Rung enum reuses.
RUNG_ASSISTED_MIN = 1
RUNG_NO_CREDIT_MIN = 4
LADDER_MAX_RUNG = 6
# Band-control cut-points (unassisted_next 0.90 / 0.65, "2 windows", the
# wheelspin opps>=6 arm) are unnamed in spec §3.3; PKG-06 names them in its
# block below (0.65 is PRACTICE_TARGET_LO).

# ------------------------------------- §3.4 probe, plan, step, brief, limits
PROBE_ITEMS_PER_SKILL_MIN = 4
PROBE_ITEMS_PER_SKILL_MAX = 6
PROBE_SESSION_CAP = 12
PROBE_STOP_DELTA = 0.05
PLAN_MAX_CONCEPTS = 5
PLAN_MAX_COUPLED = 2
PLAN_ORDER = ("due_reviews", "new_material", "interleaved_siblings")
# Tutor plans (docs/design/tutor-plans-backend.md, learning/plan_split.py): the
# load one concept puts on a plan session, by where the student is on it —
# never started (no belief), started (below Proficient), or Proficient (belief
# >= BAND_DEVELOP_MAX, the bkt.band "profic" cut). Unitless and internal: they
# size sessions, nothing shows them, and no session is timed (owner,
# 2026-12-06, dropped every "about N min").
PLAN_COST_NEW = 10
PLAN_COST_STARTED = 7
PLAN_COST_PROFICIENT = 3
# The load plan_split fills a learn session up to, beside PLAN_MAX_CONCEPTS:
# a capacity for an even split, not a length the student picks or a timer.
# It was New plan's "How long each" (20/30/45, 30 by default) until the owner
# dropped that choice (2026-12-06); 30 keeps every split as the default made it.
PLAN_SESSION_CAPACITY = 30
# The load a plan's practice exam is sampled up to (plan_split.practice_sample):
# its concepts are the plan's weakest, spread across its learn sessions, each at
# practice cost, so the exam stays about one and a half sessions' worth however
# big the plan is (owner, 2026-12-06: it was the whole plan, 12 concepts in a big one).
PLAN_PRACTICE_CAPACITY = 45
STEP_MAX_SENTENCES = 5
STEP_QUESTIONS_PER_TURN = 1
LOOP_HISTORY_MAX_MESSAGES = 20
LEARNER_BRIEF_MAX_CHARS = 1800
LEARNER_BRIEF_LAST_CLOSES = 3
LEARNER_BRIEF_TOP_STATES = 5
LEARNER_BRIEF_MAX_MISCONCEPTIONS = 5
# ‡ a plain dict: agents/__init__.py builds pydantic_ai UsageLimits(**GRADER_LIMITS)
# (learning/ never imports pydantic_ai). LOOP_LIMITS is not here: spec §3.4 and
# A18 place it in agents/__init__.py alone (request 4 / tool calls 3 / tokens
# 40_000); the stale 14/14/120_000 copy this file kept was removed (§13 A142).
GRADER_LIMITS = {"request_limit": 2, "tool_calls_limit": 0, "total_tokens_limit": 20_000}
# A response cap is enforced by the provider before generation; UsageLimits
# checks billed tokens after the response and cannot stop a runaway completion.
# Engineering bounds, not calibrated measures of learner ability.
GRADER_OUTPUT_MAX_TOKENS = 4_096
GRADER_REQUEST_TIMEOUT_S = 30
GRADER_LOW_CONFIDENCE = 0.6
# Spec §3.4 / §13 A6: below GRADER_SECOND_OPINION_CONFIDENCE, ONE second grader
# call runs on the GRADER_SECOND_OPINION_SLOT model slot (spec §3.5, A22; PKG-05).
GRADER_SECOND_OPINION_CONFIDENCE = 0.4
GRADER_SECOND_OPINION_SLOT = "grader_second"
FEEDBACK_HINT_MAX_SENTENCES = 2  # † PKG-05 grader brief: the hint is short; not a spec value
GRADER_HINT_MAX_CHARS = 300  # † PKG-05 GraderOutput.feedback_hint schema guard; not a spec value
# † PKG-05: the student answer is the one unbounded part of a grader message;
# past this many characters grade() refuses it (`too_long`, spec §13 A33 — the
# length is the student's choice, so never an outage) before any call, so an
# oversized answer is never sent or billed. A size guard on the RAW answer,
# not a token guarantee: at roughly one token per character the answer alone,
# on both requests a run may make, stays under GRADER_LIMITS' token cap, but
# the "> " quote on every answer line (up to 3x for a newline-heavy answer), the
# system prompt, the item fields and multi-token characters ride on top. A run
# that still trips the cap is metered (llm_usage) and comes back unavailable.
GRADER_ANSWER_MAX_CHARS = 4_000
# † PKG-05 numeric gate (A22): float noise at the tolerance edge. An answer
# exactly `tolerance` away in decimal lands a hair either side in binary
# (|0.4 − 0.3| = 0.10000000000000003), so a gap within this relative slack of
# the operands' magnitude still counts as on the edge. Not a spec value: orders
# of magnitude above double-precision error (~1e-16), below any tolerance.
NUMERIC_GATE_EDGE_SLACK = 1e-12
# † PKG-05 reopen (CodeRabbit PR #673; spec §13 A33): the digits in the fresh
# random label each rubric item is shown under in one grading call
# (agents/grader.rubric_labels): the first 2-9, 80,000 labels. Made after the
# answer is submitted and never shown to the student, so no verdict in an answer
# can name one; a label the message's text holds is drawn again, and at this
# length a GRADER_ANSWER_MAX_CHARS answer holds under 5% of them, so a redraw
# stays rare. Not a spec value.
GRADER_RUBRIC_LABEL_CHARS = 5
# † PKG-a33 (grader-guard round a33, the coordinator's ruling; spec §13 A33): a
# credited rubric item needs a quote from the answer (GraderOutput.support) whose
# words in the answer have at least this many letters and digits — or are the
# whole answer, when that is shorter ("12") — before the span check may confirm
# it (learning/answer_guard.support_span). A lone "2/2" or "r1" supports
# nothing; "is 12" and "slope" do. Not a spec value.
GRADER_SUPPORT_MIN_CHARS = 4
# † PKG-a33 (the ruling's re-measure; spec §13 A33): the answer's words behind a
# quote are the longest run of the quote's words that the answer holds, and that
# run must be at least this share of the quote's words (or of a passage the quote
# sets in quotation marks): the student's words inside the grader's own framing
# ("The student's answer says …") count, the reference answer or a paraphrase
# sharing a word or two does not (answer_guard.support_span). Not a spec value.
GRADER_SUPPORT_MIN_SHARE = 0.5
# † PKG-05 reopen (spec §3.4, §13 A33): a refusal is never a skip, and never the
# first answer an honest student loses. The route asks again; the Nth refusal of
# the same item (the tutor's check, PKG-07; the probe, PKG-08) records it as idk.
CHECK_REFUSALS_AS_IDK = 2
LEAK_NGRAM = 6
# † PKG-06 reopen (PKG-07 review round 3, C1(c); fix round 2, n2): strict mode
# folds simple inflections of a WORD answer ("mitochondria" for
# "Mitochondrion"): two alphabetic answer tokens are one lemma when they share
# a stem of at least LEAK_STEM_MIN_CHARS characters that is at least
# LEAK_STEM_MIN_SHARE of the longer word ("less"/"lesson" and "heat"/"heater"
# stay apart) (learning/leak.py `_same_lemma`). Not spec values.
LEAK_STEM_MIN_CHARS = 4
LEAK_STEM_MIN_SHARE = 0.75
# † PKG-06 reopen (PKG-07 fix round 2, N1): in served mode a leak hit inside a
# run of at least this many answer tokens the model copied verbatim from the
# text it was given (and reaching past the hit) is no leak (learning/leak.py
# `_copied_runs`).
LEAK_PROVENANCE_MIN_TOKENS = 3
# † served mode: how far before a hit (characters) answer position is read
LEAK_POSITION_WINDOW_CHARS = 60
CHECK_ITEM_FORMATS = ("free", "teachback", "mc_reason")
# W1.3 / Alvar V1 compression: formats that ask the student to regenerate from
# a core definition (not re-recognize a surface option). Segment-close
# activation prefers these (learning.policy.practice_formats).
GENERATIVE_CORE_FORMATS = ("free", "teachback")
CHECK_ITEM_DIFFICULTIES = (1, 2, 3)
# PKG-08 † — engineering choices with no validated cut-point (spec §13 A6 values).
# Difficulty shifts p_known before the §3.1 observation likelihood; LLM-generated
# items carry no calibrated parameters (research §Probe, last sentence).
PROBE_DIFFICULTY_SHIFT: dict[int, float] = {1: 0.15, 2: 0.0, 3: -0.15}
# "repeated idk" (§3.3) given a number.
NOVICE_FLOOR_IDK = 2
# Derived, so no literal repeats the spec's "difficulty 1" or the skill count.
PROBE_EASIEST_DIFFICULTY = min(CHECK_ITEM_DIFFICULTIES)
PROBE_MAX_SKILLS = PROBE_SESSION_CAP // PROBE_ITEMS_PER_SKILL_MIN
# PKG-08 † — per-user calls a minute to /probe/next and GET /plan, the two
# no-model loop routes that write state (services/request_limits sliding window).
PROBE_PLAN_READS_PER_MIN = 30
CHECK_ITEM_MIN_RUBRIC = 2
CHECK_ITEM_MIN_WRONG = 1
MISCONCEPTION_ROLLUP_MIN_USERS = 5
ZPD_RATING_EVERY_N_CHECKS = 30

# ── PKG-04: check items (spec §3.4, §3.5, §13 A6/A22/A23) ─────────────────
# CHECK_ITEM_FORMATS / _DIFFICULTIES / _MIN_RUBRIC / _MIN_WRONG are the §3.4
# rows PKG-01 defines above; this block adds the rest.
CHECK_ITEM_MAX_CHUNKS = 8  # † A6
CHECK_ITEM_MAX_CONCEPTS_PER_DOC = 10  # † A6; per upload — the backfill is uncapped
CHECK_ITEM_MAX_CONCEPTS_PER_OWNED_DOC = 5  # A172; per upload to a course the student typed (their own budget)
CHECK_ITEM_OUTPUT_RETRIES = 2  # A6; mirrors agents/note_concepts.py
CHECK_HASH_VERSION = "v1"
CHECK_ITEM_INITIAL_PER_CONCEPT = 9  # † §3.5 = len(FORMATS) x len(DIFFICULTIES)
CHECK_ITEM_CONCEPTS_PER_CALL = 3  # † §3.5
FLEX_TIMEOUT_S = 900  # §3.5; background prefill only
CHECK_ITEM_ANSWER_KINDS = ("free", "numeric")  # §3.5, A22; symbolic/exact deferred (§12)
CHECK_ITEM_STEPWISE_MIN_STEPS = 2  # † A17/A22 "≥ 2 numbered steps"; spec lacks the name
CHECK_ITEM_FLEX_RETRIES = 2  # † A23 "retries on 503/429"; spec lacks the count
CHECK_ITEM_BACKFILL_MIN_CHUNK_SCORE = 1  # † §3.5, A23 relevance floor (backfill only)
CHECK_ITEM_DRAFT_WORKERS = 2  # † upload-time drafting pool; a Flex run holds a thread for minutes
# † Z21: an uploader's drafting runs queued or running on that pool at once. One
# student's bulk upload must not queue hours of drafting ahead of everyone
# else's; a document past it is left undrafted, and draft on enable claims it.
CHECK_ITEM_DRAFT_QUEUE_PER_USER = 2
# † bounded redrafting of concepts whose drafts always fail (owner decision A38 low-severity 2)
CHECK_ITEM_REDRAFT_MAX_FAILURES = 3
# † how long a stalled concept stays skipped: past this many days since its
# last recorded failure it is drafted once more (A38 fix round, M2 expiry)
CHECK_ITEM_REDRAFT_FAILURE_TTL_DAYS = 14
# † leak.py (A38 fix round 4): how far back the option rule looks for the
# enumeration a letter continues ("A, B", "b or c") — a letter (or a masked
# "[withheld]"), markup, a separator and markup
LEAK_ENUM_LOOKBACK_CHARS = 26
# † A34 (PKG-06's reopen): the most tokens (checks.answer_tokens) a check item's
# structured final_answer may hold — the decisive core the leak check matches,
# never the whole reference, yet room for a number with its unit, an
# expression, an mc_reason option's text or a teachback claim.
CHECK_ITEM_FINAL_ANSWER_MAX_TOKENS = 20
# † A37: options per mc_reason item — A22's four (A–D). The agent writes them as
# objects; code letters them and places the correct one (checks.lettered_options).
CHECK_ITEM_MC_OPTIONS = 4
# A37 (series coordinator's ruling, 2026-09-28): a generation pass leaves every
# concept it drafted with at least this many stored mc_reason items, or tops it
# up (services/check_item_service.py; agents/check_items_topup.py).
CHECK_ITEM_MC_MIN_PER_CONCEPT = 2
# † focused mc_reason-only top-up calls per concept per pass, each for exactly
# the missing count; a concept still below is left to the next run or backfill.
CHECK_ITEM_MC_TOPUP_CALLS = 1
# † spec §13 A128: how long an upload's `documents.check_items_status =
# 'pending'` still means "practice questions are being prepared". A drafting
# run takes minutes; one older than this was most likely dropped (a deploy
# drops the queued drafting, A41 (4); a crash leaves the mark behind), and
# promising it to the student would no longer be honest.
CHECK_ITEM_DRAFT_PENDING_TTL_S = 2 * 3600

# ── PKG-06: ZPD policy layer (spec §3.2 / §3.3 / §3.5, §13 A15/A17/A18) ────
# FSRS grade indices (§3.2 rating map). They equal learning.fsrs.Rating
# AGAIN/HARD/GOOD/EASY, which this module cannot import (fsrs imports params);
# tests/test_learning_zpd_policy.py pins the equality. Read by
# policy.evidence_for_rung.
FSRS_RATING_AGAIN = 1
FSRS_RATING_HARD = 2
FSRS_RATING_GOOD = 3
FSRS_RATING_EASY = 4  # never emitted in v1 (§3.2)
# §3.3 band control: "unassisted_next > 0.90 for 2 windows" (the lower edge
# "< 0.65" is PRACTICE_TARGET_LO above).
BAND_CONTROL_HI = 0.90
BAND_CONTROL_STOP_WINDOWS = 2
# † spec §13 A122 (the band controller wired into the check-feedback path):
# §3.3 "item difficulty +1 step" (HARDER) and "difficulty down freely"
# (EASIER_CHECK_PREREQS) move the concept's next item this many
# CHECK_ITEM_DIFFICULTIES levels from the graded item's, clamped to the bank.
# Down is "free" in that no minimum window gates it (HARDER alone needs
# BAND_CONTROL_HARDER_MIN_ATTEMPTS), so consecutive low verdicts walk it down.
BAND_CONTROL_DIFFICULTY_STEP = 1
# spec §13 A122: §3.3 band control's "ceiling −1 rung" (HARDER) and "ceiling +1
# rung" (EASIER_CHECK_PREREQS) — the band's ceiling moves this many rungs,
# clamped to the ladder; no gate moves with it (policy.ceiling_with_reason).
BAND_CONTROL_CEILING_STEP = 1
# † spec §13 A122: §3.3 STOP_PRACTICE's "belief stable" — the concept's newest
# graded opportunity moved p_known by less than this. The spec's one named
# stability threshold (PROBE_STOP_DELTA: "the last two posteriors move less
# than this"), so the probe and band control read stability alike.
BAND_CONTROL_STABLE_DELTA = PROBE_STOP_DELTA
# §3.3 ceiling: profic "H3 after 2 failed genuine attempts"; develop "H6 after ≥ 2".
CEILING_PROFIC_ESCALATE_FAILS = 2
# † A110 (c): a profic belief needs this many strong unassisted observations
# before the profic ceiling (H1) applies; below it the develop row does.
CEILING_PROFIC_CONFIRM_MIN_STRONG = 1
CEILING_DEVELOP_H6_FAILS = 2
# §3.3 wheelspin, clause 2: "opps ≥ 6 AND unassisted_next < 0.50".
WHEELSPIN_OPPS_EARLY = 6
WHEELSPIN_UNASSISTED_MAX = 0.50
# §3.5 loop tutor context policy (A17/A18) and LOOP_MODEL_TIER (A15).
LOOP_RAG_K_TEACH = 5  # teach-phase RAG k (unchanged from legacy)
LOOP_RAG_K_TEACH_SOFT = 3  # † teach RAG k at the soft (and hard) budget level
LOOP_SOURCE_CHUNKS_MAX = 2  # † the item's own source chunks for hint/feedback turns and H2
LOOP_TIER_DEEP_MIN_FAILS = 2  # LOOP_MODEL_TIER: "≥ 2 failed genuine attempts" → deep
# §6 zpd.* payloads carry ids, counts, enums and bools only (PKG-06 Behaviour
# 10): no payload string is longer than a sha256 question_hash (64 hex chars).
EVENT_PAYLOAD_STR_MAX = 64


def gate_seconds(name: str, scale: float = 1.0) -> float:
    """A `GATE_*` seconds constant times `scale` (spec §13 A5).

    A5 scales every gate by `config.LEARNING_GATE_TIME_SCALE` (default 1.0; the
    E2E lane sets 0.01). This module is stdlib-only and must not import config,
    so the factor is an argument: `learning.gates` threads it from its callers'
    `time_scale=`, and the route layer reads the config value (HANDOFF-06)."""
    value = globals().get(name) if name.startswith("GATE_") else None
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise ValueError(f"gate_seconds: {name!r} is not a GATE_* seconds constant")
    if not (math.isfinite(scale) and scale > 0):
        raise ValueError(f"gate_seconds: scale must be finite and > 0, got {scale!r}")
    return float(value) * scale


# ------------------------------------------------------ §3.1 validity check
def validate_channels(channels: Mapping[str, Mapping[str, float | bool]], t: float) -> None:
    """Raise ValueError unless every channel satisfies spec §3.1 validity.

    G + S < 1 (else the update inverts and correct answers lower belief),
    G <= BKT_G_MAX, S <= BKT_S_MAX, and 0 < t < 1 - S/(1-G) (van de Sande 2013).
    """
    if not 0.0 < t:
        raise ValueError(f"BKT_T must be > 0, got {t}")
    for name, row in channels.items():
        g = float(row["G"])
        s = float(row["S"])
        if not (0.0 < g and 0.0 < s):
            raise ValueError(f"channel {name}: G and S must be > 0, got G={g} S={s}")
        if g + s >= 1.0:
            raise ValueError(f"channel {name}: G + S = {g + s} must be < 1")
        if g > BKT_G_MAX:
            raise ValueError(f"channel {name}: G {g} exceeds BKT_G_MAX {BKT_G_MAX}")
        if s > BKT_S_MAX:
            raise ValueError(f"channel {name}: S {s} exceeds BKT_S_MAX {BKT_S_MAX}")
        t_max = 1.0 - s / (1.0 - g)
        if not t < t_max:
            raise ValueError(f"channel {name}: BKT_T {t} must be < 1 - S/(1-G) = {t_max:.4f}")


validate_channels(CHANNELS, BKT_T)


# PKG-06b (spec §3.5, §13 A20): per-session loop request caps. The counters live in
# sessions.loop_state as ints tutor_requests / deep_requests (PKG-07 maintains them).
LOOP_SESSION_MAX_TUTOR_REQUESTS = 40  # † reaching it = hard (an optimized 10-turn session uses ≈ 7)
LOOP_SESSION_MAX_DEEP_REQUESTS = 6  # † develop/profic: reaching it = soft (deep → standard)
# † novice: reaching it turns novice deep turns into standard (a trailing comment would wrap the name)
LOOP_SESSION_MAX_DEEP_REQUESTS_NOVICE = 12

# ── Loop tutor tiers (PKG-07; spec §3.5, A15/A18) ──────────────────────────
# † deep slot thinking cap; 2.5 Pro cannot go below 128 — never send 0
LOOP_PRO_THINKING_BUDGET = 1024
LOOP_FLASH_THINKING_BUDGET = 0  # standard slot
# † per-run max_tokens = the slot's thinking budget + this (Gemini's max_output_tokens includes thinking)
LOOP_MAX_VISIBLE_TOKENS = 400
# ── Structured loop turn (PKG-07 unblock; learning/turn_shape.py) ──────────
# † sentences allowed in the key_idea field; key idea + body + question stay
# within STEP_MAX_SENTENCES, so the body gets what is left after this and
# STEP_QUESTIONS_PER_TURN
TURN_KEY_IDEA_MAX_SENTENCES = 1
# † body sentence limit by (model) ceiling rung: H0–H1 confirm/pump in one
# sentence, H2–H3 pointer/leading step in two; a rung not listed (H4+) gets
# the remainder, STEP_MAX_SENTENCES − key idea − question
TURN_BODY_MAX_SENTENCES_BY_RUNG = {0: 1, 1: 1, 2: 2, 3: 2}
# † highest rung model text may write before the answer is released: H5
# (H6, the full solution, only once released). Math is LaTeX on every rung
# since spec §13 A174; A38 06(r)'s plain-text rule below H6 is superseded.
TURN_MODEL_CEILING_UNRELEASED = 5
# † first rung at which model text may carry an example of its own — H4, the
# isomorph worked example (spec §3.3); below it turn_shape.validate_turn retries
# a math expression the model's inputs never wrote (review round 3)
TURN_OWN_EXAMPLE_MIN_RUNG = 4
# Spec §13 A121: first rung at which a teach or hint turn brings new content —
# H2, the concept pointer (ladder.RUNG_INTENT: H0 "No new information", H1 "No
# content") — so the first that carries the "Key idea:" label. Not a tunable:
# it is the ladder's own definition (turn_shape.labels_new_content).
TURN_NEW_CONTENT_MIN_RUNG = 2
# † per-field character caps (LoopTurnOut max_length); together under
# LOOP_MAX_VISIBLE_TOKENS at ~4 characters per token (1340 chars ≈ 335 tokens)
TURN_KEY_IDEA_MAX_CHARS = 200
TURN_BODY_MAX_CHARS = 900
TURN_QUESTION_MAX_CHARS = 240
# ── Item activation and the current concept (PKG-07; spec §3.4, §9, A27) ───
# † served teach turns on the current concept before its next check item is activated
LOOP_TEACH_TURNS_BEFORE_CHECK = 2
# † graded in-session checks per plan concept before the cursor advances
LOOP_CHECKS_PER_CONCEPT = 2
# † target difficulty of an activated check item; select_item falls back to the nearest
LOOP_CHECK_DIFFICULTY_BY_BAND = {"novice": 1, "develop": 2, "profic": 3}
# † Owner decision A38 06(q): update_loop_state's compare-and-set retries after
# the first conflict on sessions.loop_state_rev; exhausted -> LoopStateConflict.
LOOP_STATE_CAS_RETRIES = 3
# † PKG-07 review round 3 (C2): /check/answer grades under a per-item claim in
# loop_state (steps[qh].grading_claim); a claim is never re-taken, so an item
# left claimed (a crash mid-grade, a conflict after the flush) is never graded
# twice. Once its claim is older than this, /check/next treats the item as
# closed and activates the next one (longer than any grader call).
LOOP_GRADING_CLAIM_STALE_S = 120
# ── PKG-09 close + brief (spec §3.4, §3.5, §4, §9, §13 A19/A25) ────────────
CLOSE_PHASES = ("probe", "plan", "teach", "check", "feedback", "close")  # spec §4 CHECK / §9
# † engineering choice, no validated cut-point (PKG-09): one close (summary +
# plan) fits in half a LEARNER_BRIEF_MAX_CHARS brief, so the newest close
# always renders; older closes are cut by the brief's hard bound
CLOSE_SUMMARY_MAX_CHARS = 500
CLOSE_SELF_EVAL_MAX_CHARS = 200  # † engineering choice, no validated cut-point (PKG-09)
CLOSE_IF_THEN_MAX_CHARS = 200  # † engineering choice, no validated cut-point (PKG-09)
# † engineering choice, no validated cut-point (PKG-09): per-turn cap in the close draft
CLOSE_TRANSCRIPT_TURN_MAX_CHARS = 400
# † engineering choice, no validated cut-point (PKG-09): spec §3.5 / §13 A19 —
# the loop history keeps n messages when n < 10, else 10 + (n mod 10) (10–19),
# so the window start moves in blocks and consecutive turns share their prefix
LOOP_HISTORY_TRIM_BLOCK = 10

# ── PKG-12 review surfaces (spec §3.2; † = engineering choice, see HANDOFF-12) ──
REVIEW_SECONDS_PER_FLASHCARD = 15  # † budget cost of one self-rated card
REVIEW_DIFFICULTY_BY_BAND = {"novice": 1, "develop": 2, "profic": 3}  # †
REVIEW_FORMAT_BY_BAND = {"novice": "mc_reason", "develop": "mc_reason", "profic": "free"}  # †
# † engineering choice, no validated cut-point (PKG-09 fix round): the close
# model run's wall-clock bound (flash-lite, one structured request + one retry);
# a timed-out run is the unavailable agent — the deterministic close is stored
CLOSE_RUN_TIMEOUT_S = 20
# † engineering choice (PKG-09 fix round, review M1): a failed learner-brief
# build is retried after this many seconds, not on every loop turn
LEARNER_BRIEF_RETRY_AFTER_S = 300
# † engineering choice (PKG-09 fix round 2): the weakest-nodes fallback of a
# brief built on a loop turn reads this many lowest-mastery course nodes and
# keeps the first LEARNER_BRIEF_TOP_STATES that map to a course concept
LEARNER_BRIEF_CANDIDATE_NODES = 50

# ── PKG-14 evaluation ladder (spec §3.3, §10; † = not in spec §3, HANDOFF-14) ──
# † ZPD report LOG block ("last k=5 opportunities", the in_zone flag): the
# nightly derive_zpd_metrics.py reads these; no validated cut-point.
HTC_K_WINDOW = 5  # †
ZPD_IN_ZONE_MIN_GAP = 0.25  # †
ZPD_IN_ZONE_MIN_ASSISTED = 0.6  # †
ZPD_IN_ZONE_MAX_UNASSISTED = 0.85  # †
# † weeks of the admin KPI htc_k trend and the metrics script's report window (A6)
KPI_TREND_WEEKS = 4
# † reliability bins of the admin KPI's BKT calibration report (learning/calibration.py):
# five equal-width bins over predicted P(correct); a reporting choice, not a finding
CALIBRATION_BINS = 5
# spec §10 gates (not KPIs): 0 solution reveals, ≥ 95% ceiling compliance
GATE_LEAKS_MAX = 0
GATE_CEILING_COMPLIANCE_MIN = 0.95
# † spec §13 A109: the third §10 gate, ≤ 5% earnest-revise. The 5% is §10's; what
# counts as earnest-blocked (a /hint denied by the ceiling or the H6 gate on a
# step with a genuine attempt) is Sapling's operationalisation, not the paper's.
GATE_EARNEST_REVISE_MAX = 0.05
# † rung 3 is tool-removed and delayed, at FIXED follow-up windows (spec §13 A112;
# docs/research/learning-loop/2026-11-07-direction-audit.md rec. 2, and the
# 2026-10-18 foundation audit: "a study needs fixed follow-up windows"). Window w
# opens w days after the concept's FIRST graded evidence — the earliest
# node_mastery_events evidence row, which practice can never move (the journal
# is append-only) — and runs until the next window opens; the last stays open.
# Each window is posed at most once per (student, concept, window); a window the
# student was away for is skipped, never posed late under its label. 7 = the
# ≥ 1-week delay A110 (b) adopted (Roediger & Karpicke 2006 test vs restudy at
# 1 week; Oreopoulos et al. 2026 NBER w35621 one-week delayed test); 28 = the
# audit's 4-week follow-up. Strictly increasing. Unvalidated choices.
POSTTEST_WINDOWS_DAYS = (7, 28)  # †
# † A112: practice no longer postpones a window (A110 (b)'s "a review restarts
# the clock" is gone), so a pose may follow recent practice. Every pose records
# the days since the concept's last evidence; the learning-gain report's
# "delayed" stratum keeps the outcomes whose concept had no evidence for at
# least this long before the pose (A110 (b)'s 1-week rule, now a stratum).
POSTTEST_DELAYED_MIN_DAYS = 7  # †
POSTTEST_MAX_ITEMS = 10  # † engineering cap (A6)
# † PKG-14 (spec §13 A89, owner): an unanswered post-test pose is void after this
# long — it may be re-posed, and a late answer to it is refused (409)
POSTTEST_POSE_TTL_HOURS = 24

# ── Delayed-retention outcomes (spec §13 A126) ───────────────────────────────
# † the LAST window closes this many days after the concept's anchor (twice its
# delay): no pose opens at or after it, so a "28-day" outcome is never answered
# at day 200. A pose opened before the close keeps its TTL (A89), as a pose open
# across any window boundary does (A112), so the latest answer is the close
# plus POSTTEST_POSE_TTL_HOURS; a pose never answered by then is expired.
POSTTEST_LAST_WINDOW_CLOSE_DAYS = 2 * POSTTEST_WINDOWS_DAYS[-1]  # † = 56
# Why a due window has no pose (posttest_skips.reason; the migration's CHECK
# list reads the same values): `no_items` — the concept has no servable item
# (none drafted, every one held (A124), retired (A113) or without a final
# answer (A34)); `exhausted` — every servable item is seen or revealed (A23);
# `reported` — what is left is only what the student reported (A113).
POSTTEST_SKIP_REASONS = ("no_items", "exhausted", "reported")
# How the posed item relates to the student's pretest — the concept's FIRST
# graded item, the A112 anchor (posttest_poses.item_match): same format and
# difficulty, same difficulty only, same format only, neither, or no pretest
# item to compare (the anchor has no check item in the concept's bank).
POSTTEST_ITEM_MATCHES = ("exact", "difficulty", "format", "none", "no_pretest")
# Where the posed item came from (posttest_poses.item_source): one of the
# concept's protected reserves, or a fresh unprotected item (a fallback).
POSTTEST_ITEM_SOURCES = ("reserve", "fallback")
# Spec §13 A130 (flag `probe_matched_pretest`): the POSTTEST_ITEM_MATCHES levels
# at which a non-reserve item is a PARALLEL pretest form of a concept's post-test
# reserves (checks.pretest_form) — the same format and difficulty, else the same
# difficulty in another format (A126's second level: the cognitive demand
# matched). The drafter's bank holds one item per format × difficulty and the
# reserves take theirs, so an exact form exists only where a cell holds a
# duplicate; a format-only or no match is no parallel form at all.
PRETEST_FORM_MATCHES = ("exact", "difficulty")
# † the formats the reserves are drawn in, at the reserve difficulty
# (CHECK_ITEM_DIFFICULTIES[1]), in order: the two strong channels first (spec
# §3.1: free_response and mc_reasoned), selected-response second — the audit's
# "selected-response or human-scored" outcome — and teachback (a weak channel) last.
POSTTEST_RESERVE_FORMATS = ("free", "mc_reason", "teachback")
# † a concept takes its SECOND reserve only when at least this many servable
# items are left for practice after both: the probe's minimum per skill plus its
# own practice reserve (the floor the seeded loop concepts are pinned to). A
# smaller bank keeps its one reserve, as before A126.
POSTTEST_RESERVE_MIN_LEFT = PROBE_ITEMS_PER_SKILL_MIN + 1
# † page-hidden periods a retention answer may report (the client counts
# visibilitychange → hidden while the item was on screen; untrusted, clamped,
# never read by grading)
POSTTEST_HIDDEN_COUNT_MAX = 1000
# † the learning-gain report's uncertainty: a student-cluster bootstrap (a
# student's pairs are resampled together — they are not independent), the
# percentile interval at this level, this many resamples, seeded by
# LEARNING_GAIN_BOOTSTRAP_SEED and the window, so a report is reproducible
LEARNING_GAIN_CI_LEVEL = 0.95
LEARNING_GAIN_BOOTSTRAP_RESAMPLES = 2000  # †
LEARNING_GAIN_BOOTSTRAP_SEED = "sapling-learning-gain-v1"
# † spec §3.5's target: the routed tutor plan ≈ $0.36 per student-month (a
# no-cache estimate that prices the tutor tiers only). The cost-per-gain report
# (learning/cost_per_gain.py, A137) sets the measured loop spend against it.
LOOP_COST_TARGET_USD_PER_STUDENT_MONTH = 0.36
# † days from the anchor to the answer, binned for the report: [7, 14), [14,
# 28), [28, 42), [42, ∞) — the actual delay, not the window's label
POSTTEST_DELAY_BIN_EDGES_DAYS = (7, 14, 28, 42)
# † the student's "retention check due" read (GET /posttest/due) is cached per
# process this long; the post-test routes clear the student's entry
POSTTEST_DUE_CACHE_S = 300
# † the first A/B candidate (A6): variant B's independent-time gate for the
# develop/profic bands (novice keeps GATE_INDEPENDENT_MIN_S_NOVICE for both)
GATE_INDEPENDENT_MIN_S_VARIANT_B = 90
# † owner decision 2026-09-29 (PKG-14, spec §13 A85): a reasoned claim in the
# teach phase that passes the genuine-attempt rule raises THAT turn's ceiling by
# this many rungs (the ladder's one rung after an attempt), capped per band
TEACH_ATTEMPT_CEILING_RAISE = 1
# † owner decision 2026-10-01 (PKG-14 A7): a proficient student's reasoned claim
# raises TWO rungs (H1 → H3, the same H3 the shown-work floor gives) — both tier
# slots answer a confident wrong claim with a next-step hint, and two prompt
# rounds at H2 did not change that; develop/novice keep the one-rung raise
TEACH_ATTEMPT_CEILING_RAISE_PROFIC = 2
# PKG-14 (spec §13 A85): a failed or paused turn's teach independent-time
# anchor is durable in materialised sessions.loop_state (turn_activity and
# turn_failed_at, learning/turn_activity.py), so every worker reads it (#117).
# The per-process anchor cache, bounded by LOOP_FAILED_ANCHORS_MAX, is gone.
# Bounded snapshot/version retries for the tagged evidence transaction. A lost
# acknowledgment retries its identical operation before any snapshot rebuild.
EVIDENCE_TRANSACTION_RETRIES = 3
# † PKG-14 review fix round (owner decision 1, spec §13 A93): the served-text scan
# set is every item POSED to the student and not yet graded, newest first, at most
# this many; an older ungraded item (beyond the window) is covered by an
# 'unscanned' marker at the window's edge, so it grades as assisted (fail closed)
LOOP_SCAN_POSED_MAX = 200
# † A93 (M3) as amended by spec §13 A101 (PKG-14 final fix round): a streamed
# turn is scanned as it is relayed — EVERY relayed delta, before the next one
# goes out (the 80-char cadence it replaced left an answer completed inside the
# window unscanned until the next scan). Each scan reads only the new suffix plus
# an overlap reaching back over the longest answer form among the scan set's
# items (twice its non-space length), LEAK_POSITION_WINDOW_CHARS (the
# answer-position look-back) and this many more non-space characters (option
# keyword contexts, number-word phrases), snapped back to the sentence start
LOOP_SCAN_CONTEXT_CHARS = 96
# † spec §13 A125 (the integrity guard of AI surfaces OUTSIDE the loop,
# services/integrity_guard.py): a text the student hands such a surface QUOTES
# one of their posed-and-ungraded items when at least this share of the item's
# stem tokens lie in runs of LEAK_PROVENANCE_MIN_TOKENS consecutive stem tokens
# the text holds up to inflection (learning/stem_match.py). A pasted stem covers
# all of it, one edited word costs one token; a shared boilerplate opening
# ("Which of the following best describes the …") stays under it.
INTEGRITY_STEM_MIN_SHARE = 0.6
# † A125: the help a quoted (or withheld) open item is recorded at — the
# student took it to an AI outside the loop, which may hand them its answer, so
# a later grade carries no unassisted credit (A93's floor: the rung of a served
# reveal, as services/quiz_ask.QUIZ_ASK_HELP_RUNG)
INTEGRITY_HELP_RUNG = RUNG_NO_CREDIT_MIN

# ── Check-item quality guards (spec §13 A113; GitHub #695; the 2026-11-07 ──
# direction audit, "Item quality": peer-sourced keys no instructor reviews)
# A student's "Report this question": the reasons, enums only (no free text is
# ever stored), and the surfaces a report comes from. The migration's CHECK
# lists and the route's body model read the same values (pinned by
# tests/test_learning_item_quality.py).
ITEM_REPORT_REASONS = ("wrong_answer", "unclear", "not_from_my_course")
ITEM_REPORT_SURFACES = ("loop", "review")
# † distinct students whose reports QUARANTINE an item course-wide (#695
# suggests 2; spec §13 A123 turned the retire into a quarantine). One report
# only stops serving the item to its reporter; a second, independent reporter
# withholds it from the whole course until staff decide — approve restores it,
# retire deletes it and voids its evidence. Reports never delete anything, so
# two colluding students cannot remove a question. The database counts
# (`check_item_report_quarantine`, under a per-item lock), so two reports
# arriving together quarantine it exactly once. Reports newer than an admin's
# approval count afresh.
ITEM_REPORT_QUARANTINE_MIN_REPORTERS = 2
# † item-flaw linter (learning/item_lint.py): the correct option is "uniquely the
# longest" when it is longer than every distractor by at least this fraction of
# the longest distractor (characters, whitespace runs collapsed). LLM-written
# MCQs make the key the longest option far more often than 1 in 4 (the eval's
# McCorrectNotLongestEvaluator records 0.5); the margin keeps near-ties out.
ITEM_LINT_LONGEST_MARGIN = 0.25
# † the correct option repeats at least this many more distinct stem content
# words than the distractor that repeats the most ("clang association", one of
# the item-writing cues a test-wise student uses without knowing the content)
ITEM_LINT_STEM_OVERLAP_MARGIN = 2

# ── Empirical item statistics (spec §13 A131; learning/item_stats.py) ──────
# Classical item analysis over students' first unassisted attempts, shown to
# staff in the review queue. It flags; it never writes lint_flags or a hold.
# † the fewest students behind a statistic before it may flag an item — the
# p-value's n for too_easy / too_hard, the item–rest correlation's n for the
# discrimination flags. At 30 a p-value near 0.9 or 0.1 carries a Wilson 95%
# interval of about ±0.11 (the arithmetic behind ITEM_AUDIT_SAMPLE_DEFAULT)
# and a correlation near 0 a standard error of about 1/√30 ≈ 0.18: enough to
# point staff at an item, not to judge it — staff decide.
ITEM_STATS_MIN_N = 30
# † conventional classical-test-theory cut-points, not validated for this
# loop: an item more than 90% of students get right on their first unaided
# try says little about who has learned the concept; under 20% it is beyond
# the material or its key is wrong; an item–rest correlation under 0.20
# separates students poorly (the bottom of Ebel's discrimination bands), and
# a negative one favours the students who do worse on the concept's other
# items — the classic sign of a miskeyed or misleading item.
ITEM_STATS_EASY_P = 0.90
ITEM_STATS_HARD_P = 0.20
ITEM_STATS_LOW_DISCRIMINATION = 0.20
# Trov #174 (F2): `suspect_key` — the blind key solve confirms a key agrees
# with its passages, not that the passages are right, so a wrong key can be
# stored verified and graded against every student. Its trace in the numbers:
# few students get it right, with confidence (the Wilson 95% interval's UPPER
# bound under ITEM_STATS_HARD_P), and the item is not shown to separate
# stronger from weaker students (no item–rest correlation of at least
# ITEM_STATS_LOW_DISCRIMINATION from ITEM_STATS_MIN_N students). A warning for
# staff in the review queue: it never holds the item.
# The flags, in the order they are listed (the admin page labels each).
ITEM_STATS_FLAGS = (
    "too_easy", "too_hard", "low_discrimination", "negative_discrimination", "suspect_key",
)

# ── Check-item alignment (spec §13 A119) ────────────────────────────────────
# † items per check_items_verify call (agents/check_items_verify.py): one
# drafting call returns at most CHECK_ITEM_CONCEPTS_PER_CALL x
# CHECK_ITEM_INITIAL_PER_CONCEPT drafts, so one verify call covers a whole
# drafting call; a longer list (a model that over-returns, the backfill's
# stored items) is verified in calls of this many.
CHECK_ITEM_VERIFY_MAX_ITEMS = CHECK_ITEM_CONCEPTS_PER_CALL * CHECK_ITEM_INITIAL_PER_CONCEPT

# ── Check-item key verification (spec §13 A124) ────────────────────────────
# † items per check_items_solve call (agents/check_items_solve.py) and per
# key-match call (agents/check_items_key_match.py): the A119 bound, so one
# solve call covers a whole drafting call's valid drafts; a longer list (the
# backfill's stored items) is solved in calls of this many.
CHECK_ITEM_SOLVE_MAX_ITEMS = CHECK_ITEM_VERIFY_MAX_ITEMS
# The human audit verdicts on a stored item's key (check_item_audits.verdict;
# the migration's CHECK list and the admin route's body model read these).
ITEM_AUDIT_VERDICTS = ("correct", "wrong", "ambiguous")
# † items an audit sample draws by default, and the most one draw may ask for
# (scripts/audit_check_item_keys.py, GET /api/admin/check-items/audit/sample):
# 30 audited keys put a Wilson 95% interval's half-width near 0.11 at a 10%
# error rate; the cap bounds one request's decrypts.
ITEM_AUDIT_SAMPLE_DEFAULT = 30
ITEM_AUDIT_SAMPLE_MAX = 200
# The two-sided 95% standard-normal quantile of the audit's Wilson interval.
WILSON_Z_95 = 1.959963984540054

# ── Help abuse and the strict genuine-attempt gate (spec §13 A133, A134) ────
# † the bottom of the hint ladder (A133): an item whose help reached this rung
# or above BOTTOMED OUT — H5, the completion problem (the solution with only
# its last steps blanked), or H6, the full solution. In the help-seeking
# literature the bottom-out hint is the one that hands over the step's answer
# (Aleven et al. 2016: a high bottom-out rate goes with poorer learning); H5
# leaves the student at most the last steps. A novice on the worked-example
# path reaches H5 by design (A122), so that band's rate is read with its
# attempt signals, never on its own.
HELP_BOTTOM_OUT_RUNG = 5
# † A134: the most token digests one step keeps for the strict gate's novelty
# check (the union over its counted attempts; at most one attempt counts per
# rung anchor, so a step has at most seven). Past the cap a later attempt is
# compared with what is kept, so the check errs toward counting it (the time
# rule still binds) — never toward withholding help it cannot judge.
HELP_NOVELTY_DIGESTS_MAX = 256

# ── Teach-phase prompts: the segment prequestion and self-explanation (spec §13 A138, A139) ──
# Spec §13 A138 (flag `segment_prequestion`): the formats a segment's ungraded
# prequestion may be drawn from, in preference order. † A closed choice first:
# a guess among options is the quickest honest prediction and the form most
# prequestion studies used (Pan & Carpenter 2023 review multiple-choice and
# short-answer prequestions alike; a choice lowers the cost of a guess, so
# "no idea" is rarer); then a free item with a structured final answer. Never
# `teachback`: it asks the student to explain the concept — before teaching that
# is no prediction, and its "answer" is the whole explanation the one
# resolving turn would have to deliver.
PREQUESTION_FORMATS = ("mc_reason", "free")
# † the difficulties a prequestion may have, easiest first: its answer must rest
# on one idea the next teach turn can explain within STEP_MAX_SENTENCES (the
# answer must follow promptly, Pan & Carpenter 2023); a difficulty-3 item needs
# a multi-step solution one turn cannot carry.
PREQUESTION_DIFFICULTIES = (1, 2)
# † A138: the prequestion never takes an item the segment's checks need. It is
# drawn only when the concept keeps at least this many fresh, servable,
# non-reserve items for its graded checks beside it — graded checks are the
# only evidence (spec §1); a learning activity must not starve them.
PREQUESTION_MIN_CHECKS_LEFT = LOOP_CHECKS_PER_CONCEPT
# Why a segment opens without a prequestion (loop_state + learn.prequestion's
# `reason`): no eligible item; taking one would leave its checks short; a due
# review (retrieval of learned material, not new material); a concept the
# learner model already puts in the proficient band; a session in §3.3's exam
# mode (its H1 cap forbids the released answer the explanation shows).
PREQUESTION_SKIP_REASONS = ("no_item", "pool_for_checks", "review", "proficient", "exam_mode")
# Spec §13 A139 (flag `self_explanation_prompts`): the junctures, decided in
# code — after an H4 worked example, after a released solution (an H5
# completion problem, an H6 worked answer, or feedback that released the
# answer), and after the first correct unassisted answer on a concept.
SELF_EXPLAIN_JUNCTURES = ("worked_example", "released_solution", "first_correct")
# † prompts per concept per session. Bisra et al. 2018 (g = 0.55; interrogative
# 0.56) and the studies behind it prompt at key junctures, not at every step,
# and VanLehn 2011 found interaction finer than the step adds little; one per
# concept keeps the prompt where it carries the most — the first juncture the
# concept reaches (most often its worked example) — and keeps a two-check
# segment from asking "why" after every item.
SELF_EXPLAIN_MAX_PER_CONCEPT = 1
# ── Varied practice: surface-varied isomorphs (spec §13 A140) ───────────────
# The closed enum of a check item's surface representation: how its question
# presents the idea — stated in words, in formulas or code, with numbers to
# work, as a diagram/graph/table described in words, or as a concrete
# real-world situation (Lesh's translation model of representations). The
# varied drafter's schema enum and the check_items CHECK list read it.
SURFACE_REPRESENTATIONS = ("verbal", "symbolic", "numeric", "visual", "applied")
# † the most words a surface context label keeps (clipped locally, never an
# output retry): a label names the item's scenario, it never describes it.
SURFACE_CONTEXT_MAX_WORDS = 4
# How familiar a picker counts an item's surface (learning/surface.py): one
# point per surface component — representation, context — the student has
# already met on the concept, 0..2. An item with no descriptor (every item
# drafted before A140) is the middle: neither known new nor known repeated.
SURFACE_FAMILIARITY_UNKNOWN = 1
# A114 × A140: the difficulty of a recall-or-definition check item (the
# drafter's own rubric: "1 = recall or definition"). With varied_isomorphs on,
# the review interleave neither pulls such an item forward nor pairs from it:
# interleaving helps when confusable categories are discriminated and favours
# blocking for word-like material (Brunmair & Richter 2019: words g = -0.39).
INTERLEAVE_DEFINITIONAL_DIFFICULTY = CHECK_ITEM_DIFFICULTIES[0]

# ── Varied practice: multi-concept items (spec §13 A141) ────────────────────
# A multi-concept item combines its APEX concept with one or two of the apex's
# direct prerequisites (graph_edges `prerequisite`, EDGE_PREREQ_SOURCE_IS_PREREQ).
MULTI_CONCEPT_MIN_COMPONENTS = 2
MULTI_CONCEPT_MAX_COMPONENTS = 3
# Drafted at the top difficulty (transfer or analysis in a new situation), one
# item per format: what a concept whose single-concept difficulty dial is at
# its top is served next.
MULTI_CONCEPT_DIFFICULTY = CHECK_ITEM_DIFFICULTIES[-1]
MULTI_CONCEPT_ITEMS_PER_COMBO = len(CHECK_ITEM_FORMATS)
# † combinations drafted per apex (its prerequisite pairs, then one triple) and
# per uploaded document, and combinations per drafting call (3 x 3 items, well
# inside one alignment and one key-check call).
MULTI_CONCEPT_COMBOS_PER_APEX = 3
MULTI_CONCEPT_COMBOS_PER_DOC = 6
MULTI_CONCEPT_COMBOS_PER_CALL = 3
# The serving gate: every component at least proficient — decayed p_known at
# BKT_PROFICIENT (the planner's own prerequisite-readiness cut) with at least
# this many strong-channel unassisted observations behind it (A110 (c): a
# profic belief with none is unconfirmed).
MULTI_CONCEPT_GATE_P = BKT_PROFICIENT
MULTI_CONCEPT_GATE_MIN_STRONG = 1
# † multi-concept items posed per concept per session: the ideas-combined dial
# moves one step a session, and the concept's other checks stay single-concept.
MULTI_CONCEPT_PER_CONCEPT_SESSION = 1

# ── The quiz in the learning system (spec §13 A143–A147) ────────────────────
# A144: the quiz's three difficulty names, easiest first. A difficulty the
# learner model chooses is the loop's: the band's LOOP_CHECK_DIFFICULTY_BY_BAND
# level (1-3) names the quiz difficulty at that position, so the quiz targets
# the level an in-session check would. Equal to services/quiz/config.py's
# CONCRETE_DIFFICULTIES (pinned by test).
QUIZ_DIFFICULTY_NAMES = ("easy", "medium", "hard")
# † A144: the misconception keys one planned quiz names to the writing model —
# the student's open keys on the concept first, then the concept's vetted bank
# keys. Enough to give a ten-question quiz's multiple-choice items a target
# each and leave keys to tag the other distractors with; bounds the prompt.
QUIZ_MISCONCEPTION_KEYS_MAX = 8
# † A143: the most concepts the quiz plan returns PER COURSE (rank_concepts
# caps each course separately; states with no course share one bucket), so an
# all-courses plan can return this many times the number of courses. The quiz
# home shows three and queues QUEUE_MAX (frontend lib/quiz/session.ts); this
# only bounds the response.
QUIZ_PLAN_MAX_CONCEPTS = 50
# † A147: the smallest skill-meter change the quiz results list. The meter is
# shown in whole percent, so a change under half a point reads unchanged.
QUIZ_RESULTS_MIN_CHANGE = 0.005
