"""Shared by the check-item drafting tests: drafts, items and the fake
check_items table (#927).
"""

from __future__ import annotations

import json
from unittest.mock import MagicMock

from learning.checks import CheckItem, KEY_DISPUTED, RubricItem, WrongReason


def _draft(**over):
    from learning.checks import CheckItemDraft

    base = dict(
        concept="Learning Rate",
        format="free",
        difficulty=1,
        prompt="In one sentence, what does the learning rate control?",
        reference_answer="The size of each update step along the negative gradient.",
        final_answer="The size of each update step",
        rubric=["Names the step size.", "Ties it to the gradient direction."],
        wrong_keys=["rate_is_iterations"],
        wrong_texts=["Confuses the rate with the number of iterations."],
        chunk_ids=["c1"],
    )
    base.update(over)
    return CheckItemDraft(**base)


# The agent's mc_reason options (spec §13 A37): objects, the correct one flagged
# is_correct with no misconception, each distractor stating its own
# misconception (a key and a sentence). Written correct-first, as the prompt
# asks; code letters them, places the correct one (checks.lettered_options) and
# takes the item's common wrong reasons from the distractors
# (checks.common_wrong). A row is (text, is_correct, misconception_key), its
# misconception_text the key's in _MISCONCEPTIONS (so two rows with one key
# state one misconception) or one named after the option; or a 4-tuple that
# states its misconception_text itself.
_MC_OPTIONS = (
    ("The update step size", True, None),
    ("The iteration count", False, "rate_is_iterations"),
    ("The loss value", False, "rate_is_loss"),
    ("The gradient sign", False, "rate_is_sign"),
)

_MISCONCEPTIONS = {
    "rate_is_iterations": "Counts iterations.",
    "rate_is_loss": "Treats the rate as the loss.",
    "rate_is_sign": "Thinks it flips the sign.",
}


def _opts(*rows):
    from learning.checks import OptionDraft

    options = []
    for text, correct, key, *said in rows:
        if said:
            (misconception,) = said
        elif key is None:
            misconception = None
        else:
            misconception = _MISCONCEPTIONS.get(key, f"Picks {text} for a wrong reason.")
        options.append(
            OptionDraft(
                text=text,
                is_correct=correct,
                misconception_key=key,
                misconception_text=misconception,
            )
        )
    return options


def _mc_draft(**over):
    base = dict(
        format="mc_reason",
        prompt="Which quantity does the learning rate scale? Pick one and give your reason.",
        reference_answer=(
            "The update step size: the rate scales each step along the negative gradient. "
            "Final answer: The update step size."
        ),
        final_answer="The update step size",
        # A37: an mc_reason item's wrong reasons are its distractors' misconceptions
        wrong_keys=[],
        wrong_texts=[],
        options=_opts(*_MC_OPTIONS),
    )
    base.update(over)
    return _draft(**base)


def _item(**over):
    from learning.checks import CheckItem, RubricItem, WrongReason, question_hash

    prompt = over.pop("prompt", "What is a base case?")
    base = dict(
        id=over.pop("id", "i1"),
        course_id="c1",
        concept_key="recursion",
        document_id="d1",
        format="free",
        difficulty=1,
        prompt=prompt,
        reference_answer="The condition that stops recursion.",
        final_answer="The condition that stops recursion",
        rubric=[RubricItem(id="r1", text="stops"), RubricItem(id="r2", text="condition")],
        common_wrong=[WrongReason(key="no_stop", text="thinks recursion never stops")],
        source_chunk_ids=[],
        question_hash=question_hash(prompt),
        created_at=None,
    )
    return CheckItem(**{**base, **over})


def _inserted_ids(rows, *_a, ignore_duplicates=False, columns=None, **_k):
    """The representation PostgREST returns for an ON CONFLICT DO NOTHING
    insert of `rows` with nothing stored: every row, projected to `columns`."""
    if not columns:
        return []
    keep = columns.split(",")
    return [{c: r.get(c) for c in keep} for r in rows if isinstance(r, dict)]


def _cached_tables(data: dict):
    mocks: dict = {}

    def factory(name):
        if name not in mocks:
            rows = data.get(name, [])
            m = MagicMock()
            m.select.return_value = rows
            m.select_with_count.return_value = (rows, len(rows))  # db.connection.page_all
            m.upsert.return_value = []
            if name == "check_items":
                # Z09: a DO NOTHING insert into an empty table writes every row
                # and returns each one's projected columns
                m.upsert.side_effect = _inserted_ids
            m.delete.return_value = []
            mocks[name] = m
        return mocks[name]

    return factory, mocks


def _drafts_for(*concepts):
    from agents.check_items import CheckItemsOutput

    items = []
    for c in concepts:
        items += [
            _draft(concept=c, prompt=f"What does {c} control?"),
            _draft(concept=c, format="teachback", prompt=f"Teach a peer what {c} does."),
        ]
    return CheckItemsOutput(items=items)


_CHUNK = {"id": "c1", "chunk_index": 0, "chunk_text": "learning rate text", "doc_id": "doc-1"}


