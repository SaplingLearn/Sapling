"""`python -m sec_range`: run the access matrix against a live local stack.

    venv/bin/python -m sec_range --base-url http://127.0.0.1:5101 [--safe-only] \\
        [--json] [--json-out PATH]

What it probes and what the outcomes mean: `sec_range/matrix.py`. Sessions
come from `POST /api/auth/test-login`, so the target must run APP_ENV=local or
test (an E2E slot in the `sec` profile: `make sec` / `make sec-up`).

A positive control runs first: the VICTIM on its own `{user_id}` GET routes.
If none of those succeed, every "refused" below would be meaningless (a dead
seed, a broken session), so the run stops as an infra error.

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
    if r.status_code != 200:
        raise InfraError(f"test-login for {user_id} answered {r.status_code}")
    body = r.json()
    return f"{body['cookie_name']}={body['token']}"


def _status(client: httpx.Client, method: str, path: str, cookie: str | None) -> int:
    # Status only: stream so a route that wrongly opens an SSE stream for the
    # attacker is closed at once instead of read to the timeout. No Origin
    # header, so the CSRF check treats this as the non-browser client it is.
    # The cookie goes in a header: nothing persists in the client's jar
    # between personas.
    kwargs: dict = {"headers": {"Cookie": cookie} if cookie else {}}
    if method in matrix.UNSAFE:
        kwargs["json"] = {}
    with client.stream(method.upper(), path, **kwargs) as r:
        return r.status_code


def run(client: httpx.Client, *, safe_only: bool) -> dict:
    probes, gaps = matrix.plan(_schema(client), safe_only=safe_only)
    actors = {pr.actor for pr in probes if pr.actor} | {p.VICTIM}
    sessions = {a: _login(client, a) for a in sorted(actors)}

    control = [pr for pr in probes if pr.check == "inactive" and pr.actor == p.DELETED]
    control_ok = 0
    for pr in control:
        own = matrix.fill(pr.template, {**p.CONTEXT_PARAMS, **p.VICTIM_OBJECTS})
        if 200 <= _status(client, "get", own, sessions[p.VICTIM]) < 300:
            control_ok += 1
    if control and not control_ok:
        raise InfraError(
            f"positive control failed: the victim reached none of its own {len(control)} "
            "{user_id} GET routes, so refusals would mean nothing"
        )

    results = []
    for pr in probes:
        status = _status(client, pr.method, pr.path, sessions.get(pr.actor) if pr.actor else None)
        results.append(matrix.Result(pr, status, matrix.classify(status)))

    found, suppressed = matrix.findings(results)
    return {
        "control": {"routes": len(control), "reached": control_ok},
        "summary": matrix.summarize(results),
        "count": len(found),
        "suppressed": suppressed,
        "findings": found,
        "gaps": gaps,
    }


def _render_text(report: dict) -> str:
    lines = [f"positive control: victim reached {report['control']['reached']}/{report['control']['routes']} own routes"]
    for check, b in sorted(report["summary"].items()):
        lines.append(
            f"  {check:10s} refused={b['refused']:<4d} reached={b['reached']:<3d} "
            f"5xx={b['server_error']:<3d} inconclusive={b['inconclusive']}"
        )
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
    text = json.dumps(report, indent=2, default=str)
    if args.json_out:
        args.json_out.parent.mkdir(parents=True, exist_ok=True)
        args.json_out.write_text(text + "\n")
    print(text if args.json else _render_text(report))
    return 1 if report["count"] else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
