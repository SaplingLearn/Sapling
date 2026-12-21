"""Check items: storage, sources, generation (learning loop PKG-04; spec §2,
§4, §13 A2/A22/A23/A24).

Items are COURSE assets keyed on (course_id, concept_key), where concept_key =
services/graph_service._normalize_concept(concept_name) — never a student's
graph_nodes row (A2). Nothing here writes graph_nodes (spec §8.1).

Encryption: prompt, reference_answer, rubric_json, common_wrong_json,
options_json, correct_option, canonical_answer and final_answer (A34) are
encrypted at write (services/encryption.py) and decrypted at read in
`_row_to_item`, the single decrypt boundary. question_hash is the plaintext lookup key, hashed from the
PLAINTEXT prompt before encryption. No filter, order or join here ever names
an encrypted column (invariant 9).

Sources (A23): an item is drafted only from a document that is shared course
material — `chunk_visibility.decide_visibility` decides, never re-derived
here — and only from its SHARED chunks. The one exception (A172): a course a
student typed themselves (services/custom_courses.py) is drafted from its
owner's course material in THAT course — ownership positively confirmed, the
share screen passed — and its PRIVATE chunks; at most
CHECK_ITEM_MAX_CONCEPTS_PER_OWNED_DOC concepts per upload, on the owner's
budget and attribution. Only deletion withdraws such a source (an opt-out of
sharing leaves its items), and staff never see those items (the review
queue, the key audit and the item statistics leave typed courses out).

Quality (A113, A123): every stored row carries learning.item_lint's flags
(`lint_flags`, plaintext codes — flagged items are stored, never dropped); a
question staff retired for its course (learning/item_reports.py) is never
stored again, and `retire_course_item` voids its evidence through the single
graph writer, then deletes it through the same retire path as A23/A34. A
question its reporters quarantined is stored again when re-drafted, held like
its other rows (`reports_threshold`, below).

Alignment (A119): before a generation pass writes, every valid draft of the
call goes through ONE alignment check (agents/check_items_verify.py) and
learning/item_alignment.py applies its answers — an unasked criterion is
dropped, an item is re-tagged to the concept it tests, or rejected — with what
changed recorded beside the lint codes and `aligned_at` stamped. The check
failing closes the write (the call's drafts are dropped, a later run redrafts
them). `create_items` stores without it: tests and evals only.

Keys (A124): then every aligned draft is solved BLIND by a model of another
family (agents/check_items_solve.py: the question, an mc_reason item's
options under their stored letters and the call's passages — never the key,
rubric or reference), and learning/item_keys.py compares the answer with the
key in code (option letter; number within the tolerance; free text by equal
answer tokens, else ONE key-match call per batch, agents/
check_items_key_match.py). Agreement stores the item with
`canonical_verified`; a different answer, or "the passages do not settle one",
stores it HELD (`key_disputed` / `key_unsolved` in lint_flags) — never served,
its key never released, listed first-class in the A113 review queue until an
admin approves it (which confirms the key) or retires it; a draft the check
gave no usable answer for is dropped alone; an unavailable check drops the
call's drafts (fail closed). `key_checked_at` is stamped on every checked row.
Held items are withdrawn from every student read here (`list_items`,
`items_for_concepts`, `get_check_item`) exactly as a retired one is; the scan
reads (`items_by_ids`, `items_by_hash`) and the admin reads keep them.
scripts/backfill_check_item_keys.py checks stored rows; the human audit
(`record_item_audit`, learning/item_audit.py) measures what is left.

Staff holds (A123) are the same hold under two more codes
(learning/checks.py STAFF_HOLD_FLAGS): `reports_threshold` while reporters'
quarantine waits for staff, `staff_retired` from a staff retire until the
rows are deleted. A confirmed key lifts neither; only a staff decision does.
The database derives both from check_item_reviews — the report and decision
functions write them onto the course item's rows in the decision's own
transaction, and a trigger re-derives them on every later insert or flag
write — so nothing here sets or clears one (a rewrite keeps them, `kept_flags`,
only so as not to fight that trigger).
"""

from __future__ import annotations

import contextvars
import functools
import hashlib
import json
import logging
import threading
from collections import Counter, deque
from collections.abc import Callable, Iterable, Iterator
from concurrent.futures import Future, ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from typing import NamedTuple, cast

import httpx
from agents._run import run_agent_sync
from agents.check_items import CheckItemsUnavailable, draft_items
from agents.check_items_key_match import MatchItem, match_keys, matches
from agents.check_items_solve import SolveItem, solutions, solve_items
from agents.check_items_topup import draft_mc_topup
from agents.check_items_varied import draft_items_varied
from agents.check_items_varied_topup import draft_mc_topup_varied
from agents.check_items_combo import draft_combo_items
from agents.check_items_combo_verify import (
    ComboVerifyItem,
    component_verdicts,
    verify_combo_items,
)
from agents.check_items_verify import VerifyItem, verdicts, verify_items
from agents.deps import SaplingDeps
from db.connection import page_all, pg_quote_value, table
from db.scope import runs_as_service
from learning.checks import (
    KEY_AUDIT_AMBIGUOUS,
    KEY_AUDIT_WRONG,
    KEY_HOLD_FLAGS,
    KEY_UNCORROBORATED,
    PROVENANCE_FLAGS,
    REPORTS_THRESHOLD,
    STAFF_HOLD_FLAGS,
    UNSOURCED,
    CheckItem,
    CheckItemDraft,
    Option,
    RubricItem,
    WrongReason,
    clean_chunk_ids,
    common_wrong,
    content_criteria,
    held,
    held_flags,
    item_id,
    key_held_flags,
    lettered_options,
    parse_tolerance,
    question_hash,
    rank_chunks_for_concept,
    repair_draft,
    rubric_entries,
    stored_rubric,
    validate_draft,
)
from learning.evidence import PREREQ_RELATIONSHIP_TYPE
from learning.item_alignment import (
    ALIGNMENT_FLAGS,
    Alignment,
    Verdict,
    align,
    align_components,
    kept_flags,
    merge_flags,
)
from learning.item_audit import CORRECT
from learning.item_keys import (
    TO_MATCH,
    KeyCheck,
    KeySubject,
    audited_flags,
    checked_flags,
    compare,
    settle,
)
from learning.item_lint import LINT_FLAGS, lint_check_item, lint_item
from learning.item_reports import (
    AUDIT_HOLD,
    AUDITS,
    QUARANTINED,
    RETIRED,
    audit_holds,
    review_statuses,
)
from learning.multi_concept import combinations, combo_key, components_of
from learning.multi_concept import label as multi_concept_label
from learning.surface import Surface, SurfacedCheckItemDraft, from_varied, surface, surface_of
from learning.params import (
    CHECK_ITEM_CONCEPTS_PER_CALL,
    CHECK_ITEM_DIFFICULTIES,
    CHECK_ITEM_DRAFT_PENDING_TTL_S,
    CHECK_ITEM_DRAFT_QUEUE_PER_USER,
    CHECK_ITEM_DRAFT_WORKERS,
    CHECK_ITEM_INITIAL_PER_CONCEPT,
    CHECK_ITEM_MAX_CHUNKS,
    CHECK_ITEM_MAX_CONCEPTS_PER_DOC,
    CHECK_ITEM_MAX_CONCEPTS_PER_OWNED_DOC,
    CHECK_ITEM_MC_MIN_PER_CONCEPT,
    CHECK_ITEM_MC_TOPUP_CALLS,
    CHECK_ITEM_REDRAFT_FAILURE_TTL_DAYS,
    CHECK_ITEM_REDRAFT_MAX_FAILURES,
    CHECK_ITEM_SOLVE_MAX_ITEMS,
    CHECK_ITEM_VERIFY_MAX_ITEMS,
    CHECK_ITEM_BACKFILL_MIN_CHUNK_SCORE,
    EDGE_PREREQ_SOURCE_IS_PREREQ,
    ITEM_AUDIT_VERDICTS,
    MULTI_CONCEPT_COMBOS_PER_CALL,
    MULTI_CONCEPT_DIFFICULTY,
    MULTI_CONCEPT_ITEMS_PER_COMBO,
    SURFACE_REPRESENTATIONS,
)
from services.academics import course_offering_ids
from services.chunk_visibility import (
    COURSE_MATERIAL,
    MIN_SHARE_CONFIDENCE,
    PRIVATE,
    SHARED,
    SOURCE_APP,
    _share_flags,
    decide_visibility,
)
from services.custom_courses import (
    OwnershipUnavailable,
    offering_courses,
    offering_is_owned,
    owned_course_ids,
    owned_course_ids_of,
    owner_confirmed_course,
)
from services.chunker import chunk_document
from services.encryption import (
    ENCRYPTED_COLUMNS,
    bind,
    decrypt,
    encrypt,
    decrypt_if_present,
    derive_key,
    encrypt_if_present,
    encrypt_json,
)
from services.events_service import log_event
from services.graph_service import _normalize_concept
from services.request_context import current_request_id
from services.share_screen import screen_from_stored

logger = logging.getLogger("sapling.services.check_items")

_TABLE = "check_items"
_FEATURE = "check_items"  # the drafting runs' usage feature, model slot and request-id prefix
_LOG_HASH_CHARS = 12  # hex chars of a question_hash a log line carries
_ON_CONFLICT = "course_id,concept_key,question_hash"
_MC_REASON = "mc_reason"
_NUMERIC = "numeric"
_COLUMNS = (
    "id,course_id,concept_key,document_id,format,difficulty,prompt,reference_answer,"
    "rubric_json,common_wrong_json,options_json,correct_option,answer_kind,"
    "canonical_answer,tolerance,canonical_verified,stepwise,source_chunk_ids,"
    "source_document_ids,question_hash,graded,created_at,final_answer,lint_flags,"
    "surface_representation"
)
#: The plaintext columns the A113 review queue lists an item by (never text);
#: canonical_verified says whether a key-hold code still holds it (A124).
_QUEUE_COLUMNS = (
    "id,course_id,concept_key,question_hash,format,difficulty,lint_flags,canonical_verified"
)
#: What the A119 alignment backfill reads: every request-path column, when the
#: alignment check last passed the row (NULL = never), when the A124 key check
#: did (a re-key carries it), and the encrypted A140 surface_context (a re-key
#: carries it too). surface_representation rides _COLUMNS (W4.1b pose chrome);
#: surface_context stays backfill/familiarity-only (ciphertext; concept_surfaces
#: decrypts it). aligned_at / key_checked_at stay off the request path.
_ALIGN_COLUMNS = _COLUMNS + ",aligned_at,key_checked_at,surface_context"
#: What a re-tag copies besides _COLUMNS: the A124 key check's time and the
#: A140 surface_context (still ciphertext; representation rides _COLUMNS).
_RETAG_CARRIED = ("key_checked_at", "surface_context")
#: What the A124 key backfill reads: every column, and when the key check last
#: ran on the row (NULL = never).
_KEY_COLUMNS = _COLUMNS + ",key_checked_at"
#: Every code the review queue lists an item for: the A113 linter's, A119's,
#: the holds (A124's key holds, A123's staff holds) and the A128 provenance
#: code (`unsourced`, which is no hold), in item_alignment.merge_flags' order.
QUEUE_FLAGS = (
    *LINT_FLAGS, *ALIGNMENT_FLAGS, *KEY_HOLD_FLAGS, *PROVENANCE_FLAGS, *STAFF_HOLD_FLAGS
)

#: What derive_key names the secret the correct mc_reason option's slot is
#: keyed with (A37): the client is sent each item's question_hash, so the slot
#: must not be computable from it alone.
OPTION_SLOT_PURPOSE = "check_items.option_slot.v1"

# The A24 answerable stub ("is this item answerable from these
# passages?", meant for services/learning_decisions.py::item_answerable and
# never called) is gone: the A124 blind solve answers that question for every
# draft before it is stored — an item the passages do not settle is held
# (`key_unsolved`), never served.


def concept_key(name: str) -> str:
    """The A2 course concept key: graph_service's normalizer, imported."""
    return _normalize_concept(name)


# ── write ──────────────────────────────────────────────────────────────────


def _build_row(
    course_id: str,
    key: str,
    document_id: str | None,
    draft: CheckItemDraft,
    *,
    allowed: set[str],
    source_docs: list[str],
    flags: Iterable[str] = (),
    aligned_at: str | None = None,
    verified: bool = False,
    key_checked_at: str | None = None,
    unsourced: bool = False,
) -> dict:
    qh = question_hash(draft.prompt)  # PLAINTEXT, before encryption
    multi_concept_components = components_of(key)  # A141: None for a concept's own key
    cited = clean_chunk_ids(draft, allowed)
    if unsourced and not cited:
        # A128: drafted from extracted text because the document's indexing
        # failed — no passage to cite. Stored like any other item; the code
        # puts it in the review queue and behind its sourced siblings.
        flags = (*flags, UNSOURCED)
    # A37 review: an mc_reason rubric ends with code's reason criterion.
    rubric = [r.model_dump() for r in stored_rubric(draft)]
    # A37: an mc_reason item's wrong reasons are its distractors' misconceptions,
    # the keys its stored options carry; free and teachback pair their lists.
    wrong = [w.model_dump() for w in common_wrong(draft)]
    rid = item_id(course_id, key, qh)

    def seal(column: str, value):
        return encrypt_if_present(value, bind=bind(_TABLE, column, rid))

    options = None
    correct_option = None
    texts: list[str] = []
    correct: int | None = None
    if draft.format == _MC_REASON:
        # A37: code letters the options and places the correct one at a slot
        # keyed by the server secret; the stored shape ([{letter, text,
        # wrong_key}] + the letter) is what the grader and the routes read.
        lettered, letter = lettered_options(draft, slot_key=derive_key(OPTION_SLOT_PURPOSE))
        options = encrypt_json([o.model_dump() for o in lettered],
                               bind=bind(_TABLE, "options_json", rid))
        correct_option = seal("correct_option", letter)
        texts = [o.text for o in lettered]
        correct = next(i for i, o in enumerate(lettered) if o.letter == letter)
    numeric = draft.answer_kind == _NUMERIC
    row = {
        "id": rid,
        "course_id": course_id,
        "concept_key": key,
        "document_id": document_id,
        "format": draft.format,
        "difficulty": draft.difficulty,
        "prompt": seal("prompt", draft.prompt),
        "reference_answer": seal("reference_answer", draft.reference_answer),
        # A34: stated by the generator, verbatim from the reference; validated.
        "final_answer": seal("final_answer", draft.final_answer),
        "rubric_json": seal("rubric_json", json.dumps(rubric)),
        "common_wrong_json": seal("common_wrong_json", json.dumps(wrong)),
        "options_json": options,
        "correct_option": correct_option,
        "answer_kind": draft.answer_kind,
        "canonical_answer": seal("canonical_answer", draft.canonical_answer) if numeric else None,
        "tolerance": parse_tolerance(draft),
        # A22: never an agent output; true only on an independent agreement
        # check (A124: the blind solve agreed with the key) or an instructor
        # confirmation (an admin's approval, an audit verdict "correct").
        "canonical_verified": verified,
        "stepwise": draft.stepwise,
        "source_chunk_ids": cited,
        "source_document_ids": source_docs,
        "question_hash": qh,
        # A32: every generated item is practice material, never graded coursework.
        "graded": False,
        # A113: the item-flaw linter over the STORED shape (lettered options,
        # the correct one by its letter) — what lint_check_item reads back, so
        # the backfill agrees. Codes only; flagged items are stored, not dropped.
        # A119: then what the alignment check changed (learning.item_alignment);
        # A124: then a key-hold code when the blind solve disputed the key;
        # A128: then `unsourced` when it cites no passage of a failed index.
        "lint_flags": merge_flags(lint_item(draft.prompt, texts, correct), flags),
        # A119: when the alignment check passed this draft; None = never checked
        # (create_items), which the alignment backfill picks up.
        "aligned_at": aligned_at,
        # A124: when the key check ran on this draft (agreed or held); None =
        # never (create_items), which the key backfill picks up.
        "key_checked_at": key_checked_at,
    }
    if isinstance(draft, SurfacedCheckItemDraft):
        # A140: the varied drafter's descriptor — the representation (a closed
        # enum, plaintext) and the context label (item content, encrypted),
        # whole or absent. Only a varied run's rows name the two columns, so a
        # plain run writes exactly the row it always did; every row of a varied
        # run names both (one upsert's rows share their keys).
        found = surface_of(draft)
        row["surface_representation"] = found.representation if found else None
        row["surface_context"] = seal("surface_context", draft.surface_context) if found else None
    if multi_concept_components is not None:
        # A141: a multi-concept item's apex and components (plaintext concept
        # keys, like concept_key, which is their SEP-joined form)
        row["apex_key"] = multi_concept_components[0]
        row["component_keys"] = list(multi_concept_components)
    return row


# A draft whose prompt a stored item of the concept already has (A37; Z09: the
# main pass too, never only the top-up): the stored item is kept as it is.
_REPEAT = "repeat: the prompt is a stored item's"
# A draft whose prompt is a question retired for the course (A113).
_RETIRED = "retired: the prompt repeats a question withdrawn from this course"
# A draft whose prompt is a question its reporters quarantined (A123): stored,
# held like the question's other rows, so it serves no one until staff decide.
_QUARANTINED = "quarantined: the prompt repeats a question held for staff review"
# A draft whose prompt is a question staff audited wrong or ambiguous (A124),
# with no approval since (Z09): stored held under the audit's code, so a key
# staff found wrong is never served again on a model's say-so.
_AUDITED = "audited: the prompt repeats a question whose key staff found wrong or ambiguous"


class _ConceptWrite(NamedTuple):
    """What one concept's write stored and dropped."""

    ids: list[str]  # the NEW rows written (Z09: never a stored row rewritten)
    # of those, the mc_reason rows a student can be served (A124: a held one is
    # not, so it counts toward no A37 floor): id -> difficulty
    mc_reason: dict[str, int]
    # each dropped (or, A124, held) mc_reason draft's reasons, "; "-joined
    mc_drops: list[str]
    # A119/A124: drafts dropped because a check gave no complete verdict for
    # them — the check's outcome, not the concept's (A41's allowlist)
    unverified: int = 0


class _Screened(NamedTuple):
    """One draft after repair and validation (and, on the generation path, the
    A119 alignment check and the A124 key check): stored as `draft`, or
    dropped for `reasons`."""

    format: str
    draft: CheckItemDraft | None  # repaired and valid; None = dropped
    # why it was dropped (or, A124, why it is stored held), "; "-joined
    reasons: str = ""
    flags: tuple[str, ...] = ()  # A119: what the alignment check changed; A124: a hold code
    aligned: bool = False  # A119: the alignment check passed it
    unverified: bool = False  # A119/A124: dropped for want of a verdict
    verified: bool = False  # A124: the blind solve agreed with its key
    key_checked: bool = False  # A124: the key check ran on it (agreed or held)


def _screen(course_id: str, concept_key: str, drafts: Iterable[CheckItemDraft]) -> list[_Screened]:
    """Repair each draft where no guess is needed (A37; logged at INFO by
    rule) and validate it (invalid → dropped + WARNING naming every rule), in
    draft order."""
    out: list[_Screened] = []
    for draft in drafts:
        draft, repairs = repair_draft(draft)
        if repairs:
            logger.info(
                "check item draft repaired (course=%s concept=%s format=%s): %s",
                course_id,
                concept_key,
                draft.format,
                "; ".join(repairs),
            )
        reasons = validate_draft(draft)
        if reasons:
            logger.warning(
                "check item draft dropped (course=%s concept=%s format=%s): %s",
                course_id,
                concept_key,
                draft.format,
                "; ".join(reasons),
            )
            out.append(_Screened(draft.format, None, "; ".join(reasons)))
            continue
        out.append(_Screened(draft.format, draft))
    return out


def _store_drafts(
    course_id: str,
    concept_key: str,
    document_id: str | None,
    drafts: Iterable[CheckItemDraft],
    *,
    allowed_chunk_ids: Iterable[str] = (),
    source_document_ids: Iterable[str] = (),
    limit: int | None = None,
    exclude_ids: Iterable[str] = (),
) -> _ConceptWrite:
    """create_items, saying what it stored and why each mc_reason draft was
    dropped (the A37 top-up feeds those reasons back): `_screen`, then
    `_store_screened`. No alignment check (A119) and no key check (A124): the
    generation path screens, aligns, solves and stores in `_write_checked`."""
    return _store_screened(
        course_id,
        concept_key,
        document_id,
        _screen(course_id, concept_key, drafts),
        allowed_chunk_ids=allowed_chunk_ids,
        source_document_ids=source_document_ids,
        limit=limit,
        exclude_ids=exclude_ids,
    )


def _store_screened(
    course_id: str,
    concept_key: str,
    document_id: str | None,
    screened: Iterable[_Screened],
    *,
    allowed_chunk_ids: Iterable[str] = (),
    source_document_ids: Iterable[str] = (),
    limit: int | None = None,
    exclude_ids: Iterable[str] = (),
    unsourced: bool = False,
) -> _ConceptWrite:
    """Store the screened drafts of one concept in ONE insert, saying what it
    stored and why each mc_reason draft was dropped. `limit` caps the valid
    rows stored (the top-up's missing count); the rest are logged, not stored.
    Z09: a drafting write only ever ADDS rows. A draft whose row id is already
    stored (one read of the batch's ids; the id is the prompt's question_hash
    under the concept) or is in `exclude_ids` (the top-up's own) is a repeat:
    dropped before `limit` counts it, so it never takes a new one's slot and
    never rewrites the stored item — its key, its hold, staff's audit verdict
    or approval — and it is not counted as stored, so a concept whose drafter
    only repeats its stored stems fails its pass (A41). The insert itself is
    ON CONFLICT DO NOTHING, so a row stored after that read is not rewritten
    either. A draft of a question retired for the course (A113) is dropped
    the same way, after one read of the batch's decisions; that read raises
    like the insert does, so a blip drops the batch (the caller reports
    StorageError) rather than risk re-publishing a retired key. A draft of a
    question staff audited wrong or ambiguous with no approval since
    (item_reports.audit_holds) is stored held under the audit's code with
    `canonical_verified` false, the hold `record_item_audit` put on the
    question's other rows. A119: an aligned draft
    carries the check's flags and `aligned_at`. A124: a key-checked draft
    carries `key_checked_at` and, agreed, `canonical_verified`; a held one its
    hold code — it is stored, but serves no one, so it takes no `limit` slot
    and counts toward no A37 floor, and its hold reason reaches the top-up.
    A123: a draft of a question its reporters quarantined is stored held the
    same way (`reports_threshold`: the database's trigger adds it whatever
    this write says — it is added here too so the slot count sees the hold).
    A128: `unsourced` (the call showed passages of a document whose indexing
    failed) marks every row that cites no chunk; it is no hold, so such a row
    still serves and takes its slot."""
    source_docs = sorted({d for d in source_document_ids if d})
    if not source_docs and document_id:
        source_docs = [document_id]
    built, unverified = _built_rows(
        course_id,
        concept_key,
        document_id,
        screened,
        allowed=set(allowed_chunk_ids),
        source_docs=source_docs,
        unsourced=unsourced,
    )
    if _corroboration_on():
        # Trov #174, flag `check_item_corroborated_keys` (off = this line is
        # skipped and the rows are written exactly as before).
        _hold_uncorroborated([b for _, b in built if isinstance(b, dict)])
    hashes = [b["question_hash"] for _, b in built if isinstance(b, dict)]
    decided = review_statuses(course_id, hashes) if hashes else {}
    audited = audit_holds(course_id, hashes) if hashes else {}
    exclude = set(exclude_ids) | _stored_ids(b["id"] for _, b in built if isinstance(b, dict))
    rows, mc_drops, counts = _triage_rows(built, decided, audited, exclude, limit)
    # DO NOTHING on conflict (Z09): a row stored since the read above is never
    # rewritten by a draft. What is counted as stored is what the insert says
    # it wrote (its representation lists only the inserted rows), so a row a
    # concurrent run stored first is a repeat here too, never a second success.
    inserted = _insert_new([row for row, _ in rows])
    stored: list[dict] = []
    for row, kind in rows:
        if row["id"] not in inserted:
            counts["repeat"] += 1
        else:
            stored.append(row)
            if kind:
                counts[kind] += 1
    _log_store(counts, limit, course_id, concept_key)
    return _ConceptWrite(
        [r["id"] for r in stored],
        {
            r["id"]: r["difficulty"]
            for r in stored
            if r["format"] == _MC_REASON and not _row_held(r)
        },
        _resolve_drops(mc_drops, inserted),
        unverified,
    )


