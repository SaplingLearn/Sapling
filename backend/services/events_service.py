"""Fire-and-forget write path for observability events (issue #116).

Two public helpers — ``log_event`` (analytics / audit / error) and
``log_llm_usage`` (per-call LLM token + cost) — enqueue a row onto a bounded
in-process queue and return immediately. A single daemon worker thread drains
the queue in small batches and inserts through the sanctioned
``db/connection.py::table()`` seam.

Design guarantees:

* **Never adds latency.** The calling thread only builds a dict and does a
  non-blocking ``put``. No DB call happens on the request thread.
* **Never raises into request handling.** Every failure — a full queue, a
  serialization slip, a PostgREST error inside the worker — is caught and
  logged via the stdlib logger. Logging observability data must not break the
  thing being observed.
* **No raw content.** ``log_event(content=...)`` is hashed to a 16-hex
  fingerprint (``content_fp``); the raw string is never enqueued or persisted.
* **Kill switch.** ``EVENTS_LOGGING_ENABLED=false`` turns both helpers into
  no-ops.
* **PostHog mirror (ADR 0028).** ``log_event`` is also the ONE place events
  reach PostHog (``services/observability/posthog_client.mirror_event``): same event name,
  same payload, ``distinct_id`` = the user id, behind the same kill switch,
  and only for users who have not opted out (``analytics_consent``).
  Routes never call PostHog themselves, so there is exactly one taxonomy —
  this one. The mirror is a non-blocking enqueue onto the PostHog seam's own
  queue (consent is decided on its worker, never here) and is inert when
  PostHog is off (tests, E2E, no token). ``log_llm_usage`` likewise mirrors
  each usage row as a content-free ``$ai_generation``.

Cost computation and token-field normalization live in
``services/llm_pricing.py``; this module just persists what it's given.

Event taxonomy (issue #117) — the event types the app emits, pinned in
``EVENT_TAXONOMY`` below. Payloads carry ids/counts/enums only: never raw
text, titles, summaries, full URLs, or timestamps (``created_at`` is a DB
default). Free-text that must be correlatable (chat messages, session topics)
goes through ``content=`` and lands only as a ``content_fp`` fingerprint.

============================  ========  =====================================================
event_type                    category  payload keys
============================  ========  =====================================================
error.4xx / error.5xx         error     path, method, status_code, duration_ms, route (FULL
                                        mounted template, e.g. /api/notes/{note_id}; rows
                                        written before ADR 0028's deploy hold the
                                        router-relative one, e.g. /{note_id} — #699)
                                        (an ANONYMOUS 404 that matched no route is not
                                        recorded, #690)
auth.login                    audit     method ("google" / "test_login")
promo_card.claimed            audit     premium (bool), tier (/card launch cards)
auth.permission_denied        audit     reason, route
document.upload               usage     course_id, offering_id, char_count
document.processed            usage     document_id, category, course_id, char_count
quiz.started                  usage     quiz_id, concept_node_id, num_questions, difficulty,
                                        + prompt dimensions (F6) from the route: blocks,
                                        k_chunks, material_chars, recent_asked,
                                        routing_chars, adaptive; plus, ONLY when the agent
                                        actually called the tool that records them,
                                        digest_present, digest_chars, recent_attempts,
                                        misconceptions
quiz.completed                usage     quiz_id, concept_node_id, score, total, p_delta
quiz.tool_empty               usage     tool, feature, expect, concept_node_id
quiz.rag_uncovered            usage     concept_node_id, reason, course_chunks, k_chunks
quiz.evidence_excluded        system    quiz_id, concept_node_id, question_hash, flags (the
                                        item's lint codes), excluded_by (the codes that kept it
                                        out), correct — a submitted quiz answer kept out of
                                        mastery evidence for an item-flaw code (spec §13 A132)
                                        or, with quiz_item_gates, for a question its gate did
                                        not verify (excluded_by then holds the gate's codes,
                                        A145), or for a key not written from course material
                                        alone (`key_not_course_material` / `key_ungrounded`,
                                        Trov #175); codes and ids only, never the item's text
quiz_v2.session_created       quiz      session_id, length, preset, types, concepts, entry
                                        (logged BEFORE generation, so a session that
                                        never became ready is still counted)
quiz_v2.ready                 quiz      session_id, served, wanted, short, grounded, ms,
                                        and dropped: a count per drop reason
quiz_v2.item_answered         quiz      session_id, item_id, type, outcome, credit, grader,
                                        ms, hints, wager, round, attempt, moved,
                                        unmoved_reason (never the question or the answer)
quiz_v2.ungraded              quiz      session_id, item_id, type, reason (§5.4: a failure
                                        of ours, watched separately from a wrong answer)
quiz_v2.reported              quiz      session_id, item_id, type, reason (never the note)
quiz_v2.completed             quiz      session_id, answered, correct, elapsed_ms
quiz_v2.abandoned             quiz      session_id, answered, total
quiz_v2.generation_failed     quiz      session_id, code, step, dropped (per-reason counts, as ready)
quiz.items_gated              system    questions, grounded, and a count per gate code
                                        (verified / practice / dropped, aligned / misaligned /
                                        alignment_unverified, key_agreed / key_disputed /
                                        key_unsolved / key_unverified / key_not_independent)
                                        — one generation's questions through the quiz item
                                        gates (spec §13 A145); counts only
quiz.misconception_recorded   usage     node_id, wrong_key, question_hash, count — a "Sure"
                                        wrong answer on a verified quiz question recorded a
                                        misconception (spec §13 A146); ids, the plaintext key
                                        and a count only, never the answer
chat.message_sent             usage     mode, session_id (+ content=message -> fingerprint)
note.created                  usage     note_id, course_id, offering_id, has_body
flashcard.generated           usage     card_count, documents_used, weak_concepts_used, via
                                        (topic: /generate | paste | library_doc: /import/generate;
                                        /import/commit persists, it does not emit)
flashcard.reviewed            usage     card_id, rating (1 forgot | 2 hard | 3 easy)
study_guide.generated         usage     guide_id, mode (resume | update | regenerate),
                                        scope_kind, goal, depth, use_history, sources,
                                        sections, sections_written, sections_failed
study_guide.block_regenerated usage     guide_id, block_type
study_guide.check_answered    usage     guide_id, block_id, correct, counted (false = a
                                        repeat answer, which moves no mastery), practice
                                        (true = the guide is not from course material
                                        alone, so no answer moves mastery, Trov #176)
study_guide.saved             usage     guide_id (a guide became saved to the Library;
                                        saving a saved guide again emits nothing)
session.started               usage     session_id, mode, offering_id (+ content=topic -> fingerprint)
session.ended                 usage     session_id, time_spent_minutes, concepts_covered
rag.retrieval_failed          error     course_id, error_type
rag.chunks_dropped            error     doc_id, dropped, total
rag.index_failed              error     doc_id, status (failed | partial), error_type
                                        (an error CLASS or code, never a message),
                                        attempts (#482)
rag.index_recovered           usage     doc_id, attempts, chunk_count — a document that
                                        failed or was stranded, later indexed (#482)
rag.visibility_resync_failed  error     error_type (the Class Intel toggle moved but
                                        course_chunks.visibility was not updated, #629)
rag.relevance_scored          usage     doc_id, course_id (BU code), category, sample
                                        (summary | first_chunk — what was scored), score (cosine
                                        of the upload vs the course's catalog embedding —
                                        observe-only, #628: the data a threshold gets picked from)
rag.embedding_breaker_open    error     reason (auth | billing | failures; billing = the account
                                        cannot pay, e.g. a 402 from depleted Gemini Prepay
                                        credits, Trov #162), trial (a failed half-open trial
                                        re-opened it), error_type (a class, never a message),
                                        status_code, failures, cooldown_s — ONE per open of the
                                        embeddings circuit breaker (spec §13 A128); while open,
                                        retrieval and indexing report failed without calling
system.unevaluated_slot       system    slot, model, reason (pending_claude_eval |
                                        not_evaluated) — an evidence-producing model slot runs a
                                        model outside its evaluated set; once per process per
                                        (slot, model), never blocking (spec §13 A128)
system.slot_not_independent   system    slot, model, independent_of — a slot whose verdict must
                                        come from a different model than another's (A22: the
                                        grader's second opinion; A124: the key solve vs the
                                        drafter) resolves to the same model; once per process
learn.answer_refused          audit     reason (grader_directive / role_marker /
                                        addresses_grader / too_long / disowned_answer), format,
                                        check_item_id, request_id, rubric_items, directives,
                                        role_markers, verdict_tokens, exempted, answer_chars
                                        — a check answer that addressed the grader, or was
                                        longer than GRADER_ANSWER_MAX_CHARS, was not graded
                                        (PKG-05 reopen, spec §6, §13 A33; addresses_grader
                                        only beside an exempted screen flag since the A33
                                        finish); counts only, never the answer
zpd.step                      usage     concept_id, question_hash, phase, channel, band, ceiling,
                                        ceiling_reason, first_attempt_correct, n_attempts,
                                        max_rung_used, rungs[{rung, dwell_ms}],
                                        time_to_first_attempt_ms, time_to_correct_ms,
                                        independent_time_ms, assisted, confidence, fsrs_rating,
                                        p_known_before, p_known_after, r_before, item_difficulty,
                                        earnest_blocked (bool, spec §13 A109);
                                        optional tier, grader_backend (omitted when unknown;
                                        deterministic / gemini / gemini_second / claude /
                                        claude_second / jev — a model grade names the provider
                                        of its slot, spec §13 A116), retrieval ("failed" only:
                                        a teach turn on the step's concept ran with its course
                                        material retrieval failed since the concept's last
                                        check; omitted otherwise, spec §13 A128)
                                        (learning loop PKG-06, spec §6)
zpd.attempt                   usage     session_id, question_hash, band, gate (standard / strict),
                                        rung, since_pose_ms, alone_ms, gate_ms, novel, standard,
                                        strict, counted; optional concept_id — one
                                        hint-unlocking attempt (POST /step/attempt) as judged:
                                        its structured signals, never its text (learning loop
                                        spec §13 A133, A134)
zpd.offer                     usage     accepted, band
zpd.band_adjust               usage     direction, trigger, window_stats
zpd.wheelspin                 error     concept_id, opps, unassisted_next, htc_k, prerequisite_ids
zpd.leak                      error     rung_emitted, ceiling, detector, request_id
zpd.rating                    usage     rating (too_easy / appropriate / too_hard),
                                        checks_since_last
learn.outside_leak            audit     surface (note_chat / note_summary / note_concepts /
                                        flashcards / tutor_artifacts), stage (request: the student's text quoted
                                        posed checks, no model ran / reply: the model's text
                                        stated their keys, withheld / unscanned: the posed items
                                        could not be read), question_hashes, count,
                                        help_recorded, request_id — an AI surface outside the
                                        loop met the student's posed checks (spec §13 A125);
                                        hashes and enums only, never text
decision.made                 usage     decision, backend, request_id, latency_ms, confidence,
                                        fallback, prior — one answered decision of the learning
                                        loop's typed decision seam (PKG-05b, spec §6, §13 A24);
                                        prior=true: answered from a result the caller held (no
                                        model run; PKG-10 match_wrong_reason), backend = its source.
                                        backend = who answered (deterministic / gemini / claude /
                                        jev / function): a model answer names the provider its
                                        slot serves on (spec §13 A116); decision.fallback's
                                        from/to name selections, where the model backend is gemini
decision.shadow               usage     decision, request_id, primary_value, shadow_value,
                                        primary_confidence, shadow_confidence, agreement,
                                        shadow_latency_ms, shadow_input_tokens, error_code —
                                        PKG-15 plumbing, never fired in the series; enums only
decision.fallback             error     decision, from_backend, to_backend, reason (jev_absent
                                        / both_failed / budget = the AI budget cap refused the
                                        call; PKG-15 adds the Jev error enums), request_id
ai.budget_capped              usage     user_id, scope, band, level, spent_usd, cap_usd
learn.probe_done              usage     items, misses (not-correct incl. idk), novice_floor,
                                        skills (node ids) — the probe phase finished (learning
                                        loop PKG-08, spec §6)
learn.plan_approved           usage     concept_ids, n_reviews_first — the student approved a
                                        plan (PKG-08, spec §6)
learn.session_closed          usage     session_id, concepts, misconceptions, has_if_then,
                                        model_written — a loop session's close was stored
                                        (PKG-09, spec §6, §13 A8); counts and bools only
learn.misconception_resolved  usage     node_id, wrong_key, check_item_id, recorded_on, count,
                                        surface (check / probe / review / quiz — a quiz
                                        question's item id is "quiz:<question_hash>", A146),
                                        session_id — a
                                        correct, unassisted answer on an isomorph closed one
                                        open misconception (spec §13 A127); ids, the
                                        plaintext key, a count and enums only
learn.prequestion             usage     session_id, node_id, status (posed / skipped /
                                        answered / superseded / resolved), question_hash,
                                        reason (skipped: no_item / pool_for_checks /
                                        review / proficient / exam_mode), no_idea, format,
                                        difficulty — a segment's ungraded prequestion
                                        (spec §13 A138); never the question or the guess
learn.self_explanation        usage     session_id, node_id, juncture (worked_example /
                                        released_solution / first_correct), status (shown
                                        / replied / skipped), reply_chars — a
                                        self-explanation prompt (spec §13 A139); never the
                                        reply
learn.check_item_reported     usage     course_id, question_hash, reason (wrong_answer /
                                        unclear / not_from_my_course), surface (loop /
                                        review), first, reporters — a student reported a
                                        check item (spec §13 A113, #695); enums only
learn.check_item_quarantined  audit     course_id, question_hash, reporters — reports from
                                        ITEM_REPORT_QUARANTINE_MIN_REPORTERS students held a
                                        check item from its course until staff decide (A123;
                                        A124's hold, code reports_threshold)
learn.check_item_retired      audit     course_id, question_hash, decided_by (admin), items,
                                        students, voided — staff retired a check item
                                        course-wide: its evidence voided, its rows deleted
                                        (A113, A123)
learn.check_item_approved     audit     course_id, question_hash, restored — an admin cleared
                                        a flagged, reported or held check item (A113; restored:
                                        a held one is served again, A123/A124)
learn.multi_concept_served    usage     course_id, question_hash, components (2 or 3), format,
                                        session_id — a loop check posed a multi-concept item
                                        (spec §13 A141, flag multi_concept_items); ids, a
                                        count and an enum only
review.session_started        usage     session_id, offering_id (a daily review session row; never
                                        session.started — it is not a tutor session)
review.served                 usage     kind (flashcard / check), n, budget_min, retention_target
review.graded                 usage     kind, correct, rating
flag.changed                  audit     key, field, before, after
safety.crisis_support_shown   system    surface (services/crisis/support.SURFACES), category
                                        (acute_danger / suicidal_ideation / self_harm), tier
                                        (explicit / mention) — a student message matched the
                                        crisis screen and got the resources card instead of a
                                        model turn. Never the text, not even content_fp; NOT
                                        mirrored to PostHog (docs/safety/crisis-support.md)
account.seed                  audit     major, counts (admin account tools)
account.wipe                  audit     counts
account.copy_push             audit     direction, peer_env, outcome, counts
account.copy_pull             audit     direction, peer_env, outcome, counts
account.export                audit     outcome (internal, peer-initiated)
account.import                audit     outcome, counts (internal, peer-initiated)
account.purge                 audit     outcome (purged | incomplete); purged: days_since_delete,
                                        counts; incomplete: error (exception class). NO user
                                        id (the 30-day purge, services/account_purge.py)
room.join_failed              audit     outcome (not_found | banned) — an invite-code join
                                        refused; never the code tried (P1-03). NOT mirrored
                                        to PostHog
encryption.binding_mismatch   system    table, column, reason (unbound_read | malformed |
                                        unknown_kid | auth_failed), version — a v2 🔒 value
                                        that does not open in the cell it was read from.
                                        No user id, never the value (finding M13)
encryption.legacy_refused     system    table, column, reason (legacy_value | non_string),
                                        version — a v1/plaintext value after legacy reads
                                        were turned off for that table
decision.made                 system    feature, backend (who answered: jev | flash_lite |
                                        function | none), requested, fallback_reason (an
                                        enum-like reason, never a message), model, latency_ms,
                                        floor, answers {key: value, raw ("<invalid>" for
                                        an off-list answer), confidence, defaulted?},
                                        optional shadow {backend, answers, agree {key:
                                        bool|null} | null (null = shadow_same_as_served),
                                        ...}, + caller extras. The tutor router adds
                                        session_id, mode, history_messages, and the model
                                        the turn ACTUALLY ran on: model_tier (fast | smart
                                        | default — default whenever the pref was not
                                        honoured), tutor_model (resolved model name) and
                                        model_pref_requested (the raw request field).
                                        ADR 0027 / #640 / #642.
mcp.connected                 audit     connection_id, client_id, replaced (bool: a live
                                        connection was revoked by this one): a student allowed
                                        Claude on the consent page and the code was redeemed
                                        (services/mcp/); never the client's self-chosen name
mcp.disconnected              audit     connection_id, reason (user | replaced | code_reuse |
                                        refresh_reuse)
mcp.scope_changed             audit     connection_id, scopes (the four switches, booleans),
                                        all_courses (bool), course_count
mcp.tool_called               usage     connection_id, tool, ok, latency_ms, error_code (an enum,
                                        never a message); never the arguments or the result
issue_report.submitted        usage     report_id, source (app | mcp), screenshots (count); an
                                        MCP report adds connection_id, severity, environment,
                                        client (enums). Never the report's text
                                        (services/issue_reports.py)
============================  ========  =====================================================

Note on the two ``rag.*`` error rows (#482): they are ``category="error"``, but
``/api/admin/analytics/errors`` filters on ``event_type like error.*`` and
projects an HTTP shape (path / method / status_code / duration_ms), so these
surface through ``/usage/summary``'s ``by_event_type`` breakdown instead of
that feed. Renaming them into ``error.*`` would put null-path rows in an
HTTP-request table; giving the feed a shape-agnostic projection is the real
fix and is deliberately not done here.
"""

