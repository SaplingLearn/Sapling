"""Call every SQL function in the exposed schema once, and roll it all back.

Postgres does not check a plpgsql body when the function is created, and it
tracks no dependency from any function body to the columns it names. A
migration can therefore drop or rename a column that a function still reads,
apply cleanly, and leave the function to fail on its first call in production.
Calling each one is the only check that sees inside the bodies.

``run(conn)`` discovers the functions from ``pg_proc`` (never a hand list:
a new function is covered the day its migration lands), calls each inside a
savepoint with dummy arguments chosen by type, and reports per function:

* ``broken``: SQLSTATE class 42 (undefined column / table / function, datatype
  mismatch, ambiguous column, bad ON CONFLICT target). That is drift.
* ``ok``: at least one call ran to the end.
* ``rejected``: every call was refused for another reason (the function
  raised on input it did not like), so its body was not exercised. It has to
  be given arguments it accepts (``ARGUMENTS``) or be listed, with the reason,
  in ``CANNOT_CALL_BLIND``.

Each function is called up to twice: once with typed dummies, and once with
every argument NULL (skipped for a STRICT function, which Postgres would not
run at all). The two take different branches often enough to be worth it.
The limit is real and stated: a branch neither call reaches is not planned,
so a stale name inside it is not seen.

Everything runs inside one transaction that is always rolled back, with a
statement timeout, so a function that writes, locks or deletes leaves nothing.
"""
from __future__ import annotations

from dataclasses import dataclass

#: The embedding width `course_chunks.embedding` is declared with
#: (gemini-embedding-001, 768-d). pg_proc keeps no typmod for an argument, so a
#: `vector` dummy has to be told how wide to be.
VECTOR_DIMENSIONS = 768

_SMOKE = "'schema_drift_smoke'"
#: SQL expression for a dummy argument, by `format_type` name (`<type>` is
#: replaced by the name as the catalog gave it).
DUMMY_BY_TYPE: dict[str, str] = {
    "text": _SMOKE,
    "character varying": _SMOKE,
    "name": f"{_SMOKE}::name",
    "integer": "1",
    "bigint": "1",
    "smallint": "1",
    "numeric": "0.5",
    "double precision": "0.5",
    "real": "0.5",
    "boolean": "false",
    "uuid": "'00000000-0000-4000-8000-000000000000'::uuid",
    "jsonb": "'{}'::jsonb",
    "json": "'{}'::json",
    "bytea": "'\\x00'::bytea",
    "date": "current_date",
    "interval": "interval '1 day'",
    "timestamp with time zone": "now()",
    "timestamp without time zone": "now()::timestamp",
    "text[]": f"array[{_SMOKE}]::text[]",
    "uuid[]": "array['00000000-0000-4000-8000-000000000000']::uuid[]",
    "integer[]": "array[1]::integer[]",
    "vector": f"array_fill(0, array[{VECTOR_DIMENSIONS}])::<type>",
}


def _dummy(type_: str) -> str:
    """``format_type`` qualifies a type that is outside the search_path
    (``extensions.vector``): look it up bare, cast to the name as given."""
    try:
        return DUMMY_BY_TYPE[type_.rsplit(".", 1)[-1]].replace("<type>", type_)
    except KeyError:
        raise KeyError(type_) from None

#: Rows the calls need to get past a foreign key and into the body: one user
#: and one graph node of theirs. Written inside the rolled-back transaction.
#: A statement that fails here fails the test: fix it to match the schema.
SMOKE_ID = "schema_drift_smoke"
SETUP: tuple[str, ...] = (
    f"insert into public.users (id) values ('{SMOKE_ID}') on conflict do nothing",
    "insert into public.graph_nodes (id, user_id, concept_name) "
    f"values ('{SMOKE_ID}', '{SMOKE_ID}', 'smoke') on conflict do nothing",
)

#: SQL expression for an argument, by NAME, tried before the type's dummy.
#: These name the SETUP rows (the text dummy is the same string, so an
#: unlisted `…_user_id` argument lands on the smoke user as well).
DUMMY_BY_NAME: dict[str, str] = {
    "p_user_id": _SMOKE,
    "filter_user_id": _SMOKE,
    "p_node_id": _SMOKE,
}

