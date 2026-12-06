"""The learning loop's scan set (spec §13 A93/A101; owner decision 1): every
item POSED to a student and not yet graded — `posed_items`.

Moved out of routes/learn_loop.py with the #118 layout (spec §13 A149), and
into the loop's package (was services/loop_posed.py) when the route was split
into services/loop/: the loop's turn assembly reads it once per turn, and the
loop's integrity guard on the AI surfaces OUTSIDE the loop
(services/integrity_guard.py, spec §13 A125) reads the same set through the
package (`from services.loop import posed_items`). The loop's modules import
`posed_items` and `_ts` from here under the names they always used, so a
`patch_loop("posed_items")` reaches the loop's own reads, and a patch on
`services.loop.posed.posed_items` the guard's.

PKG-06: `learning.loop_state_store` (its `seen_hashes`) is a PKG-06 module, so
this module is a sanctioned PKG-06 importer (the whole services/loop/ package
is; tests/test_learning_zpd_policy.py); nothing the app loads at boot imports
it — the loop's modules do, and the guard only inside an active guard.
"""
from __future__ import annotations

import logging
from datetime import datetime, timezone

from db.connection import page_all, table
from db.scope import runs_as_service
from learning.help_ledger import ungraded_posed_window
from learning.loop_state_store import seen_hashes
from learning.params import LOOP_SCAN_POSED_MAX
from services.check_item_service import items_by_hash, items_by_ids
from services.session_modes import NOT_REVIEW, REVIEW_MODE

# Log records keep the name they had in routes/learn_loop.py, as every module
# of the package does: an operator (or a caplog test) filters on it.
logger = logging.getLogger("routes.learn_loop")

POSES = "posttest_poses"  # spec §13 A87: the post-test commits when it is opened
_FLASHCARD_KEY_PREFIX = "fc:"  # a review session's flashcard entry key (learning/review.py)
_OLDEST = datetime.min.replace(tzinfo=timezone.utc)  # the rank of an unknown posed time


def _ts(value) -> datetime | None:
    """A posed-at time from Unix seconds or an ISO string (None if unreadable)."""
    if isinstance(value, bool) or value is None:
        return None
    if isinstance(value, (int, float)):
        return datetime.fromtimestamp(float(value), timezone.utc)
    try:
        ts = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except ValueError:
        return None
    return ts if ts.tzinfo else ts.replace(tzinfo=timezone.utc)


@runs_as_service  # spec §13 A148: reads service-only loop tables; called by the notes/flashcards integrity guard
def posed_items(user_id: str, *, now: datetime) -> tuple[list[tuple], datetime | None] | None:
    """A93 (owner decision 1, M2): (item, first posed at) for every item POSED to
    the student and not yet graded — every session's ungraded steps (ended or
    closed sessions too) and its probe item, each ungraded review item, every
    unanswered post-test pose (expired too), and the help ledger's 'posed' rows.

    Spec §13 A101 (focused review M1): an item that is CURRENTLY OPEN — an
    ungraded step, an open review entry, a probe's current item, an unanswered
    pose — is always in the set, whether or not the student has evidence on it
    (review serves previously-seen items; dropping them reopened laundering).
    The seen filter (`seen_hashes`) applies only to the ledger's historical
    'posed' rows. (M2 (a)/(d)): the candidates are ranked by posed time and cut
    to the newest LOOP_SCAN_POSED_MAX BEFORE any item is loaded, then loaded in
    batched reads (`items_by_ids`, `items_by_hash`). The second element is the
    edge of what was left out — the newest candidate beyond the window, or
    (minor 3) the oldest ledger row read when that read hit its row limit —
    at which the caller records an 'unscanned' marker, so every older ungraded
    item grades as assisted. None when any of it cannot be read."""
    try:
        open_ids: dict[str, datetime | None] = {}  # check item id → first posed
        open_hashes: dict[str, datetime | None] = {}  # question hash → first posed
        _open_session_items(user_id, open_ids, open_hashes)
        _open_review_items(user_id, open_ids)
        pose_course = _open_poses(user_id, open_hashes)
        ledger, edge = ungraded_posed_window(user_id, LOOP_SCAN_POSED_MAX)
        ledger_hashes = {qh for qh, _ in ledger}
        historical = _unseen_history(user_id, ledger, open_hashes)
        kept, overflow = _scan_window(open_ids, open_hashes, historical, edge, now)
        found: dict[str, tuple] = {}
        ids = sorted(k for kind, k, _ in kept if kind == "id")
        for item in items_by_ids(ids) if ids else []:
            found.setdefault(item.question_hash, (item, open_ids.get(item.id)))
        hashes = sorted(k for kind, k, _ in kept if kind != "id" and k not in found)
        for item in items_by_hash(hashes) if hashes else []:
            qh = item.question_hash
            if qh in pose_course and qh not in ledger_hashes and pose_course[qh] != item.course_id:
                continue  # a pose's hash names an item of ITS course only
            found.setdefault(qh, (item, open_hashes.get(qh, historical.get(qh))))
        ranked = sorted(found.values(), key=lambda pair: pair[1] or _OLDEST, reverse=True)
        return ranked, overflow
    except Exception as exc:  # noqa: BLE001 - A93/A101 fails closed: an unread scan set is None, which callers refuse on
        logger.warning("posed items could not be read (%s)", type(exc).__name__)
        return None


