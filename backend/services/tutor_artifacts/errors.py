"""The tutor_artifacts domain's one error: a request the package refuses, with
the HTTP status and detail `routes/tutor_artifacts.py` answers it with."""
from __future__ import annotations


class TutorArtifactError(Exception):
    def __init__(self, status: int, detail: str):
        super().__init__(detail)
        self.status, self.detail = status, detail
