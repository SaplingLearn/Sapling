"""Reading and writing `chunk_profiles` (spec §3.5b, §16.1).

The one owner of the table: the job below writes it, the planner reads it,
and nothing else touches it.

Two things are worth stating about the posture:

**A profile is as private as its chunk.** It describes the student's own
material, so the row cascades from ``course_chunks`` and this module reads
chunks through the same visibility rules the retrieval does. A profile of a
withdrawn chunk would be a description of material its uploader revoked
(#629/#630).

**A missing profile is not an error.** A library-less course has none, an
unprofiled chunk has none, and the planner treats both as "no affordances",
which routes the concept to `general` rather than failing. That is why the
read returns what it found rather than raising on what it did not.
"""

from __future__ import annotations

import logging
from collections.abc import Iterable, Mapping, Sequence

from db.connection import table
from db.scope import runs_as_service
from services.quiz_v2 import diagram_templates
from services.quiz_v2.fit import RULES, Material

logger = logging.getLogger(__name__)

TABLE = "chunk_profiles"

#: The affordances whose chunks are source text a student can be asked to
#: read: what `passage` and `highlight` are built from (§16.2). Taken from the
#: fit rules rather than restated, so the words counted here are always the
#: words those two rules are about.
PROSE_KINDS: frozenset[str] = RULES["passage"].needs | RULES["highlight"].needs

#: One PostgREST read's worth of chunk ids. A deep session plans ~20
#: concepts × 8 chunks, so this covers a whole generation in one call while
#: staying far inside the URL length a filter list can take.
READ_BATCH = 200


@runs_as_service
def profiles_for(chunk_ids: Sequence[str]) -> dict[str, list[dict]]:
    """The stored affordances of each chunk that has any.

    A chunk with no row is simply absent from the result. The caller asks
    "what can this concept support" and an empty answer is a real answer —
    raising here would turn a library-less course into an error page.
    """
    found: dict[str, list[dict]] = {}
    wanted = [c for c in dict.fromkeys(chunk_ids) if c]
    for start in range(0, len(wanted), READ_BATCH):
        batch = wanted[start:start + READ_BATCH]
        try:
            ids = ",".join(batch)
            rows = table(TABLE).select(
                "chunk_id,affordances", filters={"chunk_id": f"in.({ids})"}
            ) or []
        except Exception:  # noqa: BLE001 - a better quiz, not a working one
            # The planner's fallback is `general`, which is a worse quiz but a
            # working one. An outage in a table that exists to make quizzes
            # better must not stop them being made.
            logger.warning("quiz_v2: chunk_profiles read failed", exc_info=True)
            continue
        for row in rows:
            affordances = row.get("affordances")
            if isinstance(affordances, list):
                found[str(row["chunk_id"])] = affordances
    return found


def affordances_of(profiles: Iterable[list[dict]]) -> frozenset[str]:
    """The affordance kinds across some chunks — what `fit.py` takes.

    A row whose `kind` is not a string is skipped rather than coerced: the
    column is plaintext JSON the planner trusts, and a `None` in the set
    would make every `kind in affordances` test behave oddly rather than
    loudly.
    """
    kinds: set[str] = set()
    for profile in profiles:
        for entry in profile or []:
            kind = entry.get("kind") if isinstance(entry, dict) else None
            if isinstance(kind, str) and kind:
                kinds.add(kind)
    return frozenset(kinds)


def affordances_for_concept(
    profiles: dict[str, list[dict]],
    node_id: str,
    *,
    section: str | None = None,
) -> frozenset[str]:
    """What this CONCEPT's material supports (spec §16.2's "material").

    Scoped to the concept, and to the focus section when the student chose
    one: a course whose other lectures are full of datasets does not make a
    `data` item about photosynthesis answerable.

    An affordance that names no concepts at all counts for every concept in
    the chunk. The profiler is told to name only concepts it is sure of, so
    an empty list means "I could not place this", not "this is about
    nothing" — and dropping it would throw away most of a profile on a course
    whose graph is still thin.
    """
    kinds: set[str] = set()
    for profile in profiles.values():
        for entry in profile or []:
            if not isinstance(entry, dict):
                continue
            kind = entry.get("kind")
            if not isinstance(kind, str) or not kind:
                continue
            concept_ids = entry.get("concept_ids")
            placed = concept_ids if isinstance(concept_ids, list) else []
            if placed and node_id not in placed:
                continue
            if section and entry.get("section") and entry["section"] != section:
                continue
            kinds.add(kind)
    return frozenset(kinds)