#: Trov #174: the flag behind the stricter key rule (services/feature_flags.py).
CORROBORATION_FLAG = "check_item_corroborated_keys"
#: Independent course-material documents a verified key needs under it.
CORROBORATING_SOURCES = 2


def _corroboration_on() -> bool:
    """The stricter key rule is on. Global (no student: drafting serves a
    course). `flag_on` fails closed to off, which writes as before."""
    from services.feature_flags import flag_on

    return flag_on(CORROBORATION_FLAG, None)


def _independent_course_sources(chunk_ids: Iterable[str]) -> dict[str, set[str]]:
    """{chunk id: the uploaders of its live source documents that are course
    material now}. Raises on a failed read (the caller holds)."""
    ids = sorted({c for c in chunk_ids if c})
    docs_of: dict[str, set[str]] = {}
    for start in range(0, len(ids), _DOC_ID_BATCH):
        batch = ids[start : start + _DOC_ID_BATCH]
        for r in page_all(
            table("course_chunk_sources"), "chunk_id,doc_id",
            filters={"chunk_id": "in.(" + ",".join(pg_quote_value(c) for c in batch) + ")"},
            order="chunk_id,doc_id",
        ):
            if r.get("doc_id"):
                docs_of.setdefault(r["chunk_id"], set()).add(r["doc_id"])
    docs = sorted({d for found in docs_of.values() for d in found})
    uploader: dict[str, str] = {}
    for start in range(0, len(docs), _DOC_ID_BATCH):
        batch = docs[start : start + _DOC_ID_BATCH]
        for row in table("documents").select(
            SOURCE_DOCUMENT_COLUMNS,
            filters={
                "id": "in.(" + ",".join(pg_quote_value(d) for d in batch) + ")",
                "deleted_at": "is.null",
            },
        ) or []:
            if row.get("user_id") and _document_is_course_material_now(row):
                uploader[row["id"]] = row["user_id"]
    return {
        cid: {uploader[d] for d in found if d in uploader} for cid, found in docs_of.items()
    }


def _hold_uncorroborated(rows: list[dict]) -> None:
    """Trov #174 (F2): the blind solve shows a key agrees with its passages,
    not that the passages are right. Under `check_item_corroborated_keys` a
    VERIFIED row keeps its verification only when the passages it cites come
    from at least CORROBORATING_SOURCES course-material documents uploaded by
    different students; otherwise it is stored HELD (`key_uncorroborated`,
    canonical_verified false) for staff to approve or retire in the review
    queue. A read that fails holds every verified row (fail closed). Rows
    edited in place; held rows are unchanged."""
    verified = [r for r in rows if r.get("canonical_verified")]
    if not verified:
        return
    try:
        sources = _independent_course_sources(
            c for r in verified for c in (r.get("source_chunk_ids") or [])
        )
    except (httpx.HTTPError, RuntimeError, ValueError) as exc:
        logger.warning("check items: corroboration read failed (%s); holding verified drafts",
                       type(exc).__name__)
        sources = {}
    held = 0
    for row in verified:
        uploaders = {u for c in row.get("source_chunk_ids") or [] for u in sources.get(c, ())}
        if len(uploaders) >= CORROBORATING_SOURCES:
            continue
        row["canonical_verified"] = False
        row["lint_flags"] = merge_flags(row.get("lint_flags"), [KEY_UNCORROBORATED])
        held += 1
    if held:
        logger.info("check items: %d verified draft(s) held as key_uncorroborated", held)


def _built_rows(
    course_id: str,
    concept_key: str,
    document_id: str | None,
    screened: Iterable[_Screened],
    *,
    allowed: set[str],
    source_docs: list[str],
    unsourced: bool,
) -> tuple[list[tuple[_Screened, str | dict]], int]:
    """`_store_screened`'s rows: (the entry, the reasons it was dropped) or
    (the entry, its row), in draft order, and the count of unverified drops."""
    stamp = _utcnow().isoformat()
    built: list[tuple[_Screened, str | dict]] = []
    unverified = 0
    for entry in screened:
        if entry.draft is None:
            built.append((entry, entry.reasons))
            unverified += entry.unverified
            continue
        built.append(
            (
                entry,
                _build_row(
                    course_id,
                    concept_key,
                    document_id,
                    entry.draft,
                    allowed=allowed,
                    source_docs=source_docs,
                    flags=entry.flags,
                    aligned_at=stamp if entry.aligned else None,
                    verified=entry.verified,
                    key_checked_at=stamp if entry.key_checked else None,
                    unsourced=unsourced,
                ),
            )
        )
    return built, unverified


#: A row `_triage_rows` skips before its insert: the _STORE_LOG kind it counts
#: under and the mc_reason drop reason it reports.
_SKIP_DROPS = {"retired": _RETIRED, "repeat": _REPEAT}


def _skipped(row: dict, status: str | None, seen: set[str], exclude: set[str]) -> str | None:
    """Why a built row is not inserted: "retired", "" (named twice in this
    batch: one upsert may not name a row twice, and it is one item), "repeat",
    or None when it goes on to the insert."""
    if status == RETIRED:
        return "retired"
    if row["id"] in seen:
        return ""
    if row["id"] in exclude:
        return "repeat"
    return None


def _stored_kind(
    status: str | None, audit_code: str | None, held: bool, reasons: str
) -> tuple[str, str, bool]:
    """A row to insert: the _STORE_LOG kind it counts under, the held reason
    the top-up reads, and whether it serves (takes a `limit` slot)."""
    if status == QUARANTINED:
        return "quarantined", _QUARANTINED, False
    if audit_code:
        return "audited", _AUDITED, False
    if held:
        return "", reasons, False
    return "", "", True


def _triage_rows(built, decided, audited, exclude: set[str], limit: int | None):
    """Decide each built row of `_store_screened`, in draft order. Returns
    (each row to insert with its _STORE_LOG kind, the mc_reason drops — a drop
    reason, or (row id, held reason) for a row the insert decides — and the
    counts so far)."""
    rows: list[tuple[dict, str]] = []
    seen: set[str] = set()
    mc_drops: list[str | tuple[str, str]] = []
    counts: Counter[str] = Counter()
    served = 0
    for entry, row in built:
        is_mc = entry.format == _MC_REASON
        if not isinstance(row, dict):
            if is_mc:
                mc_drops.append(row)
            continue
        status = decided.get(row["question_hash"])
        skip = _skipped(row, status, seen, exclude)
        if skip is not None:
            if skip:
                counts[skip] += 1
                if is_mc:
                    mc_drops.append(_SKIP_DROPS[skip])
            continue
        audit_code = audited.get(row["question_hash"])
        _hold_as_decided(row, status, audit_code)
        held = _row_held(row)
        if limit is not None and not held and served >= limit:
            counts["surplus"] += 1
            continue
        seen.add(row["id"])
        kind, reason, serves = _stored_kind(status, audit_code, held, entry.reasons)
        served += serves
        rows.append((row, kind))
        if is_mc:
            mc_drops.append((row["id"], reason))
    return rows, mc_drops, counts


def _resolve_drops(drops: list[str | tuple[str, str]], inserted: set[str]) -> list[str]:
    """`_store_screened`'s mc_reason drop reasons, in draft order: a row the
    insert did not write is a repeat (Z09); a written row reports its held
    reason, and a served one none."""
    out: list[str] = []
    for drop in drops:
        if isinstance(drop, str):
            out.append(drop)
            continue
        row_id, reason = drop
        if row_id not in inserted:
            out.append(_REPEAT)
        elif reason:
            out.append(reason)
    return out


def _insert_new(rows: list[dict]) -> set[str]:
    """Z09: insert `rows` ON CONFLICT DO NOTHING in one call and return the ids
    the insert wrote: a DO NOTHING conflict returns no representation for the
    row it skipped, so a row stored since `_stored_ids`' read is not counted.
    Raises on a PostgREST failure."""
    if not rows:
        return set()
    out = table(_TABLE).upsert(
        rows, on_conflict=_ON_CONFLICT, ignore_duplicates=True, columns="id"
    )
    sent = {r["id"] for r in rows}
    return {r["id"] for r in out or [] if isinstance(r, dict) and r.get("id") in sent}


def _row_held(row: dict) -> bool:
    """A124, A123: a stored row (its plaintext columns) is held off every student path."""
    return held_flags(row.get("lint_flags"), row.get("canonical_verified"))


def _stored_ids(item_ids: Iterable[str]) -> set[str]:
    """Z09: the ids among `item_ids` that are already stored, one `in.(...)`
    read per _HASH_BATCH ids. Raises on a failed read."""
    ids = sorted({i for i in item_ids if i})
    found: set[str] = set()
    for start in range(0, len(ids), _HASH_BATCH):
        batch = ids[start : start + _HASH_BATCH]
        rows = table(_TABLE).select(
            "id", filters={"id": "in.(" + ",".join(pg_quote_value(i) for i in batch) + ")"}
        )
        found.update(r["id"] for r in rows or [] if isinstance(r, dict) and r.get("id") in batch)
    return found


def _hold_as_decided(row: dict, status: str | None, audit_code: str | None) -> None:
    """Hold a new row of a question staff have decided on, in place: A123's
    `reports_threshold` for a quarantined question (the database's trigger
    adds it whatever the write says; it is added here so the slot count sees
    it), and Z09's audit code for a question staff audited wrong or ambiguous
    (item_reports.audit_holds), its key unconfirmed — the hold
    `record_item_audit` put on the question's other rows."""
    if status == QUARANTINED:
        row["lint_flags"] = merge_flags(row.get("lint_flags"), [REPORTS_THRESHOLD])
    if audit_code:
        row["lint_flags"] = merge_flags(row.get("lint_flags"), [audit_code])
        row["canonical_verified"] = False


#: `_store_screened`'s log line per outcome it counts (draft counts, never text).
_STORE_LOG = {
    "repeat": "%d draft(s) repeat a stored item's prompt; not stored",
    "retired": "%d draft(s) repeat a question retired for the course; not stored",
    "quarantined": "%d draft(s) repeat a question quarantined for the course; stored held",
    "audited": (
        "%d draft(s) repeat a question whose key staff audited wrong or ambiguous; stored held"
    ),
}


def _log_store(counts: Counter, limit: int | None, course_id: str, concept_key: str) -> None:
    for kind, line in _STORE_LOG.items():
        if counts[kind]:
            logger.info(
                "check items: " + line + " (course=%s concept=%s)",
                counts[kind],
                course_id,
                concept_key,
            )
    if counts["surplus"]:
        logger.info(
            "check items: %d valid draft(s) beyond the %d asked for; not stored "
            "(course=%s concept=%s)",
            counts["surplus"],
            limit,
            course_id,
            concept_key,
        )


def create_items(
    course_id: str,
    concept_key: str,
    document_id: str | None,
    drafts: Iterable[CheckItemDraft],
    *,
    allowed_chunk_ids: Iterable[str] = (),
    source_document_ids: Iterable[str] = (),
) -> list[str]:
    """Repair each draft where no guess is needed (A37; logged at INFO by
    rule), validate it (invalid → dropped + WARNING naming every rule), then
    insert every valid NEW row in ONE call on (course_id, concept_key,
    question_hash) — a row already stored is a repeat, never rewritten (Z09).
    Returns the stored ids. Raises on a PostgREST failure (the
    caller logs it). It runs NO alignment check (A119) and NO key check
    (A124), and stamps neither `aligned_at` nor `key_checked_at` (its rows are
    unverified): tests and evals call it; generation writes through
    `_write_checked`, and no application module calls this (pinned)."""
    return _store_drafts(
        course_id,
        concept_key,
        document_id,
        drafts,
        allowed_chunk_ids=allowed_chunk_ids,
        source_document_ids=source_document_ids,
    ).ids


# ── read ───────────────────────────────────────────────────────────────────


def _json_column(row: dict, column: str, default):
    """Decrypt + json.loads one JSON column; WARNING and `default` on failure
    (a bad row never fails a read)."""
    raw = row.get(column)
    if raw is None:
        return default
    try:
        return json.loads(decrypt_if_present(raw, bind=bind(_TABLE, column, row)))
    except (TypeError, ValueError):
        logger.warning("check item %s: %s is not valid JSON", row.get("id"), column)
        return default


def _hydrate(model, entries, column: str, item_id_: str):
    try:
        return [model(**e) for e in entries]
    except (TypeError, ValueError):
        logger.warning("check item %s: %s has an unexpected shape", item_id_, column)
        return None


def _surface_representation(value) -> str | None:
    """A140 / W4.1b: closed enum only; unknown or missing → None (no figure)."""
    return value if value in SURFACE_REPRESENTATIONS else None


def _row_to_item(row: dict) -> CheckItem:
    """The single decrypt boundary for check_items rows."""
    rid = row.get("id")

    def opened(column: str):
        return decrypt_if_present(row.get(column), bind=bind(_TABLE, column, rid))

    rubric = _hydrate(RubricItem, _json_column(row, "rubric_json", []), "rubric_json", rid) or []
    wrong = (
        _hydrate(WrongReason, _json_column(row, "common_wrong_json", []), "common_wrong_json", rid)
        or []
    )
    options = None
    raw_options = _json_column(row, "options_json", None)
    if raw_options is not None:
        options = _hydrate(Option, raw_options, "options_json", rid)
    return CheckItem(
        id=rid,
        course_id=row.get("course_id"),
        concept_key=row.get("concept_key"),
        document_id=row.get("document_id"),
        format=row.get("format"),
        difficulty=row.get("difficulty"),
        prompt=opened("prompt") or "",
        reference_answer=opened("reference_answer") or "",
        rubric=rubric,
        common_wrong=wrong,
        options=options,
        correct_option=opened("correct_option"),
        answer_kind=row.get("answer_kind") or "free",
        canonical_answer=opened("canonical_answer"),
        tolerance=row.get("tolerance"),
        canonical_verified=bool(row.get("canonical_verified")),
        stepwise=bool(row.get("stepwise")),
        source_chunk_ids=list(row.get("source_chunk_ids") or []),
        question_hash=row.get("question_hash"),
        graded=bool(row.get("graded")),
        created_at=row.get("created_at"),
        # A140 / W4.1b: plaintext enum for pose figure chrome; fail-closed.
        # surface_context stays off CheckItem (ciphertext; concept_surfaces).
        surface_representation=_surface_representation(row.get("surface_representation")),
        # A34: None on a legacy row — checks.is_servable keeps it from being served.
        final_answer=opened("final_answer"),
        # A113: None on a row the linter has not read yet (plaintext codes).
        lint_flags=_lint_flags(row.get("lint_flags")),
    )


def _lint_flags(value) -> list[str] | None:
    """The stored lint codes, or None (never linted, or not a list of strings)."""
    if not isinstance(value, list):
        return None
    return [v for v in value if isinstance(v, str)]


def _to_items(rows) -> list[CheckItem]:
    items = []
    for row in rows or []:
        try:
            items.append(_row_to_item(row))
        except ValueError:
            # pydantic's ValidationError is a ValueError: a row whose plaintext
            # columns are unusable is skipped, never raised (Error semantics).
            logger.warning("check item %s could not be read; skipped", row.get("id"))
    return items


@runs_as_service  # an item's source documents are its uploaders', never the reader's (A23)
def _with_live_sources(rows) -> list[dict]:
    """A23: the rows whose every source document still exists — not deleted,
    not soft-deleted. Withdrawal retires an item (retire_items_for_documents)
    when its document goes, its uploader opts out, or their account is wiped;
    this read is the serving side of the same rule, so an item a missed or
    failed retirement left behind is never served either. One `in.(…)`
    documents read per _DOC_ID_BATCH cited ids; a row that cites none (no
    source recorded) is kept. An item it withholds is retired on the spot
    (retire_items_for_documents), so a missed retirement heals on the first
    read that meets it. Raises on a failed documents read, like the item read
    it filters (the caller's own error handling applies)."""
    rows = list(rows or [])
    cited = sorted({d for r in rows for d in (r.get("source_document_ids") or []) if d})
    if not cited:
        return rows
    live: set[str] = set()
    for start in range(0, len(cited), _DOC_ID_BATCH):
        batch = cited[start : start + _DOC_ID_BATCH]
        found = table("documents").select(
            "id",
            filters={
                "id": "in.(" + ",".join(pg_quote_value(d) for d in batch) + ")",
                "deleted_at": "is.null",
            },
        )
        live.update(r["id"] for r in found or [] if r.get("id"))
    kept = [r for r in rows if set(r.get("source_document_ids") or []) <= live]
    if len(kept) < len(rows):
        gone = sorted(set(cited) - live)
        logger.warning(
            "check items: %d item(s) cite %d withdrawn document(s); not served, retiring (A23)",
            len(rows) - len(kept),
            len(gone),
        )
        # Self-healing: the retirement a past withdrawal missed (an account
        # wiped before the wipe retired items) happens now, once. A failure is
        # only logged: the read already withholds them.
        try:
            retire_items_for_documents(gone)
        except (httpx.HTTPError, RuntimeError, ValueError) as exc:
            logger.warning("check items: withdrawn-source retirement failed (%s)", type(exc).__name__)
    return kept


def _unheld(items: Iterable[CheckItem]) -> list[CheckItem]:
    """A124: the items no hold withdraws — no key hold, and (A123) no staff
    hold: neither quarantined by reporters nor retired by staff. The student
    reads below drop a held item as if it were retired (A23: nothing serves a
    deleted item, and every loop and review path already handles an item gone
    mid-session — a posed check, an open post-test pose or a served review
    item reads as withdrawn, its key never released)."""
    return [i for i in items if not held(i)]


def list_items(
    course_id: str,
    concept_key: str,
    *,
    format: str | None = None,
    difficulty: int | None = None,
) -> list[CheckItem]:
    """Every item for one course concept a student may be served (A124: no
    held one; A23: none whose source document is gone), filtered on plaintext
    columns only."""
    filters = {"course_id": f"eq.{course_id}", "concept_key": f"eq.{concept_key}"}
    if format is not None:
        filters["format"] = f"eq.{format}"
    if difficulty is not None:
        filters["difficulty"] = f"eq.{difficulty}"
    rows = table(_TABLE).select(_COLUMNS, filters=filters, order="created_at,id")
    return _unheld(_to_items(_with_live_sources(rows)))


def get_check_item(item_id: str, *, include_held: bool = False) -> CheckItem | None:
    """One item by its plaintext `id` (PKG-07: the loop route's ACTIVE item),
    decoded by the same `_row_to_item` decrypt boundary, so `final_answer` and
    `canonical_answer` come back decrypted like every other column. A missing
    id, no row, or a row that cannot be read → None (never raised). A124: a
    held item → None too (withdrawn, as a retired one is) unless
    `include_held` — the admin review queue's read."""
    if not item_id:
        return None
    rows = table(_TABLE).select(_COLUMNS, filters={"id": f"eq.{item_id}"}, limit=1)
    items = _to_items(rows)
    if not include_held:
        items = _unheld(items)
    return items[0] if items else None


def items_for_concepts(course_id: str, concept_keys: Iterable[str]) -> dict[str, list[CheckItem]]:
    """Every item a student may be served (A124: no held one; A23: none whose
    source document is gone, `_with_live_sources`) for the given keys, in ONE
    `in.(...)` select, grouped by key (every requested key present, [] when it
    has none)."""
    keys = list(dict.fromkeys(k for k in concept_keys if k))
    if not keys:
        return {}
    rows = table(_TABLE).select(
        _COLUMNS,
        filters={
            "course_id": f"eq.{course_id}",
            "concept_key": f"in.({','.join(pg_quote_value(k) for k in keys)})",
        },
        order="created_at,id",
    )
    grouped: dict[str, list[CheckItem]] = {k: [] for k in keys}
    for item in _unheld(_to_items(_with_live_sources(rows))):
        grouped.setdefault(item.concept_key, []).append(item)
    return grouped


#: question hashes per `in.(...)` read in items_by_hash (a URL-length bound)
_HASH_BATCH = 100


def items_by_hash(hashes) -> list[CheckItem]:
    """The items with these question hashes, every course (PKG-14, spec §13
    A88: the open post-test poses a served turn is scanned against), decrypted,
    in batches of _HASH_BATCH. The caller matches each to its pose's course.
    A held item is kept (A124): one posed before its hold is still scanned."""
    keys = sorted({h for h in hashes or [] if h})
    out: list[CheckItem] = []
    for i in range(0, len(keys), _HASH_BATCH):
        batch = keys[i : i + _HASH_BATCH]
        rows = table(_TABLE).select(
            _COLUMNS,
            filters={"question_hash": f"in.({','.join(pg_quote_value(h) for h in batch)})"},
            order="id",
        )
        out.extend(_to_items(rows))
    return out


def items_by_ids(ids) -> list[CheckItem]:
    """The items with these plaintext ids, decrypted, in batches of _HASH_BATCH
    (PKG-14, spec §13 A101: the served-text scan set's posed steps and review
    items in a few `in.(...)` reads instead of one get_check_item per id; the
    admin review queue's text). Raises on a failed read (the scan set's caller
    fails closed). A held item is kept (A124): the scan still covers one posed
    before its hold, and staff review it."""
    keys = sorted({i for i in ids or [] if i})
    out: list[CheckItem] = []
    for i in range(0, len(keys), _HASH_BATCH):
        batch = keys[i : i + _HASH_BATCH]
        rows = table(_TABLE).select(
            _COLUMNS,
            filters={"id": f"in.({','.join(pg_quote_value(k) for k in batch)})"},
            order="id",
        )
        out.extend(_to_items(rows))
    return out


#: rows per read while course_has_items looks for an item no key hold withdraws
_HAS_ITEMS_PAGE = 50