from __future__ import annotations

import asyncio
import logging
import os
import queue
import re
import threading
from typing import Any, Optional

from db.connection import table
from db.scope import runs_as_service
from services import llm_pricing
from services.fingerprint import fingerprint_text
from services.observability import posthog_client
from services.request_context import current_acting_user, current_request_id

logger = logging.getLogger("sapling.events")

# The pinned #117 taxonomy (see the module docstring for payload shapes).
# Shared constant so a rename breaks tests loudly; ``log_event`` deliberately
# does NOT enforce membership — it must stay a cannot-raise sink.
EVENT_TAXONOMY: frozenset[str] = frozenset({
    "error.4xx",
    "error.5xx",
    "auth.login",
    "auth.permission_denied",
    "promo_card.claimed",
    "document.upload",
    "document.processed",
    "quiz.started",
    "quiz.completed",
    # #529/B3: the post-submit context write failed. category="error" so it
    # surfaces in admin analytics — this failure was invisible for months
    # precisely because nothing emitted when the background task died.
    "quiz.context_write_failed",
    # #544/F3: generation failed (agent error, timeout, or every question
    # dropped). Same reasoning: a 502 the student sees should be a 502 an
    # admin can count.
    "quiz.generation_failed",
    # #537/G8: the hero-card snapshot submit now returns inline failed to
    # read, and was swallowed so the submit could still succeed.
    # category="error" for the same reason quiz.context_write_failed is: a
    # swallowed failure with only a log line behind it is how #529 stayed
    # invisible for 51 days in this same handler. Fires at most once per
    # submit, so the /errors feed can carry it without drowning. See the emit
    # site, routes/quiz.py::_gamification_block.
    "quiz.gamification_snapshot_failed",
    # #760: the post-score graph/mastery update failed. Best-effort since
    # the score must always land after the submit claim, so the submit still
    # succeeds — this is what keeps the skipped mastery write countable.
    "quiz.mastery_write_failed",
    # F5: a personalization input returned zero rows for a student who
    # plausibly should have data. Three inputs were silently empty for
    # months (#529's 42P10, the misconceptions offering-id filter, the
    # digest key drift) because nothing distinguished "legitimately empty"
    # from "the query is wrong". This is that distinction, made countable —
    # and countable is the operative word: category="usage", because it
    # fires once per generation for every student in a class whose
    # aggregates exist, and the /errors feed would drown in it (same
    # reasoning as quiz.rag_uncovered; see the emit site in
    # services/tool_signals.py).
    "quiz.tool_empty",
    # E8: generation ran with no course-material grounding. Ungrounded
    # generation is a legitimate mode (a course with nothing indexed), but
    # it used to be indistinguishable from a retrieval that quietly failed.
    # category="usage" for that reason — see the emit site in routes/quiz.py.
    "quiz.rag_uncovered",
    # `quiz.answer_key_served` and `quiz.answer_key_flag_omitted` stood here
    # (#546) to count the `include_answer_key` caller populations while that
    # parameter was being retired. The parameter is deleted, so nothing emits
    # them and they are out of the taxonomy. Historical rows are untouched:
    # the by_event_type rollup aggregates the `events` table, not this set, so
    # the counts that justified the deletion stay readable.
    # Learning-loop spec §13 A132: a quiz answer kept out of mastery evidence
    # because its item carries an excluding item-flaw code
    # (learning/quiz_evidence.py::EVIDENCE_EXCLUDING_FLAGS) — one per such item
    # per submit. category="system": the server's decision about an item, not
    # the student's activity, so the usage rollups leave it out. It is what
    # counts the evidence the linter withheld, and its `correct` split is the
    # measure of the cue (correct rate on cued items against clean ones).
    "quiz.evidence_excluded",
    # Learning-loop spec §13 A145: one generation's questions through the quiz
    # item gates — a count per gate code (verified / practice / dropped and the
    # two halves'). category="system": the server's decision about items. It
    # is what measures the gates' yield and their cost per kept question
    # before the flag is turned on for everyone.
    "quiz.items_gated",
    # Learning-loop spec §13 A146: a "Sure" wrong answer on a verified quiz
    # question whose chosen option is tagged with a misconception key recorded
    # that misconception (one per record). Ids, the plaintext key and a count.
    "quiz.misconception_recorded",
    # Quiz v2 (docs/design/quiz-v2.md §13). Eight events, category "quiz" like
    # the old quiz's, so the admin analytics can compare the two side by side
    # during the rollout — a separate category would hide the comparison the
    # rollout is being judged on. Every payload is counts and enums: the
    # question's text, the student's answer and the model's words are never
    # here (invariant 14), and each builder in
    # services/quiz_v2/telemetry.py is a fixed key set rather than a dict a
    # caller fills in.
    "quiz_v2.session_created",
    "quiz_v2.ready",
    "quiz_v2.item_answered",
    "quiz_v2.ungraded",
    "quiz_v2.reported",
    "quiz_v2.completed",
    "quiz_v2.abandoned",
    "quiz_v2.generation_failed",
    "chat.message_sent",
    "note.created",
    # ADR 0028: flashcard generation (an LLM feature) and review had no event
    # at all — the PostHog wizard's ad-hoc captures surfaced the gap. Added
    # here so BOTH pipelines get them from the one taxonomy.
    "flashcard.generated",
    "flashcard.reviewed",
    # The study-guide redesign: a guide written, one block rewritten, a check
    # question answered, a guide saved to the Library. Ids, counts and enums
    # only, never guide text.
    "study_guide.generated",
    "study_guide.block_regenerated",
    "study_guide.check_answered",
    "study_guide.saved",
    "session.started",
    "session.ended",
    "rag.retrieval_failed",
    "rag.chunks_dropped",
    "rag.relevance_scored",
    # #482: a document that did not finish indexing, and one that later did.
    # Before these, a failed index was a WARNING in a background thread and a
    # healthy-looking documents row; the pair makes the failure rate and the
    # sweeper's recovery rate both countable.
    "rag.index_failed",
    "rag.index_recovered",
    # #629: the Class Intel toggle moved but the resync that applies it to
    # course_chunks.visibility failed. It runs as a post-response
    # BackgroundTask, so without this the student sees the opt-out succeed
    # while their uploads stay in classmates' retrieval, with nothing saying
    # so. Rare and per-user, so category="error" is affordable on the feed.
    "rag.visibility_resync_failed",
    # Learning-loop spec §13 A128: the embeddings circuit breaker opened (an
    # invalid key or a billing failure opens it at once, Trov #162;
    # EMBED_BREAKER_FAILURES service failures in a row otherwise). ONE per
    # open — a refused call emits nothing, so a dead key costs one row per
    # cooldown, not one per tutor turn. category="error".
    "rag.embedding_breaker_open",
    # Spec §13 A128: an evidence-producing model slot (agents/_providers.py::
    # EVIDENCE_SLOTS) resolves to a model outside its evaluated set — an env
    # flip, or a pending-eval slot on claude-* — and one that must differ from
    # another slot's model (A22's second opinion, A124's key solve) does not.
    # Once per process per (slot, model); warn only, never block.
    # category="system": a fact about the process, never a student's activity.
    "system.unevaluated_slot",
    "system.slot_not_independent",
    # Learning loop PKG-04 (spec §6, §13 A8): one check_items agent call (a
    # batch of concepts) or one concept's item write failed — an honest
    # degrade (ADR 0024), category="error"; payload document_id, course_id,
    # reason (exception class name or StorageError). Also an opt-out
    # withdrawal that failed after the response (reason WithdrawalError,
    # document_id and course_id null). Never any item text.
    "learn.check_items_failed",
    # Learning loop PKG-05 reopen (spec §6, §13 A33; CodeRabbit PR #673): the
    # pre-grader guard refused a check answer that addressed the grader (grading
    # directives, role/format markers: no grader run), or the grader reported one
    # (addresses_grader) after its run, or it was over GRADER_ANSWER_MAX_CHARS
    # (too_long) — no evidence for either outcome. category="audit"; payload
    # reason enum, format, check_item_id, request_id and counts (verdict_tokens is
    # a count of a suspicion signal, never a reason). Never the answer text.
    "learn.answer_refused",
    # Learning loop spec §13 A37 (series coordinator's ruling, 2026-09-28): one
    # mc_reason top-up call — a concept a generation pass left below
    # CHECK_ITEM_MC_MIN_PER_CONCEPT stored mc_reason items. category="usage":
    # it counts a designed call, not a failure (a failed call also emits
    # learn.check_items_failed). Payload ids and counts only: document_id,
    # course_id, requested, returned, stored, mc_reason_items. Never item text.
    "learn.check_items_topup",
    # Learning loop spec §13 A113 (#695), A123: a student reported a check item
    # ("usage": a counted student action); ITEM_REPORT_QUARANTINE_MIN_REPORTERS
    # reporters quarantined one (held from its course, nothing deleted);
    # staff retired one (its evidence voided, its rows deleted) or approved one
    # (a hold lifted) — "audit": decisions on content, for staff review
    # (the admin review queue at /admin/check-items lists what is still open).
    # Payloads: course_id, question_hash (a sha256, never the prompt), and enums
    # and counts only — reason / surface / first / reporters; reporters;
    # decided_by / items / students / voided; restored.
    "learn.check_item_reported",
    "learn.check_item_quarantined",
    "learn.check_item_retired",
    "learn.check_item_approved",
    # Learning loop spec §13 A141 (flag multi_concept_items): a loop check posed
    # a multi-concept item — the admin report's "served". category="usage".
    # Payload: course_id, question_hash (a sha256), components (a count),
    # format and session_id. Never item text.
    "learn.multi_concept_served",
    # Learning loop series PKG-06 (spec §6): the ZPD policy layer's log. Emitted
    # by learning/zpd_events.py only; nothing fires them until PKG-07 wires
    # the loop tutor. Payloads are ids/counts/enums — the question_hash is a
    # sha256, never the prompt. wheelspin and leak are category="error": a
    # stuck student and a revealed answer are both things an admin must count.
    "zpd.step",
    "zpd.offer",
    "zpd.band_adjust",
    "zpd.wheelspin",
    "zpd.leak",
    "zpd.reveal",  # PKG-14 (spec §13 A88): a served turn stated open posed items' answers
    "zpd.rating",
    # Learning-loop spec §13 A133, A134: one hint-unlocking attempt as judged —
    # the time alone with the latest help, novelty, what the standard and the
    # strict rule say, and whether it counted. Never the attempt's text.
    "zpd.attempt",
    # Learning-loop spec §13 A125: the leak family's event for the AI surfaces
    # OUTSIDE the loop (services/integrity_guard.py — the notes chat, summary and
    # concepts, the flashcard generators). stage `request`: the student's text
    # quoted their posed checks, so no model ran; `reply`: the model's text
    # stated their keys, so it was withheld; `unscanned`: the posed items could
    # not be read. Never zpd.leak / zpd.reveal: nothing here was served, so it
    # moves neither the zero-leak gate nor the launch watch (spec §11.7).
    # category="audit" (as learn.answer_refused); hashes and enums only.
    "learn.outside_leak",
    # Learning loop PKG-05b (spec §6, §13 A24): the typed decision seam
    # (services/decisions.py). `made` = one answered decision, with the backend
    # that answered; `fallback` = served by another backend (reason jev_absent)
    # or by none (both_failed: nothing is recorded for either outcome; budget: the AI
    # budget cap refused the call before any run, spec §13 A39);
    # `shadow` = PKG-15 plumbing, never fired in the series. Payloads carry
    # ids, enums and numbers only — never state text.
    "decision.made",
    "decision.shadow",
    "decision.fallback",
    # PKG-06b (spec §6, §13 A20): a per-student AI cap was hit. category="usage": it fires at
    # most once per user/scope/level/day, but for many students at once near a price change;
    # the /errors feed must not drown in it.
    "ai.budget_capped",
    # PKG-08: probe finished (items/misses/novice_floor/skills) and the
    # student approved a plan (concept_ids/n_reviews_first). Emit coverage
    # lives in test_learning_probe_planner.py.
    "learn.probe_done",
    "learn.plan_approved",
    # PKG-09: a loop session's close was stored. Counts and bools only (never the
    # summary text); model_written is the ADR 0024 degrade signal (spec §13 A8).
    "learn.session_closed",
    # Learning-loop spec §13 A127: a correct, unassisted answer on an isomorph
    # closed one of the student's open misconceptions (one event per closed row,
    # after the grade's flush and claimed save; learning/misconceptions.py
    # resolve_after_grade). Payload ids, the plaintext key, a count and enums only:
    # node_id, wrong_key, check_item_id (the answered item), recorded_on (the item
    # it was recorded on), count, surface (check / probe / review), session_id.
    "learn.misconception_resolved",
    # Learning-loop spec §13 A138: the segment prequestion's lifecycle — posed,
    # skipped (with its reason), answered (no_idea), superseded, resolved.
    # Payload ids, the item's hash, enums and counts only (never the question
    # or the guess, which is stored encrypted in learning_prequestions).
    "learn.prequestion",
    # Learning-loop spec §13 A139: a self-explanation prompt shown, replied (with
    # reply_chars) or skipped. Payload ids, enums and a count only (never the
    # reply, which is stored encrypted in learning_self_explanations).
    "learn.self_explanation",
    # Learning loop PKG-12: the daily review queue. `served` once per kind in
    # a built queue (n = how many), `graded` per answer. Reviews are evidence,
    # so `graded` is the countable twin of the node_mastery_events row.
    "review.session_started",
    "review.served",
    "review.graded",
    # #620: admin feature-flag change (audit).
    "flag.changed",
    # Admin account tools: seed by major / wipe / copy between environments
    # (routes/admin_accounts.py, admin_account_sync.py, internal_account_sync.py).
    "account.seed",
    "account.wipe",
    "account.copy_push",
    "account.copy_pull",
    "account.export",
    "account.import",
    "account.purge",
    # Security review P1-03: an invite-code join refused (no such code, or
    # the student was removed from that room). category="audit"; payload
    # outcome only, never the code that was tried. Counted per user, it is
    # what makes guessing at room codes visible. NOT mirrored to PostHog.
    "room.join_failed",
    # #640/#642 (ADR 0027): one row per typed-decision call — the answers, the
    # backend that actually served them, and (in shadow mode) the second
    # backend's answers plus per-key agreement. category="system": the server
    # emits it about a chat turn (the turn itself is chat.message_sent), so it
    # must not count as the student's activity in the usage rollups. It is
    # the dataset the routing-accuracy and Jev-agreement reviews are run over.
    # docs/safety/crisis-support.md: a student message matched the crisis
    # screen and got the resources card instead of a model turn
    # (services/crisis/support.py). category="system", like decision.made:
    # the server emits it about a turn, so it is not counted as activity.
    # Payload surface / category / tier: enums only; never the message,
    # never even a content fingerprint. NOT mirrored to PostHog
    # (posthog_client._NOT_MIRRORED says why).
    "safety.crisis_support_shown",
    # #115 (RLS step 2, db/scope.py): the user-scoped PostgREST client under
    # the `db_user_scope` flag. category="system", ids/counts/table + route
    # template only, never row content. They are the staging rollout's
    # signals (docs/security/rls-step2-plan.md §6.2):
    # - db.unscoped_query: shadow/enforce, a request with no session subject
    #   reached the DB from a path not marked service (an unmarked public
    #   route; enforce refuses it with a 500);
    # - db.rls_shadow_divergence: shadow, a sampled read re-run as the
    #   student returned a different row count / id set (or failed) than the
    #   service-role read the student was actually served;
    # - db.rls_denied: enforce, PostgREST refused a user-scoped call (403:
    #   an RLS WITH CHECK or a missing grant); the request answers 404.
    # Payload: table, route, mode, plus (since the shadow report, db/scope_report.py)
    # kind (fewer_rows | more_rows | different_ids | error | write_other_user |
    # no_subject | denied), method, op, status/code (PostgREST's code, never its
    # message), service_count/scoped_count. Read back by
    # GET /api/admin/analytics/db-scope (docs/security/db-user-scope-rollout.md).
    "db.unscoped_query",
    "db.rls_shadow_divergence",
    "db.rls_denied",
    # Finding M13 (docs/security/encryption-aad-plan.md, services/encryption.py):
    # a 🔒 value refused at read. category="system", NO user id (the decrypt
    # seam does not know one), payload table / column / reason / version only:
    # never the value, the plaintext or the row key.
    # - encryption.binding_mismatch: a v2 value did not open in the cell it
    #   was read from (moved, swapped, tampered, unbound read, unknown kid);
    # - encryption.legacy_refused: a v1 or plaintext value read after legacy
    #   reads were turned off for that table (plaintext injection).
    "encryption.binding_mismatch",
    "encryption.legacy_refused",
    # Sapling MCP (Trov #163/#164, services/mcp/events.py): ids, enums,
    # booleans and counts only, never a note, a title or a tool argument.
    "mcp.connected",
    "mcp.disconnected",
    "mcp.scope_changed",
    "mcp.tool_called",
    "issue_report.submitted",
})

