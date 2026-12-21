"""The feature flag declarations (#620, ADR 0029): every flag the app knows.

Split out of services/feature_flags.py (Trov ticket 189), which re-exports
every name here and holds the resolver. A flag is one `FlagDef` in REGISTRY:
key, variants (variants[0] is "off", the fail-closed answer), description,
client_visible, and its lifecycle (`kind`, `owner`, `remove_by`; ADR 0029
"Lifecycle"). Its configuration (default, rollout, user/role rules) lives in
the `feature_flags` / `feature_flag_targets` tables, never here.
"""
from __future__ import annotations

from dataclasses import dataclass
from datetime import date

#: A flag's lifecycle (ADR 0029 "Lifecycle", Trov ticket 189). A "control"
#: flag is permanent (a kill switch, an operating switch, a nav hide) and has
#: no removal date. A "release" flag gates a rollout and must be gone by its
#: `remove_by`: its off path deleted (graduated) or the feature deleted, and
#: its stored rows deleted by a migration. tests/test_feature_flag_lifecycle.py
#: fails once a release flag is past that date; moving the date is a reviewed
#: one-line change, not a silent one.
FLAG_KINDS = ("control", "release")
#: Who answers for a flag: a team handle.
FLAG_OWNERS = ("andres", "jack", "luke", "jose")
#: The removal date given to release flags that had no date of their own when
#: the rule landed (ticket 189). Each one's owner should replace it with a
#: real date or graduate the flag before then.
UNDATED_REMOVE_BY = date(2027, 2, 15)


@dataclass(frozen=True)
class FlagDef:
    key: str
    variants: tuple[str, ...]  # variants[0] is the OFF variant (fail-closed answer)
    description: str
    client_visible: bool
    # Lifecycle. Empty `kind`/`owner` are allowed only for throwaway flags a
    # test builds; every REGISTRY entry sets both (the lifecycle test pins it).
    kind: str = ""
    owner: str = ""
    remove_by: date | None = None

    def __post_init__(self) -> None:
        if self.kind not in ("", *FLAG_KINDS):
            raise ValueError(f"feature flag {self.key!r}: unknown kind {self.kind!r}")
        if self.owner not in ("", *FLAG_OWNERS):
            raise ValueError(f"feature flag {self.key!r}: unknown owner {self.owner!r}")
        if self.kind == "release" and self.remove_by is None:
            raise ValueError(f"feature flag {self.key!r}: a release flag needs remove_by")
        if self.kind == "control" and self.remove_by is not None:
            raise ValueError(f"feature flag {self.key!r}: a control flag has no remove_by")


#: Main-nav features an admin can hide (sidebar + top nav, and the route
#: redirects to /dashboard). "on" HIDES, so the fail-closed "off" leaves the
#: feature visible. Frontend twin: frontend/src/lib/navFeatures.ts. The API
#: side is NAV_FEATURE_API in services/nav_feature_gates.py (#771).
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


