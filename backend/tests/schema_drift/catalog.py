"""Read the live schema into the plain-data :class:`Catalog` ``compare`` takes.

There is no committed snapshot on purpose: every migration PR would have to
regenerate it and concurrent branches would conflict on it. The catalog is read
from whichever Postgres the migrations were just applied to (the integration
lane's, or ``python -m tests.schema_drift --db-url …``). Read-only: four
SELECTs against ``pg_catalog``.
"""
from __future__ import annotations

from .model import Catalog, Column, ForeignKey, Function, UniqueIndex

_COLUMNS = """
select c.relname as table_name, c.relkind::text in ('v', 'm') as is_view,
       a.attname as column_name, a.attnotnull as not_null,
       (a.atthasdef or a.attidentity <> '' or a.attgenerated <> '') as has_default
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  left join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
 where n.nspname = %(schema)s and c.relkind in ('r', 'p', 'v', 'm', 'f')
 order by c.relname, a.attnum
"""

# Key columns only (INCLUDE columns are not part of the conflict target); an
# expression key comes back as NULL. A deferrable constraint cannot arbitrate
# ON CONFLICT, and an invalid index arbitrates nothing, so neither is listed.
_UNIQUE_INDEXES = """
select t.relname as table_name, i.relname as index_name, ix.indpred is not null as partial,
       (select array_agg(a.attname order by k.ord)
          from unnest(ix.indkey::int[]) with ordinality k(attnum, ord)
          left join pg_attribute a on a.attrelid = ix.indrelid and a.attnum = k.attnum
         where k.ord <= ix.indnkeyatts) as columns
  from pg_index ix
  join pg_class i on i.oid = ix.indexrelid
  join pg_class t on t.oid = ix.indrelid
  join pg_namespace n on n.oid = t.relnamespace
 where n.nspname = %(schema)s and ix.indisunique and ix.indisvalid and ix.indimmediate
 order by t.relname, i.relname
"""

_FOREIGN_KEYS = """
select con.conname as name, c.relname as table_name, f.relname as ref_table,
       (select array_agg(a.attname order by k.ord)
          from unnest(con.conkey) with ordinality k(attnum, ord)
          join pg_attribute a on a.attrelid = con.conrelid and a.attnum = k.attnum) as columns,
       (select array_agg(a.attname order by k.ord)
          from unnest(con.confkey) with ordinality k(attnum, ord)
          join pg_attribute a on a.attrelid = con.confrelid and a.attnum = k.attnum) as ref_columns
  from pg_constraint con
  join pg_class c on c.oid = con.conrelid
  join pg_class f on f.oid = con.confrelid
  join pg_namespace n on n.oid = c.relnamespace
  join pg_namespace fn on fn.oid = f.relnamespace
 where con.contype = 'f' and n.nspname = %(schema)s and fn.nspname = %(schema)s
 order by con.conname
"""

# Trigger functions are left out: PostgREST cannot call one, so an rpc that
# names one is a finding. Argument modes: i = in, b = inout, v = variadic.
_FUNCTIONS = """
select p.proname as name, coalesce(p.proargnames, '{}') as arg_names,
       p.proargmodes::text[] as arg_modes, p.pronargs as n_inputs, p.pronargdefaults as n_defaults
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = %(schema)s and p.prokind = 'f' and p.prorettype <> 'trigger'::regtype
 order by p.proname, p.oid
"""


def _rows(conn, sql: str, schema: str) -> list[dict]:
    from psycopg.rows import dict_row

    with conn.cursor(row_factory=dict_row) as cur:
        cur.execute(sql, {"schema": schema})
        return cur.fetchall()


def function_from_row(name: str, arg_names: list[str], arg_modes: list[str] | None,
                      n_inputs: int, n_defaults: int) -> Function:
    """A ``pg_proc`` row as a :class:`Function`: the input argument names, and
    the leading ones that carry no default."""
    modes = arg_modes or ["i"] * n_inputs
    names = list(arg_names) + [""] * (len(modes) - len(arg_names))
    inputs = tuple(n for n, m in zip(names, modes, strict=True) if m in ("i", "b", "v"))
    return Function(name=name, args=inputs, required=inputs[: len(inputs) - n_defaults])


def load_catalog(conn, schema: str = "public") -> Catalog:
    """The exposed schema of the database ``conn`` (a psycopg connection) is on."""
    catalog = Catalog()
    views = set()
    for r in _rows(conn, _COLUMNS, schema):
        columns = catalog.tables.setdefault(r["table_name"], {})
        if r["is_view"]:
            views.add(r["table_name"])
        if r["column_name"] is not None:
            columns[r["column_name"]] = Column(
                name=r["column_name"], nullable=not r["not_null"],
                has_default=bool(r["has_default"]))
    catalog.views = frozenset(views)
    for r in _rows(conn, _UNIQUE_INDEXES, schema):
        columns = r["columns"] or []
        catalog.unique_indexes.setdefault(r["table_name"], []).append(UniqueIndex(
            name=r["index_name"], partial=bool(r["partial"]),
            columns=() if None in columns else tuple(columns)))
    catalog.foreign_keys = [
        ForeignKey(name=r["name"], table=r["table_name"], columns=tuple(r["columns"]),
                   ref_table=r["ref_table"], ref_columns=tuple(r["ref_columns"]))
        for r in _rows(conn, _FOREIGN_KEYS, schema)]
    for r in _rows(conn, _FUNCTIONS, schema):
        catalog.functions.setdefault(r["name"], []).append(function_from_row(
            r["name"], r["arg_names"], r["arg_modes"], r["n_inputs"], r["n_defaults"]))
    return catalog
