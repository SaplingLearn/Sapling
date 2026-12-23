"""Artifacts made in the conversation (docs/design/tutor-artifacts-in-chat.md).

A student asks in plain words, in a chat or a plan session ("make me a cheat
sheet on recursion", "quiz me on stacks"), and the Tutor makes it. Two steps,
both run before the tutor's own reply (services/loop/teach.py):

1. `decide`: does this message ask for one, and which component
   (`components.REGISTRY`)? A cheap word gate first (`might_ask`: most
   messages are questions, and they cost nothing more), then the
   `artifact_request` agent's typed choice over the components this student
   may have. Anything unclear is no artifact: one is never made unasked.
2. `respond`: make it with the component's own maker, under the in-chat
   budget (`abuse_limits.TUTOR_ARTIFACT`) and the component's feature budget,
   after the integrity guard on the student's message (A125). The answer is
   the turn's `artifact` field and Sapling's note to the tutor, which says in
   fixed words what happened (made, could not be made and why, or which one
   to ask about) so the reply tells the student. A failure never fails the
   turn: it is a `failed` artifact and a line in the reply.

The note is trusted server text and carries only fixed labels: never the
topic, a title or anything a model or the student wrote (those stay inside
the turn's untrusted envelope).
"""
from __future__ import annotations

import logging
import re
from dataclasses import dataclass, field

from agents._run import run_agent_sync
from agents.artifact_request import MESSAGE_HEADER, artifact_request_agent
from agents.usage import record_agent_usage
from db.connection import table
from services import abuse_limits, integrity_guard
from services.encryption import bind, decrypt_if_present
from services.llm_budget import budget_error_in
from services.prompt_safety import wrap_untrusted
from services.request_context import current_request_id
from services.request_limits import AbuseLimit, check_rate_limit
from services.tutor_artifacts import components, kinds
from services.tutor_artifacts.components import Component, MakeRequest
from services.tutor_artifacts.errors import TutorArtifactError
from services.tutor_artifacts.mistakes import _course_nodes
from services.tutor_artifacts.store import FULL_DETAIL

logger = logging.getLogger(__name__)

SURFACE = "tutor_artifacts"
#: What the chooser reads of a message, and of the tutor's last reply.
MESSAGE_MAX = 1500
REPLY_MAX = 600
#: Offered when a student asks for "something" (filtered to what they may have).
DEFAULT_CHOICES = ("sheet", "flashcards", "example")
#: What the chooser reads of the course's concept names (joined).
CONCEPTS_MAX = 1500
#: A topic that names no course concept is cut to this many words.
TOPIC_WORDS = 6

#: The word gate: a cheap pre-filter, tuned for recall. A message that names a
#: component, asks for something to be made, shown, solved, summed up, drawn
#: or drilled reaches the chooser (which decides); any other message (a plain
#: question: "what is two's complement?", "why does flip-and-add-one work?") is
#: an ordinary turn at no extra cost. tests/test_tutor_artifacts_in_chat.py
#: holds its table of asks and plain questions, and checks every component's
#: advertised ask passes it.
_GATE = re.compile(
    r"\b("
    # a component named
    r"cheat ?sheets?|summary sheets?|review sheets?|one[- ]pagers?|one[- ]page|single page|"
    r"summar(?:y|ies|ise|ize|ising|izing)|recap|flash ?cards?|cards|deck|"
    r"(?:worked )?examples?|step[- ]?throughs?|traces?|tracing|diagrams?|charts?|"
    r"quiz(?:zes)?|quiz me|test me|drill(?:s|ing)?|practi[cs]e|exercises?|study guides?|"
    # something done or shown for them
    r"solve|work (?:through|out|one|it|this|that)|worked|walk (?:me |us )?through|step me through|"
    r"go through|step[- ]by[- ]step|show me|show us|demonstrat\w*|illustrat\w*|"
    r"visual\w*|picture|sketch|draw|"
    # something made for them
    r"make|create|generate|build|put together|write (?:me|up|out)|give me|"
    r"can i (?:get|have)|could i (?:get|have)"
    r")\b",
    re.IGNORECASE,
)

# ── The note to the tutor (fixed words; `{label}` is a registry label) ──────