REGISTRY: dict[str, FlagDef] = _registry(
    *(FlagDef(f"hide_{slug}", ("off", "on"),
              _NESTED_NAV_DESCRIPTIONS.get(
                  slug, f"Hide {label} from the nav; its pages redirect to /dashboard."),
              True, kind="control", owner="andres")
      for slug, label in NAV_FEATURES),
    # #672 (ADR 0027): which decision-seam backends the observe-only tutor
    # router runs for a student. Server-only: the router acts on nothing, so
    # the client has no use for it. SAPLING_FLAG_DECISION_ROUTER is its env
    # kill switch like any flag's; under SAPLING_MODEL_MODE=function an on
    # variant runs the scripted backend (`decisions.router_backends`).
    FlagDef("decision_router", ("off", "jev", "jev_shadow"),
            "Tutor turn router on the Jev decision seam (ADR 0027). jev_shadow "
            "also runs flash-lite to measure agreement.", False,
            kind="release", owner="andres", remove_by=UNDATED_REMOVE_BY),
    # #677 (ADR 0028): PostHog product analytics, end to end — the backend
    # worker drops every capture for a student it resolves "off" for, and the
    # frontend (#675) never starts posthog-js. The #620 migration seeds it
    # "on", so analytics stays on wherever it already was.
    FlagDef("product_analytics", ("off", "on"),
            "PostHog product analytics, frontend + backend (ADR 0028).", True,
            kind="control", owner="andres"),
    # The site-wide "What's clicking?" pulse (frontend/src/components/FeedbackFlow.tsx,
    # mounted in ShellFrame): a 1-5 rating, chips and a note, asked two minutes
    # into a page when lib/feedbackPacing.ts allows. Off: it never opens on its
    # own (the ?testFeedback=global test hook still shows it). The end-of-session
    # "How was that session?" prompt is not behind it.
    FlagDef("feedback_pulse", ("off", "on"),
            "The site-wide \"What's clicking?\" feedback pulse: a 1-5 rating, "
            "chips and a note, asked two minutes into a page (paced and cooled "
            "down by lib/feedbackPacing.ts). Off: it never opens on its own; the "
            "end-of-session prompt is unaffected.", True,
            kind="release", owner="andres", remove_by=UNDATED_REMOVE_BY),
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
            "Off: the classic flow and today's plan.", True,
            kind="release", owner="jose", remove_by=UNDATED_REMOVE_BY),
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
            "docs/safety/crisis-support.md).", False,
            kind="release", owner="jose", remove_by=UNDATED_REMOVE_BY),
    # #119: cross-provider LLM fallback (agents/_providers.py). Resolved
    # GLOBALLY (user_id=None — the model layer never sees a student), so only
    # the stored default and SAPLING_FLAG_LLM_FALLBACK (the kill switch)
    # apply; per-user/role rules and rollouts are ignored. Server-only.
    FlagDef("llm_fallback", ("off", "on"),
            "When an agent's LLM provider is down (retries exhausted or its "
            "circuit breaker open), retry the call on the other provider's "
            "model. Global: per-user rules and rollouts do not apply.", False,
            kind="control", owner="andres"),
    # #119: per-user daily AI spend budget in USD (services/llm_budget.py),
    # checked at the model chokepoint before an agent run starts. Per user, so
    # role rules and rollouts apply. Limits come from the student's AI plan
    # (ai_tiers + user_ai_plans, edited at /api/admin/llm). Server-only.
    # Kill switch: SAPLING_FLAG_LLM_BUDGET=off.
    FlagDef("llm_budget", ("off", "on"),
            "Refuse new AI runs (429) for a student who has spent today's AI "
            "limit in USD (their AI plan: Free / Plus / Pro tier, or a per-user "
            "override).", False,
            kind="control", owner="andres"),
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
            "SAPLING_LLM_FORCE_OUTAGE_ALLOW_PRODUCTION=yes.", False,
            kind="control", owner="andres"),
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
            "wait.", False,
            kind="release", owner="andres", remove_by=UNDATED_REMOVE_BY),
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
            "applies RLS and fails closed.", False,
            kind="release", owner="andres", remove_by=UNDATED_REMOVE_BY),
    # #117 (docs/design/async-db-client.md §3): whether the `a*` twins of
    # table()'s verbs use the native httpx.AsyncClient ("on") or run the sync
    # verb on a worker thread ("off": today's client and limiter, reached from
    # an async def without blocking the loop). Per user; resolved once per
    # request and memoized beside db_user_scope. Server-only. Kill switch:
    # SAPLING_FLAG_ASYNC_DB_CLIENT=off. Graduate after one release at 100%.
    FlagDef("async_db_client", ("off", "on"),
            "Serve async handlers' database calls from the native async HTTP "
            "client instead of a worker thread.", False,
            kind="release", owner="andres", remove_by=UNDATED_REMOVE_BY),
    # #117 (design §5): the per-key rate limiter as a Postgres counter
    # (`claim_rate_limit()` SQL function) instead of per-process memory, so
    # two replicas share one budget. Resolved GLOBALLY (user_id=None): the
    # limiter keys are not always a user. Off = today's in-memory limiter; a
    # failing DB call falls back to it. Server-only.
    FlagDef("stateless_rate_limit", ("off", "on"),
            "Keep rate-limit counters in Postgres so every replica shares one "
            "budget. Global: per-user rules and rollouts do not apply.", False,
            kind="release", owner="andres", remove_by=UNDATED_REMOVE_BY),
    # #117 wave 3: the per-process locks (admin account operations,
    # consumed OAuth nonces) also take a Postgres lease
    # (`claim_lease()`, services/pg_lease.py), so they hold across replicas.
    # Resolved GLOBALLY. Off = today's in-process locks only; on keeps them as
    # the first layer, and a failing DB falls back to them. Server-only.
    FlagDef("stateless_locks", ("off", "on"),
            "Back the per-process locks with Postgres leases so they hold "
            "across replicas. Global: per-user rules and rollouts do not apply.", False,
            kind="release", owner="andres", remove_by=UNDATED_REMOVE_BY),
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
            "rollouts do not apply.", False,
            kind="release", owner="andres", remove_by=UNDATED_REMOVE_BY),
    # Hourly ops alert emails to admins (services/spend_alerts.py): today's AI
    # spend over budget, per-student spend outliers, and spikes in
    # auth.permission_denied / error.5xx. Resolved GLOBALLY (user_id=None).
    # Seeded "on" by 20261114192656_spend_alerts_flag.sql; switching it off
    # (or SAPLING_FLAG_SPEND_ALERTS=off) is the kill switch. Server-only.
    FlagDef("spend_alerts", ("off", "on"),
            "Email admins (at most once a day per alert) when today's AI spend "
            "or one student's spend passes its threshold, or permission-denied "
            "/ 5xx events spike. Global: per-user rules and rollouts do not "
            "apply.", False,
            kind="control", owner="jose"),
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
            "per-user rules and rollouts do not apply.", False,
            kind="control", owner="jose"),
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
            "Global: per-user rules and rollouts do not apply.", False,
            kind="control", owner="andres"),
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
            "and rollouts do not apply.", False,
            kind="release", owner="andres", remove_by=UNDATED_REMOVE_BY),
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
            "unnoticed. Global: per-user rules and rollouts do not apply.", False,
            kind="control", owner="andres"),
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
            "not apply.", True,
            kind="control", owner="andres"),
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
            "Settings card that manages the connection.", True,
            kind="release", owner="andres", remove_by=UNDATED_REMOVE_BY),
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
    FlagDef("rag_term_preference", ("off", "on"),
            "Tutor and quiz retrieval prefer course material from the "
            "student's own term: chunks sourced only from another term of the "
            "same course rank after same-term, own and catalog chunks. Nothing "
            "is hidden.", False,
            kind="release", owner="andres", remove_by=UNDATED_REMOVE_BY),
    # #1087 step 4: the embedding cache (services/embedding_cache.py,
    # table `embedding_cache`). On: indexing looks every chunk's plaintext
    # sha256 up first and embeds only the misses; shared-visibility passes
    # store what they embedded. Real model mode only (function mode never
    # reads it). Global (user_id=None). A cache failure is a miss, never a
    # failed index. Off = every chunk embedded, as before. Server-only. Kill
    # switch: SAPLING_FLAG_EMBEDDING_CACHE=off.
    FlagDef("embedding_cache", ("off", "on"),
            "Indexing reuses the stored embedding of identical chunk text "
            "(any course, any upload) instead of embedding it again. Global: "
            "per-user rules and rollouts do not apply.", False,
            kind="release", owner="andres", remove_by=UNDATED_REMOVE_BY),
    # #1087 (services/documents/originals.py): keep the file a student
    # uploads, encrypted in R2 once per school (bytes deduped by sha256 within
    # the school), link it on `documents.blob_sha256`, and reuse the extracted
    # text of identical bytes already uploaded in the same school instead of
    # running OCR again. Off: no hash, no store call, no new column written;
    # uploads are exactly as before. Per user (the uploader), so targets and
    # rollouts apply. Client-visible: the upload dialog's rights notice and
    # the Library's "View original" read it (useFlag). The R2 credentials
    # (ORIGINALS_R2_*, services/blob_store.py) are read only once it is on
    # for someone; unset, nothing is stored. Kill switch:
    # SAPLING_FLAG_DOCUMENT_ORIGINALS=off.
    FlagDef("document_originals", ("off", "on"),
            "Keep uploaded originals: store each uploaded file encrypted (once "
            "per school), link it to the document, and reuse the text already "
            "read from identical files in the same school.", True,
            kind="release", owner="andres", remove_by=UNDATED_REMOVE_BY),
    # #1087 (services/documents/blob_gc.py): the daily GC of uploaded
    # originals, a step of the account purge pass. Deletes the R2 objects (and
    # their document_blobs rows) that no document, live or in the Trash,
    # links any more, past a 24 h grace. Global (user_id=None). Default off,
    # no seed row: an admin turns it on once R2 is configured. Kill switch:
    # SAPLING_FLAG_DOCUMENT_BLOB_GC=off. Server-only.
    FlagDef("document_blob_gc", ("off", "on"),
            "Daily job: delete uploaded originals (R2 objects) that no document, "
            "live or in the Trash, links any more, after a 24 h grace. Global: "
            "per-user rules and rollouts do not apply.", False,
            kind="control", owner="andres"),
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
            "otherwise the item waits in the review queue.", False,
            kind="release", owner="andres", remove_by=UNDATED_REMOVE_BY),
)
