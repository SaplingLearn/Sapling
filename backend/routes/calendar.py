"""
backend/routes/calendar.py

Syllabus extraction, assignment CRUD, Google Calendar sync. The Google Calendar
consent flow (/auth-url, /callback) lives in routes/calendar_connect.py.
Migrated from SQLite to Supabase REST API.

The connection's state — Disconnect (tokens deleted AND the grant revoked at
Google) and what a failed token refresh does — lives in
services/calendar_credentials.py (#765). Its typed errors reach the client
through ``_calendar_http_error`` as a coded 400/401/409/503, never a 500:

- 400 ``calendar_not_configured``     this deployment has no Google client.
- 401 ``calendar_not_connected``      no stored grant (never connected, or
                                      disconnected).
- 409 ``calendar_reconnect_required`` the stored grant is dead (revoked,
                                      expired, unrefreshable); it has been
                                      marked disconnected, so /status agrees
                                      and the student is told to reconnect.
- 503 ``calendar_unavailable``        Google did not answer; the grant is kept.
"""

import json
from datetime import date, datetime, timezone, timedelta

from fastapi import APIRouter, File, Form, HTTPException, Query, UploadFile
from fastapi import Request as FastAPIRequest
from fastapi.responses import JSONResponse
from starlette.background import BackgroundTask

from config import GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET
from db.connection import table
from models import SaveAssignmentsBody, StudyBlockBody, ExportBody, SyncBody, UpdateCalendarAssignmentBody
from services import academics
from services import calendar_credentials
from services.auth_guard import require_self, get_session_user_id, guard_off_loop
from services.calendar_service import (
    extract_assignments_from_file, extraction_failed, read_syllabus_upload, save_new_assignments,
)
from services.encryption import bind, decrypt, decrypt_if_present, encrypt
from services.request_context import current_request_id
from services import abuse_limits
from services.request_limits import aenforce_abuse_limit
from routes.calendar_connect import router as consent_router

try:
    from googleapiclient.discovery import build
    from google.oauth2.credentials import Credentials
    from google.auth.transport.requests import Request
    GOOGLE_AVAILABLE = True
except ImportError:
    GOOGLE_AVAILABLE = False

router = APIRouter()
# The Google Calendar consent flow (/auth-url, /callback) lives in its own
# module and is included here, so it shares this router's /api/calendar mount
# and its hide_calendar gate (main.py).
router.include_router(consent_router)


# ── Helpers ───────────────────────────────────────────────────────────────────

class CalendarAPIError(HTTPException):
    """A typed calendar connection error on the wire (#765): the legacy
    ``detail`` string plus ``error.code``, which main.py's HTTPException
    handler emits for a raise site that carries one (services/quiz/errors.py
    ::error_content, as the tutor's SESSION_ENDED 409 does). Same coded
    envelope the Gradescope typed auth errors answer with (#780)."""

    def __init__(self, status_code: int, code: str, detail: str):
        super().__init__(status_code=status_code, detail=detail)
        self.code = code


def _calendar_http_error(e: calendar_credentials.CalendarAuthError) -> CalendarAPIError:
    """The ONE calendar domain-error -> HTTP mapping (#765; the Gradescope
    shape, routes/gradescope.py::response_for_outcome). A dead grant is a 409
    ``calendar_reconnect_required``, never a 500: the student is told to
    reconnect, and services/calendar_credentials.py has already marked the
    connection disconnected so /status agrees."""
    return CalendarAPIError(e.status, e.code, e.detail)


