"""PKG-14b: the mastery tool is gone; the legacy chat_tutor agents stay for the kill switch (spec §11.2, §11.6)."""

import pytest






def test_apply_graph_update_rejects_updated_nodes():
    from services.graph_service import apply_graph_update

    with pytest.raises(ValueError, match="updated_nodes"):
        apply_graph_update("u", {"updated_nodes": [{"concept_name": "X"}]}, "c")


def test_apply_graph_update_rejects_updated_nodes_before_any_io(monkeypatch):
    """Loud and early: the rejection happens before any read or write."""
    import services.graph_service as gs

    calls = []
    monkeypatch.setattr(gs, "table", lambda name: calls.append(name))
    with pytest.raises(ValueError):
        gs.apply_graph_update("u", {"new_nodes": [{"concept_name": "Y"}], "updated_nodes": []}, "c")
    assert calls == []


