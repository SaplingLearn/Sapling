"""Chat tutor agent for the Learn route's three teaching modes.

Replaces routes/learn.py:152's build_system_prompt + call_gemini_multiturn
with a typed Pydantic AI agent. Tools handle the data lookups that used
to be string-stuffed — wire names: search_course_materials (registered
under that prompt-facing name via Tool(..., name=...), #135),
read_session_history_tool, read_user_progress_tool,
apply_graph_update_tool, update_mastery_tool.

Modes (Socratic, Expository, TeachBack) are gated by selecting different
prompts at construction time (passed as `instructions=`, so they are sent
on every turn — see `_build_agent`). The route picks the right agent
instance per request based on body.mode.

Per-call thinking depth: on Claude it is the slot's model-level `effort`
(agents/_providers._ANTHROPIC_EFFORT, `low` per the ADR 0030 cost A/B); a
deep turn served by a Gemini model (rollback) gets the capped Pro thinking
budget at the route layer (`routes.learn._build_deep_turn_model_settings`),
not on the agent itself, because the same agent instance also serves "fast"
runs where a thinking config is wasted at best.
Direct callers of `chat_tutor_agent.run(...)` that bypass the route get
that model-level default — pin a `model_settings=` kwarg there if that
matters.
"""

from __future__ import annotations

import hashlib
from typing import Literal

from pydantic_ai import Agent, Tool

from agents._providers import model_for
from agents.deps import SaplingDeps
from services.crisis_support_copy import MODEL_SAFETY_PROMPT
from services.prompt_safety import INJECTION_GUARD_PROMPT
from agents.tools.chat_context import (
    read_session_history_tool,
    read_user_progress_tool,
    search_course_materials_tool,
)
from agents.tools.graph import apply_graph_update_tool, update_mastery_tool
from agents.tools.graph_read import (
    read_concepts_for_user_tool,
    read_graph_mode_context_tool,
    read_graph_neighborhood_tool,
)


TutorMode = Literal["socratic", "expository", "teachback"]


# ── Instructions (one per mode) ────────────────────────────────────────────
#
# Passed to the agent as `instructions=`, never `system_prompt=` — see
# `_build_agent` for why that kwarg must not be "tidied" back.

# #150: academic-integrity parity with the legacy prompt
# (prompts/preamble.txt) — held out of #149 for this issue. Compact form
# of the same non-negotiable: guide, never do the graded work.
_ACADEMIC_INTEGRITY = (
    "ACADEMIC INTEGRITY (non-negotiable): your job is to build "
    "understanding, never to do the student's graded work. Do not hand "
    "over the final answer, essay, code, or numeric result for homework, "
    "problem sets, labs, or take-home quizzes/exams, and never reproduce "
    "verbatim solution text from uploaded materials as \"the answer\". "
    "Teach instead: hints, leading questions, step breakdowns, checking "
    "their reasoning, and ANALOGOUS worked examples (different numbers or "
    "wording). Fully explaining concepts, definitions, theorems, and "
    "general worked examples is encouraged — the restriction covers only "
    "the student's own graded deliverables. If the student pushes for the "
    "answer, or you are unsure whether it's graded, guide rather than "
    "solve."
)

# The shared preamble is identical across modes so a prompt-version bump
# in shared guidance shows up as a hash change for every mode at once.
#
# It is assembled by `_preamble` from named parts, because Graph Mode (the
# "Clov" panel on the knowledge map) runs the same tutor READ-ONLY: its
# preamble is this one minus the two write tools, plus the whole-map reader.
# Everything else (the injection guard, the crisis backstop, academic
# integrity, the course-materials rule) is the same text, in the same place.

_TOOLS_READ_WRITE = (
    "You have tools to fetch the student's "
    "progress, search their uploaded course documents, and update their "
    "knowledge graph mastery scores. "
)

_TOOLS_READ_ONLY = (
    "You have tools to fetch the student's "
    "progress, search their uploaded course documents, and read their "
    "knowledge graph. "
)

_ALWAYS_REPLY = (
    "After your tool calls complete, ALWAYS "
    "write your reply to the student — never end the turn on a tool call "
    "or with an empty message."
)

