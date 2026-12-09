"""`python -m sec_range`: run the access matrix against a live local stack.

    venv/bin/python -m sec_range --base-url http://127.0.0.1:5101 [--safe-only] \\
        [--json] [--json-out PATH]
    venv/bin/python -m sec_range --canaries --base-url http://127.0.0.1:5101 \\
        [--no-retrieval] [--json] [--json-out PATH]

`--canaries` runs the canary walk instead of the matrix: every response body
each persona can get, read for the strings `db/seed_sec_personas.py` planted
in other students' content, then the retrieval RPC for each reader. What it
expects and what a hit means: `sec_range/canary.py`. Run it from `backend/`
with the slot's environment (`source .e2e/env.sh`); the retrieval half
imports the app.

What it probes and what the outcomes mean: `sec_range/matrix.py`. Sessions
come from `POST /api/auth/test-login`, so the target must run APP_ENV=local or
test (an E2E slot in the `sec` profile: `make sec` / `make sec-up`).

A positive control runs first: the VICTIM on every GET path the outsider is
about to probe (the same filled path, the victim's own session). If the plan
has no such path, or the victim reaches none of them, every "refused" below
would be meaningless (a dead seed, a broken session, a stale id map), so the
run stops as an infra error. The paths the victim could not reach are listed
in the report (`control.unreached`): a refusal there proves nothing.

The control runs again after every probe. A path the victim reached before
and cannot reach after is a `sec-survival` finding: something the attackers
sent (a delete answered as refused, or a deliberate no-op 200 like the tutor
session delete) removed the victim's data after all. It sees deletions only:
a write that changed an object the victim can still read is not caught.

Exit codes, as e2e_oracles: 0 clean / 1 findings / 2 infra error.
"""
from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path

import httpx

from sec_range import canary, matrix
from sec_range import personas as p

_TIMEOUT = httpx.Timeout(20.0, connect=5.0)
# One response body: an SSE turn in function mode ends in well under a second;
# these bound a stream that never ends and a body nobody should be sent.
_BODY_SECONDS = 30.0
#: The status `_fetch` reports for a call that sent no headers in time.
_NO_ANSWER = 0
_BODY_BYTES = 8_000_000


class InfraError(RuntimeError):
    pass


def _parse_args(argv: list[str] | None) -> argparse.Namespace:
    ap = argparse.ArgumentParser(prog="python -m sec_range", description=__doc__.splitlines()[0])
    ap.add_argument("--base-url", required=True, help="the backend, e.g. http://127.0.0.1:5101")
    ap.add_argument("--safe-only", action="store_true", help="GET probes only (no writes)")
    ap.add_argument("--canaries", action="store_true",
                    help="run the canary walk (response bodies + retrieval) instead of the matrix")
    ap.add_argument("--no-retrieval", action="store_true",
                    help="with --canaries: skip the retrieval RPC half (HTTP only, no app imports)")
    ap.add_argument("--json", action="store_true", help="print the report as JSON")
    ap.add_argument("--json-out", type=Path, help="also write the JSON report here")
    args = ap.parse_args(argv)
    if args.canaries and args.safe_only:
        # The walk sends its POST "read" routes whatever this flag says.
        ap.error("--safe-only is the matrix's flag: the canary walk always sends POSTs")
    return args


def _schema(client: httpx.Client) -> dict:
    r = client.get("/openapi.json")
    if r.status_code != 200:
        raise InfraError(f"GET /openapi.json answered {r.status_code}: the target must run APP_ENV=local or test")
    return r.json()


def _login(client: httpx.Client, user_id: str) -> str:
    """A `Cookie` header value carrying `user_id`'s session."""
    r = client.post("/api/auth/test-login", json={"user_id": user_id})
    # test-login also sets the cookie, and httpx keeps it in the client's jar.
    client.cookies.clear()
    if r.status_code != 200:
        raise InfraError(f"test-login for {user_id} answered {r.status_code}")
    body = r.json()
    return f"{body['cookie_name']}={body['token']}"


def _status(client: httpx.Client, pr: matrix.Probe, cookie: str | None) -> int:
    # Status only: stream so a route that wrongly opens an SSE stream for the
    # attacker is closed at once instead of read to the timeout. No Origin
    # header, so the CSRF check treats this as the non-browser client it is.
    # The session goes in a header and the jar is emptied first: a cookie
    # the server set earlier (test-login, a session renewal) must never sign
    # in a probe, above all a no-session one.
    client.cookies.clear()
    headers = {"Cookie": cookie} if cookie else {}
    kwargs: dict = {"params": list(pr.query)}
    if pr.method in matrix.UNSAFE:
        headers["Content-Type"] = "application/json"
        kwargs["content"] = pr.body if pr.body is not None else "{}"
    with client.stream(pr.method.upper(), pr.path, headers=headers, **kwargs) as r:
        return r.status_code


