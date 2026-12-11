"""backend/services/quiz_v2/ — the quiz v2 domain (docs/design/quiz-v2.md).

The new quiz is a surface on the AI learning system, not a second brain: every
belief, every piece of evidence, every review and every misconception stays the
learning loop's (``backend/learning/**``). This package plans, writes, checks,
serves and grades items, and hands each graded answer to the loop's single
writer.

There is no flag: this is the quiz a student takes at ``/quiz`` (a clean
swap, owner 2026-12-08), under the ``hide_quiz`` nav gate.

The public names resolve lazily, as ``services/quiz/__init__.py``'s do: the
service modules import agents and models that import back, so an eager import
here would be a cycle. ``shared`` holds the pieces the old quiz package also
uses (plan Phase 2 step 0) and is pure, so it is safe to reach from anywhere.
"""

from __future__ import annotations

import importlib
from typing import TYPE_CHECKING

if TYPE_CHECKING:  # the lazy names, spelled out so pyright and an IDE see them
    from services.quiz_v2.shared.identity import (  # noqa: F401
        QUESTION_HASH_LEN,
        question_hash,
        wire_question_hash,
    )
    from services.quiz_v2.catalog import (  # noqa: F401
        TYPE_KEYS,
        config_payload,
        session_budget_ms,
    )
    from services.quiz_v2.errors import (  # noqa: F401
        QuizV2Error,
        QuizV2ErrorCode,
    )
    from services.quiz_v2.shared.algebra import (  # noqa: F401
        equivalent_algebra,
        parse_algebra,
    )
    from services.quiz_v2.shared.numbers import numeric_value  # noqa: F401
    from services.quiz_v2.shared.repetition import (  # noqa: F401
        RECENT_QUESTION_LIMIT,
        RecentQuestion,
        recent_question_identities,
    )
    from services.quiz_v2.shared.text import (  # noqa: F401
        normalize_answer,
        normalize_text,
    )
    from services.quiz_v2.store import concept_answers  # noqa: F401
    from services.quiz_v2.wire import LEARNING_SYSTEM  # noqa: F401
from typing import TYPE_CHECKING

if TYPE_CHECKING:  # the lazy names, spelled out so pyright and an IDE see them
    from services.quiz_v2.shared.identity import (  # noqa: F401
        QUESTION_HASH_LEN,
        question_hash,
        wire_question_hash,
    )
    from services.quiz_v2.shared.numbers import numeric_value  # noqa: F401
    from services.quiz_v2.shared.text import (  # noqa: F401
        normalize_answer,
        normalize_text,
    )

#: Public name → the module in this package that defines it.
_PUBLIC = {
    # Shared helpers (plan Phase 2 step 0). services/quiz/ imports these
    # through this package, per the .importlinter `domains` contract: a domain
    # reaches another only through its __init__.
    "normalize_answer": "shared.text",
    "normalize_text": "shared.text",
    "numeric_value": "shared.numbers",
    "QUESTION_HASH_LEN": "shared.identity",
    "question_hash": "shared.identity",
    "wire_question_hash": "shared.identity",
    "equivalent_algebra": "shared.algebra",
    "parse_algebra": "shared.algebra",
    "RECENT_QUESTION_LIMIT": "shared.repetition",
    "RecentQuestion": "shared.repetition",
    "recent_question_identities": "shared.repetition",
    # The quiz v2 domain itself. services/quiz/errors.py reads
    # QuizV2ErrorCode through here so the envelope knows a v2 code.
    "QuizV2Error": "errors",
    "QuizV2ErrorCode": "errors",
    "TYPE_KEYS": "catalog",
    "config_payload": "catalog",
    "session_budget_ms": "catalog",
    # Graph Mode's signals (services/graph_mode/map.py): the student's graded
    # answers per concept, and whether those answers move mastery yet.
    "concept_answers": "store",
    "LEARNING_SYSTEM": "wire",
}

__all__ = sorted(_PUBLIC)


def __getattr__(name: str):
    module = _PUBLIC.get(name)
    if module is None:
        raise AttributeError(f"module {__name__!r} has no attribute {name!r}")
    return getattr(importlib.import_module(f"{__name__}.{module}"), name)