def _get_refreshed_credentials(token_row: dict) -> "Credentials":
    user_id = token_row["user_id"]
    creds = Credentials(
        token=decrypt(token_row["access_token"], bind=bind("oauth_tokens", "access_token", user_id)),
        # NULL when Google never sent one; then there is nothing to refresh with.
        refresh_token=decrypt_if_present(
            token_row.get("refresh_token"), bind=bind("oauth_tokens", "refresh_token", user_id)),
        client_id=GOOGLE_CLIENT_ID,
        client_secret=GOOGLE_CLIENT_SECRET,
        token_uri="https://oauth2.googleapis.com/token",
    )

    needs_refresh = False
    if token_row.get("expires_at"):
        try:
            expiry = datetime.fromisoformat(token_row["expires_at"])
            if expiry.tzinfo is None:
                expiry = expiry.replace(tzinfo=timezone.utc)
            if (expiry - datetime.now(timezone.utc)).total_seconds() < 300:
                needs_refresh = True
        except ValueError:
            needs_refresh = True
    else:
        needs_refresh = True

    if needs_refresh and not creds.refresh_token:
        # Nothing to refresh with and the access token is past use: the row
        # cannot reach the calendar, so say "reconnect" instead of failing
        # inside Google's client on the next call (#765).
        raise calendar_credentials.unrefreshable(user_id)

    if needs_refresh and creds.refresh_token:
        try:
            creds.refresh(Request())
        except Exception as exc:  # noqa: BLE001 — classified by services/calendar_credentials.py
            # A revoked/expired refresh token used to raise out of here as an
            # unhandled 500 while /status still said "connected" (#765).
            raise calendar_credentials.refresh_failure(user_id, exc) from exc
        table("oauth_tokens").update(
            {
                "access_token": encrypt(
                    creds.token, bind=bind("oauth_tokens", "access_token", user_id)),
                # expires_at is TIMESTAMPTZ (migration 0024); "" is not a valid
                # timestamptz, so pass None when a refresh yields no expiry
                # (mirrors the auth.py callback which fixed the same hazard).
                "expires_at": creds.expiry.isoformat() if creds.expiry else None,
            },
            filters={"user_id": f"eq.{user_id}"},
        )

    return creds


def _require_google_creds(user_id: str) -> "Credentials":
    """The credentials a calendar call runs with, or a typed error answer: a
    400 ``calendar_not_configured``, the unchanged 401
    ``calendar_not_connected``, or (from the refresh) a 409
    ``calendar_reconnect_required`` / 503 ``calendar_unavailable`` (#765)."""
    if not GOOGLE_AVAILABLE or not GOOGLE_CLIENT_ID:
        raise _calendar_http_error(calendar_credentials.CalendarNotConfigured())
    token_rows = table("oauth_tokens").select(
        "user_id,access_token,refresh_token,expires_at",
        filters={"user_id": f"eq.{user_id}"},
    )
    if not token_rows:
        raise _calendar_http_error(calendar_credentials.CalendarNotConnected())
    try:
        return _get_refreshed_credentials(token_rows[0])
    except calendar_credentials.CalendarAuthError as e:
        raise _calendar_http_error(e) from e


def _all_day_end(due_date: str) -> str:
    """Google's all-day end date is EXCLUSIVE: an assignment due on the 15th
    is the event 15th -> 16th. An end equal to the start is an empty range,
    which Google refuses (from Luke's #917)."""
    return (date.fromisoformat(due_date[:10]) + timedelta(days=1)).isoformat()


def _course_meta_cached(offering_id, cache):
    if not offering_id:
        return {}
    if offering_id not in cache:
        course_id = academics.offering_course_id(offering_id)
        course = {}
        if course_id:
            rows = table("courses").select(
                "id,course_code,course_name",
                filters={"id": f"eq.{course_id}"}, limit=1,
            )
            course = rows[0] if rows else {}
        cache[offering_id] = {
            "course_id": course_id,
            "course_code": course.get("course_code"),
            "course_name": course.get("course_name"),
            "semester": (academics.term_for_offering(offering_id) or {}).get("label"),
        }
    return cache[offering_id]


def _owned_enrollment_ids(user_id) -> set:
    return {e["id"] for e in academics.user_enrollment_ids(user_id)}


#: The westernmost offset in use (UTC-12). A deadline's date is the student's
#: local date, and the server does not know their zone, so "today" is the
#: earliest date it can still be anywhere: a Gradescope item due today stays
#: listed until that day is over for every student, instead of vanishing on
#: the evening of its due date for anyone west of UTC.
_EARLIEST_LOCAL_OFFSET = timedelta(hours=-12)


def _earliest_local_today(now: datetime | None = None) -> date:
    return ((now or datetime.now(timezone.utc)) + _EARLIEST_LOCAL_OFFSET).date()


def _calendar_visibility_filter(now: datetime | None = None) -> str:
    # Gradescope supplies deadlines only while work is outstanding. Other
    # Calendar sources keep their history and manually added undated work.
    today = _earliest_local_today(now).isoformat()
    return f"(source.is.null,source.neq.gradescope,and(due_date.gte.{today},points_earned.is.null))"