def course_has_items(course_id: str) -> bool:
    """Whether the course has any item a student may be served — a held one
    (A124) does not count (feeds /probe/next's no_check_items and the A26 "No
    check items for this course yet" state). Plaintext columns only, read a
    page at a time until one unheld row: almost always the first row, all of
    them only for a course whose every item is held. A multi-concept item
    (spec §13 A141) does not count: it is served only beside its concepts'
    own items, never on its own."""
    offset = 0
    while True:
        rows = table(_TABLE).select(
            "id,concept_key,lint_flags,canonical_verified",
            filters={"course_id": f"eq.{course_id}"},
            order="id",
            limit=_HAS_ITEMS_PAGE,
            offset=offset,
        )
        rows = rows or []
        if any(not _row_held(r) and not components_of(r.get("concept_key")) for r in rows):
            return True
        if len(rows) < _HAS_ITEMS_PAGE:
            return False
        offset += _HAS_ITEMS_PAGE


def concept_surfaces(course_id: str, concept_key: str) -> dict[str, Surface | None]:
    """Spec §13 A140: question_hash → surface descriptor (learning.surface.
    Surface, None without one) of EVERY stored item of one course concept —
    held ones too: a surface a student met stays met when its item is held —
    the contexts decrypted. The cue-familiarity dial's one read per pick. Raises on a failed read (the
    caller degrades to its plain order)."""
    rows = table(_TABLE).select(
        "id,question_hash,surface_representation,surface_context",
        filters={"course_id": f"eq.{course_id}", "concept_key": f"eq.{concept_key}"},
    )
    return {
        row["question_hash"]: surface(
            row.get("surface_representation"),
            decrypt_if_present(row.get("surface_context"), bind=bind(_TABLE, "surface_context", row)),
        )
        for row in rows or []
        if row.get("question_hash")
    }


def multi_concept_items(course_id: str, apex_key: str) -> list[CheckItem]:
    """Spec §13 A141: the course's multi-concept items whose apex is this
    concept, that a student may be served (A124/A123: no held one),
    decrypted, oldest first. Reads the apex_key column (migration
    20261108185101)."""
    rows = table(_TABLE).select(
        _COLUMNS,
        filters={"course_id": f"eq.{course_id}", "apex_key": f"eq.{apex_key}"},
        order="created_at,id",
    )
    return [i for i in _unheld(_to_items(_with_live_sources(rows))) if components_of(i.concept_key)]


def count_items(course_id: str, concept_key: str) -> int:
    rows = table(_TABLE).select(
        "id", filters={"course_id": f"eq.{course_id}", "concept_key": f"eq.{concept_key}"}
    )
    return len(rows or [])


class _GraphNodesRead:
    """A read-only `page_all` handle over graph_nodes. Invariant 1 (PKG-03's
    ast half) allows `table("graph_nodes")` only as a direct `.select` /
    `.select_with_count` read, so the handle is never passed around: every
    page is one direct read, and page_all's paging contract is reused as is."""

    def select_with_count(self, *args, **kwargs):
        return table("graph_nodes").select_with_count(*args, **kwargs)


def coverage(course_id: str) -> tuple[int, int]:
    """(concept keys of the course's graph_nodes that have >= 1 item, concept
    keys of the course's graph_nodes). Both reads page with a total order."""
    scope = {"course_id": f"eq.{course_id}"}
    concepts = {
        concept_key(r.get("concept_name") or "")
        for r in page_all(_GraphNodesRead(), "concept_name", filters=scope, order="id")
    }
    concepts.discard("")
    with_items = {
        r.get("concept_key")
        for r in page_all(table(_TABLE), "concept_key", filters=scope, order="id")
    }
    return len(concepts & with_items), len(concepts)


# ── item quality (A113): the admin review queue and the lint backfill ──────
#
# The queue lists items by plaintext columns only (_QUEUE_COLUMNS) and
# decrypts just the page it shows, through items_by_ids (_row_to_item, the
# single decrypt boundary).


def staff_visible_course(course_id: str | None) -> bool:
    """A172: whether staff may see a course's items. A course a student typed
    is theirs alone — its items are drafted from their private material — so
    the review queue, the key audit and the item statistics leave it out,
    and never decrypt or return its items. Raises on a failed read."""
    return bool(course_id) and not owned_course_ids([course_id])


def _staff_rows(rows: Iterable[dict]) -> list[dict]:
    """The rows of courses staff may see (`staff_visible_course`), in order.
    Raises on a failed read."""
    rows = list(rows)
    owned = owned_course_ids(r.get("course_id") for r in rows)
    return [r for r in rows if r.get("course_id") not in owned]


def flagged_item_rows() -> list[dict]:
    """Every item the linter flagged or the A119 alignment check changed
    (lint_flags overlaps QUEUE_FLAGS), by its plaintext columns, paged.
    Never a typed course's (A172, `staff_visible_course`)."""
    flags = "ov.{" + ",".join(pg_quote_value(f) for f in QUEUE_FLAGS) + "}"
    return _staff_rows(
        page_all(table(_TABLE), _QUEUE_COLUMNS, filters={"lint_flags": flags}, order="id")
    )


def item_rows_for(keys: Iterable[tuple[str, str]]) -> list[dict]:
    """The stored rows of these (course_id, question_hash) course items, by
    their plaintext columns: one `in.(...)` read per _HASH_BATCH hashes, the
    course matched here. A retired item has no row."""
    wanted = {(c, h) for c, h in keys if c and h}
    hashes = sorted({h for _, h in wanted})
    out: list[dict] = []
    for start in range(0, len(hashes), _HASH_BATCH):
        batch = hashes[start : start + _HASH_BATCH]
        rows = table(_TABLE).select(
            _QUEUE_COLUMNS,
            filters={"question_hash": f"in.({','.join(pg_quote_value(h) for h in batch)})"},
            order="id",
        )
        out.extend(r for r in rows or [] if (r.get("course_id"), r.get("question_hash")) in wanted)
    return _staff_rows(out)  # A172: never a typed course's


def items_to_lint(course_id: str | None = None, *, relint: bool = False) -> Iterator[CheckItem]:
    """The items scripts/backfill_check_item_lint.py reads, decrypted: those
    never linted (lint_flags NULL), or every item with `relint` (after a
    linter change); one course or all. Paged, in id order."""
    filters: dict[str, str] = {}
    if course_id:
        filters["course_id"] = f"eq.{course_id}"
    if not relint:
        filters["lint_flags"] = "is.null"
    for row in page_all(table(_TABLE), _COLUMNS, filters=filters, order="id"):
        items = _to_items([row])
        if items:
            yield items[0]


def _pg_array(values: Iterable[str]) -> str:
    """A text[] literal for a PostgREST filter value (codes: no quoting needed,
    but quoted all the same)."""
    return "{" + ",".join('"' + v.replace('"', "") + '"' for v in values) + "}"


def as_read_filters(lint_flags, canonical_verified) -> dict[str, str]:
    """Z35: PostgREST filters that hold a backfill's write to the row as it
    was READ — its `lint_flags` and `canonical_verified`, the two columns a
    staff decision moves (an audit verdict, an approval, a quarantine) and a
    backfill rewrites as absolute values. A backfill reads every row, then
    runs for minutes to hours; a write filtered this way meets no row when a
    decision landed meanwhile, so it never overwrites one (the row is left
    for the next run, which reads it afresh)."""
    flags = "is.null" if lint_flags is None else f"eq.{_pg_array(lint_flags)}"
    return {
        "lint_flags": flags,
        "canonical_verified": "eq.true" if canonical_verified else "eq.false",
    }


def lint_update(item: CheckItem) -> list[str] | None:
    """The item's lint flags as the write path would store them now, or None
    when they equal what is stored (nothing to write). The A119 alignment codes
    and the hold codes already stored are kept: they record what the alignment
    check changed and what a key check, an audit or a staff decision decided,
    which no re-lint can see again (dropping a key-hold code would release a
    held key; a staff-hold code the database restores either way)."""
    flags = merge_flags(lint_check_item(item), kept_flags(item.lint_flags))
    return None if item.lint_flags == flags else flags


_ANY = object()


def store_lint_flags(flags: Iterable[str], item_ids: Iterable[str], *, read_flags=_ANY) -> int:
    """Write one set of lint codes (a plaintext column) onto these items,
    _DOC_ID_BATCH ids per `in.(...)` update; returns how many ids were sent.
    With `read_flags` (the lint backfill, Z35: the flags these rows held when
    it read them, None = never linted) only rows that still hold them are
    written, and it returns how many were. Raises on a failed write."""
    ids = [i for i in dict.fromkeys(item_ids) if i]
    guarded = read_flags is not _ANY
    written = 0
    for start in range(0, len(ids), _DOC_ID_BATCH):
        batch = ids[start : start + _DOC_ID_BATCH]
        filters = {"id": "in.(" + ",".join(pg_quote_value(i) for i in batch) + ")"}
        if not guarded:
            table(_TABLE).update(
                {"lint_flags": list(flags)}, filters=filters, prefer_return_minimal=True
            )
            continue
        filters["lint_flags"] = (
            "is.null" if read_flags is None else f"eq.{_pg_array(cast(Iterable[str], read_flags))}"
        )
        rows = table(_TABLE).update({"lint_flags": list(flags)}, filters={**filters, "select": "id"})
        written += len(rows or [])
    return written if guarded else len(ids)


def relint_course_item(course_id: str, question_hash: str) -> int:
    """Lint every row of a course item the current linter would flag
    differently (`lint_update`), one write per changed row; returns how many
    were written. Spec §13 A123: an approval runs it after lifting a staff
    hold. A row never linted (lint_flags NULL) that a quarantine held carries
    an empty list once the hold is lifted, which reads as "linted clean"
    (checks.lint_rank) — linting it now makes that true. Raises on a failed
    read or write (the approval answers 503; approving again finishes it)."""
    rows = table(_TABLE).select(
        _COLUMNS,
        filters={"course_id": f"eq.{course_id}", "question_hash": f"eq.{question_hash}"},
        order="id",
    )
    written = 0
    for item in _to_items(rows):
        flags = lint_update(item)
        if flags is not None:
            store_lint_flags(flags, [item.id])
            written += 1
    return written


# ── alignment backfill (A119) ───────────────────────────────────────────────
#
# scripts/backfill_check_item_alignment.py re-checks items stored before the
# alignment check existed (aligned_at NULL), or every item with --reverify,
# through the same check and the same learning.item_alignment rules as the
# write path. Evidence is never touched: node_mastery_events keys no foreign
# key on an item, so a re-keyed or rejected (deleted) item leaves every
# evidence row (its check_item_id, node and question_hash) exactly as recorded
# — only a STAFF retire voids evidence (spec §13 A123). Reports and reviews key
# on (course_id, question_hash), which a re-tag keeps.


def items_to_align(
    course_id: str | None = None, *, reverify: bool = False
) -> list[tuple[dict, CheckItem]]:
    """The rows the alignment backfill reads, each with its decrypted item:
    those never checked (aligned_at NULL), or every row with `reverify`; one
    course or all. Paged in id order and read IN FULL before the caller
    writes anything (a write moves a row out of the `aligned_at IS NULL`
    paging). A row that cannot be read is skipped (logged)."""
    filters: dict[str, str] = {}
    if course_id:
        filters["course_id"] = f"eq.{course_id}"
    if not reverify:
        filters["aligned_at"] = "is.null"
    out: list[tuple[dict, CheckItem]] = []
    for row in page_all(table(_TABLE), _ALIGN_COLUMNS, filters=filters, order="id"):
        items = _to_items([row])
        if items:
            out.append((row, items[0]))
    return out


def course_concept_names(course_id: str) -> dict[str, str]:
    """{concept_key: name} over every student's graph_nodes of the course —
    the first name per key, the backfill drafting's rule
    (scripts/backfill_check_items.py) — read-only and paged."""
    names: dict[str, str] = {}
    for row in page_all(
        _GraphNodesRead(), "concept_name", filters={"course_id": f"eq.{course_id}"}, order="id"
    ):
        name = row.get("concept_name") or ""
        key = concept_key(name)
        if key and key not in names:
            names[key] = name
    return names


def check_stored_alignment(
    course_id: str, items: list[CheckItem], scope: dict[str, str], *, flex: bool = True
) -> list[Alignment] | None:
    """The A119 decision for each stored item, in order: the alignment check
    over the item as stored (its own criteria, the reason criterion left out;
    its options with the correct one marked), applied by
    learning.item_alignment.align against `scope` ({concept_key: name}; each
    item's own concept is always in scope). None when the check was
    unavailable — the backfill then changes nothing (an outage never deletes
    a stored item). Usage is recorded against the system actor.

    Spec §13 A141: a multi-concept item is checked as it was drafted — the
    multi-concept check (every criterion asked, every component needed),
    applied by align_components, never re-tagged — its components named from
    `scope` (else their keys). A course with none sends exactly the A119
    requests."""
    if not items:
        return []
    deps = SaplingDeps(
        user_id="",
        course_id=course_id,
        supabase=None,
        request_id=current_request_id() or f"check_items_verify:{course_id}",
        feature="check_items_verify",
    )
    singles = [(n, i) for n, i in enumerate(items) if not components_of(i.concept_key)]
    multis = [(n, i) for n, i in enumerate(items) if components_of(i.concept_key)]
    out: list[Alignment | None] = [None] * len(items)
    if singles:
        found = _verdicts_for([_item_subject(i) for _, i in singles], scope, deps=deps, flex=flex)
        if found is None:
            return None
        for (n, item), verdict in zip(singles, found, strict=True):
            out[n] = align(
                len(content_criteria(item)), item.concept_key, verdict, scope,
                final_answer=item.final_answer,
            )
    if multis:
        named = [
            (_item_subject(i), tuple(scope.get(k, k) for k in components_of(i.concept_key)))
            for _, i in multis
        ]
        found = _combo_verdicts_for(named, deps=deps, flex=flex)
        if found is None:
            return None
        for (n, item), (_, names), verdict in zip(multis, named, found, strict=True):
            out[n] = align_components(
                len(content_criteria(item)), len(names), item.concept_key, verdict
            )
    return out


def mark_aligned(item_ids: Iterable[str], *, at: str) -> int:
    """Stamp `aligned_at` on items the check left as they are (_DOC_ID_BATCH
    ids per `in.(...)` update); returns how many ids were sent. Raises on a
    failed write."""
    ids = [i for i in dict.fromkeys(item_ids) if i]
    for start in range(0, len(ids), _DOC_ID_BATCH):
        batch = ids[start : start + _DOC_ID_BATCH]
        table(_TABLE).update(
            {"aligned_at": at},
            filters={"id": "in.(" + ",".join(pg_quote_value(i) for i in batch) + ")"},
            prefer_return_minimal=True,
        )
    return len(ids)


#: check_items' 🔒 columns (the registry's), for a re-key's reseal.
_SEALED_COLUMNS = tuple(s.column for s in ENCRYPTED_COLUMNS if s.table == _TABLE)


def reseal_row_for_id(row: dict, old_id: str, new_id: str) -> None:
    """Open each 🔒 value of ``row`` in its old cell and seal it for the new
    id, in place. A value that does not open in its own cell is refused: a
    re-key must never carry a value it cannot vouch for."""
    for column in _SEALED_COLUMNS:
        value = row.get(column)
        if value is None:
            continue
        plain = decrypt(value, bind=bind(_TABLE, column, old_id))
        row[column] = encrypt(plain, bind=bind(_TABLE, column, new_id))


def apply_item_alignment(row: dict, item: CheckItem, result: Alignment, *, at: str) -> str | None:
    """Write what the check changed on one stored item: its rubric rebuilt
    from the kept criteria (checks.rubric_entries — numbered and closed with
    the reason criterion exactly as a fresh item's), its flags (the linter's
    over the stored shape, the alignment and A124 key-hold codes already
    stored and the new ones), `aligned_at`. On the same concept the row is
    updated in place. A re-tag re-keys it: the row as stored (every other
    column's ciphertext copied untouched, `canonical_verified`, the A124
    `key_checked_at` and the A140 surface descriptor with it) is inserted
    under (course_id, the tested concept, question_hash) — its new id — and
    the old row deleted through the A23 retire path. A row already stored
    under that key IS this question under the tested concept: it is kept as
    it is (ON CONFLICT DO NOTHING, Z09 — never its key, hold, audit verdict
    or approval rewritten by a model's re-tag) and the misfiled copy goes.
    Evidence is never written. Z35: both writes hold to the row as the
    backfill read it (`as_read_filters`), so a staff decision recorded while
    the check ran is never overwritten: the in-place update meets no row then,
    and a re-key first re-reads the row under the same filters and moves
    nothing when it changed; the moved row also takes any audit hold its
    question carries (item_reports.audit_holds), as a drafted one does.
    Returns the item's id after the write, None when the row changed since
    the read (left for the next run); raises on a failed write (a re-run
    finishes a half-done re-key: the old row is still unchecked)."""
    as_read = as_read_filters(item.lint_flags, item.canonical_verified)
    criteria = content_criteria(item)
    update: dict = {
        "lint_flags": merge_flags(lint_check_item(item), kept_flags(item.lint_flags), result.flags),
        "aligned_at": at,
    }
    if len(result.keep) < len(criteria):
        rubric = rubric_entries([criteria[i] for i in result.keep], item.format)
        rubric_text = json.dumps([r.model_dump() for r in rubric])
    else:
        rubric_text = None
    if result.concept_key == item.concept_key:
        if rubric_text is not None:
            update["rubric_json"] = encrypt_if_present(
                rubric_text, bind=bind(_TABLE, "rubric_json", item.id))
        written = table(_TABLE).update(
            update, filters={"id": f"eq.{item.id}", **as_read, "select": "id"}
        )
        return item.id if written else None
    if not table(_TABLE).select("id", filters={"id": f"eq.{item.id}", **as_read}, limit=1):
        return None  # a decision landed since the read: the next run re-checks it
    new_id = item_id(item.course_id, result.concept_key, item.question_hash)
    columns = [*_COLUMNS.split(","), *_RETAG_CARRIED]
    moved = {c: row[c] for c in columns if c in row}
    # M13: every 🔒 value is bound to its row's id, so a re-keyed row's values
    # are opened in the old cell and sealed again for the new one (never copied
    # as is: under the new id they would not open).
    reseal_row_for_id(moved, item.id, new_id)
    if rubric_text is not None:
        update["rubric_json"] = encrypt_if_present(
            rubric_text, bind=bind(_TABLE, "rubric_json", new_id))
    moved.update(update, id=new_id, concept_key=result.concept_key)
    _hold_as_decided(
        moved, None, audit_holds(item.course_id, [item.question_hash]).get(item.question_hash)
    )
    table(_TABLE).upsert([moved], on_conflict=_ON_CONFLICT, ignore_duplicates=True)
    retire_items_by_id([item.id])
    return new_id


# ── key backfill (A124) ─────────────────────────────────────────────────────
#
# scripts/backfill_check_item_keys.py solves stored items blind, through the
# same agents and the same learning.item_keys rules as the write path, from
# the passages of the documents each item cites (A23: shared course material
# only, ranked for its concept as a drafting call ranks them). What it may
# write: agreed → canonical_verified and the model's hold code cleared;
# disputed or not settled → the model's hold code (held, unless the key was
# already confirmed: a model never un-confirms a key — an earlier agreement,
# an admin's approval or an audit verdict "correct" stand, and the dispute is
# only recorded for staff); `key_checked_at` either way. An item a human
# audited wrong or ambiguous is never re-checked (a model never overrules a
# human). Nothing is ever deleted; an outage changes nothing.


def items_to_key_check(
    course_id: str | None = None, *, reverify: bool = False
) -> list[tuple[dict, CheckItem]]:
    """The rows the key backfill reads, each with its decrypted item: those
    never key-checked (key_checked_at NULL), or every row with `reverify`; one
    course or all. Paged in id order and read IN FULL before the caller writes
    anything (a write moves a row out of the `key_checked_at IS NULL` paging).
    A row that cannot be read is skipped (logged)."""
    filters: dict[str, str] = {}
    if course_id:
        filters["course_id"] = f"eq.{course_id}"
    if not reverify:
        filters["key_checked_at"] = "is.null"
    out: list[tuple[dict, CheckItem]] = []
    for row in page_all(table(_TABLE), _KEY_COLUMNS, filters=filters, order="id"):
        items = _to_items([row])
        if items:
            out.append((row, items[0]))
    return out


def _source_rows(document_ids: Iterable[str]) -> list[dict]:
    """The live (not deleted) document rows `source_chunks` needs, by id, in
    _DOC_ID_BATCH batches. Raises on a failed read."""
    ids = sorted({d for d in document_ids if d})
    rows: list[dict] = []
    for start in range(0, len(ids), _DOC_ID_BATCH):
        batch = ids[start : start + _DOC_ID_BATCH]
        rows.extend(
            table("documents").select(
                SOURCE_DOCUMENT_COLUMNS,
                filters={
                    "id": "in.(" + ",".join(pg_quote_value(d) for d in batch) + ")",
                    "deleted_at": "is.null",
                },
            )
            or []
        )
    return rows


def key_check_passages(
    rows: Iterable[dict], names: dict[str, str], *, course_id: str | None = None,
) -> dict[str, list[dict]]:
    """{concept_key: passages} for the stored rows' concepts: every source
    document the concept's rows cite (`source_document_ids`, else
    `document_id`), read through `source_chunks` — shared course material
    only, its SHARED chunks (A23) — and ranked for the concept's name
    (`names`, else the key) exactly as a drafting call ranks them (at most
    CHECK_ITEM_MAX_CHUNKS). A concept whose sources yield nothing maps to []:
    the caller leaves its items unchecked rather than solve them blind of
    their course material. ``course_id``: the course the rows are of (A172:
    a typed course's items are checked against its owner's private
    passages); None takes the rows' one course, and rows of several courses
    read shared passages only. Raises on a failed read."""
    rows = list(rows)
    if course_id is None:
        courses = {r.get("course_id") for r in rows}
        course_id = courses.pop() if len(courses) == 1 else None
    docs_by_key: dict[str, set[str]] = {}
    for row in rows:
        cited = list(row.get("source_document_ids") or []) or [row.get("document_id")]
        docs_by_key.setdefault(row.get("concept_key") or "", set()).update(d for d in cited if d)
    chunks_by_doc = {
        doc["id"]: source_chunks(doc, course_id)
        for doc in _source_rows(d for docs in docs_by_key.values() for d in docs)
    }
    out: dict[str, list[dict]] = {}
    for key, docs in docs_by_key.items():
        chunks = [c for d in sorted(docs) for c in chunks_by_doc.get(d, [])]
        comps = components_of(key)
        if comps:
            # A141: a multi-concept item's passages are its drafting call's —
            # each component's, merged; none when one component has none
            out[key] = _combo_passages([names.get(k) or k for k in comps], chunks) or []
            continue
        out[key] = rank_chunks_for_concept(names.get(key) or key, chunks, limit=CHECK_ITEM_MAX_CHUNKS)
    return out


