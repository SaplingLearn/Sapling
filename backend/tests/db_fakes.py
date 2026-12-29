"""The shared PostgREST fakes (#117, #927; docs/design/async-db-client.md §4.3).

The async seam:

* :func:`fake_table` -- a ``MagicMock(spec=SupabaseTable)`` whose ``a*`` twins
  delegate to their sync siblings, so existing setups
  (``m.select.return_value = [...]``) and assertions on ``.select`` keep
  working for a router converted to ``await table(...).aselect(...)``.
* :func:`with_async_twins` -- the same, for a test's existing ``factory(name)``
  that builds bare ``MagicMock`` handles (``patch("routes.x.table",
  side_effect=with_async_twins(factory))``).
* :func:`pg_unique_violation` -- the exception a write that loses a UNIQUE
  race really raises, in the shape ``db.connection.is_unique_violation``
  tests for.

The three pieces every hand-rolled fake re-invented (#927 item 3):

* :func:`match_filters` -- does a row satisfy a ``{col: "eq.x"}`` filter map?
* :class:`TableRegistry` -- a memoising ``table()`` factory, so "did the
  route touch ``messages.insert``?" is answerable.
* :class:`ScopeRecorder` -- records each call with whether ``db.scope``'s
  service scope was active, for the server-decided-write tests.

A module keeps its own fake where what it emulates is the thing under test:
``test_tutor_sessions_store.py`` stands in for three SQL functions,
``test_backfill_encryption.py`` for the paging contract of one script, and
``test_multi_semester.py`` for one embed. Those build on the helpers above
rather than replacing them.

The ``no_sync_db_on_loop`` fixture (tests/conftest.py) turns the runtime
``db.sync_on_loop`` warning into a raise; a converted router's test module
opts in, so a sync PostgREST call creeping back onto the loop fails CI.
"""
from __future__ import annotations

from datetime import date, datetime
from unittest.mock import AsyncMock, MagicMock

import httpx

from db import scope as db_scope
from db.connection import SupabaseTable


def pg_unique_violation(constraint: str = "x_key", *, url: str = "http://127.0.0.1:54321/rest/v1/x"):
    """The exception a losing UNIQUE insert actually raises.

    PostgREST answers 409 with SQLSTATE 23505 in the body, and
    ``db.connection.is_unique_violation`` is what callers test with — it looks
    at the status AND the body code, because a foreign-key violation is a 409
    too. A bare ``RuntimeError("23505")`` passes a bare ``except Exception``
    and nothing narrower, so a test that fakes a lost race with one proves
    only that the caller swallows everything.
    """
    request = httpx.Request("POST", url)
    response = httpx.Response(409, request=request, json={
        "code": "23505",
        "message": f'duplicate key value violates unique constraint "{constraint}"',
    })
    return httpx.HTTPStatusError("409", request=request, response=response)

#: (async twin, sync sibling) on the table handle.
TWINS = (
    ("aselect", "select"),
    ("aselect_with_count", "select_with_count"),
    ("ainsert", "insert"),
    ("aupdate", "update"),
    ("aupsert", "upsert"),
    ("adelete", "delete"),
)


def add_async_twins(mock):
    """Point each ``a*`` method of ``mock`` at its sync sibling. Returns it."""
    for twin, sync in TWINS:
        setattr(mock, twin, AsyncMock(
            side_effect=lambda *a, _s=sync, **k: getattr(mock, _s)(*a, **k)))
    return mock


def fake_table() -> MagicMock:
    return add_async_twins(MagicMock(spec=SupabaseTable))


def with_async_twins(factory):
    """Wrap a ``factory(name) -> MagicMock`` so every handle it returns also
    answers the ``a*`` twins (one wrapped handle per call, as before)."""
    def _wrapped(*args, **kwargs):
        return add_async_twins(factory(*args, **kwargs))
    return _wrapped


# ── PostgREST filter strings ──────────────────────────────────────────────────

_NO_VALUE = object()


def _cmp_key(value) -> tuple[str, object]:
    """`value` as (kind, comparable): a timestamp as a datetime, a number as
    a float, anything else as text.

    A PostgREST filter value arrives as a string while the row holds whatever
    the fake put there, and comparing the two as text is wrong in both
    directions: "9" > "10", and two ISO stamps written at different offsets
    sort by their text, not by their instant. So parse each side, and compare
    as text only when the two do not agree on what they are.
    """
    if isinstance(value, (datetime, date)):
        return "time", value
    if isinstance(value, bool):
        return "text", str(value)
    if isinstance(value, (int, float)):
        return "number", float(value)
    text = str(value)
    try:
        return "time", datetime.fromisoformat(text)
    except ValueError:
        pass
    try:
        return "number", float(text)
    except ValueError:
        return "text", text


def _compare(have, wanted, op: str) -> bool:
    (kind, left), (other, right) = _cmp_key(have), _cmp_key(wanted)
    if kind != other:  # one side parsed, the other did not: fall back to text
        left, right = str(have), str(wanted)
    try:
        return {
            "lt": left < right, "lte": left <= right,
            "gt": left > right, "gte": left >= right,
        }[op]
    except TypeError:  # a naive datetime beside an aware one, or a date
        left, right = str(have), str(wanted)
        return {
            "lt": left < right, "lte": left <= right,
            "gt": left > right, "gte": left >= right,
        }[op]


