"""Clov in the Library: one conversation about whatever the student has open.

``routes/clov.py`` is the HTTP layer over these (spec
``.plans/library-tabs-and-clov-spec.md`` section 5).

- ``sources``: what one question may read, each cut to its share: a document's
  original, its notes, or the list of the student's documents.
- ``asking``: the question as the model gets it, and the answer behind the
  limit and the integrity guard.
"""
from services.clov.asking import Question, answer, question
from services.clov.sources import MAX_SOURCES

__all__ = ["MAX_SOURCES", "Question", "answer", "question"]
