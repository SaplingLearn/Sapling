"""``report_bug`` (Trov #167): Claude files a bug report for the student.

A thin wrapper over ``services/issue_reports.submit``, the writer behind the
app's Report a bug form (``POST /api/issue-reports``), with that route's
abuse limit (``ISSUE_REPORT_SUBMIT``, the student's own budget) and the
connection's ``bugs`` switch.

Every field is required so a coding agent writes a report someone can act
on. The server adds what the agent may not choose: the student (the
token's), ``source='mcp'``, the connection id and the app version
(``config.build_commit``). ``summary`` and ``what_happened`` land in the
report's 🔒 ``topic`` and ``description`` (what the admin list already
shows); everything else in the 🔒 JSON ``details`` (20261212231958). The
report is untrusted student-side input: it is stored and shown, and no model
reads it.
"""
from __future__ import annotations

from typing import Literal

from pydantic import Field, model_validator

import config
from db.scope import service_scope
from models import LONG_TEXT_MAX, SHORT_TEXT_MAX
from services import issue_reports
from services.abuse_limits import ISSUE_REPORT_SUBMIT
from services.mcp import guards
from services.mcp.registry import Args
from services.mcp.tokens import Principal

DETAIL_MAX = 4_000
STEP_MAX = 1_000
STEPS_MAX = 30
REQUEST_IDS_MAX = 20


class Where(Args):
    page_or_tool: str = Field(min_length=1, max_length=SHORT_TEXT_MAX,
                              description="The Sapling page (e.g. /notetaker) or MCP tool name.")
    course_id: str | None = Field(default=None, max_length=64,
                                  description="The course it happened in, if any.")


class ReportBugArgs(Args):
    summary: str = Field(min_length=1, max_length=SHORT_TEXT_MAX, description="One line.")
    what_happened: str = Field(min_length=1, max_length=LONG_TEXT_MAX)
    expected: str = Field(min_length=1, max_length=DETAIL_MAX)
    steps: list[str] = Field(min_length=1, max_length=STEPS_MAX,
                             description="Steps to reproduce, in order.")
    where: Where
    when: str = Field(min_length=1, max_length=100,
                      description="When it happened (ISO 8601, or as precise as known).")
    error_text: str = Field(max_length=LONG_TEXT_MAX,
                            description="The exact error shown, or an empty string if none.")
    request_ids: list[str] = Field(max_length=REQUEST_IDS_MAX,
                                   description="X-Request-ID values seen, or an empty list.")
    environment: Literal["production", "staging"]
    client: Literal["claude_chat", "claude_code", "other"]
    severity: Literal["low", "medium", "high", "critical"]

    @model_validator(mode="after")
    def _item_bounds(self):
        if any(not s.strip() or len(s) > STEP_MAX for s in self.steps):
            raise ValueError(f"each step is 1 to {STEP_MAX} characters")
        if any(not r.strip() or len(r) > 100 for r in self.request_ids):
            raise ValueError("each request id is 1 to 100 characters")
        return self


def report_bug(principal: Principal, args: ReportBugArgs) -> dict:
    guards.require_scope(principal, "bugs")
    guards.charge(ISSUE_REPORT_SUBMIT, principal)
    details = {
        "expected": args.expected,
        "steps": list(args.steps),
        "where": args.where.model_dump(),
        "when": args.when,
        "error_text": args.error_text,
        "request_ids": list(args.request_ids),
        "environment": args.environment,
        "client": args.client,
        "severity": args.severity,
        # Server-added: never an argument.
        "app_version": config.build_commit(),
    }
    with service_scope():  # source='mcp' + the connection (a student's token stores 'app')
        report_id = issue_reports.submit(
            principal.user_id, topic=args.summary, description=args.what_happened,
            details=details, source="mcp", mcp_connection_id=principal.connection_id,
        )
    return {"report_id": report_id, "received": True}
