"""Opt-in read-only learning release checks; never a release authorization.

Default: inspect local migration inventory only, with no env loading or I/O to
services. --probe uses bounded GETs; --db-audit uses the migration-operations
metadata seam in a read-only transaction; --rest-float-probe makes one bounded
GET of a constant-only, read-only function through PostgREST as the backend
does. No models, migrations, business RPC execution, flag changes, token
minting, learner writes or deployment actions are performed.
"""

from __future__ import annotations

import argparse
from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import struct
import sys
from urllib.error import HTTPError
from urllib.parse import urlencode, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener

BACKEND = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND))

from db.migration_units import units  # noqa: E402
from promotion.preflight import ledger_diff, ledger_exists, recorded_filenames  # noqa: E402

MAX_RESPONSE_BYTES = 128_000
MAX_LOG_BYTES = 10_000_000
#: The largest session token file read (bytes).
MAX_SESSION_TOKEN_BYTES = 8192
#: The default and the longest --timeout a live probe accepts (seconds).
DEFAULT_PROBE_TIMEOUT_S = 10
MAX_PROBE_TIMEOUT_S = 30
#: Supabase's transaction-mode pooler port; DDL-unsafe, never audited through.
TRANSACTION_POOLER_PORT = 6543
#: The metadata connection's bounds: connect (s), statement and lock waits (ms).
DB_CONNECT_TIMEOUT_S = 5
DB_STATEMENT_TIMEOUT_MS = 5000
DB_LOCK_TIMEOUT_MS = 1000
#: The placeholder session the loop-status probe names (never a real session).
PROBE_SESSION_ID = "00000000-0000-4000-8000-000000000000"
#: An environment variable name the audits accept.
ENV_NAME_PATTERN = re.compile(r"[A-Z][A-Z0-9_]*")
#: The cookie name the authenticated probe presents the QA session under
#: (sec2 M1). Every backend, https or loopback http, reads the host-only
#: `__Host-sapling_session` first and never as the legacy Domain cookie; a
#: deployed backend reads the plain `sapling_session` ONLY as that legacy
#: cookie, and refuses there every session the BFF has minted since (they
#: carry the `"cookie": "host"` claim) with a 401. Mirrors
#: services/session_tokens.py::HOST_SESSION_COOKIE_NAME (pinned by
#: tests/test_learning_release_verify.py) rather than importing it: that
#: module loads config, and so .env, which this script never does.
SESSION_COOKIE = "__Host-sapling_session"
REQUIRED_COLUMNS = {
    "sessions": {
        "loop_state": "jsonb",
        "loop_state_rev": "bigint",
        "close_json": "text",
        "close_phase": "text",
    },
    "node_mastery_events": {
        "planning_observation": "jsonb",
        "evidence_seq": "integer",
        "grader_backend": "text",
        # spec §13 A123: what a replay of each row needs
        "retention": "double precision",
        "same_session_recheck": "boolean",
        "propagated_to": "jsonb",
        # spec §13 A127: the student's stated confidence (never the grader's
        # `confidence`); learning_evidence_commit refuses the key without it
        "student_confidence": "double precision",
        # spec §13 A141: the row a multi-concept item graded says so (the item
        # statistics read it; learning_evidence_commit refuses the key without it)
        "multi_concept": "boolean",
        # spec §13 A150: the stored scores the row started nodes from (the
        # void replay reads them; learning_evidence_commit refuses the key without it)
        "seeds": "jsonb",
    },
    # spec §13 A123: the append-only void record, the quarantine, misconception support
    "learning_evidence_voids": {
        "event_id": "text",
        "user_id": "text",
        "node_id": "text",
        "course_id": "text",
        "question_hash": "text",
        "check_item_id": "text",
        "session_id": "text",
        "event_created_at": "timestamp with time zone",
        "reason": "text",
        "operation_id": "uuid",
        "voided_at": "timestamp with time zone",
    },
    "misconceptions": {"resolved_reason": "text"},
    "misconception_attempts": {
        "id": "bigint",
        "misconception_id": "text",
        "course_id": "text",
        "question_hash": "text",
        "check_item_id": "text",
        "recorded_at": "timestamp with time zone",
    },
    "learner_state": {
        "p_known": "double precision",
        "n_strong_unassisted": "integer",
        "evidence_version": "bigint",
        "evidence_touch_at": "timestamp with time zone",
    },
    "graph_nodes": {"evidence_version": "bigint"},
    "learning_evidence_operations": {
        "operation_id": "uuid",
        "user_id": "text",
        "course_id": "text",
        "input_fingerprint": "text",
        "plan": "jsonb",
        "changes": "jsonb",
        "committed_at": "timestamp with time zone",
    },
    "checklist_budget_accounts": {
        "user_id": "text",
        "policy": "text",
        "daily_usd": "numeric",
        "monthly_usd": "numeric",
        "daily_tokens": "bigint",
        "blocked": "boolean",
        "next_fence": "bigint",
    },
    "checklist_budget_reservations": {
        "operation_id": "uuid",
        "user_id": "text",
        "enrollment_id": "text",
        "input_hash": "text",
        "fence": "bigint",
        "state": "text",
        "held_usd": "numeric",
        "held_tokens": "bigint",
        "created_at": "timestamp with time zone",
        "dispatch_at": "timestamp with time zone",
        "expires_at": "timestamp with time zone",
        "receipt_id": "text",
        "receipt": "jsonb",
        "fingerprint": "text",
        "reason": "text",
        "cache_published": "boolean",
        "models": "ARRAY",  # 20261118194745: the reservation's priced models
    },
    "check_items": {
        "concept_key": "text",
        "question_hash": "text",
        "final_answer": "text",
        "difficulty": "smallint",
        # spec §13 A113: the item-flaw linter's codes (text[]: information_schema
        # reports an array column's data_type as ARRAY); A119 adds its alignment codes
        "lint_flags": "ARRAY",
        "aligned_at": "timestamp with time zone",  # spec §13 A119: the alignment check ran
        "key_checked_at": "timestamp with time zone",  # spec §13 A124: the blind solve ran
        # spec §13 A140: the varied drafter's surface descriptor (the context encrypted)
        "surface_representation": "text",
        "surface_context": "text",
        # spec §13 A141: a multi-concept item's apex and components
        "apex_key": "text",
        "component_keys": "ARRAY",
    },
    # spec §13 A128: an upload's check-item drafting status and when it was set
    "documents": {
        "check_items_status": "text",
        "check_items_at": "timestamp with time zone",
    },
    # spec §13 A124: staff's verdict on one course item's key (the stratified audit)
    "check_item_audits": {
        "course_id": "text",
        "question_hash": "text",
        "item_id": "text",
        "concept_key": "text",
        "format": "text",
        "difficulty": "smallint",
        "key_status": "text",
        "verdict": "text",
        "audited_by": "text",
        "audited_at": "timestamp with time zone",
    },
    # spec §13 A113: a student's "Report this question", one row per (student, item)
    "check_item_reports": {
        "user_id": "text",
        "question_hash": "text",
        "course_id": "text",
        "reason": "text",
        "surface": "text",
        "created_at": "timestamp with time zone",
    },
    # spec §13 A113: the decision on one course item (approved / retired); A123
    # adds approved_at (the quarantine's clearing time)
    "check_item_reviews": {
        "course_id": "text",
        "question_hash": "text",
        "status": "text",
        "decided_by": "text",
        "reviewed_by": "text",
        "reviewed_at": "timestamp with time zone",
        "approved_at": "timestamp with time zone",
    },
    # spec §13 A137: course_id puts a session-less loop run's cost on its course
    "llm_usage": {
        "cached_tokens": "integer",
        "thinking_tokens": "integer",
        "session_id": "text",
        "course_id": "text",
    },
    "learning_reveals": {"rung": "smallint", "graded_at": "timestamp with time zone"},
    "posttest_poses": {
        "claim": "text",
        "claimed_at": "timestamp with time zone",
        "answered_at": "timestamp with time zone",
        # spec §13 A112: fixed follow-up windows and the recorded outcome
        "window_days": "integer",
        "anchor_event_id": "text",
        "anchor_at": "timestamp with time zone",
        "last_evidence_at": "timestamp with time zone",
        "days_since_evidence": "double precision",
        "correct": "boolean",
        "max_rung": "smallint",
        # spec §13 A126: how the item was chosen, and what the answer reports
        "item_match": "text",
        "item_source": "text",
        "served_at": "timestamp with time zone",
        "answer_latency_s": "double precision",
        "hidden_count": "integer",
        "hidden_s": "double precision",
    },
    # spec §13 A126: a due post-test window with nothing fresh to pose, and why
    "posttest_skips": {
        "user_id": "text",
        "node_id": "text",
        "window_days": "integer",
        "course_id": "text",
        "reason": "text",
        "skipped_at": "timestamp with time zone",
    },
    # spec §13 A138: an answered segment prequestion (the guess encrypted); A76's
    # re-check rule reads it on every grade
    "learning_prequestions": {
        "id": "text",
        "user_id": "text",
        "session_id": "text",
        "course_id": "text",
        "node_id": "text",
        "check_item_id": "text",
        "question_hash": "text",
        "format": "text",
        "difficulty": "smallint",
        "no_idea": "boolean",
        "guess_json": "text",
        "posed_at": "timestamp with time zone",
        "answered_at": "timestamp with time zone",
    },
    # spec §13 A139: a served self-explanation prompt and its reply (encrypted)
    "learning_self_explanations": {
        "id": "text",
        "user_id": "text",
        "session_id": "text",
        "course_id": "text",
        "node_id": "text",
        "question_hash": "text",
        "juncture": "text",
        "rung": "smallint",
        "prompted_at": "timestamp with time zone",
        "status": "text",
        "closed_at": "timestamp with time zone",
        "reply_text": "text",
        "reply_chars": "integer",
    },
}
# This fence must not manufacture historical activity during migration.
# Other column constraints/defaults remain outside this metadata-only contract.
REQUIRED_COLUMN_ATTRIBUTES = {("learner_state", "evidence_touch_at"): ("YES", None)}
# spec §13 A136: the role PostgREST runs the backend's requests as (the service
# key) carries extra_float_digits = 3, so every float it reads is exact.
REQUIRED_ROLE_SETTINGS = {
    "service_role": {"extra_float_digits": "3"},
    # spec §13 A148: the role a `db_user_scope` request runs as (RLS step 2)
    "authenticated": {"extra_float_digits": "3"},
}
# spec §13 A136: the constant-only function (20261108162223) the float probe reads
# and the values it returns. A float8 is exact when its JSON parses back to the
# same double, a real when it rounds back to the same single.
FLOAT_PROBE_RPC = "learning_float_probe"
FLOAT_PROBE_FLOAT8 = 0.1 + 0.2  # 0.30000000000000004: "0.3" at 15 significant digits
FLOAT_PROBE_FLOAT4 = 0.12345679  # as a real: "0.123457" at 6 significant digits
SERVICE_KEY_PATTERN = re.compile(r"[A-Za-z0-9_.-]{20,4096}")
LOG_PATTERNS = {
    "event_or_usage_drop": re.compile(
        r"events queue full|events flush dropped|log_llm_usage failed; row dropped|events row insert failed",
        re.I,
    ),
    "usage_incomplete_or_hook_failed": re.compile(
        r"(?:usage.*(?:incomplete|unavailable))|(?:usage (?:accounting )?hook failed)|(?:could not record.*usage)",
        re.I,
    ),
    "stream_failure": re.compile(
        r"(?:structured|chat) stream.*(?:failed|exhausted)|nonstream fallback also failed|UnexpectedModelBehavior",
        re.I,
    ),
    "platform_spend_alert": re.compile(r"ai_budget: platform spend today", re.I),
}
FUNCTION = re.compile(
    r"CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+(?:public\.)?([a-z_][a-z0-9_]*)\s*\((.*?)\)\s*RETURNS\b",
    re.I | re.S,
)
#: A drop of one learning RPC by its exact argument types, and nothing else
#: (no CASCADE, no list of functions): the inventory removes the signature it
#: names. Any other DROP FUNCTION fails closed.
DROP_FUNCTION = re.compile(
    r"\bDROP\s+FUNCTION\s+(?:IF\s+EXISTS\s+)?(?:public\.)?([a-z_][a-z0-9_]*)\s*\(([^()]*)\)\s*;",
    re.I,
)
_TYPE_ALIASES = {
    "int": "integer",
    "int4": "integer",
    "int8": "bigint",
    "bool": "boolean",
    "timestamptz": "timestamp with time zone",
    "float8": "double precision",
}