def _reached(client: httpx.Client, control: list[matrix.Probe], cookie: str) -> set[str]:
    """The control probes (keyed by template) the victim reaches with a 2xx."""
    return {pr.template for pr in control if 200 <= _status(client, pr, cookie) < 300}


def run(client: httpx.Client, *, safe_only: bool) -> dict:
    probes, gaps = matrix.plan(_schema(client), safe_only=safe_only)
    actors = {pr.actor for pr in probes if pr.actor} | {p.VICTIM}
    sessions = {a: _login(client, a) for a in sorted(actors)}

    control = matrix.control_probes(probes)
    if not control:
        raise InfraError("positive control is empty: the plan has no GET route the victim owns")
    before = _reached(client, control, sessions[p.VICTIM])
    if not before:
        raise InfraError(
            f"positive control failed: the victim reached none of its own {len(control)} "
            "GET routes, so refusals would mean nothing"
        )

    results = []
    for pr in probes:
        status = _status(client, pr, sessions.get(pr.actor) if pr.actor else None)
        results.append(matrix.Result(pr, status, matrix.classify(status)))

    found, suppressed = matrix.findings(results)
    # Run the control again: what the victim could read, it still can.
    lost = sorted(before - _reached(client, control, sessions[p.VICTIM]))
    found += [
        {
            "oracle": "sec-survival",
            "summary": f"the victim reached GET {t} before the probes and not after",
            "evidence": {"path": next(pr.path for pr in control if pr.template == t)},
        }
        for t in lost
    ]
    templates = sorted({pr.template for pr in control})
    return {
        "control": {"routes": len(templates), "reached": len(before),
                    "unreached": [t for t in templates if t not in before], "lost": lost},
        "summary": matrix.summarize(results),
        "count": len(found),
        "suppressed": suppressed,
        "findings": found,
        "gaps": gaps,
    }


# ── The canary walk ──────────────────────────────────────────────────────────


def _fetch(client: httpx.Client, call: canary.Call, cookie: str | None) -> tuple[int, bytes, bool]:
    """Status, body and whether the body was read to its end. Streams are
    read to their end (bounded), since an SSE reply is exactly where a tutor
    would quote someone. A body cut short (the byte or time bound, a stream
    that went quiet, no headers at all) is still returned and still read for
    canaries, but what was not read was not checked: False."""
    client.cookies.clear()
    headers = {"Cookie": cookie} if cookie else {}
    kwargs: dict = {"params": list(call.query)}
    if call.method == "post":
        headers["Content-Type"] = "application/json"
        kwargs["content"] = call.body if call.body is not None else "{}"
    body = bytearray()
    whole = True
    deadline = time.monotonic() + _BODY_SECONDS
    try:
        with client.stream(call.method.upper(), call.path, headers=headers, **kwargs) as r:
            try:
                for chunk in r.iter_bytes():
                    body += chunk
                    if len(body) > _BODY_BYTES or time.monotonic() > deadline:
                        whole = False
                        break
            except httpx.ReadTimeout:
                whole = False  # a stream that went quiet: judge what arrived
            return r.status_code, bytes(body), whole
    except httpx.TimeoutException:
        # No headers in time (a slow generation route in real-model mode). One
        # slow route is a line in the tally, not the end of the whole walk.
        return _NO_ANSWER, b"", False


def _session_id(body: bytes) -> str | None:
    try:
        parsed = json.loads(body)
    except ValueError:
        return None
    sid = parsed.get("session_id") if isinstance(parsed, dict) else None
    return sid if isinstance(sid, str) and sid else None


def _some(items: list[str], limit: int = 5) -> str:
    more = len(items) - limit
    return ", ".join(items[:limit]) + (f" and {more} more" if more > 0 else "")


