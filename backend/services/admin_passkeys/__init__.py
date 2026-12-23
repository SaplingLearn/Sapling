"""Admin passkeys (WebAuthn): the admin console's second factor.

Modules:

* `ceremony` — WebAuthn options and verification (py_webauthn), no I/O.
* `store`    — the only reader/writer of `admin_passkeys` and
  `admin_passkey_challenges` (service-only tables).
* `proof`    — the signed "passkey check passed" cookie.
* `guard`    — enforcement behind the `admin_passkeys` flag, called by
  `auth_guard.require_admin`, and the rule for adding a passkey.
* `flows`    — the endpoint bodies (`routes/auth_passkeys.py`,
  `routes/admin_passkeys.py`).

Rollout: register passkeys with the flag off (nothing changes for admins),
check Admin → Passkeys shows every admin with one, then turn the flag on.
Recovery: another admin removes the lost passkeys (Admin → Passkeys, a
destructive action), or `scripts/admin_passkeys.py reset` when no admin can
sign in; the admin then adds a new one after a fresh Google sign-in.
"""
from .guard import (
    FLAG,
    PASSKEY_REQUIRED,
    PASSKEY_SETUP_REQUIRED,
    enforced,
    require_enrollment,
    require_passkey,
)

__all__ = [
    "FLAG",
    "PASSKEY_REQUIRED",
    "PASSKEY_SETUP_REQUIRED",
    "enforced",
    "require_enrollment",
    "require_passkey",
]
