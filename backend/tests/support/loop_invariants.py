"""What the loop invariant suite shares with other tests (#927)."""

from __future__ import annotations

import ast
import pathlib
import re


BACKEND = pathlib.Path(__file__).resolve().parents[2]

FORBIDDEN_IMPORT_ROOTS = ("agents", "pydantic_ai", "google", "db")

# spec §8.9: encrypted learning columns — never UNIQUE, never a PostgREST filter
ENCRYPTED_LEARNING_COLUMNS = (
    "prompt",
    "reference_answer",
    "rubric_json",
    "common_wrong_json",
    "options_json",
    "correct_option",
    "canonical_answer",
    "final_answer",  # A34 (PKG-06's reopen of PKG-04)
    "evidence_text",
    "close_json",
    "loop_brief",
    "surface_context",  # A140: check_items.surface_context (the item's scenario label)
    "guess_json",  # A138: learning_prequestions.guess_json (a prequestion guess)
    "reply_text",  # A139: learning_self_explanations.reply_text (a self-explanation reply)
)
_FILTER_ON_ENCRYPTED = re.compile(
    r"[\"'](?:%s)[\"']\s*:\s*f?[\"'](?:eq|neq|in|like|ilike)\."
    % "|".join(ENCRYPTED_LEARNING_COLUMNS)
)


def _imports_of(path: pathlib.Path) -> list[str]:
    """Top-level names of every module `path` imports, plus everything the
    `learning` modules it imports pull in, transitively. It parses with ast, so
    comma lists (`import math, db.connection`), relative imports, and imports
    inside functions all count. A pure module therefore cannot reach `db`
    through `learning.gate` or `learning.learner_state`. `path` lives in the
    `learning` package, so its parent's parent is the import root."""
    root = path.parent.parent
    roots: list[str] = []
    seen: set[pathlib.Path] = set()
    todo = [path]
    while todo:
        current = todo.pop()
        if current in seen:
            continue
        seen.add(current)
        for module in _modules_imported_by(current, root):
            roots.append(module.split(".")[0])
            todo.extend(_learning_files(module, root))
    return list(dict.fromkeys(roots))


def _modules_imported_by(path: pathlib.Path, root: pathlib.Path) -> list[str]:
    """Absolute dotted names `path` imports. `from X import name` yields both
    X and X.name, because `name` may be a submodule."""
    modules: list[str] = []
    for node in ast.walk(ast.parse(path.read_text())):
        if isinstance(node, ast.Import):
            modules += [alias.name for alias in node.names]
        elif isinstance(node, ast.ImportFrom):
            if node.level:
                base = path.parent
                for _ in range(node.level - 1):
                    base = base.parent
                package = ".".join(base.relative_to(root).parts)
                module = ".".join(part for part in (package, node.module) if part)
            else:
                module = node.module or ""
            modules.append(module)
            modules += [f"{module}.{alias.name}" for alias in node.names]
    return modules


def _learning_files(module: str, root: pathlib.Path) -> list[pathlib.Path]:
    """Source files importing `module` executes, if it is in the `learning`
    package: each package `__init__.py` on the way down, then the module."""
    parts = module.split(".")
    if parts[0] != "learning":
        return []
    files = [root.joinpath(*parts[:i], "__init__.py") for i in range(1, len(parts) + 1)]
    files.append(root.joinpath(*parts).with_suffix(".py"))
    return [f for f in files if f.is_file()]


