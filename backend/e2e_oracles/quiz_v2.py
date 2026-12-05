"""`quiz_v2` oracle: the new quiz's write invariants, judged over already-
gathered rows. Pure — stdlib only, no IO (e2e_oracles contract).

These are the things a unit test cannot see, because they are about what is
actually IN the database after a real session ran through the real stack:

(a) **No answer is sitting in plaintext.** `quiz_v2_items.key_json` and
    `hints_json` hold the answer and three graded hints, and
    `quiz_v2_item_responses.answer_json` holds what the student wrote. A
    row whose value parses as JSON never went through `encrypt_json`, and
    the `ciphertext` oracle's rule applies here too.

(b) **The analytics table holds no prose.** `quiz_v2_item_events.meta` is
    plaintext by design, so it is the one place a sentence could leak into
    a table an operator reads (invariant 14). A value that is a long string
    is a finding, whatever it says.

(c) **Every response belongs to an item of its session.** A response whose
    item is gone, or whose item belongs to another student's session, is a
    cascade that did not fire or a write that crossed an owner.

(d) **One answer, one attempt.** `(item_id, round, attempt)` is UNIQUE in
    the schema; a duplicate here means the constraint is missing in the
    environment, which is how a double-tapped Check silently scores twice.

(e) **A served item was never a dropped one.** Checking refuses an item
    before it is stored, so a stored item carrying a `dropped` gate verdict
    means something wrote past the pipeline.

(f) **XP is derived, not invented.** Every `mastery_xp_events` row's
    `total_after` must equal the running sum of its amounts for that
    student: the ledger is append-only and each row states where the total
    landed, so a mismatch means a writer outside
    `services/mastery_xp_service.py`.
"""

from __future__ import annotations

import json

from e2e_oracles.findings import Finding

_ORACLE = "quiz_v2"
_SAMPLE = 20  # ids listed per finding's evidence sample

#: Spec §3.4: `meta` holds counts and enums. Nothing in it should be long
#: enough to be a sentence — the longest legitimate value is a reason enum.
_MAX_META_CHARS = 64

#: The sealed columns, by table. A value that PARSES as JSON never went
#: through `encrypt_json`: ciphertext is an opaque string.
_SEALED = {
    "quiz_v2_sessions": ("plan_json",),
    "quiz_v2_items": ("payload_json", "key_json", "hints_json"),
    "quiz_v2_item_responses": ("answer_json", "feedback_json"),
}


def _looks_sealed(value) -> bool:
    """Whether a stored value is ciphertext rather than readable JSON.

    None is sealed-by-absence: an optional column that was never written
    is not a leak. A dict or list arrived as JSONB — plaintext. A string
    that parses as JSON is plaintext that was merely serialised.
    """
    if value is None:
        return True
    if isinstance(value, (dict, list)):
        return False
    if not isinstance(value, str):
        return True
    try:
        json.loads(value)
    except (TypeError, ValueError):
        return True
    return False


def _sample(ids) -> list:
    return sorted(ids)[:_SAMPLE]


def sealed_findings(rows_by_table: dict[str, list[dict]]) -> list[Finding]:
    """(a) Nothing a student or a model wrote is readable in the table."""
    out: list[Finding] = []
    for table, columns in _SEALED.items():
        rows = rows_by_table.get(table) or []
        for column in columns:
            leaked = [
                str(r.get("id")) for r in rows
                if column in r and not _looks_sealed(r.get(column))
            ]
            if leaked:
                out.append(Finding(
                    oracle=_ORACLE,
                    summary=(
                        f"{table}.{column} is readable in the database: "
                        f"{len(leaked)} row(s) hold plaintext where ciphertext "
                        f"is expected (a value that parses as JSON never went "
                        f"through encrypt_json)"
                    ),
                    evidence={"ids": _sample(leaked)},
                ))
    return out


def event_meta_findings(events: list[dict]) -> list[Finding]:
    """(b) The one plaintext table holds counts and enums, never prose."""
    wordy = []
    for row in events:
        meta = row.get("meta")
        if not isinstance(meta, dict):
            continue
        for key, value in meta.items():
            if isinstance(value, str) and len(value) > _MAX_META_CHARS:
                wordy.append(f"{row.get('id')}:{key}")
    if not wordy:
        return []
    return [Finding(
        oracle=_ORACLE,
        summary=(
            "quiz_v2_item_events.meta holds something sentence-shaped: that "
            "table is plaintext by design and must carry counts and enums "
            "only (invariant 14), so a long string in it is a student's or a "
            "model's words in a table an operator reads"
        ),
        evidence={"keys": _sample(wordy)},
    )]


