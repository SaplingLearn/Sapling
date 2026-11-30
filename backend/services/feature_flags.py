"""Feature flags (#620, ADR 0029): declared in code, configured in the DB.

A flag is a registry entry here (key, variants, description, client_visible).
Its CONFIGURATION — default, percentage rollout, user/role rules — lives in
`feature_flags` / `feature_flag_targets` and is edited from /admin.

Resolution, first match wins (see `explain`): env override → fail-closed →
user rule → role rule (highest roles.display_priority, then lowest role id)
→ percentage rollout (stable sha256 bucket) → default. Anything unreadable or
invalid resolves to variants[0] ("off"). Reads come from a per-process
snapshot (30 s, `FEATURE_FLAGS_SNAPSHOT_TTL_S`); admin writes call
`clear_feature_flags_cache()` (#98), which clears only THIS process. Other
replicas see the write through `feature_flags_version` (#117): a trigger bumps
it on every flag write, and a process serving flag reads re-reads it at most
every `FEATURE_FLAGS_VERSION_CHECK_S` (5 s) and drops its snapshot when it
moved. Convergence across replicas is therefore ~5 s while requests flow (and
never worse than the snapshot TTL: a missing version table leaves exactly the
TTL behaviour; a version read that finds the store unreachable marks it
unreadable like a failed snapshot read, so an outage costs one bounded read
per window). The check only validates a WARM snapshot: a reload files the new
snapshot under the version already known (older or equal, so at worst one
extra reload), and reads the row only when none is known yet. It is off when
either interval is 0. A user's roles are cached 60 s
(`FEATURE_FLAGS_ROLES_TTL_S`). Both TTLs are read at call time; 0 means
"always read fresh" (the E2E stack exports 0 so a per-test DB reset is seen
immediately).
"""
from __future__ import annotations

import asyncio
import hashlib
import logging
import math
import os
import re
import threading
import time
from dataclasses import dataclass
from typing import Callable, TypeVar

import httpx
from fastapi import HTTPException, Request

from db.connection import page_all, table
from db.scope import service_scope

logger = logging.getLogger("sapling.feature_flags")

T = TypeVar("T")


@dataclass(frozen=True)
class FlagDef:
    key: str
    variants: tuple[str, ...]  # variants[0] is the OFF variant (fail-closed answer)
    description: str
    client_visible: bool


#: Main-nav features an admin can hide (sidebar + top nav, and the route
#: redirects to /dashboard). "on" HIDES, so the fail-closed "off" leaves the
#: feature visible. Frontend twin: frontend/src/lib/navFeatures.ts. The API
#: side is NAV_FEATURE_API at the bottom of this module (#771).
NAV_FEATURES: tuple[tuple[str, str], ...] = (
    ("tutor", "Tutor"), ("quiz", "Quiz"), ("tree", "Tree"), ("study", "Study"),
    ("library", "Library"), ("calendar", "Calendar"),
    ("social", "Social"), ("achievements", "Achievements"),
    ("grades", "Grades"), ("notetaker", "Notetaker"),
    ("course_planner", "Course Planner"),
)

#: Features that are no longer their own nav row but keep a hide flag: Quiz
#: is a tab under Study since #753 (frontend twin: NESTED_NAV_FEATURES).
_NESTED_NAV_DESCRIPTIONS: dict[str, str] = {
    "quiz": "Hide Quiz (a tab under Study); its pages redirect to /dashboard.",
}

def _registry(*defs: FlagDef) -> dict[str, FlagDef]:
    """The registry, keyed by flag key. A key declared twice raises: a dict
    comprehension would keep the LAST copy silently, so an edit to the first
    (its description, its variants) would never take effect."""
    out: dict[str, FlagDef] = {}
    for flag in defs:
        if flag.key in out:
            raise ValueError(f"feature flag {flag.key!r} is declared twice in REGISTRY")
        out[flag.key] = flag
    return out


