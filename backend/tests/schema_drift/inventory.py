"""The AST half of the schema-drift check: every database call in the backend.

``inventory(root)`` reads each ``.py`` file under ``root`` and returns one
:class:`CallSite` per ``table("x").<verb>(…)``, ``page_all(table("x"), …)`` and
``rpc("fn", {…})`` call (and their async twins), resolved as far as the source
allows: the table, the parsed select, filter keys, order columns, written keys,
``on_conflict``, and an rpc's name and argument names.

It never imports the code it reads and knows nothing about a database. What it
cannot pin is recorded on the site (``CallSite.unresolved``) instead of being
guessed, and ``unresolved_pins`` turns those into the numbers
``unresolved_baseline.json`` holds.

How names are followed (each exists because the naive version drowned the
audit in false hits):

* **Generic helpers.** ``def _count(name, filters): table(name).select(…)``
  yields one site per CALLER, with every argument of that call bound together
  (the caller's table with the caller's filters, never the cross product).
* **Branches on a bound name.** A site under ``if name == "assignments":`` is
  kept only for the bindings that reach it, and a row builder entered through
  ``_target_row("user_profiles", …)`` contributes only the keys its
  ``if name == …`` branches add for that table.
* **Same name, different module.** A call is matched to a definition through
  the caller's imports, not by bare name.
* **Rows built away from the call.** Local dicts and lists, ``d["k"] = …``,
  ``d.update(…)``, ``rows.append(…)``, same-repo builder functions, allow-list
  comprehensions and Pydantic ``model_dump()`` are followed to their keys.
* **Plain-data specs.** ``spec.table`` resolves through the ``Spec(table=…)``
  call the caller passes.
"""
from __future__ import annotations

import ast
import collections
import contextlib
import fnmatch
import re
from pathlib import Path

from . import postgrest
from .model import CallSite, ColumnRef, Select
from .postgrest import DYN

#: Directory names never read, wherever they sit.
EXCLUDED_DIRS = frozenset({"tests", "venv", ".venv", "__pycache__", "node_modules"})

#: Paths (relative to the backend root, ``fnmatch`` patterns) left out of the
#: inventory. Each is code that never serves a request and is not run by the
#: E2E or admin tooling, so drift in it cannot reach a student.
EXCLUDED_PATHS = (
    # The pre-redesign seed, kept for reference only. It no longer matches the
    # schema (the audit's L3) and nothing runs it.
    "db/archive/*",
    # One-off encryption backfills, run by hand per environment.
    "db/backfill_encryption*.py",
    # Offline CLIs: backfills, benchmarks, catalog ingest, the security suite.
    "scripts/*",
)

#: The database layer itself: `page_all` calling `handle.select_with_count`
#: is the generic twin of every caller's own `page_all(table("x"), …)` site.
_DB_LAYER = frozenset({"db/connection.py", "db/async_connection.py"})

_READS = frozenset({"select", "select_with_count"})
_WRITES = frozenset({"insert", "update", "upsert", "delete"})
_VERBS = _READS | _WRITES | {f"a{v}" for v in _READS | _WRITES}
_PAGERS = frozenset({"page_all", "apage_all"})
_RPCS = frozenset({"rpc", "arpc"})
_TABLE_FACTORIES = frozenset({"table", "_t"})
_HANDLE_NAME = re.compile(r"(^|_)(t|tbl|table|handle|h)$")
_DEFS = (ast.FunctionDef, ast.AsyncFunctionDef)
_NESTED = (ast.FunctionDef, ast.AsyncFunctionDef, ast.Lambda, ast.ClassDef)
_EXITS = (ast.Return, ast.Raise, ast.Continue, ast.Break)
_UNKNOWN = object()
_MAX_ALTERNATIVES = 16
_MAX_DEPTH = 6


def _base_verb(name: str) -> str:
    return name[1:] if name.startswith("a") and name[1:] in _READS | _WRITES else name


# ── Scopes ───────────────────────────────────────────────────────────────────


class _Scope:
    """One module, class, function or lambda: what its names are bound to."""

    def __init__(self, node, parent, file, qualname):
        self.node = node
        self.parent = parent
        self.file = file
        self.qualname = qualname
        self.assigns = collections.defaultdict(list)   # name -> [value nodes]
        self.subkeys = collections.defaultdict(dict)   # name -> {key: [value nodes]}
        self.loops = collections.defaultdict(list)     # name -> [(iterable, index | None)]
        self.params: set[str] = set()
        self.keyed = collections.defaultdict(list)     # name -> [(key node, value node)]
        self.unknown_mut: set[str] = set()             # names mutated in ways not followed
        self._guards = None

    def lookup(self, name, attr):
        """(values, owning scope). ``(None, scope)`` means a parameter of that
        scope; ``(None, None)`` means not bound here at all (a global)."""
        s = self
        while s is not None:
            d = getattr(s, attr)
            if d.get(name):
                return d[name], s
            if name in s.params:
                return None, s
            s = s.parent
        return None, None

    def guards(self):
        """id(node) -> the ``if`` tests that must hold (test, expected) for the
        node to run. An ``if`` that always leaves its block guards what follows."""
        if self._guards is None:
            self._guards = out = {}

            def block(stmts, held):
                for stmt in stmts:
                    visit(stmt, held)
                    if isinstance(stmt, ast.If) and not stmt.orelse and stmt.body \
                            and isinstance(stmt.body[-1], _EXITS):
                        held = held + ((stmt.test, False),)

            def visit(node, held):
                if isinstance(node, _NESTED):
                    return
                if held:
                    out[id(node)] = held
                if isinstance(node, ast.If):
                    visit(node.test, held)
                    block(node.body, held + ((node.test, True),))
                    block(node.orelse, held + ((node.test, False),))
                    return
                for _field, value in ast.iter_fields(node):
                    if isinstance(value, ast.AST):
                        visit(value, held)
                    elif isinstance(value, list) and value and isinstance(value[0], ast.stmt):
                        block(value, held)
                    elif isinstance(value, list):
                        for item in value:
                            if isinstance(item, ast.AST):
                                visit(item, held)

            body = getattr(self.node, "body", [])
            if isinstance(body, list):
                block(body, ())
        return self._guards


def _own_nodes(fn):
    """Every node of a function/module body, without entering nested scopes."""
    stack = list(ast.iter_child_nodes(fn))
    while stack:
        n = stack.pop()
        yield n
        if not isinstance(n, _NESTED):
            stack.extend(ast.iter_child_nodes(n))


def _returns(fn):
    return [n.value for n in _own_nodes(fn) if isinstance(n, ast.Return) and n.value is not None]


def _bind(sc, target, value):
    if isinstance(target, ast.Name):
        sc.assigns[target.id].append(value)
    elif isinstance(target, ast.Subscript) and isinstance(target.value, ast.Name):
        key = target.slice
        if isinstance(key, ast.Constant) and isinstance(key.value, str):
            sc.subkeys[target.value.id].setdefault(key.value, []).append(value)
        elif isinstance(key, (ast.Constant, ast.Slice)):
            sc.unknown_mut.add(target.value.id)        # rows[0] = …, rows[1:] = …
        else:
            sc.keyed[target.value.id].append((key, value))
    elif isinstance(target, (ast.Tuple, ast.List)):
        if isinstance(value, (ast.Tuple, ast.List)) and len(value.elts) == len(target.elts):
            for t, v in zip(target.elts, value.elts, strict=True):
                _bind(sc, t, v)
        elif isinstance(value, ast.IfExp) and all(
                isinstance(arm, ast.Tuple) and len(arm.elts) == len(target.elts)
                for arm in (value.body, value.orelse)):
            # `name, column = ("roles", "slug") if … else ("users", "id")`: the
            # names move together, exactly as if looped over the two tuples.
            _bind_loop(sc, target, ast.Tuple(elts=[value.body, value.orelse], ctx=ast.Load()))
        else:
            for t in target.elts:
                if isinstance(t, ast.Name):
                    sc.assigns[t.id].append(ast.Constant(value=Ellipsis))  # opaque


