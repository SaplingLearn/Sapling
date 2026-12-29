"""Shared by the quiz evidence-only tests (#927)."""

from datetime import datetime
from unittest.mock import MagicMock, patch

from tests.db_fakes import with_async_twins
from tests.split_patches import patch_quiz
from tests.support.quiz import _loop_table, _noop_ctx_agent, client


class _Claims:
    """quiz_evidence_claims in memory: the INSERT ... ON CONFLICT DO NOTHING and
    the conditional stale-claim UPDATE, with Postgres's one-winner semantics."""

    def __init__(self, rows=None, *, fail=False):
        self.rows = dict(rows or {})  # question_hash -> claimed_at (datetime)
        self.fail = fail
        self.calls: list = []

    def handle(self):
        h = MagicMock()

        def insert_ignore_duplicates(rows, on_conflict=None):
            self.calls.append(("insert", on_conflict, [r["question_hash"] for r in rows]))
            if self.fail:
                raise RuntimeError("down")
            out = []
            for r in rows:
                if r["question_hash"] not in self.rows:
                    self.rows[r["question_hash"]] = datetime.fromisoformat(r["claimed_at"])
                    out.append(dict(r))
            return out

        def update(data, filters=None, **kw):
            self.calls.append(("update", dict(filters or {})))
            hashes = filters["question_hash"][len("in.(") : -1].split(",")
            cutoff = datetime.fromisoformat(filters["claimed_at"][len("lt.") :])
            out = []
            for qh in hashes:
                qh = qh.strip('"')
                if qh in self.rows and self.rows[qh] < cutoff:
                    self.rows[qh] = datetime.fromisoformat(data["claimed_at"])
                    out.append({"question_hash": qh})
            return out

        h.insert_ignore_duplicates.side_effect = insert_ignore_duplicates
        h.update.side_effect = update
        return h


def _farm_tables(claims: _Claims):
    base = _loop_table()
    return lambda name: claims.handle() if name == "quiz_evidence_claims" else base(name)


def _submit_with(factory, apply_mock, *, help_floors=None, help_fail=False):
    def _max_help_many(user_id, hashes):
        if help_fail:
            raise RuntimeError("ledger down")
        return {h: (help_floors or {}).get(h, 0) for h in hashes}

    with (
        patch_quiz("table", side_effect=with_async_twins(factory)),
        patch_quiz("apply_graph_update", new=apply_mock),
        patch_quiz("max_help_many", side_effect=_max_help_many),
        patch_quiz("get_quiz_context", return_value={}),
        patch("services.quiz.submission.quiz_context_agent.run", new=_noop_ctx_agent()),
        patch_quiz("save_quiz_context"),
        patch("services.events_service.log_event"),
    ):
        return client.post(
            "/api/quiz/submit",
            json={
                "quiz_id": "quiz1",
                "answers": [{"question_id": 1, "selected_label": "A"}, {"question_id": 2, "selected_label": "C"}],
            },
        )


def _hashes():
    from tests.support.quiz import LOOP_QUESTIONS
    from services.quiz.identity import question_hash

    return [
        LOOP_QUESTIONS[0]["question_hash"],
        question_hash("What is a function?", ["a repeating loop", "a reusable block"]),
    ]
