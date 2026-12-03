"""The slice of PostgREST's URL grammar the backend writes.

Pure string parsing: a ``select=`` string into columns and embedded resources,
an ``order=`` string into columns, and a filter dict's keys (plus the column
names inside an ``or=(…)`` logic tree). A fragment the AST could not resolve
arrives as :data:`DYN` and is skipped, never guessed at.
"""
from __future__ import annotations

import re

from .model import ColumnRef, Embed, Select

#: Stands for a non-literal fragment inside an otherwise literal string.
DYN = "{?}"

_OPERATORS = (
    "eq|neq|gt|gte|lt|lte|like|ilike|match|imatch|is|isdistinct|in|cs|cd|ov|sl|sr|nxr|nxl|adj|"
    "fts|plfts|phfts|wfts|not"
)
#: Query parameters that share the filter dict but are not columns.
RESERVED_PARAMS = frozenset({"select", "order", "limit", "offset", "on_conflict", "columns"})
_LOGIC = frozenset({"or", "and", "not.or", "not.and"})
_LOGIC_COLUMN = re.compile(
    r"(?:^|[(,])\s*(?:not\.)?([A-Za-z_]\w*(?:->>?\w+)?)\.(?:%s)\." % _OPERATORS
)
_AGGREGATE = re.compile(r"\.(sum|avg|min|max|count)$")
_JSON_PATH = re.compile(r"->>?")


def split_top(text: str, sep: str = ",") -> list[str]:
    """Split on ``sep`` outside parentheses and double quotes."""
    out, depth, cur, quoted = [], 0, "", False
    for ch in text:
        if ch == '"':
            quoted = not quoted
        if not quoted:
            if ch == "(":
                depth += 1
            elif ch == ")":
                depth -= 1
            elif ch == sep and depth == 0:
                out.append(cur)
                cur = ""
                continue
        cur += ch
    out.append(cur)
    return [x.strip() for x in out if x.strip()]


def _plain_column(raw: str) -> str | None:
    """``alias:col::cast`` / ``col->>key`` → ``col``; None for ``*`` and for the
    bare ``count`` aggregate (``messages(count)``)."""
    name = raw.split("::", 1)[0]
    if ":" in name:
        name = name.split(":", 1)[1]
    name = _JSON_PATH.split(name)[0].strip().strip('"')
    return None if name in ("*", "count", "") else name


def parse_select(text: str) -> Select:
    columns: list[str] = []
    embeds: list[Embed] = []
    dynamic = False
    for raw in split_top(text):
        if "(" not in raw:
            if DYN in raw:
                dynamic = True
                continue
            name = _plain_column(raw)
            if name is not None:
                columns.append(name)
            continue
        head, _, rest = raw.partition("(")
        inner = rest[: rest.rfind(")")] if ")" in rest else rest
        head = head.strip().removeprefix("...")
        alias = None
        if ":" in head and "::" not in head:
            alias, head = (part.strip() for part in head.split(":", 1))
        if DYN in head:
            dynamic = True
            continue
        if head == "count":          # count()
            continue
        if _AGGREGATE.search(head):  # amount.sum()
            columns.append(head.rsplit(".", 1)[0])
            continue
        relation, *modifiers = head.split("!")
        hints = [m for m in modifiers if m not in ("inner", "left")]
        embeds.append(Embed(
            relation=relation, alias=alias, hint=hints[0] if hints else None,
            select=parse_select(inner) if inner.strip() else Select(),
        ))
    return Select(tuple(columns), tuple(embeds), dynamic)


def parse_order(text: str) -> tuple[ColumnRef, ...]:
    """``created_at.desc.nullslast,messages(id).asc`` → the columns named."""
    out = []
    for raw in split_top(text):
        if DYN in raw.split(".")[0]:
            continue
        embedded = re.match(r"^(\w+)\((\w+)\)", raw)
        if embedded:
            out.append(ColumnRef(embedded.group(2), embedded.group(1)))
            continue
        out.append(ColumnRef(_JSON_PATH.split(raw.split(".")[0])[0].strip()))
    return tuple(out)


def parse_filter(key: str, values: list[str]) -> list[ColumnRef]:
    """The columns one filter-dict entry names. ``values`` are the literal
    strings the value may take; only a logic tree (``or=(a.eq.1,b.is.null)``)
    carries column names there."""
    if key in RESERVED_PARAMS or DYN in key:
        return []
    relation, _, last = key.rpartition(".")
    if key in _LOGIC or last in ("or", "and"):
        relation = "" if key in _LOGIC else relation.removesuffix(".not")
        names = {_JSON_PATH.split(m)[0] for v in values if DYN not in v
                 for m in _LOGIC_COLUMN.findall(v)}
        return [ColumnRef(n, relation or None) for n in sorted(names)]
    if relation and last in RESERVED_PARAMS:   # messages.order / messages.limit
        return []
    return [ColumnRef(_JSON_PATH.split(last)[0], relation or None)]


def is_logic_key(key: str) -> bool:
    return key in _LOGIC or key.rpartition(".")[2] in ("or", "and")


def parse_on_conflict(text: str) -> tuple[str, ...]:
    return tuple(c.strip() for c in text.split(",") if c.strip())