def _incomplete(control: dict, rag_notes: dict, *, retrieval: bool, walk: list[str] | None = None) -> list[str]:
    """Why a walk that found no leak still cannot be called clean: a check
    that did not run, or a positive control that failed, proves nothing.
    `walk` is what the HTTP half itself could not do (a route it could not
    fill, a body it did not read to the end, a 5xx answer, a tutor session
    that did not open)."""
    why: list[str] = list(walk or [])
    rag_keys = {c.key for c in canary.CANARIES if c.surface == canary.RAG}
    # Without the retrieval half no owner reads a chunk back; that is the
    # caller's choice (--no-retrieval), not a failed control.
    unsurfaced = [k for k in control["unsurfaced"] if retrieval or k not in rag_keys]
    if unsurfaced:
        why.append(f"not surfaced to their owner: {', '.join(unsurfaced)}")
    if retrieval:
        if "skipped" in rag_notes:
            why.append(f"retrieval did not run: {rag_notes['skipped']}")
        for scope_name, note in rag_notes.items():
            if isinstance(note, dict) and note.get("errors"):
                why.append(f"retrieval scope {scope_name}: {len(note['errors'])} problem(s), first: {note['errors'][0]}")
        # A scope that ran and handed an owner nothing back has no positive
        # control of its own: the other scope's hits do not vouch for it.
        for scope_name, keys in (control.get("rag_unsurfaced") or {}).items():
            if scope_name in rag_notes:
                why.append(f"retrieval scope {scope_name}: not returned to their owner: {', '.join(keys)}")
    return why


def _run_retrieval(retrieval: bool) -> tuple[list[canary.Hit], dict]:
    """The retrieval half's hits and notes; a failure is a note, since the
    HTTP half still stands."""
    if not retrieval:
        return [], {"skipped": "--no-retrieval"}
    try:
        from sec_range import retrieval as rag
        return rag.run()
    except Exception as exc:  # noqa: BLE001 — the HTTP half still stands; say why this one did not run
        return [], {"skipped": f"{type(exc).__name__}: {exc}"[:300]}


#: Answers that are not an authorization refusal and leave the read unrun.
_UNCHECKED = (422, 429)


def _walk_notes(gaps: set[str], unread: list[str], errored: list[str], unopened: list[str],
                unchecked: list[str] = ()) -> list[str]:
    """What the HTTP half itself could not do, for `_incomplete`'s `walk`."""
    walk: list[str] = []
    if unchecked:
        walk.append(f"{len(unchecked)} request(s) refused as invalid or throttled, so the route's "
                    f"answer was not read: {_some(list(unchecked))}")
    if gaps:
        walk.append(f"{len(gaps)} GET route(s) no shape could fill: {_some(sorted(gaps))}")
    if unread:
        walk.append(f"{len(unread)} response(s) not read to the end (timeout or size bound): {_some(unread)}")
    if errored:
        walk.append(f"{len(errored)} response(s) were a server error, so the route's answer was not read: {_some(errored)}")
    if unopened:
        walk.append(f"no tutor session opened, so its turn routes were not read: {_some(unopened)}")
    return walk


def run_canaries(client: httpx.Client, *, retrieval: bool) -> dict:
    schema = _schema(client)
    hits: list[canary.Hit] = []
    by_reader: dict[str, dict[str, int]] = {}
    answered: dict[str, set[str]] = {}
    gaps: set[str] = set()
    unread: list[str] = []      # calls whose body was not read to its end
    errored: list[str] = []     # calls answered 5xx: the route's read did not run
    unchecked: list[str] = []   # calls refused as invalid (422) or throttled (429)
    unopened: list[str] = []    # readers whose own tutor session did not open

    def send(call: canary.Call, cookie: str | None) -> bytes:
        status, body, whole = _fetch(client, call, cookie)
        if not whole:
            unread.append(f"{call.reader or 'no session'} {call.route}")
        if status >= 500:
            # Still read for canaries below; but an error is not a refusal,
            # and what the route would have answered was never seen.
            errored.append(f"{call.reader or 'no session'} {call.route} ({status})")
        elif status in _UNCHECKED:
            # Neither is an authorization refusal: the read never ran, so a
            # clean body here proves nothing about what the route would show.
            unchecked.append(f"{call.reader or 'no session'} {call.route} ({status})")
        tally = by_reader.setdefault(call.reader or "no session", {})
        shown = "timeout" if status == _NO_ANSWER else str(status)
        tally[shown] = tally.get(shown, 0) + 1
        if 200 <= status < 300 and call.reader not in canary.CONTROL_READERS:
            answered.setdefault(call.reader or "no session", set()).add(f"{call.route} [{call.shape}]")
        for key, match in canary.find(body).items():
            hits.append(canary.Hit(call.reader, canary.HTTP, call.route, call.path, status, key, match).judged())
        return body if 200 <= status < 300 else b""

    for reader in (*canary.CONTROL_READERS, *canary.READERS):
        cookie = _login(client, reader) if reader else None
        calls, unfilled = canary.plan(schema, reader)
        gaps.update(unfilled)
        for call in calls:
            send(call, cookie)
        if reader and reader not in canary.CONTROL_READERS:
            # A tutor session of the reader's own, then every turn route on it.
            sid = _session_id(send(canary.chain_start(reader), cookie))
            for call in canary.chain_calls(reader, sid) if sid else []:
                send(call, cookie)
            if not sid and reader in canary.CHAIN_READERS:
                unopened.append(reader)

    rag_hits, rag_notes = _run_retrieval(retrieval)
    hits += rag_hits

    found = canary.findings(hits)
    control = canary.control(hits)
    walk = _walk_notes(gaps, unread, errored, unopened, unchecked)
    return {
        "control": control,
        "incomplete": _incomplete(control, rag_notes, retrieval=retrieval, walk=walk),
        "requests": {who: dict(sorted(t.items())) for who, t in sorted(by_reader.items())},
        # Where each reader got a 2xx: the bodies that were actually read.
        "answered": {who: sorted(routes) for who, routes in sorted(answered.items())},
        "retrieval": rag_notes,
        "verdicts": canary.summarize(hits),
        "count": len(found),
        "findings": found,
        "hits": [h.as_dict() for h in hits if h.verdict != canary.OWN],
        "gaps": sorted(gaps),
    }