#: function -> {argument: SQL expression}, for a function that validates its
#: input before it touches a table. Keep each with the reason.
ARGUMENTS: dict[str, dict[str, str]] = {
    # Takes identifiers and builds its UPDATE with format(%I): a made-up table
    # name is an undefined-table error that says nothing about drift.
    "encryption_aad_swap": {
        "p_table": "'users'", "p_column": "'email'", "p_pk_column": "'id'",
    },
    # Refuses anything but a sha256 hex digest and a ttl of 1..3600 seconds.
    "consume_auth_handoff": {"p_jti_hash": "repeat('a', 64)", "p_ttl_sec": "60"},
    # Refuses a reason outside ('ended', 'deleted').
    "discard_tutor_session": {"p_reason": "'ended'"},
    # course_id / offering_id are foreign keys: no course is the valid dummy.
    "stash_tutor_session": {"p_course_id": "null", "p_offering_id": "null",
                            "p_ttl_seconds": "600", "p_tombstone_ttl_seconds": "60",
                            "p_max_entries": "10"},
    # The learning system (20261206174653_learning_system.sql). Each refuses
    # input outside its CHECKs before it touches a table.
    # check_item_reports.reason / .surface are CHECKed enums.
    "check_item_report": {"p_reason": "'unclear'", "p_surface": "'loop'"},
    "check_item_report_quarantine": {"p_reason": "'unclear'", "p_surface": "'loop'"},
    # Refuses a status outside ('approved', 'retired').
    "check_item_review_decide": {"p_status": "'retired'"},
    # Refuses anything but a JSON array of checks; no course = every course
    # (the SETUP node is course-less).
    "learning_evidence_snapshot": {"p_course_id": "null", "p_checks": "'[]'::jsonb"},
    # Re-seals only as a v2 ciphertext.
    "learning_prequestion_guess_reseal": {"p_new": "'enc2:0:smoke'"},
    # Only sessions and tutor_pending_sessions hold a nested ciphertext.
    "encryption_aad_swap_nested": {"p_table": "'sessions'"},
    # Refuses any policy but the current one, an input hash that is not a
    # sha256 hex digest and a model label that is not provider:model. The
    # smoke user has no enrollment, so the call ends at the ownership answer;
    # test_checklist_budget_db.py drives admission end to end.
    "checklist_budget_admit": {
        "p_input_hash": "repeat('a', 64)",
        "p_policy": "'checklist-50k-3x8192-v2'",
        "p_models": "array['anthropic:claude-haiku-5-5']::text[]",
    },
    # The envelope: a plan of exactly these arrays.
    "learning_evidence_void_commit": {
        "p_plan": "jsonb_build_object('edges', '[]'::jsonb, 'mirrors', '[]'::jsonb, "
                  "'misconceptions', '[]'::jsonb, 'nodes', '[]'::jsonb, "
                  "'state_rows', '[]'::jsonb, 'states_expected', '[]'::jsonb, "
                  "'voids', '[]'::jsonb)",
    },
}

#: function -> why no blind call can run it to the end. Listed functions are
#: still called (a class-42 error still fails); an entry whose function now
#: runs clean, or no longer exists, fails the test so the list cannot rot.
CANNOT_CALL_BLIND: dict[str, str] = {
    # Past the envelope it refuses a plan whose members do not form one
    # evidence transaction (events, state rows and the nodes they name must
    # agree), so a blind plan cannot reach the writes. The evidence path's
    # integration tests (test_learning_evidence_transaction_db.py) commit real plans.
    "learning_evidence_commit": "a plan must be one consistent evidence transaction",
}

_STASH = (
    "select public.stash_tutor_session(p_session_id => '{sid}', p_user_id => '" + SMOKE_ID + "', "
    "p_mode => 'socratic', p_topic => 't', p_course_id => null, p_offering_id => null, "
    "p_use_shared_context => false, p_assistant_reply => 'hi', p_graph_update => '{{}}'::jsonb, "
    "p_ttl_seconds => 600, p_tombstone_ttl_seconds => 60, p_max_entries => 10)"
)
_MATERIALIZE = (
    "select count(*) from public.materialize_tutor_session(p_session_id => '{sid}', "
    "p_user_id => '" + SMOKE_ID + "', p_ttl_seconds => 600, p_tombstone_ttl_seconds => 60, "
    "p_created_at => now())"
)