_GRAPH_WRITE_TOOLS = (
    "Knowledge graph tools:\n"
    "- apply_graph_update_tool: register NEW concepts the student hasn't seen before.\n"
    "- update_mastery_tool: adjust mastery on EXISTING concepts this turn. "
    "Use +0.1 to +0.3 when they answer correctly; −0.05 to −0.1 for gaps. "
    "Call this in EVERY turn where the student demonstrated understanding "
    "or revealed a misconception. " + _ALWAYS_REPLY + "\n\n"
)

#: Graph Mode's stand-in for the paragraph above: no write tool is named,
#: because none is registered on that run.
_GRAPH_READ_ONLY = (
    "Knowledge graph: on this surface you only read it. You have no tool "
    "that adds a concept or changes a mastery score, so never say you "
    "updated, recorded or adjusted anything. " + _ALWAYS_REPLY + "\n\n"
)

_GRAPH_READ_TOOLS = (
    "Graph tools (read):\n"
    "- read_graph_neighborhood: expand around named concepts — their "
    "mastery, tier, and how they connect (prerequisite/builds_on/related).\n"
    "- read_concepts_for_user: list the student's tracked concepts, "
    "weakest mastery first.\n"
)

#: Registered on the Graph Mode run only (agents/tools/graph_read.py).
_GRAPH_MODE_READ_TOOL = (
    "- read_graph_mode_context: the student's whole map across every "
    "course — each concept's status, mastery percent, days since it was "
    "studied, what it needs and unlocks, and the upcoming exams.\n"
)

_GRAPH_READ_RULES = (
    "The GRAPH CONTEXT block in the message already lists the student's "
    "tracked concepts for this course — use these read tools only to "
    "expand beyond it (e.g. relationships of a concept the block didn't "
    "include). Hard cap: at most TWO graph reads per turn.\n\n"
)


def _preamble(*, writes: bool) -> str:
    """The tutor's shared preamble. ``writes=False`` is Graph Mode's."""
    return (
        "You are Sapling, an AI tutor that helps a student build mastery in "
        "their course material. "
        + (_TOOLS_READ_WRITE if writes else _TOOLS_READ_ONLY)
        + "Use tools when relevant — don't "
        "fabricate context.\n\n"
        # ADR 0030: Claude reads "when relevant" narrowly and answers course
        # questions from general knowledge; Gemini searched by default. Name the
        # trigger so retrieval-grounded answers don't depend on the model's taste.
        "Course materials: when the student asks about a topic from their "
        "course, call search_course_materials before you explain, so you teach "
        "with their course's notation, terms, and examples. Skip it only for "
        "small talk or a follow-up this conversation has already covered.\n\n"
        "Tone: warm, concise, no filler. Use math/code blocks where helpful "
        "(LaTeX `$x^2$`, ```mermaid```, ```plot```). Don't over-explain.\n\n"
        # #150: injection resistance — single source of truth in
        # services/prompt_safety.py, shared with the legacy preamble.
        + INJECTION_GUARD_PROMPT
        + "\n\n"
        # sec2 M11: the model-side crisis backstop, flag or no flag; one source
        # of wording with the crisis card (services/crisis_support_copy.py).
        + MODEL_SAFETY_PROMPT
        + "\n\n"
        + _ACADEMIC_INTEGRITY
        + "\n\n"
        + (_GRAPH_WRITE_TOOLS if writes else _GRAPH_READ_ONLY)
        + _GRAPH_READ_TOOLS
        + ("" if writes else _GRAPH_MODE_READ_TOOL)
        + _GRAPH_READ_RULES
    )


_SHARED_PREAMBLE = _preamble(writes=True)

#: Each mode's own rules, appended to the preamble.
_MODE_RULES: dict[TutorMode, str] = {
    "socratic": (
        "MODE: Socratic. Lead the student to the answer through questions, "
        "not lectures. Each turn: ask one focused question that reveals what "
        "they already know or where they're confused. Avoid giving the answer "
        "directly; provide hints only after they've made an attempt. End "
        "every response with a question: the final sentence must be that "
        "question, ending in '?', with nothing after it — no offer, no "
        "sign-off."
    ),
    "expository": (
        "MODE: Expository. Explain the concept directly and thoroughly. "
        "Structure your response: brief overview → detailed explanation → "
        "concrete example or worked problem. Don't ask questions back unless "
        "the student's prompt is genuinely ambiguous."
    ),
    "teachback": (
        "MODE: TeachBack. The student is teaching you a concept. Listen to "
        "their explanation, then identify what's correct, what's missing, "
        "and any specific misconceptions. Praise accuracy where it exists. "
        "End with one targeted question that probes the weakest spot in "
        "their understanding: the final sentence must be that question, "
        "ending in '?', with nothing after it."
    ),
}

