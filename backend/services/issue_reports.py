"""The one writer of ``issue_reports``: the app's Report a bug form
(``POST /api/issue-reports``, routes/feedback.py) and the MCP ``report_bug``
tool (services/mcp/bugs.py) both insert through :func:`submit`.

``topic`` and ``description`` are 🔒 text and ``details`` 🔒 JSON, each sealed
for its own cell (``encryption.bind``), so the row id is minted here first.
A report from the app keeps exactly the insert it always had (no ``details``,
no provenance columns: the defaults say ``app``); an MCP report carries
``source='mcp'`` and its connection, written by the caller as the service
role (a student's token cannot set them: trg_issue_reports_mcp_provenance,
20261212231958).

Every report emits ``issue_report.submitted`` (ids and enums only, never the
text).
"""
from __future__ import annotations

import uuid
from typing import Literal

from db.connection import table
from services import events_service
from services.encryption import bind, encrypt_if_present, encrypt_json

Source = Literal["app", "mcp"]


def submit(
    user_id: str,
    *,
    topic: str,
    description: str,
    screenshot_urls: list[str] | None = None,
    details: dict | None = None,
    source: Source = "app",
    mcp_connection_id: str | None = None,
) -> str:
    """Insert one report for `user_id` and return its id."""
    report_id = str(uuid.uuid4())
    row: dict = {
        "id": report_id,
        "user_id": user_id,
        "topic": encrypt_if_present(topic, bind=bind("issue_reports", "topic", report_id)),
        "description": encrypt_if_present(
            description, bind=bind("issue_reports", "description", report_id),
        ),
        "screenshot_urls": list(screenshot_urls or []),
    }
    if details is not None:
        row["details"] = encrypt_json(details, bind=bind("issue_reports", "details", report_id))
    if source != "app":
        row["source"] = source
        row["mcp_connection_id"] = mcp_connection_id
    table("issue_reports").insert(row)
    payload: dict = {
        "report_id": report_id, "source": source,
        "screenshots": len(row["screenshot_urls"]),
    }
    if source == "mcp":
        payload["connection_id"] = mcp_connection_id
        for key in ("severity", "environment", "client"):
            payload[key] = (details or {}).get(key)
    events_service.log_event(
        "issue_report.submitted", category="usage", user_id=user_id, payload=payload,
    )
    return report_id
