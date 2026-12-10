"""The catalog half of the schema-drift check.

``compare(call_sites, catalog, allowlist)`` reads call sites (see
``inventory``) beside a :class:`Catalog` and returns what the database would
refuse at run time. It never reads source and never opens a connection.

What each kind means on the wire:

* ``unknown_table``: PostgREST 404 / PGRST205.
* ``unknown_column``: 400 / 42703 (or PGRST204 for a written key).
* ``unresolvable_embed``: PGRST200 (no relationship) or PGRST201 (more than
  one and no ``!hint``).
* ``unknown_function`` / ``argument_mismatch``: PGRST202. PostgREST picks an
  overload by the SET of argument names, so one wrong name is a 404.
* ``on_conflict_no_unique_index``: 42P10. ``on_conflict=a,b`` becomes
  ``ON CONFLICT (a, b)`` with no predicate, which only a non-partial unique
  index on exactly those columns satisfies.
* ``insert_missing_not_null``: 23502. Reported only where every written key
  is known, so a key that is absent is truly absent.
* ``stale_allowlist``: an allowlist entry that excuses nothing any more.
"""
from __future__ import annotations

import fnmatch
from collections.abc import Iterable

from .model import Allow, CallSite, Catalog, Embed, Finding, KINDS, Select

_FIX_EMBED = ("add the foreign key in a migration, name the relationship with !hint, "
              "or fix the embed")
_ALLOWLIST_FILE = "tests/schema_drift/allowlist.py"


