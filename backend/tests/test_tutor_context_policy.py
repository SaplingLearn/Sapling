"""#639: the tutor stops assembling context a turn does not need.

Two layers:

* `needs_course_context` — the heuristic. It is an ALLOWLIST of
  acknowledgement words, so the interesting assertions are the ones that say
  "this still gets context", not the ones that say it doesn't.
* `should_inject_context` — the flag gate, which must fail towards injecting.

Plus the integration point: a skipped turn costs no embedding call, no
catalog read and no graph read, and reports `skipped` rather than
`ungrounded` (counting it as ungrounded would make the saving look like a
coverage regression).
"""
from __future__ import annotations

from unittest.mock import MagicMock, patch

import pytest

from services.tutor import context_policy
from services.tutor.context_policy import (
    CONDITIONAL_CONTEXT_FLAG,
    needs_course_context,
    should_inject_context,
)
from services.tutor.grounding import CONTEXT_NOT_NEEDED, SKIPPED


@pytest.mark.parametrize("message", [
    "thanks!",
    "thank you",
    "ty",
    "ok",
    "okay, got it",
    "that makes sense, thanks",
    "gotcha",
    "yes please",
    "no",
    "hmm",
    "cool, thanks so much",
    "bye",
    "lol",
    "👍",
    "...",
    "   ",
])
def test_acknowledgements_need_no_course_context(message):
    assert needs_course_context(message) is False


@pytest.mark.parametrize("message", [
    "what is the chain rule",
    "right?",                      # a question mark asks for an answer
    "ok but why?",
    "is that correct",             # "is"/"correct" are not acknowledgements
    "thanks, now explain backprop",
    "2 + 2",                       # a digit is a number from a problem
    "$x^2$",                       # the LaTeX the tutor's own prompt asks for
    "no, the other one",
    "walk me through it",
    # Long enough that it is saying something, whatever the words are.
    "ok cool thanks so much that really helped a lot i appreciate it",
])
def test_anything_that_asks_still_gets_context(message):
    assert needs_course_context(message) is True


@pytest.mark.parametrize("message", [
    "what does this do",
    "what was that",
    "do i get this",
    "so what now",
    "i see",
])
def test_filler_alone_is_not_an_acknowledgement(message):
    """These are all acknowledgement-adjacent function words, and a message
    made only of them is usually a question with its question mark missing.
    "i see" is caught by the same rule and injects — the safe direction."""
    assert needs_course_context(message) is True


def test_an_unknown_word_fails_safe_towards_injecting():
    """The vocabulary is an allowlist on purpose: a pleasantry nobody
    thought of costs one turn of today's behaviour, where a mis-skipped
    question costs the student their course material."""
    assert needs_course_context("bet") is True
    assert needs_course_context("ok fr") is True


def test_flag_off_injects_on_every_turn():
    with patch.object(context_policy, "flag_on", return_value=False) as flag:
        assert should_inject_context("thanks!", user_id="u1") is True
    flag.assert_called_once_with(CONDITIONAL_CONTEXT_FLAG, "u1")


def test_flag_on_skips_only_the_contentless_turn():
    with patch.object(context_policy, "flag_on", return_value=True):
        assert should_inject_context("thanks!", user_id="u1") is False
        assert should_inject_context("what is a limit?", user_id="u1") is True


def test_a_flag_store_outage_injects():
    """`flag_on` fails closed to "off", which here means inject; and a raise
    out of the flag layer must do the same, never cost a turn its context."""
    with patch.object(context_policy, "flag_on", side_effect=RuntimeError("down")):
        assert should_inject_context("thanks!", user_id="u1") is True


# ── the integration point ─────────────────────────────────────────────────


def _prepare(message, **overrides):
    from services.tutor.run import _prepare_chat_run

    kwargs = dict(
        user_id="u1", session_id="s1", course_id="c1", mode="socratic",
        user_message=message, message_history=[], use_shared_context=True,
        request_id="r1", model_pref="fast",
    )
    kwargs.update(overrides)
    return _prepare_chat_run(**kwargs)


def test_a_skipped_turn_pays_for_no_retrieval_catalog_or_graph():
    retrieve = MagicMock()
    catalog = MagicMock(return_value="CATALOG")
    graph = MagicMock(return_value="GRAPH CONTEXT (x):\n- A (0.1, struggling)")
    with (
        patch.object(context_policy, "flag_on", return_value=True),
        patch("services.tutor.run._get_course_info",
              return_value={"course_code": "CS101"}) as info,
        patch("services.tutor.run._get_catalog_chunk", catalog),
        patch("services.rag_service.retrieve_chunks_detailed", retrieve),
        patch("services.graph_context.build_graph_context_block", graph),
        patch("services.tutor.run._resolve_model_pref", return_value=None),
    ):
        prepared = _prepare("thanks!")

    _agent, assembled, _kwargs, _deps = prepared
    retrieve.assert_not_called()
    catalog.assert_not_called()
    graph.assert_not_called()
    info.assert_not_called()
    assert assembled == "thanks!", "a skipped turn prefixes nothing"


def test_a_skipped_turn_reports_skipped_not_ungrounded():
    from services.tutor.run import grounding_of

    with (
        patch.object(context_policy, "flag_on", return_value=True),
        patch("services.tutor.run._resolve_model_pref", return_value=None),
    ):
        grounding = grounding_of(_prepare("thanks!"))

    assert grounding.status == SKIPPED
    assert grounding.reason == CONTEXT_NOT_NEEDED
    # Nothing was looked up, so there is no "no course material" line to add:
    # it would be a false statement about the course, on the one kind of turn
    # that never asked.
    assert grounding.context_line() == ""
    assert grounding.sources == ()
