"""Clov in the Library: one conversation about whatever the student has open.

``routes/clov.py`` is the HTTP layer over these (spec
``.plans/library-tabs-and-clov-spec.md`` section 5).

- ``sources``: what one question may read, each cut to its share: a document's
  original, its notes, or the list of the student's documents.
- ``asking``: the question as the model gets it, and the answer behind the
  limit and the integrity guard.
- ``passages``: the parts of a long document that the question is about.
- ``links``: the quotes an answer rests on, checked against the document.
- ``offers``: suggested changes to the notes, and blocks to put in them.
- ``chats``: the student's saved chats, encrypted.
"""
from services.clov.asking import Question, answer, question
from services.clov.chats import MAX_TITLE, delete_chat, list_chats, read_chat, rename_chat
from services.clov.sources import MAX_SOURCES

__all__ = [
    "MAX_SOURCES", "MAX_TITLE", "Question", "answer", "delete_chat", "list_chats", "question",
    "read_chat", "rename_chat",
]