_MADE = (
    "[SAPLING NOTE: Sapling has just made the {label} the student asked for. It is shown as a card "
    "under your reply and opens beside the chat. Say so in one short line in the body (for example: "
    "\"I made you a {label}: it's under this message.\"), without repeating what is in it. It IS made: "
    "never say you can't or won't make, solve, show or sum it up, and never tell them to do it "
    "themselves instead. Then answer every other part of their message, each question they asked in "
    "turn, none skipped, within this turn's limits; when they asked nothing else, add one short line on "
    "how to use it.{also}]"
)
#: A kind taken in the chat itself (`kinds.in_chat`): the student answers it under the reply.
_MADE_IN_CHAT = (
    "[SAPLING NOTE: Sapling has just made the {label} the student asked for. It is in the chat right "
    "under your reply, and they take it there. Say so in one short line in the body (for example: "
    "\"Here's a {label} on it, right below.\"), without asking or answering any of its questions "
    "yourself. It IS made: never say you can't or won't make it, and never tell them to do it "
    "themselves instead. Then answer every other part of their message, each question they asked in "
    "turn, none skipped, within this turn's limits.]"
)
#: What the student must be told about what was made (a maker's `also`).
_ALSO = {
    "general": (" It is written from general knowledge of the subject, not from their course's files: say so "
                "in the line that says it is made (for example: \"it isn't from your course material\")."),
    "whole_course": (" It covers the whole course, not one exam or part of it: say so in the line that says "
                     "it is made."),
}

_FAILED = (
    "[SAPLING NOTE: The student asked for a {label} and Sapling could not make it: {why}. Say so "
    "plainly in one sentence, then help with their topic in the chat.]"
)
_ASK = (
    "[SAPLING NOTE: The student asked Sapling to make something without saying which. Make nothing "
    "and do not teach the topic yet: ask in one short question which they would like: {options}.]"
)
_WHY = {
    "limited": "they have asked for a lot in a short time, so they can ask again in a minute",
    "full": ("this course's shelf of artifacts is full, so they open Artifacts (at the top of the chat), "
             "open one they no longer need and delete it, then ask again"),
    "refused": "their message quotes a check that is still open, which has to be answered first",
    "withheld": "it would have given away the answer to a check that is still open",
    "unavailable": "that kind is not turned on for them",
    "no_materials": "a study guide is written from the course's files, and none of them can be read yet",
    "off_topic": ("a study guide is written from the course's files, and none of them covers that topic, so "
                  "offer them a cheat sheet or a worked example on it instead, which can be written without them"),
    "no_concept": "it could not tell which of the course's concepts they mean, so ask them",
    "not_enrolled": "they are not enrolled in this course",
    "budget": "they have used today's AI allowance",
    "error": "something went wrong, so they can ask again",
}
_DETAIL = {
    "limited": "You've asked for a lot of artifacts in a short time.",
    "full": FULL_DETAIL,
    "refused": integrity_guard.REFUSED_DETAIL,
    "withheld": integrity_guard.WITHHELD_DETAIL,
    "unavailable": "That isn't available for you.",
    "no_materials": "None of this course's files can be read yet.",
    "off_topic": "None of this course's files covers that topic.",
    "no_concept": "Couldn't tell which concept that is.",
    "not_enrolled": "You're not enrolled in this course.",
    "budget": "You've used today's AI allowance.",
    "error": "Couldn't make that just now. Try again.",
}


@dataclass(frozen=True)
class Ask:
    """A message that asks for an artifact: the component (None: it did not
    say which), its topic as the chooser read it, and the fitting choices."""

    kind: str | None
    topic: str
    choices: tuple[str, ...] = field(default_factory=tuple)
    #: The topic in the student's terms, before it became a concept's name.
    asked: str = field(default="", compare=False)


@dataclass(frozen=True)
class ChatArtifact:
    """What a turn carries: the response's `artifact` and the note to the tutor."""

    payload: dict
    note: str


def might_ask(message: str) -> bool:
    return bool(message) and _GATE.search(message[:MESSAGE_MAX]) is not None


# ── 1. Decide ───────────────────────────────────────────────────────────────


def _last_reply(session_id: str | None) -> str:
    """The tutor's last reply in the session ("" when there is none or it
    cannot be read: the chooser goes without it)."""
    if not session_id:
        return ""
    try:
        rows = table("messages").select(
            "role,content", filters={"session_id": f"eq.{session_id}", "role": "eq.assistant"},
            order="created_at.desc", limit=1,
        ) or []
    except Exception:  # noqa: BLE001 — context only; the choice is made without it
        logger.warning("artifact_request: last reply unreadable", exc_info=True)
        return ""
    if not rows:
        return ""
    text = decrypt_if_present(rows[0].get("content"), bind=bind("messages", "content", session_id)) or ""
    return text[:REPLY_MAX]


def _prompt(offered: list[Component], message: str, concept: str, reply: str,
            concepts: list[str] | tuple[str, ...] = ()) -> str:
    lines = "\n".join(f"- {c.kind}: {c.label}, {c.asks}" for c in offered)
    material = []
    if concepts:
        material.append("THE COURSE'S CONCEPTS: " + "; ".join(c for c in concepts if c)[:CONCEPTS_MAX])
    if concept:
        material.append(f"THE CONVERSATION'S CONCEPT: {concept}")
    if reply:
        material.append(f"THE TUTOR'S LAST REPLY:\n{reply}")
    material.append(f"{MESSAGE_HEADER}\n{message[:MESSAGE_MAX]}")
    envelope = wrap_untrusted("\n\n".join(material), source="the conversation")
    return f"TASK: decide whether the student asks for one of these components.\nCOMPONENTS:\n{lines}\n\n{envelope}"


