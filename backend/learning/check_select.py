"""Choosing a check item to pose (spec §3.5, §4; §13 A23, A112, A129, A140).

Passage ranking for drafting, `select_item`, lint tiers, and the pre-test and
post-test choices. Pure. Split out of learning/checks.py, which re-exports
every name here.
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping, Sequence
from typing import NamedTuple

from learning.check_holds import (
    is_servable,
    unsourced,
)
from learning.check_models import (
    _MIN_TOKEN_LEN,
    _STOPWORDS,
    _WORD,
    CheckItem,
    normalize,
)
from learning.check_validate import (
    _words,
)
from learning.params import (
    CHECK_ITEM_DIFFICULTIES,
    POSTTEST_ITEM_MATCHES,
    POSTTEST_RESERVE_FORMATS,
    POSTTEST_RESERVE_MIN_LEFT,
    POSTTEST_SKIP_REASONS,
    PRETEST_FORM_MATCHES,
    SURFACE_FAMILIARITY_UNKNOWN,
)

# ── passage ranking ────────────────────────────────────────────────────────


def _score(concept_name: str, text: str) -> int:
    name = normalize(concept_name)
    tokens = {t for t in _WORD.findall(name) if len(t) >= _MIN_TOKEN_LEN and t not in _STOPWORDS}
    words = set(_WORD.findall(normalize(text)))
    if tokens:
        return len(tokens & words)
    # A name with no content token of the floor length ("Pi", "UI", "This and
    # That") scores 1 when the whole name appears as a word sequence, so the
    # backfill's relevance floor never makes such a concept permanently
    # undraftable.
    phrase = _words(name)
    return int(bool(phrase) and f" {phrase} " in f" {_words(text)} ")


def rank_chunks_for_concept(
    concept_name: str, chunks, *, limit: int, min_score: int = 0
) -> list[dict]:
    """Deterministic passage ranking (no embeddings, no LLM — spec §12): the
    number of distinct casefolded name tokens (length >= _MIN_TOKEN_LEN, not a
    _STOPWORDS function word) that occur as words in the chunk, below
    `min_score` dropped, ordered by (score desc, chunk_index asc, id), the
    first `limit` returned."""
    scored = []
    for chunk in chunks:
        score = _score(concept_name, chunk.get("chunk_text") or "")
        if score < min_score:
            continue
        scored.append((-score, chunk.get("chunk_index") or 0, str(chunk.get("id") or ""), chunk))
    scored.sort(key=lambda row: row[:3])
    return [row[3] for row in scored[:limit]]


# ── selection ──────────────────────────────────────────────────────────────


def serve_quality(item) -> tuple[int, int, bool]:
    """How a serving picker ranks two items its own rule treats as equal
    (spec §13 A129): a confirmed key first (`_verify_rank`: an independent
    blind solve agreed, staff approved it or an audit found it correct, A124),
    then the item-flaw lint tier (`lint_rank`: linted clean, never linted,
    flagged — A113, A119, A128), then, between two flagged items, one with its
    sources before an `unsourced` one (A128). It is the post-test's order
    (`_quality_rank`, A126) without its hash tie-break, refined by A128's
    provenance, so no picker contradicts the post-test.

    Every picker compares it only AFTER its own rule's keys (the difficulty
    target, the strand, the channel, novelty, the reserve exclusions), so it
    only ever chooses among items that rule leaves equal, and a flagged item
    still serves when it is all the rule allows. It is no evidence weight: a
    flag is not a wrong key, and a held item is never servable at all."""
    return (_verify_rank(item), lint_rank(item), unsourced(item))


def select_item(
    items: Iterable[CheckItem],
    *,
    format: str,
    difficulty: int,
    exclude_hashes: Iterable[str] = (),
    familiarity: Mapping[str, int] | None = None,
) -> CheckItem | None:
    """A servable item (A34: it states a final answer; A124: not held) of exactly `format`
    whose hash is not excluded: the nearest to `difficulty` (exactly it first,
    then the nearest, lower first on ties), else None. Format is never
    substituted — each format is a different evidence channel (spec §3.1).
    At the chosen difficulty, the best by `serve_quality` (A129: a confirmed
    key, then clean, never-linted, flagged; A128: an item with its sources
    before an `unsourced` one), then the oldest (created_at, id). Difficulty
    stays first, because the band's target is a learning requirement and an
    item's quality is a preference among items that meet it.

    `familiarity` (spec §13 A140, the cue-familiarity dial; a student with
    varied_isomorphs on): question_hash → how familiar the item's surface is
    to the student on this concept (learning.surface.familiarity_by_hash).
    It ranks after serve_quality and before the age tie-break, so it chooses
    only among items the difficulty and quality keys leave equal; an item it
    does not list ranks as an unknown surface. None (the flag off): the key is
    exactly the one above."""
    excluded = set(exclude_hashes)
    candidates = [
        i
        for i in items
        if i.format == format and i.question_hash not in excluded and is_servable(i)
    ]
    if not candidates:
        return None
    if familiarity is None:
        return min(
            candidates,
            key=lambda i: (
                abs(i.difficulty - difficulty),
                i.difficulty,
                *serve_quality(i),
                i.created_at or "",
                i.id,
            ),
        )
    return min(
        candidates,
        key=lambda i: (
            abs(i.difficulty - difficulty),
            i.difficulty,
            *serve_quality(i),
            familiarity.get(i.question_hash, SURFACE_FAMILIARITY_UNKNOWN),
            i.created_at or "",
            i.id,
        ),
    )


def lint_rank(item) -> int:
    """How a post-test choice ranks an item by its item-flaw lint (§13 A113):
    0 linted clean, 1 never linted (lint_flags None), 2 flagged — any stored
    code, so an `unsourced` item (A128) goes after one with its sources."""
    flags = getattr(item, "lint_flags", None)
    if flags is None:
        return 1
    return 2 if flags else 0


def lint_tiers(items: Iterable[CheckItem]) -> list[list[CheckItem]]:
    """`items` split by lint_rank — clean, never linted, flagged — each in
    its given order (A113: the post-test tries them in that order)."""
    tiers: list[list[CheckItem]] = [[], [], []]
    for item in items:
        tiers[lint_rank(item)].append(item)
    return tiers


def _verify_rank(item) -> int:
    """0 when the key is confirmed (`canonical_verified`: an independent blind
    solve agreed, an admin approved it or an audit found it correct, A124), else 1."""
    return 0 if getattr(item, "canonical_verified", False) else 1


def _quality_rank(item) -> tuple:
    """How two items one rule allows compare (A126): a confirmed key first
    (A124 — a wrong key is no measurement at all), then the item-flaw lint
    (A113: clean, never linted, flagged), then the lowest question_hash."""
    return (_verify_rank(item), lint_rank(item), item.question_hash)


def _reserve_format_rank(fmt: str) -> int:
    return POSTTEST_RESERVE_FORMATS.index(fmt) if fmt in POSTTEST_RESERVE_FORMATS else len(
        POSTTEST_RESERVE_FORMATS
    )


def _parallel_rank(item, first) -> tuple:
    """How close `item` is to the first reserve's shape — the second reserve
    is its parallel form (A126): the same format and difficulty (a duplicate
    cell — the pool allows it only when it holds more than one item there), else
    the same difficulty in the next POSTTEST_RESERVE_FORMATS format, else the
    same format at the nearest difficulty (the lower on a tie), else the nearest
    difficulty in format order; then _quality_rank."""
    same_d, same_f = item.difficulty == first.difficulty, item.format == first.format
    level = 0 if same_d and same_f else 1 if same_d else 2 if same_f else 3
    return (
        level,
        abs(item.difficulty - first.difficulty),
        item.difficulty,
        _reserve_format_rank(item.format),
        *_quality_rank(item),
    )


def posttest_reserve_hashes(items: Iterable[CheckItem]) -> tuple[str, ...]:
    """The concept's protected post-test items (A23, A126), in window order: up
    to two question hashes, computed from the concept's bank at read time like
    every A23 reserve before them — no stored status, nothing to migrate.

    The FIRST is the A23 reserve: among servable (A34; never held, A124) items,
    the `free` ones at CHECK_ITEM_DIFFICULTIES[1], else every servable one —
    the best by _quality_rank (a confirmed key, then the lint tier, A113, then
    the lowest hash). The SECOND is its parallel form (_parallel_rank: the same
    cell when the pool has two items there, else the same difficulty in the
    next format of POSTTEST_RESERVE_FORMATS, …), taken only when at least
    POSTTEST_RESERVE_MIN_LEFT servable items remain beside both, so a small
    bank keeps its one reserve and its practice. Probe, in-session checks,
    review and the H4 siblings never serve either; the post-test does."""
    servable: dict[str, CheckItem] = {}
    for item in items:
        if is_servable(item):
            servable.setdefault(item.question_hash, item)
    pool = list(servable.values())
    mid = CHECK_ITEM_DIFFICULTIES[1]
    preferred = [i for i in pool if i.format == POSTTEST_RESERVE_FORMATS[0] and i.difficulty == mid]
    candidates = preferred or pool
    if not candidates:
        return ()
    first = min(candidates, key=_quality_rank)
    rest = [i for i in pool if i.question_hash != first.question_hash]
    if len(rest) - 1 < POSTTEST_RESERVE_MIN_LEFT:
        return (first.question_hash,)
    second = min(rest, key=lambda i: _parallel_rank(i, first))
    return (first.question_hash, second.question_hash)


def posttest_reserve_hash(items: Iterable[CheckItem]) -> str | None:
    """The FIRST post-test reserve (posttest_reserve_hashes), or None."""
    reserves = posttest_reserve_hashes(items)
    return reserves[0] if reserves else None


def posttest_reserves(items: Iterable[CheckItem]) -> frozenset[str]:
    """Every protected post-test item of the concept (posttest_reserve_hashes) —
    what probe, in-session checks, review and the H4 siblings exclude."""
    return frozenset(posttest_reserve_hashes(items))


# ── the outcome item a window poses (spec §13 A126) ─────────────────────────


_MATCH_RANK = {"exact": 0, "difficulty": 1, "format": 2, "none": 3, "no_pretest": 3}
assert set(_MATCH_RANK) == set(POSTTEST_ITEM_MATCHES)


def pretest_match(item, pretest) -> str:
    """How a post-test item compares with the student's pretest item (the
    concept's FIRST graded item, the A112 anchor): `exact` (same format and
    difficulty), `difficulty` (same difficulty only — the cognitive demand
    matched, the response format not), `format` (same format only), `none`, or
    `no_pretest` when there is no pretest item to compare with."""
    if pretest is None:
        return "no_pretest"
    same_d, same_f = item.difficulty == pretest.difficulty, item.format == pretest.format
    return "exact" if same_d and same_f else "difficulty" if same_d else "format" if same_f else "none"


def pretest_form(items: Sequence[CheckItem], excluded: Iterable[str] = ()) -> CheckItem | None:
    """The concept's matched pretest form (spec §13 A130, flag
    `probe_matched_pretest`): the item the probe asks FIRST on a concept the
    student has no graded evidence on, so that the answer — the concept's
    anchor, its A112 pretest — is parallel to the post-test reserves the
    delayed outcome will be measured on (A126).

    Among the servable items (A34, A124) that are neither a reserve
    (`posttest_reserve_hashes`, over the whole bank) nor in `excluded` (what
    the student must not be asked: seen, revealed, reported, asked, withdrawn):
    the best by its matches to the reserves (`pretest_match`), compared as
    their sorted ranks — so a form exact to one reserve and difficulty-matched
    to the other comes before one difficulty-matched to both — kept only when
    its best match is in PRETEST_FORM_MATCHES (the same format and difficulty,
    else the same difficulty; a format-only or no match is no parallel form);
    then A129's serve_quality; then the reserves' format order
    (POSTTEST_RESERVE_FORMATS: the strong channels first); then the lowest
    hash. None when the bank has no reserve or no parallel form is left: the
    probe then keeps its own first-item rule. Never a reserve: a reserve asked
    now would be no fresh outcome item later."""
    reserves = posttest_reserve_hashes(items)
    if not reserves:
        return None
    by_hash = {i.question_hash: i for i in items}
    protected = [by_hash[h] for h in reserves]
    skip = set(excluded) | set(reserves)
    acceptable = max(_MATCH_RANK[m] for m in PRETEST_FORM_MATCHES)
    best: tuple | None = None
    chosen: CheckItem | None = None
    for item in items:
        if item.question_hash in skip or not is_servable(item):
            continue
        matches = tuple(sorted(_MATCH_RANK[pretest_match(r, item)] for r in protected))
        if matches[0] > acceptable:
            continue
        key = (matches, *serve_quality(item), _reserve_format_rank(item.format), item.question_hash)
        if best is None or key < best:
            best, chosen = key, item
    return chosen


class PosttestChoice(NamedTuple):
    item: CheckItem
    match: str  # POSTTEST_ITEM_MATCHES: the item against the student's pretest item
    source: str  # POSTTEST_ITEM_SOURCES: a protected reserve, or a fallback


def choose_posttest_item(
    items: Sequence[CheckItem],
    excluded: Iterable[str],
    *,
    window_index: int,
    pretest: CheckItem | None = None,
) -> PosttestChoice | None:
    """The item window `window_index` (its index in POSTTEST_WINDOWS_DAYS)
    poses, and how it was chosen (A126). Never an item in `excluded` (seen,
    revealed or reported: A23, A113) and never an unservable one (A34, A124).

    1. A FRESH RESERVE (posttest_reserve_hashes) — protected from probe, check
       and review, so whether it is still fresh never depends on how the
       student did: the one that best matches the student's pretest item
       (pretest_match: exact, then difficulty, then format, then neither),
       then the window's own reserve (the first for the first window, the
       second for the second), then reserve order. Every window has one while
       both are fresh; the first window takes the better-matched one.
    2. Else a FALLBACK — a fresh unprotected item — by the same match, then a
       `free` item (A23's order), a confirmed key, the lint tier, the nearest
       CHECK_ITEM_DIFFICULTIES[1], the lower difficulty and the lowest hash.
       Its availability depends on what the student practised, which is why
       the pose records the source and the match: an analysis can restrict
       to reserve-sourced or matched outcomes.
    None when nothing fresh and servable is left."""
    excluded = set(excluded)
    fresh = [i for i in items if is_servable(i) and i.question_hash not in excluded]
    if not fresh:
        return None
    reserves = posttest_reserve_hashes(items)
    own = reserves[window_index] if 0 <= window_index < len(reserves) else None
    protected = [i for i in fresh if i.question_hash in reserves]
    mid = CHECK_ITEM_DIFFICULTIES[1]
    if protected:
        chosen = min(
            protected,
            key=lambda i: (
                _MATCH_RANK[pretest_match(i, pretest)],
                0 if i.question_hash == own else 1,
                reserves.index(i.question_hash),
            ),
        )
        return PosttestChoice(chosen, pretest_match(chosen, pretest), "reserve")
    chosen = min(
        fresh,
        key=lambda i: (
            _MATCH_RANK[pretest_match(i, pretest)],
            0 if i.format == "free" else 1,
            _verify_rank(i),
            lint_rank(i),
            abs(i.difficulty - mid),
            i.difficulty,
            i.question_hash,
        ),
    )
    return PosttestChoice(chosen, pretest_match(chosen, pretest), "fallback")


def posttest_skip_reason(items: Iterable[CheckItem], *, exposed: Iterable[str]) -> str:
    """Why a due window has nothing to pose (POSTTEST_SKIP_REASONS), given that
    choose_posttest_item found nothing fresh: `no_items` when the concept has
    no servable item at all; `exhausted` when every servable item is in
    `exposed` (seen or revealed, A23); else `reported` — what is left is only
    excluded because the student reported it (A113)."""
    exposed = set(exposed)
    servable = [i for i in items if is_servable(i)]
    if not servable:
        reason = "no_items"
    elif all(i.question_hash in exposed for i in servable):
        reason = "exhausted"
    else:
        reason = "reported"
    assert reason in POSTTEST_SKIP_REASONS
    return reason
