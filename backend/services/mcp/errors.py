"""The MCP package's domain errors; the routes map each back to HTTP."""
from __future__ import annotations


class McpError(Exception):
    """A refusal of a session route: `status` and a plain `detail`."""

    status = 400

    def __init__(self, detail: str = "") -> None:
        super().__init__(detail)
        self.detail = detail


class NotFound(McpError):
    """404: the flag is off, or the thing is not the caller's (one answer for
    both, so nothing about another student's request is revealed)."""

    status = 404

    def __init__(self, detail: str = "Not found") -> None:
        super().__init__(detail)


class Invalid(McpError):
    status = 422


class OAuthError(Exception):
    """An RFC 6749 error answered as JSON (`{"error", "error_description"}`)
    by the registration and token endpoints."""

    def __init__(self, error: str, description: str = "", status: int = 400) -> None:
        super().__init__(f"{error}: {description}")
        self.error = error
        self.description = description
        self.status = status


class AuthorizeFatal(Exception):
    """An /authorize request that must NOT be redirected back (unknown client,
    a redirect URI it did not register): RFC 6749 §4.1.2.1 says show an error
    instead, so a forged request cannot bounce a student anywhere."""

    def __init__(self, description: str) -> None:
        super().__init__(description)
        self.description = description


class ToolRefused(Exception):
    """A tool call Sapling will not do: answered as a tool error (the call
    reached a signed-in student; this is not an HTTP refusal). `code` is an
    enum (it rides ``mcp.tool_called``'s ``error_code``); `message` is what
    Claude is told, never data from another student."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