class _Checker:
    def __init__(self, catalog: Catalog):
        self.cat = catalog
        self.out: dict[Finding, None] = {}

    def hit(self, site: CallSite, kind: str, subject: str, problem: str, fix: str | None = None):
        kwargs = {"fix": fix} if fix else {}
        self.out.setdefault(Finding(kind=kind, file=site.file, line=site.line, symbol=site.symbol,
                                    subject=subject, problem=problem, via=site.via, **kwargs))

    # ---- tables

    def site(self, site: CallSite) -> None:
        if site.verb == "rpc":
            self.rpc(site)
            return
        table = site.table
        if table is None:
            return
        if table not in self.cat.tables:
            self.hit(site, "unknown_table", table,
                     f"{site.call or site.verb} names table `{table}`, which the schema does not have")
            return
        for select in site.selects:
            self.select(site, table, select, f"{site.verb} reads")
        self.filters(site, table)
        self.order(site, table)
        for key in site.payload:
            self.column(site, table, key, f"{site.verb} writes")
        self.not_null(site, table)
        self.on_conflict(site, table)

    def column(self, site, table, column, doing) -> None:
        if column not in self.cat.tables[table]:
            self.hit(site, "unknown_column", f"{table}.{column}",
                     f"{doing} column `{column}`, which `{table}` does not have")

    # ---- selects and embeds

    def select(self, site, table, select: Select, doing) -> None:
        for column in select.columns:
            self.column(site, table, column, doing)
        for embed in select.embeds:
            target = self.embed_target(site, table, embed)
            if target is not None:
                self.select(site, target, embed.select, f"{doing} (embedded in `{table}`)")

    def embed_target(self, site, table, embed: Embed) -> str | None:
        """The table an embed resolves to, or None after reporting why not
        (or silently, where a view makes it unknowable)."""
        cat, rel = self.cat, embed.relation
        subject = f"{table}->{rel}" + (f"!{embed.hint}" if embed.hint else "")
        if table in cat.views:
            return rel if rel in cat.tables else None
        if rel not in cat.tables:
            # `fk_constraint_name(*)` or the referencing column `author_id(*)`.
            for fk in cat.foreign_keys:
                if fk.name == rel and table in (fk.table, fk.ref_table):
                    return fk.ref_table if fk.table == table else fk.table
                if fk.table == table and fk.columns == (rel,):
                    return fk.ref_table
            self.hit(site, "unresolvable_embed", subject,
                     f"select embeds `{rel}`, which is no table, foreign key or "
                     f"referencing column of `{table}`", _FIX_EMBED)
            return None
        if rel in cat.views:
            return rel
        direct = [fk for fk in cat.foreign_keys
                  if (fk.table, fk.ref_table) in ((table, rel), (rel, table))]
        if embed.hint:
            hinted = [fk for fk in direct
                      if embed.hint == fk.name or embed.hint in fk.columns]
            if not hinted and not self._junction(table, rel, embed.hint):
                self.hit(site, "unresolvable_embed", subject,
                         f"hint `!{embed.hint}` is no foreign key (name or column) between "
                         f"`{table}` and `{rel}`", _FIX_EMBED)
                return None
            return rel
        if len(direct) > 1:
            names = ", ".join(sorted(fk.name for fk in direct))
            self.hit(site, "unresolvable_embed", subject,
                     f"{len(direct)} foreign keys join `{table}` and `{rel}` ({names}) and the "
                     "embed names none (PGRST201)", _FIX_EMBED)
            return None
        if not direct and not self._junction(table, rel, None):
            self.hit(site, "unresolvable_embed", subject,
                     f"no foreign key joins `{table}` and `{rel}` (PGRST200)", _FIX_EMBED)
            return None
        return rel

    def _junction(self, a: str, b: str, hint: str | None) -> bool:
        """A many-to-many path: a table with a foreign key to each side."""
        to_a = {fk.table for fk in self.cat.foreign_keys if fk.ref_table == a}
        to_b = {fk.table for fk in self.cat.foreign_keys if fk.ref_table == b}
        through = (to_a & to_b) - {a, b}
        return bool(through) if hint is None else hint in through

    def _embedded(self, site, table, relation: str) -> tuple[str | None, bool]:
        """(target table, found) for a filter/order key written against an
        embedded resource: ``messages.role`` → the `messages` embed."""
        found_any = False
        target = None
        for select in site.selects:
            current, tbl = select, table
            for part in relation.split("."):
                match = next((e for e in current.embeds if part in (e.alias, e.relation)), None)
                if match is None:
                    tbl = None
                    break
                tbl = self._quiet_target(tbl, match)
                current = match.select
                if tbl is None:
                    break
            else:
                found_any = True
                target = tbl
            if match is not None and tbl is None:
                found_any = True       # embedded, but its target was already reported
        return target, found_any

    def _quiet_target(self, table, embed) -> str | None:
        probe = _Checker(self.cat)
        return probe.embed_target(_NOWHERE, table, embed) if table else None

    def _related(self, site, table, ref, what) -> str | None:
        """The table a ``relation.column`` key lands on; None when reported or
        unknowable."""
        target, found = self._embedded(site, table, ref.relation)
        if found:
            return target
        reads = site.verb == "select"
        if reads and "select" in site.unresolved:
            return None                # the select is dynamic: it may embed it
        if reads or ref.relation not in self.cat.tables:
            self.hit(site, "unresolvable_embed", f"{table}->{ref.relation}",
                     f"{what} `{ref.relation}.{ref.column}` names an embedded resource the "
                     "select does not embed", "embed the relation in the select, or fix the key")
            return None
        return ref.relation

    def filters(self, site, table) -> None:
        for ref in site.filters:
            target = table if ref.relation is None else self._related(site, table, ref, "filter")
            if target is not None:
                self.column(site, target, ref.column, "filter names")

    def order(self, site, table) -> None:
        for ref in site.order:
            target = table if ref.relation is None else self._related(site, table, ref, "order")
            if target is not None:
                self.column(site, target, ref.column, "order names")

    # ---- writes

    def not_null(self, site, table) -> None:
        if site.verb not in ("insert", "upsert") or not site.payload_complete or not site.payload:
            return
        for column in self.cat.tables[table].values():
            if not column.nullable and not column.has_default and column.name not in site.payload:
                self.hit(site, "insert_missing_not_null", f"{table}.{column.name}",
                         f"{site.verb} never writes `{column.name}`, which is NOT NULL with no "
                         "default (23502)",
                         "write the column, or add a migration giving it a default")

    def on_conflict(self, site, table) -> None:
        for target in site.on_conflict or ():
            missing = [c for c in target if c not in self.cat.tables[table]]
            for column in missing:
                self.column(site, table, column, "on_conflict names")
            if missing:
                continue
            wanted = sorted(target)
            matching = [ix for ix in self.cat.unique_indexes.get(table, [])
                        if ix.columns and sorted(ix.columns) == wanted]
            if any(not ix.partial for ix in matching):
                continue
            cols = ",".join(target)
            why = (f"only a PARTIAL unique index covers ({cols}): "
                   f"{', '.join(ix.name for ix in matching)}") if matching \
                else f"no unique index or constraint is on exactly ({cols})"
            self.hit(site, "on_conflict_no_unique_index", f"{table}.{cols}",
                     f"upsert on_conflict={cols}: {why} (42P10)",
                     f"add a migration creating a non-partial UNIQUE index on ({cols}), "
                     "or fix the on_conflict target")

    # ---- functions

    def rpc(self, site) -> None:
        name = site.function
        if name is None:
            return
        overloads = self.cat.functions.get(name)
        if not overloads:
            self.hit(site, "unknown_function", name,
                     f"rpc calls function `{name}`, which the schema does not have",
                     "add a migration creating the function, or fix the name")
            return
        problems = []
        for fn in overloads:
            unknown = [a for a in site.args if a not in fn.args]
            missing = [a for a in fn.required if a not in site.args] if site.args_complete else []
            if not unknown and not missing:
                return
            problems.append((len(unknown) + len(missing), fn, unknown, missing))
        _, fn, unknown, missing = min(problems, key=lambda p: p[0])
        signature = f"{name}({', '.join(fn.args)})"
        fix = "fix the argument name, or add a migration changing the function's signature"
        for arg in unknown:
            self.hit(site, "argument_mismatch", f"{name}({arg})",
                     f"rpc passes `{arg}`, which is no argument of {signature} (PGRST202)", fix)
        for arg in missing:
            self.hit(site, "argument_mismatch", f"{name}({arg})",
                     f"rpc never passes `{arg}`, which {signature} requires (PGRST202)", fix)


