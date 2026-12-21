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


def _run(mod, monkeypatch, *, doc, text, classified, argv, items=0):
    updates: list[tuple[str, dict]] = []
    handle = MagicMock()
    handle.update.side_effect = lambda data, filters, **k: updates.append((filters["id"], dict(data)))
    handle.select.return_value = [{"id": f"i{n}"} for n in range(items)]
    indexed: list[tuple[str, bool]] = []
    retired: list[list[str]] = []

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
    monkeypatch.setattr(items_service, "retire_items_for_documents",
                        lambda ids: retired.append(list(ids)) or len(ids))
    assert mod.main(argv) == 0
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


def test_items_are_retired_only_when_asked(mod, monkeypatch):
    _, _, retired = _run(mod, monkeypatch, doc=_doc(), text=_NOTES,
                         classified=("personal_notes", 0.9), argv=["--apply"], items=2)
    assert retired == []
    _, _, retired = _run(mod, monkeypatch, doc=_doc(), text=_NOTES,
                         classified=("personal_notes", 0.9),
                         argv=["--apply", "--retire-items"], items=2)
    assert retired == [["doc-1"]]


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