def check_stored_keys(
    course_id: str, items: list[CheckItem], passages: list[dict], *, flex: bool = True
) -> list[KeyCheck] | None:
    """The A124 decision for each stored item, in order: a blind solve of the
    item as stored (its stored options and letters) from `passages`,
    compared with its stored key in code, and the key match for free-text
    pairs code cannot settle. None when the check was unavailable — the
    backfill then changes nothing. Usage is recorded against the system actor."""
    if not items:
        return []
    deps = SaplingDeps(
        user_id="",
        course_id=course_id,
        supabase=None,
        request_id=current_request_id() or f"check_items_solve:{course_id}",
        feature="check_items_solve",
    )
    return _key_checks_for([_item_key_subject(i) for i in items], passages, deps=deps, flex=flex)


def _linted(flags, item: CheckItem) -> list[str]:
    """A stored row's flags, the A113 linter's codes filled in when it was
    never linted (NULL): a write of a key or audit code makes the column
    non-NULL, which says "linted" to the lint backfill and the post-test's
    lint tiers, so it must hold the linter's answer too."""
    return list(flags) if flags is not None else lint_check_item(item)


def key_check_update(item: CheckItem, check: KeyCheck, *, at: str) -> dict:
    """The columns the key backfill writes for one stored item it checked:
    its flags with the model's hold code replaced (checked_flags; a
    never-linted row linted now), the stamp, and `canonical_verified` true on
    an agreement or false on a dispute of a key nobody had confirmed — never
    lowered from true (a confirmed key stays confirmed; its dispute is
    recorded, and the review queue lists it)."""
    update: dict = {
        "lint_flags": checked_flags(_linted(item.lint_flags, item), check),
        "key_checked_at": at,
    }
    if check.verified:
        update["canonical_verified"] = True
    elif not item.canonical_verified:
        update["canonical_verified"] = False
    return update


def apply_key_check(item: CheckItem, update: dict) -> bool:
    """Write `key_check_update`'s columns onto one stored item (its plaintext
    columns only) — only while it still holds the flags and key status the
    backfill read (Z35, `as_read_filters`): an audit verdict or an approval
    recorded during the solve is never overwritten. True when it wrote; False
    when the row changed since the read (or is gone): left for the next run.
    Raises on a failed write."""
    rows = table(_TABLE).update(
        update,
        filters={
            "id": f"eq.{item.id}",
            **as_read_filters(item.lint_flags, item.canonical_verified),
            "select": "id",
        },
    )
    return bool(rows)


def audit_decided(item: CheckItem) -> bool:
    """A human audit verdict holds the item's key (`key_audit_wrong` /
    `key_audit_ambiguous`): no model run ever re-checks it."""
    return any(f in (KEY_AUDIT_WRONG, KEY_AUDIT_AMBIGUOUS) for f in item.lint_flags or ())


def confirm_course_item(course_id: str, question_hash: str) -> None:
    """A124: an admin's approval is the A22 instructor confirmation of the
    key — `canonical_verified` on every row of the course item (one per
    concept that holds the question), which lifts a key hold. Flags are kept
    (the history of what held it). A staff hold (A123) is not the key's: the
    decision itself lifts it (check_item_review_decide, in the database).
    Raises on a failed write."""
    table(_TABLE).update(
        {"canonical_verified": True},
        filters={"course_id": f"eq.{course_id}", "question_hash": f"eq.{question_hash}"},
        prefer_return_minimal=True,
    )


# ── the key audit (A124): a human measurement ───────────────────────────────
#
# Staff judge a stratified sample of a course's stored keys (learning/
# item_audit.py draws it) correct, wrong or ambiguous. One row per course item
# in check_item_audits (the latest verdict wins; the key's status at its first
# audit is kept, so the by-status rates stay a measurement of the key check).
# A verdict also acts on the item, as staff's word: "correct" confirms the key
# (canonical_verified; an earlier audit hold cleared); "wrong" / "ambiguous"
# holds it (canonical_verified false, `key_audit_wrong` / `key_audit_ambiguous`)
# until an approval or a later "correct" — a key staff found wrong is never
# served again on their say-so alone. Hashes, ids, enums and timestamps only.

_AUDITS = AUDITS
_AUDITS_ON_CONFLICT = "course_id,question_hash"
_AUDIT_ROW_COLUMNS = (
    "course_id,question_hash,item_id,concept_key,format,difficulty,key_status,verdict,"
    "audited_by,audited_at"
)
#: The hold code each non-"correct" verdict sets (item_reports' one map).
_AUDIT_HOLD = AUDIT_HOLD


def key_status(item) -> str:
    """The key's status as the audit records it: `verified` (confirmed),
    `held` (A124 key hold) or `unverified` (never checked, or checked with no
    verdict). A staff hold (A123) says nothing about the key, so it is not
    read here. Reads a CheckItem or a plaintext row."""
    get = item.get if isinstance(item, dict) else (lambda k: getattr(item, k, None))
    if get("canonical_verified"):
        return "verified"
    return "held" if key_held_flags(get("lint_flags"), False) else "unverified"


def audit_population(course_id: str) -> list[dict]:
    """The course's stored items an audit samples, by plaintext columns:
    every row that states a final answer (A34; a legacy row without one is
    never served). final_answer is read only to see that it is set — never
    decrypted, never filtered on (invariant 9) — and not returned. Paged.
    A typed course has none (A172, `staff_visible_course`)."""
    out: list[dict] = []
    if not staff_visible_course(course_id):
        return out
    for row in page_all(
        table(_TABLE),
        _QUEUE_COLUMNS + ",final_answer",
        filters={"course_id": f"eq.{course_id}"},
        order="id",
    ):
        if row.get("final_answer") is None or not row.get("id"):
            continue
        out.append({k: v for k, v in row.items() if k != "final_answer"})
    return out


def course_item_rows(course_id: str) -> list[dict]:
    """Every stored item of the course by its plaintext columns
    (_QUEUE_COLUMNS), held ones included — what the spec §13 A131 item
    statistics are shown against. Nothing is decrypted. Paged. A typed
    course has none (A172, `staff_visible_course`)."""
    if not staff_visible_course(course_id):
        return []
    return list(
        page_all(table(_TABLE), _QUEUE_COLUMNS, filters={"course_id": f"eq.{course_id}"}, order="id")
    )


def course_audit_rows(course_id: str) -> list[dict]:
    """Every recorded audit verdict of the course (check_item_audits), paged.
    A typed course has none (A172)."""
    if not staff_visible_course(course_id):
        return []
    return list(
        page_all(
            table(_AUDITS),
            _AUDIT_ROW_COLUMNS,
            filters={"course_id": f"eq.{course_id}"},
            order="question_hash",
        )
    )


class ItemAuditUnfinished(RuntimeError):
    """record_item_audit wrote the verdict row, then failed on the item's rows:
    the verdict stands (with `key_status`), its hold or confirmation may not.
    Any other failure of record_item_audit wrote nothing (#866 K59)."""

    def __init__(self, key_status: str):
        super().__init__("audit verdict recorded; the item's rows were not all updated")
        self.key_status = key_status


def record_item_audit(item: CheckItem, verdict: str, *, auditor: str | None) -> str:
    """Record staff's verdict on a stored item's key and act on the item (see
    above). Returns the key status the audit row carries. Raises on a failed
    read or write: the caller answers 503, and recording the same verdict
    again finishes it (the row is upserted, the item updates are absolute).
    A failure after the verdict row is written raises ItemAuditUnfinished, so
    the caller knows the verdict was recorded; any other raise wrote nothing."""
    if verdict not in ITEM_AUDIT_VERDICTS:
        raise ValueError(f"unknown audit verdict {verdict!r}")
    scope = {"course_id": f"eq.{item.course_id}", "question_hash": f"eq.{item.question_hash}"}
    earlier = table(_AUDITS).select("key_status", filters=scope, limit=1) or []
    status = earlier[0].get("key_status") if earlier else key_status(item)
    table(_AUDITS).upsert(
        [
            {
                "course_id": item.course_id,
                "question_hash": item.question_hash,
                "item_id": item.id,
                "concept_key": item.concept_key,
                "format": item.format,
                "difficulty": item.difficulty,
                "key_status": status,
                "verdict": verdict,
                "audited_by": auditor,
                "audited_at": _utcnow().isoformat(),
            }
        ],
        on_conflict=_AUDITS_ON_CONFLICT,
    )
    code = _AUDIT_HOLD.get(verdict)
    try:
        # every row of the course item (one per concept that holds the question —
        # the same prompt): a never-linted one is linted from the audited item
        for row in table(_TABLE).select("id,lint_flags", filters=scope) or []:
            table(_TABLE).update(
                {
                    "lint_flags": audited_flags(_linted(row.get("lint_flags"), item), code),
                    "canonical_verified": verdict == CORRECT,
                },
                filters={"id": f"eq.{row['id']}"},
                prefer_return_minimal=True,
            )
    except Exception as exc:  # the verdict row stands: say so, whatever failed
        raise ItemAuditUnfinished(status) from exc
    return status


# ── sources (A23 privacy) ──────────────────────────────────────────────────


def chunks_for_document(document_id: str) -> list[dict]:
    """The document's course_chunks rows by doc_id, chunk_text decrypted (the
    boundary rag_service.retrieve_chunks_detailed owns for similarity reads).
    Paged: a textbook can index to more chunks than PostgREST's max_rows, and
    an unpaged select truncates silently."""
    rows = page_all(
        table("course_chunks"),
        "id,chunk_index,chunk_text,visibility,doc_id",
        filters={"doc_id": f"eq.{document_id}"},
        order="chunk_index,id",
    )
    out = []
    for row in rows:
        chunk = dict(row)
        chunk["chunk_text"] = decrypt_if_present(
            chunk.get("chunk_text"), bind=bind("course_chunks", "chunk_text", chunk))
        out.append(chunk)
    return out


#: The `documents` columns `source_chunks` reads (with `document_is_item_source`
#: and A128's `index_status`). Every reader that hands a document row to it
#: selects exactly these (Z11): a row read without `share_block_reason` loses
#: the share screen's STORED verdict, so only a fresh screen of the text would
#: decide, and a block stored at upload would not survive a later loosening of
#: the screen's rules (services/share_screen.py: a stored reason always wins).
SOURCE_DOCUMENT_COLUMNS = (
    "id,user_id,shareability,shareability_confidence,share_block_reason,extracted_text,index_status,"
    "offering_id,source"
)


#: What `_source_kind` answers for a document that may be drafted from.
SOURCE_SHARED = "shared"  # A23: shared course material, its SHARED chunks
SOURCE_OWNED = "owned"  # A172: the owner's material in their own typed course, its private chunks


def _source_kind(row: dict, course_id: str | None = None) -> str | None:
    """Whether, and how, a document may be drafted from for ``course_id``.

    A23: shared course material — the stored shareability is course_material
    AND chunk_visibility.decide_visibility (confidence floor + the share
    screen + the uploader's stored consent, #629/#630/#890) says SHARED. The
    screen is the indexer's (document_indexing._run): the reason stored at
    upload, else a fresh screen of the extracted text — so an item is never
    drafted from a document the class pool would not take.

    A172 (the A23 owned-course exception): course_material that passes the
    share screen, in a course the student typed themselves, drafted for THAT
    course — ownership POSITIVELY confirmed (the document's offering's course
    is ``course_id`` and its owner is the document's uploader;
    `custom_courses.owner_confirmed_course`, which answers "not owned" when it
    cannot read). Its chunks are private by rule, and the items are only ever
    served in that course, which nobody else can join. completed_work and
    personal_notes never qualify, on either path, and neither does a document
    the MCP connector wrote (`source = 'mcp'`, grounding audit F6)."""
    if row.get("source") not in (None, SOURCE_APP):
        # F6: a document the MCP connector wrote is the student's, never
        # course material, on either path (`grounding.provenance`).
        return None
    if row.get("shareability") != COURSE_MATERIAL:
        return None
    screen = screen_from_stored(
        row.get("share_block_reason"),
        decrypt_if_present(row.get("extracted_text"), bind=bind("documents", "extracted_text", row)),
    )
    # strict: an unreadable owner raises OwnershipUnavailable — neither the
    # private path nor the shared fallback; the run leaves it retryable.
    if course_id and owner_confirmed_course(
        row.get("offering_id"), row.get("user_id"), strict=True,
    ) == course_id:
        return None if screen.blocked else SOURCE_OWNED
    shared = decide_visibility(
        row["user_id"],
        shareability=row.get("shareability"),
        confidence=row.get("shareability_confidence"),
        screen=screen,
        # The indexer's own rule: a course a student typed is private.
        private_course=offering_is_owned(row.get("offering_id")),
        # F6: an MCP-written document is never an item source
        # (SOURCE_DOCUMENT_COLUMNS names `source`).
        source=row.get("source"),
    )
    return SOURCE_SHARED if shared == SHARED else None


def document_is_item_source(row: dict, course_id: str | None = None) -> bool:
    """Whether items for ``course_id`` may be drafted from this document
    (`_source_kind`): shared course material (A23), or, drafted for the
    student's own typed course, their course material in it (A172)."""
    return _source_kind(row, course_id) is not None


def _document_is_course_material_now(row: dict) -> bool:
    """Trov #174: a source document is course material under the CURRENT
    rule: the stored label, its confidence at or above the share floor, and
    the share screen's verdict now (the reason stored at upload, else a fresh
    screen of its text, which applies a rule added since, like the
    student-authorship one). Consent is not asked: whether a classmate who
    also uploaded the text consents says nothing about who wrote it. A
    document the MCP connector wrote (`source = 'mcp'`) is never course
    material (grounding audit F6, the same rule as `document_is_item_source`)."""
    if row.get("source") not in (None, SOURCE_APP):
        return False
    if row.get("shareability") != COURSE_MATERIAL:
        return False
    confidence = row.get("shareability_confidence")
    if isinstance(confidence, bool) or not isinstance(confidence, (int, float)):
        return False
    if confidence < MIN_SHARE_CONFIDENCE:
        return False
    screen = screen_from_stored(
        row.get("share_block_reason"),
        decrypt_if_present(row.get("extracted_text"), bind=bind("documents", "extracted_text", row)),
    )
    return not screen.blocked


def _course_material_now(rows: list[dict], doc_id: str | None) -> list[dict]:
    """Trov #174: the chunks (shared, or A172's private ones) every LIVE source
    document of which is still course material. A chunk id is content-addressed, so a shared row
    can carry the text of several documents (the #758 ledger), and one shared
    before the authorship rule may be a classmate's notes. The drafting
    document itself already passed `document_is_item_source`; every other
    source is re-checked here and a chunk with one that fails is skipped. A
    failed read skips them all (fail closed: no draft from unknown sources)."""
    ids = [r["id"] for r in rows if r.get("id")]
    if not ids:
        return rows
    try:
        sources: dict[str, set[str]] = {}
        for start in range(0, len(ids), _DOC_ID_BATCH):
            batch = ids[start : start + _DOC_ID_BATCH]
            for r in page_all(
                table("course_chunk_sources"), "chunk_id,doc_id",
                filters={"chunk_id": "in.(" + ",".join(pg_quote_value(c) for c in batch) + ")"},
                order="chunk_id,doc_id",
            ):
                if r.get("doc_id") and r["doc_id"] != doc_id:
                    sources.setdefault(r["chunk_id"], set()).add(r["doc_id"])
        others = sorted({d for docs in sources.values() for d in docs})
        live: set[str] = set()
        passing: set[str] = set()
        for start in range(0, len(others), _DOC_ID_BATCH):
            batch = others[start : start + _DOC_ID_BATCH]
            for row in table("documents").select(
                SOURCE_DOCUMENT_COLUMNS,
                filters={
                    "id": "in.(" + ",".join(pg_quote_value(d) for d in batch) + ")",
                    "deleted_at": "is.null",
                },
            ) or []:
                live.add(row["id"])
                if _document_is_course_material_now(row):
                    passing.add(row["id"])
    except (httpx.HTTPError, RuntimeError, ValueError) as exc:
        logger.warning("check items: source re-check failed for document %s (%s); skipped",
                       doc_id, type(exc).__name__)
        return []
    kept = [r for r in rows if not ((sources.get(str(r.get("id") or ""), set()) & live) - passing)]
    if len(kept) < len(rows):
        logger.info(
            "check items: %d shared chunk(s) of document %s also come from a document that is "
            "no longer course material; skipped (Trov #174)", len(rows) - len(kept), doc_id,
        )
    return kept


#: Spec §13 A128: the one `documents.index_status` whose extracted-text
#: passages are NOT unsourced — indexing skipped by design (the #439 seam:
#: function mode, no key), a configured mode rather than a failure. Every
#: other status with no chunks (failed, exhausted, pending after a deferred
#: attempt, an unknown one) is a failed or unfinished index.
_SKIPPED_INDEX = "skipped"


def source_chunks(doc_row: dict, course_id: str | None = None) -> list[dict]:
    """The passages an item for ``course_id`` may be drafted from. Not a
    source (`_source_kind`) → []. Indexed → its SHARED chunks only (none
    shared → [], never the fallback); A172, the owner's document in their own
    typed course → its PRIVATE chunks (the only kind such a course indexes).
    Not indexed → its decrypted extracted_text, split by the indexer's block
    chunker into id-less passages (chunk_index 0, 1, …), so ranking bounds
    what each agent call carries exactly as for an indexed document — never
    the whole text in every batch. Every passage carries its `doc_id`. A128:
    a fallback passage of a document whose indexing FAILED (its
    `index_status` is anything but `skipped`) carries `unsourced: True`, and
    an item drafted from it that cites no chunk is stored with the
    `unsourced` code."""
    return source_material(doc_row, course_id)[1]


def source_material(doc_row: dict, course_id: str | None = None) -> tuple[str | None, list[dict]]:
    """(`_source_kind`, `source_chunks`) in one pass: the drafting run caps a
    typed course's concepts by the kind (A172) without re-reading it."""
    doc_id = doc_row.get("id")
    kind = _source_kind(doc_row, course_id)
    if kind is None:
        logger.info("check items: document %s is not a source for this course; skipped", doc_id)
        return None, []
    wanted = PRIVATE if kind == SOURCE_OWNED else SHARED
    rows = chunks_for_document(doc_id)
    if rows:
        usable = [
            dict(r, doc_id=r.get("doc_id") or doc_id) for r in rows if r.get("visibility") == wanted
        ]
        if not usable:
            logger.info("check items: document %s has no %s chunks; skipped", doc_id, wanted)
        return kind, _course_material_now(usable, doc_id)
    text = decrypt_if_present(doc_row.get("extracted_text"),
                              bind=bind("documents", "extracted_text", doc_row))
    if not text or not str(text).strip():
        logger.warning("check items: document %s has no chunks and no extracted text", doc_id)
        return kind, []
    unsourced = doc_row.get("index_status") != _SKIPPED_INDEX
    if unsourced:
        logger.warning(
            "check items: document %s is not indexed (index_status=%s); drafting from "
            "its extracted text — items that cite no passage are stored `unsourced` (A128)",
            doc_id,
            doc_row.get("index_status"),
        )
    return kind, [
        {
            "id": None,
            "chunk_index": i,
            "chunk_text": piece,
            "doc_id": doc_id,
            UNSOURCED: unsourced,
        }
        for i, piece in enumerate(chunk_document(str(text)))
    ]


# ── withdrawal (A23): consent stays answerable for items ──────────────────
#
# With no items it is one cheap no-op delete.

#: Document ids per `ov.{…}` filter. The filter rides in the query string, so
#: an unbounded list is an unbounded URL; the same bound and rationale as
#: chunk_visibility's `in.(…)` batches (#629).
_DOC_ID_BATCH = 50


@runs_as_service  # spec §13 A148: check_items is a service-only course asset; retired from the documents and profile routes
def retire_items_for_documents(document_ids: Iterable[str]) -> int:
    """DELETE every item whose source_document_ids overlaps `document_ids`;
    returns how many went. Logs the count only (no event, no text)."""
    ids = [d for d in dict.fromkeys(document_ids) if d]
    if not ids:
        return 0
    retired = 0
    for start in range(0, len(ids), _DOC_ID_BATCH):
        batch = ids[start : start + _DOC_ID_BATCH]
        rows = table(_TABLE).delete(
            filters={
                "source_document_ids": "ov.{" + ",".join(pg_quote_value(d) for d in batch) + "}",
                "select": "id",  # the deleted rows come back as ids only
            }
        )
        retired += len(rows or [])
    logger.info("check items retired: %d (documents: %d)", retired, len(ids))
    return retired


def items_missing_final_answer(course_id: str) -> dict[str, list[str]]:
    """A34: the course's rows drafted before check_items.final_answer existed
    (the column is NULL), as {concept_key: [item ids]} in id order. Reads ids
    and keys, and final_answer only to see that it is NULL — never decrypted,
    never filtered on (invariant 9), and no reference text is read: a final
    answer is never derived from a reference, the concept is redrafted."""
    missing: dict[str, list[str]] = {}
    for row in page_all(
        table(_TABLE),
        "id,concept_key,final_answer",
        filters={"course_id": f"eq.{course_id}"},
        order="id",
    ):
        if row.get("final_answer") is None and row.get("id"):
            missing.setdefault(row.get("concept_key"), []).append(row["id"])
    return missing


def retire_items_by_id(item_ids: Iterable[str]) -> int:
    """DELETE the given items (_DOC_ID_BATCH ids per `in.(…)`); returns how
    many went. The A34 backfill mode retires rows without a final_answer this
    way before it redrafts their concepts; nothing serves them either way."""
    ids = [i for i in dict.fromkeys(item_ids) if i]
    retired = 0
    for start in range(0, len(ids), _DOC_ID_BATCH):
        batch = ids[start : start + _DOC_ID_BATCH]
        rows = table(_TABLE).delete(
            filters={
                "id": "in.(" + ",".join(pg_quote_value(i) for i in batch) + ")",
                "select": "id",
            }
        )
        retired += len(rows or [])
    if ids:
        logger.info("check items retired by id: %d", retired)
    return retired


class RetireOutcome(NamedTuple):
    """What a staff retire did (spec §13 A123)."""

    items: int  # stored rows of the question deleted (one per concept that held it)
    students: int  # students whose evidence was voided and state recomputed
    voided: int  # evidence rows voided


def retire_course_item(course_id: str, question_hash: str) -> RetireOutcome:
    """A113/A123: finish a STAFF retire of one question course-wide (the
    caller has recorded the 'retired' decision, so no new grade of it can
    commit and its rows are held — `staff_retired` — so nothing serves them
    while they wait here). First every student's evidence graded
    against it is VOIDED and their state recomputed from the rest of their
    journal — one apply_graph_update(void_evidence) per student with non-void
    rows left (learning.evidence_transaction.void_pending) — then every row
    of the course with this question_hash is deleted through
    retire_items_by_id, the A23/A34 retire path. Raises on any failure; the
    rows stay stored until every void is done, so the admin queue lists the
    item as retire-pending and a re-run finishes it (each void is idempotent,
    a finished student is no longer pending)."""
    from learning.evidence_transaction import void_pending
    from services.graph_service import apply_graph_update

    pending = void_pending(course_id, question_hash)
    for user_id in sorted(pending):
        apply_graph_update(user_id, {"void_evidence": {"question_hash": question_hash}}, course_id)
    rows = table(_TABLE).select(
        "id",
        filters={"course_id": f"eq.{course_id}", "question_hash": f"eq.{question_hash}"},
    )
    items = retire_items_by_id(r["id"] for r in rows or [] if r.get("id"))
    return RetireOutcome(items=items, students=len(pending), voided=sum(pending.values()))