# spec §13 A123: learning_evidence_voids (the append-only void record) is written
# only by the void branch of the same single writer, inside its transaction RPC.
GRAPH_TABLES = (
    "graph_nodes", "graph_edges", "node_mastery_events", "learner_state", "learning_evidence_voids",
)
GRAPH_WRITER = "services/graph_service.py"
GRAPH_WRITER_FUNCS = (
    "apply_graph_update", "_apply_evidence", "_calculate_evidence", "_apply_void", "_calculate_void",
    # #118 (spec §13 A149): the single writer's topology upserts moved into its
    # phase helpers; each is still reached only from apply_graph_update
    "_upsert_new_nodes", "_upsert_new_edges",
    # main's audit L6 (merged 2026-12-06): a new node's non-zero starting
    # mastery is set as the service role, since the student's token may not
    # write the mastery columns. Reached only from _upsert_new_nodes, on the
    # row that call created; every caller passes 0.0 today.
    "_set_initial_mastery",
)
GRAPH_ENTRY = GRAPH_WRITER_FUNCS[0]
# Writers that name neither table() nor write_state at a call site, so the
# halves below cannot see a second caller: reachable only via GRAPH_ENTRY —
# each from exactly one function of the writer file.
GRAPH_PRIVATE_WRITERS = GRAPH_WRITER_FUNCS[1:]
GRAPH_PRIVATE_CALLER = {
    "_apply_evidence": GRAPH_ENTRY,
    "_calculate_evidence": "_apply_evidence",
    "_apply_void": GRAPH_ENTRY,  # A123: the void + recompute branch
    "_calculate_void": "_apply_void",
    "_upsert_new_nodes": GRAPH_ENTRY,  # #118's phase helpers (A149)
    "_upsert_new_edges": GRAPH_ENTRY,
    "_set_initial_mastery": "_upsert_new_nodes",
}

# spec §13 A142: inside the writer file, the sanctioned graph-table writes are
# exactly these (table, method, enclosing def) — never "anything in the file".
# Evidence, the journal, learner_state and voids are written only by the
# transaction RPCs behind apply_graph_update (pinned above), which name no
# table() at all, so no table() write of node_mastery_events or learner_state
# is sanctioned here.
GRAPH_WRITER_SANCTIONED = frozenset({
    # the single writer's topology upserts, in its #118 phase helpers (reached
    # only from apply_graph_update: GRAPH_PRIVATE_CALLER, spec §13 A149)
    ("graph_nodes", "upsert", "_upsert_new_nodes"),
    ("graph_edges", "upsert", "_upsert_new_edges"),
    # a just-created node's starting mastery (main's audit L6; see
    # GRAPH_WRITER_FUNCS): conditional on the row being untouched
    ("graph_nodes", "update", "_set_initial_mastery"),
    # a student deletes one of their own concept nodes (owner-scoped): its
    # edges, then the node. ON DELETE CASCADE removes that node's
    # learner_state, journal, void and misconception rows in the same
    # statement, so no kept node ever loses evidence and nothing is left
    # half-written.
    ("graph_edges", "delete", "delete_node"),
    ("graph_nodes", "delete", "delete_node"),
    # the one-off duplicate-concept merge (scripts/merge_duplicate_concepts.py,
    # 2026-12-11) moves a duplicate's edges onto the concept it merges into,
    # just before delete_node(duplicate): topology only, no node, belief or
    # evidence (a duplicate with evidence of its own is never merged)
    ("graph_edges", "update", "repoint_node_edges"),
    ("graph_edges", "delete", "repoint_node_edges"),
    # the per-node colour override: a display column no learning reader reads
    ("graph_nodes", "update", "update_node_color"),
})
# learning/learner_state.py is the learner_state table-access module (spec §2).
# It has no evidence writer: the unconditional write_state upsert was never
# called after ADR 0037's transaction RPC and was removed (spec §13 A142).
# PKG-14 (spec §13 A79): its one write — an UPDATE of the four derived columns
# inside write_metrics, called only by the nightly metrics script (the last
# block of inv_01 pins its callers). Nothing else in that module may write.
LEARNER_STATE_MODULE = "learning/learner_state.py"
LEARNER_STATE_METRICS_WRITE = ("learner_state", "update", "write_metrics")
LEARNER_STATE_SANCTIONED = (LEARNER_STATE_METRICS_WRITE,)
#: (file, table, method, enclosing def) for every sanctioned graph-table write
SANCTIONED_GRAPH_WRITES = {
    (GRAPH_WRITER, *w) for w in GRAPH_WRITER_SANCTIONED
} | {(LEARNER_STATE_MODULE, *w) for w in LEARNER_STATE_SANCTIONED}
#: main's graph ops scripts (#803, #847): staff-run, dry-run by default. Their
#: writes go through apply_graph_update (edges) and graph_service.delete_node
#: (junk nodes); what they touch directly is (file, table, method, def):
#: paged reads that hand the table to a page_all imported in function scope
#: (method None: the canonical-page_all exemption is module-level only), and
#: the edge backfill's --rollback, which deletes exactly the edge rows its own
#: manifest recorded (topology only: no node, belief or evidence).
SANCTIONED_OPS_SCRIPT_GRAPH_USES = frozenset({
    ("scripts/backfill_concept_edges.py", "graph_edges", None, "_user_edges"),
    ("scripts/backfill_concept_edges.py", "graph_nodes", None, "main"),
    ("scripts/backfill_concept_edges.py", "graph_edges", "delete", "_rollback"),
    ("scripts/prune_junk_concepts.py", "graph_nodes", None, "main"),
    ("scripts/merge_duplicate_concepts.py", "graph_nodes", None, "run"),
})

