"""The tutor_artifacts domain's one error: a request the package refuses, with
the HTTP status and detail `routes/tutor_artifacts.py` answers it with."""
from __future__ import annotations


class TutorArtifactError(Exception):
    """`reason`: why, in the chat's words (`chat._WHY`), when the status alone
    does not say it."""

    def __init__(self, status: int, detail: str, reason: str | None = None):
        super().__init__(detail)
        self.status, self.detail, self.reason = status, detail, reason