def _bind_loop(sc, target, iterable):
    if isinstance(target, ast.Name):
        sc.loops[target.id].append((iterable, None))
    elif isinstance(target, (ast.Tuple, ast.List)):
        for i, t in enumerate(target.elts):
            if isinstance(t, ast.Name):
                sc.loops[t.id].append((iterable, i))


def _bind_method_call(sc, n):
    """``d.update(…)``, ``d.setdefault("k", …)``, ``rows.append(…)``."""
    base, method = n.func.value.id, n.func.attr
    if method == "update" and n.args and not n.keywords:
        sc.subkeys[base].setdefault("**", []).append(n.args[0])
    elif method == "update" and n.keywords and not n.args:
        for kw in n.keywords:
            if kw.arg:
                sc.subkeys[base].setdefault(kw.arg, []).append(kw.value)
    elif method == "setdefault" and n.args and isinstance(n.args[0], ast.Constant):
        sc.subkeys[base].setdefault(n.args[0].value, []).append(
            n.args[1] if len(n.args) > 1 else None)
    elif method in ("append", "extend") and len(n.args) == 1:
        sc.subkeys[base].setdefault("**", []).append(n.args[0])


def _build_scope(node, parent, file, qualname):
    sc = _Scope(node, parent, file, qualname)
    if isinstance(node, (*_DEFS, ast.Lambda)):
        a = node.args
        sc.params.update(x.arg for x in a.posonlyargs + a.args + a.kwonlyargs)
        sc.params.update(x.arg for x in (a.vararg, a.kwarg) if x)
    for n in _own_nodes(node):
        if isinstance(n, ast.Assign):
            for t in n.targets:
                _bind(sc, t, n.value)
        elif isinstance(n, ast.AnnAssign) and n.value is not None:
            _bind(sc, n.target, n.value)
        elif isinstance(n, ast.AugAssign) and isinstance(n.target, ast.Name):
            sc.assigns[n.target.id].append(n)  # opaque marker
        elif isinstance(n, (ast.For, ast.AsyncFor, ast.comprehension)):
            _bind_loop(sc, n.target, n.iter)
        elif isinstance(n, ast.NamedExpr) and isinstance(n.target, ast.Name):
            sc.assigns[n.target.id].append(n.value)
        elif isinstance(n, ast.Call) and isinstance(n.func, ast.Attribute) \
                and isinstance(n.func.value, ast.Name):
            _bind_method_call(sc, n)
        elif isinstance(n, (ast.With, ast.AsyncWith)):
            for item in n.items:
                if isinstance(item.optional_vars, ast.Name):
                    sc.assigns[item.optional_vars.id].append(item.context_expr)
    return sc


def _callee_name(call):
    f = call.func
    return f.id if isinstance(f, ast.Name) else (f.attr if isinstance(f, ast.Attribute) else None)


def _dotted(rel):
    d = rel[:-3].replace("/", ".")
    return d.removesuffix(".__init__")


# ── The index: every file parsed once ────────────────────────────────────────


class _Index:
    def __init__(self):
        self.modules: dict[str, _Scope] = {}                 # file -> module scope
        self.files: dict[str, str] = {}                      # dotted module -> file
        self.scopes: dict[int, _Scope] = {}                  # id(def node) -> scope
        self.defs = collections.defaultdict(list)            # function name -> [scope]
        self.calls = collections.defaultdict(list)           # callee name -> [(call, scope)]
        self.classes = collections.defaultdict(list)         # class name -> [scope]
        self.imports: dict[str, dict] = {}                   # file -> {local: (module, name)}
        self.constants = collections.defaultdict(list)       # NAME -> [(node, scope)]

    def add(self, rel, tree):
        module = _build_scope(tree, None, rel, "<module>")
        self.modules[rel] = module
        self.files[_dotted(rel)] = rel
        self._imports(rel, tree)
        for name, vals in module.assigns.items():
            if len(vals) == 1 and not isinstance(vals[0], ast.AugAssign):
                self.constants[name].append((vals[0], module))
        self._walk(tree, module)

    def _imports(self, rel, tree):
        imp = self.imports.setdefault(rel, {})
        pkg = _dotted(rel).split(".")
        if not rel.endswith("__init__.py"):
            pkg = pkg[:-1]
        for n in ast.walk(tree):
            if isinstance(n, ast.Import):
                for a in n.names:
                    top = a.name.split(".")[0]
                    imp[a.asname or top] = (a.name if a.asname else top, None)
            elif isinstance(n, ast.ImportFrom):
                base = n.module or ""
                if n.level:
                    up = pkg[: len(pkg) - (n.level - 1)] if n.level > 1 else pkg
                    base = ".".join(up + ([n.module] if n.module else []))
                for a in n.names:
                    imp[a.asname or a.name] = (base, a.name)

    def _walk(self, owner, sc):
        for n in _own_nodes(owner):
            if isinstance(n, _NESTED):
                if isinstance(n, ast.Lambda):
                    qual = sc.qualname
                elif sc.parent is None:
                    qual = n.name
                elif isinstance(sc.node, ast.ClassDef):
                    qual = f"{sc.qualname}.{n.name}"
                else:
                    qual = f"{sc.qualname}.<locals>.{n.name}"
                child = _build_scope(n, sc, sc.file, qual)
                self.scopes[id(n)] = child
                if isinstance(n, _DEFS):
                    self.defs[n.name].append(child)
                elif isinstance(n, ast.ClassDef):
                    self.classes[n.name].append(child)
                self._walk(n, child)
            elif isinstance(n, ast.Call):
                name = _callee_name(n)
                if name:
                    self.calls[name].append((n, sc))

    # ---- names across modules

    def _module_file(self, dotted):
        return self.files.get(dotted)

    def global_value(self, name, file, depth=0):
        """(value node, module scope) for a module-level name seen from ``file``,
        following imports. None when it is assigned more than once or not ours."""
        module = self.modules.get(file)
        if module is not None and name in module.assigns:
            vals = module.assigns[name]
            if len(vals) == 1 and not isinstance(vals[0], ast.AugAssign):
                return vals[0], module
            return None
        imported = self.imports.get(file, {}).get(name)
        if imported is not None:
            target = self._module_file(imported[0])
            if target is None or imported[1] is None or depth > 4:
                return None
            return self.global_value(imported[1], target, depth + 1)
        unique = self.constants.get(name) or []      # star imports, builtins-free names
        return unique[0] if len(unique) == 1 else None

    def attribute_value(self, node, file):
        """``module.NAME`` through the caller's imports."""
        if isinstance(node.value, ast.Name):
            imported = self.imports.get(file, {}).get(node.value.id)
            if imported is not None:
                dotted = imported[0] if imported[1] is None else f"{imported[0]}.{imported[1]}"
                target = self._module_file(dotted)
                if target is not None:
                    return self.global_value(node.attr, target)
        if node.attr.isupper():
            unique = self.constants.get(node.attr) or []
            return unique[0] if len(unique) == 1 else None
        return None

    def class_scope(self, name, file):
        """The class ``name`` refers to in ``file``: its own, an imported one,
        or the only one of that name anywhere."""
        found = self.classes.get(name) or []
        for sc in found:
            if sc.file == file:
                return sc
        imported = self.imports.get(file, {}).get(name)
        if imported is not None and imported[1] is not None:
            for sc in self.classes.get(imported[1]) or []:
                if self._matches(sc.file, imported[0]):
                    return sc
        return found[0] if len(found) == 1 else None

    @staticmethod
    def _matches(def_file, module):
        d = _dotted(def_file)
        return d == module or d.startswith(module + ".")

    # ---- calls and definitions

    def call_targets(self, call, call_file, fn_scope):
        """Is ``call`` (written in ``call_file``) plausibly a call to ``fn_scope``?"""
        f = call.func
        imp = self.imports.get(call_file, {})
        is_method = fn_scope.parent is not None and isinstance(fn_scope.parent.node, ast.ClassDef)
        name = fn_scope.node.name
        if isinstance(f, ast.Name):
            if is_method:
                return False
            if call_file == fn_scope.file:
                return True
            m = imp.get(f.id)
            return bool(m and m[1] == name and self._matches(fn_scope.file, m[0]))
        if isinstance(f, ast.Attribute) and isinstance(f.value, ast.Name):
            if f.value.id in ("self", "cls"):
                return is_method and call_file == fn_scope.file
            m = imp.get(f.value.id)
            if m and not is_method:
                return self._matches(fn_scope.file, m[0] if m[1] is None else f"{m[0]}.{m[1]}")
        return False

    def defs_for(self, call, sc):
        return [d for d in self.defs.get(_callee_name(call)) or []
                if self.call_targets(call, sc.file, d)]

    def calls_of(self, fn_scope):
        if not isinstance(fn_scope.node, _DEFS):
            return []
        return [(c, csc) for c, csc in self.calls.get(fn_scope.node.name, [])
                if self.call_targets(c, csc.file, fn_scope)]


