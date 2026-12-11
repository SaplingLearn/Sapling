"""`/api/admin/passkeys`: every admin's passkeys, for rollout and recovery.
Thin wrappers over `services/admin_passkeys/flows.py`; mounted with
`admin_service_route` like every /api/admin router.

* GET    "/admins"              every admin, how many passkeys each holds, last use
* DELETE "/users/{user_id}"     remove all of an admin's passkeys (a lost device);
                                destructive: `require_admin_recent`
"""
from __future__ import annotations

from fastapi import APIRouter, Path, Request

from services.admin_passkeys import flows
from services.auth_guard import get_session_user_id, require_admin, require_admin_recent

router = APIRouter()


@router.get("/admins")
def list_admin_passkeys(request: Request):
    require_admin(request)
    return flows.admins_overview()


@router.delete("/users/{user_id}")
def reset_admin_passkeys(request: Request, user_id: str = Path(min_length=1, max_length=128)):
    require_admin_recent(request)
    return flows.reset_admin(get_session_user_id(request), user_id)
