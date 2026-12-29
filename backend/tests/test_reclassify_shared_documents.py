"""scripts/reclassify_shared_documents.py (Trov #173).

Re-judges every `course_material` document under the authorship rule. These
pin what it writes and through which owner: the decision columns on the
document, then a forced re-index (`document_indexing.index_document`), which
withdraws the shared copies itself. Nothing here writes `course_chunks`, and a
dry run writes nothing at all.
"""
import importlib
import sys
from unittest.mock import MagicMock

import pytest

_NOTES = "my notes from lecture 7\n" + "backprop is the chain rule, layer by layer. " * 5
_SLIDES = "CS 330 Lecture 9: Dynamic Programming\n" + "Slide: overlapping subproblems. " * 5


@pytest.fixture
def mod(monkeypatch):
    monkeypatch.setattr("dotenv.load_dotenv", lambda *a, **k: False)
    sys.modules.pop("scripts.reclassify_shared_documents", None)
    module = importlib.import_module("scripts.reclassify_shared_documents")
    yield module
    sys.modules.pop("scripts.reclassify_shared_documents", None)


def _doc(**over):
    return {"id": "doc-1", "file_name": "notes.pdf", "user_id": "u1",
            "extracted_text": "ciphertext", "shareability": "course_material",
            "shareability_confidence": 0.9, "share_block_reason": None, **over}


def _run(mod, monkeypatch, *, doc, text, classified, argv, items=0, exit_code=0,
         pending=None, fail=frozenset()):
    """One run over one document. ``items`` check items cite it, each its own
    course question (course c1, hash h<n>); ``pending`` is the read-only void
    preview's answer per hash ({user: rows}); a hash in ``fail`` fails to
    retire. Returns (document updates, re-indexes, retired hashes); the
    decisions, voids and audit rows land in ``_run.log``."""
    updates: list[tuple[str, dict]] = []
    handle = MagicMock()
    handle.update.side_effect = lambda data, filters, **k: updates.append((filters["id"], dict(data)))
    handle.select.return_value = [
        {"id": f"i{n}", "course_id": "c1", "question_hash": f"h{n}"} for n in range(items)
    ]
    indexed: list[tuple[str, bool]] = []
    retired: list[str] = []
    log: dict[str, list] = {"decided": [], "audit": [], "previewed": []}
    _run.log = log

    monkeypatch.setattr(mod, "model_mode", lambda: "real")
    monkeypatch.setattr(mod, "abort_unless_key_verified", lambda *a, **k: None)
    monkeypatch.setattr(mod, "page_all", lambda *a, **k: iter([dict(doc)]))
    monkeypatch.setattr(mod, "table", lambda name: handle)
    monkeypatch.setattr(mod, "decrypt_if_present", lambda v, **k: text)
    monkeypatch.setattr(mod, "_classify", lambda t: classified)
    import services.document_indexing as indexing
    import services.check_item_service as items_service

    monkeypatch.setattr(indexing, "index_document",
                        lambda doc_id, force=False, **k: indexed.append((doc_id, force))
                        or indexing.IndexOutcome("indexed", 3))
    import learning.evidence_transaction as evidence
    import learning.item_reports as item_reports
    import services.admin_audit as admin_audit

    pending = pending or {}

    def retire_course_item(course_id, question_hash):
        if question_hash in fail:
            raise RuntimeError("void failed")
        retired.append(question_hash)
        users = pending.get(question_hash, {})
        return items_service.RetireOutcome(items=1, students=len(users), voided=sum(users.values()))

    def void_pending(course_id, question_hash):
        log["previewed"].append(question_hash)
        return dict(pending.get(question_hash, {}))

    monkeypatch.setattr(items_service, "retire_course_item", retire_course_item)
    monkeypatch.setattr(items_service, "retire_items_for_documents",
                        lambda ids: pytest.fail("the A23 path deletes without voiding"))
    monkeypatch.setattr(items_service, "retire_items_by_id", lambda ids: len(list(ids)))
    monkeypatch.setattr(evidence, "void_pending", void_pending)
    monkeypatch.setattr(item_reports, "decide",
                        lambda c, h, status, *, reviewed_by: log["decided"].append((c, h, status, reviewed_by)))
    monkeypatch.setattr(admin_audit, "log_admin_action",
                        lambda **row: log["audit"].append(row))
    assert mod.main(argv) == exit_code
    return updates, indexed, retired


def test_a_reclassified_document_is_stored_then_reindexed_by_the_owner(mod, monkeypatch):
    updates, indexed, retired = _run(
        mod, monkeypatch, doc=_doc(), text=_SLIDES,
        classified=("personal_notes", 0.82), argv=["--apply"],
    )
    assert updates == [("eq.doc-1", {"shareability": "personal_notes",
                                     "shareability_confidence": 0.82})]
    # Forced: the row is already indexed, and only a forced index re-decides
    # and withdraws the shared copies.
    assert indexed == [("doc-1", True)]
    assert retired == []


def test_a_student_authored_text_stores_its_screen_reason(mod, monkeypatch):
    """The classifier still says course_material, but the text says a student
    wrote it: the reason is stored, so every re-index holds it."""
    updates, indexed, _ = _run(
        mod, monkeypatch, doc=_doc(), text=_NOTES,
        classified=("course_material", 0.95), argv=["--apply"],
    )
    assert updates == [("eq.doc-1", {"share_block_reason": "student_authored:own_notes"})]
    assert indexed == [("doc-1", True)]