def decide(user_id: str, course_id: str, session_id: str | None, message: str,
           concept_id: str | None = None) -> Ask | None:
    """The artifact this message asks for, or None (it asks for none, or the
    choice could not be made: then the turn is an ordinary one). Sync: one
    flag read per component, two small reads and one model run."""
    message = (message or "").strip()
    if not might_ask(message):
        return None
    offered = components.available(user_id)
    nodes = _course_nodes(user_id, course_id)
    prompt = _prompt(offered, message, nodes.get(concept_id or "", ""), _last_reply(session_id),
                     sorted(set(nodes.values())))
    try:
        result = run_agent_sync(artifact_request_agent.run(prompt))
    except Exception:  # noqa: BLE001 — no choice is no artifact; the turn goes on
        logger.warning("artifact_request: the chooser failed; no artifact this turn", exc_info=True)
        return None
    record_agent_usage(result, feature="tutor_artifact", task="artifact_request", user_id=user_id,
                       session_id=session_id, course_id=course_id)
    out = result.output
    if not out.asks:
        return None
    return Ask(kind=out.kind, topic=resolve_topic(out.topic, nodes), choices=tuple(out.choices),
               asked=clean_topic(out.topic))


# ── 2. Respond ──────────────────────────────────────────────────────────────


def making(ask: Ask) -> dict | None:
    """The `progress` event's data while `ask` is being made ({kind, label}),
    or None when nothing will be made (it names no kind). Pure."""
    entry = components.component(ask.kind)
    if entry is None:
        return None
    return {"kind": entry.kind, "label": entry.label}


def _norm_words(text: str) -> list[str]:
    words = re.sub(r"[^a-z0-9]+", " ", (text or "").lower()).split()
    return [w[:-1] if len(w) > 3 and w.endswith("s") and not w.endswith("ss") else w for w in words]


def match_concept(topic: str, nodes: dict[str, str]) -> tuple[str, str] | None:
    """The course concept (node id, name) `topic` names, or None: the same
    name (plurals aside), else the longest name the topic contains or that
    contains the topic, else the best word overlap of at least half."""
    want = _norm_words(topic)
    if not want:
        return None
    best, best_score = None, 0.0
    joined = f" {' '.join(want)} "
    for node_id, name in nodes.items():
        have = _norm_words(name)
        if not have:
            continue
        if have == want:
            return node_id, name
        their = f" {' '.join(have)} "
        if their in joined:
            score = 0.9 + len(their) / 10_000
        elif joined in their:
            score = 0.8 - len(their) / 10_000
        else:
            overlap = len(set(want) & set(have)) / len(set(want) | set(have))
            score = overlap if overlap >= 0.5 else 0.0
        if score > best_score:
            best, best_score = (node_id, name), score
    return best


_SMALL_WORDS = frozenset("a an and as at by for from in into of on or the to vs via with".split())
_FILLER_WORDS = frozenset("lol lmao haha ugh pls plz please thanks thx ok okay".split())


def clean_topic(topic: str) -> str:
    """A topic that names no course concept, as a short clean noun phrase: its
    first sentence, filler and punctuation dropped, at most TOPIC_WORDS words,
    Title Case (a word with a capital in it, "XOR", is kept as written). Pure."""
    first = re.split(r"(?<=[^\s])[.!?;:]+(?:\s|$)", (topic or "").strip(), maxsplit=1)[0]
    words = [w.strip("-'/") for w in re.sub(r"[^\w\s'+#/-]", " ", first).split()]
    words = [w for w in words if w and w.lower() not in _FILLER_WORDS][:TOPIC_WORDS]
    out = []
    for i, word in enumerate(words):
        if any(ch.isupper() for ch in word):
            out.append(word)
        elif i and word in _SMALL_WORDS:
            out.append(word)
        else:
            out.append(word[0].upper() + word[1:])
    return " ".join(out)


def resolve_topic(topic: str | None, nodes: dict[str, str]) -> str:
    """The chooser's topic as the course concept's NAME when it names one
    (`match_concept`), else `clean_topic` ("" stays "": the conversation's own
    topic). What the artifact is stored and listed under. Pure."""
    topic = (topic or "").strip()
    if not topic:
        return ""
    found = match_concept(topic, nodes)
    return found[1] if found else clean_topic(topic)


def _concept(user_id: str, course_id: str, topic: str, concept_id: str | None) -> tuple[str, str] | None:
    nodes = _course_nodes(user_id, course_id)
    found = match_concept(topic, nodes) if topic else None
    if found is None and not topic and concept_id in nodes:
        found = (concept_id, nodes[concept_id])  # "this": the conversation's concept
    return found


