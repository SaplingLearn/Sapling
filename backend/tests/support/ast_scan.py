"""The one reader of a module's imports for the source-scan guards (#927).

Every guard that says "this module never imports that one" reads imports
through here, so a spelling one guard misses is fixed for all of them. Its
mutation cases are in tests/test_ast_scan.py. A new rule between whole
application packages belongs in `.importlinter`, not in another scan."""

from __future__ import annotations

import ast
import pathlib
from collections.abc import Iterable, Iterator
from typing import NamedTuple

BACKEND = pathlib.Path(__file__).resolve().parents[2]


class ImportRef(NamedTuple):
    line: int
    #: Absolute dotted names. `from X import y` gives X and X.y, since y may be
    #: a submodule.
    names: tuple[str, ...]
    node: ast.Import | ast.ImportFrom | ast.Call


def _absolute(module: str | None, level: int, package: str) -> str:
    """The name a `level`-dotted import of `module` in `package` resolves to."""
    if not level:
        return module or ""
    parts = package.split(".") if package else []
    base = parts[: max(len(parts) - (level - 1), 0)]
    return ".".join([*base, *([module] if module else [])])


def _literal(node: ast.expr | None) -> str:
    return node.value if isinstance(node, ast.Constant) and isinstance(node.value, str) else ""


def _dynamic(node: ast.Call) -> str:
    """The module a literal import_module(...) / __import__(...) call names, or ""."""
    func = node.func
    called = func.attr if isinstance(func, ast.Attribute) else getattr(func, "id", "")
    if called not in ("import_module", "__import__"):
        return ""
    name = _literal(node.args[0] if node.args else None)
    level = len(name) - len(name.lstrip("."))
    if not level:
        return name
    by_keyword = next((k.value for k in node.keywords if k.arg == "package"), None)
    package = _literal(node.args[1] if len(node.args) > 1 else by_keyword)
    return _absolute(name.lstrip(".") or None, level, package)


def import_refs(source: str, package: str = "", *, dynamic: bool = True) -> Iterator[ImportRef]:
    """Every import in `source`, at any depth: comma lists, aliases, relative
    imports (resolved against `package`, the file's dotted package) and, with
    `dynamic`, import_module / __import__ of a string literal. A comment or a
    string never counts."""
    for node in ast.walk(ast.parse(source)):
        if isinstance(node, ast.Import):
            yield ImportRef(node.lineno, tuple(a.name for a in node.names), node)
        elif isinstance(node, ast.ImportFrom):
            module = _absolute(node.module, node.level, package)
            names = [f"{module}.{a.name}" if module else a.name for a in node.names]
            yield ImportRef(node.lineno, tuple([module] * bool(module) + names), node)
        elif dynamic and isinstance(node, ast.Call) and (name := _dynamic(node)):
            yield ImportRef(node.lineno, (name,), node)


def package_of(path: pathlib.Path, root: pathlib.Path = BACKEND) -> str:
    """The dotted package of the file at `path` (a package's __init__ is in itself)."""
    return ".".join(path.relative_to(root).parent.parts)


def imported(path: pathlib.Path | str, root: pathlib.Path = BACKEND) -> set[str]:
    """The absolute names the file at `path` (or `root`-relative) imports."""
    path = root / path
    source = path.read_text(encoding="utf-8")
    return {n for ref in import_refs(source, package_of(path, root)) for n in ref.names}


def within(names: Iterable[str], modules: Iterable[str]) -> list[str]:
    """Those of `names` that are one of `modules` or inside one."""
    modules = tuple(modules)
    return sorted(n for n in names if any(n == m or n.startswith(m + ".") for m in modules))