class _ItemsTable:
    """A stateful check_items table: upsert keeps rows by id, select keeps the
    rows every `eq.` filter matches (course_id, concept_key, format)."""

    def __init__(self, rows=()):
        self.rows = {r["id"]: dict(r) for r in rows}
        self.upserts: list[list[dict]] = []
        self.selects: list[dict] = []
        self.columns: list[str] = []  # each select's columns, in order

    def upsert(self, rows, on_conflict=None, ignore_duplicates=False, columns=None):
        self.upserts.append([dict(r) for r in rows])
        written = []
        for row in rows:
            if ignore_duplicates and row["id"] in self.rows:
                continue  # ON CONFLICT DO NOTHING: a stored row is never rewritten
            self.rows[row["id"]] = dict(row)
            written.append(row)
        # PostgREST's representation: only the rows written (DO NOTHING
        # returns none for a skipped row), projected to `columns`
        return _inserted_ids(written, columns=columns)

    def select(self, columns, filters=None, order=None, limit=None):
        self.selects.append(dict(filters or {}))
        self.columns.append(columns)
        return [
            r for r in self.rows.values()
            if all(self._matches(r.get(k), v) for k, v in (filters or {}).items())
        ]

    @staticmethod
    def _matches(cell, value) -> bool:
        """`eq.` and `is.null` as PostgREST reads them (a text[] literal, a
        boolean); any other operator is not modelled and matches."""
        if value == "is.null":
            return cell is None
        if not value.startswith("eq."):
            return True
        want = value[3:]
        if isinstance(cell, bool):
            return want == ("true" if cell else "false")
        if isinstance(cell, list):
            return want == "{" + ",".join(f'"{c}"' for c in cell) + "}"
        return str(cell) == want

    def delete(self, filters=None):
        return []

    def mc_reason(self, concept_key):
        return [
            r
            for r in self.rows.values()
            if r["concept_key"] == concept_key and r["format"] == "mc_reason"
        ]


def _mc(concept, difficulty, **over):
    """A valid mc_reason draft of `concept` at `difficulty`, its stem unique."""
    over.setdefault(
        "prompt",
        f"Which quantity does the {concept.lower()} scale at level {difficulty}? "
        "Pick one and give your reason.",
    )
    return _mc_draft(concept=concept, difficulty=difficulty, **over)


def _row(item: CheckItem) -> dict:
    """A stored row of `item` as PostgREST returns it (encrypted columns)."""
    from services.encryption import encrypt_if_present, encrypt_json

    return {
        "id": item.id,
        "course_id": item.course_id,
        "concept_key": item.concept_key,
        "document_id": item.document_id,
        "format": item.format,
        "difficulty": item.difficulty,
        "prompt": encrypt_if_present(item.prompt),
        "reference_answer": encrypt_if_present(item.reference_answer),
        "rubric_json": encrypt_if_present(json.dumps([r.model_dump() for r in item.rubric])),
        "common_wrong_json": encrypt_if_present(json.dumps([w.model_dump() for w in item.common_wrong])),
        "options_json": encrypt_json([o.model_dump() for o in item.options]) if item.options else None,
        "correct_option": encrypt_if_present(item.correct_option),
        "answer_kind": item.answer_kind,
        "canonical_answer": encrypt_if_present(item.canonical_answer),
        "tolerance": item.tolerance,
        "canonical_verified": item.canonical_verified,
        "stepwise": False,
        "source_chunk_ids": [],
        "source_document_ids": ["doc-1"],
        "question_hash": item.question_hash,
        "graded": False,
        "created_at": "2026-11-08T00:00:00+00:00",
        "final_answer": encrypt_if_present(item.final_answer),
        "lint_flags": item.lint_flags,
    }


class _AuditTables:
    """check_item_audits and check_items, recording every call."""

    def __init__(self, earlier=None, rows=None):
        self.earlier = earlier
        self.rows = rows if rows is not None else [{"id": "i1", "lint_flags": [KEY_DISPUTED]}]
        self.calls: list[tuple] = []

    def __call__(self, name):
        rec = self

        class _T:
            def select(self, columns, filters=None, limit=None, **kw):
                rec.calls.append(("select", name, columns, filters))
                if name == "check_item_audits":
                    return [rec.earlier] if rec.earlier else []
                return rec.rows

            def upsert(self, rows, on_conflict=None):
                rec.calls.append(("upsert", name, rows, on_conflict))
                return []

            def update(self, row, filters=None, **kw):
                rec.calls.append(("update", name, row, filters))
                return []

        return _T()


def _stored(qh="qh-1", *, options=None, correct=None, lint=None, fmt=None, prompt="Q?", **over):
    """A decrypted CheckItem as the service returns it."""
    return CheckItem(
        id=over.pop("id", f"id-{qh}"),
        course_id=over.pop("course_id", "c1"),
        concept_key=over.pop("concept_key", "recursion"),
        format=fmt or ("mc_reason" if options else "free"),
        difficulty=over.pop("difficulty", 2),
        prompt=prompt,
        reference_answer="A reference. Final answer: the base case.",
        final_answer=over.pop("final_answer", "the base case"),
        rubric=[RubricItem(id="r1", text="a"), RubricItem(id="r2", text="b")],
        common_wrong=[WrongReason(key="w", text="a wrong reason")],
        options=options,
        correct_option=correct,
        source_chunk_ids=[],
        question_hash=qh,
        lint_flags=lint,
        **over,
    )


PASSAGES = [
    {"id": "chunk-1", "text": "A load factor is entries over buckets."},
    {"id": None, "text": "Tables resize."},
]
