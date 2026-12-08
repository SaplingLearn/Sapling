"""The access matrix: which (persona, route) pairs must be refused, and what a
response means. Pure: no HTTP, no app imports, so the hermetic suite tests it
whole (`tests/test_sec_range_matrix.py`); `sec_range.__main__` does the I/O.

It complements `tests/cross_user_matrix.py` (the in-process #115 matrix: one
classmate against the other, body-level checks, `db_user_scope` modes), which
stays the authority for classmate-vs-classmate access. The range adds what
that lane cannot see: the personas it lacks, sent over HTTP through the real
server running the hardened `sec` profile. Built from the live backend's
OpenAPI schema (served on local/test only), so a new route is probed the day
it lands. Four probes:

* ``outsider``: OUTSIDER (another school, same course code) on every route
  that names an object the VICTIM owns. Must be refused.
* ``unauth``: no session on those routes. Must be refused.
* ``admin``: OUTSIDER on every ``/api/admin/`` route. Must be refused.
* ``inactive``: DELETED and PENDING on their OWN ``{user_id}`` GET routes. A
  deleted or waitlisted account must not use the app's data routes.

Refused = 401, 403 or 404. 2xx/3xx = reached = a finding. 5xx = a finding (the
probe broke the server). Anything else (400, 405, 409, 422, 429) is
inconclusive: the request was turned away before or around the check, so it
says nothing either way, and the report counts it so a run that is mostly
inconclusive is visible as weak.
"""
from __future__ import annotations

import json
import re
from dataclasses import dataclass, field
from typing import Any

from sec_range import personas as p

UNSAFE = ("post", "put", "patch", "delete")
METHODS = ("get", *UNSAFE)

_PARAM = re.compile(r"\{([a-zA-Z_][a-zA-Z0-9_]*)(?::[^}]*)?\}")

REFUSED = "refused"
REACHED = "reached"
SERVER_ERROR = "server_error"
INCONCLUSIVE = "inconclusive"


@dataclass(frozen=True)
class Probe:
    check: str          # outsider | unauth | admin | inactive
    actor: str | None   # persona id, None = no session
    method: str         # lower-case HTTP verb
    template: str       # the OpenAPI path, e.g. /api/notes/{note_id}
    path: str           # the filled path
    owned: tuple[str, ...] = field(default=())  # the owned params it names
    # The operation's REQUIRED query parameters, filled (a user_id one names
    # the victim, as an attacker would), and a minimal JSON body built from
    # its schema: without them FastAPI answers 422 before any access check
    # runs and the probe tests nothing. Hashable, so a Probe stays frozen.
    query: tuple[tuple[str, str], ...] = field(default=())
    body: str | None = None  # JSON text; None = send no body


def path_params(template: str) -> list[str]:
    return _PARAM.findall(template)


def fill(template: str, values: dict[str, str]) -> str:
    return _PARAM.sub(lambda m: values[m.group(1)], template)


def classify(status: int) -> str:
    if status in (401, 403, 404):
        return REFUSED
    if 200 <= status < 400:
        return REACHED
    if status >= 500:
        return SERVER_ERROR
    return INCONCLUSIVE


# ── Request synthesis: just enough to get past validation ───────────────────

_MAX_DEPTH = 6


def _resolve(node: dict, schema: dict) -> dict:
    ref = node.get("$ref")
    if not ref:
        return node
    out: Any = schema
    for part in ref.removeprefix("#/").split("/"):
        out = out.get(part, {}) if isinstance(out, dict) else {}
    return out if isinstance(out, dict) else {}


def _example_string(node: dict, values: dict[str, str], name: str | None) -> str:
    if name in values:
        return values[name]
    fmt = node.get("format")
    if fmt == "date":
        return "2026-03-11"
    if fmt == "date-time":
        return "2026-03-11T12:00:00Z"
    text = "sec-probe"
    lo, hi = node.get("minLength", 0), node.get("maxLength")
    text = text.ljust(lo, "x")
    return text[:hi] if hi is not None else text


def _example_number(node: dict, kind: str) -> int | float:
    lo = node.get("minimum", node.get("exclusiveMinimum", 0))
    n = max(1, lo + (1 if "exclusiveMinimum" in node else 0))
    if "maximum" in node:
        n = min(n, node["maximum"])
    return int(n) if kind == "integer" else float(n)


