"""The sync's own failures, each one something an operator can act on."""
from __future__ import annotations


class OfferingsSyncError(Exception):
    """Base class: the message is written for the person running the sync."""


class UnknownSchoolError(OfferingsSyncError):
    """No registrar feed is registered for this school slug."""


class TermNotPublishedError(OfferingsSyncError):
    """The feed does not list this term (yet, or any more)."""


class SourceRefusedError(OfferingsSyncError):
    """The feed stopped answering usefully: blocked, rate limited, or it kept
    sending something that is not the data. The run stops rather than push."""