REGISTRY: dict[str, FlagDef] = _registry(
    *(FlagDef(f"hide_{slug}", ("off", "on"),
              _NESTED_NAV_DESCRIPTIONS.get(
                  slug, f"Hide {label} from the nav; its pages redirect to /dashboard."),
              True)
      for slug, label in NAV_FEATURES),
    # #672 (ADR 0027): which decision-seam backends the observe-only tutor
    # router runs for a student. Server-only: the router acts on nothing, so
    # the client has no use for it. SAPLING_FLAG_DECISION_ROUTER is its env
    # kill switch like any flag's; under SAPLING_MODEL_MODE=function an on
    # variant runs the scripted backend (`decisions.router_backends`).
    FlagDef("decision_router", ("off", "jev", "jev_shadow"),
            "Tutor turn router on the Jev decision seam (ADR 0027). jev_shadow "
            "also runs flash-lite to measure agreement.", False),
    # #677 (ADR 0028): PostHog product analytics, end to end — the backend
    # worker drops every capture for a student it resolves "off" for, and the
    # frontend (#675) never starts posthog-js. The #620 migration seeds it
    # "on", so analytics stays on wherever it already was.
    FlagDef("product_analytics", ("off", "on"),
            "PostHog product analytics, frontend + backend (ADR 0028).", True),
    # The learning loop itself, per student (owner decision 2026-11-11; spec
    # §7): every loop surface for this student. /api/learn/loop/* and the
    # tutor's hand-off from /api/learn (routes/learn_loop.py, routes/learn.py),
    # Study's review queue and retention check, the retention badge, the
    # quiz learning flags (each also needs this one: services/quiz_learning.py
    # ::quiz_flags), the integrity guard on notes and flashcards, and the
    # check-item drafting of THEIR uploads (resolved for the uploader,
    # learning/gate.py::learning_loop_for_uploader). The env kill switch
    # LEARNING_LOOP_ENABLED stays on top: the loop is on for a student only
    # when that switch is not thrown AND this flag is on (learning/gate.py).
    # Off, the default, is the kill switch's pre-loop app for this student.
    # Client-visible: the frontend renders no loop UI and calls no loop
    # endpoint while it is off. Staff tools (the admin learning-loop
    # analytics, the check-item review queue) are not behind it.
    FlagDef("learning_loop", ("off", "on"),
            "The AI learning system (the learning loop) for this student: the loop "
            "tutor and its routes, Study's review queue and retention check, the "
            "retention badge, the quiz learning features, the integrity guard on "
            "notes and flashcards, and check-item drafting on their uploads. Off: "
            "the pre-loop app, exactly as under the LEARNING_LOOP_ENABLED=false "
            "kill switch, which still overrides it. Roll out: your own account, "
            "then a class, then everyone.", True),
    # #695 (learning-loop spec §13 A113): "Report this question" on the loop's
    # check card and Study's review queue, and POST /api/learn/loop/report.
    # Client-visible: the frontend renders the control only when "on". Reports
    # already made keep excluding their items whatever the flag says. Since
    # A123 reports quarantine an item (a reversible hold); only staff retire.
    FlagDef("item_reports", ("off", "on"),
            "Students can report a learning-loop check question (wrong answer / "
            "unclear / not from my course); two reporters hold it from every "
            "student in the course until staff approve or retire it.",
            True),
    # Learning loop spec §13 A126: the "retention check due" badge on the Study
    # nav entry and the Dashboard, and GET /api/learn/loop/posttest/due (404
    # while off). Client-visible: the frontend fetches nothing while it is off.
    # It turns the delayed post-test from pull to push, a change to the
    # measurement protocol, so it is switched on deliberately (at a trial
    # boundary), never by a deploy.
    FlagDef("retention_due_badge", ("off", "on"),
            "Show students a 'retention check due' badge on Study and the Dashboard "
            "when a delayed post-test window is open with an item to pose (A126).",
            True),
    # Learning loop spec §13 A130: the matched pretest probe start
    # (checks.pretest_form, read by services/loop/probe.py::probe_next). Server-
    # only: the probe route picks the item. It changes the measurement
    # protocol — which item is each new concept's pretest — so, like
    # retention_due_badge, it is switched on deliberately at a trial boundary,
    # never by a deploy.
    FlagDef("probe_matched_pretest", ("off", "on"),
            "The probe asks a concept's first question, when the student has no graded "
            "answer on it yet, in a form parallel to its delayed post-test items (same "
            "format and difficulty, else the same difficulty; A130), so pre/post pairs "
            "are matched. Changes the measurement protocol: switch it on at a trial "
            "boundary. Off: the probe's choice is unchanged.", False),
    # Learning loop spec §13 A118: upload prerequisite edges
    # (services/concept_prereqs.py). Resolved ONCE per upload, for the
    # uploading student, by upload_prereqs_on; that one answer picks the
    # concept-extraction variant AND gates the edge write. Server-only: both
    # happen inside the upload routes.
    FlagDef("upload_prereq_edges", ("off", "on"),
            "Uploads ask concept extraction for prerequisite relations (with the "
            "course's existing concepts as context) and write them, validated in "
            "code, as prerequisite edges (A118). On changes learning dynamics for "
            "upload-built graphs: one-hop evidence propagation, prerequisite bands "
            "and wheelspin repair, the novice exit and the planner's outer fringe "
            "start acting on them, so plan order follows prerequisites. Off: the "
            "upload is byte-identical to before A118 (same extraction prompt, "
            "schema and message; no course-concepts read) and writes concept "
            "nodes only.", False),
    # Learning loop spec §13 A121: the tutor's v2 variant
    # (agents/loop_tutor.py::variant_run_args) — every loop tutor prompt change
    # that needs a live eval re-record. Resolved ONCE per turn, for the
    # student, by services/loop/flags.py::_tutor_v2_on; that one answer picks the
    # prompt and schema variant, the per-turn prompt lines and the served
    # framing. Server-only: the turn's text arrives already framed.
    FlagDef("loop_tutor_v2", ("off", "on"),
            "Loop tutor v2 (A121): a student's reply to the tutor's own question "
            "opens the next turn with a plain verdict (right / partly right / not "
            "quite), feedback turns open with the grader's verdict, 'Key idea:' "
            "marks only new content, a turn that poses a check is asked for no "
            "question, and every teach turn names the plan's current concept and "
            "why the plan is on it. On sends a changed tutor prompt and output "
            "schema, so turn it on only after the loop_tutor and "
            "misconception_confront datasets are re-recorded live under "
            "LOOP_EVAL_VARIANT=v2 (their own cassettes) and pass. "
            "Off: the tutor request is byte-identical to before A121.", False),
    # Learning loop spec §13 A134: the strict genuine-attempt rule for hint
    # unlocking (learning/gates.py::strict_genuine_attempt). Resolved per
    # request, for the student, by services/loop/flags.py::_help_gate_strict_on
    # (POST /step/attempt counts an attempt by it; POST /hint words its
    # time-alone denial by it). Server-only: the client renders the denial
    # reason it is sent. Turning it on is the owner's pedagogy decision, judged
    # by the A133 help-abuse report (GET /api/admin/analytics/learning-loop,
    # `help_abuse.by_gate`). Off: both routes behave exactly as before A134.
    FlagDef("help_gate_strict", ("off", "on"),
            "Strict genuine-attempt gate for loop hints (A134): an attempt "
            "unlocks the next hint rung only after the band's independent time "
            "(45 s; 90 s for a novice) alone with the latest hint, and only when "
            "it says something none of the student's counted attempts on the item "
            "said and is not a paste of the question. Off: an attempt counts after "
            "that time since the question was posed, so later rungs need only the "
            "8 s dwell. Judge it by the help-abuse report on the admin learning-"
            "loop page (by gate).", False),
    # Learning loop spec §13 A138: the segment prequestion — one ungraded guess
    # at the start of a teaching segment, its answer and explanation right
    # after. Resolved ONCE per request, for the student, by
    # services/loop/flags.py::_prequestion_on. Server-only: the card is posed by
    # the server's responses. Off: nothing is posed or read, and every tutor
    # request is byte-identical to before A138.
    FlagDef("segment_prequestion", ("off", "on"),
            "Segment prequestion (A138): when the plan reaches a new concept, the "
            "student first takes an ungraded guess at one vetted question on it "
            "(multiple choice or short answer, difficulty 1-2, never a post-test "
            "item; 'No idea' allowed); the answer and an explanation that starts "
            "from the guess follow at once. No grade, no evidence, no mastery "
            "change; the item is revealed for that student. Skipped for due "
            "reviews, concepts already proficient, exam mode, and when the "
            "question would leave the concept's checks short. On sends a changed "
            "tutor prompt on the explaining turn, so turn it on only after that "
            "path is recorded live in the loop_tutor evals (its flag-path "
            "datasets, <slot>__flags) and passes. Off: byte-identical "
            "to before A138.", False),
    # Learning loop spec §13 A139: self-explanation prompts — one interrogative
    # "why does this follow?" as a turn's question at a code-decided juncture.
    # Resolved ONCE per request, for the student, by
    # services/loop/flags.py::_self_explain_on. Server-only. The reply is stored
    # (encrypted) for diagnosis only: never evidence, mastery or a misconception.
    FlagDef("self_explanation_prompts", ("off", "on"),
            "Self-explanation prompts (A139): after a worked example, after a "
            "shown solution, or after a first unaided correct answer, the turn's "
            "question becomes a 'why does this follow?' prompt (at most once per "
            "concept per session) with its own reply box; the reply is stored for "
            "staff analysis and is never graded or used as evidence. The next "
            "tutor turn acknowledges a reply briefly, a changed prompt: turn it on "
            "only after that path is recorded live in the loop_tutor evals (its "
            "flag-path datasets, <slot>__flags) and passes. Off: "
            "byte-identical to before A139.", False),
    # Plan W2.4: low-trust next-probe hint from reason-before-submit text.
    # Resolved per activation for the student by
    # services/loop/next_probe_hint.py::_next_probe_hint_on. Server-only.
    # May only choose which eligible check to pose next — never mastery.
    # Off: activation is byte-identical to before W2.4.
    FlagDef("next_probe_hint", ("off", "on"),
            "Low-trust next-probe hint (W2.4): when the student's most recently "
            "graded check carries reason-before-submit prose, prefer among already-"
            "eligible check items the one whose stem overlaps that text "
            "(deterministic keyword overlap). Diagnosis / routing only — never "
            "evidence, never a mastery bump. Off: check activation is unchanged.",
            False),
    # Learning loop spec §13 A140: surface-varied isomorphs. Resolved ONCE per
    # drafting run for the uploader (services/check_item_service.py::
    # drafting_flags: the varied drafter and its structured surface
    # descriptor) and per pick for the student being served (the cue-
    # familiarity tie-break in-session, on the isomorph re-ask and in review,
    # and the review interleave's definitional-item rule). Server-only.
    FlagDef("varied_isomorphs", ("off", "on"),
            "Surface-varied isomorphs (A140): this uploader's check items are drafted "
            "so each concept's items vary their scenario and representation, each "
            "with a stored surface descriptor; for this student, every check, "
            "isomorph re-ask and review pick prefers, among items its own rules "
            "leave equal, one whose surface they have not met on the concept, and "
            "the review interleave never pairs recall-or-definition items. On sends "
            "a changed drafting prompt and output schema, so turn it on only after "
            "the check_items_varied eval dataset is recorded live and passes. Off: "
            "drafting and every pick are byte-identical to before A140.", False),
    # Learning loop spec §13 A141: multi-concept items. Resolved ONCE per
    # drafting run for the uploader (the combination drafter, from the
    # uploader's prerequisite edges) and per activation for the student (the
    # ideas-combined dial in routes/learn_loop.py). Server-only.
    FlagDef("multi_concept_items", ("off", "on"),
            "Multi-concept items (A141): this uploader's uploads also draft items "
            "that combine a concept with one or two of its direct prerequisites, "
            "every component verified; this student is served one, once a session, "
            "on a concept whose every component they are proficient in (p >= 0.95 "
            "with a strong unassisted answer behind it) while its difficulty is at "
            "the top, and the answer is a half-weight observation on that concept. "
            "On sends new drafting prompts, so turn it on only after the "
            "check_items_combo eval dataset is recorded live and passes. Off: drafting and "
            "every pick are byte-identical to before A141.", False),
    # Learning loop spec §13 A143-A147: the quiz in the learning system. Five
    # flags because each part rolls out on its own condition; all ship off and,
    # off, the quiz is byte-identical to before them
    # (tests/test_quiz_learning_flags_off.py).
    #
    # A143: the quiz home's proposals and its "due" queue come from the learner
    # model (GET /api/quiz/plan, 404 while off). Client-visible: the home asks
    # for the plan only when it is on. Reads only, no model call.
    # Tutor redesign phase 2 (one measure): with the loop on, GET /api/graph
    # gives each concept the learner model's decayed skill, and the frontend
    # reads the whole graph on the skill ladder (frontend/src/lib/levels.ts).
    # Gated by learning_loop too (learning/gate.py::LOOP_FLAGS; the graph
    # route reads it after the loop's gate). Reads only.
    # Tutor redesign phase 4 (the question card's hint ladder): the check card
    # draws the help ladder as steps (the hints taken, stacked; what the next
    # step costs; why it is locked, with a countdown). Frontend only; the
    # /hint gate is unchanged. A loop flag (learning/gate.py::LOOP_FLAGS).
    FlagDef("hint_ladder", ("off", "on"),
            "The check card draws the hint ladder as steps: earlier hints stay "
            "stacked, the next step names its cost (hints count half, worked "
            "steps count nothing), and a locked hint says why, with a countdown. "
            "Off: one Hint button and the latest hint, as before.", True),
    # Tutor redesign phase 4 (the verdict): the graded check's verdict leads
    # with one title, at most one credit line and the concept's skill change
    # shown once; Continue names the next step and counts down the confident-
    # miss hold. Frontend only. A loop flag (learning/gate.py::LOOP_FLAGS).
    FlagDef("verdict_v2", ("off", "on"),
            "The rebuilt verdict: a title (Correct / Correct, half credit / Not "
            "quite), one credit line, the concept's skill change shown once "
            "(Getting started → Developing), and Continue naming the next step "
            "with the hold as its countdown. Off: the verdict banner as before.", True),
    # Tutor redesign phase 4 (the wrap-up): one headline built from what moved,
    # one list of the session's concepts on the skill ladder (the plan's
    # concepts not reached included), one primary next step chosen by state,
    # the rest under "More practice". Frontend only. A loop flag.
    FlagDef("wrapup_v2", ("off", "on"),
            "The rebuilt wrap-up: a headline from what moved, one list of the "
            "session's concepts in the ladder's words (Not reached today "
            "included), Next time, one next step chosen by state (Review when "
            "reviews are due, else New session) and More practice. Off: the "
            "wrap-up as before.", True),
    # Tutor redesign phase 4 (the check-in result and plan): one line from the
    # tutor, where the student starts on each concept the check-in measured
    # (GET /plan's `starting`, on the ladder), today's plan with one label per
    # concept ("New, after Hash tables" where a prerequisite comes first), and
    # Start this plan beside Change goal. Frontend only. A loop flag.
    FlagDef("plan_v2", ("off", "on"),
            "The rebuilt check-in result and plan: one line from the tutor, "
            "Where you're starting (each concept the check-in measured, in the "
            "ladder's words), Today's plan with one label per concept, and Start "
            "this plan beside Change goal. Off: the plan card as before.", True),
    # Tutor redesign phase 4 (New session): "What are we working on?" with one
    # radio card per kind of session the Tutor can start and one start button
    # named for the pick. Frontend only. A loop flag.
    FlagDef("new_session_v2", ("off", "on"),
            "The rebuilt New session: What are we working on?, one radio card "
            "per kind of session (continue, learn a concept, the whole course, "
            "a goal, review what's due), one start button named for the pick, "
            "and one line when it wraps up the open session. Off: the Tutor "
            "home as before.", True),
    # Tutor redesign phase 4 (the session layout): the session panel is one
    # list of the plan's concepts, each with its level and a bar, and Review
    # with the queue's count moves to the Tutor sidebar. Frontend only. A loop flag.
    FlagDef("session_v2", ("off", "on"),
            "The rebuilt session panel and sidebar: one list of the plan's "
            "concepts with each one's level and bar (the current one marked), a "
            "link to the map, and Review with the queue's count at the foot of "
            "the Tutor sidebar. Off: the panel's plan, skill meters, due box and "
            "map as before.", True),
    # Tutor redesign phase 4 (the course page): Ready to learn (the concepts
    # whose prerequisites are strong, each with its level and Learn), Sessions,
    # Coming up (the course's upcoming assignments) and Materials. Frontend
    # only (it reads the calendar's upcoming list, as the Dashboard does). A loop flag.
    FlagDef("course_page_v2", ("off", "on"),
            "The rebuilt Tutor course page: Ready to learn (concepts whose "
            "prerequisites are Proficient, with each one's level and Learn), "
            "Sessions, Coming up (the course's upcoming assignments) and "
            "Materials, with one note on top when a retention check or reviews "
            "are due. Off: the course page as before.", True),
    # Tutor redesign phase 4 (Review in Study): the review queue is headed
    # "Review", picks its course by chip (All courses first) and says "3 of 9";
    # the retention check names the course it is ready for. Frontend only. A loop flag.
    FlagDef("review_v2", ("off", "on"),
            "The rebuilt Review in Study: the queue headed Review, a chip per "
            "course and All courses, the item's place (3 of 9) in place of the "
            "minutes chip, and a retention check that names the course it is "
            "ready for. Off: Due today as before.", True),
    # Tutor redesign (milestones): a course's dated exams, quizzes and homework
    # in the Tutor, with the concepts each covers and how ready the student is,
    # from the Study hub's own reads (the calendar's assignments, the topic
    # checklist's exam links). Frontend only. A loop flag.
    FlagDef("milestones", ("off", "on"),
            "Milestones in the Tutor: each course's next dated work with its "
            "countdown in the Tutor sidebar, a milestone page (how many of its "
            "concepts are exam-ready, what it covers, its sessions and saved "
            "study guides, Prepare in a session), readiness on the course "
            "page's Coming up, and Prepare for <exam> in New session. Off: no "
            "milestones in the Tutor.", True),
    # Tutor redesign ("Just ask a question", owner decision 2026-11-26): an
    # ungraded chat session (services/just_ask.py). The backend refuses the
    # origin while it is off; the frontend offers it in New session. A loop flag.
    FlagDef("just_ask", ("off", "on"),
            "Just ask a question: an ungraded chat with the tutor from New "
            "session. It starts teaching at once on no planned concept, poses "
            "no check, refuses Check me and gives no verdict on replies. Off: "
            "the origin is refused and New session does not offer it.", True),
    # Tutor redesign (the session panel's "Saved" tab, owner decision
    # 2026-11-26): what a student saves from a tutor session
    # (services/saved_items.py, table tutor_saved_items). /api/learn/saved
    # 404s while it is off. A loop flag.
    # Tutor redesign (the chat-first Tutor, owner decision 2026-11-30; the Claude
    # Design boards "Chat-first prototype" and "Every artifact"; spec §13 A154):
    # New session and the course page open on one message box, the
    # conversation is drawn in boxes, and the session panel becomes an
    # artifacts pane that docks beside the chat (full screen on demand) and
    # opens what the session and the course already hold, plus the lesson
    # artifacts and mistake log of /api/learn/artifacts (services/tutor_artifacts,
    # table tutor_artifacts), which 404s while it is off. A loop flag.
    FlagDef("tutor_chat", ("off", "on"),
            "The chat-first Tutor: New session and the course page start from one "
            "message box with suggestions under it; the tutor's replies sit in "
            "boxes; the session panel becomes Artifacts, a pane that docks beside "
            "the chat or goes full screen and opens the plan, the summary, the "
            "map, materials, flashcards, notes, study guides, practice, saved "
            "replies and the quiz mistake log, and makes worked examples, "
            "step-throughs, diagrams and cheat sheets on request. Off: the "
            "Tutor as before and /api/learn/artifacts is a 404.", True),
    # The site-wide "What's clicking?" pulse (frontend/src/components/FeedbackFlow.tsx,
    # mounted in ShellFrame): a 1-5 rating, chips and a note, asked two minutes
    # into a page when lib/feedbackPacing.ts allows. Off: it never opens on its
    # own (the ?testFeedback=global test hook still shows it). The end-of-session
    # "How was that session?" prompt is not behind it.
    FlagDef("feedback_pulse", ("off", "on"),
            "The site-wide \"What's clicking?\" feedback pulse: a 1-5 rating, "
            "chips and a note, asked two minutes into a page (paced and cooled "
            "down by lib/feedbackPacing.ts). Off: it never opens on its own; the "
            "end-of-session prompt is unaffected.", True),
    FlagDef("saved_items", ("off", "on"),
            "Saved: a student saves a tutor reply from a session and finds it "
            "again in the session panel's Saved tab and on its milestone's page. "
            "Off: no Save, no Saved tab, and /api/learn/saved is a 404.", True),
    # Tutor redesign (course setup, owner decision 2026-11-26): from the
    # Tutor's course page, upload the syllabus, fix its dates and untick the
    # concepts that aren't part of the course (services/course_setup.py, table
    # course_concept_exclusions). /api/learn/setup 404s while it is off, and
    # apply_graph_update then applies no exclusion. Not a loop flag: a removed
    # concept stays out of the student's uploads whatever the loop's gate says
    # (apply_graph_update runs outside any route that carries it).
    FlagDef("course_setup", ("off", "on"),
            "Course setup: from the Tutor's course page, upload the syllabus, "
            "review the exams and assignments it found (fix, remove or add "
            "dates) and untick the concepts that aren't part of the course; a "
            "removed concept stays out of later uploads. Off: no setup, "
            "/api/learn/setup is a 404, and later uploads may bring removed "
            "concepts back.", True),
    # The calendar redesign (owner decision 2026-11-26; the Claude Design
    # boards in frontend/src/components/calendar/v2/__fixtures__): Agenda
    # first, a refined Month, Week, a Semester timeline, an item opened in
    # place. Frontend only, over the calendar's own routes. Not a loop
    # flag: an exam's readiness and Prepare show only where `milestones` is on.
    FlagDef("calendar_v2", ("off", "on"),
            "The redesigned calendar: Agenda (what is due, soonest first, with "
            "countdowns and, for an exam, how many of its concepts are ready), "
            "a refined Month, Week, and a Semester timeline with the busiest "
            "week marked; an item opens in place (a card beside it, its row in "
            "the Agenda) to edit, delete, send to Google, study or prepare. "
            "Off: the calendar as before.", True),
    FlagDef("skill_ladder", ("off", "on"),
            "One skill measure on the graph: each concept's score, tier and words "
            "come from the learner model's decayed skill (Not started / Getting "
            "started / Developing / Proficient; Mastered only as a badge) on the "
            "Tree, Study, the Dashboard, the Quiz home and the Tutor. Off: the "
            "map's stored score and four tiers, as before.", False),
    FlagDef("quiz_concept_plan", ("off", "on"),
            "Quiz concept plan (A143): the quiz home proposes concepts from the "
            "learner model — reviews due by their FSRS date first, then concepts "
            "with an open misconception, then concepts whose prerequisites are "
            "proficient but which are not yet — and 'Review everything due' means "
            "due by FSRS. Reads only. Off: the home ranks by the graph's mastery "
            "tier as before.", True),
    # A144: code chooses each question's difficulty (the band's loop check
    # level when the student asked for adaptive) and the misconception one
    # distractor must embody; a separate prompt (agents/quiz_planned.py) is
    # told only that, and tags its distractors with the named keys. Resolved
    # once per /generate for the student. Server-only.
    FlagDef("quiz_planned_questions", ("off", "on"),
            "Quiz planned questions (A144): the learner model chooses each "
            "question's difficulty and the misconception a distractor targets; "
            "the model only writes them, with options alike in length, and tags "
            "its distractors with the named misconception keys. On sends a new "
            "quiz prompt and schema, so turn it on only after the "
            "quiz_generation_planned eval dataset is recorded live and passes. "
            "Off: the quiz request is byte-identical to before A144.", False),
    # A145: every generated question passes the A119 concept check and the
    # A124 blind key solve (slot `quiz_check`, a different model from the
    # quiz writer) before it is served; only a verified one is evidence.
    # Resolved once per /generate for the student. Server-only.
    FlagDef("quiz_item_gates", ("off", "on"),
            "Quiz item gates (A145): each generated question is checked before it "
            "is served — does it test this concept (the A119 check) and does an "
            "independent blind solve reach its key (A124) — on the quiz_check "
            "slot. A question testing another concept, or whose key the solve "
            "disputes, is never served; only a verified one moves mastery. Adds "
            "two to three model calls per quiz: turn it on after a live smoke of "
            "the checks on quiz questions and a measured cost. Off: unchanged.",
            False),
    # A146: a verified question's tagged distractor chosen with "Sure" records
    # the misconception; a correct, unassisted, first answer to a verified
    # question listing an open key closes it (A127). Resolved once per /submit.
    # Needs quiz_planned_questions (the tags) and quiz_item_gates (verified
    # items) on when the quiz was generated. Server-only.
    FlagDef("quiz_misconceptions", ("off", "on"),
            "Quiz misconceptions (A146): a wrong answer stated 'Sure' on a verified "
            "quiz question whose chosen option embodies a known misconception "
            "records that misconception for the student (the Learn tutor and the "
            "review queue then see it), and a correct, unassisted first answer to a "
            "verified question listing an open misconception closes it. Acts only "
            "on questions generated with quiz_planned_questions and "
            "quiz_item_gates on. Off: the quiz records and closes nothing.",
            False),
    # A147: the submit response's `learning` block — each concept's skill-meter
    # change, what is due for review, and the next step. Resolved once per
    # /submit for the student. Server-only: the results screen renders the
    # block whenever the response carries one.
    FlagDef("quiz_results_routing", ("off", "on"),
            "Quiz results routing (A147): the quiz results show, in plain words, "
            "how each concept's skill meter moved, what is due for review, and the "
            "next step — review what is due, or practise the weakest concept in "
            "Learn. Reads only. Off: the results are unchanged.", False),
    # docs/safety/crisis-support.md: the crisis-support path. On: a student
    # message that states suicidal ideation, self-harm or acute danger gets
    # the fixed resources card INSTEAD of a model turn, on every surface
    # services/crisis_support.py lists. Server-only: the client renders the
    # card whenever a response carries one. SHIPS OFF until the owner has
    # reviewed the copy (services/crisis_support_copy.py).
    FlagDef("crisis_support", ("off", "on"),
            "Crisis-support path: a student message stating suicidal ideation, "
            "self-harm or acute danger gets a fixed card with crisis resources "
            "(988, Crisis Text Line, campus counseling, 911) instead of a model "
            "turn, on every tutor, learning-loop, notes and flashcard AI surface. "
            "Keep OFF until the owner has reviewed the copy in "
            "services/crisis_support_copy.py (checklist: "
            "docs/safety/crisis-support.md).", False),
    # #119: cross-provider LLM fallback (agents/_providers.py). Resolved
    # GLOBALLY (user_id=None — the model layer never sees a student), so only
    # the stored default and SAPLING_FLAG_LLM_FALLBACK (the kill switch)
    # apply; per-user/role rules and rollouts are ignored. Server-only.
    FlagDef("llm_fallback", ("off", "on"),
            "When an agent's LLM provider is down (retries exhausted or its "
            "circuit breaker open), retry the call on the other provider's "
            "model. Global: per-user rules and rollouts do not apply.", False),
    # #119: per-user daily LLM token budget (services/llm_budget.py), checked
    # at the model chokepoint before an agent run starts. Per user, so role
    # rules and rollouts apply. Budgets live in `llm_budgets` (/api/admin/llm).
    # Server-only. Kill switch: SAPLING_FLAG_LLM_BUDGET=off.
    FlagDef("llm_budget", ("off", "on"),
            "Refuse new AI runs (429) for a student who has used today's LLM "
            "token budget (llm_budgets: default, role and user overrides).", False),
    # #119: the forced provider-outage drill (agents/_resilience.py,
    # docs/ops/llm-outage-drill.md): every request to the named provider(s)
    # fails with a retryable 503 before it is sent. Resolved GLOBALLY
    # (user_id=None) like llm_fallback; server-only. Usually armed for one
    # deploy with SAPLING_FLAG_LLM_OUTAGE_DRILL=anthropic. Refused in
    # APP_ENV=production unless SAPLING_LLM_FORCE_OUTAGE_ALLOW_PRODUCTION=yes.
    # A flag-store outage fails closed to "off", so it can never arm a drill.
    FlagDef("llm_outage_drill", ("off", "anthropic", "google", "both"),
            "Outage drill: fail every LLM request to the chosen provider(s) with "
            "a retryable 503 (exercises retries, the breaker and llm_fallback). "
            "Global. Refused in production without "
            "SAPLING_LLM_FORCE_OUTAGE_ALLOW_PRODUCTION=yes.", False),
    # #116: move background work onto the Postgres job queue. Server-only.
    # Resolved for the student whose action triggered the work. It covers
    # course-context aggregation (course_context_service.
    # refresh_course_context), the upload's first indexing attempt
    # (document_indexing.schedule_document_index), the upload pipeline
    # itself (services/document_jobs.py) and, with the learning loop on, the
    # upload's index-then-draft check-item chain (services/check_item_jobs.py).
    # On WITHOUT a running `python -m
    # worker`, aggregation and indexing only queue (class aggregates go stale;
    # the index sweeper still recovers unindexed documents in production) and
    # uploads wait PICKUP_GRACE_SECONDS, then run inline. Hence default off.
    FlagDef("jobs_queue", ("off", "on"),
            "Run course-context aggregation, document indexing, the upload "
            "pipeline (extraction + document agents) and the Gradescope sync on "
            "the job queue instead of in the request. Needs a running `python -m "
            "worker`; without one aggregation and indexing only queue, and "
            "uploads and Gradescope syncs fall back to inline after a short "
            "wait.", False),
    # #115 (RLS step 2, docs/security/rls-step2-plan.md §4.4): whether a
    # request's PostgREST calls run as the student (a backend-minted JWT, RLS
    # applies) instead of the service role. shadow = service answers, a
    # sampled share of reads is re-run as the student and divergence logged
    # (db.rls_shadow_divergence); enforce = the student's token, fail closed.
    # Per user, so per-user/role rules and rollouts work ("admins on enforce").
    # Resolved once per request, as service (db/scope.py). Server-only. Kill
    # switch: SAPLING_FLAG_DB_USER_SCOPE=off. NB the ADR 0029 fail-closed
    # answer ("off") is the LESS secure side for this flag: a flag-store
    # outage downgrades everyone to service role (accepted during rollout;
    # graduate the flag once prod has run enforce at 100%).
    FlagDef("db_user_scope", ("off", "shadow", "enforce"),
            "Run each request's database calls as the student (RLS) instead of "
            "the service role. shadow compares a sample of reads; enforce "
            "applies RLS and fails closed.", False),
    # #115 RLS step 2e: RETIRED IN CODE, kept registered for ONE release.
    # Nothing in this release reads it: GET /api/auth/realtime-token and
    # Social.tsx always use the backend-minted Realtime token, the only path
    # 20261109073255_room_messages_rls_enable.sql leaves. It stays registered
    # and client-visible only so a browser still running the PREVIOUS bundle
    # (which reads `realtime_rls` from GET /api/flags and, when it is not
    # "on", subscribes with the anon key that RLS now blocks) keeps live
    # chat until it reloads. Staging and prod carry a stored default of "on";
    # variants[0] stays "off" per ADR 0029, so a fresh local/CI database
    # resolves it "off", which is harmless there: those stacks build the
    # frontend from the same commit, so no old bundle exists to read it. Do
    # NOT set SAPLING_FLAG_REALTIME_RLS=off: it would only push old bundles
    # onto the dead anon path. Delete this entry, its kill switch in
    # .railway/railway.ts and its stored feature_flags/feature_flag_targets
    # rows together in the follow-up, once every client is on the new bundle.
    FlagDef("realtime_rls", ("off", "on"),
            "RETIRED: read only by frontend bundles older than the RLS step 2e "
            "graduation. Keep it on until it is deleted; new code ignores it.",
            True),
    # #117 (docs/design/async-db-client.md §3): whether the `a*` twins of
    # table()'s verbs use the native httpx.AsyncClient ("on") or run the sync
    # verb on a worker thread ("off": today's client and limiter, reached from
    # an async def without blocking the loop). Per user; resolved once per
    # request and memoized beside db_user_scope. Server-only. Kill switch:
    # SAPLING_FLAG_ASYNC_DB_CLIENT=off. Graduate after one release at 100%.
    FlagDef("async_db_client", ("off", "on"),
            "Serve async handlers' database calls from the native async HTTP "
            "client instead of a worker thread.", False),
    # #117 (design §5): the per-key rate limiter as a Postgres counter
    # (`claim_rate_limit()` SQL function) instead of per-process memory, so
    # two replicas share one budget. Resolved GLOBALLY (user_id=None): the
    # limiter keys are not always a user. Off = today's in-memory limiter; a
    # failing DB call falls back to it. Server-only.
    FlagDef("stateless_rate_limit", ("off", "on"),
            "Keep rate-limit counters in Postgres so every replica shares one "
            "budget. Global: per-user rules and rollouts do not apply.", False),
    # #117 wave 3: the per-process locks (admin account operations,
    # consumed OAuth nonces) also take a Postgres lease
    # (`claim_lease()`, services/pg_lease.py), so they hold across replicas.
    # Resolved GLOBALLY. Off = today's in-process locks only; on keeps them as
    # the first layer, and a failing DB falls back to them. Server-only.
    FlagDef("stateless_locks", ("off", "on"),
            "Back the per-process locks with Postgres leases so they hold "
            "across replicas. Global: per-user rules and rollouts do not apply.", False),
    # #117: lazy tutor sessions (pending between start-session and the first
    # turn) and their end/delete tombstones in the service-only
    # `tutor_pending_sessions` table instead of process memory, so a session
    # started on one replica can be continued, ended or deleted on another.
    # Resolved GLOBALLY (user_id=None). Off = today's in-memory store; a
    # session started under one setting finishes there only if it is
    # continued on the same side (flipping it strands the other side's
    # pending greetings: their first turn answers 404). Server-only.
    FlagDef("stateless_tutor_sessions", ("off", "on"),
            "Keep not-yet-started tutor sessions in Postgres so every replica "
            "can continue, end or delete them. Global: per-user rules and "
            "rollouts do not apply.", False),
    # Hourly ops alert emails to admins (services/spend_alerts.py): today's AI
    # spend over budget, per-student spend outliers, and spikes in
    # auth.permission_denied / error.5xx. Resolved GLOBALLY (user_id=None).
    # Seeded "on" by 20261114192656_spend_alerts_flag.sql; switching it off
    # (or SAPLING_FLAG_SPEND_ALERTS=off) is the kill switch. Server-only.
    FlagDef("spend_alerts", ("off", "on"),
            "Email admins (at most once a day per alert) when today's AI spend "
            "or one student's spend passes its threshold, or permission-denied "
            "/ 5xx events spike. Global: per-user rules and rollouts do not "
            "apply.", False),
    # Owner decision 2026-11-14: the daily job that hard-deletes the personal
    # data of an account its student deleted more than 30 days ago
    # (services/account_purge_sweeper.py -> services/account_purge.py).
    # Resolved GLOBALLY (user_id=None) at the start of every pass, so turning
    # it off stops the next pass without a restart. Off = deleted accounts
    # stay hidden soft deletes (credentials are still removed at the delete
    # itself, and the daily pass still removes any a failed delete left).
    # Server-only. Kill switch: SAPLING_FLAG_ACCOUNT_PURGE=off.
    FlagDef("account_purge", ("off", "on"),
            "Daily job: permanently erase the personal data of accounts their "
            "student deleted more than 30 days ago. Irreversible. Global: "
            "per-user rules and rollouts do not apply.", False),
    # The daily pass's leftover-credential sweep
    # (services/account_purge_sweeper.py::sweep_leftover_credentials): deletes
    # the OAuth / Gradescope credential rows a soft-deleted account still
    # holds and revokes its Google tokens. Independent of account_purge (the
    # credentials were due at the delete itself). Resolved GLOBALLY at the
    # start of every sweep. Seeded "on" by
    # 20261115005314_credential_sweep_flag.sql; switching it off (or
    # SAPLING_FLAG_CREDENTIAL_SWEEP=off) is the kill switch. Server-only.
    FlagDef("credential_sweep", ("off", "on"),
            "Daily job: remove (and revoke at Google) the credentials a deleted "
            "account still holds after its delete could not remove them. "
            "Global: per-user rules and rollouts do not apply.", False),
    # docs/design/open-access-gate.md: the waitlist requirement. On = it is
    # lifted: anyone who signs in (any email domain) gets in, stamped
    # `users.open_access_at` and linked on the waitlist UNAPPROVED, so closing
    # the gate again puts them back on the waitlist; nobody's approval is
    # touched either way (access is computed, services/open_access.py).
    # Accounts an admin removed stay out. "off" (the fail-closed answer) is the
    # gated side. Resolved GLOBALLY (user_id=None): a new person has no id at
    # sign-in, so per-user rules and rollouts do not apply. Client-visible:
    # the landing page offers "Sign up" instead of "Join the waitlist" while
    # it is on. Kill switch: SAPLING_FLAG_OPEN_ACCESS=off.
    FlagDef("open_access", ("off", "on"),
            "Open access: lift the waitlist requirement, so anyone who signs in "
            "gets in. They are added to the waitlist unapproved and go back to "
            "waiting when this is turned off; approvals are untouched and "
            "removed accounts stay out. Global: per-user rules and rollouts do "
            "not apply.", True),
)

