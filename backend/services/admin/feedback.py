"""
backend/services/admin/feedback.py

Feedback + issue reports (#520). These tables are 🔒 at rest
(comment/topic/description); the Supabase dashboard shows ciphertext, so the
admin portal is the only human-readable surface.

Moved verbatim out of ``routes/admin.py`` (#118); the route keeps the
auth checks and maps ``services.admin.errors`` to HTTP statuses.
"""
from __future__ import annotations

from db.connection import table
from services.encryption import bind, decrypt_if_present, decrypt_json_column
from services.profiles import get_display_names


def list_feedback(limit: int = 200):
    rows = table("feedback").select(
        "id,user_id,type,rating,selected_options,comment,session_id,topic,created_at",
        order="created_at.desc",
        limit=max(1, min(int(limit), 500)),
    ) or []
    names = get_display_names([r["user_id"] for r in rows])
    for r in rows:
        r["comment"] = decrypt_if_present(r.get("comment"), bind=bind("feedback", "comment", r))
        r["topic"] = decrypt_if_present(r.get("topic"), bind=bind("feedback", "topic", r))
        r["user_name"] = names.get(r["user_id"], "")
    return {"feedback": rows}


def list_issue_reports(limit: int = 200):
    rows = table("issue_reports").select(
        "id,user_id,topic,description,screenshot_urls,created_at,source,details",
        order="created_at.desc",
        limit=max(1, min(int(limit), 500)),
    ) or []
    names = get_display_names([r["user_id"] for r in rows])
    for r in rows:
        r["topic"] = decrypt_if_present(r.get("topic"), bind=bind("issue_reports", "topic", r))
        r["description"] = decrypt_if_present(
            r.get("description"), bind=bind("issue_reports", "description", r),
        )
        # A report Claude sent through the MCP (report_bug) carries its
        # structured fields, 🔒 JSON; an app report has none. Untrusted
        # student-side input either way: shown, never followed.
        r["details"] = decrypt_json_column(
            r.get("details"), bind=bind("issue_reports", "details", r),
        )
        r["source"] = r.get("source") or "app"
        r["user_name"] = names.get(r["user_id"], "")
    return {"reports": rows}
