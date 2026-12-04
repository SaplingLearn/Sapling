"""The data the two halves of the schema-drift check exchange.

``inventory`` (the AST pass) produces :class:`CallSite` rows and knows nothing
about a database. ``compare`` reads them beside a :class:`Catalog` (plain data,
loaded from Postgres by ``catalog.load_catalog`` or built by hand in a unit
test) and knows nothing about Python source. Everything here is a frozen
dataclass of strings and tuples, so a unit test can write either side out by
hand.
"""
from __future__ import annotations

from dataclasses import dataclass, field

# ── What the code says ───────────────────────────────────────────────────────


@dataclass(frozen=True)
class ColumnRef:
    """A column a filter or an order names. ``relation`` is set when the key is
    written against an embedded resource (``messages.role``, ``messages(id)``)."""

    column: str
    relation: str | None = None


@dataclass(frozen=True)
class Embed:
    """One embedded resource of a select: ``alias:relation!hint(…)``."""

    relation: str
    select: Select
    hint: str | None = None
    alias: str | None = None


@dataclass(frozen=True)
class Select:
    """One PostgREST ``select=`` string, parsed. ``dynamic`` means part of the
    string was not a literal (an f-string fragment the AST could not follow)."""

    columns: tuple[str, ...] = ()
    embeds: tuple[Embed, ...] = ()
    dynamic: bool = False


#: The aspects of a call the AST may fail to pin. A site that lists one is a
#: hole in the check and has to be pinned (``unresolved_baseline.json``).
ASPECTS = (
    "table",        # the table name is not a literal the AST can follow
    "select",       # the column list is dynamic, wholly or in part
    "filters",      # a filter key is computed
    "order",        # the order string is dynamic
    "payload",      # written keys are not all literal
    "on_conflict",  # the conflict target is dynamic
    "function",     # the rpc name is dynamic
    "args",         # rpc argument names are not all literal
    "splat",        # the call passes *args / **kwargs
)


@dataclass(frozen=True)
class CallSite:
    """One database call, as far as the source pins it down.

    ``verb`` is canonical: ``select`` (also ``select_with_count``, ``page_all``
    and the async twins), ``insert``, ``update``, ``upsert``, ``delete``,
    ``rpc``, or ``handle`` for a bare ``table(<dynamic>)``. ``call`` keeps the
    name as written. A generic helper that takes the table as a parameter
    yields one site per caller, with ``via`` naming the caller's file:line.
    """

    file: str
    line: int
    symbol: str
    verb: str
    call: str = ""
    table: str | None = None
    #: Alternatives: a select string chosen at run time yields one per choice.
    selects: tuple[Select, ...] = ()
    filters: tuple[ColumnRef, ...] = ()
    order: tuple[ColumnRef, ...] = ()
    payload: tuple[str, ...] = ()
    #: True only when every written key is known, so an absent one is absent.
    payload_complete: bool = False
    #: Alternatives, each the column list of one ``on_conflict=`` value.
    on_conflict: tuple[tuple[str, ...], ...] | None = None
    function: str | None = None
    args: tuple[str, ...] = ()
    args_complete: bool = False
    via: str | None = None
    unresolved: tuple[str, ...] = ()

    @property
    def where(self) -> str:
        return f"{self.file}:{self.line}"


# ── What the database has ────────────────────────────────────────────────────


@dataclass(frozen=True)
class Column:
    name: str
    nullable: bool = True
    #: A default, an identity or a generated expression: an insert may omit it.
    has_default: bool = False


@dataclass(frozen=True)
class UniqueIndex:
    """A unique index or constraint. ``columns`` is empty for one over an
    expression; ``partial`` is set when it has a WHERE clause. PostgREST's
    ``on_conflict=a,b`` sends ``ON CONFLICT (a, b)`` with no predicate, which
    Postgres matches only to a non-partial index on exactly those columns."""

    name: str
    columns: tuple[str, ...]
    partial: bool = False


@dataclass(frozen=True)
class ForeignKey:
    name: str
    table: str
    columns: tuple[str, ...]
    ref_table: str
    ref_columns: tuple[str, ...] = ()


@dataclass(frozen=True)
class Function:
    """One overload. ``args`` are its input argument names in order;
    ``required`` are the ones with no default."""

    name: str
    args: tuple[str, ...] = ()
    required: tuple[str, ...] = ()


@dataclass
class Catalog:
    """The exposed schema. ``tables`` covers views too: PostgREST serves both."""

    tables: dict[str, dict[str, Column]] = field(default_factory=dict)
    #: Names in ``tables`` that are views. PostgREST infers a view's
    #: relationships from its definition, which this check does not model, so
    #: an embed that touches one is not judged.
    views: frozenset[str] = frozenset()
    unique_indexes: dict[str, list[UniqueIndex]] = field(default_factory=dict)
    foreign_keys: list[ForeignKey] = field(default_factory=list)
    functions: dict[str, list[Function]] = field(default_factory=dict)


# ── What the check reports ───────────────────────────────────────────────────

KINDS = (
    "unknown_table",
    "unknown_column",
    "unresolvable_embed",
    "unknown_function",
    "argument_mismatch",
    "on_conflict_no_unique_index",
    "insert_missing_not_null",
    "stale_allowlist",
)

_FIX_NAME = "add a migration, or fix the name"


@dataclass(frozen=True)
class Finding:
    kind: str
    file: str
    line: int
    symbol: str
    #: ``table.column``, ``table``, ``table->relation`` or ``function(arg)``.
    subject: str
    problem: str
    fix: str = _FIX_NAME
    via: str | None = None

    def render(self) -> str:
        # A registry entry or an allowlist entry has no line: name it instead.
        where = f"{self.file}:{self.line}" if self.line else f"{self.file} ({self.symbol})"
        via = f" [reached from {self.via}]" if self.via else ""
        return f"{where} {self.subject} — {self.problem}{via} — {self.fix}"


@dataclass(frozen=True)
class Allow:
    """One reviewed false positive. ``site`` is ``file::symbol``, ``subject`` a
    ``table.column``-style pattern (``fnmatch``); give at least one. An entry
    that matches no finding fails the check, so the list cannot rot."""

    kind: str
    reason: str
    site: str | None = None
    subject: str | None = None