def _render_canaries(report: dict) -> str:
    c = report["control"]
    lines = [f"positive control: owners read back {len(c['surfaced'])} canaries"]
    if c["unsurfaced"]:
        lines.append(f"  NOT surfaced to their owner (a miss elsewhere proves nothing): {', '.join(c['unsurfaced'])}")
    if c["owner_not_walked"]:
        lines.append(f"  owner not walked: {', '.join(c['owner_not_walked'])}")
    for who, tally in report["requests"].items():
        lines.append(f"  {who:22s} {sum(tally.values()):4d} requests  {tally}")
    lines.append(f"  retrieval: {report['retrieval']}")
    lines.append(f"  hits by verdict: {report['verdicts']}")
    lines.append(f"{report['count']} leak(s) (known findings included).")
    for why in report["incomplete"]:
        lines.append(f"INCOMPLETE (exit 2 when there is no leak): {why}")
    for f in report["findings"]:
        lines.append(f"[{f['oracle']}] {f['summary']}")
        lines.append(f"    {f['evidence']}")
    if report["gaps"]:
        lines.append(f"GET routes no shape could fill: {', '.join(report['gaps'])}")
    return "\n".join(lines)


def _render_text(report: dict) -> str:
    c = report["control"]
    lines = [f"positive control: victim reached {c['reached']}/{c['routes']} own GET routes"]
    if c["unreached"]:
        lines.append(f"  a refusal proves nothing on: {', '.join(c['unreached'])}")
    if c["lost"]:
        lines.append(f"  LOST after the probes: {', '.join(c['lost'])}")
    for check, b in sorted(report["summary"].items()):
        lines.append(
            f"  {check:10s} refused={b['refused']:<4d} reached={b['reached']:<3d} "
            f"5xx={b['server_error']:<3d} inconclusive={b['inconclusive']}"
        )
        if b.get("inconclusive_by_status"):
            lines.append(f"  {'':10s} inconclusive by status: {b['inconclusive_by_status']}")
    lines.append(f"{report['count']} finding(s), {report['suppressed']} suppressed (allowlisted).")
    for f in report["findings"]:
        lines.append(f"[{f['oracle']}] {f['summary']}")
        lines.append(f"    path: {f['evidence']['path']}")
    if report["gaps"]:
        lines.append("Not probed (path parameter not mapped in sec_range/personas.py):")
        for name, routes in sorted(report["gaps"].items()):
            lines.append(f"  {{{name}}}: {len(routes)} route(s), e.g. {routes[0]}")
    return "\n".join(lines)


def main(argv: list[str] | None = None) -> int:
    args = _parse_args(argv)
    try:
        with httpx.Client(base_url=args.base_url.rstrip("/"), timeout=_TIMEOUT) as client:
            if args.canaries:
                report = run_canaries(client, retrieval=not args.no_retrieval)
            else:
                report = run(client, safe_only=args.safe_only)
    except (InfraError, httpx.HTTPError) as exc:
        print(f"✗ sec_range: {exc}", file=sys.stderr)
        return 2
    except Exception as exc:  # noqa: BLE001 — a crash is an infra error (2), never "findings" (1)
        print(f"✗ sec_range crashed: {type(exc).__name__}: {exc}", file=sys.stderr)
        return 2
    text = json.dumps(report, indent=2, default=str)
    if args.json_out:
        args.json_out.parent.mkdir(parents=True, exist_ok=True)
        args.json_out.write_text(text + "\n")
    print(text if args.json else (_render_canaries if args.canaries else _render_text)(report))
    if report["count"]:
        return 1
    # The matrix report has no such list. For the canary walk, "no leak" from
    # a check that did not run is an infra error, never a clean result.
    return 2 if report.get("incomplete") else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