def ownership_findings(
    items: list[dict], responses: list[dict], sessions: list[dict]
) -> list[Finding]:
    """(c) Every response hangs off an item of a session that exists."""
    session_ids = {str(s.get("id")) for s in sessions}
    item_session = {str(i.get("id")): str(i.get("session_id")) for i in items}

    orphan_items = [
        str(i.get("id")) for i in items
        if str(i.get("session_id")) not in session_ids
    ]
    orphan_responses = [
        str(r.get("id")) for r in responses
        if str(r.get("item_id")) not in item_session
    ]

    out: list[Finding] = []
    if orphan_items:
        out.append(Finding(
            oracle=_ORACLE,
            summary=(
                "quiz_v2_items rows whose session is gone: the ON DELETE "
                "CASCADE did not fire, or the item was written against a "
                "session that never existed"
            ),
            evidence={"ids": _sample(orphan_items)},
        ))
    if orphan_responses:
        out.append(Finding(
            oracle=_ORACLE,
            summary=(
                "quiz_v2_item_responses rows whose item is gone: a graded "
                "answer with no question, so the cascade did not fire or the "
                "response crossed into another session"
            ),
            evidence={"ids": _sample(orphan_responses)},
        ))
    return out


def attempt_findings(responses: list[dict]) -> list[Finding]:
    """(d) One answer per (item, round, attempt) — the idempotency record."""
    seen: dict[tuple, list[str]] = {}
    for row in responses:
        key = (str(row.get("item_id")), str(row.get("round")),
               int(row.get("attempt") or 0))
        seen.setdefault(key, []).append(str(row.get("id")))
    duplicates = [ids for ids in seen.values() if len(ids) > 1]
    if not duplicates:
        return []
    return [Finding(
        oracle=_ORACLE,
        summary=(
            "two responses share one (item, round, attempt): that triple is "
            "UNIQUE in the schema and is what makes a retried POST "
            "idempotent, so two rows means the constraint is missing here — "
            "which is how a double-tapped Check scores twice"
        ),
        evidence={"ids": _sample([i for group in duplicates for i in group])},
    )]


def gate_findings(items: list[dict]) -> list[Finding]:
    """(e) A dropped item is never stored, let alone served."""
    dropped = [
        str(i.get("id")) for i in items
        if (i.get("generation_meta") or {}).get("gate") == "dropped"
    ]
    if not dropped:
        return []
    return [Finding(
        oracle=_ORACLE,
        summary=(
            "a stored quiz item carries a `dropped` gate verdict: checking "
            "refuses one before it is written (§6.5 step 3), so a stored one "
            "means something wrote past the pipeline (A145: a dropped "
            "question is served to no one)"
        ),
        evidence={"ids": _sample(dropped)},
    )]


def xp_findings(xp_events: list[dict]) -> list[Finding]:
    """(f) Every ledger row's `total_after` is the running sum."""
    by_user: dict[str, list[dict]] = {}
    for row in xp_events:
        by_user.setdefault(str(row.get("user_id")), []).append(row)

    broken: list[str] = []
    for rows in by_user.values():
        running = 0
        for row in sorted(rows, key=lambda r: str(r.get("created_at") or "")):
            running += int(row.get("amount") or 0)
            if int(row.get("total_after") or 0) != running:
                broken.append(str(row.get("id")))
    if not broken:
        return []
    return [Finding(
        oracle=_ORACLE,
        summary=(
            "mastery_xp_events.total_after is not the running sum: the "
            "ledger is append-only and each row states where the total "
            "landed (§3.6b), so a mismatch means a writer outside "
            "services/mastery_xp_service.py or a row inserted out of order"
        ),
        evidence={"ids": _sample(broken)},
    )]


def quiz_v2_findings(
    *,
    sessions: list[dict],
    items: list[dict],
    responses: list[dict],
    events: list[dict],
    xp_events: list[dict],
) -> list[Finding]:
    """Every quiz v2 judgement, over rows the gatherer already read."""
    rows_by_table = {
        "quiz_v2_sessions": sessions,
        "quiz_v2_items": items,
        "quiz_v2_item_responses": responses,
    }
    return [
        *sealed_findings(rows_by_table),
        *event_meta_findings(events),
        *ownership_findings(items, responses, sessions),
        *attempt_findings(responses),
        *gate_findings(items),
        *xp_findings(xp_events),
    ]


__all__ = [
    "attempt_findings",
    "event_meta_findings",
    "gate_findings",
    "ownership_findings",
    "quiz_v2_findings",
    "sealed_findings",
    "xp_findings",
]
