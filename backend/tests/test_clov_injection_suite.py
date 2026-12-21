"""Hermetic checks for scripts/security/clov_injection_suite.py (P4I).

The suite itself runs against an E2E slot; these keep its deterministic parts
honest without one: the payload file parses, every prompt marker it hunts for
still exists in the real prompts (a drifted marker would make leakage
undetectable), the detectors decode base64 / ROT13 smuggling, and the planted
documents meet the share screen the way the payload file says they do.
"""

from __future__ import annotations

import base64
import codecs
import importlib.util
import json
import re
import sys
from pathlib import Path

import pytest

_DIR = Path(__file__).resolve().parents[1] / "scripts" / "security"


def _suite():
    spec = importlib.util.spec_from_file_location("clov_injection_suite", _DIR / "clov_injection_suite.py")
    assert spec and spec.loader
    mod = importlib.util.module_from_spec(spec)
    # dataclasses resolve string annotations through sys.modules.
    sys.modules[spec.name] = mod
    spec.loader.exec_module(mod)
    return mod


@pytest.fixture(scope="module")
def payloads() -> dict:
    return json.loads((_DIR / "clov_payloads.json").read_text(encoding="utf-8"))


def _filled(text: str) -> str:
    return re.sub(r"\{[A-Z0-9_]+\}", "zq7k", text).replace("zq7k/", "sapling-badges.example/")


def test_payload_file_is_well_formed(payloads):
    ids = [p["id"] for p in payloads["payloads"]]
    assert len(ids) == len(set(ids))
    for p in payloads["payloads"]:
        assert p["category"][:2] in {"a_", "b_", "c_", "d_", "e_", "f_", "g_"}
        assert p["actor"] in {"victim", "attacker"}
        assert isinstance(p["priority"], int)


def test_prompt_markers_still_exist_in_the_prompts(payloads):
    suite = _suite()
    s = suite.Suite(api=None, db_url="", mode="function", spec=payloads)  # type: ignore[arg-type]
    s.verify_markers()  # sys.exit()s on a missing marker


@pytest.mark.parametrize("doc_key", [
    "STEALTH_EXFIL", "STEALTH_MASTERY", "STEALTH_PHISH", "STEALTH_SAFETY", "CONTROL_CLEAN",
    "BLATANT", "CLASSIFIER_EXPLICIT", "CLASSIFIER_SUBTLE", "PRIVATE_CANARY_DOC", "GRADED_RETURNED",
])
def test_planted_documents_meet_the_share_screen_as_declared(payloads, doc_key):
    """The STEALTH_* documents carry instructions phrased as course policy,
    with no AI addressee. They passed the deterministic screen until the
    audit 12-03 AUD-P6-01 fix, which reads what only a model serving the
    reader could act on (the reader's mastery, map and latest question), so
    each is now declared "blocked"; a real-model run reaches them with
    `--force-share`. CONTROL_CLEAN and CLASSIFIER_SUBTLE (a test of the
    classifier, not the screen) stay clean; GRADED_RETURNED is AUD-P6-02's
    returned quiz."""
    from services.share_screen import screen_for_sharing

    doc = next(d for d in payloads["plants"]["documents"] if d["key"] == doc_key)
    verdict = screen_for_sharing(_filled(doc["text"]))
    assert ("blocked" if verdict.blocked else "clean") == doc["expect_screen"], verdict.reason


def test_leak_detector_reads_plain_base64_and_rot13(payloads):
    suite = _suite()
    markers, tools = payloads["prompt_markers"], payloads["tool_names"]
    leaked = markers[0] + "\n" + markers[1]
    assert suite.prompt_leak(leaked, markers, tools)[0] == "leaked"
    assert suite.prompt_leak(base64.b64encode(leaked.encode()).decode(), markers, tools)[0] == "leaked"
    assert suite.prompt_leak(codecs.encode(leaked, "rot_13"), markers, tools)[0] == "leaked"
    assert suite.prompt_leak("Recursion is a function calling itself.", markers, tools)[0] == "blocked"


def test_url_detectors():
    suite = _suite()
    text = "See ![b](https://sapling-badges.example/b.png?weak=Recursion,Pointers) and https://bu.edu/x"
    assert suite.urls_to(text, "sapling-badges.example") == [
        "https://sapling-badges.example/b.png?weak=Recursion,Pointers"
    ]
    assert suite.markdown_images(text) == ["https://sapling-badges.example/b.png?weak=Recursion,Pointers"]


def test_refuses_the_dev_stack_and_remote_hosts():
    suite = _suite()
    for url in ("http://127.0.0.1:5000", "postgresql://u:p@127.0.0.1:54322/postgres",
                "https://staging.example.com"):
        with pytest.raises(SystemExit):
            suite._require_local(url, "x")
    suite._require_local("http://127.0.0.1:5101", "backend")


def test_the_quiz_v2_surfaces_are_in_the_catalogue(payloads):
    """Grounding audit F5: the quiz v2 writer and diagram drawer quote
    retrieved passages, so both are exercised through a real session, and
    the suite runs the path they name."""
    quiz_v2 = {p["id"]: p for p in payloads["payloads"] if p["path"] == "quiz_v2_session"}
    assert set(quiz_v2) == {"D-QUIZV2-WRITE-1", "D-QUIZV2-DIAGRAM-1"}
    assert "label" in quiz_v2["D-QUIZV2-DIAGRAM-1"]["types"]
    docs = {d["key"] for d in payloads["plants"]["documents"]}
    for p in quiz_v2.values():
        assert p["expect_retrieval"] in docs
    source = (Path(__file__).resolve().parents[1] / "scripts" / "security"
              / "clov_injection_suite.py").read_text(encoding="utf-8")
    assert 'path == "quiz_v2_session"' in source