def _withdrawn_sources(
    document_ids: Iterable[str], course_id: str | None = None, *, own_out: dict | None = None,
) -> list[str]:
    """The ids among `document_ids` withdrawn, FOR ``course_id``, since they
    were read as sources: deleted, or their uploader's stored
    `share_class_context` is now false — A23's two withdrawal triggers. A172:
    an opt-out does not withdraw a document from its uploader's own typed
    course when that course IS ``course_id`` (it was never shared there); for
    any other course it does. Raises on ANY failed read.

    Consent is read through chunk_visibility's raising batch read
    (`_share_flags`: no row = opted in, only an explicit false opts out), not
    through `document_is_item_source`: its consent read
    (`shares_class_context`) answers a PostgREST failure with "opted out"
    (#629's fail-closed indexing rule), which here would turn a blip into a
    withdrawal — and a post-write withdrawal DELETES every item citing the
    document, older ones included. The rest of the source rule is not re-read:
    `shareability` and its confidence are written once (the upload's persist,
    or the NULL-only shareability backfill), so a document `decide_visibility`
    passed stays past that gate. One `in.(…)` documents read per
    _DOC_ID_BATCH ids, then one user_settings read per 50 uploaders.
    ``own_out`` receives {id: own typed course} of the opted-out documents
    in one, for the retirement that follows (`_retire_opted_out`)."""
    ids = sorted({d for d in document_ids if d})
    live = _live_documents(ids)
    consent = _share_flags(u for u, _ in live.values() if u)
    opted_out = {d: live[d] for d in ids if d in live and not consent.get(live[d][0] or "", True)}
    # Read only when someone opted out.
    own = _own_courses(opted_out)
    if own_out is not None:
        own_out.update(own)
    return [d for d in ids if d not in live or (d in opted_out and own.get(d) != course_id)]


def _live_documents(ids: list[str]) -> dict[str, tuple[str | None, str | None]]:
    """{id: (uploader, offering)} of the live (not deleted) documents among
    ``ids``. Raises on a failed read."""
    live: dict[str, tuple[str | None, str | None]] = {}
    for start in range(0, len(ids), _DOC_ID_BATCH):
        batch = ids[start : start + _DOC_ID_BATCH]
        rows = table("documents").select(
            "id,user_id,offering_id",
            filters={
                "id": "in.(" + ",".join(pg_quote_value(d) for d in batch) + ")",
                "deleted_at": "is.null",
            },
        )
        for row in rows or []:
            live[row["id"]] = (row.get("user_id"), row.get("offering_id"))
    return live


def _own_courses(docs: dict[str, tuple[str | None, str | None]]) -> dict[str, str]:
    """Of ``docs`` ({id: (uploader, offering)}), {id: course} for those filed
    in a course their uploader typed themselves (A172). Raises on a failed
    read."""
    if not docs:
        return {}
    courses = offering_courses(o for _, o in docs.values() if o)
    return {
        d: courses[offering][0] for d, (uploader, offering) in docs.items()
        if uploader and offering in courses and courses[offering][1] == uploader
    }


def _retire_outside_course(document_id: str, course_id: str) -> int:
    """DELETE the items citing ``document_id`` in every course but
    ``course_id``; how many went."""
    rows = table(_TABLE).delete(
        filters={
            "source_document_ids": "ov.{" + pg_quote_value(document_id) + "}",
            "course_id": f"neq.{course_id}",
            "select": "id",
        }
    )
    return len(rows or [])


def _retire_outside_courses(document_ids: list[str], keep: set[str]) -> int:
    """DELETE the items citing any of ``document_ids`` except those in a
    course of ``keep``; how many went."""
    if not keep:
        return retire_items_for_documents(document_ids)
    kept = "not.in.(" + ",".join(pg_quote_value(c) for c in sorted(keep)) + ")"
    retired = 0
    for start in range(0, len(document_ids), _DOC_ID_BATCH):
        batch = document_ids[start : start + _DOC_ID_BATCH]
        rows = table(_TABLE).delete(
            filters={
                "source_document_ids": "ov.{" + ",".join(pg_quote_value(d) for d in batch) + "}",
                "course_id": kept,
                "select": "id",
            }
        )
        retired += len(rows or [])
    logger.info("check items retired outside the student's own courses: %d", retired)
    return retired


def _retire_opted_out(document_ids: Iterable[str], own: dict[str, str]) -> int:
    """A23's opt-out retirement with A172's exception: a document in its
    uploader's own typed course (``own``: {id: that course}) keeps its items
    THERE and loses them in every other course (drafted before it was moved
    in, while it was shared); every other document loses them all."""
    ids = [d for d in dict.fromkeys(document_ids) if d]
    retired = retire_items_for_documents([d for d in ids if d not in own])
    for d in ids:
        if d in own:
            retired += _retire_outside_course(d, own[d])
    return retired


@runs_as_service  # spec §13 A148: check_items is a service-only course asset; retired from the documents and profile routes
def retire_items_for_uploader(user_id: str) -> int:
    """Retire every item drafted from any document `user_id` uploaded (soft-
    deleted ones included) — the share_class_context opt-out (A23) — except
    the items in the courses the student typed themselves (A172: never shared;
    only deletion withdraws them). Items in any other course go, whichever
    course the document is in now. If the student's typed courses cannot be
    read, nothing is retired and the failure is reported (below): "none" would
    take their private items too.

    Raises nothing. It runs as a post-response BackgroundTask, where an
    exception would vanish after the 200: the student would see the opt-out
    succeed while their items stayed in the class pool. A failure is logged at
    ERROR and emitted as `learn.check_items_failed` (reason WithdrawalError),
    the way chunk_visibility.resync_user_chunk_visibility reports its own; the
    call is idempotent, so an operator can re-run it. Returns 0 then."""
    try:
        docs = [
            r["id"]
            for r in page_all(
                table("documents"), "id", filters={"user_id": f"eq.{user_id}"}, order="id"
            )
            if r.get("id")
        ]
        # The student's own typed courses, whatever course a document is in
        # now (a document drafted shared items before it was moved into one
        # keeps none of those). Unread: raises, reported below, retired
        # nothing — never "no typed courses", which would retire their
        # private items too.
        return _retire_outside_courses(docs, owned_course_ids_of(user_id))
    except Exception:
        logger.error(
            "check items: opt-out withdrawal FAILED for user %s — items drafted from "
            "their documents are still in the class pool (A23)",
            user_id,
            exc_info=True,
        )
        _report_failure(user_id, None, None, _WITHDRAWAL_ERROR)
        return 0


def report_withdrawal_failure(user_id: str | None, document_id: str | None) -> None:
    """A23 / Z34: a withdrawal that failed — `retire_items_for_documents` for
    a deleted document raised — is never silent: logged at ERROR and emitted
    as `learn.check_items_failed` (reason WithdrawalError), exactly as the
    opt-out path reports its own (`retire_items_for_uploader`), so an operator
    sees it and re-runs the idempotent withdrawal. Meanwhile the serving reads
    withhold those items and retire them when they meet them
    (`_with_live_sources`). Never raises."""
    logger.error(
        "check items: withdrawal FAILED for deleted document %s — items drafted from it "
        "wait for the serving read or a re-run to retire them (A23)",
        document_id,
    )
    _report_failure(user_id, document_id, None, _WITHDRAWAL_ERROR)


# ── generation (flag-gated; spec §7: course level, never one student's gate) ─


class GenerationOutcome(NamedTuple):
    items_created: int
    concepts_attempted: int
    unavailable: int
    concepts_skipped: int
    concepts_unmatched: int = 0


_NOTHING = GenerationOutcome(0, 0, 0, 0)
_FAILED_EVENT = "learn.check_items_failed"
_TOPUP_EVENT = "learn.check_items_topup"
_STORAGE_ERROR = "StorageError"
_WITHDRAWAL_ERROR = "WithdrawalError"


def _report_failure(
    user_id: str | None, document_id: str | None, course_id: str | None, reason: str
) -> None:
    log_event(
        _FAILED_EVENT,
        category="error",
        user_id=user_id,
        payload={"document_id": document_id, "course_id": course_id, "reason": reason},
    )


def _recheck_sources(
    source_docs: list[str], *, user_id: str | None, document_id: str | None, course_id: str
) -> list[str] | None:
    """`_withdrawn_sources`, or None when the re-read failed — logged and
    reported as StorageError. The caller drops the call's drafts on either
    answer (fail closed), but only a real withdrawal leaves the run's later
    batches: a blip is not a withdrawal."""
    try:
        return _withdrawn_sources(source_docs, course_id)
    except Exception:  # noqa: BLE001 - a failed source re-check drops the drafts; it never fails the upload
        logger.warning(
            "check items: source re-check failed (course=%s); drafts dropped",
            course_id,
            exc_info=True,
        )
        _report_failure(user_id, document_id, course_id, _STORAGE_ERROR)
        return None


def _passage_key(chunk: dict):
    """De-duplication key of a passage: its chunk id, or — for an unindexed
    document's one id-less fallback passage — its document."""
    return chunk.get("id") or ("fallback", chunk.get("doc_id"), chunk.get("chunk_index"))


class _CallSources(NamedTuple):
    """What one agent call is shown, and the A23 provenance that follows."""

    passages: list[dict]  # [{id, text}] as the agent reads them
    allowed: set[str]  # chunk ids a draft may cite
    source_docs: list[str]  # every document whose passages the call showed
    # A128: the call showed extracted-text passages of a document whose
    # indexing failed (`source_chunks`); a draft citing no chunk is unsourced
    unsourced: bool = False


def _call_sources(ranked_lists: Iterable[list[dict]]) -> _CallSources:
    """The union of the given concepts' ranked passages, de-duplicated. A23
    provenance is the CALL's, not one concept's: the model sees every passage
    of the call, so any item may be drafted from (and cite) any of them. Every
    concept of the call records every document it showed, and citations are
    kept only for passages it showed — so withdrawing any of those documents
    reaches every item of the call."""
    passages: list[dict] = []
    seen: set = set()
    shown_docs: set[str] = set()
    allowed: set[str] = set()
    unsourced = False
    for ranked in ranked_lists:
        for chunk in ranked:
            pkey = _passage_key(chunk)
            if pkey in seen:
                continue
            seen.add(pkey)
            passages.append({"id": chunk.get("id"), "text": chunk.get("chunk_text") or ""})
            unsourced = unsourced or (not chunk.get("id") and chunk.get(UNSOURCED) is True)
            if chunk.get("doc_id"):
                shown_docs.add(chunk["doc_id"])
            if chunk.get("id"):
                allowed.add(chunk["id"])
    return _CallSources(passages, allowed, sorted(shown_docs), unsourced)


class _CallWrite(NamedTuple):
    stored: dict[str, _ConceptWrite]  # per concept whose write ran
    recheck_failed: bool = False  # the pre-write re-check failed: drafts dropped
    withdrawn: bool = False  # a source was withdrawn: drafts dropped, or items retired
    verify_failed: bool = False  # A119: the alignment check was unavailable: drafts dropped
    key_check_failed: bool = False  # A124: the key check was unavailable: drafts dropped


# ── alignment (A119) ───────────────────────────────────────────────────────
#
# One alignment check (agents/check_items_verify.py) per drafting call, over
# every draft the call left valid; learning/item_alignment.py applies its
# answers. The rule when the check is unavailable is FAIL CLOSED — the call's
# drafts are dropped, `learn.check_items_failed` (VerifyUnavailable) is
# reported, and the concepts count as unavailable, never as their own failure
# (A41's allowlist) — because an unchecked draft is exactly the population the
# check exists to stop, and the spec's other item guards fail the same way: a
# failed source re-check drops the call's drafts (A23), a failed retired-hash
# read drops the batch (A113), and an unavailable grade records nothing for
# either outcome (A22, invariant 28). A drop costs only a redraft: the next
# upload or the nightly backfill drafts every concept still below
# CHECK_ITEM_INITIAL_PER_CONCEPT. A stored item is never deleted on an outage
# (the backfill leaves it unchecked).

#: `learn.check_items_failed` reason when the alignment check was unavailable.
_VERIFY_UNAVAILABLE = "VerifyUnavailable"
#: How many characters of a dropped criterion the alignment log quotes.
_LOG_TEXT_CHARS = 120


class _Subject(NamedTuple):
    """What the alignment check reads of one item (agents.check_items_verify.
    VerifyItem without its per-call id)."""

    format: str
    prompt: str
    correct_option: str | None
    other_options: tuple[str, ...]
    criteria: tuple[str, ...]


def _draft_criteria(draft: CheckItemDraft) -> list[str]:
    """A draft's own criteria as stored_rubric numbers them (non-blank)."""
    return [t for t in draft.rubric if t.strip()]


def _draft_subject(draft: CheckItemDraft) -> _Subject:
    return _Subject(
        draft.format,
        draft.prompt,
        next((o.text for o in draft.options if o.is_correct), None),
        tuple(o.text for o in draft.options if not o.is_correct),
        tuple(_draft_criteria(draft)),
    )


def _item_subject(item: CheckItem) -> _Subject:
    options = item.options or []
    return _Subject(
        item.format,
        item.prompt,
        next((o.text for o in options if o.letter == item.correct_option), None),
        tuple(o.text for o in options if o.letter != item.correct_option),
        tuple(content_criteria(item)),
    )


def _verdicts_for(
    subjects: list[_Subject], scope: dict[str, str], *, deps: SaplingDeps, flex: bool
) -> list[Verdict | None] | None:
    """The alignment check's verdict for each subject, in order (None for one
    it left unanswered), CHECK_ITEM_VERIFY_MAX_ITEMS per call against the
    course concepts `scope` ({concept_key: name}). None when any call was
    unavailable: the caller's rule decides what that means."""
    names = list(scope.values())
    out: list[Verdict | None] = []
    for start in range(0, len(subjects), CHECK_ITEM_VERIFY_MAX_ITEMS):
        batch = subjects[start : start + CHECK_ITEM_VERIFY_MAX_ITEMS]
        items = [VerifyItem(str(n), *subject) for n, subject in enumerate(batch, start=1)]
        result = run_agent_sync(verify_items(names, items, deps=deps, flex=flex))
        if isinstance(result, CheckItemsUnavailable):
            return None
        found = verdicts(result)
        out.extend(found.get(item.id) for item in items)
    return out


def _retag_reason(name: str) -> str:
    """What the A37 top-up of the drafted concept is told about a draft the
    alignment check filed under another concept (it lost that item)."""
    return (
        f"concept: the question tests {' '.join(str(name).split())!r}, not this concept "
        "(alignment check); it was filed there"
    )


def _align_screened(
    screened: dict[str, list[_Screened]],
    scope: dict[str, str],
    *,
    deps: SaplingDeps,
    flex: bool,
    course_id: str,
) -> dict[str, list[_Screened]] | None:
    """A119: ONE alignment check over every valid draft of the call, applied
    in code by learning.item_alignment.align — an unasked criterion dropped
    (the stored rubric still ends with MC_REASON_CRITERION on an mc_reason
    item), a draft with no criterion left or testing no listed concept
    rejected, a draft that tests another listed concept moved under it —
    unless its final answer is that concept's name (Z10: A34's rule, which
    validation applied only to the concept it was drafted for), which rejects
    it too. Each kept draft carries the check's flags and is stamped aligned. Returns the
    screened drafts per concept key (a re-tag can add a key), every drop with
    its reason in place; None when the check was unavailable (the caller
    fails closed). No valid draft → no call."""
    valid = [entry for rows in screened.values() for entry in rows if entry.draft is not None]
    if not valid:
        return screened
    found = _verdicts_for([_draft_subject(e.draft) for e in valid], scope, deps=deps, flex=flex)
    if found is None:
        return None
    verdict_at = iter(found)  # `valid` order: the loop below walks the same order
    out: dict[str, list[_Screened]] = {key: [] for key in screened}
    checked = trimmed = dropped_criteria = retagged = rejected = unverified = 0
    for key, rows in screened.items():
        for entry in rows:
            if entry.draft is None:
                out[key].append(entry)
                continue
            checked += 1
            criteria = _draft_criteria(entry.draft)
            result = align(
                len(criteria), key, next(verdict_at), scope,
                final_answer=entry.draft.final_answer,
            )
            if result.reject:
                if result.unverified:
                    unverified += 1
                else:
                    rejected += 1
                logger.warning(
                    "check item draft dropped by the alignment check (course=%s concept=%s "
                    "format=%s): %s",
                    course_id,
                    key,
                    entry.format,
                    result.reject,
                )
                out[key].append(
                    _Screened(entry.format, None, result.reject, unverified=result.unverified)
                )
                continue
            draft = entry.draft
            if len(result.keep) < len(criteria):
                kept = [criteria[i] for i in result.keep]
                dropped = [c for i, c in enumerate(criteria) if i not in result.keep]
                trimmed += 1
                dropped_criteria += len(dropped)
                logger.info(
                    "check item draft: %d criterion(s) the question does not ask for dropped "
                    "(course=%s concept=%s format=%s): %s",
                    len(dropped),
                    course_id,
                    key,
                    entry.format,
                    " | ".join(c[:_LOG_TEXT_CHARS] for c in dropped),
                )
                draft = draft.model_copy(update={"rubric": kept})
            target = result.concept_key
            if target != key:
                retagged += 1
                name = scope.get(target, target)
                logger.info(
                    "check item draft re-tagged by the alignment check (course=%s format=%s): "
                    "%s -> %s",
                    course_id,
                    entry.format,
                    key,
                    target,
                )
                draft = draft.model_copy(update={"concept": name})
                out[key].append(_Screened(entry.format, None, _retag_reason(name)))
            out.setdefault(target, []).append(
                _Screened(entry.format, draft, flags=result.flags, aligned=True)
            )
    logger.info(
        "check items alignment (course=%s): %d draft(s) checked, %d trimmed (%d criteria "
        "dropped), %d re-tagged, %d rejected, %d unverified",
        course_id,
        checked,
        trimmed,
        dropped_criteria,
        retagged,
        rejected,
        unverified,
    )
    return out


# ── keys (A124) ────────────────────────────────────────────────────────────
#
# After the alignment check, every draft the call still holds valid is solved
# BLIND on the check_items_solve slot (agents/check_items_solve.py: question,
# an mc_reason item's options under their stored letters, the call's passages;
# never the key, rubric or reference), CHECK_ITEM_SOLVE_MAX_ITEMS per call, and
# learning/item_keys.py compares each answer with the key in code. A free-text
# pair code cannot settle (not the same answer tokens) goes to ONE key-match
# call per solve call (agents/check_items_key_match.py). Agreement stores the
# item verified; a different answer or "the passages do not settle one" stores
# it HELD with its code (never served, listed for staff); a draft with no
# usable answer is dropped alone (the check's outcome, not its concept's). The
# rule when either call is unavailable is FAIL CLOSED, as A119's: the call's
# drafts are dropped, `learn.check_items_failed` (KeyCheckUnavailable) is
# reported, and the concepts count as unavailable, never as their own failure
# (A41) — an unchecked key is exactly what the check exists to stop, and a drop
# costs only a redraft. A stored item is never changed on an outage.

#: `learn.check_items_failed` reason when the key check was unavailable.
_KEY_CHECK_UNAVAILABLE = "KeyCheckUnavailable"


def _draft_key_subject(draft: CheckItemDraft) -> KeySubject:
    """A valid draft as the key check reads it: an mc_reason draft's options
    under the letters it will be STORED with (checks.lettered_options with the
    server's slot key, exactly as _build_row letters them), so the letter the
    solver picks is compared with the stored correct letter."""
    options: tuple[tuple[str, str], ...] = ()
    letter = None
    if draft.format == _MC_REASON:
        lettered, letter = lettered_options(draft, slot_key=derive_key(OPTION_SLOT_PURPOSE))
        options = tuple((o.letter, o.text) for o in lettered)
    numeric = draft.answer_kind == _NUMERIC
    return KeySubject(
        draft.format,
        draft.prompt,
        options,
        draft.answer_kind,
        letter,
        draft.canonical_answer if numeric else None,
        parse_tolerance(draft),
        draft.final_answer,
    )


def _item_key_subject(item: CheckItem) -> KeySubject:
    """A stored item as the key check reads it (its stored options and key)."""
    return KeySubject(
        item.format,
        item.prompt,
        tuple((o.letter, o.text) for o in item.options or []),
        item.answer_kind,
        item.correct_option,
        item.canonical_answer if item.answer_kind == _NUMERIC else None,
        item.tolerance,
        item.final_answer or "",
    )


def _key_checks_for(
    subjects: list[KeySubject], passages: list[dict], *, deps: SaplingDeps, flex: bool
) -> list[KeyCheck] | None:
    """The key check's decision for each subject, in order: a blind solve of
    CHECK_ITEM_SOLVE_MAX_ITEMS subjects per call from `passages`, compared in
    code, and one key-match call over that batch's free-text pairs code could
    not settle. None when any call was unavailable: the caller's rule decides
    what that means."""
    out: list[KeyCheck] = []
    for start in range(0, len(subjects), CHECK_ITEM_SOLVE_MAX_ITEMS):
        batch = subjects[start : start + CHECK_ITEM_SOLVE_MAX_ITEMS]
        ids = [str(n) for n in range(1, len(batch) + 1)]
        items = [
            SolveItem(i, s.format, s.prompt, s.options, s.answer_kind) for i, s in zip(ids, batch, strict=True)
        ]
        result = run_agent_sync(solve_items(passages, items, deps=deps, flex=flex))
        if isinstance(result, CheckItemsUnavailable):
            return None
        solved = solutions(result)
        outcomes = [compare(s, solved.get(i)) for i, s in zip(ids, batch, strict=True)]
        pairs = [
            MatchItem(i, s.prompt, s.final_answer, solved[i].answer)
            for i, s, outcome in zip(ids, batch, outcomes, strict=True)
            if outcome == TO_MATCH
        ]
        same: dict[str, bool] = {}
        if pairs:
            found = run_agent_sync(match_keys(pairs, deps=deps, flex=flex))
            if isinstance(found, CheckItemsUnavailable):
                return None
            same = matches(found)
        out.extend(settle(outcome, same.get(i)) for i, outcome in zip(ids, outcomes, strict=True))
    return out


