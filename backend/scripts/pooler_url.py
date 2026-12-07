"""Build the SESSION-mode pooler connection string for an environment.

Why this exists: `db.<ref>.supabase.co` publishes only an AAAA record, so a
direct connection is unreachable from any host without global IPv6 — which
includes this laptop and GitHub-hosted runners. The Supavisor pooler hosts
publish A records, so they are the reachable path.

    python scripts/pooler_url.py .env.staging aws-1-us-west-2         # print (masked)
    python scripts/pooler_url.py .env.staging aws-1-us-west-2 --raw   # print usable URI
    python scripts/pooler_url.py .env.production                      # already pooled: no prefix needed

Pass the pooler host PREFIX, not a bare region: Supabase assigns projects to
numbered pooler clusters (`aws-0-…`, `aws-1-…`) and the number is not derivable
from the region — staging is `aws-1-us-west-2`. A bare region is still accepted
and assumes `aws-0-`, which is a guess; take the prefix from the dashboard's
Connect panel instead. A wrong prefix fails fast and harmlessly with
"Tenant or user not found", which is distinguishable from a bad password
("password authentication failed").

The two env files genuinely differ in shape (#660), so this reads the project
ref out of whichever one it is handed:

    .env.staging      user `postgres`        host `db.<ref>.supabase.co`   (direct, IPv6-only)
    .env.production   user `postgres.<ref>`  host `aws-0-…pooler.supabase.com` (already pooled)

An already-pooled URL carries the ref in its USERNAME and only the CLUSTER in
its host, so taking the ref off the host emitted `postgres.<region>` and failed
with "Tenant or user not found" while the prefix argument was correct — the one
diagnostic this module promises is distinguishable. A pooler URL is therefore
passed through (normalised to session mode, password re-encoded) and the host
prefix argument becomes optional; supplying one that disagrees with the stored
host is an error rather than a silent guess. Neither shape matching is an error
too: nothing here falls back to `host.split(".")[0]`.

The URI is derived from the password already in the env file, so the secret
never has to be copied by hand. `--raw` is what you feed to db.migrate; without
it the password is masked so the value is safe to look at (and to paste into a
chat or an issue).

SESSION mode is port 5432 — NOT 6543. Transaction mode drops the session-level
behaviour psycopg and DDL rely on, so a stored 6543 is corrected to 5432 with a
warning on stderr rather than passed through. db/migrate.py's "NOT the pooler"
warning is about transaction mode and predates the IPv6-only direct endpoint.

The pooler also requires the username to carry the project ref
(`postgres.<ref>`), which is the detail most easily missed when assembling this
by hand.
"""
from __future__ import annotations

import pathlib
import re
import sys
from urllib.parse import ParseResult, quote, unquote, urlparse

SESSION_PORT = 5432
#: Transaction mode. Reachable, and it breaks DDL — never what this builds.
TRANSACTION_PORT = 6543
POOLER_SUFFIX = ".pooler.supabase.com"


def pooler_host(prefix: str) -> str:
    """`aws-1-us-west-2` -> full host. A bare region gets the `aws-0-` guess."""
    if prefix.endswith(POOLER_SUFFIX):
        return prefix
    if not prefix.startswith("aws-"):
        prefix = f"aws-0-{prefix}"
    return f"{prefix}{POOLER_SUFFIX}"


def is_pooler_host(host: str) -> bool:
    return host.endswith(POOLER_SUFFIX)


