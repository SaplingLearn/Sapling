"""The checklist prompt's output budget fits the output cap (prod, 2026-12-12/13).

Large courses (27k-35k input tokens) made the model write an outline longer
than CHECKLIST_MAX_OUTPUT_TOKENS: every refresh stopped at exactly 8192 output
tokens, the JSON was cut off, validation failed and POST .../refresh answered
503. The prompt now states a budget (agents/topic_checklist.py PROMPT_MAX_*);
this pins that an outline at every one of those maxima, with real-shaped ids,
still fits the cap with room to spare.
"""

from __future__ import annotations

import json
import uuid

from agents import topic_checklist as tc

#: Pessimistic, as agents/_jev.py's CHARS_PER_TOKEN: JSON full of uuids and
#: punctuation tokenizes worse than prose (~4 chars a token).
CHARS_PER_TOKEN = 3
#: The share of the cap a maximal outline may use: the model does not stop
#: exactly at a stated limit, so the budget must leave slack.
MAX_SHARE = 0.85


def _name(prefix: str) -> str:
    return prefix.ljust(tc.PROMPT_MAX_NAME_CHARS, "y")


def _maximal_outline() -> dict:
    units = [_name(f"Unit {u} ") for u in range(4)]
    topics = []
    for i in range(tc.PROMPT_MAX_TOPICS):
        is_unit = i < len(units)
        name = units[i] if is_unit else _name(f"Topic {i} ")
        topics.append({
            "name": name,
            "description": "d" * tc.PROMPT_MAX_DESCRIPTION_CHARS,
            "parent": "" if is_unit else units[i % len(units)],
            # Every topic past the first few names the full count of earlier
            # topics as prerequisites (earlier only, so there is no cycle).
            "prerequisites": [] if is_unit else [
                _name(f"Topic {i - k} ") for k in range(1, tc.PROMPT_MAX_PREREQUISITES + 1)
                if i - k >= len(units)
            ],
            "source_ids": [f"document:{uuid.uuid4()}" for _ in range(tc.PROMPT_MAX_SOURCE_IDS)],
            "assessment_ids": [str(uuid.uuid4()) for _ in range(tc.PROMPT_MAX_ASSESSMENT_IDS)],
            "concept_ids": [str(uuid.uuid4()) for _ in range(tc.PROMPT_MAX_CONCEPT_IDS)],
            "importance": 0.75,
        })
    return {"topics": topics}


def test_a_maximal_outline_under_the_prompt_budget_is_valid():
    tc.TopicOutline.model_validate(_maximal_outline())


def test_a_maximal_outline_under_the_prompt_budget_fits_the_output_cap():
    chars = len(json.dumps(_maximal_outline()))
    estimate = chars / CHARS_PER_TOKEN
    assert estimate <= MAX_SHARE * tc.CHECKLIST_MAX_OUTPUT_TOKENS, (
        f"a maximal outline is ~{estimate:.0f} tokens; the cap is "
        f"{tc.CHECKLIST_MAX_OUTPUT_TOKENS}")


def test_the_prompt_states_every_budget_number():
    for number in (tc.PROMPT_MAX_TOPICS, tc.PROMPT_MAX_NAME_CHARS, tc.PROMPT_MAX_DESCRIPTION_CHARS,
                   tc.PROMPT_MAX_SOURCE_IDS, tc.PROMPT_MAX_CONCEPT_IDS,
                   tc.PROMPT_MAX_PREREQUISITES, tc.PROMPT_MAX_ASSESSMENT_IDS):
        assert f"{number} " in tc.SYSTEM_PROMPT
    assert "fixed output budget" in tc.SYSTEM_PROMPT
    assert "fixed output budget" in tc.OWNED_COURSE_SYSTEM_PROMPT


def test_the_budget_sits_inside_the_post_generation_clips():
    assert tc.PROMPT_MAX_TOPICS <= tc.MAX_TOPICS
    assert tc.PROMPT_MAX_SOURCE_IDS <= tc.MAX_SOURCE_IDS
    assert tc.PROMPT_MAX_CONCEPT_IDS <= tc.MAX_CONCEPT_IDS
    assert tc.PROMPT_MAX_PREREQUISITES <= tc.MAX_PREREQUISITES
    assert tc.PROMPT_MAX_ASSESSMENT_IDS <= tc.MAX_ASSESSMENT_IDS