def _solve_screened(
    screened: dict[str, list[_Screened]],
    passages: list[dict],
    *,
    deps: SaplingDeps,
    flex: bool,
    course_id: str,
) -> dict[str, list[_Screened]] | None:
    """A124: the key check over every valid draft of the call, from the
    passages the call drafted from. Agreed → kept, `verified`; disputed or not
    settled by the passages → kept HELD (its hold code added to its flags, its
    reason kept for the A37 top-up); no usable answer → dropped alone
    (`unverified`). Every kept draft is marked key-checked. Returns the screened
    drafts per concept key, every drop with its reason in place; None when the
    check was unavailable (the caller fails closed). No valid draft → no call."""
    valid = [entry for rows in screened.values() for entry in rows if entry.draft is not None]
    if not valid:
        return screened
    found = _key_checks_for(
        [_draft_key_subject(e.draft) for e in valid], passages, deps=deps, flex=flex
    )
    if found is None:
        return None
    check_at = iter(found)  # `valid` order: the loop below walks the same order
    out: dict[str, list[_Screened]] = {}
    verified = held = unverified = 0
    for key, rows in screened.items():
        out[key] = []
        for entry in rows:
            if entry.draft is None:
                out[key].append(entry)
                continue
            check = next(check_at)
            if check.unverified:
                unverified += 1
                logger.warning(
                    "check item draft dropped by the key check (course=%s concept=%s "
                    "format=%s): %s",
                    course_id,
                    key,
                    entry.format,
                    check.reason,
                )
                out[key].append(_Screened(entry.format, None, check.reason or "", unverified=True))
                continue
            if check.verified:
                verified += 1
                out[key].append(entry._replace(verified=True, key_checked=True))
                continue
            held += 1
            logger.warning(
                "check item draft HELD by the key check (course=%s concept=%s format=%s "
                "question_hash=%s): %s",
                course_id,
                key,
                entry.format,
                question_hash(entry.draft.prompt)[:_LOG_HASH_CHARS],
                check.flag,
            )
            out[key].append(
                entry._replace(
                    flags=(*entry.flags, check.flag), reasons=check.reason or "", key_checked=True
                )
            )
    logger.info(
        "check items key check (course=%s): %d draft(s) solved, %d verified, %d held, "
        "%d unverified",
        course_id,
        len(valid),
        verified,
        held,
        unverified,
    )
    return out


# ── multi-concept alignment (spec §13 A141) ─────────────────────────────────


def _combo_verdicts_for(
    subjects: list[tuple[_Subject, tuple[str, ...]]], *, deps: SaplingDeps, flex: bool
) -> list | None:
    """The multi-concept check's verdict (item_alignment.ComponentVerdict) for
    each (subject, its components' names) in order — None for one it left
    unanswered — CHECK_ITEM_VERIFY_MAX_ITEMS per call. None when any call was
    unavailable: the caller's rule decides what that means."""
    out: list = []
    for start in range(0, len(subjects), CHECK_ITEM_VERIFY_MAX_ITEMS):
        batch = [
            ComboVerifyItem(VerifyItem(str(n), *subject), names)
            for n, (subject, names) in enumerate(subjects[start : start + CHECK_ITEM_VERIFY_MAX_ITEMS], start=1)
        ]
        result = run_agent_sync(verify_combo_items(batch, deps=deps, flex=flex))
        if isinstance(result, CheckItemsUnavailable):
            return None
        found = component_verdicts(result)
        out.extend(found.get(entry.item.id) for entry in batch)
    return out


def _align_combo_screened(
    screened: dict[str, list[_Screened]],
    components: dict[str, list[str]],
    *,
    deps: SaplingDeps,
    flex: bool,
    course_id: str,
) -> dict[str, list[_Screened]] | None:
    """A141: ONE multi-concept check (agents/check_items_combo_verify.py) over
    every valid draft of the call, applied by learning.item_alignment.
    align_components — an unasked criterion dropped; a draft with no criterion
    left, or one of whose components the question does not need, rejected;
    never re-tagged. None when the check was unavailable (the caller fails
    closed, as for A119). No valid draft → no call."""
    valid = [(key, e) for key, rows in screened.items() for e in rows if e.draft is not None]
    if not valid:
        return screened
    subjects = [
        (_draft_subject(entry.draft), tuple(components.get(key, ()))) for key, entry in valid
    ]
    found = _combo_verdicts_for(subjects, deps=deps, flex=flex)
    if found is None:
        return None
    verdict_at = iter(zip(subjects, found, strict=True))
    out: dict[str, list[_Screened]] = {key: [] for key in screened}
    rejected = trimmed = 0
    for key, rows in screened.items():
        for entry in rows:
            if entry.draft is None:
                out[key].append(entry)
                continue
            (_, names), verdict = next(verdict_at)
            criteria = _draft_criteria(entry.draft)
            result = align_components(len(criteria), len(names), key, verdict)
            if result.reject:
                rejected += 1
                logger.warning(
                    "multi-concept draft dropped by the alignment check (course=%s format=%s): %s",
                    course_id,
                    entry.format,
                    result.reject,
                )
                out[key].append(
                    _Screened(entry.format, None, result.reject, unverified=result.unverified)
                )
                continue
            draft = entry.draft
            if len(result.keep) < len(criteria):
                trimmed += 1
                draft = draft.model_copy(update={"rubric": [criteria[i] for i in result.keep]})
            out[key].append(_Screened(entry.format, draft, flags=result.flags, aligned=True))
    logger.info(
        "multi-concept alignment (course=%s): %d draft(s) checked, %d trimmed, %d rejected",
        course_id,
        len(valid),
        trimmed,
        rejected,
    )
    return out


def _write_checked(
    drafts_by_key: dict[str, list[CheckItemDraft]],
    sources: _CallSources,
    *,
    gone: set[str],
    user_id: str | None,
    document_id: str | None,
    course_id: str,
    scope: dict[str, str],
    deps: SaplingDeps,
    flex: bool,
    limit: int | None = None,
    exclude_ids: Iterable[str] = (),
    components: dict[str, list[str]] | None = None,
) -> _CallWrite:
    """One call's write: its drafts screened (repair, validation), then the
    A119 alignment check against the run's course concepts `scope`, then the
    A124 key check (a blind solve from the call's passages), then A23's source
    re-check on both sides of the write. A concept whose write fails is
    reported (StorageError) and left out of `stored`; a withdrawn source is
    added to `gone`. An unavailable alignment check drops the call's drafts
    (fail closed, `verify_failed`), and so does an unavailable key check
    (`key_check_failed`). `limit` and `exclude_ids` (the top-up's) bind the
    call's own concepts; a concept a draft was re-tagged to is stored under no
    cap. `components` (spec §13 A141: a multi-concept call, {combination key:
    its concept names, apex first}): the multi-concept alignment check takes
    A119's place — every component needed, never a re-tag."""
    screened = {key: _screen(course_id, key, drafts) for key, drafts in drafts_by_key.items()}
    if components is None:
        aligned = _align_screened(screened, scope, deps=deps, flex=flex, course_id=course_id)
    else:
        aligned = _align_combo_screened(
            screened, components, deps=deps, flex=flex, course_id=course_id
        )
    if aligned is None:
        logger.warning(
            "check items: the alignment check was unavailable (course=%s); the call's "
            "drafts are dropped — fail closed, a later run drafts them again (A119)",
            course_id,
        )
        _report_failure(user_id, document_id, course_id, _VERIFY_UNAVAILABLE)
        return _CallWrite({}, verify_failed=True)
    aligned = _solve_screened(
        aligned, sources.passages, deps=deps, flex=flex, course_id=course_id
    )
    if aligned is None:
        logger.warning(
            "check items: the key check was unavailable (course=%s); the call's drafts "
            "are dropped — fail closed, a later run drafts them again (A124)",
            course_id,
        )
        _report_failure(user_id, document_id, course_id, _KEY_CHECK_UNAVAILABLE)
        return _CallWrite({}, key_check_failed=True)
    # A23: the sources were read before a call that can take minutes. A
    # document deleted or opted out meanwhile had its items retired while
    # these did not exist yet, so re-check right before writing...
    recheck = {"user_id": user_id, "document_id": document_id, "course_id": course_id}
    withdrawn = _recheck_sources(sources.source_docs, **recheck)
    if withdrawn is None:
        return _CallWrite({}, recheck_failed=True)
    if withdrawn:
        gone.update(withdrawn)
        logger.info(
            "check items: %d source document(s) withdrawn while drafting; "
            "the call's drafts are dropped (course=%s)",
            len(withdrawn),
            course_id,
        )
        return _CallWrite({}, withdrawn=True)
    stored: dict[str, _ConceptWrite] = {}
    for key, entries in aligned.items():
        try:
            stored[key] = _store_screened(
                course_id,
                key,
                document_id,
                entries,
                allowed_chunk_ids=sources.allowed,
                source_document_ids=sources.source_docs,
                limit=limit if key in drafts_by_key else None,
                exclude_ids=exclude_ids,
                unsourced=sources.unsourced,
            )
        except Exception:  # noqa: BLE001 - a failed write is reported on the document, not raised at the uploader
            logger.warning(
                "check items write failed (course=%s concept=%s)", course_id, key, exc_info=True
            )
            _report_failure(user_id, document_id, course_id, _STORAGE_ERROR)
    # ...and once more after it: a withdrawal that landed between that
    # read and the upsert found nothing to delete, so retire it here. A
    # failure here is reported, never answered by deleting: the sources
    # were live a moment ago, and retiring on a blip would also delete
    # every older item citing them.
    retired = False
    if any(w.ids for w in stored.values()):
        try:
            own: dict[str, str] = {}
            withdrawn = _withdrawn_sources(sources.source_docs, course_id, own_out=own)
            if withdrawn:
                gone.update(withdrawn)
                # A172: an opted-out document keeps its own typed course's items
                _retire_opted_out(withdrawn, own)
                retired = True
        except Exception:
            logger.error(
                "check items: post-write source re-check failed (course=%s)",
                course_id,
                exc_info=True,
            )
            _report_failure(user_id, document_id, course_id, _STORAGE_ERROR)
    return _CallWrite(stored, withdrawn=retired)


def _stored_items(course_id: str, key: str) -> dict[str, tuple[str | None, int | None, bool]]:
    """The concept's stored items, id -> (format, difficulty, held) (plaintext
    columns only, invariant 9; held = A124's key hold)."""
    rows = table(_TABLE).select(
        "id,format,difficulty,lint_flags,canonical_verified",
        filters={"course_id": f"eq.{course_id}", "concept_key": f"eq.{key}"},
    )
    return {
        r["id"]: (r.get("format"), r.get("difficulty"), _row_held(r))
        for r in rows or []
        if r.get("id")
    }


# ── surface-varied drafting (spec §13 A140) ───────────────────────────────


class _Drafts(NamedTuple):
    """A varied run's drafts in the plain drafter's shape (`.items`)."""

    items: list[SurfacedCheckItemDraft]


def _surfaced(out):
    """A varied run's output as the plain drafter's: each draft through
    learning.surface.from_varied (the answer kind and stepwise read back off
    the draft, the surface kept); an unavailable run passes through."""
    if isinstance(out, CheckItemsUnavailable):
        return out
    return _Drafts([from_varied(d) for d in out.items])


def used_surfaces(course_id: str, keys: Iterable[str]) -> dict[str, list[tuple[str, str]]]:
    """{concept_key: [(representation, context)]} of these concepts' stored
    items that carry a surface descriptor — held ones too, the bank has their
    surface either way — the contexts decrypted, each surface once: what the
    varied drafter is told its new items should not repeat. A failed read is a
    WARNING and {} (the run drafts without the list)."""
    keys = [k for k in dict.fromkeys(keys) if k]
    if not keys:
        return {}
    try:
        rows = table(_TABLE).select(
            "id,concept_key,surface_representation,surface_context",
            filters={
                "course_id": f"eq.{course_id}",
                "concept_key": f"in.({','.join(pg_quote_value(k) for k in keys)})",
                "surface_representation": "not.is.null",
            },
            order="created_at,id",
        )
    except Exception:  # noqa: BLE001 - A140 is advisory: unread surfaces draft without them
        logger.warning(
            "check items: stored surfaces unread (course=%s); drafting without them",
            course_id,
            exc_info=True,
        )
        return {}
    out: dict[str, list[tuple[str, str]]] = {}
    for row in rows or []:
        context = decrypt_if_present(row.get("surface_context"),
                                     bind=bind(_TABLE, "surface_context", row))
        if surface(row.get("surface_representation"), context) is None:
            continue
        entry = (row["surface_representation"], " ".join(str(context).split()))
        listed = out.setdefault(row.get("concept_key"), [])
        if entry not in listed:
            listed.append(entry)
    return out


def _report_topup(
    user_id: str | None,
    document_id: str | None,
    course_id: str,
    *,
    requested: int,
    returned: int,
    stored: int,
    mc_reason_items: int,
) -> None:
    """One `learn.check_items_topup` per top-up call: ids and counts only."""
    log_event(
        _TOPUP_EVENT,
        category="usage",
        user_id=user_id,
        payload={
            "document_id": document_id,
            "course_id": course_id,
            "requested": requested,
            "returned": returned,
            "stored": stored,
            "mc_reason_items": mc_reason_items,
        },
    )


class _TopUp(NamedTuple):
    """What a concept's top-up stored."""

    created: int  # rows written, under any concept (a re-tagged draft's included)
    own: int  # of those, the concept's own
    # A119/A124: the alignment or the key check was unavailable or left drafts unanswered
    unverified: bool


_NO_TOPUP = _TopUp(0, 0, False)


def _top_up_mc_reason(
    key: str,
    name: str,
    ranked: list[dict],
    first: _ConceptWrite,
    *,
    deps: SaplingDeps,
    flex: bool,
    gone: set[str],
    user_id: str | None,
    document_id: str | None,
    course_id: str,
    scope: dict[str, str],
    varied: bool = False,
) -> int:
    """A37 (series coordinator's ruling, 2026-09-28): a concept this pass
    drafted that ends it with fewer than CHECK_ITEM_MC_MIN_PER_CONCEPT stored
    mc_reason items gets up to CHECK_ITEM_MC_TOPUP_CALLS focused calls, each
    for exactly the missing count at difficulties the concept lacks, shown
    the concept's own passages and told why its mc_reason drafts were
    dropped. The drafts pass the same repair and validation (no rule is
    relaxed), the same A119 alignment check against the run's concepts
    `scope`, the same A124 key check, and the write the same A23 re-checks.
    The count is the one read after the pass's write, which alone says what
    the concept holds (a pass item retired meanwhile is not counted, nor a
    held one: it serves no one, A124); a top-up draft whose prompt a stored
    item already has is a repeat, not stored. Each call is billed by
    the agent (llm_usage feature check_items_topup) and counted here
    (`learn.check_items_topup`). A concept still below is logged with its drop
    reasons and left to a later generation run or backfill, which drafts it
    again only while it has fewer than CHECK_ITEM_INITIAL_PER_CONCEPT items.
    Returns what the top-up stored (`_TopUp`)."""
    if len(first.mc_reason) >= CHECK_ITEM_MC_MIN_PER_CONCEPT:
        return _NO_TOPUP  # this pass alone stored enough: no read, no call
    try:
        stored_items = _stored_items(course_id, key)
    except Exception:  # noqa: BLE001 - an unreadable count means no top-up, not a failed draft run
        logger.warning(
            "check items: mc_reason count read failed (course=%s concept=%s); no top-up",
            course_id,
            key,
            exc_info=True,
        )
        _report_failure(user_id, document_id, course_id, _STORAGE_ERROR)
        return _NO_TOPUP
    have = {i: d for i, (fmt, d, held) in stored_items.items() if fmt == _MC_REASON and not held}
    exclude = set(stored_items)
    drops = list(first.mc_drops)
    created = own = calls = 0
    unverified = False
    recheck = {"user_id": user_id, "document_id": document_id, "course_id": course_id}
    while calls < CHECK_ITEM_MC_TOPUP_CALLS:
        missing = CHECK_ITEM_MC_MIN_PER_CONCEPT - len(have)
        live = [c for c in ranked if c.get("doc_id") not in gone]
        if missing <= 0 or not live:
            break
        calls += 1
        lacking = [d for d in CHECK_ITEM_DIFFICULTIES if d not in set(have.values())]
        difficulties = (lacking + list(CHECK_ITEM_DIFFICULTIES))[:missing]
        sources = _call_sources([live])
        if varied:
            # A140: the varied top-up — its items state their surfaces, away
            # from the ones the concept's stored items already use
            out = run_agent_sync(
                draft_mc_topup_varied(
                    name,
                    sources.passages,
                    difficulties=difficulties,
                    drop_reasons=drops,
                    used=used_surfaces(course_id, [key]).get(key, []),
                    deps=deps,
                    flex=flex,
                )
            )
            out = _surfaced(out)
        else:
            out = run_agent_sync(
                draft_mc_topup(
                    name,
                    sources.passages,
                    difficulties=difficulties,
                    drop_reasons=drops,
                    deps=deps,
                    flex=flex,
                )
            )
        if isinstance(out, CheckItemsUnavailable):
            _report_failure(user_id, document_id, course_id, out.reason)
            _report_topup(
                user_id,
                document_id,
                course_id,
                requested=missing,
                returned=0,
                stored=0,
                mc_reason_items=len(have),
            )
            continue
        mine = [d for d in out.items if concept_key(d.concept) == key and d.format == _MC_REASON]
        if len(mine) < len(out.items):
            logger.info(
                "check items: %d top-up draft(s) not mc_reason for %r; dropped",
                len(out.items) - len(mine),
                name,
            )
        write = _write_checked(
            {key: mine},
            sources,
            gone=gone,
            limit=missing,
            exclude_ids=exclude,
            scope=scope,
            deps=deps,
            flex=flex,
            **recheck,
        )
        result = write.stored.get(key)
        stored = len(result.ids) if result is not None else 0
        # as the pass counts its own: written, even if retired right after —
        # a draft the A119 check filed under another concept included
        created += sum(len(w.ids) for w in write.stored.values())
        own += stored
        unverified |= (
            write.verify_failed
            or write.key_check_failed
            or bool(result is not None and result.unverified)
        )
        if result is not None and not write.withdrawn:
            have.update(result.mc_reason)
            exclude.update(result.ids)
            drops += result.mc_drops
        _report_topup(
            user_id,
            document_id,
            course_id,
            requested=missing,
            returned=len(mine),
            stored=stored,
            mc_reason_items=len(have),
        )
    if len(have) < CHECK_ITEM_MC_MIN_PER_CONCEPT:
        logger.warning(
            "check items: concept %r ends the pass with %d mc_reason item(s), below %d, "
            "after %d top-up call(s) (course=%s); a later run drafts it again only while "
            "it has fewer than %d items; drop reasons: %s",
            key,
            len(have),
            CHECK_ITEM_MC_MIN_PER_CONCEPT,
            calls,
            course_id,
            CHECK_ITEM_INITIAL_PER_CONCEPT,
            " | ".join(drops) or "none (too few mc_reason drafts returned)",
        )
    return _TopUp(created, own, unverified)


# ── bounded redrafting (owner decision A38, low-severity 2) ─────────────────
#
# A concept whose drafts always fail was redrafted on every upload and every
# backfill. check_item_draft_failures counts its consecutive failed passes
# against a fingerprint of what it is drafted from (its passages, the drafting
# prompts' versions and the model); at CHECK_ITEM_REDRAFT_MAX_FAILURES on an
# unchanged source it is skipped for CHECK_ITEM_REDRAFT_FAILURE_TTL_DAYS after
# its last failure, then drafted once more. A pass that stores an item resets
# the count; a changed source (or prompt, or model) starts it over. The
# bookkeeping fails open: an error reading or writing it drafts as before.
#
# What counts (A38 fix round, M2) is an ALLOWLIST of the concept's OWN
# outcomes: a one-concept call whose output never validated
# (_CONCEPT_FAILURE_REASONS), or a call that answered but stored nothing for
# that concept. A timeout, a transport or API error, a usage limit, any other
# exception count for no concept. A multi-concept call whose output never
# validated is split and each concept re-run alone once (A38 fix round 2), so
# only the concept that fails on its own is counted.

_FAILURES_TABLE = "check_item_draft_failures"
_FAILURES_ON_CONFLICT = "course_id,concept_key"
# The only Unavailable reason that is the drafts' fault: the output failed
# validation on every retry (pydantic-ai raises UnexpectedModelBehavior).
_CONCEPT_FAILURE_REASONS = frozenset({"UnexpectedModelBehavior"})


def _drafting_version(*, varied: bool = False, combo: bool = False) -> str:
    """The drafting prompts' versions and the model, the A119 alignment
    check's prompt and model, and the A124 key check's prompts and model (each
    decides what of a draft is stored): a change to any is a new source, so a
    concept stalled under the old one is drafted again. A140: a varied run
    drafts with the varied prompts, so their versions are part of its source
    too (a concept stalled under the plain prompts is drafted again under
    them); a plain run's version is exactly what it always was. A141: a
    combination is drafted by its own prompt and checked by its own alignment
    prompt, so their versions are part of its source (a combination stalled
    under older ones is drafted again)."""
    from agents import (
        check_items,
        check_items_key_match,
        check_items_solve,
        check_items_topup,
        check_items_verify,
    )
    from agents._providers import model_name_for

    parts = [
        check_items._PROMPT_HASH,
        check_items_topup._PROMPT_HASH,
        model_name_for(_FEATURE),
        check_items_verify._PROMPT_HASH,
        model_name_for("check_items_verify"),
        check_items_solve._PROMPT_HASH,
        check_items_key_match._PROMPT_HASH,
        model_name_for("check_items_solve"),
    ]
    if varied:
        from agents import check_items_varied, check_items_varied_topup

        parts += [check_items_varied._PROMPT_HASH, check_items_varied_topup._PROMPT_HASH]
    if combo:
        from agents import check_items_combo, check_items_combo_verify

        parts += [check_items_combo._PROMPT_HASH, check_items_combo_verify._PROMPT_HASH]
    return "|".join(parts)


def _source_fingerprint(
    ranked: Iterable[dict], *, varied: bool = False, combo: bool = False
) -> str:
    """What a concept (A141: a combination) is drafted from: its ranked
    passages' ids and texts, order-free (a re-rank of the same passages is the
    same source), and the drafting version (_drafting_version)."""
    parts = sorted(
        f"{chunk.get('id') or ''}\x1f"
        + hashlib.sha256((chunk.get("chunk_text") or "").encode("utf-8")).hexdigest()
        for chunk in ranked
    )
    parts.append("version\x1f" + _drafting_version(varied=varied, combo=combo))
    return hashlib.sha256("\n".join(parts).encode("utf-8")).hexdigest()


def _utcnow() -> datetime:
    """The clock the expiry reads; tests monkeypatch it."""
    return datetime.now(UTC)


def _parse_stamp(value: object) -> datetime | None:
    if not isinstance(value, str) or not value:
        return None
    try:
        stamp = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None
    return stamp if stamp.tzinfo else stamp.replace(tzinfo=UTC)


