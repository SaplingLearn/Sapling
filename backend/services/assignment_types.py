"""
backend/services/assignment_types.py

The values ``assignments.assignment_type`` may hold, and the write-side guard
for a value no request model vetted.

The column has a six-value CHECK. A client's value is checked by the request
models (``models.AssignmentType``: a 422). A value that arrives another way,
the syllabus extraction's rows (saved by the upload pipeline, or echoed back
by the gradebook's review step, which has no type editor), cannot be fixed by
the student, so it is coerced to the default here and logged instead of
failing the whole insert on the CHECK. Same rule as the agents' output bounds
(``agents/_bounded.py``): enforce locally, keep the drift visible.
"""
from __future__ import annotations

import logging

logger = logging.getLogger(__name__)

#: assignments_assignment_type_check. Mirrors ``models.AssignmentType`` (a
#: Literal cannot be built from this tuple, and ``models`` imports services);
#: tests/test_assignment_types.py pins the two together.
ASSIGNMENT_TYPES = ("homework", "exam", "reading", "project", "quiz", "other")
DEFAULT_ASSIGNMENT_TYPE = "other"


def coerce_assignment_type(value, *, where: str) -> str | None:
    """``value`` when the CHECK allows it, None for no value (the column is
    nullable; each caller applies its own default), else
    ``DEFAULT_ASSIGNMENT_TYPE`` with a warning naming ``where``."""
    if value is None or value == "":
        return None
    if isinstance(value, str) and value in ASSIGNMENT_TYPES:
        return value
    logger.warning(
        "%s: assignment_type %.64r is not one the column allows; stored as %r",
        where, value, DEFAULT_ASSIGNMENT_TYPE,
    )
    return DEFAULT_ASSIGNMENT_TYPE