#: Category for rows the SERVER emits about a request (e.g. decision.made, one
#: per routed chat turn) rather than something the user did. Attributed to the
#: user (user_id) so it joins to their turn, but routes/admin_analytics.py's
#: usage rollups exclude it — it is not activity. The other categories are
#: usage | audit | error (0035; the column has no CHECK constraint).
SYSTEM_CATEGORY = "system"

# Tunables (env-driven). Read at queue-construction time so tests can shrink
# the queue via reset_for_tests(maxsize=...).
_DEFAULT_QUEUE_MAX = int(os.getenv("EVENTS_QUEUE_MAX", "10000"))

# Batch flush parameters: drain up to _BATCH_MAX rows or wait _FLUSH_INTERVAL
# seconds, whichever comes first.
_BATCH_MAX = 50
_FLUSH_INTERVAL = 1.0

# ── Module state ────────────────────────────────────────────────────────────

_queue: "queue.Queue[dict]" = queue.Queue(maxsize=_DEFAULT_QUEUE_MAX)
_dropped = 0
_dropped_lock = threading.Lock()

_worker: Optional[threading.Thread] = None
_worker_lock = threading.Lock()
_stop = threading.Event()
#: Held while a batch is in flight (taken off the queue AND being inserted), by
#: the worker and by flush_now. shutdown() takes it after its join, so a join
#: that times out mid-insert waits for that batch instead of racing it and
#: letting the process exit under it (#771).
_flush_lock = threading.RLock()
#: True once shutdown() has drained the queue: nothing drains it any more, so a
#: late row (a producer thread that outlived its loop) is inserted inline
#: instead of being queued into a dead queue. Flipped under _state_lock, which
#: every enqueue takes, so a row is either queued before the final drain or
#: sees the flag — never queued after it.
_closed = False
_state_lock = threading.Lock()
_late_dropped = 0
#: Bounds on the shutdown waits: the worker's join, then the in-flight batch.
_SHUTDOWN_JOIN_S = 2.0
_SHUTDOWN_FLUSH_WAIT_S = 10.0