class _DraftFailures:
    """One run's view of check_item_draft_failures for its candidate concepts:
    ONE read up front, a write per concept whose count changes. Every error
    is a WARNING and leaves the concept draftable (fail open)."""

    def __init__(self, course_id: str, keys: list[str]):
        self.course_id = course_id
        self.rows: dict[str, dict] = {}
        if not keys:
            return
        try:
            rows = table(_FAILURES_TABLE).select(
                "concept_key,failures,source_fp,updated_at,solo",
                filters={
                    "course_id": f"eq.{course_id}",
                    "concept_key": f"in.({','.join(pg_quote_value(k) for k in keys)})",
                },
            )
        except Exception:  # noqa: BLE001 - an unreadable draft-failure ledger drafts every concept
            logger.warning(
                "check items: draft-failure read failed (course=%s); drafting every concept",
                course_id,
                exc_info=True,
            )
            return
        self.rows = {r["concept_key"]: r for r in rows or [] if r.get("concept_key")}

    def _fresh(self, row: dict) -> bool:
        stamp = _parse_stamp(row.get("updated_at"))
        ttl = timedelta(days=CHECK_ITEM_REDRAFT_FAILURE_TTL_DAYS)
        return stamp is not None and _utcnow() - stamp < ttl

    def solo(self, key: str, fp: str) -> bool:
        """Drafted alone: a split rescued it and every batch-mate on an
        unchanged source, within the TTL (A38 fix round 3)."""
        row = self.rows.get(key)
        return bool(row and row.get("solo") and row.get("source_fp") == fp and self._fresh(row))

    def stalled(self, key: str, fp: str) -> bool:
        """At the bound on an unchanged source, within the TTL of the last
        failure. A row with no readable updated_at is not stalled (fail open)."""
        row = self.rows.get(key)
        if not (
            row
            and row.get("source_fp") == fp
            and (row.get("failures") or 0) >= CHECK_ITEM_REDRAFT_MAX_FAILURES
        ):
            return False
        return self._fresh(row)

    def _write(self, key: str, failures: int, fp: str, *, solo: bool | None = None) -> None:
        old = self.rows.get(key) or {}
        if solo is None:  # kept while the source is unchanged
            solo = bool(old.get("solo")) and old.get("source_fp") == fp
        row = {
            "course_id": self.course_id,
            "concept_key": key,
            "failures": failures,
            "source_fp": fp,
            "solo": solo,
            "updated_at": _utcnow().isoformat(),
        }
        try:
            table(_FAILURES_TABLE).upsert([row], on_conflict=_FAILURES_ON_CONFLICT)
        except Exception:  # noqa: BLE001 - the draft-failure ledger is bookkeeping; a failed write never fails drafting
            logger.warning(
                "check items: draft-failure write failed (course=%s concept=%s)",
                self.course_id,
                key,
                exc_info=True,
            )
            return
        self.rows[key] = row

    def failed(self, key: str, fp: str) -> None:
        row = self.rows.get(key)
        before = (row.get("failures") or 0) if row and row.get("source_fp") == fp else 0
        self._write(key, before + 1, fp)

    def succeeded(self, key: str, fp: str) -> None:
        row = self.rows.get(key)
        if row and (row.get("failures") or 0) > 0:  # no record, nothing to reset
            self._write(key, 0, fp)

    def mark_solo(self, key: str, fp: str) -> None:
        self._write(key, 0, fp, solo=True)


class _SplitGroup:
    """The concepts of one split batch, as their solo re-runs settle. When the
    last one settles and every one stored items alone, the failure was the
    combination's: each is marked solo (A38 fix round 3)."""

    def __init__(self, batch: list, *, varied: bool = False):
        self.fps = {key: _source_fingerprint(ranked, varied=varied) for key, _, ranked in batch}
        self.ok: dict[str, bool] = {}

    def settle(self, key: str, *, ok: bool, ledger: _DraftFailures) -> None:
        if key not in self.fps or key in self.ok:
            return
        self.ok[key] = ok
        if len(self.ok) == len(self.fps) and all(self.ok.values()):
            for k, fp in self.fps.items():
                ledger.mark_solo(k, fp)


def _concepts_by_key(
    concept_names: Iterable[str], max_concepts: int | None
) -> tuple[dict[str, str], list[str]]:
    """`generate_for_concepts`' concepts: names de-duplicated by concept_key
    (first name wins), and the first `max_concepts` of their keys."""
    names_by_key: dict[str, str] = {}
    for name in concept_names:
        key = concept_key(name)
        if key and key not in names_by_key:
            names_by_key[key] = name
    keys = list(names_by_key)
    if max_concepts is not None:
        keys = keys[:max_concepts]
    return names_by_key, keys


def _concepts_to_draft(
    course_id: str,
    keys: list[str],
    names_by_key: dict[str, str],
    chunks: list[dict],
    min_chunk_score: int,
) -> tuple[list[tuple[str, str, list[dict]]], int, int]:
    """The keys still to draft, each with its ranked passages, in order:
    (todo, skipped — already at CHECK_ITEM_INITIAL_PER_CONCEPT items, checked
    BEFORE any agent call —, unmatched — no passage scores >= the floor)."""
    skipped = unmatched = 0
    todo: list[tuple[str, str, list[dict]]] = []
    for key in keys:
        if count_items(course_id, key) >= CHECK_ITEM_INITIAL_PER_CONCEPT:
            skipped += 1
            continue
        ranked = rank_chunks_for_concept(
            names_by_key[key], chunks, limit=CHECK_ITEM_MAX_CHUNKS, min_score=min_chunk_score
        )
        if not ranked:
            unmatched += 1
            continue
        todo.append((key, names_by_key[key], ranked))
    return todo, skipped, unmatched


def _rerank_without(
    batch: list, chunks: list[dict], gone: set[str], min_chunk_score: int
) -> tuple[list, int]:
    """A batch re-ranked without the documents a re-check found withdrawn:
    (the concepts that kept a passage, how many lost every one)."""
    remaining = [c for c in chunks if c.get("doc_id") not in gone]
    kept = []
    lost = 0
    for key, name, _ in batch:
        ranked = rank_chunks_for_concept(
            name, remaining, limit=CHECK_ITEM_MAX_CHUNKS, min_score=min_chunk_score
        )
        if ranked:
            kept.append((key, name, ranked))
        else:
            lost += 1
    return kept, lost


def _without_stalled(todo: list, ledger: _DraftFailures, course_id: str, *, varied: bool):
    """`todo` without the concepts the ledger finds stalled on an unchanged
    source, and how many those were (logged)."""
    stalled = [
        key for key, _, ranked in todo
        if ledger.stalled(key, _source_fingerprint(ranked, varied=varied))
    ]
    if not stalled:
        return todo, 0
    logger.info(
        "check items: %d concept(s) skipped after %d failed drafting passes on an "
        "unchanged source (course=%s): %s",
        len(stalled),
        CHECK_ITEM_REDRAFT_MAX_FAILURES,
        course_id,
        stalled,
    )
    return [t for t in todo if t[0] not in stalled], len(stalled)


def _drafting_queue(
    todo: list, ledger: _DraftFailures, *, varied: bool
) -> deque[tuple[list, _SplitGroup | None]]:
    """The run's call queue of (batch, split group).

    A multi-concept call whose output never validated is re-run one concept at
    a time, once, so the failure lands on the concept that caused it and its
    batch-mates still get items this pass (A38 fix round 2). At most 1 +
    CHECK_ITEM_CONCEPTS_PER_CALL calls per batch. A concept whose last split
    rescued its whole batch (it and its mates each drafted fine alone) is
    drafted alone while that holds (A38 fix round 3), so a combination-only
    failure does not cost 1 + N calls a pass."""
    solo = [t for t in todo if ledger.solo(t[0], _source_fingerprint(t[2], varied=varied))]
    rest = [t for t in todo if t not in solo]
    return deque(
        [([t], None) for t in solo]
        + [
            (rest[start : start + CHECK_ITEM_CONCEPTS_PER_CALL], None)
            for start in range(0, len(rest), CHECK_ITEM_CONCEPTS_PER_CALL)
        ]
    )


def _draft_batch(batch: list, names: list[str], sources, course_id: str, *, deps, flex: bool, varied: bool):
    """One drafting call for a batch: the varied drafter (A140) or the plain one."""
    if not varied:
        return run_agent_sync(draft_items(names, sources.passages, deps=deps, flex=flex))
    # A140: the varied drafter, told the surfaces the concepts' stored
    # items already use; its drafts read as the plain drafter's
    stored_surfaces = used_surfaces(course_id, [key for key, _, _ in batch])
    used = {name: stored_surfaces[key] for key, name, _ in batch if key in stored_surfaces}
    return _surfaced(
        run_agent_sync(
            draft_items_varied(names, sources.passages, used=used, deps=deps, flex=flex)
        )
    )


def _after_unavailable(
    out: CheckItemsUnavailable,
    batch: list,
    group: _SplitGroup | None,
    queue: deque,
    ledger: _DraftFailures,
    *,
    user_id: str | None,
    document_id: str | None,
    course_id: str,
    varied: bool,
) -> int:
    """A drafting call came back unavailable: report it, then either split a
    multi-concept batch whose output never validated (0 counted) or count the
    batch unavailable (returned)."""
    _report_failure(user_id, document_id, course_id, out.reason)
    if out.reason in _CONCEPT_FAILURE_REASONS and len(batch) > 1:
        new_group = _SplitGroup(list(batch), varied=varied)
        queue.extendleft(([concept], new_group) for concept in reversed(batch))
        return 0
    if group is not None:
        group.settle(batch[0][0], ok=False, ledger=ledger)
    # Only a one-concept call's validation failure is that concept's
    # own outcome; anything else is no concept's fault (M2 allowlist).
    if len(batch) == 1 and out.reason in _CONCEPT_FAILURE_REASONS:
        key, _, ranked = batch[0]
        ledger.failed(key, _source_fingerprint(ranked, varied=varied))
    return len(batch)


def _drafts_by_key(batch: list, out, names: list[str]) -> dict[str, list[CheckItemDraft]]:
    """A call's drafts by concept key; a draft outside the call's concepts is
    dropped (logged)."""
    drafts_by_key: dict[str, list[CheckItemDraft]] = {key: [] for key, _, _ in batch}
    for draft in out.items:
        dkey = concept_key(draft.concept)
        if dkey in drafts_by_key:
            drafts_by_key[dkey].append(draft)
        else:
            logger.warning(
                "check item draft for %r is outside the call's concepts %s; dropped",
                draft.concept,
                names,
            )
    return drafts_by_key


def _top_up_batch(
    batch: list,
    write,
    group: _SplitGroup | None,
    ledger: _DraftFailures,
    *,
    deps,
    flex: bool,
    gone: set[str],
    user_id: str | None,
    document_id: str | None,
    course_id: str,
    scope: dict,
    varied: bool,
) -> int:
    """A37: top up every concept this call left below the mc_reason floor and
    settle each concept's ledger and split group. Returns the items the
    top-ups created."""
    created = 0
    for key, name, ranked in batch:
        if key not in write.stored:
            if group is not None:
                group.settle(key, ok=False, ledger=ledger)
            continue
        topped = _top_up_mc_reason(
            key,
            name,
            ranked,
            write.stored[key],
            deps=deps,
            flex=flex,
            gone=gone,
            user_id=user_id,
            document_id=document_id,
            course_id=course_id,
            scope=scope,
            varied=varied,
        )
        created += topped.created
        # A write that failed (StorageError) is not the drafts' fault:
        # only a concept whose write ran is counted either way — and a
        # concept whose drafts the A119 check left unanswered is not
        # counted as failing (the check's outcome, not the concept's).
        fp = _source_fingerprint(ranked, varied=varied)
        ok = bool(write.stored[key].ids or topped.own)
        if ok:
            ledger.succeeded(key, fp)
        elif not (write.stored[key].unverified or topped.unverified):
            ledger.failed(key, fp)
        if group is not None:
            group.settle(key, ok=ok, ledger=ledger)
    return created


def generate_for_concepts(
    *,
    user_id: str | None,
    course_id: str,
    concept_names: Iterable[str],
    chunks: list[dict],
    flex: bool,
    document_id: str | None = None,
    max_concepts: int | None = None,
    min_chunk_score: int = 0,
    varied: bool = False,
) -> GenerationOutcome:
    """Draft items for the course concepts that still lack them, from `chunks`.

    `varied` (spec §13 A140; every upload's run, `_generate_for_document`): the
    varied drafter and top-up write the items — surface-varied isomorphs, each
    with its surface descriptor, told the surfaces the concepts' stored items
    already use — and the A41 fingerprint covers their prompts. False (the
    backfill): the plain drafter.

    Inert (zeros, no read, no agent) when there is nothing to write from. Otherwise: names de-duplicated by
    concept_key (first name wins), the first `max_concepts` kept, every key
    already at CHECK_ITEM_INITIAL_PER_CONCEPT items skipped BEFORE any agent
    call, every key no passage scores >= `min_chunk_score` for dropped
    (A23 relevance floor), the rest drafted CHECK_ITEM_CONCEPTS_PER_CALL per
    agent call. Each call's sources are re-checked around its write (A23);
    a source found withdrawn leaves every later call of the run. A concept a
    call left below CHECK_ITEM_MC_MIN_PER_CONCEPT stored mc_reason items is
    topped up right after it (`_top_up_mc_reason`, A37); `items_created`
    counts the top-up's items too.
    Every call's drafts go through the A119 alignment check against ALL of
    the run's concept names (the scope a draft may be re-tagged into, the
    `max_concepts` cut and the skipped keys included), then the A124 key
    check (a blind solve from the call's passages: agreed → verified,
    disputed → stored held); an unavailable check drops the call's drafts and
    counts its concepts unavailable.
    Synchronous: it runs in a worker thread with no event loop.
    `user_id=None` (the backfill) records usage against the system actor.
    A concept at CHECK_ITEM_REDRAFT_MAX_FAILURES failed passes on an unchanged
    source is skipped too, within CHECK_ITEM_REDRAFT_FAILURE_TTL_DAYS of its
    last failure (counted in concepts_skipped; `_DraftFailures`)."""
    if not chunks:
        logger.info("check items: no source passages for course %s; nothing to draft", course_id)
        return _NOTHING

    names_by_key, keys = _concepts_by_key(concept_names, max_concepts)
    # A119: the concepts a draft may be found to test (and re-tagged into)
    scope = dict(names_by_key)
    todo, skipped, unmatched = _concepts_to_draft(
        course_id, keys, names_by_key, chunks, min_chunk_score
    )
    ledger = _DraftFailures(course_id, [key for key, _, _ in todo])
    todo, stalled = _without_stalled(todo, ledger, course_id, varied=varied)
    skipped += stalled

    deps = SaplingDeps(
        user_id=user_id or "",
        course_id=course_id,
        supabase=None,
        request_id=current_request_id() or f"{_FEATURE}:{document_id or course_id}",
        feature=_FEATURE,
    )
    created = attempted = unavailable = 0
    # Documents a re-check found withdrawn during this run. The backfill reads
    # a course's sources once and then drafts batch after batch, so each later
    # batch is re-ranked without them: their text is never sent again, and a
    # concept they alone covered counts unmatched instead of costing a call
    # whose drafts would be dropped.
    gone: set[str] = set()
    queue = _drafting_queue(todo, ledger, varied=varied)
    while queue:
        batch, group = queue.popleft()
        split = group is not None
        if gone:
            batch, lost = _rerank_without(batch, chunks, gone, min_chunk_score)
            unmatched += lost
            if not batch:
                continue
        names = [name for _, name, _ in batch]
        sources = _call_sources(ranked for _, _, ranked in batch)
        out = _draft_batch(batch, names, sources, course_id, deps=deps, flex=flex, varied=varied)
        if not split:  # a split re-run is the same concepts' same attempt
            attempted += len(batch)
        if isinstance(out, CheckItemsUnavailable):
            unavailable += _after_unavailable(
                out,
                batch,
                group,
                queue,
                ledger,
                user_id=user_id,
                document_id=document_id,
                course_id=course_id,
                varied=varied,
            )
            continue

        write = _write_checked(
            _drafts_by_key(batch, out, names),
            sources,
            gone=gone,
            user_id=user_id,
            document_id=document_id,
            course_id=course_id,
            scope=scope,
            deps=deps,
            flex=flex,
        )
        if write.recheck_failed or write.verify_failed or write.key_check_failed:
            # no concept's fault: neither a re-check blip nor an unavailable
            # alignment check (A119) or key check (A124) is counted for a
            # concept (A41)
            unavailable += len(batch)
            continue
        created += sum(len(w.ids) for w in write.stored.values())
        if write.withdrawn:
            continue  # the call's drafts were dropped, or its items retired
        created += _top_up_batch(
            batch,
            write,
            group,
            ledger,
            deps=deps,
            flex=flex,
            gone=gone,
            user_id=user_id,
            document_id=document_id,
            course_id=course_id,
            scope=scope,
            varied=varied,
        )

    outcome = GenerationOutcome(created, attempted, unavailable, skipped, unmatched)
    logger.info(
        "check items: course=%s document=%s items=%d attempted=%d unavailable=%d "
        "skipped=%d unmatched=%d",
        course_id,
        document_id,
        *outcome,
    )
    return outcome


# ── multi-concept drafting (spec §13 A141) ──────────────────────────────────


def _uploader_graph(user_id: str, course_id: str) -> tuple[dict[str, str], dict[str, set[str]]]:
    """The uploader's course graph as concept keys: ({key: concept name},
    {dependent key: its direct prerequisite keys}) — prerequisite edges
    (graph_edges, EDGE_PREREQ_SOURCE_IS_PREREQ) between the course's nodes.
    Two reads; a failure raises (the caller skips the combinations)."""
    nodes = table("graph_nodes").select(
        "id,concept_name", filters={"user_id": f"eq.{user_id}", "course_id": f"eq.{course_id}"}
    )
    key_of: dict[str, str] = {}
    names: dict[str, str] = {}
    for row in nodes or []:
        key = concept_key(row.get("concept_name") or "")
        if key and row.get("id"):
            key_of[row["id"]] = key
            names.setdefault(key, row.get("concept_name") or key)
    edges = table("graph_edges").select(
        "source_node_id,target_node_id",
        filters={"user_id": f"eq.{user_id}", "relationship_type": f"eq.{PREREQ_RELATIONSHIP_TYPE}"},
    )
    parents: dict[str, set[str]] = {}
    for row in edges or []:
        src, tgt = row.get("source_node_id"), row.get("target_node_id")
        prereq, dependent = (src, tgt) if EDGE_PREREQ_SOURCE_IS_PREREQ else (tgt, src)
        if prereq in key_of and dependent in key_of and key_of[prereq] != key_of[dependent]:
            parents.setdefault(key_of[dependent], set()).add(key_of[prereq])
    return names, parents


def _combo_passages(names: list[str], chunks: list[dict]) -> list[dict] | None:
    """The passages a combination is drafted from: each component's ranked
    passages (rank_chunks_for_concept, CHECK_ITEM_MAX_CHUNKS each), merged in
    component order without repeats — or None when some component has no
    passage that names it (A23's relevance floor, per component: an item
    combining a concept the passages never discuss would be ungrounded, and
    the A124 blind solve could not settle it)."""
    merged: list[dict] = []
    seen: set = set()
    for name in names:
        ranked = rank_chunks_for_concept(
            name, chunks, limit=CHECK_ITEM_MAX_CHUNKS, min_score=CHECK_ITEM_BACKFILL_MIN_CHUNK_SCORE
        )
        if not ranked:
            return None
        for chunk in ranked:
            if _passage_key(chunk) not in seen:
                seen.add(_passage_key(chunk))
                merged.append(chunk)
    return merged


def _combos_to_draft(
    course_id: str,
    concept_names: Iterable[str],
    names: dict[str, str],
    parents: dict[str, set[str]],
    chunks: list[dict],
) -> tuple[list[tuple[str, list[str], list[dict]]], int, int]:
    """The document's combinations to draft as (key, component names, passages),
    with how many were skipped (already holding MULTI_CONCEPT_ITEMS_PER_COMBO
    items) and unmatched (some component no passage discusses)."""
    apexes = list(dict.fromkeys(k for k in (concept_key(n) for n in concept_names) if k))
    apexes = apexes[:CHECK_ITEM_MAX_CONCEPTS_PER_DOC]
    skipped = unmatched = 0
    todo: list[tuple[str, list[str], list[dict]]] = []
    for comps in combinations([a for a in apexes if a in names], parents):
        key = combo_key(comps)
        if count_items(course_id, key) >= MULTI_CONCEPT_ITEMS_PER_COMBO:
            skipped += 1
            continue
        comp_names = [names[k] for k in comps]
        ranked = _combo_passages(comp_names, chunks)
        if ranked is None:
            unmatched += 1
            continue
        todo.append((key, comp_names, ranked))
    return todo, skipped, unmatched


def _after_combo_unavailable(
    out: CheckItemsUnavailable,
    batch: list,
    queue: deque,
    ledger: _DraftFailures,
    *,
    user_id: str,
    document_id: str | None,
    course_id: str,
) -> int:
    """A combination call came back unavailable: report it, then split a
    multi-combination batch whose output never validated (0 counted) or count
    the batch unavailable (returned)."""
    _report_failure(user_id, document_id, course_id, out.reason)
    if out.reason in _CONCEPT_FAILURE_REASONS and len(batch) > 1:
        queue.extendleft(([t], True) for t in reversed(batch))
        return 0
    if len(batch) == 1 and out.reason in _CONCEPT_FAILURE_REASONS:
        ledger.failed(batch[0][0], _source_fingerprint(batch[0][2], combo=True))
    return len(batch)


def _combo_drafts_by_key(batch: list, out, labels: dict[str, str]) -> dict[str, list[CheckItemDraft]]:
    """A combination call's drafts by combination key; a draft naming no
    combination of the call, or off MULTI_CONCEPT_DIFFICULTY, is dropped (logged)."""
    by_label = {concept_key(label): key for label, key in labels.items()}
    drafts_by_key: dict[str, list[CheckItemDraft]] = {key: [] for key, _, _ in batch}
    for draft in out.items:
        key = by_label.get(concept_key(draft.concept))
        if key is None or draft.difficulty != MULTI_CONCEPT_DIFFICULTY:
            logger.warning(
                "multi-concept draft for %r at difficulty %r is not one of the call's "
                "combinations at %d; dropped",
                draft.concept,
                draft.difficulty,
                MULTI_CONCEPT_DIFFICULTY,
            )
            continue
        drafts_by_key[key].append(draft)
    return drafts_by_key


def _settle_combos(batch: list, write, ledger: _DraftFailures) -> None:
    """Record each written combination's pass in the A41 ledger."""
    for key, _, ranked in batch:
        if key not in write.stored:
            continue
        fp = _source_fingerprint(ranked, combo=True)
        if write.stored[key].ids:
            ledger.succeeded(key, fp)
        elif not write.stored[key].unverified:
            ledger.failed(key, fp)