def _charge(limit: AbuseLimit, user_id: str) -> bool:
    """One unit of `limit` for the student; False past it."""
    return check_rate_limit(f"{limit.name}:{user_id}", limit=limit.limit, window_sec=limit.window_sec) is None


def _reason(exc: TutorArtifactError) -> str:
    if exc.reason in _WHY:
        return exc.reason
    if exc.status == 409:
        if exc.detail == integrity_guard.REFUSED_DETAIL:
            return "refused"
        return "withheld" if exc.detail == integrity_guard.WITHHELD_DETAIL else "full"
    return {404: "not_enrolled", 429: "limited", 422: "no_concept"}.get(exc.status, "error")


def _failed(kind: str, reason: str) -> ChatArtifact:
    label = components.label(kind)
    return ChatArtifact(
        payload={"status": "failed", "kind": kind, "label": label, "reason": reason, "detail": _DETAIL[reason]},
        note=_FAILED.format(label=label.lower(), why=_WHY[reason]),
    )


def _ask_which(user_id: str, ask: Ask) -> ChatArtifact:
    offered = {c.kind: c for c in components.available(user_id)}
    kinds = [k for k in ask.choices if k in offered] or [k for k in DEFAULT_CHOICES if k in offered]
    choices = [{"kind": k, "label": offered[k].label} for k in kinds]
    labels = [c["label"].lower() for c in choices]
    options = ", ".join(labels[:-1]) + f" or {labels[-1]}" if len(labels) > 1 else (labels[0] if labels else "")
    # `topic`: what a chip's message names ("Make me a cheat sheet on <topic>"), "" for none
    return ChatArtifact(payload={"status": "ask", "choices": choices, "topic": ask.topic},
                        note=_ASK.format(options=options))


def _made(entry: Component, made: dict, concept: tuple[str, str] | None) -> ChatArtifact:
    row = {k: v for k, v in made.items() if k not in ("check_help", "also")}
    also = made.get("also")
    if also == "general" and concept and row.get("topic") != concept[1]:
        concept = None  # the course does not cover what they asked for: it is not on that concept
    payload = {
        "status": "made", "kind": entry.kind, "label": entry.label,
        "id": row.get("id"), "title": row.get("title") or "", "topic": row.get("topic") or "",
        "concept": {"node_id": concept[0], "name": concept[1]} if concept else None,
        "row": row,
    }
    if made.get("check_help"):
        payload["check_help"] = made["check_help"]  # A156: it counted as help on an open check
    note = _MADE_IN_CHAT if kinds.in_chat(entry.kind) else _MADE
    return ChatArtifact(payload=payload, note=note.format(label=entry.label.lower(), also=_ALSO.get(also or "", "")))


def respond(user_id: str, course_id: str, session_id: str | None, message: str, ask: Ask,
            concept_id: str | None = None) -> ChatArtifact:
    """Make what `ask` names, or say why not. Never raises for a failure to
    make it (a failed artifact, logged); sync (reads, one maker run)."""
    entry = components.component(ask.kind)
    if entry is None:
        return _ask_which(user_id, ask)
    if components.hidden(entry, user_id):
        return _failed(entry.kind, "unavailable")
    try:
        guard = integrity_guard.open_guard(user_id, surface=SURFACE, texts=[message, ask.topic, ask.asked],
                                           request_id=current_request_id())
        if guard.refused:
            return _failed(entry.kind, "refused")
        concept = _concept(user_id, course_id, ask.topic, concept_id)
        if entry.needs_concept and concept is None:
            return _failed(entry.kind, "no_concept")
        # stored and listed under the course concept's name when it names one
        topic = concept[1] if concept else ask.topic
        if not topic and entry.needs_topic:
            return _failed(entry.kind, "no_concept")
        if not _charge(abuse_limits.TUTOR_ARTIFACT, user_id) or (
                entry.limit is not None and not _charge(entry.limit, user_id)):
            return _failed(entry.kind, "limited")
        made = entry.make(MakeRequest(user_id=user_id, course_id=course_id, session_id=session_id,
                                      topic=topic, concept=concept, request=message[:MESSAGE_MAX],
                                      asked=ask.asked or ask.topic))
    except TutorArtifactError as exc:
        logger.info("tutor_artifact in chat: not made (kind=%s, status=%s)", entry.kind, exc.status)
        return _failed(entry.kind, _reason(exc))
    except Exception as exc:  # noqa: BLE001 — a failure to make it never fails the turn
        if budget_error_in(exc) is not None:
            return _failed(entry.kind, "budget")
        logger.warning("tutor_artifact in chat: the maker failed (kind=%s)", entry.kind, exc_info=True)
        return _failed(entry.kind, "error")
    return _made(entry, made, concept)