def example(node: dict, schema: dict, values: dict[str, str], name: str | None = None, depth: int = 0) -> Any:
    """The smallest value `node` (a JSON-schema fragment of the OpenAPI
    document `schema`) accepts. A field named like a known object (`user_id`,
    `note_id`, …) gets that object's id from `values`, so a body that names
    someone names the victim, and such a field is filled even when optional:
    an attacker would send it, and routes that read it off the body (a
    `user_id` the handler then checks) answer 400 without it. Other optional
    properties are left out: each one is another way to be refused for the
    wrong reason."""
    node = _resolve(node, schema)
    if depth > _MAX_DEPTH:
        return None
    if "const" in node:
        return node["const"]
    if node.get("enum"):
        return node["enum"][0]
    for key in ("anyOf", "oneOf"):
        if node.get(key):
            alts = [a for a in node[key] if _resolve(a, schema).get("type") != "null"]
            return example((alts or node[key])[0], schema, values, name, depth + 1)
    if node.get("allOf"):
        merged: dict = {}
        for part in node["allOf"]:
            v = example(part, schema, values, name, depth + 1)
            if isinstance(v, dict):
                merged.update(v)
            else:
                return v
        return merged
    kind = node.get("type")
    if kind == "string" or (kind is None and name in values):
        return _example_string(node, values, name)
    if kind in ("integer", "number"):
        return _example_number(node, kind)
    if kind == "boolean":
        return False
    if kind == "array":
        item = node.get("items") or {}
        return [example(item, schema, values, name, depth + 1) for _ in range(node.get("minItems", 0))]
    if kind == "object" or "properties" in node:
        props = node.get("properties") or {}
        keys = [k for k in props if k in values and k not in node.get("required", [])]
        return {
            key: example(props.get(key, {}), schema, values, key, depth + 1)
            for key in [*node.get("required", []), *keys]
        }
    return None


def request_parts(op: dict, schema: dict, values: dict[str, str]) -> tuple[tuple[tuple[str, str], ...], str | None]:
    """The query parameters to send (the required ones, and any named like a
    known object), filled, and a minimal JSON body for one OpenAPI
    operation. A multipart or other non-JSON body is not built (the
    probe then sends none, and a 422 says so in the inconclusive counts)."""
    query = []
    for prm in op.get("parameters") or []:
        prm = _resolve(prm, schema)
        # Required ones, and optional ones named like a known object: an
        # attacker sends `?user_id=<victim>` whether or not it is required.
        if prm.get("in") == "query" and (prm.get("required") or prm.get("name") in values):
            v = example(prm.get("schema") or {}, schema, values, prm["name"])
            query.append((prm["name"], "" if v is None else str(v).lower() if isinstance(v, bool) else str(v)))
    body = None
    content = (_resolve(op.get("requestBody") or {}, schema).get("content") or {})
    if "application/json" in content:
        body = json.dumps(example(content["application/json"].get("schema") or {}, schema, values))
    return tuple(query), body


def _ordered(probes: list[Probe]) -> list[Probe]:
    # Reads first, then writes, deletes last: a write or delete that wrongly
    # succeeds changes the victim's objects, and every read should see them
    # as seeded.
    rank = {"get": 0, "post": 1, "put": 1, "patch": 1, "delete": 2}
    return sorted(probes, key=lambda pr: rank[pr.method])


# Routes no probe is aimed at, with the reason.
NOT_PROBED: dict[str, str] = {
    "/api/auth/test-login": "mints a session for any user by design; it 404s unless APP_ENV is local or test",
}


def _named_in_request(query: tuple[tuple[str, str], ...], body: str | None,
                      already: tuple[str, ...]) -> tuple[str, ...]:
    """The victim objects a request names in its query or top-level body."""
    names = [k for k, _ in query if k in p.VICTIM_OBJECTS]
    parsed = json.loads(body) if body else None
    if isinstance(parsed, dict):
        names += [k for k in parsed if k in p.VICTIM_OBJECTS]
    return tuple(dict.fromkeys(n for n in names if n not in already))


def plan(schema: dict, *, safe_only: bool = False) -> tuple[list[Probe], dict[str, list[str]]]:
    """Every probe for this schema, plus the coverage gaps: `{param: [route,
    …]}` for routes skipped because a path parameter is in neither
    VICTIM_OBJECTS nor CONTEXT_PARAMS."""
    methods = ("get",) if safe_only else METHODS
    probes: list[Probe] = []
    gaps: dict[str, list[str]] = {}
    known = {**p.CONTEXT_PARAMS, **p.VICTIM_OBJECTS}

    for template, ops in sorted((schema.get("paths") or {}).items()):
        params = path_params(template)
        verbs = [m for m in methods if m in ops]
        if not verbs:
            continue

        if template.startswith("/api/admin/"):
            # Router-level guards answer before any lookup, so placeholders do.
            values = {name: known.get(name, "sec-probe") for name in params}
            for m in verbs:
                q, b = request_parts(ops[m], schema, known)
                probes.append(Probe("admin", p.OUTSIDER, m, template, fill(template, values), query=q, body=b))
            continue

        missing = [name for name in params if name not in known]
        if missing:
            for name in missing:
                gaps.setdefault(name, []).append(template)
            continue
        if template in NOT_PROBED:
            continue
        path = fill(template, known)
        in_path = tuple(name for name in params if name in p.VICTIM_OBJECTS)
        for m in verbs:
            q, b = request_parts(ops[m], schema, known)
            # A route names the victim in its path, its query (`?user_id=`)
            # or its body; any of the three makes it an ownership probe.
            owned = in_path + _named_in_request(q, b, in_path)
            if not owned:
                continue
            probes.append(Probe("outsider", p.OUTSIDER, m, template, path, owned, q, b))
            probes.append(Probe("unauth", None, m, template, path, owned, q, b))

            # A deleted or waitlisted account on its own data.
            if m == "get" and owned == ("user_id",):
                for actor in (p.DELETED, p.PENDING):
                    mine = {**known, "user_id": actor}
                    q2, b2 = request_parts(ops[m], schema, mine)
                    probes.append(Probe("inactive", actor, m, template, fill(template, mine), owned, q2, b2))

    return _ordered(probes), gaps