_NOWHERE = CallSite(file="", line=0, symbol="", verb="select")


def _allows(entry: Allow, finding: Finding) -> bool:
    if entry.kind != finding.kind:
        return False
    if entry.site is not None and entry.site != f"{finding.file}::{finding.symbol}":
        return False
    return entry.subject is None or fnmatch.fnmatchcase(finding.subject, entry.subject)


def validate_allowlist(allowlist: Iterable[Allow]) -> None:
    """An entry must say what it excuses, where, and why."""
    for entry in allowlist:
        if entry.kind not in KINDS or entry.kind == "stale_allowlist":
            raise ValueError(f"allowlist entry {entry!r}: unknown kind {entry.kind!r}")
        if entry.site is None and entry.subject is None:
            raise ValueError(f"allowlist entry {entry!r}: give a site (file::symbol) or a subject")
        if not entry.reason.strip():
            raise ValueError(f"allowlist entry {entry!r}: a one-line reason is required")


def compare(call_sites: Iterable[CallSite], catalog: Catalog,
            allowlist: Iterable[Allow] = ()) -> list[Finding]:
    """Every mismatch between the call sites and the catalog that the allowlist
    does not excuse, plus one ``stale_allowlist`` finding per unused entry."""
    allowlist = tuple(allowlist)
    validate_allowlist(allowlist)
    checker = _Checker(catalog)
    for site in call_sites:
        checker.site(site)
    used: set[Allow] = set()
    findings = []
    for finding in checker.out:
        excused = [entry for entry in allowlist if _allows(entry, finding)]
        used.update(excused)
        if not excused:
            findings.append(finding)
    for entry in allowlist:
        if entry not in used:
            where = entry.site or entry.subject or ""
            file, _, symbol = (entry.site or "").partition("::")
            findings.append(Finding(
                kind="stale_allowlist", file=file or _ALLOWLIST_FILE, line=0, symbol=symbol,
                subject=entry.subject or where,
                problem=f"allowlist entry ({entry.kind}, {where}) no longer matches any finding",
                fix=f"delete the entry from {_ALLOWLIST_FILE}"))
    return sorted(findings, key=lambda f: (f.file, f.line, f.kind, f.subject, f.via or ""))