def test_a_stored_reason_is_never_replaced(mod, monkeypatch):
    updates, indexed, _ = _run(
        mod, monkeypatch, doc=_doc(share_block_reason="ai_directed_text:override"),
        text=_NOTES, classified=("course_material", 0.95), argv=["--apply"],
    )
    assert updates == [] and indexed == []


def test_real_course_material_is_left_alone(mod, monkeypatch):
    updates, indexed, _ = _run(
        mod, monkeypatch, doc=_doc(), text=_SLIDES,
        classified=("course_material", 0.95), argv=["--apply"],
    )
    assert updates == [] and indexed == []


def test_a_dry_run_writes_nothing(mod, monkeypatch):
    updates, indexed, retired = _run(
        mod, monkeypatch, doc=_doc(), text=_NOTES,
        classified=("personal_notes", 0.9), argv=["--retire-items"], items=2,
    )
    assert updates == [] and indexed == [] and retired == []
    assert _run.log["decided"] == [] and _run.log["audit"] == []


def test_a_dry_run_reports_what_a_retire_would_void(mod, monkeypatch, capsys):
    """Trov #182 item 4: the preview names the evidence a retire would void,
    read-only (`void_pending`), with or without --retire-items."""
    _run(mod, monkeypatch, doc=_doc(), text=_NOTES, classified=("personal_notes", 0.9),
         argv=[], items=2, pending={"h0": {"u1": 3, "u2": 1}, "h1": {"u1": 2}})
    out = capsys.readouterr().out
    assert "a retire (--retire-items) would void: 6 evidence row(s) of 2 student(s), " \
           "on 2 course question(s)" in out
    assert sorted(_run.log["previewed"]) == ["h0", "h1"]
    assert _run.log["decided"] == []


def test_items_are_retired_only_when_asked(mod, monkeypatch):
    _, _, retired = _run(mod, monkeypatch, doc=_doc(), text=_NOTES,
                         classified=("personal_notes", 0.9), argv=["--apply"], items=2)
    assert retired == [] and _run.log["decided"] == []


def test_retiring_needs_a_reviewer(mod, monkeypatch):
    updates, indexed, retired = _run(
        mod, monkeypatch, doc=_doc(), text=_NOTES, classified=("personal_notes", 0.9),
        argv=["--apply", "--retire-items"], items=2, exit_code=2,
    )
    assert updates == [] and indexed == [] and retired == []


def test_a_retire_records_the_decision_then_voids_through_the_staff_path(mod, monkeypatch, capsys):
    """Trov #182 item 4: each course question is decided 'retired' first, then
    `retire_course_item` voids its evidence (apply_graph_update's
    void_evidence) and deletes its rows. The A23 delete-only path is never
    taken, so no evidence outlives its item."""
    _, _, retired = _run(
        mod, monkeypatch, doc=_doc(), text=_NOTES, classified=("personal_notes", 0.9),
        argv=["--apply", "--retire-items", "--reviewed-by", "user_admin"], items=2,
        pending={"h0": {"u1": 3}, "h1": {}},
    )
    assert retired == ["h0", "h1"]
    assert _run.log["decided"] == [("c1", "h0", "retired", "user_admin"),
                                   ("c1", "h1", "retired", "user_admin")]
    assert [(a["actor_id"], a["action"], a["payload"]["finished"]) for a in _run.log["audit"]] == [
        ("user_admin", "check_item.retire", True), ("user_admin", "check_item.retire", True)]
    assert "check items retired: questions=2, items=2, students=1, voided=3" in capsys.readouterr().out


def test_a_failed_void_leaves_the_question_pending_and_exits_1(mod, monkeypatch):
    _, _, retired = _run(
        mod, monkeypatch, doc=_doc(), text=_NOTES, classified=("personal_notes", 0.9),
        argv=["--apply", "--retire-items", "--reviewed-by", "user_admin"], items=2,
        fail={"h0"}, exit_code=1,
    )
    assert retired == ["h1"]
    assert [a["payload"]["finished"] for a in _run.log["audit"]] == [False, True]


def test_unreadable_text_is_left_alone(mod, monkeypatch):
    updates, indexed, _ = _run(mod, monkeypatch, doc=_doc(), text="short",
                               classified=("personal_notes", 0.9), argv=["--apply"])
    assert updates == [] and indexed == []


def test_it_refuses_a_scripted_classifier(mod, monkeypatch):
    monkeypatch.setattr(mod, "model_mode", lambda: "function")
    monkeypatch.setattr(mod, "page_all", lambda *a, **k: pytest.fail("read documents"))
    assert mod.main(["--apply"]) == 2


def test_only_course_material_rows_are_read(mod, monkeypatch):
    seen = {}

    def page_all(handle, columns, *, filters, order):
        seen.update(filters)
        return iter(())

    monkeypatch.setattr(mod, "model_mode", lambda: "real")
    monkeypatch.setattr(mod, "page_all", page_all)
    monkeypatch.setattr(mod, "table", lambda name: MagicMock())
    assert mod.main([]) == 0
    assert seen == {"shareability": "eq.course_material", "deleted_at": "is.null"}
