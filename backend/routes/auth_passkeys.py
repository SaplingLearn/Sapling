"""`/api/auth/passkeys`: an admin's own passkeys (WebAuthn), the admin
console's second factor. Thin wrappers over `services/admin_passkeys/flows.py`.

Outside `/api/admin` on purpose: `admin_service_route` runs the full admin
step-up on every /api/admin request, and these endpoints ARE the step-up. Each
one checks the admin role itself (`require_admin_role`); adding or removing a
passkey also needs `guard.require_enrollment` (a recent Google sign-in for the
first passkey, a recent passkey check after that). Mounted with
`service_route`: both tables are service-only.

* GET    ""                    the caller's passkeys, and whether they are enforced
* POST   "/register/options"   start adding a passkey
* POST   "/register"           finish it (also counts as a passkey check: sets the proof cookie)
* POST   "/verify/options"     start a passkey check
* POST   "/verify"             finish it: sets the proof cookie
* DELETE "/{passkey_id}"       remove one of the caller's passkeys
"""
from __future__ import annotations

from typing import Any
from uuid import UUID

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from services.admin_passkeys import flows
from services.admin_passkeys.proof import set_proof_cookie
from services.auth_guard import require_admin_role

router = APIRouter()

_NO_STORE = {"Cache-Control": "no-store"}


class RegisterBody(BaseModel):
    challenge_id: str = Field(min_length=1, max_length=64)
    credential: dict[str, Any]
    name: str = Field(min_length=1, max_length=64)


class VerifyBody(BaseModel):
    challenge_id: str = Field(min_length=1, max_length=64)
    credential: dict[str, Any]


@router.get("")
def list_my_passkeys(request: Request):
    user_id = require_admin_role(request)
    return JSONResponse(flows.list_mine(user_id), headers=_NO_STORE)


@router.post("/register/options")
def registration_options(request: Request):
    user_id = require_admin_role(request)
    return JSONResponse(flows.start_registration(request, user_id), headers=_NO_STORE)


@router.post("/register")
def register(body: RegisterBody, request: Request):
    user_id = require_admin_role(request)
    passkey, token = flows.finish_registration(
        request, user_id, challenge_id=body.challenge_id, credential=body.credential, name=body.name,
    )
    response = JSONResponse({"passkey": passkey}, headers=_NO_STORE)
    set_proof_cookie(response, token)
    return response


@router.post("/verify/options")
def verification_options(request: Request):
    user_id = require_admin_role(request)
    return JSONResponse(flows.start_verification(user_id), headers=_NO_STORE)


@router.post("/verify")
def verify(body: VerifyBody, request: Request):
    user_id = require_admin_role(request)
    token = flows.finish_verification(user_id, challenge_id=body.challenge_id, credential=body.credential)
    response = JSONResponse({"ok": True}, headers=_NO_STORE)
    set_proof_cookie(response, token)
    return response


@router.delete("/{passkey_id}")
def remove_passkey(passkey_id: UUID, request: Request):
    user_id = require_admin_role(request)
    return JSONResponse(flows.remove_mine(request, user_id, str(passkey_id)), headers=_NO_STORE)
