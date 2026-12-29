"""
backend/routes/auth_local_seed.py

`/api/auth/local-seed`: a developer's own account on their LOCAL stack, filled
with sample data (#715; docs/design/seed-unification.md §4). Every route here
404s unless the backend is local (`seed_helpers.is_local_backend()`, checked per
REQUEST and before the session or the body), and acts on the caller's own
signed-in Google account only. The work is `services/local_seed_watcher.py`.

- `GET  /local-seed`          where the account's seed stands (the hold screen
                              and the Settings reseed card poll it).
- `POST /local-seed`          fill the account again from a source; 202.
- `GET  /local-seed/sources`  the sources a reseed may name (SeedSource JSON).

User-scoped like the rest of /api/auth (#115): each handler reads only the
caller's own users row. A reseed's writes run on its own worker thread,
outside the request, as the local seed always has.
"""

import asyncio
import json

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import JSONResponse

from services import local_seed_watcher
from services.auth_guard import get_session_user_id, guard_off_loop

router = APIRouter()

_NOT_FOUND = "Not Found"


async def _local_account(request: Request) -> str:
    """The caller's account id, or 404 off a local backend or for an account
    the local seed never fills (a fixture account, a non-Google id)."""
    if not local_seed_watcher.watcher_enabled():
        raise HTTPException(status_code=404, detail=_NOT_FOUND)
    user_id = await guard_off_loop(get_session_user_id, request)
    if not local_seed_watcher.is_oauth_account(user_id):
        raise HTTPException(status_code=404, detail=_NOT_FOUND)
    return user_id


@router.get("/local-seed", include_in_schema=False)
async def local_seed_status(request: Request):
    """Where the signed-in account's local sample data stands. LOCAL ONLY.

    The post-sign-in routing asks here first: `pending`/`seeding` sends a new
    account to the hold screen instead of /onboarding, `ready` straight to the
    dashboard, `failed` (with `error`) offers to retry or continue anyway.
    The shapes are `local_seed_watcher.status_for`'s; a reseed run in this
    process is reported here too, though the account is onboarded.

    404 — the frontend's cue to keep its normal routing — on any non-local
    backend and for any account the watcher never seeds: a non-Google fixture
    account, a missing or soft-deleted one, an ensure_user_exists stub (no
    google_id). A `pending` answer, or a `failed` one whose retry is due,
    wakes the watcher, so the wait is one seed, not one idle poll.
    """
    user_id = await _local_account(request)
    status = await asyncio.to_thread(local_seed_watcher.status_for, user_id)
    if status is None:
        raise HTTPException(status_code=404, detail=_NOT_FOUND)
    if status["state"] == "pending" or (
        status["state"] == "failed" and status.get("retry_in_s") == 0
    ):
        local_seed_watcher.nudge()
    return status


@router.post("/local-seed", include_in_schema=False)
async def local_seed_reseed(request: Request):
    """Fill the caller's own account again. LOCAL ONLY.

    Body: a `source` of `local_demo` or a major key. `local_demo` wipes the
    account's study data and writes the local demo (rich copy + study layer);
    a major runs the admin seed's pack. Answers 202 `{"state": "seeding",
    "source"}` at once; progress is `GET /local-seed`. 400 for an unknown
    source or a malformed body, 404 off a local stack or for an account the
    local seed does not fill, 409 while a run is going for the account (a
    failed one is not going: "Retry now" posts here).
    """
    user_id = await _local_account(request)
    try:
        body = await request.json()
    except (json.JSONDecodeError, UnicodeDecodeError):
        body = None
    source = body.get("source") if isinstance(body, dict) else None
    try:
        started = await asyncio.to_thread(local_seed_watcher.start_reseed, user_id, source)
    except local_seed_watcher.UnknownSource:
        raise HTTPException(status_code=400, detail=f"Unknown seed source {source!r}") from None
    except local_seed_watcher.NotSeedable:
        raise HTTPException(status_code=404, detail=_NOT_FOUND) from None
    except local_seed_watcher.ReseedBusy:
        raise HTTPException(
            status_code=409, detail="A seed is already running for this account.",
        ) from None
    return JSONResponse(started, status_code=202)


@router.get("/local-seed/sources", include_in_schema=False)
async def local_seed_sources(request: Request):
    """Every source a local reseed may name, as SeedSource JSON (the majors,
    then the local demo). LOCAL ONLY; signed in."""
    await _local_account(request)
    from services.account_seed import sources

    return {"sources": await asyncio.to_thread(sources.seed_sources, local=True)}