def _logging_enabled() -> bool:
    """Read the kill switch each call so it can be toggled at runtime / in tests."""
    return os.getenv("EVENTS_LOGGING_ENABLED", "true").strip().lower() not in {
        "false", "0", "no", "off",
    }


# ── Public API ──────────────────────────────────────────────────────────────


def log_event(
    event_type: str,
    *,
    category: str,
    user_id: str | None = None,
    request_id: str | None = None,
    payload: dict | None = None,
    content: str | None = None,
) -> None:
    """Enqueue a row for the ``events`` table. Never raises, never blocks.

    ``content`` is fingerprinted to ``content_fp`` (16 hex chars); the raw
    string is hashed here and immediately dropped — it never enters the queue.
    """
    if not _logging_enabled():
        return
    # Resolved ONCE: the row and the PostHog mirror must carry the same id.
    if request_id is None:
        request_id = current_request_id()
    try:
        row = {
            "event_type": event_type,
            "category": category,
            "user_id": user_id,
            "request_id": request_id,
            "payload": payload or {},
            "content_fp": fingerprint_text(content, length=16) if content else None,
        }
        _enqueue("events", row)
    except Exception:  # pragma: no cover - defensive; enqueue is already guarded
        logger.exception("log_event failed; event dropped")
    # Mirror AFTER the DB enqueue and outside its try, so a PostHog slip can
    # never cost the row in our own table. mirror_event never raises either.
    try:
        posthog_client.mirror_event(
            event_type,
            category=category,
            user_id=user_id,
            request_id=request_id,
            payload=payload,
        )
    except Exception:  # pragma: no cover - defensive; mirror_event is guarded  # noqa: BLE001
        logger.debug("PostHog mirror failed; event not mirrored", exc_info=True)