class VerificationError(ValueError):
    """Messages are fixed classifications, never provider/credential content."""


def migration_inventory(directory: Path) -> dict[str, str]:
    paths = sorted(directory.glob("*.sql"))
    if not paths:
        raise VerificationError("No migration files found")
    if any(not re.fullmatch(r"(?:\d{4}|\d{14})_.+\.sql", p.name) or p.is_symlink() for p in paths):
        raise VerificationError("Invalid or symlinked migration filename")
    return {p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in paths}


def _arguments(value: str) -> str:
    """Normalize the simple named IN argument types used by learning RPCs.

    Unsupported declarations fail closed rather than guessing a signature.
    This is a catalog signature check, not a SQL body/permission verifier.
    """
    if not value.strip():
        return ""
    args = []
    for part in value.split(","):
        part = re.split(r"\s+DEFAULT\s+|\s*=\s*", part.strip(), maxsplit=1, flags=re.I)[0]
        part = re.sub(r"^IN\s+", "", part, flags=re.I)
        found = re.fullmatch(r"([a-z_][a-z0-9_]*)\s+([a-z][a-z0-9_ .\[\]]*)", part, re.I)
        if not found or found[1].lower() in {"out", "inout", "variadic"}:
            raise VerificationError(
                "Unsupported learning RPC declaration; review signature explicitly"
            )
        kind = " ".join(found[2].lower().split())
        args.append(f"{found[1].lower()} {_TYPE_ALIASES.get(kind, kind)}")
    return ", ".join(args)


