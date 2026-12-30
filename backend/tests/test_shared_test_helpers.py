"""A test module never imports another test module (#927).

What two of them share lives in tests/loop_support.py, tests/support/ or a
tests/*_fakes.py, so renaming a test or its helper breaks one file, and a
fixture is never collected twice."""

from __future__ import annotations

import pathlib

from tests.support.ast_scan import imported

TESTS = pathlib.Path(__file__).resolve().parent

#: The imports still to move, {test module: who imports it}. It only shrinks:
#: one that is gone fails below until it is deleted here.
STILL_IMPORTED = {
    # changed by other open pull requests when the rest moved
    "test_account_bundle": {"test_account_bundle_retired_columns", "test_self_export"},
    "test_account_wipe": {
        "test_account_bundle", "test_account_purge", "test_account_summary",
        "test_owned_course_check_items", "test_self_export",
    },
    "test_agent_output_schemas": {"test_study_guide_agents"},
    "test_crisis_support_routes": {"test_crisis_stream_error_card", "test_crisis_support_interplay"},
    "test_graph_service": {"test_graph_skill"},
    "test_learning_outside_integrity": {"test_crisis_support_interplay"},
    "test_rls_lockdown_db": {"test_rls_policies_db"},
    "test_rls_policies_db": {
        "test_chunk_term_affinity_db", "test_documents_server_columns_db",
        "test_learning_server_only_columns_db",
    },
    # the importing file calls a helper method of one of its test classes
    "test_profile_routes": {"test_learning_check_items"},
    "test_quiz_routes": {"test_quiz_chunk_visibility"},
    "test_shared_course_context": {"test_class_mistakes_floor"},
    # not a helper: the pin reads that module's own live-test markers
    "test_ocr_pipeline": {"test_live_opt_in"},
}  # fmt: skip


def _test_module_imports() -> dict[str, set[str]]:
    files = sorted(TESTS.rglob("*.py"))
    test_modules = {p.stem for p in files if p.stem.startswith("test_")}
    found: dict[str, set[str]] = {}
    for path in files:
        parts = {part for name in imported(path) for part in name.split(".")}
        for module in (parts & test_modules) - {path.stem}:
            found.setdefault(module, set()).add(path.stem)
    return found


def test_no_test_module_imports_another():
    found = _test_module_imports()
    assert found == STILL_IMPORTED, (
        "move what is shared to tests/support/ (or delete the entry that is gone)"
    )