def _warn_zero_token_usage(
    usage: Any, requests: int | None, *, feature: str, task: str | None, model: str,
) -> None:
    """Make a real call that reports no tokens loud (#689).

    A real model that made at least one request always bills tokens, so a
    zero count means usage extraction broke below us (#689: a genai-prices
    release pydantic-ai 1.x could not read, swallowed inside pydantic-ai).
    The row still lands, at $0, and every cost rollup and AI budget cap
    under-reads. Function mode reports zeros by design, so it stays quiet.
    Lives here, on the one llm_usage write path, so every writer is covered.
    """
    from agents._providers import model_mode

    if model_mode() != "real":
        return
    if requests is None:
        raw = usage.get("requests") if isinstance(usage, dict) else getattr(usage, "requests", 0)
        requests = int(raw or 0)
    if requests and not llm_pricing.normalize_usage(usage)["total_tokens"]:
        logger.warning(
            "LLM call made %d model request(s) but reported 0 tokens "
            "(task=%s feature=%s model=%s); llm_usage cost and AI budget caps "
            "will under-read (#689)",
            requests,
            task,
            feature,
            model,
        )


def build_llm_usage_row(
    *,
    feature: str,
    task: str | None,
    model: str,
    usage: Any,
    provider: str | None = None,
    user_id: str | None = None,
    request_id: str | None = None,
    cached_tokens: int | None = None,
    thinking_tokens: int | None = None,
    session_id: str | None = None,
    requests: int | None = None,
) -> dict:
    """Prepare the canonical usage/pricing row without writing or enqueueing.

    ``request_id`` is explicit here: callers choose their context fallback.
    This helper preserves the permissive analytics normalization contract;
    protected financial receipts must additionally validate completeness.
    ``provider`` defaults to the label the served ``model`` implies
    (``llm_pricing.usage_provider``, ADR 0030). The prompt-cache reads/writes a
    pydantic-ai ``RunUsage`` reports are priced with the explicit
    ``cached_tokens`` (A21); with no explicit count, the measured cache reads
    are what the row records as ``cached_tokens``.
    """
    tokens = llm_pricing.normalize_usage(usage)
    cache_read, cache_write = llm_pricing.cache_usage(usage)
    return {
        "user_id": user_id,
        "request_id": request_id,
        "feature": feature,
        "task": task,
        "model": model,
        "provider": provider or llm_pricing.usage_provider(model),
        "prompt_tokens": tokens["prompt_tokens"],
        "completion_tokens": tokens["completion_tokens"],
        "total_tokens": tokens["total_tokens"],
        "cached_tokens": cached_tokens if cached_tokens is not None else (cache_read or None),
        "thinking_tokens": thinking_tokens,
        "session_id": (session_id or "").strip() or None,
        "cost_usd": llm_pricing.cost_usd(
            model, tokens["prompt_tokens"], tokens["completion_tokens"],
            cached_tokens=cached_tokens,
            cache_read_tokens=cache_read, cache_write_tokens=cache_write,
            requests=requests or llm_pricing.request_count(usage),
        ),
    }