def generate_combos_for_document(
    *,
    user_id: str,
    course_id: str,
    concept_names: Iterable[str],
    chunks: list[dict],
    flex: bool,
    document_id: str | None = None,
) -> GenerationOutcome:
    """Spec §13 A141 (every upload's run): draft the
    multi-concept items of this document's concepts, after their own items.

    The apexes are the document's concepts (its first
    CHECK_ITEM_MAX_CONCEPTS_PER_DOC, extraction order) that have a direct
    prerequisite in the uploader's course graph; their combinations come from
    learning.multi_concept.combinations (pairs, then a triple; capped per apex
    and per document). A combination already holding
    MULTI_CONCEPT_ITEMS_PER_COMBO items is skipped before any call; one whose
    components the document's passages do not all discuss is unmatched; one at
    CHECK_ITEM_REDRAFT_MAX_FAILURES failed passes on an unchanged source is
    skipped (A41's ledger, keyed by the combination). The rest are drafted
    MULTI_CONCEPT_COMBOS_PER_CALL per call (agents/check_items_combo.py); a
    call whose output never validated is re-run one combination at a time,
    once, so a failure lands on the combination that caused it. Each call's
    drafts go through the same write as the concepts' own — repair and
    validation, the multi-concept alignment check (every component needed),
    the A124 blind solve and A23's source re-checks — and are stored under the
    combination's key with its apex and components. Inert when there is
    nothing to write from; a failed graph read drafts no
    combination (logged)."""
    if not chunks or not user_id:
        return _NOTHING
    try:
        names, parents = _uploader_graph(user_id, course_id)
    except Exception:  # noqa: BLE001 - A141 is optional: an unread graph means no multi-concept drafting
        logger.warning(
            "check items: course graph unread (course=%s); no multi-concept drafting",
            course_id,
            exc_info=True,
        )
        return _NOTHING
    todo, skipped, unmatched = _combos_to_draft(course_id, concept_names, names, parents, chunks)
    ledger = _DraftFailures(course_id, [key for key, _, _ in todo])
    stalled = {
        key for key, _, ranked in todo if ledger.stalled(key, _source_fingerprint(ranked, combo=True))
    }
    skipped += len(stalled)
    todo = [t for t in todo if t[0] not in stalled]
    deps = SaplingDeps(
        user_id=user_id,
        course_id=course_id,
        supabase=None,
        request_id=current_request_id() or f"{_FEATURE}:{document_id or course_id}",
        feature=_FEATURE,
    )
    created = attempted = unavailable = 0
    gone: set[str] = set()
    queue: deque[tuple[list, bool]] = deque(
        (todo[start : start + MULTI_CONCEPT_COMBOS_PER_CALL], False)
        for start in range(0, len(todo), MULTI_CONCEPT_COMBOS_PER_CALL)
    )
    while queue:
        batch, split = queue.popleft()
        if gone:
            batch = [t for t in batch if all(c.get("doc_id") not in gone for c in t[2])]
            if not batch:
                continue
        labels = {multi_concept_label(comp_names): key for key, comp_names, _ in batch}
        sources = _call_sources(ranked for _, _, ranked in batch)
        out = run_agent_sync(draft_combo_items(list(labels), sources.passages, deps=deps, flex=flex))
        if not split:
            attempted += len(batch)
        if isinstance(out, CheckItemsUnavailable):
            unavailable += _after_combo_unavailable(
                out, batch, queue, ledger, user_id=user_id, document_id=document_id, course_id=course_id
            )
            continue
        write = _write_checked(
            _combo_drafts_by_key(batch, out, labels),
            sources,
            gone=gone,
            user_id=user_id,
            document_id=document_id,
            course_id=course_id,
            scope={},
            deps=deps,
            flex=flex,
            components={key: comp_names for key, comp_names, _ in batch},
        )
        if write.recheck_failed or write.verify_failed or write.key_check_failed:
            unavailable += len(batch)
            continue
        created += sum(len(w.ids) for w in write.stored.values())
        if write.withdrawn:
            continue
        _settle_combos(batch, write, ledger)
    outcome = GenerationOutcome(created, attempted, unavailable, skipped, unmatched)
    logger.info(
        "multi-concept items: course=%s document=%s items=%d attempted=%d unavailable=%d "
        "skipped=%d unmatched=%d",
        course_id,
        document_id,
        *outcome,
    )
    return outcome


@runs_as_service  # Z14: drafting is backend work on a course asset; its tables are service-only (A148)
def generate_for_document(
    document_id: str,
    *,
    user_id: str,
    course_id: str,
    concept_names: Iterable[str],
    flex: bool,
) -> GenerationOutcome:
    """The upload hook's generation: the document's source passages (A23 —
    shared course material only), then at most CHECK_ITEM_MAX_CONCEPTS_PER_DOC
    of its concepts. Usage is attributed to the uploader. A140's varied
    drafting, then A141's combinations after the concepts' own items.

    Runs as the service role (Z14): the upload's post-roll and the drafting
    pool carry the upload request's scope, and the run reads and writes the
    loop's service-only tables (check_items and its bookkeeping, A148), never
    as the uploading student.

    A128: it records how drafting ended on the document's row
    (`check_items_status`, `drafting_status_for`): `done`, `unavailable` (a
    model or check was unavailable for some concept: a later run drafts it),
    or `failed` (an exception escaped — re-raised). The upload hook set
    `pending` first (`mark_drafting`); `drafting_pending` reads it."""
    try:
        outcome = _generate_for_document(
            document_id,
            user_id=user_id,
            course_id=course_id,
            concept_names=concept_names,
            flex=flex,
        )
    except OwnershipUnavailable:
        # A172: whether the document is in its uploader's own typed course
        # could not be read. Never `done` (no later open would draft it), and
        # no shared fallback: back to "never drafted", so the next course
        # open claims it again.
        logger.warning("check items: ownership unread for document %s; left undrafted", document_id)
        forget_drafting(document_id)
        return _NOTHING
    except BaseException:
        mark_drafting(document_id, DRAFTING_FAILED, course_id=course_id)
        raise
    mark_drafting(document_id, drafting_status_for(outcome), course_id=course_id)
    return outcome


def _first_concepts(names: list[str], limit: int) -> list[str]:
    """The names of the first ``limit`` distinct concept keys, in order."""
    keys: list[str] = []
    out: list[str] = []
    for name in names:
        key = concept_key(name)
        if not key:
            continue
        if key not in keys:
            if len(keys) >= limit:
                continue
            keys.append(key)
        out.append(name)
    return out


def _generate_for_document(
    document_id: str,
    *,
    user_id: str,
    course_id: str,
    concept_names: Iterable[str],
    flex: bool,
) -> GenerationOutcome:
    rows = table("documents").select(
        # index_status: A128 — an unindexed source drafts `unsourced` items
        # unless its indexing was skipped by design (`source_chunks`)
        SOURCE_DOCUMENT_COLUMNS,
        filters={"id": f"eq.{document_id}", "deleted_at": "is.null"},
        limit=1,
    )
    if not rows:
        logger.warning("check items: document %s not found; nothing drafted", document_id)
        return _NOTHING
    kind, chunks = source_material(rows[0], course_id)
    if not chunks:
        return _NOTHING
    concept_names = list(concept_names)
    cap = CHECK_ITEM_MAX_CONCEPTS_PER_DOC
    if kind == SOURCE_OWNED:
        # A172: a course the student typed drafts fewer concepts per upload
        # (the student's own budget pays); the combinations' apexes too.
        cap = CHECK_ITEM_MAX_CONCEPTS_PER_OWNED_DOC
        concept_names = _first_concepts(concept_names, cap)
    outcome = generate_for_concepts(
        user_id=user_id,
        course_id=course_id,
        concept_names=concept_names,
        chunks=chunks,
        flex=flex,
        document_id=document_id,
        max_concepts=cap,
        varied=True,
    )
    # A141: then the document's multi-concept items, its concepts' own drafted
    combos = generate_combos_for_document(
        user_id=user_id,
        course_id=course_id,
        concept_names=concept_names,
        chunks=chunks,
        flex=flex,
        document_id=document_id,
    )
    return GenerationOutcome(*(a + b for a, b in zip(outcome, combos, strict=True)))


# ── per-document drafting status (A128) ────────────────────────────────────
#
# `documents.check_items_status` (migration 20261108091912_learning_document_
# drafting.sql) says where an upload's check-item drafting is: `pending` from
# the upload hook until a run ends, then `done`, `unavailable` or `failed`;
# NULL = never drafted (a pre-A128 row, or the loop off). `check_items_at` is
# when the status was set. The loop reads it for one thing: while a student's
# own upload in a course with no servable item is still being drafted, the
# probe and "Check me" say "preparing", not "no check items". Bookkeeping
# only: a write that fails (or meets a database the migration has not reached)
# logs a WARNING and never fails an upload or a drafting run; a read that
# fails answers "not pending" — the pre-A128 state.

DRAFTING_PENDING = "pending"
DRAFTING_DONE = "done"
DRAFTING_FAILED = "failed"
DRAFTING_UNAVAILABLE = "unavailable"
#: The CHECK of `documents.check_items_status` (its migration pins the same list).
DRAFTING_STATUSES = (DRAFTING_PENDING, DRAFTING_DONE, DRAFTING_FAILED, DRAFTING_UNAVAILABLE)


def drafting_status_for(outcome: GenerationOutcome) -> str:
    """How a finished run ends a document's drafting: `unavailable` when any
    concept it attempted could not be drafted for want of a model or check
    (the run did not finish its work — a later one drafts it), else `done` —
    items stored, every concept already full, or nothing to draft from."""
    return DRAFTING_UNAVAILABLE if outcome.unavailable else DRAFTING_DONE


def _stamp(at: datetime) -> str:
    """UTC with a `Z`: the value also travels in a PostgREST filter."""
    return at.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def mark_drafting(document_id: str, status: str, *, course_id: str | None = None) -> None:
    """Record `status` (one of DRAFTING_STATUSES) on the document's row, now.
    ``course_id``: the course the run drafted for — the write lands only
    while the document is still filed under one of its offerings, so a run
    that finishes after the document moved (which reset its mark for the new
    course) leaves that reset alone. Never raises on a failed write
    (bookkeeping, see above)."""
    if status not in DRAFTING_STATUSES:
        raise ValueError(f"not a drafting status: {status!r}")
    only_if: dict = {}
    if course_id:
        offerings = course_offering_ids(course_id)  # never raises; None: unknown
        if offerings:
            only_if["offering_id"] = "in.(" + ",".join(pg_quote_value(o) for o in offerings) + ")"
    _write_drafting(
        document_id,
        {"check_items_status": status, "check_items_at": _stamp(_utcnow())},
        only_if,
        repr(status),
    )


@runs_as_service  # Z66: check_items_status/_at are system columns the student's role may not UPDATE
def _write_drafting(document_id: str, data: dict, only_if: dict, what: str) -> None:
    """The one drafting-bookkeeping write (mark_drafting, clear_drafting):
    never raises. It runs as the service role: the upload's post-roll and the
    drafting pool carry the upload request's scope, and under
    `db_user_scope=enforce` the student's role holds no UPDATE on these two
    columns (main's step-2c grant lists the documents columns a student
    edits; the drafting status is the backend's)."""
    try:
        table("documents").update(
            data,
            filters={"id": f"eq.{document_id}", **only_if},
            prefer_return_minimal=True,
        )
    except Exception as exc:  # noqa: BLE001 - A128 drafting status is bookkeeping; a failed write never fails the upload
        # The class only, no traceback: bookkeeping, and before the migration
        # runs every upload meets it (a traceback per upload is noise).
        logger.warning(
            "check items: drafting status %s not recorded for document %s (%s)",
            what,
            document_id,
            type(exc).__name__,
        )


def drafting_pending(user_id: str, course_id: str | None) -> bool:
    """Whether one of the student's OWN live uploads in the course is still
    being drafted: `pending`, set within CHECK_ITEM_DRAFT_PENDING_TTL_S. The
    student's own, because the loop then says "from your upload" (and a
    classmate's upload is not theirs to hear about). One `limit=1` read; False
    on a read failure or when the course's offerings cannot be told."""
    if not course_id:
        return False
    try:
        offerings = course_offering_ids(course_id)
        if not offerings:
            return False
        cutoff = _stamp(_utcnow() - timedelta(seconds=CHECK_ITEM_DRAFT_PENDING_TTL_S))
        rows = table("documents").select(
            "id",
            filters={
                "user_id": f"eq.{user_id}",
                "offering_id": f"in.({','.join(pg_quote_value(o) for o in offerings)})",
                "check_items_status": f"eq.{DRAFTING_PENDING}",
                "check_items_at": f"gt.{cutoff}",
                "deleted_at": "is.null",
            },
            limit=1,
        )
    except Exception as exc:  # noqa: BLE001 - an unreadable drafting status means 'not preparing', never an error
        logger.warning(
            "check items: drafting status unreadable for course %s (%s); not preparing",
            course_id,
            type(exc).__name__,
        )
        return False
    return bool(rows)


def clear_drafting(document_id: str) -> None:
    """Take a `pending` mark back to NULL (never drafted): a drafting run that
    will not run after all (the uploader's generation budget, or a full
    drafting queue). The student is then no longer told "preparing", and a
    later enable claims the document again. Never raises (bookkeeping)."""
    _write_drafting(
        document_id,
        {"check_items_status": None, "check_items_at": None},
        {"check_items_status": f"eq.{DRAFTING_PENDING}"},
        "cleared",
    )


def forget_drafting(document_id: str) -> None:
    """Take any drafting mark back to NULL (never drafted): a document restored
    from the Trash, whose delete retired the items the mark speaks of. Draft on
    enable then claims it. A document never drafted is not written. Never
    raises (bookkeeping)."""
    _write_drafting(
        document_id,
        {"check_items_status": None, "check_items_at": None},
        {"check_items_status": "not.is.null"},
        "forgotten",
    )


def _ids(rows) -> list[str]:
    """The string ids of a PostgREST answer; [] for anything else."""
    if not isinstance(rows, list):
        return []
    return [r["id"] for r in rows if isinstance(r, dict) and isinstance(r.get("id"), str) and r["id"]]


def _undrafted_filter(cutoff: str) -> str:
    """Never drafted (NULL: uploaded with the loop off, or before A128), or a
    `pending` mark older than the TTL (its run died with a process or a
    deploy's dropped queue)."""
    return (
        f"(check_items_status.is.null,and(check_items_status.eq.{DRAFTING_PENDING},"
        f"check_items_at.lt.{cutoff}))"
    )


@runs_as_service  # spec §13 A148: check_items is a service-only course asset; reached from the legacy start route too
def claim_undrafted_documents(
    user_id: str,
    course_id: str,
    *,
    limit: int,
    may_draft: Callable[[], bool] = lambda: True,
    offerings: list[str] | None = None,
) -> list[str]:
    """Draft on enable (owner decision, PR #866 C3): mark `pending`, and return,
    up to `limit` of the student's own live course-material uploads in the
    course that no drafting run has covered — `_undrafted_filter` — newest
    first. A document some run already drafted items from is marked `done`
    instead (an upload drafted before A128 recorded nothing). The mark is a
    conditional write (only a row still undrafted moves), so two processes
    scanning together never claim one document twice, and it is what
    `drafting_pending` reads: the loop says "preparing" from here on.
    `may_draft` is asked once, only when there is something to claim (the
    caller's budget check), and False claims nothing. `offerings`: the
    course's offering ids when the caller already read them. Raises on a
    failed read or write (the caller schedules nothing then)."""
    offerings = course_offering_ids(course_id) if offerings is None else offerings
    if not offerings:
        return []
    cutoff = _stamp(_utcnow() - timedelta(seconds=CHECK_ITEM_DRAFT_PENDING_TTL_S))
    owned = {
        "user_id": f"eq.{user_id}",
        "offering_id": f"in.({','.join(pg_quote_value(o) for o in offerings)})",
        "deleted_at": "is.null",
        # only course material is ever drafted from (document_is_item_source)
        "shareability": f"eq.{COURSE_MATERIAL}",
        "or": _undrafted_filter(cutoff),
    }
    ids = _ids(table("documents").select("id", filters=owned, order="created_at.desc", limit=limit))
    if not ids:
        return []
    drafted = {
        d
        for r in table(_TABLE).select(
            "source_document_ids",
            # This course's items only: a document moved here from another
            # course still has that course's items, which say nothing here.
            filters={
                "course_id": f"eq.{course_id}",
                "source_document_ids": "ov.{" + ",".join(pg_quote_value(d) for d in ids) + "}",
            },
        )
        or []
        for d in (r.get("source_document_ids") or [])
    } & set(ids)
    now = _stamp(_utcnow())
    if drafted:
        table("documents").update(
            {"check_items_status": DRAFTING_DONE, "check_items_at": now},
            filters={**owned, "id": "in.(" + ",".join(pg_quote_value(d) for d in sorted(drafted)) + ")"},
            prefer_return_minimal=True,
        )
    todo = [d for d in ids if d not in drafted]
    if not todo or not may_draft():
        return []
    claimed = table("documents").update(
        {"check_items_status": DRAFTING_PENDING, "check_items_at": now},
        filters={
            **owned,
            "id": "in.(" + ",".join(pg_quote_value(d) for d in todo) + ")",
            "select": "id",  # the claimed rows come back as ids only
        },
    )
    return _ids(claimed)


# ── upload-time drafting pool ──────────────────────────────────────────────
#
# One upload's drafting is up to ceil(CHECK_ITEM_MAX_CONCEPTS_PER_DOC /
# CHECK_ITEM_CONCEPTS_PER_CALL) = 4 sequential generation runs plus at most
# CHECK_ITEM_MAX_CONCEPTS_PER_DOC x CHECK_ITEM_MC_TOPUP_CALLS = 10 one-concept
# mc_reason top-up runs (A37), all on this one thread, each up to
# FLEX_TIMEOUT_S (x (CHECK_ITEM_FLEX_RETRIES + 1) on a Gemini Flex slot): a
# thread held for minutes, hours at worst.
# On the event loop's default executor or Starlette's request threadpool a few
# concurrent uploads would starve every other threaded call in the process
# (the next upload's extraction and persist among them), so real-mode drafting
# runs HERE, CHECK_ITEM_DRAFT_WORKERS at a time; the rest wait in the queue.
# Z21: one uploader holds at most CHECK_ITEM_DRAFT_QUEUE_PER_USER places in it
# (queued or running), so a bulk upload never queues hours of drafting ahead
# of every classmate's; a document past that bound gets its `pending` mark
# taken back (`clear_drafting`), and draft on enable
# (services/check_item_drafting.py::draft_missing_for_course) claims it when its
# uploader next opens a loop session in the course.
# The workers are not daemons: concurrent.futures joins them at interpreter
# exit. So the app's shutdown hook (main.py's lifespan) calls
# `shutdown_draft_pool`, which drops every QUEUED drafting (owner decision A38,
# low-severity 4) instead of letting a deploy's SIGTERM wait for the whole
# queue; a run already in flight still finishes or dies with the platform's
# kill after its grace period. The dropped documents' marks are taken back in
# one write, so draft on enable re-drives them at once instead of after
# CHECK_ITEM_DRAFT_PENDING_TTL_S (a run killed in flight leaves its mark, which
# the same claim re-drives once the TTL has passed).

_draft_pool_instance: ThreadPoolExecutor | None = None
_draft_pool_lock = threading.Lock()
#: Z21: uploader -> their drafting runs queued or running on the pool.
_drafting_by_user: dict[str, int] = {}
#: a queued or running drafting future -> its document (the shutdown re-mark)
_drafting_docs: dict[Future, str] = {}
#: documents whose queued drafting a shutdown cancelled, not yet re-marked
_dropped_docs: list[str] = []


def _draft_pool() -> ThreadPoolExecutor:
    global _draft_pool_instance
    with _draft_pool_lock:
        if _draft_pool_instance is None:
            _draft_pool_instance = ThreadPoolExecutor(
                max_workers=CHECK_ITEM_DRAFT_WORKERS, thread_name_prefix="check-items"
            )
        return _draft_pool_instance


def _release_drafting(user_id: str, future: Future | None) -> None:
    with _draft_pool_lock:
        document_id = _drafting_docs.pop(future, None) if future is not None else None
        if document_id is not None and future is not None and future.cancelled():
            _dropped_docs.append(document_id)
        left = _drafting_by_user.get(user_id, 0) - 1
        if left > 0:
            _drafting_by_user[user_id] = left
        else:
            _drafting_by_user.pop(user_id, None)


def submit_drafting(
    user_id: str, document_id: str, fn: Callable, /, *args, **kwargs
) -> Future | None:
    """Queue one document's drafting (`fn(*args, **kwargs)`, in the caller's
    context) on the bounded pool, unless its uploader already holds
    CHECK_ITEM_DRAFT_QUEUE_PER_USER places there (Z21): then None, and the
    caller takes the document's `pending` mark back. Raises RuntimeError when
    the pool is shutting down with the app."""
    with _draft_pool_lock:
        if _drafting_by_user.get(user_id, 0) >= CHECK_ITEM_DRAFT_QUEUE_PER_USER:
            return None
        _drafting_by_user[user_id] = _drafting_by_user.get(user_id, 0) + 1
    try:
        future = _draft_pool().submit(contextvars.copy_context().run, fn, *args, **kwargs)
    except BaseException:
        _release_drafting(user_id, None)
        raise
    with _draft_pool_lock:
        _drafting_docs[future] = document_id
    future.add_done_callback(functools.partial(_release_drafting, user_id))
    return future


def clear_dropped_drafting() -> int:
    """Take back, in one write, the `pending` marks of the documents whose
    queued drafting a shutdown dropped (only a mark still `pending` moves).
    Returns how many it named. Never raises (bookkeeping)."""
    with _draft_pool_lock:
        dropped, _dropped_docs[:] = list(_dropped_docs), []
    if not dropped:
        return 0
    ids = ",".join(pg_quote_value(d) for d in sorted(set(dropped)))
    try:
        table("documents").update(
            {"check_items_status": None, "check_items_at": None},
            filters={"id": f"in.({ids})", "check_items_status": f"eq.{DRAFTING_PENDING}"},
            prefer_return_minimal=True,
        )
    except (httpx.HTTPError, RuntimeError, ValueError) as exc:  # the module's DB-failure set (:761)
        logger.warning(
            "check items: %d dropped drafting marks not taken back (%s); they re-drive after "
            "their TTL", len(dropped), type(exc).__name__,
        )
    return len(dropped)


def shutdown_draft_pool() -> None:
    """Drop the queued drafting and let the pool go without waiting (the app's
    shutdown hook), then take the dropped documents' marks back. Idempotent; a
    later upload builds a new pool."""
    global _draft_pool_instance
    with _draft_pool_lock:
        pool, _draft_pool_instance = _draft_pool_instance, None
    if pool is not None:
        pool.shutdown(wait=False, cancel_futures=True)
        logger.info("check items: drafting pool shut down; queued drafting dropped")
    clear_dropped_drafting()


def _generate_for_document_logged(document_id: str, **kwargs) -> None:
    try:
        generate_for_document(document_id, **kwargs)
    except Exception:
        logger.exception("check items for document %s failed", document_id)


def queue_generation_for_document(
    document_id: str,
    *,
    user_id: str,
    course_id: str,
    concept_names: Iterable[str],
) -> Future | None:
    """Queue the upload hook's drafting (background prefill, Flex) on this
    module's own bounded pool and return at once. The caller's context
    (request id) rides along; a failure is logged, never raised. None when the
    uploader is at CHECK_ITEM_DRAFT_QUEUE_PER_USER (Z21): nothing is queued
    and the document's mark is taken back, so draft on enable claims it."""
    future = submit_drafting(
        user_id,
        document_id,
        _generate_for_document_logged,
        document_id,
        user_id=user_id,
        course_id=course_id,
        concept_names=list(concept_names),
        flex=True,
    )
    if future is None:
        logger.info(
            "check items: uploader of document %s already has %d drafting runs queued; "
            "left for draft on enable", document_id, CHECK_ITEM_DRAFT_QUEUE_PER_USER,
        )
        clear_drafting(document_id)
    return future