#: Sequences for the plpgsql state machines, whose later statements a single
#: blind call never reaches (a pending session has to exist before it can be
#: materialised). Every statement must succeed. These add depth; discovery
#: above is what guarantees a NEW function is called at all.
SCENARIOS: dict[str, tuple[str, ...]] = {
    "tutor session: stash, then materialise": (
        _STASH.format(sid="smoke-1"), _MATERIALIZE.format(sid="smoke-1")),
    "tutor session: stash, discard, then materialise the tombstone": (
        _STASH.format(sid="smoke-2"),
        "select public.discard_tutor_session(p_session_id => 'smoke-2', p_user_id => '"
        + SMOKE_ID + "', p_reason => 'ended', p_only_if_pending => true, p_ttl_seconds => 600)",
        _MATERIALIZE.format(sid="smoke-2")),
    "lease: claim, renew, release": (
        "select public.claim_lease(p_key => 'smoke', p_holder => 'h', p_ttl_sec => 30)",
        "select public.renew_lease(p_key => 'smoke', p_holder => 'h', p_ttl_sec => 30)",
        "select public.release_lease(p_key => 'smoke', p_holder => 'h')"),
    "auth handoff: consumed twice": (
        "select public.consume_auth_handoff(p_jti_hash => repeat('b', 64), p_ttl_sec => 60)",
        "select public.consume_auth_handoff(p_jti_hash => repeat('b', 64), p_ttl_sec => 60)"),
}

_DISCOVER = """
select p.proname as name, p.proisstrict as strict,
       coalesce(p.proargnames, '{}') as arg_names, p.proargmodes::text[] as arg_modes,
       array(select format_type(t.oid, null)
               from unnest(p.proargtypes) with ordinality t(oid, ord) order by t.ord) as arg_types,
       pg_get_function_identity_arguments(p.oid) as signature
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = %(schema)s
   and p.prokind = 'f'                              -- not a procedure, aggregate or window
   and p.prorettype <> 'trigger'::regtype           -- a trigger function cannot be called
   and not exists (                                 -- not an extension's (pgvector lives in public)
       select 1 from pg_depend d
        where d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e')
 order by p.proname, p.oid
"""


@dataclass(frozen=True)
class Call:
    sql: str
    sqlstate: str | None = None      # None: ran to the end
    message: str = ""

    @property
    def broken(self) -> bool:
        return self.sqlstate is not None and self.sqlstate.startswith("42")


@dataclass(frozen=True)
class Result:
    function: str                    # name(identity arguments)
    name: str
    calls: tuple[Call, ...]
    #: Set when the function could not be called at all (an argument type
    #: with no dummy): the message says what to add.
    problem: str | None = None
    #: A SETUP statement or a SCENARIOS sequence, not a discovered function:
    #: hand-written, so any error fails it.
    scripted: bool = False

    @property
    def status(self) -> str:
        if self.problem or any(c.broken for c in self.calls):
            return "broken"
        if self.scripted:
            return "ok" if all(c.sqlstate is None for c in self.calls) else "rejected"
        return "ok" if any(c.sqlstate is None for c in self.calls) else "rejected"

    def render(self) -> str:
        if self.problem:
            return f"{self.function}: {self.problem}"
        lines = [f"{self.function}: {self.status}"]
        for c in self.calls:
            if c.sqlstate is not None:
                lines.append(f"    {c.sqlstate} {c.message}\n      {c.sql}")
        return "\n".join(lines)


def input_arguments(arg_names: list[str], arg_modes: list[str] | None,
                    arg_types: list[str]) -> list[tuple[str, str]]:
    """(name, type) of each input argument, in call order."""
    modes = arg_modes or ["i"] * len(arg_types)
    names = list(arg_names) + [""] * (len(modes) - len(arg_names))
    inputs = [n for n, m in zip(names, modes, strict=True) if m in ("i", "b", "v")]
    return list(zip(inputs, arg_types, strict=True))


def build_calls(name: str, arguments: list[tuple[str, str]], *, strict: bool,
                schema: str = "public") -> list[str]:
    """The SELECTs that call one function: typed dummies, then all-NULL.
    Raises ``KeyError(type)`` for an argument type with no dummy."""
    overrides = ARGUMENTS.get(name, {})

    def render(values: list[str]) -> str:
        passed = ", ".join(f'"{arg}" => {value}' if arg else value
                           for (arg, _), value in zip(arguments, values, strict=True))
        return f'select count(*) from "{schema}"."{name}"({passed}) as smoke'

    typed = [overrides.get(arg) or DUMMY_BY_NAME.get(arg) or _dummy(type_)
             for arg, type_ in arguments]
    calls = [render(typed)]
    if arguments and not strict:
        calls.append(render([overrides.get(arg) or f"null::{type_}" for arg, type_ in arguments]))
    return calls


