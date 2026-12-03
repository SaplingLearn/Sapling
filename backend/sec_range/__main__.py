"""`python -m sec_range`: run the access matrix against a live local stack.

    venv/bin/python -m sec_range --base-url http://127.0.0.1:5101 [--safe-only] \\
        [--json] [--json-out PATH]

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
from pathlib import Path

import httpx

from sec_range import matrix
from sec_range import personas as p

_TIMEOUT = httpx.Timeout(20.0, connect=5.0)


class InfraError(RuntimeError):
    pass


def _parse_args(argv: list[str] | None) -> argparse.Namespace:
    ap = argparse.ArgumentParser(prog="python -m sec_range", description=__doc__.splitlines()[0])
    ap.add_argument("--base-url", required=True, help="the backend, e.g. http://127.0.0.1:5101")
    ap.add_argument("--safe-only", action="store_true", help="GET probes only (no writes)")
    ap.add_argument("--json", action="store_true", help="print the report as JSON")
    ap.add_argument("--json-out", type=Path, help="also write the JSON report here")
    return ap.parse_args(argv)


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
    print(text if args.json else _render_text(report))
    return 1 if report["count"] else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
