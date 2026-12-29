"""The E2E topic checklist handler (#716).
"""

from __future__ import annotations

import json

from pydantic_ai.messages import ModelResponse

from agents._providers import register_function_handler
from agents.e2e_handlers._common import _last_user_prompt_text, _structured_output


def _topic_checklist_handler(messages, info) -> ModelResponse:
    # Fixed course-fixture topics, with evidence IDs and concept ids taken
    # from the request so the production reference validator is exercised
    # rather than bypassed.
    payload = json.loads(_last_user_prompt_text(messages))
    topics = []
    for name in ("Recursion", "Variables and Types"):
        source = next((s for s in payload["sources"] if s["text"] == name), None)
        if source:
            concept_ids = [c["id"] for c in payload.get("concepts", []) if c["name"] == name]
            topics.append({"name": name, "description": f"Study {name.lower()} using your course materials.",
                           "importance": 0.9, "source_ids": [source["id"]], "concept_ids": concept_ids})
    return _structured_output({"topics": topics})(messages, info)


register_function_handler("topic_checklist", _topic_checklist_handler)
