"""tests/support/ast_scan.py: the import reader behind the source-scan guards.

One case per spelling an import can take. Each guard keeps its own cases for
its own rule; how an import is read is proven here."""

from __future__ import annotations

import pytest

from tests.support.ast_scan import BACKEND, import_refs, imported, within


@pytest.mark.parametrize(
    "source, package, names",
    [
        ("import db.connection", "", {"db.connection"}),
        ("import os, db.connection as c", "", {"os", "db.connection"}),
        ("from db import connection", "", {"db", "db.connection"}),
        ("from db import (\n    scope,\n    connection as c,\n)", "", {"db", "db.scope", "db.connection"}),
        ("from db.connection import table", "", {"db.connection", "db.connection.table"}),
        ("from db import *", "", {"db", "db.*"}),
        ("from . import store", "services.quiz", {"services.quiz", "services.quiz.store"}),
        ("from .store import read", "services.quiz", {"services.quiz.store", "services.quiz.store.read"}),
        ("from ..loop import turn", "services.quiz", {"services.loop", "services.loop.turn"}),
        ("from ....db import scope", "services", {"db", "db.scope"}),
        ("from . import store", "", {"store"}),
        ("def f():\n    if x:\n        import db", "", {"db"}),
        ("class A:\n    from db import scope", "", {"db", "db.scope"}),
        ("try:\n    import db\nexcept ImportError:\n    pass", "", {"db"}),
        ("import importlib\nimportlib.import_module('db.scope')", "", {"importlib", "db.scope"}),
        ("import_module('db.scope')", "", {"db.scope"}),
        ("__import__('db')", "", {"db"}),
        ("import_module('.scope', package='db')", "", {"db.scope"}),
        ("import_module('..scope', 'db.tools')", "", {"db.scope"}),
        ("import_module(name)", "", set()),
        ("# import db\nx = 'import db'\n\"\"\"from db import scope\"\"\"", "", set()),
    ],
)
def test_every_spelling_of_an_import_is_read(source, package, names):
    assert {n for ref in import_refs(source, package) for n in ref.names} == names


def test_a_ref_carries_its_line_and_dynamic_imports_can_be_left_out():
    source = "import os\n\n\n__import__('db')\n"
    assert [(r.line, r.names) for r in import_refs(source)] == [(1, ("os",)), (4, ("db",))]
    assert [r.names for r in import_refs(source, dynamic=False)] == [("os",)]


def test_within_matches_whole_dotted_parts():
    names = {"db", "db.scope", "dbx", "services.quiz_v2.fit", "services.quiz.store"}
    assert within(names, ["db", "services.quiz"]) == ["db", "db.scope", "services.quiz.store"]


def test_imported_resolves_a_files_own_package(tmp_path):
    (tmp_path / "pkg").mkdir()
    (tmp_path / "pkg" / "__init__.py").write_text("from . import a\n")
    (tmp_path / "pkg" / "a.py").write_text("from .b import c\n")
    assert imported("pkg/__init__.py", tmp_path) == {"pkg", "pkg.a"}
    assert imported("pkg/a.py", tmp_path) == {"pkg.b", "pkg.b.c"}
    assert "learning.params" in imported("learning/bkt.py")  # the default root is the backend
    assert (BACKEND / "main.py").is_file()