def log_llm_usage(
    *,
    feature: str,
    task: str | None,
    model: str,
    usage: Any,
    provider: str | None = None,
    user_id: str | None = None,
    request_id: str | None = None,
    cached_tokens: int | None = None,
    thinking_tokens: int | None = None,
    session_id: str | None = None,
    requests: int | None = None,
    course_id: str | None = None,
) -> None:
    """Enqueue a row for the ``llm_usage`` table. Never raises, never blocks.

    ``usage`` is any Pydantic AI / Gemini usage object (or dict); it is
    normalized here and the cost computed from ``llm_pricing.MODEL_PRICING``
    (``cost_usd = NULL`` for unpriced models). ``provider`` defaults to the
    label the served ``model`` implies (``llm_pricing.usage_provider``).
    ``requests`` is how many model calls the row bills; omitted, it is read
    off ``usage.requests`` (Pydantic AI's RunUsage carries it). Writers whose
    usage shape has no such field (the Jev decision row) pass it.

    ``cached_tokens`` / ``thinking_tokens`` (spec §13 A21) land on every row,
    ``None`` when unmeasured, and cached input is billed at the cached rate.
    ``session_id`` (PKG-14b, spec §13 A92) is the loop session the run belonged
    to, ``None`` (never blank) when the run site knew none; ``course_id``
    (spec §13 A137) the course it served, the same way.

    ``user_id`` omitted (None) attributes the row to the ACTING user (#119):
    the request's session user, or the student a job handler runs for
    (``request_context.current_acting_user``). Without that, the upload
    pipeline, concept scans and vision OCR wrote anonymous rows that neither
    the per-user rollups nor the per-user LLM budget could count. The PostHog
    mirror below gets the same id; its consent check (worker side) still
    drops a student who opted out, and a request's DNT/GPC still drops it.
    """
    try:
        _warn_zero_token_usage(usage, requests, feature=feature, task=task, model=model)
    except Exception:  # noqa: BLE001 - the zero-token check is telemetry; it never fails the usage row
        logger.debug("log_llm_usage: zero-token check slipped", exc_info=True)
    if not _logging_enabled():
        return
    if request_id is None:
        request_id = current_request_id()
    if user_id is None:
        user_id = current_acting_user()
    try:
        row = build_llm_usage_row(
            feature=feature, task=task, model=model, usage=usage, provider=provider,
            user_id=user_id, request_id=request_id,
            cached_tokens=cached_tokens, thinking_tokens=thinking_tokens,
            session_id=session_id, requests=requests,
        )
        # spec §13 A137: on every enqueued row (a bulk insert needs one key set,
        # PGRST102), never in build_llm_usage_row: a checklist receipt is that
        # row, and checklist_budget_reconcile admits only its fixed keys.
        row["course_id"] = (course_id or "").strip() or None
        _enqueue("llm_usage", row)
    except Exception:  # pragma: no cover - defensive
        logger.exception("log_llm_usage failed; row dropped")
        return
    _after_llm_usage_recorded(row)