def _read_assignments(user_id, *, due_gte=None, limit=None):
    enrollments = academics.user_enrollment_ids(user_id)
    if not enrollments:
        return []
    offering_by_enrollment = {e["id"]: e.get("offering_id") for e in enrollments}
    ids = ",".join(offering_by_enrollment.keys())
    filters = {"enrollment_id": f"in.({ids})", "or": _calendar_visibility_filter()}
    if due_gte:
        filters["due_date"] = f"gte.{due_gte}"
    rows = table("assignments").select(
        "id,enrollment_id,title,due_date,assignment_type,notes,google_event_id,source",
        filters=filters, order="due_date.asc", limit=limit,
    )
    cache = {}
    out = []
    for r in rows:
        meta = _course_meta_cached(offering_by_enrollment.get(r.get("enrollment_id")), cache)
        out.append({
            "id": r["id"],
            "user_id": user_id,
            "title": r["title"],
            "due_date": r["due_date"],
            "assignment_type": r.get("assignment_type"),
            "notes": decrypt_if_present(r.get("notes"), bind=bind("assignments", "notes", r)),
            "google_event_id": r.get("google_event_id"),
            "source": r.get("source"),
            "course_id": meta.get("course_id"),
            "semester": meta.get("semester"),
            "course_code": meta.get("course_code") or "",
            "course_name": meta.get("course_name") or "",
        })
    return out


# ── Syllabus extraction ───────────────────────────────────────────────────────

@router.post("/extract")
async def extract(request: FastAPIRequest, file: UploadFile = File(...), user_id: str = Form(None)):
    if user_id:
        await guard_off_loop(require_self, user_id, request)
    else:
        user_id = await guard_off_loop(get_session_user_id, request)
    await aenforce_abuse_limit(abuse_limits.SYLLABUS_EXTRACT, user_id)
    file_bytes, content_type = await read_syllabus_upload(file)  # 400 type / 413 size
    request_id = getattr(request.state, "request_id", None) or current_request_id() or ""
    try:
        return await extract_assignments_from_file(
            file_bytes, file.filename or "upload", content_type,
            user_id=user_id or "", request_id=request_id,
        )
    except HTTPException:
        raise  # e.g. the LLM budget's 429 (#119)
    except Exception:
        return extraction_failed(request_id)  # logged; never the exception text


# ── Assignment CRUD ───────────────────────────────────────────────────────────

@router.post("/save")
def save_assignments(body: SaveAssignmentsBody, request: FastAPIRequest):
    require_self(body.user_id, request)
    payload = [
        {
            "title": a.title,
            "course_id": a.course_id,
            "due_date": a.due_date,
            "assignment_type": a.assignment_type,
            "notes": a.notes,  # raw; save_new_assignments encrypts
        }
        for a in body.assignments
    ]
    # {saved_count, skipped_count, skipped: [{title, due_date, reason}]}
    return save_new_assignments(body.user_id, payload, source="manual")


@router.get("/upcoming/{user_id}")
def get_upcoming(user_id: str, request: FastAPIRequest):
    require_self(user_id, request)
    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    return {"assignments": _read_assignments(user_id, due_gte=today, limit=20)}


@router.get("/all/{user_id}")
def get_all_assignments(user_id: str, request: FastAPIRequest):
    """Return all assignments for a user (past and future) for the calendar view."""
    require_self(user_id, request)
    return {"assignments": _read_assignments(user_id)}


@router.patch("/assignments/{assignment_id}")
def update_assignment(assignment_id: str, body: UpdateCalendarAssignmentBody, request: FastAPIRequest):
    user_id = body.user_id
    if not user_id:
        raise HTTPException(status_code=400, detail="user_id is required")
    require_self(user_id, request)

    owned = _owned_enrollment_ids(user_id)
    if not owned:
        raise HTTPException(status_code=404, detail="Assignment not found")
    existing = table("assignments").select(
        "id",
        filters={"id": f"eq.{assignment_id}", "enrollment_id": f"in.({','.join(owned)})"},
        limit=1,
    )
    if not existing:
        raise HTTPException(status_code=404, detail="Assignment not found")

    ALLOWED = {"title", "due_date", "assignment_type"}  # course_id no longer settable here
    patch = {k: v for k, v in body.model_dump(exclude_unset=True).items() if k in ALLOWED}
    # A cleared date input arrives as "": that means "no date" (the column is
    # nullable since 0012), and "" is not a valid DATE literal for PostgREST.
    if patch.get("due_date") == "":
        patch["due_date"] = None
    if not patch:
        return {"updated": False}
    table("assignments").update(
        patch, filters={"id": f"eq.{assignment_id}", "enrollment_id": f"in.({','.join(owned)})"}
    )
    return {"updated": True}


