"""List admins' passkeys, or remove all of one admin's (services/admin_passkeys).

The break-glass path for when no admin can get into the console: with the
`admin_passkeys` flag on, a lost device's passkeys are normally removed by
ANOTHER admin in Admin → Passkeys. When that is impossible (the only admin
lost their device), remove them here; the admin then signs in with Google and
adds a new passkey (a first passkey needs only a Google sign-in from the last
30 minutes). Every reset is written to `admin_audit_log` (actor `ops:script`).

Run from ``backend/`` against the environment's .env (the service key):

    python -m scripts.admin_passkeys list
    python -m scripts.admin_passkeys reset --user-id user_123          # dry run: says what it would remove
    python -m scripts.admin_passkeys reset --user-id user_123 --yes

    dotenv -f .env.staging run -- python -m scripts.admin_passkeys list

A reset without ``--yes`` changes nothing and exits 1, so a pasted command
never removes passkeys by accident.
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

from dotenv import load_dotenv

BASE = Path(__file__).parent.parent
load_dotenv(BASE / ".env")
sys.path.insert(0, str(BASE))

from services.admin_audit import log_admin_action  # noqa: E402
from services.admin_passkeys import store  # noqa: E402

ACTOR = "ops:script"


def list_admins(_args) -> int:
    admins = store.admins_overview()
    if not admins:
        print("no admins")
    for a in admins:
        print(f"{a['user_id']}  {a.get('email') or '-'}  passkeys {a['passkeys']}  "
              f"last used {a.get('last_used_at') or 'never'}")
    return 0


def reset(args) -> int:
    user_id = args.user_id.strip()
    held = store.list_passkeys(user_id)
    if not held:
        print(f"{user_id} has no passkeys: nothing to remove")
        return 0
    names = ", ".join(str(p.get("name")) for p in held)
    if not args.yes:
        print(f"dry run: would remove {len(held)} passkey(s) from {user_id}: {names}")
        print("re-run with --yes to remove them")
        return 1
    removed = store.delete_all_passkeys(user_id)
    log_admin_action(ACTOR, "passkey.reset", "user", user_id, {"removed": removed, "via": "script"})
    print(f"removed {removed} passkey(s) from {user_id}: {names}")
    print("they can add a new one after signing in with Google (Admin → Passkeys)")
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = parser.add_subparsers(dest="cmd", required=True)
    sub.add_parser("list", help="every admin with their passkey count").set_defaults(fn=list_admins)
    r = sub.add_parser("reset", help="remove every passkey one admin holds")
    r.add_argument("--user-id", required=True, help="the admin's users.id (see `list`)")
    r.add_argument("--yes", action="store_true", help="actually remove them (default: dry run)")
    r.set_defaults(fn=reset)
    args = parser.parse_args(argv)
    if args.cmd == "reset" and not args.user_id.strip():
        parser.error("--user-id must be non-empty")
    return args.fn(args)


if __name__ == "__main__":
    raise SystemExit(main())
