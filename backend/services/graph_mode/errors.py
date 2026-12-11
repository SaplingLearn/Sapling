"""The one failure type the Graph Mode package raises.

Every handler body in this package raises ``GraphModeError``; the route
(``routes/graph_mode.py``) is the only place that knows about HTTP and maps it
to a status. Nothing here imports FastAPI.
"""

from __future__ import annotations


class GraphModeError(Exception):
    """A Graph Mode request that cannot be answered.

    ``status`` is what the route should answer with; ``message`` is a sentence
    a student can read.
    """

    def __init__(self, message: str, status: int = 400) -> None:
        super().__init__(message)
        self.message = message
        self.status = status


class ConceptNotFound(GraphModeError):
    def __init__(self, concept_id: str) -> None:
        super().__init__(f"No concept {concept_id} on this map.", status=404)
        self.concept_id = concept_id


class NoRoute(GraphModeError):
    def __init__(self, concept_id: str) -> None:
        super().__init__("There is no route to that concept yet.", status=404)
        self.concept_id = concept_id


class ExamNotFound(GraphModeError):
    def __init__(self, assignment_id: str) -> None:
        super().__init__("That exam is not on your calendar.", status=404)
        self.assignment_id = assignment_id


class MapChanged(GraphModeError):
    """A write that names a concept the database no longer holds (deleted
    while the request ran: a foreign-key refusal)."""

    def __init__(self) -> None:
        super().__init__(
            "Your map changed while this was saving. Reload it and try again.", status=409
        )


class TooMany(GraphModeError):
    """More ids in one call than the endpoint accepts."""

    def __init__(self, what: str, limit: int) -> None:
        super().__init__(f"At most {limit} {what} at a time.", status=422)
        self.limit = limit
