"""Audit 12-03, phase 1 (PostgREST filter sweep): AUD-P1-01.

`docs/security/audit-1203/phase-1-postgrest-filters.md` has the sweep. The one
finding is LOW and LATENT: 65 request/worker-path call sites build
``in.(…)`` with a bare ``','.join(ids)``. Every one of them is fed ids the
server minted and read back from the database today, so none is reachable
with attacker input. They are safe by convention only: ids are ``TEXT``
columns (not ``uuid``), ``models.Id`` is a length-capped ``str`` with no
character set, the queries run as the service role (``db_user_scope`` is off
by default, so RLS does not back them up), and PostgREST parses the DECODED
value, so a comma splits the list and a paren closes it whatever httpx
percent-encodes.

Each test hands one representative site an id that carries PostgREST's own
list grammar and asserts the SAFE behaviour: the id reaches the wire as ONE
value. They are ``xfail(strict=True)``: red today, and a strict failure the
moment the site is routed through a quoting in-list builder, which is the
signal to delete the mark.

The four sites, and why these four:

* ``services/notes_service.py`` ``list_linked_concepts`` and
  ``services/academics.py`` ``school_peer_user_ids``: the two the audit brief
  asked about by line number.
* ``services/quiz/signals.py`` ``_flashcards``: the only bare in-list INSIDE a
  logic tree (``or=(…)``), where a paren reshapes the tree instead of only
  splitting a list.
* ``services/profiles.py`` ``get_display_names``: a service-role cross-user
  read whose in-list is its ONLY predicate, the worst case for a split.
"""
from __future__ import annotations

import asyncio
from unittest.mock import patch

import pytest

from db.connection import pg_quote_value

#: An id that is one value to Postgres and three things to PostgREST's list
#: grammar: a comma (splits the list), a paren (closes it), a quote.
HOSTILE = 'n1,n2),user_id.neq.("x'

_REASON = (
    "AUD-P1-01: in.() built with a bare ','.join(ids); a comma or paren in "
    "an id splits or closes the list (latent: ids are server-minted today)"
)


def _in_list_elements(value: str) -> list[str] | None:
    """The elements PostgREST reads out of a top-level ``in.(…)`` value, or
    None when it would refuse the value (unbalanced, trailing text).

    PostgREST's rule: an element is either double-quoted (``\\"`` and ``\\\\``
    escaped) or bare, and a bare one ends at the first ``,`` or ``)``.
    """
    if not value.startswith("in.("):
        return None
    rest = value[4:]
    out: list[str] = []
    i = 0
    while True:
        if i < len(rest) and rest[i] == '"':
            i += 1
            buf: list[str] = []
            while i < len(rest) and rest[i] != '"':
                if rest[i] == "\\" and i + 1 < len(rest):
                    i += 1
                buf.append(rest[i])
                i += 1
            if i >= len(rest):
                return None  # unterminated quote
            i += 1
            out.append("".join(buf))
        else:
            start = i
            while i < len(rest) and rest[i] not in ",)":
                i += 1
            out.append(rest[start:i])
        if i >= len(rest):
            return None  # never closed
        if rest[i] == ",":
            i += 1
            continue
        # rest[i] == ")": the list is closed; anything after it is a parse error.
        return out if i == len(rest) - 1 else None


class _Capture:
    """A fake ``table()``: answers each table from ``rows`` and records the
    filters of every read, keyed by table name."""

    def __init__(self, rows: dict[str, list[dict]] | None = None):
        self.rows = rows or {}
        self.seen: dict[str, list[dict]] = {}

    def __call__(self, name: str):
        outer = self

        class _Table:
            def select(self, columns="*", filters=None, **kw):
                outer.seen.setdefault(name, []).append(dict(filters or {}))
                return list(outer.rows.get(name, []))

            def select_with_count(self, columns="*", filters=None, **kw):
                rows = self.select(columns, filters=filters, **kw)
                return rows, len(rows)

        return _Table()


