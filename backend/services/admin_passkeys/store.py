"""The only reader and writer of `admin_passkeys` and
`admin_passkey_challenges` (migration 20261211111855). Both tables are
service-only, so every function runs as the service role: these reads DECIDE
whether an admin may act, and the writes are the backend's own bookkeeping.
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any

from db.connection import table
from db.scope import runs_as_service

PASSKEYS = "admin_passkeys"
CHALLENGES = "admin_passkey_challenges"

#: What the API shows of a passkey (never the public key or sign count).
PUBLIC_COLUMNS = "id,name,created_at,last_used_at,backed_up"
#: What the ceremonies need.
CEREMONY_COLUMNS = "id,credential_id,public_key,sign_count,transports"

#: The most passkeys one admin may hold (a phone, a laptop, a spare key, ...).
MAX_PASSKEYS_PER_ADMIN = 10


def _iso(moment: datetime) -> str:
    return moment.astimezone(timezone.utc).isoformat()


def _now() -> datetime:
    return datetime.now(timezone.utc)


@runs_as_service
def passkey_ids(user_id: str) -> set[str]:
    """The ids of `user_id`'s registered passkeys (the guard's one read)."""
    rows = table(PASSKEYS).select("id", filters={"user_id": f"eq.{user_id}"}) or []
    return {str(r["id"]) for r in rows if r.get("id")}


@runs_as_service
def list_passkeys(user_id: str) -> list[dict[str, Any]]:
    rows = table(PASSKEYS).select(
        PUBLIC_COLUMNS, filters={"user_id": f"eq.{user_id}", "order": "created_at.asc"},
    )
    return list(rows or [])


@runs_as_service
def ceremony_rows(user_id: str) -> list[dict[str, Any]]:
    rows = table(PASSKEYS).select(CEREMONY_COLUMNS, filters={"user_id": f"eq.{user_id}"})
    return list(rows or [])


@runs_as_service
def find_by_credential(user_id: str, credential_id: str) -> dict[str, Any] | None:
    rows = table(PASSKEYS).select(
        CEREMONY_COLUMNS,
        filters={"user_id": f"eq.{user_id}", "credential_id": f"eq.{credential_id}"},
    )
    return rows[0] if rows else None


@runs_as_service
def insert_passkey(row: dict[str, Any]) -> dict[str, Any]:
    inserted = table(PASSKEYS).insert(row)
    return inserted[0] if inserted else row


@runs_as_service
def record_use(passkey_id: str, sign_count: int) -> None:
    table(PASSKEYS).update(
        {"sign_count": max(0, int(sign_count)), "last_used_at": _iso(_now())},
        {"id": f"eq.{passkey_id}"},
        prefer_return_minimal=True,
    )


@runs_as_service
def delete_passkey(user_id: str, passkey_id: str) -> bool:
    rows = table(PASSKEYS).delete({"id": f"eq.{passkey_id}", "user_id": f"eq.{user_id}"})
    return bool(rows)


@runs_as_service
def delete_all_passkeys(user_id: str) -> int:
    rows = table(PASSKEYS).delete({"user_id": f"eq.{user_id}"})
    return len(rows or [])


@runs_as_service
def open_challenge(user_id: str, purpose: str, challenge: str, ttl_seconds: int) -> str:
    """Store a new challenge for `user_id`'s `purpose` ceremony and return its
    id. Sweeps the admin's expired challenges first, so the table holds only
    open ceremonies."""
    now = _now()
    table(CHALLENGES).delete({"user_id": f"eq.{user_id}", "expires_at": f"lt.{_iso(now)}"})
    rows = table(CHALLENGES).insert({
        "user_id": user_id,
        "purpose": purpose,
        "challenge": challenge,
        "expires_at": _iso(now + timedelta(seconds=ttl_seconds)),
    })
    return str(rows[0]["id"])


@runs_as_service
def consume_challenge(user_id: str, purpose: str, challenge_id: str) -> str | None:
    """The challenge `challenge_id` names, removed in the same statement (a
    DELETE ... RETURNING), so it answers once across every replica. None when
    it is unknown, someone else's, for another ceremony, used or expired."""
    rows = table(CHALLENGES).delete({
        "id": f"eq.{challenge_id}",
        "user_id": f"eq.{user_id}",
        "purpose": f"eq.{purpose}",
        "expires_at": f"gt.{_iso(_now())}",
    })
    return str(rows[0]["challenge"]) if rows else None


@runs_as_service
def account_email(user_id: str) -> str | None:
    rows = table("users").select("id,email", filters={"id": f"eq.{user_id}"}) or []
    email = rows[0].get("email") if rows else None
    return email if isinstance(email, str) and email else None


@runs_as_service
def admins_overview() -> list[dict[str, Any]]:
    """Every admin with their passkey count and last use (Admin → Passkeys)."""
    holders = table("user_roles").select(
        "user_id,roles!inner(slug)", filters={"roles.slug": "eq.admin"},
    ) or []
    ids = sorted({str(r["user_id"]) for r in holders if r.get("user_id")})
    if not ids:
        return []
    id_list = f"in.({','.join(ids)})"
    users = table("users").select("id,email", filters={"id": id_list}) or []
    keys = table(PASSKEYS).select("user_id,last_used_at", filters={"user_id": id_list}) or []
    emails = {str(u["id"]): u.get("email") for u in users}
    out: dict[str, dict[str, Any]] = {
        uid: {"user_id": uid, "email": emails.get(uid), "passkeys": 0, "last_used_at": None} for uid in ids
    }
    for key in keys:
        entry = out.get(str(key.get("user_id")))
        if entry is None:
            continue
        entry["passkeys"] += 1
        used = key.get("last_used_at")
        if used and (entry["last_used_at"] is None or str(used) > str(entry["last_used_at"])):
            entry["last_used_at"] = used
    return list(out.values())