def _types(signature: str) -> tuple[str, ...]:
    """The argument types of a normalized signature ("p_a text, p_b bigint")."""
    return tuple(arg.split(" ", 1)[1] for arg in signature.split(", ")) if signature else ()


def _drop(found: dict[str, set[str]], name: str, value: str) -> None:
    """Remove the one declared signature a DROP FUNCTION's types name."""
    kinds = tuple(" ".join(k.lower().split()) for k in value.split(",")) if value.strip() else ()
    kinds = tuple(_TYPE_ALIASES.get(k, k) for k in kinds)
    named = [sig for sig in found.get(name, ()) if _types(sig) == kinds]
    if len(named) != 1:
        raise VerificationError("Learning RPC DDL changed; signature inventory needs review")
    found[name].discard(named[0])
    if not found[name]:
        del found[name]


def required_rpcs(directory: Path) -> dict[str, list[str]]:
    """Read declared signatures from learning/budget migrations, not a stale list."""
    found: dict[str, set[str]] = {}
    # Per migration unit: the consolidated learning-system file is read as the
    # migrations it was made of (db/migration_units.py), each filtered by its name.
    for name, text in units(directory):
        if not any(key in name for key in ("learning_", "budget", "receipt", "reservation")):
            continue
        # Current series declarations are static, unquoted public functions.
        sql = re.sub(r"/\*.*?\*/|--[^\n]*", "", text, flags=re.S)
        matches = list(FUNCTION.finditer(sql))
        declared = re.findall(r"\bCREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\b", sql, re.I)
        drops = list(DROP_FUNCTION.finditer(sql))
        dropped = re.findall(r"\bDROP\s+FUNCTION\b", sql, re.I)
        if len(matches) != len(declared) or len(drops) != len(dropped):
            raise VerificationError("Learning RPC DDL changed; signature inventory needs review")
        # In statement order: a drop removes what the units before it declared.
        for match in sorted(matches + drops, key=lambda m: m.start()):
            if match.re is DROP_FUNCTION:
                _drop(found, match[1].lower(), match[2])
            else:
                found.setdefault(match[1].lower(), set()).add(_arguments(match[2]))
    if not found:
        raise VerificationError("No learning RPC signatures found")
    return {name: sorted(signatures) for name, signatures in sorted(found.items())}


