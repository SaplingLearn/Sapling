"""The four MCP events (EVENT_TAXONOMY; PostHog via the log_event mirror).
Ids, enums, booleans and counts only: never a client's self-chosen name, a
note, a title, a tool argument or a result."""
from __future__ import annotations

from services import events_service
from services.mcp.urls import SCOPES


def connected(user_id: str, connection_id: str, client_id: str, *, replaced: bool) -> None:
    events_service.log_event(
        "mcp.connected", category="audit", user_id=user_id,
        payload={"connection_id": connection_id, "client_id": client_id, "replaced": replaced},
    )


def disconnected(user_id: str, connection_id: str, reason: str) -> None:
    events_service.log_event(
        "mcp.disconnected", category="audit", user_id=user_id,
        payload={"connection_id": connection_id, "reason": reason},
    )


def scope_changed(user_id: str, connection_id: str, scopes: list[str], course_ids) -> None:
    events_service.log_event(
        "mcp.scope_changed", category="audit", user_id=user_id,
        payload={
            "connection_id": connection_id,
            "scopes": {s: s in scopes for s in SCOPES},
            "all_courses": course_ids is None,
            "course_count": 0 if course_ids is None else len(course_ids),
        },
    )


def tool_called(user_id: str, connection_id: str, tool: str, *, ok: bool,
                latency_ms: int, error_code: str | None) -> None:
    events_service.log_event(
        "mcp.tool_called", category="usage", user_id=user_id,
        payload={"connection_id": connection_id, "tool": tool, "ok": ok,
                 "latency_ms": latency_ms, "error_code": error_code},
    )