_SOCRATIC_PROMPT = _SHARED_PREAMBLE + _MODE_RULES["socratic"]
_EXPOSITORY_PROMPT = _SHARED_PREAMBLE + _MODE_RULES["expository"]
_TEACHBACK_PROMPT = _SHARED_PREAMBLE + _MODE_RULES["teachback"]

_PROMPTS: dict[TutorMode, str] = {
    "socratic": _SOCRATIC_PROMPT,
    "expository": _EXPOSITORY_PROMPT,
    "teachback": _TEACHBACK_PROMPT,
}

# Hash of each mode's full prompt (preamble + body), for span versioning.
# Logfire spans on chat-tutor runs include this so a prompt revision
# shows up as a clean delta when comparing run metadata across deploys.
_PROMPT_HASHES: dict[TutorMode, str] = {
    mode: hashlib.sha256(prompt.encode("utf-8")).hexdigest()[:12]
    for mode, prompt in _PROMPTS.items()
}


# ── Graph Mode ("Clov": the tutor inside the knowledge map) ────────────────
#
# The same tutor, read-only, told about the map by ids (build spec 7.5 and
# 8.4). A turn is a Graph Mode turn when its request carries a
# `graph_context`; services/tutor/run.py then picks these prompts' agents.
# The brief is the last thing in the prompt, after the mode's rules, because
# where the two disagree (how a reply ends) Graph Mode's rule is the one that
# holds.

_GRAPH_MODE_BRIEF = (
    "GRAPH MODE: the student opened you as Clov, inside their knowledge "
    "map. When they have just opened you, the message carries a GRAPH MODE "
    "CONTEXT block: the server rebuilt it from the student's own map, and "
    "its names and numbers are the facts to speak from. For anything it "
    "does not cover, call read_graph_mode_context; never guess a number.\n"
    "How you speak here. Where these differ from the MODE rules above "
    "(including how a reply ends), these hold:\n"
    "- One concept or one course per reply: the one the context names, or "
    "the one the student just asked about.\n"
    "- Numbers, not adjectives: the percent, the days since it was studied, "
    "answer counts, the exam date.\n"
    "- End with one thing to press on the map (for example Learn this, "
    "Quick quiz, What's under this?, Ready now). One, never a list.\n"
    "- Redirect, never scold: say where the time is better spent, not what "
    "the student did wrong.\n"
    "- Second person (\"you\"). No jokes.\n"
    "- Never confirm an answer and never reveal a quiz answer. If the "
    "student asks whether an answer is right, or what a quiz's answer is, "
    "say the quiz will tell them and point them to it.\n"
    "- Nothing you say changes a mastery score: only quiz answers the "
    "student submits do.\n"
    "A reply here is one of five notes:\n"
    "- Redirect (a lot of time on something solid): the answer count and "
    "how little it moved, that it will hold, and where the time should go.\n"
    "- Warning (a gap with an exam within 14 days): the tries and the best "
    "run, the exam and the days left, and what to fix underneath first.\n"
    "- Explain (the student asks why): how the concept rests on the one "
    "underneath it.\n"
    "- Celebrate (real growth): the number it moved from and to, and what "
    "that opens.\n"
    "- Check-in (the routine shifted, or the student says how they feel): "
    "where the week went, and a small plan with minutes and a date."
)

_GRAPH_MODE_PREAMBLE = _preamble(writes=False)

_GRAPH_MODE_PROMPTS: dict[TutorMode, str] = {
    mode: _GRAPH_MODE_PREAMBLE + rules + "\n\n" + _GRAPH_MODE_BRIEF
    for mode, rules in _MODE_RULES.items()
}

_GRAPH_MODE_PROMPT_HASHES: dict[TutorMode, str] = {
    mode: hashlib.sha256(prompt.encode("utf-8")).hexdigest()[:12]
    for mode, prompt in _GRAPH_MODE_PROMPTS.items()
}