def validate_origin(value: str, allow_loopback_http: bool = False) -> str:
    parsed = urlsplit(value)
    try:
        port = parsed.port
    except ValueError:
        raise VerificationError("Invalid endpoint origin") from None
    if (
        not parsed.hostname
        or parsed.username
        or parsed.password
        or parsed.query
        or parsed.fragment
        or parsed.path not in {"", "/"}
        or (port is not None and not 1 <= port <= 65535)
    ):
        raise VerificationError("Endpoint must be an origin without credentials, query or path")
    local = parsed.hostname in {"127.0.0.1", "localhost", "::1"}
    if parsed.scheme != "https" and not (allow_loopback_http and local and parsed.scheme == "http"):
        raise VerificationError("Use HTTPS or explicitly allow loopback HTTP")
    return value.rstrip("/")


def read_session_token(path: Path) -> str:
    fd = os.open(path, os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0))
    try:
        info = os.fstat(fd)
        if not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid() or info.st_mode & 0o077:
            raise VerificationError("Session token file must be owner-only and regular")
        with os.fdopen(fd, "rb", closefd=False) as source:
            raw = source.read(MAX_SESSION_TOKEN_BYTES + 1)
        if len(raw) > MAX_SESSION_TOKEN_BYTES:
            raise VerificationError("Session token file too large")
        token = raw.decode("ascii").strip()
        if not re.fullmatch(r"[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+", token):
            raise VerificationError("Session token file has invalid format")
        return token
    finally:
        os.close(fd)


class _NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *_args, **_kwargs):
        return None


def fetch_json(url: str, *, timeout: float, token: str | None = None) -> tuple[int, dict]:
    headers = {"Accept": "application/json"}
    if token:
        headers["Cookie"] = f"{SESSION_COOKIE}={token}"
    request = Request(url, headers=headers, method="GET")
    try:
        response = build_opener(_NoRedirect()).open(request, timeout=timeout)
    except HTTPError as error:
        response = error  # Preserve 401/404; never follow a login redirect.
    with response:
        body = response.read(MAX_RESPONSE_BYTES + 1)
        if len(body) > MAX_RESPONSE_BYTES:
            raise VerificationError("Response exceeded metadata bound")
        value = json.loads(body)
        if not isinstance(value, dict):
            raise VerificationError("Expected JSON object metadata")
        return response.status, value


