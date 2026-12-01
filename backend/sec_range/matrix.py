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

import re
from dataclasses import dataclass, field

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


def _ordered(probes: list[Probe]) -> list[Probe]:
    # Reads first, then writes, deletes last: a write or delete that wrongly
    # succeeds changes the victim's objects, and every read should see them
    # as seeded.
    rank = {"get": 0, "post": 1, "put": 1, "patch": 1, "delete": 2}
    return sorted(probes, key=lambda pr: rank[pr.method])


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
                probes.append(Probe("admin", p.OUTSIDER, m, template, fill(template, values)))
            continue

        missing = [name for name in params if name not in known]
        if missing:
            for name in missing:
                gaps.setdefault(name, []).append(template)
            continue
        owned = tuple(name for name in params if name in p.VICTIM_OBJECTS)
        if not owned:
            continue
        path = fill(template, known)
        for m in verbs:
            probes.append(Probe("outsider", p.OUTSIDER, m, template, path, owned))
            probes.append(Probe("unauth", None, m, template, path, owned))

        # A deleted or waitlisted account on its own data.
        if owned == ("user_id",) and "get" in verbs:
            for actor in (p.DELETED, p.PENDING):
                own = fill(template, {**known, "user_id": actor})
                probes.append(Probe("inactive", actor, "get", template, own, owned))

    return _ordered(probes), gaps


# (check, METHOD, template) -> why a reach there is by design. A finding the
# team triages as intended goes here with its reason, never silently.
ALLOWED: dict[tuple[str, str, str], str] = {}


@dataclass
class Result:
    probe: Probe
    status: int
    outcome: str


def summarize(results: list[Result]) -> dict:
    by_check: dict[str, dict[str, int]] = {}
    for r in results:
        bucket = by_check.setdefault(r.probe.check, {REFUSED: 0, REACHED: 0, SERVER_ERROR: 0, INCONCLUSIVE: 0})
        bucket[r.outcome] += 1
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