def open_checks(user_id: str, offering_ids: list[str]) -> list[tuple[str, str]]:
    """(session id, question hash) of every check OPEN right now in the student's
    live loop sessions on these offerings: the step a session is on, not yet graded,
    and its check-in's current item. Spec §13 A156: the checks a lesson artifact
    made now counts as help on. One read of the student's own `sessions` rows,
    in the caller's scope (no service opt-out); raises when it fails (the caller
    makes nothing)."""
    found: list[tuple[str, str]] = []
    if not offering_ids:
        return found
    for row in page_all(
        table("sessions"),
        "id,current:loop_state->>current,steps:loop_state->steps,probe:loop_state->probe",
        filters={
            "user_id": f"eq.{user_id}",
            "offering_id": f"in.({','.join(offering_ids)})",
            "close_json": "is.null",  # never an equality on the ciphertext (invariant 9)
            "ended_at": "is.null",
            **NOT_REVIEW,
        },
        order="id",
    ):
        active = row.get("current")
        entry = (row.get("steps") or {}).get(active) if isinstance(active, str) else None
        if isinstance(active, str) and isinstance(entry, dict) and entry.get("graded_at") is None:
            found.append((row["id"], active))
        cur = (row.get("probe") or {}).get("current") if isinstance(row.get("probe"), dict) else None
        if isinstance(cur, dict) and cur.get("question_hash"):
            found.append((row["id"], cur["question_hash"]))
    return found


def _keep(store: dict, key, at) -> None:
    """Record ``key`` in ``store`` at its earliest known posed time."""
    if not key:
        return
    if key not in store or (at is not None and (store[key] is None or at < store[key])):
        store[key] = at


def _open_session_items(user_id: str, open_ids: dict, open_hashes: dict) -> None:
    """Every (non-review) session's ungraded steps and its probe's current item."""
    for row in page_all(
        table("sessions"),
        "id,steps:loop_state->steps,probe:loop_state->probe",
        filters={"user_id": f"eq.{user_id}", **NOT_REVIEW},
        order="id",
    ):
        for entry in (row.get("steps") or {}).values():
            if isinstance(entry, dict) and entry.get("graded_at") is None:
                _keep(open_ids, entry.get("check_item_id"), _ts(entry.get("first_shown_at")))
        cur = (row.get("probe") or {}).get("current") if isinstance(row.get("probe"), dict) else None
        if isinstance(cur, dict):
            _keep(open_hashes, cur.get("question_hash"), None)


def _open_review_items(user_id: str, open_ids: dict) -> None:
    """Every review session's open, ungraded check entries (flashcards are not
    check items, so their entries are skipped)."""
    for row in page_all(
        table("sessions"),
        "id,open:loop_state->open",
        filters={"user_id": f"eq.{user_id}", "mode": f"eq.{REVIEW_MODE}", "loop_state->open": "not.is.null"},
        order="id",
    ):
        for key, entry in (row.get("open") or {}).items():
            if (
                isinstance(entry, dict)
                and not str(key).startswith(_FLASHCARD_KEY_PREFIX)
                and entry.get("graded_at") is None
            ):
                _keep(open_ids, entry.get("item_id"), _ts(entry.get("served_at")))


def _open_poses(user_id: str, open_hashes: dict) -> dict[str, str]:
    """Every unanswered post-test pose (expired too); returns the course each
    pose's hash names (a pose's hash is matched against ITS course on load)."""
    pose_course: dict[str, str] = {}
    for pose in table(POSES).select(
        "course_id,question_hash,posed_at",
        filters={"user_id": f"eq.{user_id}", "answered_at": "is.null"},
    ) or []:
        _keep(open_hashes, pose.get("question_hash"), _ts(pose.get("posed_at")))
        if pose.get("question_hash"):
            pose_course[pose["question_hash"]] = pose.get("course_id")
    return pose_course


def _unseen_history(user_id: str, ledger, open_hashes: dict) -> dict[str, datetime | None]:
    """Split the ledger's 'posed' rows: an open hash is always scanned (its
    earliest pose counts); the rest are historical, and M1's seen filter
    applies to those only."""
    historical: dict[str, datetime | None] = {}
    for qh, at in ledger:
        if qh in open_hashes:
            _keep(open_hashes, qh, at)  # open: always scanned; the earliest pose counts
        else:
            _keep(historical, qh, at)
    if historical:  # M1: the seen filter reads the historical rows only
        seen = seen_hashes(user_id)
        historical = {qh: at for qh, at in historical.items() if qh not in seen}
    return historical


def _scan_window(
    open_ids: dict, open_hashes: dict, historical: dict, edge: datetime | None, now: datetime
) -> tuple[list[tuple], datetime | None]:
    """M2 (a)/(d): rank every candidate by posed time and keep the newest
    LOOP_SCAN_POSED_MAX; the overflow edge is the newest one left out, or the
    ledger read's own edge, whichever is later."""
    candidates = sorted(
        [("id", k, at) for k, at in open_ids.items()]
        + [("hash", k, at) for k, at in open_hashes.items()]
        + [("ledger", k, at) for k, at in historical.items()],
        key=lambda c: c[2] or _OLDEST,
        reverse=True,
    )
    kept, left = candidates[:LOOP_SCAN_POSED_MAX], candidates[LOOP_SCAN_POSED_MAX:]
    overflow = (left[0][2] or now) if left else None
    if edge is not None:
        overflow = edge if overflow is None else max(overflow, edge)
    return kept, overflow
