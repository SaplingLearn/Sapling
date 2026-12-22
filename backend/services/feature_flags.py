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

A COLD read is bounded twice over: concurrently, one caller (the "leader")
reads the store for the whole process and the rest wait on its result
(`_Flight`, #771), so N cold callers cost one read, not N; and in wall-clock
time, the leader's whole fill — the version row and every page of both config
tables — spends one STORE_DEADLINE_S budget (#725), after which it gives up
as an outage. Both halves fail CLOSED (variants[0], "off"), which is the safe
side for a flag gating an unfinished feature, and `last_known_flag_on` is the
documented exception for a flag whose "on" is itself the protection.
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
    ("tutor", "Tutor"), ("quiz", "Quiz"), ("study", "Study"),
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


STEPS = ("env_override", "fail_closed", "user", "role", "rollout", "default")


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
    # The guided onboarding. Setup (frontend/src/components/onboarding: flow.ts,
    # useGuidedFlow.ts) leaves out its two explainer screens; then, on the
    # dashboard, a new student's "Getting started" card
    # (components/dashboard/GettingStarted.tsx) takes today's plan's place
    # until closed, and each of its steps opens its page with a short tour
    # (components/tour). Settings > Preferences can bring the card back.
    # Frontend only; no API reads it. Off: all of it as before.
    FlagDef("guided_onboarding", ("off", "on"),
            "The guided onboarding: setup without its two explainer screens, "
            "then a Getting started card on a new student's dashboard whose "
            "steps open their pages with a short tour. "
            "Off: the classic flow and today's plan.", True),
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
    # #119: per-user daily AI spend budget in USD (services/llm_budget.py),
    # checked at the model chokepoint before an agent run starts. Per user, so
    # role rules and rollouts apply. Limits come from the student's AI plan
    # (ai_tiers + user_ai_plans, edited at /api/admin/llm). Server-only.
    # Kill switch: SAPLING_FLAG_LLM_BUDGET=off.
    FlagDef("llm_budget", ("off", "on"),
            "Refuse new AI runs (429) for a student who has spent today's AI "
            "limit in USD (their AI plan: Free / Plus / Pro tier, or a per-user "
            "override).", False),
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
    # itself (services/document_jobs.py) and the upload's index-then-draft
    # check-item chain (services/check_item_jobs.py).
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
    # The tutor screenshots' orphan sweep (services/tutor_screenshot_sweeper.py),
    # resolved globally at the start of every pass. Seeded "on" by
    # 20261222050703_screenshot_sweep_flag.sql; switching it off (or SAPLING_FLAG_SCREENSHOT_SWEEP=off)
    # is the kill switch. It deletes bucket objects every pass, which is why it
    # has a switch at all; what it can reach is only uploads no turn ever
    # carried. Server-only.
    FlagDef("screenshot_sweep", ("off", "on"),
            "Hourly job: delete the tutor screenshots a student uploaded in the "
            "composer and never sent. Global: per-user rules and rollouts do not "
            "apply.", False),
    FlagDef(
        "screenshot_retention",
        ("off", "on"),
        "Hourly job: delete the tutor screenshots a student SENT once they are past "
        "SENT_RETENTION_DAYS. The only thing that makes the store shrink on its own "
        "— a sent screenshot is transcript, so nothing else takes it until the "
        "student deletes the session. OFF by default: the window is a product "
        "decision, and /api/admin/analytics/screenshot-storage is the number that "
        "says when. The student loses a thumbnail in an old conversation, never the "
        "tutor's memory of it (that is the text record, which this leaves). Global: "
        "per-user rules and rollouts do not apply.",
        False,
    ),
    FlagDef("credential_sweep", ("off", "on"),
            "Daily job: remove (and revoke at Google) the credentials a deleted "
            "account still holds after its delete could not remove them. "
            "Global: per-user rules and rollouts do not apply.", False),
    # Admin passkeys (services/admin_passkeys/): the admin console's second
    # factor. On: every admin route needs a passkey check (a tap) within
    # ADMIN_PASSKEY_WINDOW_SECONDS, destructive ones within
    # ADMIN_DESTRUCTIVE_REAUTH_WINDOW_SECONDS, instead of the Google sign-in
    # step-up. Resolved GLOBALLY through `last_known_flag_on`, so a flag-store
    # outage keeps it on. Seeded "off" by 20261211111855_admin_passkeys.sql:
    # admins register passkeys first (Admin → Passkeys shows who has one).
    # Kill switch: SAPLING_FLAG_ADMIN_PASSKEYS=off. Server-only.
    FlagDef("admin_passkeys", ("off", "on"),
            "Require a passkey check (fingerprint, face or device PIN) for the "
            "admin console instead of a recent Google sign-in. Turn on only "
            "once every admin has registered a passkey. Global: per-user rules "
            "and rollouts do not apply.", False),
    # #685: the daily pass's PostHog erasure reconciliation
    # (services/account_purge_sweeper.py::reconcile_posthog_erasures): re-issues
    # the person `bulk_delete` for every account soft-deleted in the last few
    # days, since ingestion lag or an SDK retry backoff can outlast the two
    # passes the delete itself runs. Independent of account_purge and of
    # product_analytics (erasure is never gated by the capture switch or the
    # project token). Resolved GLOBALLY at the start of every pass. Seeded "on"
    # by 20261206120500_posthog_erasure_sweep_flag.sql; switching it off (or
    # SAPLING_FLAG_POSTHOG_ERASURE_SWEEP=off) is the kill switch. Server-only.
    FlagDef("posthog_erasure_sweep", ("off", "on"),
            "Daily job: re-issue the PostHog person delete for recently deleted "
            "accounts, so an erasure PostHog ingestion lag undid does not go "
            "unnoticed. Global: per-user rules and rollouts do not apply.", False),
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
    # Quiz v2 has no flag: it is the quiz (owner, 2026-12-08). The
    # `feature_flags` row 20261206200000_quiz_v2_flag.sql seeded is left
    # behind by that decision and nothing reads it.
    FlagDef("open_access", ("off", "on"),
            "Open access: lift the waitlist requirement, so anyone who signs in "
            "gets in. They are added to the waitlist unapproved and go back to "
            "waiting when this is turned off; approvals are untouched and "
            "removed accounts stay out. Global: per-user rules and rollouts do "
            "not apply.", True),
    # A class's shared RAG pool is keyed on the bare course code, so it spans
    # every term the course has run. On: after the similarity floor,
    # services/rag_service.py asks `chunk_term_affinity()`
    # (20261203094242_chunk_term_affinity.sql) how each candidate relates to
    # the reader's own term and serves the reader's term, their own material
    # and catalog text first; other terms' rows only fill what is left. A
    # preference, never a filter: `match_course_chunks` still decides what a
    # reader may see, and a failed affinity read leaves the order as it was.
    # Per user (resolved for the reader), so role rules and rollouts apply.
    # Off = one RPC per retrieval, exactly as before. Server-only. Kill
    # switch: SAPLING_FLAG_RAG_TERM_PREFERENCE=off.
    # Sapling MCP (Trov #163/#164, services/mcp/): Claude connects to a
    # student's Sapling over OAuth and calls tools at /mcp. Off: every /mcp,
    # /mcp/oauth/*, /.well-known/oauth-* and /api/mcp/* path answers 404, and
    # the frontend hides the Claude card and the Notes provenance UI.
    # Per user (targets and rollouts work); the unauthenticated OAuth
    # endpoints, which know no student yet, are reachable while the flag is on
    # for ANYONE (`flag_on_for_anyone`), and each step that learns the
    # student checks the flag for them. Client-visible. Kill switch:
    # SAPLING_FLAG_MCP_CONNECT=off.
    FlagDef("mcp_connect", ("off", "on"),
            "Connect Claude: the Sapling MCP server, its OAuth sign-in and the "
            "Settings card that manages the connection.", True),
    FlagDef("rag_term_preference", ("off", "on"),
            "Tutor and quiz retrieval prefer course material from the "
            "student's own term: chunks sourced only from another term of the "
            "same course rank after same-term, own and catalog chunks. Nothing "
            "is hidden.", False),
    # Trov #174 (F2): the blind key solve confirms a check item's key agrees
    # with its passages, not that the passages are right. On, a key counts as
    # verified only when two independent course-material documents (from
    # different uploaders) produced the passages it cites; otherwise the item
    # is stored HELD (`key_uncorroborated`) for the admin review queue. There
    # is no instructor source tier yet, so the "or an instructor source" half
    # of the rule has nothing to read. Global: resolved with no user, at
    # drafting time (`check_item_service._corroboration_holds`). Off =
    # byte-identical writes. Server-only. Kill switch:
    # SAPLING_FLAG_CHECK_ITEM_CORROBORATED_KEYS=off.
    FlagDef("check_item_corroborated_keys", ("off", "on"),
            "Check items: a key counts as verified only when its cited passages "
            "come from two course-material documents by different uploaders; "
            "otherwise the item waits in the review queue.", False),
)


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
#: fails only that user's resolution). A cold fill makes several of these
#: reads in series, so STORE_DEADLINE_S bounds the fill as a whole. An outage
#: therefore costs each process one bounded wait per window, not one hung read
#: per call (the tutor router and the PostHog worker resolve per item).
STORE_TIMEOUT_S = 2.5
STORE_UNREADABLE_TTL_S = 30.0
#: Total wall-clock budget for ONE cold snapshot fill (#725). STORE_TIMEOUT_S
#: bounds each READ, and httpx charges a float timeout per phase (connect,
#: write, pool, each read), while a cold fill makes several reads in SERIES —
#: the `feature_flags_version` row, then a page of `feature_flags`, then a page
#: of `feature_flag_targets`, and more pages if either grows past one. The
#: per-read bound alone therefore never was the "one bounded wait" the
#: docstrings and ADR 0028/0029 promise: a slow-but-alive store could hold a
#: request for the sum of them. This bounds the series: every read inside the
#: fill is granted the lesser of STORE_TIMEOUT_S and what is left of the
#: budget AT THE MOMENT IT STARTS, and once nothing is left the next read is
#: not started at all — the
#: fill gives up as an outage (`_mark_store_down`, the same cooldown a failed
#: read takes, so nothing re-reads a sick store for STORE_UNREADABLE_TTL_S and
#: every caller fails closed meanwhile). Three reads at the per-read bound, so
#: a healthy-but-slow fill is never cut short.
#:
#: Precisely: the bound is on each read's START, not a hard wall clock. A
#: read's timeout is capped once per `page_all` call, so pages 2..N of a table
#: carry the full per-read bound, and the worst case overshoots the budget by
#: up to one STORE_TIMEOUT_S per table paged. Deliberate: cutting a page off
#: mid-flight would abandon a fill that is making progress, and the fail
#: direction is unchanged either way — an overshoot still ends in
#: `_mark_store_down` and a closed answer. `test_feature_flags_cold_read`
#: pins this behaviour rather than the tidier claim.
STORE_DEADLINE_S = STORE_TIMEOUT_S * 3
#: How long after the leader's own deadline a waiter still waits for it to
#: publish the result, before failing closed on its own.
FOLLOWER_GRACE_S = 0.25
#: Resolution.detail when the store could not be read — the one signal a
#: caller may key on to tell "unreadable" from a real or invalid answer.
STORE_UNREADABLE = "flag store unreadable"


class StoreUnreadable(RuntimeError):
    """The flag store is (still) unreadable; raised by the snapshot/roles
    reads inside the negative-cache window."""


class StoreDeadlineExceeded(StoreUnreadable):
    """A cold fill used up STORE_DEADLINE_S (#725).

    A StoreUnreadable on purpose: a store too slow to answer inside the
    budget is, to a flag read, the same event as one that did not answer at
    all. Everything built on that signal therefore keeps working unchanged —
    `explain` fails closed with detail STORE_UNREADABLE, `store_unreadable()`
    (so GET /api/flags still reports `degraded` and the client keeps its
    last-known nav flags), and `last_known_flag_on` still recognises the
    outage and answers `crisis_support` from the last snapshot instead of
    silently dropping the crisis card.
    """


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


class _Deadline:
    """The wall-clock budget for one cold fill (#725).

    httpx can only bound one read, and a cold fill is a SERIES of them, so
    the budget is what ties them together: :func:`_cap` grants each read no
    more than what is left of it, and :func:`_within_budget` stops the series
    (the next table, the next page) once nothing is.
    """

    __slots__ = ("end",)

    def __init__(self, budget: float | None = None) -> None:
        # Read at call time, like the TTLs: a test (or a future env knob) can
        # move the budget without re-importing the module.
        self.end = time.monotonic() + (STORE_DEADLINE_S if budget is None else budget)

    def remaining(self) -> float:
        return self.end - time.monotonic()

    def timeout(self, cap: float = STORE_TIMEOUT_S) -> float:
        """What the next read may take: the per-read cap, or what is left of
        the budget when that is less. Raises BEFORE a read that no longer
        fits goes out, so the budget bounds reads started, not just granted."""
        left = self.remaining()
        if left <= 0:
            raise StoreDeadlineExceeded("flag store fill exceeded its deadline")
        return min(cap, left)


def _cap(timeout: float | None, deadline: _Deadline | None) -> float | None:
    """What one read of a fill may take: the caller's own cap, or the budget
    that is left when that is less. `None` (the admin path, which has no
    deadline) keeps the connection's normal timeout, per ADR 0029."""
    if deadline is None:
        return timeout
    return deadline.timeout(STORE_TIMEOUT_S if timeout is None else timeout)


def _within_budget(rows, deadline: _Deadline | None):
    """`page_all`'s rows, with the fill's budget checked before every pull.

    `page_all` takes ONE timeout for the whole read, so a `feature_flag_targets`
    grown past one page would otherwise be granted the per-read bound again
    for each further page, for as many pages as the table has. The pull that
    crosses a page boundary IS the next page's read, and the check runs before
    it, so no page is requested once the budget is gone.
    """
    if deadline is None:
        yield from rows
        return
    pages = iter(rows)
    while True:
        deadline.timeout()
        try:
            yield next(pages)
        except StopIteration:
            return


class _Flight:
    """One in-flight snapshot read that concurrent cold callers wait on
    instead of each reading the store (#771: single-flight). Its `deadline`
    is the ONE budget for the fill (#725): the leader reads inside it, and a
    waiter waits no longer than it (plus FOLLOWER_GRACE_S), so neither side
    invents a bound of its own."""

    __slots__ = ("done", "generation", "result", "error", "deadline")

    def __init__(self, generation: int) -> None:
        self.done = threading.Event()
        self.generation = generation
        self.result: Snapshot | None = None
        self.error: BaseException | None = None
        self.deadline = _Deadline()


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


def _read_version(*, mark_down: bool = True,
                  timeout: float = STORE_TIMEOUT_S) -> int | None:
    """`feature_flags_version.version`, or None when it cannot be known (no
    table yet, an empty or odd answer, a failed read). Never raises. An
    unreachable store is marked unreadable (`mark_down`; not on the admin
    path), so nothing re-reads it -- version or config -- inside the window.
    `timeout` is the fill's remaining budget when it is less than
    STORE_TIMEOUT_S (#725); the caller clamps it, because an exhausted budget
    must raise and this function never does."""
    try:
        with service_scope():  # #115: part of the flag store
            rows = table("feature_flags_version").select(
                "version", filters={"id": "eq.true"}, timeout=timeout,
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


def _baseline_version(*, mark_down: bool = True,
                      deadline: _Deadline | None = None) -> int | None:
    """The version to file a newly read snapshot under: the one already
    known when there is one (it is not newer than the new snapshot, so a
    write in between costs one extra reload, never a missed write), else a
    read of the row -- once per process, and after a local clear. That read
    is the first phase of a cold fill, so it spends `deadline`'s budget like
    any other (#725). Usually there is no read at all."""
    if not _version_checks_on():
        return None
    with _lock:
        known = _version
    if known is not None:
        return known
    # Clamped HERE, not inside _read_version: an exhausted budget has to
    # raise, and _read_version's contract is that it never does.
    timeout = STORE_TIMEOUT_S if deadline is None else deadline.timeout()
    return _read_version(mark_down=mark_down, timeout=timeout)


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


def read_config(*, timeout: float | None = None,
                deadline: _Deadline | None = None) -> Snapshot:
    """Uncached read of every flag row and rule (admin API + cache fill).
    Paged in a total order: offset paging over an unordered select can skip
    or repeat a row at a page boundary. ``timeout`` bounds each page read
    (the resolver passes STORE_TIMEOUT_S; the admin API keeps the default).
    ``deadline`` (#725) bounds the read AS A WHOLE: both tables, and every
    page of each, spend one budget, each read is granted no more than what is
    left of it, and no read is started once it is spent
    (:class:`StoreDeadlineExceeded`). The admin path passes none."""
    # Service role (#115): the flag store is service-only, it is read before
    # a request's identity is settled, and `db_user_scope` itself is decided
    # from it — a scoped read would recurse into its own answer.
    # The `table("…")` calls stay inline and literal: the schema-drift
    # inventory resolves a `page_all(table("x"), …)` site by reading that
    # first argument, and anything wrapped around it is a hole in the check.
    with service_scope():
        flags = list(_within_budget(page_all(
            table("feature_flags"),
            "key,default_variant,rollout_percent,rollout_variant,updated_at,updated_by",
            order="key", timeout=_cap(timeout, deadline),
        ), deadline))
        targets = list(_within_budget(page_all(
            table("feature_flag_targets"),
            "flag_key,target_type,target_id,variant,created_at,created_by",
            order="flag_key,target_type,target_id", timeout=_cap(timeout, deadline),
        ), deadline))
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
        # Bound to a local in both branches rather than through `leader`, so
        # the narrowing is visible: everything below dereferences `flight`,
        # and a type checker cannot tie a separate bool back to the
        # assignment that made it non-None.
        joined = _flight
        if joined is not None and joined.generation == generation:
            flight, leader = joined, False
        else:
            flight = _flight = _Flight(generation)
            leader = True
    if not leader:
        # The leader's whole fill is bounded by the flight's budget (#725):
        # wait that out, plus the moment it takes to publish the result, then
        # fail closed. A waiter that joined late waits only what is left, so
        # nobody waits past the one deadline the fill itself has.
        if not flight.done.wait(max(0.0, flight.deadline.remaining()) + FOLLOWER_GRACE_S):
            raise StoreUnreadable("flag store read still in flight")
        if flight.error is not None:
            raise flight.error
        assert flight.result is not None
        return flight.result
    deadline = flight.deadline
    try:
        # The version BEFORE the config: the snapshot is then at least as new
        # as the version it is filed under (a write in between only causes
        # one extra reload on the next check). Usually no read at all (a
        # version is already known); when it read and found the store
        # unreachable, fail closed now rather than wait on the config too.
        version = _baseline_version(deadline=deadline)
        if version is None and store_unreadable():
            raise StoreUnreadable("flag store unreadable (version read)")
        try:
            snap = read_config(timeout=STORE_TIMEOUT_S, deadline=deadline)
        except _STORE_ERRORS:
            _mark_store_down()  # callers fail closed; nothing re-reads for a while
            raise
        flight.result = snap
        return _store_snapshot(snap, generation, version)
    except BaseException as exc:
        if isinstance(exc, StoreDeadlineExceeded):
            # The store is answering, just not inside one bounded wait. To a
            # flag read that is an outage, so it takes the same cooldown a
            # failed read takes (request_limits' precedent): one bounded wait
            # per window instead of every caller queueing on a sick store.
            _mark_store_down()
            _warn_once("deadline", "feature flag store did not answer a cold read within "
                       "%.1fs; flags fail closed and the store is skipped for %.0fs at a "
                       "time until it answers", STORE_DEADLINE_S, STORE_UNREADABLE_TTL_S)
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
    _warned.discard("deadline")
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


def _targeted(
    key: str,
    user_id: str,
    rules: list,
    row: dict | None,
    _roles_known: tuple[tuple[str, int], ...] | None,
) -> tuple[str, str, str] | None:
    """`explain`'s per-user steps, in their order: an explicit user rule, then
    the highest-priority role rule the user holds, then the percentage
    rollout. Returns (variant, step, detail) for the first that names them —
    the caller validates the variant — or None, which leaves the stored
    default to decide."""
    for t in rules:
        if t["target_type"] == "user" and t["target_id"] == user_id:
            return t["variant"], "user", user_id
    role_rules = {t["target_id"]: t for t in rules if t["target_type"] == "role"}
    if role_rules:
        roles = _roles_known if _roles_known is not None else _user_roles(user_id)
        held = [(p, rid) for rid, p in roles if rid in role_rules]
        if held:
            held.sort(key=lambda pr: (-pr[0], pr[1]))
            rid = held[0][1]
            return role_rules[rid]["variant"], "role", rid
    if row and (row.get("rollout_percent") or 0) > 0 and row.get("rollout_variant"):
        if rollout_bucket(key, user_id) < row["rollout_percent"]:
            return row["rollout_variant"], "rollout", f"{row['rollout_percent']}%"
    return None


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
            hit = _targeted(key, user_id, snap.targets.get(key, []), row, _roles_known)
            if hit is not None:
                return valid(*hit)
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


def flag_on_for_anyone(key: str) -> bool:
    """Whether `key` could be on for SOME user: its env override or stored
    default is not the off variant, or a user/role target or a rollout names
    another variant. For a surface that must exist before it knows who is
    calling (the MCP OAuth discovery, registration and token endpoints) while
    the flag is targeted at a few students: each later step that learns the
    student still checks :func:`flag_on` for them. Fails closed like every
    resolution: an unreadable store, an unregistered flag -> False."""
    fd = REGISTRY.get(key)
    if fd is None:
        return False
    off = fd.variants[0]
    if flag_variant(key, None) != off:
        return True
    if env_override(key) is not None:
        return False  # forced off for everyone
    try:
        snap = _get_snapshot()
    except _STORE_ERRORS:
        return False
    row = snap.flags.get(key) or {}
    if (row.get("rollout_percent") or 0) > 0 and row.get("rollout_variant") not in (None, off):
        return True
    return any(t.get("variant") not in (None, off) for t in snap.targets.get(key, []))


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
        # Quiz v2's own router (docs/design/quiz-v2.md §7). Mounted
        # separately from /api/quiz so Phase 4 can move it to that prefix
        # without changing what hide_quiz covers.
        "/api/quiz/v2": (
            # The Study hub's "Resume quiz" card. It lives on a surface Quiz
            # does not own, and a student who hid Quiz still has a half-done
            # session they should be able to finish — hiding the nav row is
            # not the same as discarding their work.
            ("GET", r"/resume"),
        ),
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
                  "endpoints and the dashboard lists sessions; the learning "
                  "loop's /api/learn/loop also serves quiz-ask sessions, Study's "
                  "daily review and the delayed post-test (hide_study gates "
                  "Study's paths of it: NAV_FEATURE_PATHS)",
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
#:
#: hide_achievements: /api/profile is the whole profile surface, but its
#: achievements reads and the "feature these" write belong to the Achievements
#: page and the unlock popup alone, so a hidden Achievements stops answering
#: them rather than only dropping out of the nav.
NAV_FEATURE_PATHS: dict[str, dict[str, tuple[tuple[str, str], ...]]] = {
    "hide_study": {
        "/api/learn/loop": (
            ("GET", r"/review/next"),
            ("POST", r"/review/answer"),
            ("POST", r"/posttest/(start|answer|shown)"),
        ),
    },
    "hide_achievements": {
        "/api/profile": (
            ("GET", r"/[^/]+/achievements"),
            ("POST", r"/[^/]+/featured-achievements"),
        ),
    },
}


def require_feature_paths_visible(flag: str, prefix: str):
    """Router dependency for NAV_FEATURE_PATHS: 404 on the listed paths when
    the ``hide_<feature>`` flag hides the feature for the session user;
    every other path of the router is untouched."""
    gated = tuple(
        (method, re.compile(re.escape(prefix) + pattern + r"/?$"))
        for method, pattern in NAV_FEATURE_PATHS[flag][prefix]
    )

    def _dependency(request: Request) -> None:
        path = request.url.path
        if not any((m == "*" or m == request.method) and rx.match(path) for m, rx in gated):
            return  # not a gated path: no read of any kind
        from services.auth_guard import get_session_user_id
        try:
            uid = get_session_user_id(request)
        except HTTPException:
            uid = None
        if flag_variant(flag, uid) == "on":
            raise HTTPException(status_code=404, detail="Not found")
    return _dependency


def nav_feature_path_gate(prefix: str) -> list:
    """``include_router(dependencies=...)`` for a shared router: the
    ``require_feature_paths_visible`` gate of every flag that lists paths of
    ``prefix`` in NAV_FEATURE_PATHS."""
    from fastapi import Depends

    return [
        Depends(require_feature_paths_visible(flag, prefix))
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