STEPS = ("env_override", "fail_closed", "user", "role", "rollout", "default")


@dataclass(frozen=True)
class Resolution:
    variant: str
    step: str
    detail: str = ""


@dataclass(frozen=True)
class Snapshot:
    flags: dict[str, dict]           # key -> feature_flags row
    targets: dict[str, list[dict]]   # key -> feature_flag_targets rows


#: Every resolver read of the flag store (the snapshot, a user's roles) is
#: bounded by this — not the connection's 30 s default — and a failed
#: SNAPSHOT read marks the store unreadable for STORE_UNREADABLE_TTL_S, during
#: which resolution fails closed WITHOUT another read (a failed roles read
#: fails only that user's resolution). An outage therefore costs
#: each process one bounded wait per window, not one hung read per call (the
#: tutor router and the PostHog worker resolve per item).
STORE_TIMEOUT_S = 2.5
STORE_UNREADABLE_TTL_S = 30.0
#: Resolution.detail when the store could not be read — the one signal a
#: caller may key on to tell "unreadable" from a real or invalid answer.
STORE_UNREADABLE = "flag store unreadable"


class StoreUnreadable(RuntimeError):
    """The flag store is (still) unreadable; raised by the snapshot/roles
    reads inside the negative-cache window."""


#: What counts as "the store did not answer": the negative-cache marker, and
#: any httpx error (transport, timeout, or a PostgREST error status). Any
#: other exception is a data/config bug and is reported as one.
_STORE_ERRORS: tuple[type[BaseException], ...] = (StoreUnreadable, httpx.HTTPError)