def note_written_llm_usage(row: dict) -> None:
    """What `log_llm_usage` does after it queues a row, for a usage row its
    writer committed to llm_usage itself — the topic checklist's receipt, which
    `checklist_budget_reconcile` writes with the cache in one transaction
    (#866 Z54). The row is never queued again. It lands whatever the logging
    kill switch says, so the run's budget hold is always settled; the PostHog
    mirror rides that switch, as log_llm_usage's does. Never raises."""
    if not isinstance(row, dict):
        return
    _settle_budget_hold(row.get("user_id"))
    if _logging_enabled():
        _mirror_ai_generation(row)


def _after_llm_usage_recorded(row: dict) -> None:
    """A queued row on its way into llm_usage: settle the run's budget
    reservation and send the PostHog mirror. Never raises."""
    _settle_budget_hold(row.get("user_id"))
    _mirror_ai_generation(row)


def _settle_budget_hold(user_id: str | None) -> None:
    # The run's real usage is on its way into llm_usage: stop counting its
    # budget reservation once that has had time to land (sec2 M4).
    try:
        from services import llm_budget

        llm_budget.note_usage_recorded(user_id)
    except Exception:  # pragma: no cover - defensive  # noqa: BLE001
        logger.debug("log_llm_usage: budget settle slipped", exc_info=True)


def _mirror_ai_generation(row: dict) -> None:
    # ADR 0028: the PostHog LLM-analytics mirror of the same row — a
    # privacy-mode $ai_generation (model, tokens, cost, trace id; never
    # content), behind the same kill switch, queued for the consent worker.
    user_id = row.get("user_id")
    try:
        posthog_client.capture_ai_generation(
            user_id=user_id,
            model=row["model"],
            provider=row["provider"],
            input_tokens=row["prompt_tokens"],
            output_tokens=row["completion_tokens"],
            cost_usd=row["cost_usd"],
            request_id=row.get("request_id"),
            feature=row["feature"],
            task=row.get("task"),
        )
    except Exception:  # pragma: no cover - defensive; the capture is guarded  # noqa: BLE001
        logger.debug("PostHog $ai_generation mirror failed", exc_info=True)


# ── Enqueue + drop accounting ───────────────────────────────────────────────


def _enqueue(table_name: str, row: dict) -> None:
    global _dropped
    with _state_lock:
        closed = _closed
        if not closed:
            try:
                _queue.put_nowait({"table": table_name, "row": row})
                return
            except queue.Full:
                pass
    if closed:
        _insert_late(table_name, row)
        return
    # The queue is full.
    with _dropped_lock:
        _dropped += 1
        n = _dropped
    # Throttle: warn on the first drop and every 1000th thereafter so a
    # sustained overflow doesn't flood the logs.
    if n == 1 or n % 1000 == 0:
        logger.warning(
            "events queue full (max=%d); dropped %d event(s) so far",
            _queue.maxsize, n,
        )


@runs_as_service  # #115: same as _flush_batch
def _insert_late(table_name: str, row: dict) -> None:
    """A row logged after shutdown() drained the queue. Off an event loop (a
    worker thread finishing after its loop was cancelled) it is inserted
    inline — that thread is not serving anyone. ON a loop, blocking is not
    allowed, so it is dropped and counted, loudly. Never raises."""
    global _late_dropped
    try:
        asyncio.get_running_loop()
    except RuntimeError:
        try:
            table(table_name).insert([row])
        except Exception:  # noqa: BLE001 - a late row after shutdown is logged and dropped, never raised
            logger.warning("late %s row after events shutdown failed to insert",
                           table_name, exc_info=True)
        return
    with _dropped_lock:
        _late_dropped += 1
        n = _late_dropped
    if n == 1 or n % 100 == 0:
        logger.warning(
            "events logged on an event loop after shutdown; dropped %d so far", n,
        )


def dropped_count() -> int:
    """Number of events dropped due to queue overflow (test/metrics hook)."""
    return _dropped


# ── Flush ───────────────────────────────────────────────────────────────────


#: Columns a deploy may reach before their migration (PKG-14b; the
#: graph_service._JOURNAL_OPTIONAL_COLUMNS idiom). An insert error that NAMES one
#: as unknown — PGRST204 "Could not find the '<col>' column of '<table>'" or
#: 42703 'column "<col>" of relation … does not exist' — drops exactly that
#: column from the batch and retries once, so a code-before-migration deploy
#: loses no llm_usage row (every $/token budget cap reads them). Any other error
#: keeps every column and takes the per-row salvage below. PostgREST names one
#: unknown column per error, so a retry that names another drops it too, once
#: per optional column at most. `course_id` is spec §13 A137's.
_OPTIONAL_COLUMNS: dict[str, tuple[str, ...]] = {"llm_usage": ("session_id", "course_id")}