def test_the_parser_reads_the_grammar_the_way_postgrest_does():
    """The helper the xfail tests lean on, pinned so a wrong helper cannot be
    why they fail: quoted is one value, bare splits, a stray paren is refused."""
    assert _in_list_elements(f"in.({pg_quote_value(HOSTILE)})") == [HOSTILE]
    assert _in_list_elements("in.(a,b)") == ["a", "b"]
    assert _in_list_elements('in.("a,b",c)') == ["a,b", "c"]
    assert _in_list_elements("in.(a),b)") is None
    assert _in_list_elements(f"in.({HOSTILE})") is None


@pytest.mark.xfail(strict=True, reason=_REASON)
def test_note_linked_concepts_send_each_node_id_as_one_value():
    """services/notes_service.py:348. The ids are `note_concepts.concept_node_id`
    rows (a foreign key to server-minted `graph_nodes.id`); the read must not
    depend on that to keep its list in one piece."""
    from services.notes_service import list_linked_concepts

    fake = _Capture({"note_concepts": [{"concept_node_id": HOSTILE}]})
    with patch("services.notes_service.table", fake):
        asyncio.run(list_linked_concepts("note-1", "user_1"))

    sent = fake.seen["graph_nodes"][0]
    assert sent["user_id"] == "eq.user_1"
    assert _in_list_elements(sent["id"]) == [HOSTILE]


@pytest.mark.xfail(strict=True, reason=_REASON)
def test_school_peer_lookup_sends_each_course_and_school_id_as_one_value():
    """services/academics.py:562 and :576. A service-role read of OTHER
    students' enrollments (the school directory boundary): the course ids and
    school ids it chains through are read from the catalog, and each must
    reach the next query as one value."""
    from services import academics

    fake = _Capture({
        "course_offerings": [{"course_id": HOSTILE, "id": "off-1"}],
        "courses": [{"school_id": HOSTILE, "id": "course-1"}],
        "enrollments": [{"user_id": "user_2"}],
    })
    with patch.object(academics, "table", fake), \
         patch.object(academics, "user_enrollment_ids",
                      return_value=[{"id": "enr-1", "offering_id": "off-1"}]):
        academics.school_peer_user_ids("user_1")

    by_id, by_school = fake.seen["courses"][0], fake.seen["courses"][1]
    assert _in_list_elements(by_id["id"]) == [HOSTILE]
    assert _in_list_elements(by_school["school_id"]) == [HOSTILE]


@pytest.mark.xfail(strict=True, reason=_REASON)
def test_quiz_flashcard_scope_cannot_reshape_the_or_tree():
    """services/quiz/signals.py:448. The one bare in-list inside `or=(…)`: an
    offering id with a paren closes the in-list AND the tree, and what follows
    it is read as another OR-ed condition. The top-level `user_id=eq.` still
    ANDs, so even then the rows stay the caller's own; the tree must still
    hold the id as one quoted value."""
    from services.quiz.signals import CourseScope, _flashcards

    fake = _Capture()
    with patch("services.quiz.signals.table", fake):
        _flashcards("user_1", CourseScope(offering_ids=[HOSTILE], course_name=None))

    sent = fake.seen["flashcards"][0]
    assert sent["user_id"] == "eq.user_1"
    assert sent["or"] == f"(offering_id.in.({pg_quote_value(HOSTILE)}))"


@pytest.mark.xfail(strict=True, reason=_REASON)
def test_display_name_lookup_sends_each_user_id_as_one_value():
    """services/profiles.py:38. Service role, and the in-list is the ONLY
    predicate: a split id asks for the decrypted names of the users its
    fragments name. Callers pass ids read from the database today."""
    from services import profiles

    fake = _Capture()
    with patch.object(profiles, "table", fake):
        profiles.get_display_names([HOSTILE])

    assert _in_list_elements(fake.seen["user_profiles"][0]["user_id"]) == [HOSTILE]