def control_probes(probes: list[Probe]) -> list[Probe]:
    """The positive control: every GET the outsider sends, as the VICTIM
    sends it (same path, same query). The victim must reach each one with
    its own session, or a refusal of the outsider there proves nothing. Run
    again after every probe, it also proves the attacker's writes and deletes
    changed nothing the victim can read."""
    return [
        Probe("control", p.VICTIM, "get", pr.template, pr.path, pr.owned, pr.query)
        for pr in probes if pr.check == "outsider" and pr.method == "get"
    ]


# (check, METHOD, template) -> why a reach there is by design. A finding the
# team triages as intended goes here with its reason, never silently. An entry
# hides a REACH only: a 5xx on the same route is still reported, and a write
# allowed here is still checked by the post-run control (`sec-survival`).
_PUBLIC_PROFILE = (
    "profiles are viewable anonymously (#134): the viewer's identity decides only how much "
    "is revealed (routes/profile.py::get_public_profile)"
)
ALLOWED: dict[tuple[str, str, str], str] = {
    ("outsider", "GET", "/api/profile/{user_id}"): _PUBLIC_PROFILE,
    ("unauth", "GET", "/api/profile/{user_id}"): _PUBLIC_PROFILE,
    ("inactive", "GET", "/api/profile/{user_id}"): _PUBLIC_PROFILE,
    ("outsider", "GET", "/api/profile/{user_id}/roles"): (
        "roles are profile badges any signed-in student may see (routes/profile.py::get_roles "
        "requires a session, not the owner's)"
    ),
    # These take a user_id on the wire for old clients and ignore it: the
    # SESSION decides who is asking or who a row is attributed to, so the
    # outsider's 200 is about the outsider, not the victim.
    ("outsider", "GET", "/api/profile/username/check"): (
        "the ?user_id= is ignored; 'self' is decided by the session (routes/profile.py::check_username)"
    ),
    ("outsider", "POST", "/api/feedback"): (
        "body.user_id is ignored; the row is the session user's (#134, routes/feedback.py::submit_feedback)"
    ),
    ("outsider", "POST", "/api/issue-reports"): (
        "body.user_id is ignored; the row is the session user's (#134, routes/feedback.py::submit_issue_report)"
    ),
    ("outsider", "DELETE", "/api/learn/sessions/{session_id}"): (
        "a foreign or missing session is an idempotent, unrevealing no-op 200 (#709 review, "
        "services/tutor/sessions.py::delete_session); sec-survival proves the session is still there"
    ),
}


@dataclass
class Result:
    probe: Probe
    status: int
    outcome: str


def summarize(results: list[Result]) -> dict:
    """Per check: how many probes landed in each outcome, plus the status
    codes behind the inconclusive ones (a wall of 422s means the probes'
    bodies, not the access checks, turned the requests away)."""
    by_check: dict[str, dict] = {}
    for r in results:
        bucket = by_check.setdefault(
            r.probe.check,
            {REFUSED: 0, REACHED: 0, SERVER_ERROR: 0, INCONCLUSIVE: 0, "inconclusive_by_status": {}},
        )
        bucket[r.outcome] += 1
        if r.outcome == INCONCLUSIVE:
            codes = bucket["inconclusive_by_status"]
            codes[str(r.status)] = codes.get(str(r.status), 0) + 1
    return by_check


def findings(results: list[Result]) -> tuple[list[dict], int]:
    """The reached and server-error results as finding dicts (the e2e_oracles
    Finding shape), and how many an ALLOWED entry suppressed."""
    out: list[dict] = []
    suppressed = 0
    for r in results:
        if r.outcome not in (REACHED, SERVER_ERROR):
            continue
        key = (r.probe.check, r.probe.method.upper(), r.probe.template)
        if r.outcome == REACHED and key in ALLOWED:
            suppressed += 1
            continue
        who = r.probe.actor or "no session"
        verb = "reached" if r.outcome == REACHED else "broke the server on"
        out.append({
            "oracle": f"sec-{r.probe.check}",
            "summary": f"{who} {verb} {r.probe.method.upper()} {r.probe.template} ({r.status})",
            "evidence": {"path": r.probe.path, "status": r.status, "owned": list(r.probe.owned)},
        })
    return out, suppressed
