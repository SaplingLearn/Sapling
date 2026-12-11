"""Helpers quiz v2 and the old quiz both use (plan Phase 2 step 0).

These are the pieces of ``services/quiz/`` that outlive it: Phase 4 deletes
the old quiz package, and anything it shares with v2 has to have moved out
first or the delete takes working code with it. Nothing here imports
``services.quiz``, so the dependency only ever points this way.

``text``, ``numbers``, ``identity`` and ``algebra`` are PURE — stdlib and
hashlib only — and the graders depend on that: they are imported by modules
the learning-loop invariant suite scans. ``repetition`` is not: it reads
stored attempts through ``db.connection`` and decrypts them.

So this package deliberately re-exports NOTHING. An eager
``from .repetition import ...`` here would drag the database client and the
encryption key into every import of a pure helper, and a pure module would
stop being importable without a key. Import the submodule you want, or read
the name off ``services.quiz_v2``, whose exports resolve lazily.
"""

from __future__ import annotations

__all__: list[str] = []