SNAPSHOT_TTL_ENV = "FEATURE_FLAGS_SNAPSHOT_TTL_S"
ROLES_TTL_ENV = "FEATURE_FLAGS_ROLES_TTL_S"
VERSION_CHECK_ENV = "FEATURE_FLAGS_VERSION_CHECK_S"
DEFAULT_SNAPSHOT_TTL_S = 30.0
DEFAULT_ROLES_TTL_S = 60.0
DEFAULT_VERSION_CHECK_S = 5.0

_lock = threading.Lock()
_snapshot: tuple[float, Snapshot] | None = None
#: Bumped by every clear. A snapshot read that began before a clear must not
#: store its (pre-write) result after it, or the write stays invisible for a
#: whole TTL.
_generation = 0
_roles: dict[str, tuple[float, tuple[tuple[str, int], ...]]] = {}
_warned: set[str] = set()
#: #117: `feature_flags_version.version` as of the snapshot in hand (None =
#: unknown: no version checks, the TTL alone governs), and when it was last
#: confirmed. One thread checks at a time; the rest keep serving the snapshot.
_version: int | None = None
_version_checked = 0.0
_version_lock = threading.Lock()
#: Bounds on the two per-process maps keyed by caller input (#771): one entry
#: per student ever resolved (roles) and one per distinct warning. Past the
#: cap the oldest role entry goes (a re-read costs one bounded query); the
#: warned set is reset (a warning may then repeat once).
ROLES_CACHE_MAX = 10_000
WARNED_MAX = 1_000