def _positional(fn):
    return [x.arg for x in fn.args.posonlyargs + fn.args.args]


def _defaults(fn):
    pos = _positional(fn)
    a = fn.args
    out = dict(zip(pos[len(pos) - len(a.defaults):], a.defaults, strict=True))
    out.update({k.arg: d for k, d in zip(a.kwonlyargs, a.kw_defaults, strict=True)
                if d is not None})
    return out


def _argument(call, fn, name):
    """The node ``call`` passes for parameter ``name`` of ``fn``, if written."""
    for kw in call.keywords:
        if kw.arg == name:
            return kw.value
    pos = _positional(fn)
    if name in pos:
        i = pos.index(name)
        if pos[0] in ("self", "cls") and isinstance(call.func, ast.Attribute):
            i -= 1
        if 0 <= i < len(call.args) and not any(isinstance(a, ast.Starred) for a in call.args[:i + 1]):
            return call.args[i]
    return None


class _NeedAxis(Exception):
    """Strict resolution met an unbound parameter or loop variable: the caller
    enumerates its values and retries with it bound."""

    def __init__(self, kind, owner, name):
        self.kind, self.owner, self.name = kind, owner, name


# ── Resolution ───────────────────────────────────────────────────────────────


class _Resolver:
    def __init__(self, index: _Index):
        self.index = index
        self._busy: set = set()
        #: (id(scope), name) -> ("node", node, scope) | ("const", value)
        self.ctx: dict = {}
        self.strict = False

    # ---- bindings

    def _bound(self, owner, name):
        return self.ctx.get((id(owner), name)) if owner is not None else None

    def _binding(self, name, sc):
        """The context binding of ``name`` seen from ``sc``, through either its
        assignment/parameter owner or its loop owner."""
        for attr in ("assigns", "loops"):
            b = self._bound(sc.lookup(name, attr)[1], name)
            if b is not None:
                return b
        return None

    def call_bindings(self, call, csc, fn_scope):
        """Bind every parameter of ``fn_scope`` to what ``call`` passes (or to
        its default), all together."""
        fn = fn_scope.node
        out = {}
        outer = fn_scope.parent or fn_scope
        for name, default in _defaults(fn).items():
            out[(id(fn_scope), name)] = ("node", default, outer)
        for name in fn_scope.params:
            node = _argument(call, fn, name)
            if node is not None:
                out[(id(fn_scope), name)] = ("node", node, csc)
        if fn.args.kwarg and not _has_splat(call):
            # **more receives the keywords no named parameter takes.
            named = {x.arg for x in fn.args.posonlyargs + fn.args.args + fn.args.kwonlyargs}
            extra = [kw for kw in call.keywords if kw.arg not in named]
            out[(id(fn_scope), fn.args.kwarg.arg)] = ("node", ast.Dict(
                keys=[ast.Constant(value=kw.arg) for kw in extra],
                values=[kw.value for kw in extra]), csc)
        return out

    @contextlib.contextmanager
    def entering(self, call, csc, fn_scope):
        """Read ``fn_scope``'s body as entered through ``call``."""
        saved = self.ctx
        self.ctx = {**saved, **self.call_bindings(call, csc, fn_scope)}
        try:
            yield
        finally:
            self.ctx = saved

    @contextlib.contextmanager
    def lenient(self):
        saved, self.strict = self.strict, False
        try:
            yield
        finally:
            self.strict = saved

    # ---- guards

    def value(self, node, sc):
        """The constant ``node`` stands for under the current bindings."""
        if isinstance(node, ast.Constant):
            return node.value
        if isinstance(node, ast.Name):
            if sc.lookup(node.id, "assigns")[0]:
                return _UNKNOWN            # reassigned locally: not the bound value
            b = self._binding(node.id, sc)
            if b is None:
                return _UNKNOWN
            return b[1] if b[0] == "const" else self.value(b[1], b[2])
        return _UNKNOWN

    def truth(self, test, sc):
        """True / False when the bindings decide ``test``; None otherwise."""
        if isinstance(test, ast.UnaryOp) and isinstance(test.op, ast.Not):
            inner = self.truth(test.operand, sc)
            return None if inner is None else not inner
        if isinstance(test, ast.BoolOp):
            parts = [self.truth(v, sc) for v in test.values]
            decisive = not isinstance(test.op, ast.And)
            if decisive in parts:
                return decisive
            return None if None in parts else not decisive
        if isinstance(test, ast.Compare) and len(test.ops) == 1:
            left = self.value(test.left, sc)
            if left is _UNKNOWN:
                return None
            op, right = test.ops[0], test.comparators[0]
            if isinstance(op, (ast.In, ast.NotIn)):
                members = self.seq(right, sc)
                if members is None:
                    return None
                return (left in members) == isinstance(op, ast.In)
            other = self.value(right, sc)
            if other is _UNKNOWN:
                return None
            if isinstance(op, (ast.Eq, ast.Is)):
                return left == other
            if isinstance(op, (ast.NotEq, ast.IsNot)):
                return left != other
            return None
        known = self.value(test, sc)
        return None if known is _UNKNOWN else bool(known)

    def reachable(self, node, sc):
        """False when a guard around ``node`` cannot hold under the bindings."""
        if not self.ctx or sc is None:
            return True
        with self.lenient():
            return all(self.truth(test, sc) in (None, expected)
                       for test, expected in sc.guards().get(id(node), ()))

    def _live(self, nodes, sc):
        if not self.ctx or not nodes:
            return nodes
        return [n for n in nodes if n is None or self.reachable(n, sc)]

    # ---- plain-data instances: spec.table through Spec(table="x")

    def _instances(self, node, sc, depth=0):
        """Constructor calls ``node`` may stand for: [(call, scope, class scope)]."""
        if depth > _MAX_DEPTH or node is None:
            return None
        if isinstance(node, ast.Call):
            name = _callee_name(node)
            cls = self.index.class_scope(name, sc.file) if name else None
            return [(node, sc, cls)] if cls is not None else None
        if not isinstance(node, ast.Name):
            return None
        name = node.id
        b = self._binding(name, sc)
        if b is not None:
            return self._instances(b[1], b[2], depth + 1) if b[0] == "node" else None
        vals, owner = sc.lookup(name, "assigns")
        loops, loop_owner = sc.lookup(name, "loops")
        if vals is None and owner is not None:          # a parameter
            if self.strict:
                raise _NeedAxis("param", owner, name)
            sources, complete = self._param_sources(owner, name)
            pairs = sources if complete else []
        elif vals:
            pairs = [(v, owner) for v in vals]
        elif loops:
            if self.strict:
                raise _NeedAxis("loop", loop_owner, name)
            return None
        else:
            found = self.index.global_value(name, sc.file)
            pairs = [found] if found else []
        out = []
        for value, vsc in pairs:
            found = self._instances(value, vsc, depth + 1)
            if found is None:
                return None
            out += found
        return out or None

    def _field(self, call, csc, cls, attr, depth):
        """The strings ``<instance>.attr`` can be for one constructor call."""
        fields = [(b.target.id, b.value) for b in cls.node.body
                  if isinstance(b, ast.AnnAssign) and isinstance(b.target, ast.Name)]
        names = [f for f, _ in fields]
        if attr not in names:
            return self._property(call, csc, cls, attr, depth)
        for kw in call.keywords:
            if kw.arg == attr:
                return self.strs(kw.value, csc, depth + 1)
        i = names.index(attr)
        if i < len(call.args) and not any(isinstance(a, ast.Starred) for a in call.args):
            return self.strs(call.args[i], csc, depth + 1)
        default = fields[i][1]
        return self.strs(default, cls.parent, depth + 1) if default is not None else None

    def _property(self, call, csc, cls, attr, depth):
        """``spec.owner_path`` through the class's ``@property``, with ``self``
        bound to the constructor call."""
        for member in cls.node.body:
            if isinstance(member, ast.FunctionDef) and member.name == attr and any(
                    getattr(d, "id", None) == "property" for d in member.decorator_list):
                method = self.index.scopes[id(member)]
                saved = self.ctx
                self.ctx = {**saved, (id(method), "self"): ("node", call, csc)}
                try:
                    return self._all_strs(_returns(member), method, depth)
                finally:
                    self.ctx = saved
        return None

    def _attribute_strs(self, node, sc, depth):
        instances = self._instances(node.value, sc, depth + 1)
        if instances:
            out = []
            for call, csc, cls in instances:
                found = self._field(call, csc, cls, node.attr, depth)
                if found is None:
                    return None
                out += found
            return out
        found = self.index.attribute_value(node, sc.file)
        return self.strs(found[0], found[1], depth + 1) if found else None

    # ---- strings: list[str] of possibilities (may contain DYN), or None

    def strs(self, node, sc, depth=0):
        if node is None or depth > _MAX_DEPTH:
            return None
        if isinstance(node, ast.Constant):
            return [node.value] if isinstance(node.value, str) else None
        if isinstance(node, ast.JoinedStr):
            return self._fstring(node, sc, depth)
        if isinstance(node, ast.BinOp) and isinstance(node.op, ast.Add):
            left, right = self.strs(node.left, sc, depth + 1), self.strs(node.right, sc, depth + 1)
            if left is None and right is None:
                return None
            left, right = left or [DYN], right or [DYN]
            if len(left) * len(right) > _MAX_ALTERNATIVES:
                return [DYN]
            return [a + b for a in left for b in right]
        if isinstance(node, ast.IfExp):
            a, b = self.strs(node.body, sc, depth + 1), self.strs(node.orelse, sc, depth + 1)
            if a is None or b is None:
                return (a or []) + (b or []) + [DYN] if (a or b) else None
            return a + b
        if isinstance(node, ast.BoolOp) and isinstance(node.op, ast.Or):
            out = []
            for v in node.values:
                r = self.strs(v, sc, depth + 1)
                out += r if r is not None else [DYN]
            return out if any(x != DYN for x in out) else None
        if isinstance(node, ast.Call):
            return self._call_strs(node, sc, depth)
        if isinstance(node, ast.Subscript):
            d = self._dict_node(node.value, sc)
            if d is None:
                return None
            return self._all_strs(self._dict_values(d, node.slice, sc, depth), sc, depth)
        if isinstance(node, ast.Attribute):
            return self._attribute_strs(node, sc, depth)
        if isinstance(node, ast.Name):
            return self._name_strs(node, sc, depth)
        return None

    def _dict_values(self, d, key_node, sc, depth, default=None):
        """The value nodes ``d[key]`` / ``d.get(key, default)`` can be: the one
        entry when the key is known, every entry (and the default) otherwise."""
        key = self.const(key_node, sc, depth + 1)
        everything = [*d.values, *([default] if default is not None else [])]
        if not isinstance(key, str):
            return everything
        for k, v in zip(d.keys, d.values, strict=True):
            if k is None:
                return everything
            if self.const(k, sc, depth + 1) == key:
                return [v]
        return [default] if default is not None else everything

    def _all_strs(self, nodes, sc, depth):
        out = []
        for v in nodes:
            r = self.strs(v, sc, depth + 1)
            if r is None:
                return None
            out += r
        return out or None

    def _fstring(self, node, sc, depth):
        outs = [""]
        for v in node.values:
            if isinstance(v, ast.Constant):
                outs = [o + str(v.value) for o in outs]
                continue
            inner = self.strs(v.value, sc, depth + 1) if isinstance(v, ast.FormattedValue) else None
            if inner and len(inner) * len(outs) <= _MAX_ALTERNATIVES:
                outs = [o + i for o in outs for i in inner]
            else:
                outs = [o + DYN for o in outs]
        return outs

    def _call_strs(self, node, sc, depth):
        f = node.func
        if isinstance(f, ast.Attribute) and f.attr == "join":
            sep = self.strs(f.value, sc, depth + 1)
            elts = self.seq(node.args[0], sc, depth + 1) if node.args else None
            if sep and len(sep) == 1 and elts is not None and all(isinstance(e, str) for e in elts):
                return [sep[0].join(elts)]
            return None
        if isinstance(f, ast.Attribute) and f.attr == "get" and len(node.args) == 2:
            d = self._dict_node(f.value, sc)
            if d is not None:
                return self._all_strs(self._dict_values(d, node.args[0], sc, depth, node.args[1]),
                                      sc, depth)
        key = ("ret", id(node))
        if key in self._busy:
            return None
        self._busy.add(key)
        try:
            out = []
            for fn_scope in self.index.defs_for(node, sc):
                with self.entering(node, sc, fn_scope):
                    for rv in self._live(_returns(fn_scope.node), fn_scope):
                        r = self.strs(rv, fn_scope, depth + 1)
                        if r is None:
                            return None
                        out += r
            return out or None
        finally:
            self._busy.discard(key)

    def _name_strs(self, node, sc, depth):
        name = node.id
        vals, owner = sc.lookup(name, "assigns")
        loops, loop_owner = sc.lookup(name, "loops")
        b = self._binding(name, sc)
        if b is not None:
            if b[0] == "const":
                return [b[1]] if isinstance(b[1], str) else None
            return self.strs(b[1], b[2], depth + 1)
        if self.strict:
            if vals is None and owner is not None:
                raise _NeedAxis("param", owner, name)
            if loops and not vals:
                raise _NeedAxis("loop", loop_owner, name)
        if vals is None and owner is not None:
            return self._param_strs(owner, name, depth)
        if vals is None:
            found = self.index.global_value(name, sc.file)
            if found:
                return self.strs(found[0], found[1], depth + 1)
        out = []
        for v in self._live(vals or [], owner):
            r = self.strs(v, owner, depth + 1)
            if r is None:
                return None
            out += r
        if loops and not vals:
            for iterable, idx in loops:
                elts = self.seq(iterable, loop_owner, depth + 1)
                if elts is None:
                    return None
                for e in elts:
                    if idx is not None:
                        e = e[idx] if isinstance(e, (tuple, list)) and idx < len(e) else None
                    if not isinstance(e, str):
                        return None
                    out.append(e)
        return out or None

    def _param_sources(self, owner, name):
        """Every value a parameter can take: its default plus the matching
        argument of each call in the repo. -> ([(node, scope)], all found)."""
        fn = owner.node
        if not isinstance(fn, _DEFS):
            return [], False
        defaults = _defaults(fn)
        out, complete = [], True
        if name in defaults:
            out.append((defaults[name], owner.parent or owner))
        calls = self.index.calls_of(owner)
        if not calls and name not in defaults:
            return [], False
        for call, csc in calls:
            node = _argument(call, fn, name)
            if node is None:
                complete = complete and name in defaults
            else:
                out.append((node, csc))
        return out, complete

    def _param_strs(self, owner, name, depth):
        key = ("p", id(owner), name)
        if key in self._busy:
            return None
        self._busy.add(key)
        try:
            sources, complete = self._param_sources(owner, name)
            out = []
            for node, nsc in sources:
                if isinstance(node, ast.Constant) and node.value is None:
                    continue
                r = self.strs(node, nsc, depth + 1)
                out += r if r is not None else [DYN]
            if not complete:
                out.append(DYN)
            return out if any(x != DYN for x in out) else None
        finally:
            self._busy.discard(key)

    # ---- sequences of constants: list of python values, or None

    def seq(self, node, sc, depth=0):
        if node is None or depth > _MAX_DEPTH:
            return None
        if isinstance(node, (ast.Tuple, ast.List, ast.Set)):
            out = []
            for e in node.elts:
                if isinstance(e, ast.Starred):
                    inner = self.seq(e.value, sc, depth + 1)
                    if inner is None:
                        return None
                    out += inner
                    continue
                v = self.const(e, sc, depth + 1)
                if v is None:
                    return None
                out.append(v)
            return out
        if isinstance(node, ast.Dict):
            out = [self.const(k, sc, depth + 1) if k is not None else None for k in node.keys]
            return None if None in out else out
        if isinstance(node, ast.Call):
            f = node.func
            if isinstance(f, ast.Name) and node.args \
                    and f.id in ("tuple", "list", "set", "frozenset", "sorted"):
                return self.seq(node.args[0], sc, depth + 1)
            if isinstance(f, ast.Attribute) and f.attr in ("items", "keys"):
                return self._dict_seq(f, sc, depth)
            return None
        if isinstance(node, ast.BinOp) and isinstance(node.op, (ast.Add, ast.BitOr)):
            a, b = self.seq(node.left, sc, depth + 1), self.seq(node.right, sc, depth + 1)
            return None if a is None or b is None else a + b
        if isinstance(node, ast.Name):
            b = self._binding(node.id, sc)
            if b is not None:
                if b[0] == "const":
                    return list(b[1]) if isinstance(b[1], (tuple, list)) else None
                return self.seq(b[1], b[2], depth + 1)
            vals, owner = sc.lookup(node.id, "assigns")
            if vals and len(vals) == 1:
                return self.seq(vals[0], owner, depth + 1)
            if vals is None and owner is None:
                found = self.index.global_value(node.id, sc.file)
                if found:
                    return self.seq(found[0], found[1], depth + 1)
            return None
        if isinstance(node, ast.Attribute):
            found = self.index.attribute_value(node, sc.file)
            if found:
                return self.seq(found[0], found[1], depth + 1)
        return None

    def _dict_seq(self, f, sc, depth):
        d = self._dict_node(f.value, sc)
        if d is None:
            return None
        out = []
        for k, v in zip(d.keys, d.values, strict=True):
            key = self.const(k, sc, depth + 1) if k is not None else None
            if key is None:
                return None
            out.append((key, self.const(v, sc, depth + 1)) if f.attr == "items" else key)
        return out

    def _dict_node(self, node, sc):
        """The dict literal ``node`` names, and nothing cleverer."""
        if isinstance(node, ast.Dict):
            return node
        found = None
        if isinstance(node, ast.Name):
            vals, owner = sc.lookup(node.id, "assigns")
            if vals and len(vals) == 1 and isinstance(vals[0], ast.Dict):
                return vals[0]
            if vals or owner is not None:
                return None
            found = self.index.global_value(node.id, sc.file)
        elif isinstance(node, ast.Attribute):
            found = self.index.attribute_value(node, sc.file)
        return found[0] if found and isinstance(found[0], ast.Dict) else None

    def const(self, node, sc, depth=0):
        if isinstance(node, ast.Constant):
            return node.value if isinstance(node.value, (str, int, float, bool)) else None
        if isinstance(node, (ast.Tuple, ast.List)):
            return tuple(self.const(e, sc, depth + 1) for e in node.elts)
        s = self.strs(node, sc, depth + 1)
        return s[0] if s and len(s) == 1 and DYN not in s[0] else None

    def elements(self, node, sc, depth=0):
        """The element NODES of a literal sequence (for loops over plain-data
        instances, whose elements are calls, not constants)."""
        if node is None or depth > _MAX_DEPTH:
            return None
        if isinstance(node, (ast.Tuple, ast.List)):
            if any(isinstance(e, ast.Starred) for e in node.elts):
                return None
            return [(e, sc) for e in node.elts]
        if isinstance(node, ast.BinOp) and isinstance(node.op, ast.Add):
            a, b = self.elements(node.left, sc, depth + 1), self.elements(node.right, sc, depth + 1)
            return None if a is None or b is None else a + b
        if isinstance(node, ast.Name):
            vals, owner = sc.lookup(node.id, "assigns")
            if vals and len(vals) == 1:
                return self.elements(vals[0], owner, depth + 1)
            if vals is None and owner is None:
                found = self.index.global_value(node.id, sc.file)
                if found:
                    return self.elements(found[0], found[1], depth + 1)
        return None

    # ---- table handles: list of table names ("?" = not a literal), or None

    def _is_table_factory(self, call, sc):
        f = call.func
        name = _callee_name(call)
        if name in _TABLE_FACTORIES:
            return True
        if not isinstance(f, ast.Name):
            return False
        imported = self.index.imports.get(sc.file, {}).get(f.id)
        if imported == ("db.connection", "table"):
            return True
        # A parameter every caller fills with `table` (`staged_jobs`' `db`).
        vals, owner = sc.lookup(f.id, "assigns")
        if vals is None and owner is not None:
            sources, complete = self._param_sources(owner, f.id)
            return bool(sources) and complete and all(
                isinstance(n, ast.Name) and (
                    n.id in _TABLE_FACTORIES
                    or self.index.imports.get(nsc.file, {}).get(n.id) == ("db.connection", "table"))
                for n, nsc in sources)
        return False

    def tables(self, node, sc, depth=0):
        if depth > 5 or node is None:
            return None
        if isinstance(node, ast.Await):
            return self.tables(node.value, sc, depth + 1)
        if isinstance(node, ast.Call):
            if node.args and self._is_table_factory(node, sc):
                saved, self.strict = self.strict, True
                try:
                    names = self.strs(node.args[0], sc, depth + 1)
                finally:
                    self.strict = saved
                return sorted({x if DYN not in x else "?" for x in names}) if names else ["?"]
            out = []
            for fn_scope in self.index.defs_for(node, sc):
                with self.entering(node, sc, fn_scope):
                    for rv in self._live(_returns(fn_scope.node), fn_scope):
                        found = self.tables(rv, fn_scope, depth + 1)
                        if found is None:
                            return None
                        out += found
            return sorted(set(out)) or None
        if isinstance(node, ast.Name):
            b = self._binding(node.id, sc)
            if b is not None and b[0] == "node":
                return self.tables(b[1], b[2], depth + 1)
            vals, owner = sc.lookup(node.id, "assigns")
            if not vals:
                return None
            out = []
            for v in self._live(vals, owner):
                found = self.tables(v, owner, depth + 1)
                if found is None:
                    return None
                out += found
            return sorted(set(out)) or None
        return None

    # ---- dict payloads -> ({key: [literal string values]}, complete)

    def payload(self, node, sc, want_values=lambda key: False):
        walker = _Payload(self, want_values)
        walker.walk(node, sc, 0)
        return walker.keys, walker.complete