#: the sync reads and main's async-seam twins (#117, db/async_connection.py)
GRAPH_TABLE_READ_METHODS = ("select", "select_with_count", "aselect", "aselect_with_count")
INV01_EXEMPT_PREFIXES = ("tests/", "venv/", "db/archive/", "db/e2e_checks/")


def _application_py_files():
    for path in sorted(BACKEND.rglob("*.py")):
        rel = path.relative_to(BACKEND).as_posix()
        if rel.startswith(INV01_EXEMPT_PREFIXES) or path.name.startswith("seed_"):
            continue
        yield rel, path


def _canonical_page_all(
    tree: ast.Module, parents: dict[ast.AST, ast.AST],
    page_all: str = "page_all", module: str = "db.connection",
) -> bool:
    """Trust only the unaliased, unshadowed db.connection read helper (or,
    with `page_all="apage_all", module="db.async_connection"`, its async twin:
    main's #117 paged read, whose only handle operation is aselect_with_count).

    Reject every other binding or escaped reference conservatively, across all
    scopes. This exemption is not a general ability to pass graph handles to a
    function named page_all, nor an additional allowed method on those handles.
    """
    imports = [
        alias
        for node in tree.body
        if isinstance(node, ast.ImportFrom)
        and node.module == module and node.level == 0
        for alias in node.names
        if alias.name == page_all and alias.asname is None
    ]
    if len(imports) != 1:
        return False
    trusted_import = imports[0]
    for node in ast.walk(tree):
        if isinstance(node, ast.Name) and node.id == page_all:
            parent = parents.get(node)
            if not (
                isinstance(node.ctx, ast.Load)
                and isinstance(parent, ast.Call) and parent.func is node
            ):
                return False
        elif isinstance(node, ast.alias):
            bound = node.asname or node.name.split(".")[0]
            if node.name == "*" or (bound == page_all and node is not trusted_import):
                return False
        elif isinstance(node, ast.arg) and node.arg == page_all:
            return False
        elif isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
            if node.name == page_all:
                return False
        elif isinstance(node, (ast.ExceptHandler, ast.MatchAs, ast.MatchStar)):
            if node.name == page_all:
                return False
        elif isinstance(node, ast.MatchMapping) and node.rest == page_all:
            return False
    return True