class _Flight:
    """One in-flight snapshot read that concurrent cold callers wait on
    instead of each reading the store (#771: single-flight)."""

    __slots__ = ("done", "generation", "result", "error")

    def __init__(self, generation: int) -> None:
        self.done = threading.Event()
        self.generation = generation
        self.result: Snapshot | None = None
        self.error: BaseException | None = None


_flight: _Flight | None = None
#: monotonic time until which the store counts as unreadable (0 = readable).
_store_down_until = 0.0


def _ttl(env: str, default: float) -> float:
    try:
        value = float(os.getenv(env) or default)
    except ValueError:
        return default
    return value if math.isfinite(value) and value >= 0 else default


def snapshot_ttl_s() -> float:
    return _ttl(SNAPSHOT_TTL_ENV, DEFAULT_SNAPSHOT_TTL_S)


def roles_ttl_s() -> float:
    return _ttl(ROLES_TTL_ENV, DEFAULT_ROLES_TTL_S)


def version_check_s() -> float:
    """How often a serving process re-reads `feature_flags_version`; 0 turns
    the cross-replica check off (the snapshot TTL alone then bounds it)."""
    return _ttl(VERSION_CHECK_ENV, DEFAULT_VERSION_CHECK_S)


def _warn_once(key: str, msg: str, *args, **kwargs) -> None:
    if key not in _warned:
        if len(_warned) >= WARNED_MAX:
            _warned.clear()
        _warned.add(key)
        logger.warning(msg, *args, **kwargs)