class _Payload:
    """Follows a dict (or a list of dicts) to its keys. ``complete`` stays True
    only while every key met was a literal, so an absent key is truly absent."""

    def __init__(self, resolver: _Resolver, want_values):
        self.r = resolver
        self.want_values = want_values
        self.keys: dict[str, list[str]] = {}
        self.complete = True

    def add(self, key, value, sc, depth):
        values = self.keys.setdefault(key, [])
        if value is not None and self.want_values(key):
            values += [s for s in self.r.strs(value, sc, depth + 1) or []]

    def walk(self, n, sc, depth):
        if n is None or depth > _MAX_DEPTH + 2:
            self.complete = False
        elif isinstance(n, ast.Constant) and n.value is None:
            pass                                     # `filters=None`, `return None`: no keys
        elif isinstance(n, ast.Dict):
            self._dict(n, sc, depth)
        elif isinstance(n, (ast.List, ast.Tuple)):
            for e in n.elts:
                self.walk(e.value if isinstance(e, ast.Starred) else e, sc, depth + 1)
        elif isinstance(n, (ast.ListComp, ast.GeneratorExp)):
            self.walk(n.elt, sc, depth + 1)
        elif isinstance(n, ast.IfExp):
            self.walk(n.body, sc, depth + 1)
            self.walk(n.orelse, sc, depth + 1)
        elif isinstance(n, ast.BoolOp):
            for v in n.values:
                self.walk(v, sc, depth + 1)
        elif isinstance(n, ast.BinOp) and isinstance(n.op, (ast.BitOr, ast.Add)):
            self.walk(n.left, sc, depth + 1)
            self.walk(n.right, sc, depth + 1)
        elif isinstance(n, ast.Subscript) and isinstance(n.slice, ast.Slice):
            self.walk(n.value, sc, depth + 1)
        elif isinstance(n, ast.DictComp):
            self._dict_comp(n, sc, depth)
        elif isinstance(n, ast.Await):
            self.walk(n.value, sc, depth + 1)
        elif isinstance(n, ast.Call):
            self._call(n, sc, depth)
        elif isinstance(n, ast.Name):
            self._name(n, sc, depth)
        else:
            self.complete = False

    def _dict(self, n, sc, depth):
        for k, v in zip(n.keys, n.values, strict=True):
            if k is None:
                self.walk(v, sc, depth + 1)
                continue
            names = self.r.strs(k, sc, depth + 1)
            if names and all(DYN not in x for x in names):
                for x in names:
                    self.add(x, v, sc, depth)
            else:
                self.complete = False

    def _dict_comp(self, n, sc, depth):
        """``{k: v for k, v in X.items() if k in ALLOWED}`` → ALLOWED; without
        the filter, X's own keys; ``{k: … for k in KEYS}`` → KEYS."""
        gen = n.generators[0]
        allowed = None
        for cond in gen.ifs:
            parts = cond.values if isinstance(cond, ast.BoolOp) and isinstance(cond.op, ast.And) \
                else [cond]
            for c in parts:
                if isinstance(c, ast.Compare) and len(c.ops) == 1 and isinstance(c.ops[0], ast.In) \
                        and isinstance(c.left, ast.Name) and isinstance(n.key, ast.Name) \
                        and c.left.id == n.key.id:
                    allowed = self.r.seq(c.comparators[0], sc, depth + 1)
        if allowed is not None and all(isinstance(x, str) for x in allowed):
            for x in allowed:
                self.add(x, None, sc, depth)
            return
        if isinstance(gen.iter, ast.Call) and isinstance(gen.iter.func, ast.Attribute) \
                and gen.iter.func.attr == "items" and isinstance(n.key, ast.Name):
            self.walk(gen.iter.func.value, sc, depth + 1)
            return
        keys = self.r.seq(gen.iter, sc, depth + 1) if isinstance(n.key, ast.Name) else None
        if keys is not None and all(isinstance(x, str) for x in keys):
            for x in keys:
                self.add(x, None, sc, depth)
        elif keys is not None and all(isinstance(x, tuple) and x and isinstance(x[0], str)
                                      for x in keys):
            for x in keys:              # {c: f(v) for c, v in (("name", …), …)}
                self.add(x[0], None, sc, depth)
        else:
            self.complete = False

    def _call(self, n, sc, depth):
        f = n.func
        if isinstance(f, ast.Name) and f.id == "dict":
            for a in n.args:
                self.walk(a, sc, depth + 1)
            for kw in n.keywords:
                if kw.arg is None:
                    self.walk(kw.value, sc, depth + 1)
                else:
                    self.add(kw.arg, kw.value, sc, depth)
            return
        if isinstance(f, ast.Name) and f.id in ("list", "tuple") and len(n.args) == 1:
            self.walk(n.args[0], sc, depth + 1)
            return
        if isinstance(f, ast.Attribute) and f.attr == "copy" and not n.args:
            self.walk(f.value, sc, depth + 1)
            return
        if isinstance(f, ast.Attribute) and f.attr in ("model_dump", "dict") \
                and isinstance(f.value, ast.Name):
            self._model(n, sc, depth)
            return
        targets = self.r.index.defs_for(n, sc)
        key = ("pret", id(n))
        if not targets or key in self.r._busy:
            self.complete = False
            return
        self.r._busy.add(key)
        try:
            for fn_scope in targets:
                fn = fn_scope.node
                with self.r.entering(n, sc, fn_scope):
                    returns = self.r._live(_returns(fn), fn_scope)
                    if not returns:
                        self.complete = False
                    for rv in returns:
                        self.walk(rv, fn_scope, depth + 1)
        finally:
            self.r._busy.discard(key)

    def _model(self, n, sc, depth):
        fields = self._model_fields(n.func.value.id, sc)
        if fields is None:
            self.complete = False
            return
        excluded = set()
        for kw in n.keywords:
            if kw.arg == "exclude":
                excluded = set(self.r.seq(kw.value, sc, depth + 1) or [])
        for x in fields:
            if x not in excluded:
                self.add(x, None, sc, depth)

    def _model_fields(self, name, sc):
        """Field names of the Pydantic model a parameter is annotated with."""
        annotation, s = None, sc
        while s is not None and annotation is None:
            if isinstance(s.node, _DEFS):
                a = s.node.args
                for p in a.posonlyargs + a.args + a.kwonlyargs:
                    if p.arg == name and p.annotation is not None:
                        annotation = p.annotation
            s = s.parent
        cname = getattr(annotation, "id", None) or getattr(annotation, "attr", None)
        cls = self.r.index.class_scope(cname, sc.file) if cname else None
        if cls is None:
            return None
        out = _annotated_fields(cls.node)
        for base in cls.node.bases:      # one level of inheritance
            bname = getattr(base, "id", None) or getattr(base, "attr", None)
            parent = self.r.index.class_scope(bname, cls.file) if bname else None
            if parent is not None:
                out += _annotated_fields(parent.node)
        return out

    def _name(self, n, sc, depth):
        r = self.r
        vals, owner = sc.lookup(n.id, "assigns")
        b = r._binding(n.id, sc)
        if b is not None:
            if b[0] != "node":
                self.complete = False
                return
            key = ("bound", id(owner), n.id)
            if key in r._busy:
                return
            r._busy.add(key)
            try:
                self.walk(b[1], b[2], depth + 1)
                if vals or (owner is not None and (n.id in owner.subkeys or n.id in owner.keyed)):
                    self._local(n.id, vals or [], owner, sc, depth)
            finally:
                r._busy.discard(key)
            return
        if vals is None and owner is not None:
            self._parameter(n.id, owner, sc, depth)
            return
        if vals is None:
            found = r.index.global_value(n.id, sc.file)
            if found is None:
                self.complete = False
            else:
                self.walk(found[0], found[1], depth + 1)
            return
        self._local(n.id, vals, owner, sc, depth)

    def _parameter(self, name, owner, sc, depth):
        r = self.r
        key = ("pp", id(owner), name)
        if key in r._busy:
            self.complete = False
            return
        r._busy.add(key)
        try:
            sources, complete = r._param_sources(owner, name)
            if not complete or not sources:
                self.complete = False
            for node, nsc in sources:
                if not (isinstance(node, ast.Constant) and node.value is None):
                    self.walk(node, nsc, depth + 1)
            if name in owner.subkeys or name in owner.keyed or name in owner.unknown_mut:
                self._local(name, [], owner, sc, depth)
        finally:
            r._busy.discard(key)

    def _local(self, name, vals, owner, sc, depth):
        r = self.r
        key = ("local", id(owner), name)
        if key in r._busy:
            return
        r._busy.add(key)
        try:
            for v in r._live(vals, owner):
                self.walk(v, owner, depth + 1)
        finally:
            r._busy.discard(key)
        sub, sub_owner = sc.lookup(name, "subkeys")
        for k, nodes in (sub or {}).items():
            for v in r._live(nodes, sub_owner):
                if k == "**":
                    self.walk(v, sub_owner, depth + 1)
                else:
                    self.add(k, v, sub_owner, depth)
        keyed, keyed_owner = sc.lookup(name, "keyed")
        for key_node, v in keyed or []:
            if not r.reachable(v, keyed_owner):
                continue
            names = r.strs(key_node, keyed_owner, depth + 1)
            if names and all(DYN not in x for x in names):
                for x in names:
                    self.add(x, v, keyed_owner, depth)
            else:
                self.complete = False
        s = owner
        while s is not None:
            if name in s.unknown_mut:
                self.complete = False
            s = s.parent