def probe_health(fetch, base: str, expected_commit: str, expected_mode: str) -> dict:
    status, body = fetch(base + "/api/health")
    commit = body.get("commit")
    if (
        status != 200
        or body.get("status") != "ok"
        or body.get("service") != "sapling-backend"
        or body.get("model_mode") != expected_mode
        or not isinstance(commit, str)
        or not re.fullmatch(r"[0-9a-f]{7,40}", commit)
        or not expected_commit.startswith(commit)
    ):
        raise VerificationError("Health, model mode or reported commit prefix did not match")
    return {
        "status": "passed",
        "http_status": status,
        "reported_commit": commit,
        "model_mode": expected_mode,
        "full_artifact_identity_verified": False,
    }


def probe_loop(fetch, base: str, user_id: str, expectation: str) -> dict:
    query = urlencode({"user_id": user_id, "session_id": PROBE_SESSION_ID})
    status, body = fetch(base + "/api/learn/loop/status?" + query)
    matched = expectation == "enabled" and status == 200 and body.get("active") is True
    if not matched:
        raise VerificationError(
            "Authenticated loop state did not match; 401 or 404 is not loop proof"
        )
    return {
        "status": "passed",
        "expected_loop": expectation,
        "http_status": status,
        "scope": "Authenticated read-only status for this user (the loop answers for them); does not certify other users, browser fallback, old sessions or zero model writes.",
    }


def fetch_rest(url: str, *, timeout: float, key: str) -> tuple[int, object]:
    """One bounded GET through PostgREST with the service key, as the backend's
    db/connection.py sends it. No redirects; the key is never returned or raised."""
    request = Request(
        url,
        headers={"Accept": "application/json", "apikey": key, "Authorization": f"Bearer {key}"},
        method="GET",
    )
    try:
        response = build_opener(_NoRedirect()).open(request, timeout=timeout)
    except HTTPError as error:
        response = error  # a 404 (function missing) is a classification, not a crash
    with response:
        body = response.read(MAX_RESPONSE_BYTES + 1)
        if len(body) > MAX_RESPONSE_BYTES:
            raise VerificationError("Response exceeded metadata bound")
        try:
            value = json.loads(body)
        except ValueError:
            raise VerificationError("Float probe answered something other than JSON") from None
        return response.status, value


def _same_double(value: object, expected: float) -> bool:
    return isinstance(value, float) and value.hex() == expected.hex()


def _same_single(value: object, expected: float) -> bool:
    return isinstance(value, float) and struct.pack("<f", value) == struct.pack("<f", expected)


def float_probe_result(status: int, body: object) -> dict:
    """spec §13 A136: did a float8, a real and a float8 inside jsonb come back
    through PostgREST as the values the database holds? Rounded output parses
    to a different number: 0.3, 0.123457."""
    if status != 200 or not isinstance(body, list) or len(body) != 1 or not isinstance(body[0], dict):
        raise VerificationError(
            "Float probe did not answer one row; is 20261108162223_learning_exact_floats.sql applied?"
        )
    row = body[0]
    exact = {
        "float8": _same_double(row.get("float8_value"), FLOAT_PROBE_FLOAT8),
        "float4": _same_single(row.get("float4_value"), FLOAT_PROBE_FLOAT4),
        "float8_in_jsonb": _same_double(row.get("jsonb_value"), FLOAT_PROBE_FLOAT8),
    }
    digits = row.get("digits")
    return {
        "status": "passed" if all(exact.values()) else "failed",
        "path": f"PostgREST GET /rest/v1/rpc/{FLOAT_PROBE_RPC} with the service key",
        "exact": exact,
        "extra_float_digits": digits if isinstance(digits, str) and re.fullmatch(r"-?\d{1,2}", digits) else None,
        "scope": "Proves float output for service_role requests; reads no table, writes nothing.",
    }


def rest_float_audit(args) -> dict:
    """The float probe against the PostgREST origin and key in the NAMED env
    variables, after the origin's host matches the explicitly expected one."""
    origin = validate_origin(os.environ.get(args.rest_url_env, "").strip(), args.allow_loopback_http)
    if urlsplit(origin).hostname != args.expected_rest_host:
        raise VerificationError("PostgREST origin did not match the expected host")
    key = os.environ.get(args.rest_key_env, "").strip()
    if not SERVICE_KEY_PATTERN.fullmatch(key):
        raise VerificationError("Service key variable is unset or malformed")
    status, body = fetch_rest(
        f"{origin}/rest/v1/rpc/{FLOAT_PROBE_RPC}", timeout=args.timeout, key=key
    )
    return float_probe_result(status, body)