def clear_feature_flags_cache() -> None:
    _clear()


def _clear(version: int | None = None) -> None:
    """Drop the snapshot. `version`: the version the next snapshot may be
    filed under (one just read, so not newer than that snapshot); None = the
    next load reads it again."""
    global _snapshot, _generation, _store_down_until, _version
    with _lock:
        _snapshot = None
        _generation += 1
        _store_down_until = 0.0  # a write just went through: read again
        _version = version


def _version_checks_on() -> bool:
    """FEATURE_FLAGS_VERSION_CHECK_S=0, or a snapshot TTL of 0 (every read is
    fresh anyway), turns the version row off entirely: never read."""
    return version_check_s() > 0 and snapshot_ttl_s() > 0


def _is_outage(exc: BaseException) -> bool:
    """The store did not answer (transport, timeout, 5xx). A 4xx is an
    answer -- e.g. the version table not migrated yet -- not an outage."""
    if isinstance(exc, httpx.HTTPStatusError):
        return exc.response.status_code >= 500
    return isinstance(exc, httpx.HTTPError)


def _read_version(*, mark_down: bool = True) -> int | None:
    """`feature_flags_version.version`, or None when it cannot be known (no
    table yet, an empty or odd answer, a failed read). Never raises. An
    unreachable store is marked unreadable (`mark_down`; not on the admin
    path), so nothing re-reads it -- version or config -- inside the window."""
    try:
        with service_scope():  # #115: part of the flag store
            rows = table("feature_flags_version").select(
                "version", filters={"id": "eq.true"}, timeout=STORE_TIMEOUT_S,
            )
    except Exception as exc:
        if mark_down and _is_outage(exc):
            _mark_store_down()
        _warn_once("version", "feature_flags_version unreadable (%s); flag changes "
                   "reach this process within the snapshot TTL only", type(exc).__name__)
        return None
    if not isinstance(rows, list) or not rows or not isinstance(rows[0], dict):
        return None
    v = rows[0].get("version")
    return v if isinstance(v, int) and not isinstance(v, bool) else None


def _version_due() -> bool:
    """Whether the snapshot in hand should be re-validated against the
    version row before it is served. Never inside the unreadable window.
    Caller holds no lock."""
    if not _version_checks_on():
        return False
    interval = version_check_s()
    with _lock:
        if _version is None or _snapshot is None:
            return False
        now = time.monotonic()
        return now >= _store_down_until and now - _version_checked >= interval


def _baseline_version(*, mark_down: bool = True) -> int | None:
    """The version to file a newly read snapshot under: the one already
    known when there is one (it is not newer than the new snapshot, so a
    write in between costs one extra reload, never a missed write), else a
    read of the row -- once per process, and after a local clear."""
    if not _version_checks_on():
        return None
    with _lock:
        known = _version
    if known is not None:
        return known
    return _read_version(mark_down=mark_down)


def _maybe_check_version() -> None:
    """#117: drop the snapshot when another process changed the flag store
    (the trigger moved `feature_flags_version`). One checker at a time; a
    concurrent caller keeps serving the snapshot instead of waiting."""
    global _version_checked
    if not _version_due() or not _version_lock.acquire(blocking=False):
        return
    try:
        with _lock:
            seen = _version
        current = _read_version()
        with _lock:
            _version_checked = time.monotonic()
        if current is not None and current != seen:
            # Read before the reload, so it is a safe baseline for it: the
            # reload does not read the version row again.
            _clear(current)
    finally:
        _version_lock.release()


def clear_user_roles_cache(user_id: str | None = None) -> None:
    with _lock:
        if user_id is None:
            _roles.clear()
        else:
            _roles.pop(user_id, None)


def read_config(*, timeout: float | None = None) -> Snapshot:
    """Uncached read of every flag row and rule (admin API + cache fill).
    Paged in a total order: offset paging over an unordered select can skip
    or repeat a row at a page boundary. ``timeout`` bounds each page read
    (the resolver passes STORE_TIMEOUT_S; the admin API keeps the default)."""
    # Service role (#115): the flag store is service-only, it is read before
    # a request's identity is settled, and `db_user_scope` itself is decided
    # from it — a scoped read would recurse into its own answer.
    with service_scope():
        flags = list(page_all(
            table("feature_flags"),
            "key,default_variant,rollout_percent,rollout_variant,updated_at,updated_by",
            order="key", timeout=timeout,
        ))
        targets = list(page_all(
            table("feature_flag_targets"),
            "flag_key,target_type,target_id,variant,created_at,created_by",
            order="flag_key,target_type,target_id", timeout=timeout,
        ))
    by_key: dict[str, list[dict]] = {}
    for t in targets:
        by_key.setdefault(t["flag_key"], []).append(t)
    return Snapshot(flags={f["key"]: f for f in flags}, targets=by_key)


def _get_snapshot(fresh: bool = False) -> Snapshot:
    global _snapshot, _flight
    ttl = snapshot_ttl_s()
    global _store_down_until
    if fresh:
        with _lock:
            generation = _generation
        # The admin path (ADR 0029): the connection's normal timeout, and an
        # admin read never marks the store down — it only clears the mark
        # when it succeeds.
        version = _baseline_version(mark_down=False)
        snap = read_config()
        return _store_snapshot(snap, generation, version)
    _maybe_check_version()
    with _lock:
        generation = _generation
        if _snapshot and time.monotonic() - _snapshot[0] < ttl:
            return _snapshot[1]
        if time.monotonic() < _store_down_until:
            raise StoreUnreadable("flag store unreadable (cached)")
        # Single-flight (#771): a cold cache used to send every concurrent
        # caller to the store. Join a read already in flight for this
        # generation (one begun before a clear would serve a pre-write view);
        # otherwise lead one.
        flight = _flight
        leader = flight is None or flight.generation != generation
        if leader:
            flight = _flight = _Flight(generation)
    if not leader:
        # The leader's read is bounded per page by STORE_TIMEOUT_S; wait a
        # little longer than a two-page read, then fail closed.
        if not flight.done.wait(STORE_TIMEOUT_S * 3):
            raise StoreUnreadable("flag store read still in flight")
        if flight.error is not None:
            raise flight.error
        assert flight.result is not None
        return flight.result
    try:
        # The version BEFORE the config: the snapshot is then at least as new
        # as the version it is filed under (a write in between only causes
        # one extra reload on the next check). Usually no read at all (a
        # version is already known); when it read and found the store
        # unreachable, fail closed now rather than wait on the config too.
        version = _baseline_version()
        if version is None and store_unreadable():
            raise StoreUnreadable("flag store unreadable (version read)")
        try:
            snap = read_config(timeout=STORE_TIMEOUT_S)
        except _STORE_ERRORS:
            _mark_store_down()  # callers fail closed; nothing re-reads for a while
            raise
        flight.result = snap
        return _store_snapshot(snap, generation, version)
    except BaseException as exc:
        flight.error = exc
        raise
    finally:
        with _lock:
            if _flight is flight:
                _flight = None
        flight.done.set()