@router.delete("/assignments/{assignment_id}")
def delete_assignment(assignment_id: str, request: FastAPIRequest, user_id: str = Query(...)):
    require_self(user_id, request)
    owned = _owned_enrollment_ids(user_id)
    if not owned:
        raise HTTPException(status_code=404, detail="Assignment not found")
    existing = table("assignments").select(
        "id",
        filters={"id": f"eq.{assignment_id}", "enrollment_id": f"in.({','.join(owned)})"},
        limit=1,
    )
    if not existing:
        raise HTTPException(status_code=404, detail="Assignment not found")
    table("assignments").delete(
        filters={"id": f"eq.{assignment_id}", "enrollment_id": f"in.({','.join(owned)})"}
    )
    return {"deleted": True}


@router.post("/suggest-study-blocks")
def suggest_study_blocks(body: StudyBlockBody, request: FastAPIRequest):
    require_self(body.user_id, request)
    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    assignments = _read_assignments(body.user_id, due_gte=today)
    blocks = []
    for a in assignments:
        cc = a.get("course_code") or ""
        cn = a.get("course_name") or ""
        course_label = f"[{cc}] " if cc else (f"{cn}: " if cn else "")
        blocks.append({
            "topic": f"{course_label}{a['title']}" if course_label else a["title"],
            "suggested_date": a["due_date"],
            "duration_minutes": 60,
            "reason": f"Due {a['due_date']}",
            "related_assignment_id": a["id"],
        })
    return {"study_blocks": blocks[:5]}


@router.get("/status/{user_id}")
def calendar_status(user_id: str, request: FastAPIRequest):
    """Whether the student's Google Calendar is connected. A token row exists
    only for a grant that covers the calendar scopes, created only by the
    consent flow (routes/calendar_connect.py), so the row is the answer — and
    a grant Google has refused clears it (#765, services/
    calendar_credentials.py::mark_disconnected), so "connected" can no longer
    outlive a revoked token."""
    require_self(user_id, request)
    rows = table("oauth_tokens").select(
        "access_token,expires_at",
        filters={"user_id": f"eq.{user_id}"},
    )
    if not rows or not rows[0].get("access_token"):
        return {"connected": False}
    return {"connected": True, "expires_at": rows[0]["expires_at"]}


@router.delete("/disconnect/{user_id}")
def disconnect(user_id: str, request: FastAPIRequest):
    """Disconnect Google Calendar: the stored tokens go AND the grant is
    revoked at Google (#765).

    Without the revoke, pressing Disconnect left Sapling's access to the
    student's Google account live until they removed it themselves. The revoke
    runs after the response (a blocking HTTP call to Google, best effort,
    never raises — services/account_credentials.py), so a slow or unreachable
    Google never fails or delays a disconnect that has already happened
    locally. Only `oauth_tokens` is touched: a calendar disconnect leaves the
    student's Gradescope login alone."""
    require_self(user_id, request)
    tokens = calendar_credentials.disconnect(user_id)
    return JSONResponse(
        {"disconnected": True},
        background=BackgroundTask(calendar_credentials.revoke_after_response, user_id, tokens),
    )


# ── Google Calendar import ────────────────────────────────────────────────────

@router.get("/import/{user_id}")
def import_from_google(
    user_id: str,
    request: FastAPIRequest,
    max_results: int = Query(50, ge=1, le=250),
    days_ahead: int = Query(30, ge=1, le=365),
):
    require_self(user_id, request)
    creds = _require_google_creds(user_id)
    service = build("calendar", "v3", credentials=creds)
    now = datetime.now(timezone.utc)
    result = (
        service.events()
        .list(
            calendarId="primary",
            timeMin=now.isoformat(),
            timeMax=(now + timedelta(days=days_ahead)).isoformat(),
            maxResults=max_results,
            singleEvents=True,
            orderBy="startTime",
        )
        .execute()
    )

    events = []
    for item in result.get("items", []):
        start = item.get("start", {})
        end = item.get("end", {})
        events.append({
            "google_event_id": item.get("id"),
            "title": item.get("summary", "(No title)"),
            "description": item.get("description", ""),
            "start_date": start.get("date") or start.get("dateTime", "")[:10],
            "end_date": end.get("date") or end.get("dateTime", "")[:10],
            "start_datetime": start.get("dateTime"),
            "end_datetime": end.get("dateTime"),
            "all_day": "date" in start,
            "html_link": item.get("htmlLink"),
            "location": item.get("location", ""),
        })
    return {"events": events, "count": len(events)}


# ── Sync (push all unsynced assignments to Google) ────────────────────────────