def audit_database(
    conn, inventory: dict[str, str], rpcs: dict[str, list[str]], reference: dict | None = None
) -> dict:
    """Established migration-ops metadata reads only; never invoke the RPCs."""
    with conn.cursor() as cur:
        cur.execute("SHOW transaction_read_only")
        if cur.fetchone()[0] != "on":
            raise VerificationError("Database metadata connection is not read-only")
    if not ledger_exists(conn):
        raise VerificationError(
            "Migration ledger missing; do not baseline or apply from this verifier"
        )
    recorded = recorded_filenames(conn)
    pending, orphans = ledger_diff(sorted(inventory), recorded)
    with conn.cursor() as cur:
        cur.execute(
            "SELECT table_name, column_name, data_type FROM information_schema.columns "
            "WHERE table_schema = 'public' AND table_name = ANY(%s)",
            (list(REQUIRED_COLUMNS),),
        )
        actual = {(table, column): kind for table, column, kind in cur.fetchall()}
        cur.execute(
            "SELECT table_name, column_name, is_nullable, column_default "
            "FROM information_schema.columns WHERE table_schema = 'public' AND table_name = ANY(%s)",
            (sorted({table for table, _column in REQUIRED_COLUMN_ATTRIBUTES}),),
        )
        attributes = {
            (table, column): (nullable, default)
            for table, column, nullable, default in cur.fetchall()
        }
        cur.execute(
            "SELECT p.proname, pg_get_function_identity_arguments(p.oid) "
            "FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace "
            "WHERE n.nspname='public' AND p.proname = ANY(%s)",
            (list(rpcs),),
        )
        actual_rpcs = {(name, _arguments(args)) for name, args in cur.fetchall()}
        cur.execute(
            "SELECT rolname, rolconfig FROM pg_roles WHERE rolname = ANY(%s)",
            (sorted(REQUIRED_ROLE_SETTINGS),),
        )
        role_settings = {
            role: dict(item.split("=", 1) for item in (config or []) if "=" in item)
            for role, config in cur.fetchall()
        }
    missing_role_settings = [
        f"{role}.{name}={value}"
        for role, settings in REQUIRED_ROLE_SETTINGS.items()
        for name, value in settings.items()
        if role_settings.get(role, {}).get(name) != value
    ]
    missing_columns = [
        f"{table}.{column}:{kind}"
        for table, columns in REQUIRED_COLUMNS.items()
        for column, kind in columns.items()
        if actual.get((table, column)) != kind
    ]
    missing_rpcs = [
        name + "(" + args + ")"
        for name, signatures in rpcs.items()
        for args in signatures
        if (name, args) not in actual_rpcs
    ]
    wrong_attributes = [
        f"{table}.{column}:nullable={expected[0]},default={expected[1]}"
        for (table, column), expected in REQUIRED_COLUMN_ATTRIBUTES.items()
        if attributes.get((table, column)) != expected
    ]
    changed = []
    if reference is not None:
        if (
            not isinstance(reference, dict)
            or not reference
            or any(
                not isinstance(name, str)
                or not isinstance(digest, str)
                or not re.fullmatch(r"[0-9a-f]{64}", digest)
                for name, digest in reference.items()
            )
        ):
            raise VerificationError("Invalid prior migration hash reference")
        changed = sorted(
            name for name in recorded & reference.keys() if inventory.get(name) != reference[name]
        )
    return {
        "status": "passed"
        if not (
            pending
            or orphans
            or missing_columns
            or wrong_attributes
            or missing_rpcs
            or missing_role_settings
            or changed
        )
        else "failed",
        "read_only": True,
        "recorded_count": len(recorded),
        "pending": pending,
        "orphans": orphans,
        "missing_or_wrong_type_columns": missing_columns,
        "missing_or_wrong_column_attributes": wrong_attributes,
        "missing_rpc_signatures": missing_rpcs,
        # spec §13 A136: the setting is stored; --rest-float-probe proves PostgREST applies it
        "missing_role_settings": missing_role_settings,
        "changed_applied_reference_files": changed,
        "prior_reference_supplied": reference is not None,
        "prior_reference_covers_all_recorded": reference is not None
        and recorded <= reference.keys(),
        "database_function_bodies_constraints_rls_backfill_verified": False,
        "ledger_content_checksums_available": False,
    }