def _store_snapshot(snap: Snapshot, generation: int, version: int | None = None) -> Snapshot:
    global _snapshot, _store_down_until, _version, _version_checked
    with _lock:
        _store_down_until = 0.0  # the store answered
        if generation == _generation:  # no clear landed while we were reading
            _snapshot = (time.monotonic(), snap)
            _version, _version_checked = version, time.monotonic()
    # The store answered: a later outage is news again, so let it warn.
    for key in REGISTRY:
        _warned.discard(f"store:{key}")
    return snap


def _mark_store_down() -> None:
    global _store_down_until
    with _lock:
        _store_down_until = time.monotonic() + STORE_UNREADABLE_TTL_S


def _roles_peek(user_id: str) -> tuple[tuple[str, int], ...] | None:
    """This user's cached roles if still fresh, else None. Never reads."""
    with _lock:
        hit = _roles.get(user_id)
        return hit[1] if hit and time.monotonic() - hit[0] < roles_ttl_s() else None


def _user_roles(user_id: str) -> tuple[tuple[str, int], ...]:
    now = time.monotonic()
    with _lock:
        hit = _roles.get(user_id)
        if hit and now - hit[0] < roles_ttl_s():
            return hit[1]
        if now < _store_down_until:
            raise StoreUnreadable("flag store unreadable (cached)")
    # A failed read raises into explain(), which fails closed for THIS
    # user's resolution only: one user's roles read does not mark the whole
    # store down (only a snapshot read does).
    with service_scope():  # #115: part of the flag store (see read_config)
        rows = table("user_roles").select(
            "role_id,roles!inner(display_priority)", filters={"user_id": f"eq.{user_id}"},
            timeout=STORE_TIMEOUT_S,
        ) or []
    out = tuple(
        (str(r["role_id"]), int(((r.get("roles") or {}).get("display_priority")) or 0))
        for r in rows
    )
    with _lock:
        _roles.pop(user_id, None)  # re-inserted last: insertion order = age
        _roles[user_id] = (time.monotonic(), out)
        while len(_roles) > ROLES_CACHE_MAX:
            _roles.pop(next(iter(_roles)))
    return out


def rollout_bucket(key: str, user_id: str) -> float:
    """Stable 0.00–99.99 bucket per (flag, user). Raising the percentage only
    ever adds users: membership at p is a subset of membership at any p' > p."""
    digest = hashlib.sha256(f"{key}:{user_id}".encode()).hexdigest()
    return int(digest[:8], 16) % 10000 / 100


def explain(key: str, user_id: str | None, *, fresh: bool = False,
            _snapshot: Snapshot | Exception | None = None,
            _roles_known: tuple[tuple[str, int], ...] | None = None) -> Resolution:
    """`_snapshot`: a snapshot (or the error reading it) already taken by a
    caller resolving many flags at once, so one outage costs one store read,
    not one per flag. The env override still wins over it. `_roles_known`:
    the user's roles, already resolved by a caller that must not do I/O
    (:func:`cached_explain`)."""
    fd = REGISTRY.get(key)
    if fd is None:
        _warn_once(f"unregistered:{key}", "feature flag %r is not registered; off", key)
        return Resolution("off", "fail_closed", "unregistered flag")
    off = fd.variants[0]

    env = (os.getenv(f"SAPLING_FLAG_{key.upper()}") or "").strip().lower()
    if env:
        if env in fd.variants:
            return Resolution(env, "env_override", f"SAPLING_FLAG_{key.upper()}")
        _warn_once(f"env:{key}:{env}", "SAPLING_FLAG_%s=%r is not a variant of %s; ignored",
                   key.upper(), env, fd.variants)

    def valid(v, step: str, detail: str) -> Resolution:
        if v in fd.variants:
            return Resolution(v, step, detail)
        return Resolution(off, "fail_closed", f"invalid stored variant {v!r} ({step})")

    try:
        if isinstance(_snapshot, Exception):
            raise _snapshot
        snap = _snapshot if _snapshot is not None else _get_snapshot(fresh)
        row = snap.flags.get(key)
        if user_id:
            rules = snap.targets.get(key, [])
            for t in rules:
                if t["target_type"] == "user" and t["target_id"] == user_id:
                    return valid(t["variant"], "user", user_id)
            role_rules = {t["target_id"]: t for t in rules if t["target_type"] == "role"}
            if role_rules:
                roles = _roles_known if _roles_known is not None else _user_roles(user_id)
                held = [(p, rid) for rid, p in roles if rid in role_rules]
                if held:
                    held.sort(key=lambda pr: (-pr[0], pr[1]))
                    rid = held[0][1]
                    return valid(role_rules[rid]["variant"], "role", rid)
            if row and (row.get("rollout_percent") or 0) > 0 and row.get("rollout_variant"):
                if rollout_bucket(key, user_id) < row["rollout_percent"]:
                    return valid(row["rollout_variant"], "rollout", f"{row['rollout_percent']}%")
        if row:
            return valid(row["default_variant"], "default", "stored default")
        return Resolution(off, "default", "no stored configuration")
    except _STORE_ERRORS:
        _warn_once(f"store:{key}", "feature flag store unreadable; %r fails closed", key,
                   exc_info=True)
        return Resolution(off, "fail_closed", STORE_UNREADABLE)
    except Exception as exc:
        # A data/config bug (a malformed target row, ...), not an outage:
        # say what it is, and fail closed for this flag only.
        logger.error("feature flag %r failed to resolve (%s: %s); fails closed",
                     key, type(exc).__name__, exc)
        return Resolution(off, "fail_closed", f"resolution error: {type(exc).__name__}")


def env_override(key: str) -> str | None:
    """The variant `SAPLING_FLAG_<KEY>` forces right now, or None. It wins
    over every stored setting (:func:`explain`), so an admin surface that
    shows the stored default must show this beside it."""
    fd = REGISTRY.get(key)
    env = (os.getenv(f"SAPLING_FLAG_{key.upper()}") or "").strip().lower()
    return env if fd is not None and env in fd.variants else None


def cached_explain(key: str, user_id: str | None) -> Resolution | None:
    """:func:`explain` without any I/O, or None when answering would need a
    store read (a cold snapshot, or a role lookup this user has no fresh
    cache entry for). Safe on an event loop. Inside the unreadable window it
    answers — fail closed — without a read."""
    fd = REGISTRY.get(key)
    if fd is None:
        return explain(key, user_id)  # unregistered: answered without I/O
    env = (os.getenv(f"SAPLING_FLAG_{key.upper()}") or "").strip().lower()
    if env in fd.variants:
        return explain(key, user_id)  # the env override wins before any read
    with _lock:
        cached = _snapshot
        down = time.monotonic() < _store_down_until
    if cached is not None and time.monotonic() - cached[0] < snapshot_ttl_s():
        if _version_due():
            return None  # re-validating against feature_flags_version is a read
        snap = cached[1]
        roles = None
        if user_id and any(t["target_type"] == "role" for t in snap.targets.get(key, [])):
            # Resolved ONCE here and handed to explain(), so a roles entry
            # that expires between the check and the use cannot turn this
            # into a blocking read.
            roles = _roles_peek(user_id)
            if roles is None:
                return None  # would need this user's roles
        return explain(key, user_id, _snapshot=snap, _roles_known=roles)
    if down:
        return Resolution(fd.variants[0], "fail_closed", STORE_UNREADABLE)
    return None


async def resolve_off_loop(cached: Callable[[], T | None], read: Callable[[], T]) -> T:
    """The one way event-loop code reads a flag: ``cached()`` (must do no
    I/O) when it answers, else ``read()`` — which may hit the store, bounded
    by STORE_TIMEOUT_S — in a worker thread. Raises whatever ``read`` or the
    thread hop raises (an executor shut down at teardown): each caller keeps
    its own failure semantics — llm_budget, llm_fallback and the outage
    drill read a failure as off, the tutor router skips the turn."""
    hit = cached()
    if hit is not None:
        return hit
    return await asyncio.to_thread(read)


async def explain_off_loop(key: str, user_id: str | None) -> Resolution:
    """:func:`explain` for code on the event loop (:func:`resolve_off_loop`)."""
    return await resolve_off_loop(
        lambda: cached_explain(key, user_id), lambda: explain(key, user_id),
    )


def flag_variant(key: str, user_id: str | None) -> str:
    return explain(key, user_id).variant


def flag_on(key: str, user_id: str | None) -> bool:
    fd = REGISTRY.get(key)
    return fd is not None and flag_variant(key, user_id) != fd.variants[0]