def _graph_table_uses(source: str) -> list[tuple[int, str, str | None, str | None]]:
    """(line, table, method, enclosing def) for every `table("<graph table>")`
    call in `source`, bare or as `<module>.table(...)`, any quote style.
    `method` is the attribute called on the result (`select`, `upsert`, …),
    or None when the result is bound to a name, passed on, or returned:
    anything that is not a direct read counts. The sole wrapper exception is a
    direct first argument to the canonical imported page_all: its only handle
    operation is select_with_count. The regex half of inv_01 sees
    only a direct `.insert(`/`.update(`/`.upsert(` chain in double quotes, so
    `t = table("graph_nodes"); t.insert(...)` and `.delete(` passed it."""
    tree = ast.parse(source)
    parents: dict[ast.AST, ast.AST] = {}
    for node in ast.walk(tree):
        for child in ast.iter_child_nodes(node):
            parents[child] = node
    canonical_page_all = _canonical_page_all(tree, parents)
    canonical_apage_all = _canonical_page_all(tree, parents, "apage_all", "db.async_connection")
    uses = []
    for node in ast.walk(tree):
        if not isinstance(node, ast.Call) or not node.args:
            continue
        func = node.func
        name = func.id if isinstance(func, ast.Name) else getattr(func, "attr", None)
        arg = node.args[0]
        if name != "table" or not isinstance(arg, ast.Constant) or arg.value not in GRAPH_TABLES:
            continue
        method = None
        parent = parents.get(node)
        if isinstance(parent, ast.Attribute):
            # called on the spot, or the bound method handed to a hop
            # (`await run_in_threadpool(table("graph_nodes").select, ...)`,
            # main's #117 idiom): either way that one method is the use
            method = parent.attr
        elif (
            canonical_page_all
            and isinstance(parent, ast.Call)
            and isinstance(parent.func, ast.Name) and parent.func.id == "page_all"
            and parent.args and parent.args[0] is node
        ):
            method = "select_with_count"
        elif (
            canonical_apage_all
            and isinstance(parent, ast.Call)
            and isinstance(parent.func, ast.Name) and parent.func.id == "apage_all"
            and parent.args and parent.args[0] is node
        ):
            method = "aselect_with_count"
        enclosing = None
        up = parents.get(node)
        while up is not None:
            if isinstance(up, (ast.FunctionDef, ast.AsyncFunctionDef)):
                enclosing = up.name
                break
            up = parents.get(up)
        uses.append((node.lineno, arg.value, method, enclosing))
    return uses


def _graph_table_offenders(rel: str, source: str) -> list[str]:
    """inv_01's ast half for one file, the writer file included: every
    graph-table handle must be a direct read, except the exact
    SANCTIONED_GRAPH_WRITES (file, table, method, enclosing def)."""
    offenders = []
    for line, tbl, method, enclosing in _graph_table_uses(source):
        if method in GRAPH_TABLE_READ_METHODS:
            continue
        if (rel, tbl, method, enclosing) in SANCTIONED_GRAPH_WRITES:
            continue
        if (rel, tbl, method, enclosing) in SANCTIONED_OPS_SCRIPT_GRAPH_USES:
            continue
        use = f".{method}(" if method else "a handle that is not a direct read"
        offenders.append(f"{rel}:{line} uses table({tbl!r}) for {use}; only reads allowed")
    return offenders


def _private_writer_offenders(rel: str, source: str) -> list[str]:
    """inv_01: every reference to a GRAPH_PRIVATE_WRITERS function — a call,
    an import, an attribute, a getattr string — must sit inside
    GRAPH_ENTRY's body in the writer file. `_apply_evidence` writes
    learner_state, graph_nodes and node_mastery_events, so a second caller
    would be a second entry point the table/write_state halves cannot see."""
    tree = ast.parse(source)
    entry = [
        (fn.lineno, fn.end_lineno, fn.name)
        for fn in tree.body
        if rel == GRAPH_WRITER and isinstance(fn, ast.FunctionDef)
        and fn.name in set(GRAPH_PRIVATE_CALLER.values())
    ]
    offenders = []
    for node in ast.walk(tree):
        if isinstance(node, ast.Name):
            name = node.id
        elif isinstance(node, ast.Attribute):
            name = node.attr
        elif isinstance(node, ast.alias):
            name = node.name.rsplit(".", 1)[-1]
        elif isinstance(node, ast.Constant) and isinstance(node.value, str):
            name = node.value
        else:
            continue
        if name not in GRAPH_PRIVATE_WRITERS:
            continue
        caller = GRAPH_PRIVATE_CALLER[name]
        if any(lo <= node.lineno <= hi and fn == caller for lo, hi, fn in entry):
            continue
        offenders.append(
            f"{rel}:{node.lineno} references {name} outside {GRAPH_WRITER}::{GRAPH_ENTRY}"
        )
    return offenders


LEGACY_MASTERY_SYMBOLS = ("mastery_delta", "MASTERY_DELTA_PER", "get_mastery_tier")