def material_for_concept(
    profiles: dict[str, list[dict]],
    texts: Mapping[str, str],
    node_id: str,
    name: str,
) -> Material:
    """What the planner may assume about one concept (spec §16.2, §6.3).

    `profiles` and `texts` are the chunks read for the session, by chunk id.
    Everything here is read off them and the concept's name; nothing is
    looked up, so a session's worth of concepts costs one read however many
    there are.

    Four of `Material`'s fields decide whether a type is refused outright,
    and each is filled from the narrowest thing that can honestly back it:

    - **quantitative_course** is about the COURSE, so one chunk with a
      quantity is enough, whichever concept it is about. A concept whose own
      chunks hold no numbers can still be asked a calculation in a course
      that plainly has them, and the item is labelled general.
    - **has_diagram** is a curated template for the name (§4.16 step 1), or
      named parts in this concept's material (step 2). Either way it is a
      diagram that can be TRIED, not one that exists: a template is a list
      of parts with no artwork, so both go to the drawing stage, which
      draws the diagram, checks it, and substitutes the type when the check
      fails. The template is why a concept with no material at all can
      still be planned a `label`: its part list stands in for the material
      the labels are checked against. Saying no here would mean a concept
      with real visual structure could never reach that stage.
    - **prose_words** counts only the chunks profiled as holding an argument
      or a process about this concept. A long page of definitions is not a
      passage, however many words it has.
    - **affordances** are this concept's, as `affordances_for_concept` scopes
      them.

    What is left at its default is unknown, not false. Nothing stored counts
    a concept's pairs, entities, members or stages, and `fit.py` reads zero
    as "not measured" for exactly that reason. `prose_course` stays off
    because nothing on a course says which discipline it belongs to; until
    something does, a passage needs real source text behind it.
    """
    affordances = affordances_for_concept(profiles, node_id)
    prose_words = sum(
        len((texts.get(chunk_id) or "").split())
        for chunk_id, profile in profiles.items()
        if affordances_for_concept({chunk_id: profile}, node_id) & PROSE_KINDS
    )
    return Material(
        affordances=affordances,
        prose_words=prose_words,
        has_diagram=(
            diagram_templates.match(name) is not None or "structure" in affordances
        ),
        quantitative_course="quantity" in affordances_of(profiles.values()),
    )


@runs_as_service
def save(chunk_id: str, affordances: list[dict], *, model: str | None = None) -> bool:
    """Store one chunk's profile, replacing any earlier one.

    Upsert rather than insert: a re-indexed document re-profiles its chunks,
    and the chunk id is the primary key. Returns whether it was written —
    this runs inside an indexing pass, and a failed profile must not fail the
    index that a student is waiting on.
    """
    try:
        table(TABLE).upsert(
            {
                "chunk_id": chunk_id,
                "affordances": affordances,
                "model": model,
            },
            on_conflict="chunk_id",
        )
        return True
    except Exception:  # noqa: BLE001 - never fail the index a student waits on
        logger.warning("quiz_v2: chunk_profile write failed for %s",
                       chunk_id, exc_info=True)
        return False


@runs_as_service
def unprofiled(chunk_ids: Sequence[str]) -> list[str]:
    """Which of these chunks have no profile yet — the backfill's work list."""
    have = set(profiles_for(chunk_ids))
    return [c for c in dict.fromkeys(chunk_ids) if c and c not in have]


__all__ = [
    "PROSE_KINDS",
    "READ_BATCH",
    "TABLE",
    "affordances_for_concept",
    "affordances_of",
    "material_for_concept",
    "profiles_for",
    "save",
    "unprofiled",
]