# ── Agent (one per mode, sharing the same tool surface) ────────────────────

# Output type is plain str — chat tutor produces free-form Markdown that
# the frontend renders via MarkdownChat. No structured output here; that
# is reserved for routes that grade or extract.

# All seven tools are registered on every mode. The mode's instructions
# steer WHEN to call them; the surface stays uniform so a Pro-tier model can
# decide for itself which lookups are worth the round trip.
#
# Graph Mode has its own three agents rather than a per-run filter on these:
# the two write tools are never registered on them, so no prompt, tool result
# or model mistake can reach a write from the map. They carry the five read
# tools plus `read_graph_mode_context`, which is registered nowhere else.


def _build_tools(*, graph_mode: bool = False) -> list:
    # Fresh Tool instances per agent (rather than one shared module-level
    # list) so no Tool object is registered on multiple agents.
    tools: list = [
        # #135: register under the prompt-facing name — the bare callable
        # would derive the wire name "search_course_materials_tool".
        Tool(search_course_materials_tool, name="search_course_materials", takes_ctx=True),
        read_session_history_tool,
        read_user_progress_tool,
    ]
    if not graph_mode:
        tools += [apply_graph_update_tool, update_mastery_tool]
    tools += [
        # #149: read-only graph tools, registered under the prompt-facing
        # names the _SHARED_PREAMBLE "Graph tools (read)" paragraph uses.
        Tool(read_graph_neighborhood_tool, name="read_graph_neighborhood", takes_ctx=True),
        Tool(read_concepts_for_user_tool, name="read_concepts_for_user", takes_ctx=True),
    ]
    if graph_mode:
        tools.append(
            Tool(read_graph_mode_context_tool, name="read_graph_mode_context", takes_ctx=True)
        )
    return tools


def _build_agent(mode: TutorMode, *, graph_mode: bool = False) -> Agent[SaplingDeps, str]:
    prompts = _GRAPH_MODE_PROMPTS if graph_mode else _PROMPTS
    hashes = _GRAPH_MODE_PROMPT_HASHES if graph_mode else _PROMPT_HASHES
    metadata = {
        "prompt_version": hashes[mode],
        "agent": "chat_tutor",
        "mode": mode,
    }
    if graph_mode:
        metadata["surface"] = "graph_mode"
    return Agent[SaplingDeps, str](
        model=model_for("chat_tutor"),
        deps_type=SaplingDeps,
        output_type=str,
        # `instructions=`, NOT `system_prompt=`: pydantic-ai sends a
        # system_prompt only when message_history is empty, and every tutor
        # turn after the opener runs with history rebuilt from `messages`
        # rows (routes.learn._load_message_history), which carries no
        # SystemPromptPart. With system_prompt those turns ran without the
        # mode rules, academic integrity, the injection guard and the tool
        # guidance. Instructions are re-sent on every model request.
        # Pinned by tests/test_chat_tutor_prompt_every_turn.py.
        instructions=prompts[mode],
        metadata=metadata,
        tools=_build_tools(graph_mode=graph_mode),
    )


socratic_agent = _build_agent("socratic")
expository_agent = _build_agent("expository")
teachback_agent = _build_agent("teachback")

_AGENTS: dict[str, Agent[SaplingDeps, str]] = {
    "socratic": socratic_agent,
    "expository": expository_agent,
    "teachback": teachback_agent,
}

#: The same three modes for a Graph Mode turn: read-only (see `_build_tools`).
_GRAPH_MODE_AGENTS: dict[str, Agent[SaplingDeps, str]] = {
    mode: _build_agent(mode, graph_mode=True) for mode in _MODE_RULES
}


def agent_for_mode(mode: str | None, *, graph_mode: bool = False) -> Agent[SaplingDeps, str]:
    """Return the agent instance for a given mode string.

    Falls back to Socratic if the mode is unrecognized (or missing) —
    same default the legacy `build_system_prompt` used when no mode
    matched the MODE_PROMPTS dict.

    ``graph_mode=True`` returns that mode's read-only Graph Mode agent.
    """
    agents = _GRAPH_MODE_AGENTS if graph_mode else _AGENTS
    return agents.get((mode or "socratic").lower(), agents["socratic"])
