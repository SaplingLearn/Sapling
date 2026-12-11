import logging
import uuid

from fastapi import APIRouter, File, HTTPException, Request, UploadFile

from db.connection import table
from models import SubmitFeedbackBody, SubmitIssueReportBody
from services.auth_guard import get_session_user_id, guard_off_loop
from services import storage_service
from services.encryption import bind, encrypt_if_present
from services import abuse_limits
from services.request_limits import aenforce_abuse_limit, enforce_abuse_limit, read_within_limit
from services.upload_validation import sniff_image
from services.tutor_sessions import session_owned_by

logger = logging.getLogger(__name__)

router = APIRouter()

# #231: issue-report screenshots upload here. They used to be written by the
# frontend with the public anon key; this endpoint moves the write server-side
# (service role) so the bucket can be made private.
MAX_SCREENSHOT_BYTES = 5 * 1024 * 1024  # 5 MB
ALLOWED_SCREENSHOT_TYPES = {"image/png", "image/jpeg", "image/webp", "image/gif"}
UNSUPPORTED_SCREENSHOT_DETAIL = "Unsupported image type. Allowed: PNG, JPEG, WEBP, GIF."
FOREIGN_SCREENSHOT_DETAIL = "A screenshot must be one you uploaded with this report."


@router.post("/feedback")
def submit_feedback(body: SubmitFeedbackBody, request: Request):
    # #134: attribute the row to the SESSION user — body.user_id stays on the
    # wire for backward compatibility (the frontend sends it) but is never
    # trusted; an unauthenticated caller gets a 401 instead of writing rows
    # under an arbitrary user_id.
    user_id = get_session_user_id(request)  # 401 if unauthenticated
    enforce_abuse_limit(abuse_limits.FEEDBACK_SUBMIT, user_id)
    # 0026_ops: feedback.id is now a TEXT PK (was SERIAL). Follow the repo
    # convention (services/academics.py, graph_service.py) and hand-build it
    # rather than relying on the DB default. user_id/session_id now carry real
    # FKs (users / sessions), which the session / request body satisfy.
    # Link the row to a tutor session only if that session is the caller's.
    # An unowned (or missing, or still-pending — no row yet for the FK) id is
    # dropped rather than failing the feedback, and so is the link when the
    # ownership lookup itself fails: the feedback is what matters.
    session_id = body.session_id
    if session_id:
        try:
            owned = session_owned_by(session_id, user_id, allow_pending=False)
        except Exception:
            logger.warning(
                "Feedback session-ownership lookup failed; dropping the session link",
                exc_info=True,
            )
            owned = False
        if not owned:
            session_id = None
    feedback_id = str(uuid.uuid4())
    table("feedback").insert({
        "id": feedback_id,
        "user_id": user_id,
        "type": body.type,
        "rating": body.rating,
        "selected_options": body.selected_options,
        "comment": encrypt_if_present(body.comment, bind=bind("feedback", "comment", feedback_id)),
        "session_id": session_id,
        "topic": encrypt_if_present(body.topic, bind=bind("feedback", "topic", feedback_id)),
    })
    return {"ok": True}


@router.post("/issue-reports")
def submit_issue_report(body: SubmitIssueReportBody, request: Request):
    # #134: same contract as submit_feedback — the session, not the body,
    # decides who the report is attributed to.
    user_id = get_session_user_id(request)  # 401 if unauthenticated
    # P1-09: the model admits only `<user id>/<uuid>.<ext>` upload paths; each
    # must also be under the caller's OWN prefix, i.e. a screenshot they
    # uploaded through /issue-reports/screenshot. Refused before the abuse
    # limit, like the model's own 422s.
    if any(p.split("/", 1)[0] != user_id for p in body.screenshot_urls):
        raise HTTPException(status_code=422, detail=FOREIGN_SCREENSHOT_DETAIL)
    enforce_abuse_limit(abuse_limits.ISSUE_REPORT_SUBMIT, user_id)
    # 0026_ops: issue_reports.id is now a TEXT PK (was SERIAL); user_id now has
    # a real FK to users(id). Hand-build the text PK per repo convention.
    report_id = str(uuid.uuid4())
    table("issue_reports").insert({
        "id": report_id,
        "user_id": user_id,
        "topic": encrypt_if_present(body.topic, bind=bind("issue_reports", "topic", report_id)),
        "description": encrypt_if_present(
            body.description, bind=bind("issue_reports", "description", report_id),
        ),
        "screenshot_urls": body.screenshot_urls,
    })
    return {"ok": True}


@router.post("/issue-reports/screenshot")
async def upload_issue_screenshot(request: Request, file: UploadFile = File(...)):
    """Auth-gated, server-side upload for issue-report screenshots (#231).

    Replaces the frontend's direct anon-key upload to issues-media-files so the
    bucket can be made private (Phase 2b). Validates type + size (the #220/#229
    pattern), uploads with the service role, and returns the storage PATH (not a
    public URL); the path is stored in issue_reports.screenshot_urls and reviewed
    via the dashboard / a signed URL.
    """
    user_id = await guard_off_loop(get_session_user_id, request)  # 401 if unauthenticated
    await aenforce_abuse_limit(abuse_limits.ISSUE_SCREENSHOT_UPLOAD, user_id)
    if (file.content_type or "") not in ALLOWED_SCREENSHOT_TYPES:
        raise HTTPException(
            status_code=415,
            detail=UNSUPPORTED_SCREENSHOT_DETAIL,
        )
    content = await read_within_limit(file, MAX_SCREENSHOT_BYTES)  # 413 if oversize
    if not content:
        raise HTTPException(status_code=400, detail="Empty file.")
    # The bytes decide what is stored, not the client's Content-Type or file
    # name: an HTML or SVG file labelled image/png is refused, and the stored
    # object's type and extension are the ones its signature names.
    content_type = sniff_image(content)
    if content_type not in ALLOWED_SCREENSHOT_TYPES:
        raise HTTPException(status_code=415, detail=UNSUPPORTED_SCREENSHOT_DETAIL)
    path = await storage_service.upload_issue_screenshot(user_id, content, content_type)
    return {"path": path}