def _error_text(exc: BaseException) -> str:
    """The exception's message plus, for db.connection's httpx.HTTPStatusError
    (whose message omits the body), the PostgREST error body that names the
    column — graph_service._error_text's rule, kept local (no import cycle)."""
    text = str(exc)
    try:
        body = exc.response.text  # type: ignore[attr-defined]
    except Exception:  # noqa: BLE001 - formats an error for the log; never masks the error it is describing
        return text
    return f"{text} {body}" if isinstance(body, str) else text


def _unknown_optional_columns(table_name: str, exc: BaseException) -> list[str]:
    text = _error_text(exc)
    return [
        column
        for column in _OPTIONAL_COLUMNS.get(table_name, ())
        if re.search(
            rf"['\"]{column}['\"]\s+column\b|\bcolumn\s+['\"]?{column}['\"]?(?!\w)", text
        )
    ]


def _insert_without_unknown_columns(
    table_name: str, rows: list[dict], exc: BaseException
) -> tuple[bool, list[dict]]:
    """Retry a failed bulk insert without each optional column an error names as
    unknown, until it succeeds or an error names none not yet dropped (bounded:
    every retry drops at least one more optional column). Returns (inserted,
    the rows as last tried)."""
    dropped: set[str] = set()
    error = exc
    while True:
        unknown = [c for c in _unknown_optional_columns(table_name, error) if c not in dropped]
        if not unknown:
            return False, rows
        dropped.update(unknown)
        logger.warning(
            "events insert for table %r named unknown column(s) %s (migration "
            "not applied yet?); retrying %d row(s) without them",
            table_name, unknown, len(rows),
        )
        rows = [{k: v for k, v in row.items() if k not in dropped} for row in rows]
        try:
            table(table_name).insert(rows)
            return True, rows
        except Exception as retry:  # noqa: BLE001 - the retry's failure is returned to the caller's accounting, not raised
            error = retry


@runs_as_service  # #115: events/llm_usage are service-only; usually the worker thread, but flush_now/late inserts can run in a request
def _flush_batch(items: list[dict]) -> None:
    """Insert a batch grouped by table. Errors are swallowed + logged.

    A failed bulk insert first drops an optional column the error names as
    unknown (``_OPTIONAL_COLUMNS``) and retries; otherwise it falls back to
    inserting that table's rows one at a time, so a single poison row can't
    take its whole batch down with it.
    """
    if not items:
        return
    grouped: dict[str, list[dict]] = {}
    for item in items:
        grouped.setdefault(item["table"], []).append(item["row"])
    for table_name, rows in grouped.items():
        try:
            table(table_name).insert(rows)
        except Exception as exc:  # noqa: BLE001 - events are telemetry: a failed bulk insert degrades to row-by-row
            inserted, rows = _insert_without_unknown_columns(table_name, rows, exc)
            if inserted:
                continue
            logger.info(
                "events bulk insert failed for table %r (%d row(s)); "
                "retrying rows individually",
                table_name, len(rows), exc_info=True,
            )
            _flush_rows_individually(table_name, rows)


@runs_as_service  # #115: same as _flush_batch
def _flush_rows_individually(table_name: str, rows: list[dict]) -> None:
    """Per-row salvage after a failed bulk insert: only the rows that
    individually fail are dropped (logged per-row at debug, plus one warning
    with the drop count). Never raises — same contract as _flush_batch."""
    dropped = 0
    for row in rows:
        try:
            table(table_name).insert([row])
        except Exception:  # noqa: BLE001 - events are telemetry: a row that will not insert is counted and dropped
            dropped += 1
            logger.debug(
                "events row insert failed for table %r; row dropped",
                table_name, exc_info=True,
            )
    if dropped:
        logger.warning(
            "events flush dropped %d of %d row(s) for table %r after per-row retry",
            dropped, len(rows), table_name,
        )


def flush_now() -> None:
    """Synchronously drain the queue on the calling thread.

    Test-only determinism hook (and used by ``shutdown()``): pulls everything
    currently queued and inserts it, so tests never race the worker thread.
    """
    with _flush_lock:
        _drain_unlocked()


# ── Background worker lifecycle ─────────────────────────────────────────────


def _worker_loop() -> None:
    """Drain-and-insert loop: batch up to _BATCH_MAX rows or _FLUSH_INTERVAL."""
    while not _stop.is_set():
        batch: list[dict] = []
        try:
            batch.append(_queue.get(timeout=_FLUSH_INTERVAL))
        except queue.Empty:
            continue
        with _flush_lock:
            while len(batch) < _BATCH_MAX:
                try:
                    batch.append(_queue.get_nowait())
                except queue.Empty:
                    break
            _flush_batch(batch)


def start_worker() -> None:
    """Start the daemon drain thread (idempotent).

    Called from the FastAPI lifespan in production. Unit tests deliberately do
    not call this — they use ``flush_now()`` for deterministic draining.
    """
    global _worker, _closed
    with _state_lock:
        _closed = False  # a (re)started process accepts rows into the queue again
    with _worker_lock:
        if _worker is not None and _worker.is_alive():
            return
        _stop.clear()
        _worker = threading.Thread(
            target=_worker_loop, name="sapling-events-worker", daemon=True,
        )
        _worker.start()


def shutdown() -> None:
    """Stop the worker and flush anything still queued (called on app shutdown).

    Ordered so no row is lost to the shutdown itself (#771): stop the worker
    (bounded join); close the queue, so a row logged from here on is inserted
    inline rather than queued where nothing drains it; then drain under the
    flush lock, which a join that timed out mid-insert waits on (bounded) so
    the worker's in-flight batch lands before the process exits. Idempotent.
    """
    global _worker, _closed
    _stop.set()
    worker = _worker
    if worker is not None:
        worker.join(timeout=_SHUTDOWN_JOIN_S)
    with _state_lock:
        _closed = True
    got = _flush_lock.acquire(timeout=_SHUTDOWN_FLUSH_WAIT_S)
    if not got:
        logger.warning(
            "events worker still inserting after %.0fs; draining the rest alongside it",
            _SHUTDOWN_FLUSH_WAIT_S,
        )
    try:
        _drain_unlocked()
    finally:
        if got:
            _flush_lock.release()
    if worker is not None:
        # A worker that had taken a row off the queue just before the drain
        # finishes that one batch and exits (it re-checks _stop per batch).
        worker.join(timeout=_SHUTDOWN_JOIN_S)
    _worker = None


def _drain_unlocked() -> None:
    items: list[dict] = []
    while True:
        try:
            items.append(_queue.get_nowait())
        except queue.Empty:
            break
    _flush_batch(items)


# ── Test hook ────────────────────────────────────────────────────────────────


def reset_for_tests(maxsize: int | None = None) -> None:
    """Reset queue, counters, and one-time-warning state between tests.

    Wired into an autouse fixture in ``tests/conftest.py`` so no test leaks
    queued rows or a tripped drop-counter into the next.
    """
    global _queue, _dropped, _worker, _closed, _late_dropped
    _stop.set()
    if _worker is not None:
        _worker.join(timeout=1.0)
        _worker = None
    _stop.clear()
    _queue = queue.Queue(maxsize=maxsize if maxsize is not None else _DEFAULT_QUEUE_MAX)
    with _state_lock:
        _closed = False
    with _dropped_lock:
        _dropped = 0
        _late_dropped = 0
    llm_pricing._warned_models.clear()
