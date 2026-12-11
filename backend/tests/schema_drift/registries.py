"""Table and column names the backend keeps as plain data.

Some database access is driven by a registry: a tuple of dataclass specs or a
dict that names tables and columns, read by one generic function. The AST sees
that function (``table(spec.name)``) but not always the values, so those sites
are pinned as unresolved. The values are ordinary Python objects, though, so
this module imports them and turns each entry into the :class:`CallSite` the
generic reader would issue. ``compare`` then checks them like any other call.

Imports the app (lazily, inside ``registry_sites``), so it runs where the app's
environment is loaded: the integration lane. A registry that moved or changed
shape raises here, which fails the test with the name to update.

A new registry that feeds table or column names to ``table()`` belongs in
``REGISTRIES``.
"""
from __future__ import annotations

from collections.abc import Callable, Iterator

from . import postgrest
from .model import CallSite, ColumnRef, Select


def _site(file: str, symbol: str, table: str, *, columns=(), filters=(), order: str = "",
          select: str = "") -> CallSite:
    selects = (postgrest.parse_select(select),) if select else (
        (Select(columns=tuple(columns)),) if columns else ())
    return CallSite(
        file=file, line=0, symbol=symbol, verb="select", call="registry", table=table,
        selects=selects, filters=tuple(ColumnRef(c) for c in filters),
        order=postgrest.parse_order(order) if order else ())


def _keyed_specs(file: str, symbol: str, specs) -> Iterator[CallSite]:
    """``_Spec(name, key, parent, order)``: rows of ``name`` found by ``key``."""
    for spec in specs:
        yield _site(file, symbol, spec.name, filters=(spec.key,), order=spec.order)
        if spec.parent:
            yield _site(file, symbol, spec.parent)


def _account_bundle() -> Iterator[CallSite]:
    from services import account_bundle

    yield from _keyed_specs("services/account_bundle.py", "SPECS", account_bundle.SPECS)


def _full_export() -> Iterator[CallSite]:
    from services.profile import full_export

    yield from _keyed_specs("services/profile/full_export.py", "SECTIONS", full_export.SECTIONS)


def _encrypted_columns() -> Iterator[CallSite]:
    from services import encryption

    for spec in encryption.ENCRYPTED_COLUMNS:
        yield _site("services/encryption.py", "ENCRYPTED_COLUMNS", spec.table,
                    columns=(spec.column, *spec.key, *spec.pk))
        if spec.aad_table:
            yield _site("services/encryption.py", "ENCRYPTED_COLUMNS", spec.aad_table,
                        columns=(spec.aad_column,) if spec.aad_column else ())


def _ciphertext_oracle() -> Iterator[CallSite]:
    from e2e_oracles import gather

    for table, pk, column in gather.ciphertext_manifest():
        yield _site("e2e_oracles/gather.py", "ciphertext_manifest", table, columns=(pk, column))


def _owner_columns() -> Iterator[CallSite]:
    from db import scope

    for table, columns in scope._OWNER_COLUMNS.items():
        yield _site("db/scope.py", "_OWNER_COLUMNS", table, columns=columns or ())


def _staged_jobs() -> Iterator[CallSite]:
    from services import document_jobs
    from services.gradescope import jobs as gradescope_jobs

    for file, spec in (("services/document_jobs.py", document_jobs.SPEC),
                       ("services/gradescope/jobs.py", gradescope_jobs.SPEC)):
        yield _site(file, "SPEC", spec.table, columns=("id", "stage", "job_id", spec.owner_column))


def _tool_signal_probes() -> Iterator[CallSite]:
    from services import tool_signals

    for expect, (table, extra, owner_scoped) in tool_signals._PROBES.items():
        filters = [*extra, *tool_signals._floor_filters(expect)]
        if owner_scoped:
            filters.append("user_id")
        yield _site("services/tool_signals.py", "_PROBES", table, filters=filters,
                    select=tool_signals._PROBE_SELECT.get(expect, "id"))


def _quiz_v2_session_patch() -> Iterator[CallSite]:
    from services.quiz_v2 import store

    yield _site("services/quiz_v2/store.py", "SESSION_PATCH_COLS", store.SESSIONS,
                columns=sorted(store.SESSION_PATCH_COLS), filters=("id", "user_id", "status"))


#: name -> a function yielding the call sites that registry stands for.
REGISTRIES: dict[str, Callable[[], Iterator[CallSite]]] = {
    "services.account_bundle.SPECS": _account_bundle,
    "services.profile.full_export.SECTIONS": _full_export,
    "services.encryption.ENCRYPTED_COLUMNS": _encrypted_columns,
    "e2e_oracles.gather.ciphertext_manifest": _ciphertext_oracle,
    "db.scope._OWNER_COLUMNS": _owner_columns,
    "services.staged_jobs.Spec (document_jobs.SPEC, gradescope.jobs.SPEC)": _staged_jobs,
    "services.tool_signals._PROBES": _tool_signal_probes,
    "services.quiz_v2.store.SESSION_PATCH_COLS": _quiz_v2_session_patch,
}


def registry_sites() -> list[CallSite]:
    """Every registry entry as a call site. Raises ``RuntimeError`` naming the
    registry that could not be read."""
    out: list[CallSite] = []
    for name, read in REGISTRIES.items():
        try:
            sites = list(read())
        except (ImportError, AttributeError, TypeError, ValueError) as exc:
            raise RuntimeError(
                f"schema drift: registry {name} moved or changed shape ({exc!r}); "
                "update tests/schema_drift/registries.py") from exc
        if not sites:
            raise RuntimeError(f"schema drift: registry {name} is empty; "
                               "update tests/schema_drift/registries.py")
        out += sites
    return out