@router.post("/sync")
def sync_to_google(body: SyncBody, request: FastAPIRequest):
    require_self(body.user_id, request)
    creds = _require_google_creds(body.user_id)
    service = build("calendar", "v3", credentials=creds)

    owned = _owned_enrollment_ids(body.user_id)
    if not owned:
        return {"synced_count": 0}
    in_clause = f"in.({','.join(owned)})"
    unsynced = table("assignments").select(
        "id,enrollment_id,title,due_date,notes,google_event_id",
        filters={"enrollment_id": in_clause, "google_event_id": "is.null", "or": _calendar_visibility_filter()},
    )
    unsynced += table("assignments").select(
        "id,enrollment_id,title,due_date,notes,google_event_id",
        filters={"enrollment_id": in_clause, "google_event_id": "eq.", "or": _calendar_visibility_filter()},
    )

    enr_to_offering = {e["id"]: e.get("offering_id") for e in academics.user_enrollment_ids(body.user_id)}
    cache = {}
    synced = 0
    for a in unsynced:
        if not a.get("due_date"):
            continue
        meta = _course_meta_cached(enr_to_offering.get(a.get("enrollment_id")), cache)
        cc = meta.get("course_code") or ""
        cn = meta.get("course_name") or ""
        course_label = f"[{cc}] " if cc else (f"{cn}: " if cn else "")
        event = {
            "summary": f"{course_label}{a['title']}" if course_label else a["title"],
            "description": decrypt_if_present(
                a.get("notes"), bind=bind("assignments", "notes", a)) or "",
            "start": {"date": a["due_date"]},
            "end": {"date": _all_day_end(a["due_date"])},
        }
        created = service.events().insert(calendarId="primary", body=event).execute()
        table("assignments").update(
            {"google_event_id": created["id"]},
            filters={"id": f"eq.{a['id']}", "enrollment_id": in_clause},
        )
        synced += 1

    return {"synced_count": synced}


# ── Export (push selected assignments to Google) ──────────────────────────────

@router.post("/export")
def export_to_google(body: ExportBody, request: FastAPIRequest):
    require_self(body.user_id, request)
    creds = _require_google_creds(body.user_id)
    service = build("calendar", "v3", credentials=creds)

    owned = _owned_enrollment_ids(body.user_id)
    enr_to_offering = {e["id"]: e.get("offering_id") for e in academics.user_enrollment_ids(body.user_id)}
    in_clause = f"in.({','.join(owned)})" if owned else "in.()"
    cache = {}

    exported = 0
    skipped = 0
    for aid in body.assignment_ids:
        # #123: scope by enrollment_id membership, not just id. Without this an
        # authenticated caller could pass another user's assignment UUIDs to
        # read+decrypt their private notes, push them into the caller's calendar,
        # and stamp google_event_id onto the victim's row. Scoping to the caller's
        # own enrollment ids means a non-owned id returns no row and is skipped.
        if not owned:
            continue
        rows = table("assignments").select(
            "id,enrollment_id,title,due_date,notes,google_event_id",
            filters={"id": f"eq.{aid}", "enrollment_id": in_clause, "or": _calendar_visibility_filter()},
        )
        if not rows:
            continue
        a = rows[0]

        # Already exported, or no due date to put on a calendar (gradebook and
        # Gradescope items may be undated; Google rejects a null all-day date
        # and the export would fail partway). Same rule as sync_to_google.
        if a.get("google_event_id") or not a.get("due_date"):
            skipped += 1
            continue

        meta = _course_meta_cached(enr_to_offering.get(a.get("enrollment_id")), cache)
        cc = meta.get("course_code") or ""
        cn = meta.get("course_name") or ""
        course_label = f"[{cc}] " if cc else (f"{cn}: " if cn else "")

        event = {
            "summary": f"{course_label}{a['title']}" if course_label else a["title"],
            "description": decrypt_if_present(
                a.get("notes"), bind=bind("assignments", "notes", a)) or "",
            "start": {"date": a["due_date"]},
            "end": {"date": _all_day_end(a["due_date"])},
        }
        created = service.events().insert(calendarId="primary", body=event).execute()
        # Scope the write-back by enrollment_id membership (defense in depth):
        # never stamp google_event_id onto a row the caller doesn't own.
        table("assignments").update(
            {"google_event_id": created["id"]},
            filters={"id": f"eq.{aid}", "enrollment_id": in_clause},
        )
        exported += 1

    return {"exported_count": exported, "skipped_count": skipped}