def _isolated(conn, statements) -> tuple[Call, ...]:
    """Run statements in one savepoint that is always rolled back, so the next
    function starts from the same rows. Stops at the first error (the
    savepoint is aborted from there on)."""
    import psycopg

    calls = []
    try:
        with conn.transaction(force_rollback=True):
            for sql in statements:
                calls.append(_call_raising(conn, sql))
    except psycopg.Error as exc:
        calls.append(_failed(statements[len(calls)], exc))
    return tuple(calls)


def _call_raising(conn, sql: str) -> Call:
    conn.execute(sql)
    return Call(sql)


def _failed(sql: str, exc) -> Call:
    message = (exc.diag.message_primary or str(exc)).strip()
    if exc.diag.context:
        message += f" [{exc.diag.context.strip().splitlines()[0]}]"
    return Call(sql, exc.sqlstate or "?????", message)


def run(conn, schema: str = "public") -> list[Result]:
    """Call every function of ``schema``; nothing it does survives."""
    import psycopg
    from psycopg.rows import dict_row

    results = []
    with conn.transaction(force_rollback=True):
        conn.execute("set local statement_timeout = '15s'")
        conn.execute("set local lock_timeout = '5s'")
        for sql in SETUP:
            try:
                with conn.transaction():
                    conn.execute(sql)
            except psycopg.Error as exc:
                results.append(Result("setup", "setup", (_failed(sql, exc),), scripted=True))
        with conn.cursor(row_factory=dict_row) as cur:
            cur.execute(_DISCOVER, {"schema": schema})
            functions = cur.fetchall()
        for fn in functions:
            label = f"{fn['name']}({fn['signature']})"
            arguments = input_arguments(fn["arg_names"], fn["arg_modes"], fn["arg_types"])
            try:
                statements = build_calls(fn["name"], arguments, strict=fn["strict"], schema=schema)
            except KeyError as exc:
                results.append(Result(label, fn["name"], (), problem=(
                    f"no dummy value for argument type {exc.args[0]!r}: add one to "
                    "DUMMY_BY_TYPE in tests/schema_drift/function_smoke.py")))
                continue
            calls = tuple(c for sql in statements for c in _isolated(conn, [sql]))
            results.append(Result(label, fn["name"], calls))
        for title, statements in SCENARIOS.items():
            results.append(Result(f"scenario: {title}", title,
                                  _isolated(conn, list(statements)), scripted=True))
    return results


def failures(results: list[Result]) -> list[str]:
    """What the test asserts is empty: broken functions, functions no call
    could run, failed setup or scenarios, and list entries that are no longer
    true."""
    here = "tests/schema_drift/function_smoke.py"
    out = []
    seen = set()
    for r in results:
        if r.scripted:
            if r.status != "ok":
                out.append(f"{r.render()}\n  -> a hand-written statement no longer runs: if the "
                           f"schema changed on purpose, update it in {here}; otherwise the "
                           "function it calls is broken")
            continue
        seen.add(r.name)
        listed = r.name in CANNOT_CALL_BLIND
        if r.status == "broken":
            out.append(
                f"{r.render()}\n  -> the function names something the schema does not have: "
                "add a migration that replaces the function, or restore what it reads")
        elif r.status == "rejected" and not listed:
            out.append(
                f"{r.render()}\n  -> no call ran to the end, so the body was not checked: give it "
                "arguments it accepts (ARGUMENTS) or list it in CANNOT_CALL_BLIND with the "
                f"reason ({here})")
        elif r.status == "ok" and listed:
            out.append(f"{r.function}: listed in CANNOT_CALL_BLIND but now runs: delete the entry")
    for name in sorted(set(CANNOT_CALL_BLIND) - seen):
        out.append(f"{name}: listed in CANNOT_CALL_BLIND but no such function: delete the entry")
    for name in sorted(set(ARGUMENTS) - seen):
        out.append(f"{name}: has ARGUMENTS but no such function exists: delete the entry")
    return out