def _annotated_fields(cls):
    return [b.target.id for b in cls.body
            if isinstance(b, ast.AnnAssign) and isinstance(b.target, ast.Name)]


# ── Collection: one CallSite per call, per binding ───────────────────────────


def _arg(call, pos, name):
    for kw in call.keywords:
        if kw.arg == name:
            return kw.value
    if pos is not None and len(call.args) > pos:
        a = call.args[pos]
        return None if isinstance(a, ast.Starred) else a
    return None


def _has_splat(call):
    return any(kw.arg is None for kw in call.keywords) \
        or any(isinstance(a, ast.Starred) for a in call.args)


def _order_is_dynamic(text):
    return any(DYN in part.split(".")[0] for part in postgrest.split_top(text))


class _Collector:
    _MAX_SITES_PER_CALL = 400
    _MAX_AXES_PER_CALL = 2000

    def __init__(self, index: _Index):
        self.index = index
        self.r = _Resolver(index)
        self.sites: dict[CallSite, None] = {}

    # ---- one site

    def _emit(self, call, sc, *, verb, raw, table, via, paged=False):
        r = self.r
        unresolved = set()
        if table is None:
            unresolved.add("table")
        call = self._without_splats(call, sc)
        if _has_splat(call):
            unresolved.add("splat")
        fields: dict = {}
        if verb == "select":
            fields["selects"] = self._selects(_arg(call, 1 if paged else 0, "columns"), sc,
                                              unresolved, default=(Select(),))
            fields["filters"] = self._filters(_arg(call, None if paged else 1, "filters"), sc,
                                              unresolved)
            fields["order"] = self._order(_arg(call, None if paged else 2, "order"), sc, unresolved)
        elif verb in ("insert", "upsert", "update"):
            keys, complete = r.payload(_arg(call, 0, "data"), sc)
            fields["payload"] = tuple(sorted(keys))
            fields["payload_complete"] = complete
            if not complete:
                unresolved.add("payload")
            if verb == "update":
                fields["filters"] = self._filters(_arg(call, 1, "filters"), sc, unresolved)
            if verb == "upsert":
                fields["on_conflict"] = self._on_conflict(_arg(call, 1, "on_conflict"), sc,
                                                          unresolved)
                fields["selects"] = self._selects(_arg(call, None, "columns"), sc, unresolved,
                                                  default=())
        elif verb == "delete":
            fields["filters"] = self._filters(_arg(call, 0, "filters"), sc, unresolved)
        self._add(CallSite(
            file=sc.file, line=call.lineno, symbol=sc.qualname, verb=verb, call=raw, table=table,
            via=via, unresolved=tuple(sorted(unresolved)), **fields))

    def _without_splats(self, call, sc):
        """``select(cols, **_READ)`` with ``_READ`` a dict literal → the same
        call with its keywords written out."""
        if not any(kw.arg is None for kw in call.keywords):
            return call
        keywords = []
        for kw in call.keywords:
            d = self.r._dict_node(kw.value, sc) if kw.arg is None else None
            if kw.arg is not None:
                keywords.append(kw)
            elif d is not None and all(isinstance(k, ast.Constant) and isinstance(k.value, str)
                                       for k in d.keys):
                keywords += [ast.keyword(arg=k.value, value=v)
                             for k, v in zip(d.keys, d.values, strict=True)]
            else:
                return call
        return ast.copy_location(ast.Call(func=call.func, args=call.args, keywords=keywords), call)

    def _add(self, site):
        self.sites.setdefault(site)

    def _selects(self, node, sc, unresolved, *, default):
        if node is None or (isinstance(node, ast.Constant) and node.value is None):
            return default
        alternatives = self.r.strs(node, sc)
        if alternatives is None:
            unresolved.add("select")
            return ()
        parsed = tuple(dict.fromkeys(postgrest.parse_select(a) for a in alternatives))
        if any(p.dynamic for p in parsed):
            unresolved.add("select")
        return parsed

    def _filters(self, node, sc, unresolved):
        if node is None or (isinstance(node, ast.Constant) and node.value is None):
            return ()
        keys, complete = self.r.payload(node, sc, want_values=postgrest.is_logic_key)
        if not complete:
            unresolved.add("filters")
        refs: dict[ColumnRef, None] = {}
        for key, values in keys.items():
            refs.update(dict.fromkeys(postgrest.parse_filter(key, values)))
        return tuple(refs)

    def _order(self, node, sc, unresolved):
        if node is None or (isinstance(node, ast.Constant) and node.value is None):
            return ()
        alternatives = self.r.strs(node, sc)
        if alternatives is None or any(_order_is_dynamic(a) for a in alternatives):
            unresolved.add("order")
        refs: dict[ColumnRef, None] = {}
        for a in alternatives or []:
            refs.update(dict.fromkeys(postgrest.parse_order(a)))
        return tuple(refs)

    def _on_conflict(self, node, sc, unresolved):
        if node is None:
            return (("id",),)                       # SupabaseTable.upsert's default
        alternatives = self.r.strs(node, sc)
        if alternatives is None or any(DYN in a for a in alternatives):
            unresolved.add("on_conflict")
        return tuple(dict.fromkeys(
            postgrest.parse_on_conflict(a) for a in alternatives or [] if DYN not in a))

    def _rpc(self, call, sc, raw):
        r = self.r
        names = r.strs(call.args[0], sc)
        keys, complete = r.payload(_arg(call, 1, "params"), sc)
        unresolved = set() if complete else {"args"}
        if _has_splat(call):
            unresolved.add("splat")
        literal = [n for n in names or [] if DYN not in n]
        if names is None or len(literal) != len(names):
            unresolved.add("function")
        for name in literal or [None]:
            self._add(CallSite(
                file=sc.file, line=call.lineno, symbol=sc.qualname, verb="rpc", call=raw,
                function=name, args=tuple(sorted(keys)), args_complete=complete,
                unresolved=tuple(sorted(unresolved))))

    # ---- per-caller / per-loop-element expansion

    def _axis(self, need, ctx):
        """The bindings to try for the parameter or loop variable ``need`` names."""
        r, owner = self.r, need.owner
        out = []
        if need.kind == "param":
            for call, csc in self.index.calls_of(owner):
                bound = {**ctx, **r.call_bindings(call, csc, owner)}
                bound.setdefault((id(owner), need.name), ("const", None))
                bound["_chain"] = (*ctx.get("_chain", ()), (call, csc))
                out.append(bound)
        else:
            for iterable, _idx in owner.loops.get(need.name) or []:
                r.ctx = ctx
                with r.lenient():
                    values = r.seq(iterable, owner)
                    nodes = r.elements(iterable, owner) if values is None else None
                for value in values or []:
                    out.append({**ctx, **self._loop_binding(owner, iterable, ("const", value))})
                for node, nsc in nodes or []:
                    out.append({**ctx, **self._loop_binding(owner, iterable, ("node", node, nsc))})
        return out or [{**ctx, (id(owner), need.name): ("const", None)}]

    @staticmethod
    def _loop_binding(owner, iterable, bound):
        """Bind every variable the same ``for`` unpacks, together."""
        out = {}
        for name, loops in owner.loops.items():
            for it, idx in loops:
                if it is not iterable:
                    continue
                if idx is None:
                    out[(id(owner), name)] = bound
                elif bound[0] == "const":
                    value = bound[1]
                    out[(id(owner), name)] = ("const", value[idx] if isinstance(
                        value, (tuple, list)) and idx < len(value) else None)
                else:
                    elts = getattr(bound[1], "elts", None)
                    out[(id(owner), name)] = ("node", elts[idx], bound[2]) \
                        if elts and idx < len(elts) else ("const", None)
        return out

    def _expand(self, handle, sc, call, emit):
        """Resolve the handle. When its table hangs off a parameter or a loop
        variable, try every caller / element, and emit one site per binding
        whose guards can hold. False when the handle is not a table at all."""
        r = self.r
        pending, emitted, axes = [{}], 0, 0
        try:
            while pending:
                if emitted >= self._MAX_SITES_PER_CALL or axes >= self._MAX_AXES_PER_CALL:
                    r.ctx = {}
                    emit(["?"], None)                 # too many bindings to enumerate
                    break
                ctx = pending.pop()
                r.ctx = ctx
                try:
                    tables = r.tables(handle, sc)
                except _NeedAxis as need:
                    axes += 1
                    pending.extend(self._axis(need, ctx))
                    continue
                if tables is None:
                    return False
                chain = ctx.get("_chain", ())
                if not all(r.reachable(c, csc) for c, csc in (*chain, (call, sc))):
                    continue
                via = f"{chain[-1][1].file}:{chain[-1][0].lineno}" if chain else None
                emit(tables, via)
                emitted += 1
            return True
        finally:
            r.ctx = {}

    # ---- the walk

    def collect(self, file):
        module = self.index.modules[file]
        self._visit(module.node, module)

    def _visit(self, owner, sc):
        for n in _own_nodes(owner):
            if isinstance(n, _NESTED):
                self._visit(n, self.index.scopes[id(n)])
            elif isinstance(n, ast.Call):
                self._call(n, sc)

    def _call(self, n, sc):
        f = n.func
        name = _callee_name(n)
        if isinstance(f, ast.Attribute) and f.attr in ("upsert", "insert") and len(n.args) >= 2 \
                and isinstance(n.args[0], ast.Constant) and isinstance(n.args[0].value, str) \
                and self.r.tables(f.value, sc) is None:
            # A seed's thin writer: writer.upsert("schools", {...}, …).
            shim = ast.copy_location(ast.Call(func=f, args=n.args[1:], keywords=n.keywords), n)
            self._emit(shim, sc, verb=f.attr, raw=f.attr, table=n.args[0].value, via=None)
        elif isinstance(f, ast.Attribute) and f.attr in _VERBS:
            self._verb(n, sc, f)
        elif name in _PAGERS and n.args:
            def emit(tables, via):
                for t in tables:
                    self._emit(n, sc, verb="select", raw=name, via=via, paged=True,
                               table=None if t == "?" else t)
            if not self._expand(n.args[0], sc, n, emit):
                emit(["?"], None)
        elif name in _RPCS and n.args:
            self._rpc(n, sc, name)
        elif name in _TABLE_FACTORIES and n.args and not isinstance(n.args[0], ast.Constant):
            # A handle built from a computed name, wherever it ends up being
            # used: unresolved unless every binding of that name is a literal.
            def emit(tables, via):
                if "?" in tables:
                    self._add(CallSite(file=sc.file, line=n.lineno, symbol=sc.qualname,
                                       verb="handle", call=name, unresolved=("table",)))
            self._expand(n, sc, n, emit)

    def _verb(self, n, sc, f):
        verb = _base_verb(f.attr)
        canonical = "select" if verb in _READS else verb

        def emit(tables, via):
            for t in tables:
                self._emit(n, sc, verb=canonical, raw=f.attr, via=via,
                           table=None if t == "?" else t)

        if self._expand(f.value, sc, n, emit):
            return
        # Not a table handle the AST can see. `.insert` / `.update` / `.delete`
        # / `.select` are also list, dict, set, router and selector methods, so
        # only a call shaped like a database call is kept as an unresolved site.
        if _looks_like_db_call(n, f):
            emit(["?"], None)