def project_ref(parsed: ParseResult) -> str:
    """The project ref, read from whichever half of the URL actually carries it.

    Direct host: `db.<ref>.supabase.co` -> `<ref>`.
    Pooler host: the host names the cluster, so the ref comes from the
    `postgres.<ref>` username. Anything else raises instead of guessing.
    """
    host = parsed.hostname or ""
    user = unquote(parsed.username or "")
    if is_pooler_host(host):
        ref = user.partition(".")[2] if user.startswith("postgres.") else ""
        if not ref:
            raise SystemExit(
                f"pooler host {host!r} with username {user!r}: a pooler URL must carry "
                "the project ref as `postgres.<ref>`. Copy the URI from the dashboard's "
                "Connect panel (Session pooler)."
            )
        return ref
    if host.startswith("db.") and host.endswith(".supabase.co"):
        ref = host.split(".")[1]
        if ref:
            return ref
    raise SystemExit(
        f"cannot find the project ref in host {host!r}: expected either the direct "
        "`db.<ref>.supabase.co` or a `*.pooler.supabase.com` host whose username is "
        "`postgres.<ref>`."
    )


def _read_db_url(env_file: str) -> ParseResult:
    lines = pathlib.Path(env_file).read_text(encoding="utf-8").splitlines()
    matches = [ln for ln in lines if ln.startswith("SUPABASE_DB_URL=")]
    if not matches:
        raise SystemExit(f"{env_file}: no SUPABASE_DB_URL")
    parsed = urlparse(matches[0].split("=", 1)[1].strip())
    if not parsed.password:
        raise SystemExit(f"{env_file}: SUPABASE_DB_URL carries no password")
    return parsed


def _session_port(parsed: ParseResult) -> int:
    """Session mode, loudly. 6543 is transaction mode and breaks DDL."""
    try:
        port = parsed.port
    except ValueError:  # non-numeric port in the stored URL
        port = None
    if port in (None, SESSION_PORT):
        return SESSION_PORT
    which = "transaction mode" if port == TRANSACTION_PORT else "not session mode"
    print(
        f"pooler_url: stored port {port} is {which}; using {SESSION_PORT} "
        "(session mode is what psycopg and DDL need)",
        file=sys.stderr,
    )
    return SESSION_PORT


def build(env_file: str, region: str | None = None) -> str:
    parsed = _read_db_url(env_file)
    ref = project_ref(parsed)
    host = parsed.hostname or ""
    # urlparse() hands back the password STILL percent-encoded, so quoting it
    # again double-escapes: a stored `p%40ss` would go out as `p%2540ss` and
    # authenticate as the literal text `p%40ss` rather than `p@ss`. Supabase
    # generates passwords containing reserved characters, so this is reached in
    # practice — and it fails as "password authentication failed", which reads
    # like a wrong secret rather than a broken builder. Decode then re-encode;
    # the round trip is a no-op on an already-correct value.
    pw = quote(unquote(parsed.password or ""), safe="")

    if is_pooler_host(host):
        # Already pooled (.env.production). The stored host names the project's
        # own cluster, which is not derivable from the region — so it wins, and
        # a conflicting argument is an error rather than a silent override.
        if region and pooler_host(region) != host:
            raise SystemExit(
                f"{env_file}: SUPABASE_DB_URL is already a pooler URL on {host!r}, but "
                f"the prefix argument asks for {pooler_host(region)!r}. Drop the argument "
                "to use the stored host, or fix the env file."
            )
        target = host
        database = parsed.path if parsed.path not in ("", "/") else "/postgres"
    else:
        if not region:
            raise SystemExit(
                f"{env_file}: SUPABASE_DB_URL is the direct host {host!r}, so the pooler "
                "host prefix is required (e.g. aws-1-us-west-2 — the dashboard's Connect "
                "panel has it)."
            )
        target = pooler_host(region)
        database = "/postgres"
    return f"postgresql://postgres.{ref}:{pw}@{target}:{_session_port(parsed)}{database}"


def mask(uri: str) -> str:
    return re.sub(r"://([^:]+):[^@]+@", r"://\1:********@", uri)


def main() -> int:
    args = [a for a in sys.argv[1:] if a != "--raw"]
    if len(args) not in (1, 2):
        print(__doc__)
        return 2
    uri = build(args[0], args[1] if len(args) == 2 else None)
    print(uri if "--raw" in sys.argv[1:] else mask(uri))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