def _passes(have, cond: str) -> bool:
    """One ``"<op>.<value>"`` condition against one column value."""
    op, _, wanted = str(cond).partition(".")
    if op == "not":                      # PostgREST spells it `not.is.null`
        return not _passes(have, wanted)
    if isinstance(have, bool) and op in ("eq", "neq"):  # `eq.true` and `eq.True` alike
        return (str(have).lower() == wanted.lower()) is (op == "eq")
    if op == "eq":
        return have is not None and str(have) == wanted
    if op == "neq":
        return have is None or str(have) != wanted
    if op == "is":
        if wanted == "null":
            return have is None
        if wanted in ("true", "false"):
            return have is not None and bool(have) is (wanted == "true")
        raise NotImplementedError(f"the shared fake has no `is.{wanted}`")
    if op == "in":
        return have is not None and str(have) in _in_list(wanted)
    if op in ("lt", "lte", "gt", "gte"):
        return have is not None and _compare(have, wanted, op)
    raise NotImplementedError(f"{cond!r}: the shared fake has no {op!r}")


def _in_list(wanted: str) -> list[str]:
    """The operands of a PostgREST ``in.(…)`` list, unquoted.

    A naive ``strip("()").split(",")`` is wrong twice, and both ways make the
    fake answer with rows the database would have withheld — silently, since
    the filter still "applies". Every in-list the services build for a value
    that is not a bare id goes through `db.connection.pg_quote_value`
    (`_own_source_documents`, `_fetch_quiz_context_rows`,
    `_prune_dropped_concepts`, `_lookup_many`), so:

    * each operand arrives as ``"abc"``, quotes included, and ``abc`` is not
      ``"abc"`` — the list matched NOTHING and the tests over it were
      exercising the empty branch while reading as if they covered the hit;
    * a quoted operand may itself contain a comma (the reason for quoting),
      which splitting on every comma tears into two broken operands.

    So: split only on commas OUTSIDE quotes, then unquote and undo the
    backslash escaping `pg_quote_value` applies.
    """
    body = wanted.strip()
    if body.startswith("(") and body.endswith(")"):
        body = body[1:-1]
    out: list[str] = []
    buf: list[str] = []
    in_quotes = False
    was_quoted = False
    escaped = False

    def _flush() -> None:
        # Whitespace is significant inside quotes and incidental outside them.
        out.append("".join(buf) if was_quoted else "".join(buf).strip())

    for ch in body:
        if escaped:
            buf.append(ch)
            escaped = False
        elif ch == "\\" and in_quotes:
            escaped = True
        elif ch == '"':
            in_quotes = not in_quotes
            was_quoted = True
        elif ch == "," and not in_quotes:
            _flush()
            buf, was_quoted = [], False
        else:
            buf.append(ch)
    _flush()
    return out


def match_filters(row: dict, filters: dict | None) -> bool:
    """Does `row` satisfy a ``{column: "<op>.<value>"}`` PostgREST filter map?

    The operators the hermetic fakes actually hand us: ``eq``, ``neq``,
    ``is.null`` / ``is.true`` / ``is.false``, ``in.(a,b)``, the four range
    ops, and any of them under ``not.`` (``not.is.null``, as the services
    spell it). A column the row does not hold reads as NULL, exactly as the
    database would.

    An operator this does not know RAISES rather than quietly matching every
    row: a fake that ignores a filter it was given answers with rows the real
    database would have withheld, which is the one way a PostgREST fake makes
    a test pass for the wrong reason.
    """
    for column, cond in (filters or {}).items():
        have = row.get(column, _NO_VALUE)
        if not _passes(None if have is _NO_VALUE else have, cond):
            return False
    return True


# ── a memoising table() factory ───────────────────────────────────────────────


class TableRegistry:
    """One MagicMock handle per table name, remembered across calls.

    A route under test calls ``table("sessions")`` several times; a factory
    that built a fresh mock each time would make "did anything update
    sessions?" unanswerable. Subclasses script the handles in
    :meth:`build`; this holds the memo and the introspection.

    Patch it as the route's ``table`` (wrap it in :func:`with_async_twins`
    where the code under test awaits the ``a*`` verbs).
    """

    def __init__(self):
        self.mocks: dict[str, MagicMock] = {}

    def build(self, name: str) -> MagicMock:  # pragma: no cover - subclass hook
        raise NotImplementedError

    def __call__(self, name: str) -> MagicMock:
        if name not in self.mocks:
            self.mocks[name] = self.build(name)
        return self.mocks[name]

    def touched(self, name: str, method: str) -> bool:
        """Did anything call ``table(name).<method>``?

        False for a table never asked for at all, so an assertion reads the
        same whether the route skipped the verb or the table.
        """
        m = self.mocks.get(name)
        return bool(m and getattr(m, method).called)


# ── recording which scope a write ran in ──────────────────────────────────────


class ScopeRecorder:
    """Records every PostgREST call with whether `db.scope`'s service scope
    was active when it was made.

    Server-decided columns are writable only as the service role
    (CLAUDE.md "Server-decided data is written as the service role"), and a
    student's own reads must NOT be elevated. Both halves are invisible to a
    plain MagicMock: the scope is a context variable, not an argument, so it
    has to be read at call time. Subclasses build the handles (and the
    ``rpc`` fake, where the code under test has one) and answer rows;
    everything here is the ledger.
    """

    def __init__(self):
        self.calls: list[dict] = []

    def _note(self, **call) -> dict:
        call["service"] = db_scope.in_service_scope()
        self.calls.append(call)
        return call

    def of(self, op: str, table: str) -> list[dict]:
        return [c for c in self.calls if c["op"] == op and c["table"] == table]