def database_audit(args, inventory, rpcs):
    # Lazy import of the existing migration operations seam; no runtime app
    # config, .env loading, new REST client or default DB contact.
    from scripts import migration_drift_report as drift

    value = os.environ.get(args.db_url_env, "")
    target = urlsplit(value)
    if (
        target.scheme not in {"postgres", "postgresql"}
        or target.hostname != args.expected_db_host
        or target.port != args.expected_db_port
        or target.port == TRANSACTION_POOLER_PORT
    ):
        raise VerificationError(
            "Explicit database host/port did not match the selected environment variable"
        )
    reference = (
        json.loads(args.migration_reference.read_text()) if args.migration_reference else None
    )
    with drift.psycopg.connect(
        value,
        connect_timeout=DB_CONNECT_TIMEOUT_S,
        options=(
            "-c default_transaction_read_only=on"
            f" -c statement_timeout={DB_STATEMENT_TIMEOUT_MS}"
            f" -c lock_timeout={DB_LOCK_TIMEOUT_MS}"
        ),
    ) as conn:
        conn.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY")
        return audit_database(conn, inventory, rpcs, reference)


def audit_log(path: Path) -> dict:
    with path.open("rb") as stream:
        raw = stream.read(MAX_LOG_BYTES + 1)
    if len(raw) > MAX_LOG_BYTES:
        raise VerificationError("Log exceeds bound; provide a bounded deployment-window capture")
    text = raw.decode("utf-8", errors="replace")
    counts = {
        name: sum(bool(pattern.search(line)) for line in text.splitlines())
        for name, pattern in LOG_PATTERNS.items()
    }
    return {
        "status": "attention" if any(counts.values()) else "no_matching_lines",
        "sha256": hashlib.sha256(raw).hexdigest(),
        "bytes": len(raw),
        "matching_line_counts": counts,
        "log_window_and_delivery_verified": False,
        "raw_lines_exported": False,
        "qualification": "No matches does not prove telemetry is enabled, delivered or complete. Operator must bind the capture to its deployment/time window.",
    }


def _parse_args(argv) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--probe", action="store_true", help="Perform bounded actual GET probes")
    parser.add_argument("--api-base")
    parser.add_argument("--web-base")
    parser.add_argument(
        "--expected-commit",
        help="Reviewed full 40-character commit; health only proves its reported prefix",
    )
    parser.add_argument("--expect-model-mode", choices=("real", "function"), default="real")
    parser.add_argument("--allow-loopback-http", action="store_true")
    parser.add_argument("--timeout", type=float, default=DEFAULT_PROBE_TIMEOUT_S)
    parser.add_argument("--session-token-file", type=Path)
    parser.add_argument("--user-id")
    parser.add_argument(
        "--expect-loop",
        choices=("enabled",),
        help=(
            "The loop's state for --user-id: enabled = the loop's status route answers "
            "for that user (the loop is always on; there is no flag or kill switch)."
        ),
    )
    parser.add_argument(
        "--db-audit",
        action="store_true",
        help="Explicit read-only migration metadata audit; reads only the named URL env var",
    )
    parser.add_argument("--db-url-env", default="SUPABASE_DB_URL")
    parser.add_argument("--expected-db-host")
    parser.add_argument("--expected-db-port", type=int)
    parser.add_argument(
        "--migration-reference",
        type=Path,
        help="Previously approved filename->SHA256 JSON, not a self-certified live schema",
    )
    parser.add_argument(
        "--rest-float-probe",
        action="store_true",
        help="One bounded GET of the read-only float probe through PostgREST with the service "
        "key (spec §13 A136); reads only the named URL and key env vars",
    )
    parser.add_argument("--rest-url-env", default="SUPABASE_URL")
    parser.add_argument("--rest-key-env", default="SUPABASE_SERVICE_KEY")
    parser.add_argument("--expected-rest-host")
    parser.add_argument("--log", type=Path, action="append", default=[])
    parser.add_argument(
        "--output", type=Path, help="New JSON proof file; an existing proof is never overwritten"
    )
    return parser.parse_args(argv)


def _new_report() -> dict:
    return {
        "schema_version": 1,
        "checked_at": datetime.now(timezone.utc).isoformat(),
        "release_authorized": False,
        "checks": {},
        "unverified": [
            "Deployment configuration and full artifact provenance",
            "Migration SQL history, bodies, constraints, RLS and existing-data compatibility",
            "Authenticated browser kill-switch/re-enable and rollback rehearsal",
            "Telemetry delivery, incomplete-run reconciliation, alert routing and owner acknowledgement",
            "Independent learning validity and real-provider reliability",
        ],
    }


def _timeout_ok(timeout: float) -> bool:
    return 0 < timeout <= MAX_PROBE_TIMEOUT_S


def _probe_loop_status(args, api: str, report: dict) -> None:
    """The authenticated loop-status probe, when its three inputs came together."""
    if bool(args.expect_loop) != bool(args.session_token_file) or bool(args.expect_loop) != bool(
        args.user_id
    ):
        raise VerificationError(
            "Loop expectation, token file and QA user ID must be supplied together"
        )
    if not args.expect_loop:
        return
    if not args.session_token_file or not args.user_id:
        raise VerificationError(
            "Loop verification needs explicit owner-token file and matching QA user ID"
        )
    token = read_session_token(args.session_token_file)

    def authenticated(url):
        return fetch_json(url, timeout=args.timeout, token=token)

    report["checks"]["loop_status"] = probe_loop(authenticated, api, args.user_id, args.expect_loop)
    token = ""