def _looks_like_db_call(n, f):
    keywords = {kw.arg for kw in n.keywords}
    if f.attr not in ("select", "insert", "update", "delete"):
        return True                                   # upsert, select_with_count, async twins
    if isinstance(f.value, ast.Name) and _HANDLE_NAME.search(f.value.id):
        return True
    if f.attr == "select":
        return bool(keywords & {"columns", "filters", "order"}) or (
            bool(n.args) and isinstance(n.args[0], ast.JoinedStr)) or (
            bool(n.args) and isinstance(n.args[0], ast.Constant)
            and isinstance(n.args[0].value, str) and "/" not in n.args[0].value)
    if f.attr == "insert":
        return len(n.args) == 1 and not keywords      # list.insert takes two
    if f.attr == "update":
        return "filters" in keywords or len(n.args) == 2   # dict.update takes one
    return "filters" in keywords or (len(n.args) == 1 and isinstance(n.args[0], ast.Dict))


# ── Public API ───────────────────────────────────────────────────────────────


def _is_excluded(rel: str, exclude) -> bool:
    return any(fnmatch.fnmatch(rel, pattern) for pattern in exclude)


def source_files(root: Path, exclude=EXCLUDED_PATHS) -> list[tuple[Path, str]]:
    """The files the inventory reads: (path, path relative to ``root``)."""
    out = []
    for path in sorted(Path(root).rglob("*.py")):
        rel = path.relative_to(root)
        if EXCLUDED_DIRS & set(rel.parts) or _is_excluded(rel.as_posix(), exclude):
            continue
        out.append((path, rel.as_posix()))
    return out


def inventory(root: Path | str, *, exclude=EXCLUDED_PATHS) -> list[CallSite]:
    """Every database call under ``root`` (the backend directory)."""
    index = _Index()
    files = []
    for path, rel in source_files(Path(root), exclude):
        index.add(rel, ast.parse(path.read_text(encoding="utf-8"), filename=rel))
        files.append(rel)
    collector = _Collector(index)
    for rel in files:
        if rel not in _DB_LAYER:
            collector.collect(rel)
    return sorted(collector.sites, key=lambda s: (
        s.file, s.line, s.verb, s.table or "", s.function or "", s.via or ""))


def unresolved_pins(sites: list[CallSite]) -> dict[str, int]:
    """``file::symbol::aspect`` -> how many source lines in that function leave
    that aspect unresolved. Line numbers are left out so an unrelated edit
    above a pinned call does not move the pin."""
    lines: dict[str, set[int]] = collections.defaultdict(set)
    for site in sites:
        for aspect in site.unresolved:
            lines[f"{site.file}::{site.symbol}::{aspect}"].add(site.line)
    return {key: len(found) for key, found in sorted(lines.items())}