def last_known_flag_on(key: str, user_id: str | None) -> bool:
    """:func:`flag_on`, except while the flag store is UNREADABLE: then the
    answer comes from the last snapshot this process read (however old)
    instead of the fail-closed default.

    For a flag whose "on" must survive an outage (sec2 M11: `crisis_support`,
    where failing closed would silently stop showing crisis resources the
    owner switched on). It never turns a flag on that the last good read had
    off, and a process that has never read the store still answers off, so
    the default is unchanged. Role targets are read from the per-user cache
    only (no read during an outage); an uncached user resolves as holding no
    role. Every other failure (an unregistered flag, an invalid stored
    variant, a resolution error) still fails closed.
    """
    fd = REGISTRY.get(key)
    if fd is None:
        return False
    resolution = explain(key, user_id)
    if not (resolution.step == "fail_closed" and resolution.detail == STORE_UNREADABLE):
        return resolution.variant != fd.variants[0]
    with _lock:
        stale = _snapshot
    if stale is None:
        return False
    roles = _roles_peek(user_id) if user_id else None
    last = explain(key, user_id, _snapshot=stale[1], _roles_known=roles if roles is not None else ())
    if last.variant != fd.variants[0]:
        _warn_once(f"last_known:{key}", "feature flag store unreadable; %r answers from the "
                   "last snapshot read (%s)", key, last.step)
    return last.variant != fd.variants[0]


def resolved_client_flags(user_id: str | None) -> dict[str, str]:
    """Every client-visible flag from ONE snapshot read. Resolving them one by
    one would retry the store per flag during an outage — 11 timeouts in a
    row on GET /api/flags, while NavFeatureGate keeps flagged pages veiled."""
    try:
        snap: Snapshot | Exception = _get_snapshot()
    except Exception as exc:
        snap = exc
    return {k: explain(k, user_id, _snapshot=snap).variant
            for k, fd in REGISTRY.items() if fd.client_visible}


def store_unreadable() -> bool:
    """Whether the flag store is inside its unreadable window right now — so
    a fail-closed answer just given was an outage, not configuration. GET
    /api/flags reports it (``degraded``) so the client keeps its last-known
    nav flags instead of un-hiding every hidden feature (#771)."""
    with _lock:
        return time.monotonic() < _store_down_until


def require_flag(key: str):
    """Route dependency: 404 when `key` is off for the session user."""
    def _dependency(request: Request) -> None:
        from services.auth_guard import get_session_user_id
        try:
            uid = get_session_user_id(request)
        except HTTPException:
            uid = None
        if not flag_on(key, uid):
            raise HTTPException(status_code=404, detail="Not found")
    return _dependency


#: The backend half of the ``hide_<feature>`` flags (#771): the API routers a
#: hidden feature's pages use, mounted in main.py with
#: ``require_feature_visible``. A hidden feature used to stay fully callable —
#: the flags were enforced only by the frontend nav. Each router is listed
#: under the ONE flag that hides it; ``exempt`` names the (method, path regex)
#: pairs another visible surface still calls, so hiding one feature never
#: breaks another. A ``hide_*`` flag absent here is deliberately not enforced
#: on the API (``NAV_FEATURES_NOT_ENFORCED`` says why).
NAV_FEATURE_API: dict[str, dict[str, tuple[tuple[str, str], ...]]] = {
    "hide_quiz": {
        # Tree and the Study hub show the student's recent attempts.
        "/api/quiz": (("GET", r"/attempts"),),
    },
    # /api/study is the Study hub's own (daily goal + minutes).
    "hide_study": {"/api/flashcards": (), "/api/study-guide": (), "/api/study": ()},
    "hide_calendar": {
        "/api/calendar": (
            # The dashboard's upcoming-deadlines card.
            ("GET", r"/upcoming/[^/]+"),
            # The Study hub's exam tabs and deadlines, and the Flashcards
            # page's exam tags.
            ("GET", r"/all/[^/]+"),
            # The Study hub's "+ Add Exam or Deadline".
            ("POST", r"/save"),
            # The Study hub's Exams and Deadlines editor (edit, remove).
            ("PATCH", r"/assignments/[^/]+"),
            ("DELETE", r"/assignments/[^/]+"),
        ),
    },
    "hide_social": {
        # Friends are on every profile page (ProfileView), not just Social.
        "/api/social": (("*", r"/friends(/.*)?"),),
    },
    "hide_achievements": {
        # The quiz results screen shows the XP/streak delta.
        "/api/gamification": (("GET", r"/me"),),
    },
    # /api/gradescope stays: Settings > Connected accounts manages it.
    "hide_grades": {"/api/gradebook": ()},
    "hide_notetaker": {"/api/notes": ()},
}

NAV_FEATURES_NOT_ENFORCED: dict[str, str] = {
    "hide_tutor": "the quiz Ask panel streams through the tutor's chat/session "
                  "endpoints and the dashboard/tree list sessions; the learning "
                  "loop's /api/learn/loop also serves quiz-ask sessions, Study's "
                  "daily review and the delayed post-test (hide_study gates "
                  "Study's paths of it: NAV_FEATURE_PATHS)",
    "hide_tree": "/api/graph backs the course list every page loads",
    "hide_library": "/api/documents backs the shared upload modal (Calendar) and "
                    "Study's document list",
    "hide_course_planner": "the page is static; it calls no API",
}


#: #866 Z37: paths of a router SHARED by several surfaces that only a hidden
#: feature's page calls — the opposite of an exemption list. Study's daily
#: review (DueQueue) and retention check (RetentionCheck) run on
#: /api/learn/loop, which the Tutor, the quiz Ask panel and the Dashboard also
#: call, so hide_study 404s just these. Left visible on purpose: /review/summary
#: (the Tutor's due pill), /review/active (the loop probe every page runs) and
#: /posttest/due (the Dashboard card and the nav badge read it; whether those
#: should also hide under hide_study is the frontend's F5 call).
NAV_FEATURE_PATHS: dict[str, dict[str, tuple[tuple[str, str], ...]]] = {
    "hide_study": {
        "/api/learn/loop": (
            ("GET", r"/review/next"),
            ("POST", r"/review/answer"),
            ("POST", r"/posttest/(start|answer|shown)"),
        ),
    },
}


def require_feature_paths_visible(flag: str, prefix: str, *, unless=None):
    """Router dependency for NAV_FEATURE_PATHS: 404 on the listed paths when
    the ``hide_<feature>`` flag hides the feature for the session user;
    every other path of the router is untouched. ``unless()`` (no I/O) stands
    the gate aside when it answers True: the learning loop's router passes
    `learning.gate.loop_off_for_everyone`, so a thrown kill switch or a
    forced-off flag gets the loop's 404 with no flag read first
    (docs/learning-loop/invariants.md §9)."""
    gated = tuple(
        (method, re.compile(re.escape(prefix) + pattern + r"/?$"))
        for method, pattern in NAV_FEATURE_PATHS[flag][prefix]
    )

    def _dependency(request: Request) -> None:
        path = request.url.path
        if not any((m == "*" or m == request.method) and rx.match(path) for m, rx in gated):
            return  # not a gated path: no read of any kind
        if unless is not None and unless():
            return
        from services.auth_guard import get_session_user_id
        try:
            uid = get_session_user_id(request)
        except HTTPException:
            uid = None
        if flag_variant(flag, uid) == "on":
            raise HTTPException(status_code=404, detail="Not found")
    return _dependency


def nav_feature_path_gate(prefix: str, *, unless=None) -> list:
    """``include_router(dependencies=...)`` for a shared router: the
    ``require_feature_paths_visible`` gate of every flag that lists paths of
    ``prefix`` in NAV_FEATURE_PATHS."""
    from fastapi import Depends

    return [
        Depends(require_feature_paths_visible(flag, prefix, unless=unless))
        for flag, routers in NAV_FEATURE_PATHS.items()
        if prefix in routers
    ]


def require_feature_visible(flag: str, prefix: str):
    """Router dependency for a ``hide_<feature>`` flag: 404 when the flag hides
    the feature for the session user, except on the ``NAV_FEATURE_API``
    exemptions for ``prefix``. Fail-closed "off" (an unreadable store) means
    visible, exactly as the nav reads it."""
    exempt = tuple(
        (method, re.compile(re.escape(prefix) + pattern + r"/?$"))
        for method, pattern in NAV_FEATURE_API[flag][prefix]
    )

    def _dependency(request: Request) -> None:
        path = request.url.path
        if any((m == "*" or m == request.method) and rx.match(path) for m, rx in exempt):
            return
        from services.auth_guard import get_session_user_id
        try:
            uid = get_session_user_id(request)
        except HTTPException:
            uid = None
        if flag_variant(flag, uid) == "on":
            raise HTTPException(status_code=404, detail="Not found")
    return _dependency


def nav_feature_gate(prefix: str) -> list:
    """``include_router(dependencies=...)`` for the router mounted at
    ``prefix``: the ``require_feature_visible`` gate of the ``hide_*`` flag
    that lists it in NAV_FEATURE_API."""
    from fastapi import Depends

    flag = next(f for f, routers in NAV_FEATURE_API.items() if prefix in routers)
    return [Depends(require_feature_visible(flag, prefix))]