def _run_probes(args, report: dict) -> None:
    """--probe: the health of both origins, then the loop status."""
    if not args.probe:
        if args.expect_loop or args.session_token_file or args.user_id:
            raise VerificationError("Credentials and loop expectations require explicit --probe")
        return
    if (
        not args.expected_commit
        or not re.fullmatch(r"[0-9a-f]{40}", args.expected_commit)
        or not _timeout_ok(args.timeout)
    ):
        raise VerificationError(
            "Probe requires a reviewed full commit and a positive timeout at most "
            f"{MAX_PROBE_TIMEOUT_S} seconds"
        )
    api = validate_origin(args.api_base or "", args.allow_loopback_http)
    web = validate_origin(args.web_base or "", args.allow_loopback_http)
    report["expected_commit"] = args.expected_commit

    def fetch(url):
        return fetch_json(url, timeout=args.timeout)

    report["checks"]["api_health"] = probe_health(
        fetch, api, args.expected_commit, args.expect_model_mode
    )
    report["checks"]["web_proxy_health"] = probe_health(
        fetch, web, args.expected_commit, args.expect_model_mode
    )
    _probe_loop_status(args, api, report)


def _run_db_audit(args, report: dict, inventory: dict[str, str], directory: Path) -> None:
    if not args.db_audit:
        if args.expected_db_host or args.expected_db_port or args.migration_reference:
            raise VerificationError(
                "Database target/reference arguments require explicit --db-audit"
            )
        return
    if (
        not args.expected_db_host
        or not args.expected_db_port
        or not ENV_NAME_PATTERN.fullmatch(args.db_url_env)
    ):
        raise VerificationError(
            "Database audit needs explicit expected host/port and URL variable name"
        )
    report["checks"]["database_metadata"] = database_audit(
        args, inventory, required_rpcs(directory)
    )


def _run_float_probe(args, report: dict) -> None:
    if not args.rest_float_probe:
        if args.expected_rest_host:
            raise VerificationError("PostgREST target arguments require explicit --rest-float-probe")
        return
    if (
        not args.expected_rest_host
        or not ENV_NAME_PATTERN.fullmatch(args.rest_url_env)
        or not ENV_NAME_PATTERN.fullmatch(args.rest_key_env)
        or not _timeout_ok(args.timeout)
    ):
        raise VerificationError(
            "Float probe needs an expected host, URL and key variable names and a "
            f"positive timeout at most {MAX_PROBE_TIMEOUT_S} seconds"
        )
    report["checks"]["rest_float_round_trip"] = rest_float_audit(args)


def _overall_status(args, report: dict) -> str:
    if any(value["status"] in {"failed", "attention"} for value in report["checks"].values()):
        return "attention"
    if args.probe or args.db_audit or args.rest_float_probe or args.log:
        return "requested_checks_passed_not_release_approval"
    return "plan_only_no_live_checks"


def _run_checks(args, report: dict) -> None:
    directory = BACKEND / "db" / "migrations"
    inventory = migration_inventory(directory)
    report["migration_sha256"] = inventory
    report["checks"]["local_inventory"] = {"status": "passed", "files": len(inventory)}
    _run_probes(args, report)
    _run_db_audit(args, report, inventory, directory)
    _run_float_probe(args, report)
    for index, path in enumerate(args.log):
        report["checks"][f"log_{index + 1}"] = audit_log(path)
    if migration_inventory(directory) != inventory:
        raise VerificationError("Migration files changed during verification")
    report["status"] = _overall_status(args, report)


def main(argv=None) -> int:
    args = _parse_args(argv)
    report = _new_report()
    try:
        _run_checks(args, report)
    except Exception as error:  # noqa: BLE001 - the CLI's top-level handler: every failure becomes the JSON report's status
        report["status"] = "failed"
        report["error_type"] = type(error).__name__
        report["error"] = (
            str(error)
            if isinstance(error, VerificationError)
            else "Details omitted; no credential or response content exported"
        )
    encoded = json.dumps(report, indent=2) + "\n"
    if args.output:
        # O_EXCL also rejects symlinks and preserves prior reports.
        fd = os.open(args.output, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, "w") as stream:
            stream.write(encoded)
    print(encoded, end="")
    return 1 if report["status"] in {"failed", "attention"} else 0


if __name__ == "__main__":
    raise SystemExit(main())
