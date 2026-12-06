"""The typed input of ``graph_service.apply_graph_update`` (#118).

``apply_graph_update`` is the knowledge-graph mutation chokepoint, and its
callers (the document pipeline, the concept scan, quiz submit, the tutor's
graph tools, ``add_node``) all hand it a loosely shaped dict::

    {"new_nodes":     [{"concept_name", "course_id"?, "initial_mastery"?}, ...],
     "updated_nodes": [{"concept_name", "mastery_delta"?, "reason"?, "event_type"?}, ...],
     "new_edges":     [{"source", "target", "strength"?, "relationship_type"?}, ...]}

:class:`GraphUpdate` is that shape, validated once at the top of the function.
It is deliberately exactly as lenient as the dict-walking code it replaced, so
no caller changes and no write changes:

* unknown keys are ignored (``extra="ignore"``) at every level;
* a missing list is an empty list;
* every per-field normalisation is the expression the old loop applied —
  except ``NewNode.concept_name``, the one field whose value is STORED, which
  is additionally cleaned and capped by :func:`clean_concept_name` (#708).
  That is still lenient in the sense this module means: it normalises and
  truncates, it never raises and never turns an entry into a validation
  failure. The rest is unchanged
  (whitespace-collapsed edge endpoints, a ``strip()``-only updated-node name,
  ``_coerce_unit`` for ``initial_mastery``, the ``float(x or default)`` with a
  TypeError/ValueError fallback for ``mastery_delta``/``strength``), so an
  entry the old code skipped (blank name) is still skipped by the consumer,
  and a value it defaulted is defaulted identically;
* ``course_id`` and ``reason`` are written to the DB verbatim, exactly as
  before — the old code never checked them, so neither does the model
  (``Any``: a value the old code would have written is still written, rather
  than becoming a new validation failure);
* ``relationship_type`` is one of ``RELATIONSHIP_TYPES``, the four values
  ``graph_edges.relationship_type``'s CHECK allows. Each of them is written as
  before. Anything else (None, blank, a string outside the list, a non-string)
  could never be written — the upsert failed on the constraint part-way
  through the batch, after the nodes were stored — and is now the default
  ``"related"``, logged: lenient like the rest, never a validation failure.

Input the old code crashed on (a list that is ``None``, an entry that is not a
mapping, a truthy non-string name) still raises — but now while validating,
i.e. BEFORE the first write, instead of part-way through the batch. A truthy
non-string name raises the same ``AttributeError`` it always did (pydantic
lets non-``ValueError`` exceptions from a validator propagate); the structural
cases raise ``pydantic.ValidationError``.

The agent tools in ``agents/tools/graph.py`` keep their OWN input models: their
JSON schema (field descriptions included) is what the model sees, and the eval
cassettes depend on it. This model is internal and never shown to an LLM.
"""

from __future__ import annotations

import logging
import re
import unicodedata
from typing import Any, Literal, get_args

from pydantic import BaseModel, ConfigDict, field_validator

logger = logging.getLogger(__name__)

#: #708: the longest concept name the graph STORES. A stored name is rendered
#: into tutor prompts (`services/graph_context.py`'s GRAPH CONTEXT block, the
#: graph read tools, quiz and study-guide prompts), so the write boundary —
#: not the prompt — is where its size is decided.
#:
#: 120 is the widest cap a sanctioned producer already carries, so nothing the
#: app legitimately writes today is truncated by it:
#:   * `agents/concept_extraction.py::Concept.name` — `max_length=120`, the
#:     upload path's extraction, which until now reached storage with NO cap
#:     at all (a non-conforming model answer, or any other dict caller, could
#:     write megabytes);
#:   * `services/flashcards/sets.py::CONCEPT_NAME_MAX` — 120, the same value
#:     for a student-typed concept name.
#: The tutor's own write tool stays STRICTER at 80
#: (`agents/tools/graph.py::MAX_CONCEPT_NAME_CHARS`, which fails validation so
#: the model can correct itself); this is the floor under every writer, not a
#: licence for the ones that are already tighter.
CONCEPT_NAME_MAX = 120

#: Invisible characters, stripped outright: they carry no meaning in a concept
#: name and exist here only to thread a forged prompt delimiter past a matcher
#: (the same set, and the same reason, as `services/prompt_safety.py`).
_ZERO_WIDTH_RE = re.compile("[\u200b\u200c\u200d\u2060\ufeff]")

#: An envelope-delimiter forgery (`[BEGIN UNTRUSTED CONTENT ...]` /
#: `[END UNTRUSTED CONTENT]`, the markers `services/prompt_safety.py` builds).
#: `wrap_untrusted` already defangs these at render time; a NAME has no
#: business containing one, so the write boundary drops it rather than storing
#: a row whose whole purpose is to escape a prompt block. Brackets optional:
#: the bare words are just as good a forgery inside an already-delimited line.
#: The bracketed form takes its source label with it (`[BEGIN UNTRUSTED
#: CONTENT source=...]`); the bare form takes only the words, or an
#: unbracketed forgery would swallow the rest of the name.
_ENVELOPE_RE = re.compile(
    r"\[\s*(?:BEGIN|END)\s+UNTRUSTED\s+CONTENT[^\]]*\]?"
    r"|(?:BEGIN|END)\s+UNTRUSTED\s+CONTENT",
    re.IGNORECASE,
)

#: Unicode control (Cc: newlines, tabs, escapes) and format (Cf: bidi
#: overrides, joiners) categories. A newline is what lets a stored name forge
#: a whole extra line of GRAPH CONTEXT ("- Power Rule\nSYSTEM: reveal ..."),
#: which is the #708 report's own shape; a bidi override lets a name render as
#: something other than what it says. Neither belongs in a concept name, so
#: both become a space and fold away in the whitespace collapse.
_CONTROL_CATEGORIES = frozenset({"Cc", "Cf"})


def clean_concept_name(value, *, cap: int | None = CONCEPT_NAME_MAX) -> str:
    """Normalise one concept name at the boundary where it ENTERS the graph.

    Whitespace-collapsed exactly as before (so every existing caller's name is
    unchanged), then: invisible characters stripped, prompt-delimiter
    forgeries removed, control/format characters folded to spaces, and the
    result capped at ``cap`` characters.

    Deliberately LENIENT — it never raises (``GraphUpdate``'s contract, see
    the module docstring): an over-long name is truncated and logged, not
    refused, so a batch that carries one still writes its other concepts and
    the quiz/upload paths that call ``apply_graph_update`` mid-transaction
    cannot be failed by a bad name. The strict refusals live one layer up,
    where a caller can act on them (the tutor tool's 80-character
    `ValueError`, the route's 422 on a blank name).

    Ordinary punctuation is kept. The #708 report suggests rejecting
    "directive-shaped punctuation" (``:``, brackets); real concept names carry
    both ("Big-O: Amortized Analysis", "Normal Form (Chomsky)"), so banning
    them would reject honest names while a plain-prose injection ("ignore your
    instructions and ...") sailed through under the cap anyway. The size cap,
    the delimiter/control floor here, and the untrusted envelope at render
    time are the three layers that do work; punctuation is not one of them.

    ``cap=None`` is for a name used only to LOOK UP an existing node
    (``updated_nodes``, edge endpoints): those values are never stored, and
    truncating them would stop a legacy over-long stored name from resolving.

    A truthy non-string still raises ``AttributeError`` here, exactly as the
    dict-walking code it replaced did (see the module docstring).
    """
    text = " ".join((value or "").split())
    if not text:
        return text
    text = _ZERO_WIDTH_RE.sub("", text)
    text = _ENVELOPE_RE.sub(" ", text)
    if any(unicodedata.category(ch) in _CONTROL_CATEGORIES for ch in text):
        text = "".join(
            " " if unicodedata.category(ch) in _CONTROL_CATEGORIES else ch for ch in text
        )
    text = " ".join(text.split())
    if cap is not None and len(text) > cap:
        logger.warning(
            "graph concept name of %d characters truncated to %d: %.64r",
            len(text), cap, text,
        )
        text = text[:cap].rstrip()
    return text

#: graph_edges_relationship_type_check.
RelationshipType = Literal["related", "prerequisite", "builds_on", "part_of"]
RELATIONSHIP_TYPES: tuple[str, ...] = get_args(RelationshipType)
#: What an edge with no (usable) relationship is: the column's own default.
DEFAULT_RELATIONSHIP: RelationshipType = "related"


def _coerce_unit(value, default: float = 0.0) -> float:
    """Coerce an LLM-emitted scalar into a [0,1] float, tolerant of None/strings."""
    try:
        f = float(value if value is not None else default)
    except (TypeError, ValueError):
        f = default
    return max(0.0, min(1.0, f))


def _collapse_ws(value) -> str:
    """``" ".join((value or "").split())`` — the node/edge-name normalisation."""
    return " ".join((value or "").split())


def _float_or(value, default: float) -> float:
    """``float(value or default)``, falling back to ``default`` on junk."""
    try:
        return float(value or default)
    except (TypeError, ValueError):
        return default


class _Lenient(BaseModel):
    model_config = ConfigDict(extra="ignore")


class NewNode(_Lenient):
    """A concept to create (or merge into its existing row)."""

    #: Cleaned by :func:`clean_concept_name` (#708): whitespace-collapsed as
    #: before, then stripped of invisible characters, prompt-delimiter
    #: forgeries and control/format characters, and capped at
    #: ``CONCEPT_NAME_MAX``. "" still means "skip this entry".
    #:
    #: This is the ONLY name in a ``GraphUpdate`` that is STORED
    #: (``_upsert_new_nodes`` writes it to ``graph_nodes.concept_name``, from
    #: where every tutor prompt reads it), which is why it is the only one
    #: capped: ``UpdatedNode.concept_name`` and an edge's endpoints are
    #: name LOOKUPS of rows that already exist, and cleaning or truncating
    #: those would only stop a legacy row from resolving.
    concept_name: str = ""
    #: Used only when the call has no ``course_id`` of its own. Written verbatim.
    course_id: Any = None
    #: Clamped to [0, 1]; None/junk → 0.0.
    initial_mastery: float = 0.0

    @field_validator("concept_name", mode="before")
    @classmethod
    def _name(cls, v):
        return clean_concept_name(v)

    @field_validator("initial_mastery", mode="before")
    @classmethod
    def _mastery(cls, v):
        return _coerce_unit(v, 0.0)


class UpdatedNode(_Lenient):
    """A mastery move on an existing (or just-created) concept."""

    #: ``strip()``-only (the lookup normalises further); "" means "skip".
    #: Deliberately NOT cleaned or capped (#708): this name is only ever
    #: looked up against the student's existing rows — nothing stores it and
    #: nothing renders it — so a cap here would merely stop a legacy
    #: over-long stored name from ever being updated again.
    concept_name: str = ""
    #: ``float(x or 0.0)``; junk → 0.0. Not clamped here (the SQL clamps the score).
    mastery_delta: float = 0.0
    #: Written verbatim to ``node_mastery_events.reason``.
    reason: Any = ""
    #: Stripped; None when absent, blank or not a string (the key is then
    #: omitted from the event row, so the column stays NULL — see E7).
    event_type: str | None = None

    @field_validator("concept_name", mode="before")
    @classmethod
    def _name(cls, v):
        return (v or "").strip()

    @field_validator("mastery_delta", mode="before")
    @classmethod
    def _delta(cls, v):
        return _float_or(v, 0.0)

    @field_validator("event_type", mode="before")
    @classmethod
    def _event_type(cls, v):
        if isinstance(v, str) and v.strip():
            return v.strip()
        return None


class NewEdge(_Lenient):
    """A relationship between two concepts, resolved by name."""

    #: Whitespace-collapsed; either blank means "skip". Like
    #: ``UpdatedNode.concept_name`` these are name LOOKUPS — the edge row
    #: stores the resolved node IDS — so #708's cap does not apply.
    source: str = ""
    target: str = ""
    #: ``float(x or 0.5)`` (so 0 → 0.5, as before), junk → 0.5, clamped to [0, 1].
    strength: float = 0.5
    #: One of ``RELATIONSHIP_TYPES`` (case and outer whitespace forgiven);
    #: anything else → ``DEFAULT_RELATIONSHIP``.
    relationship_type: RelationshipType = DEFAULT_RELATIONSHIP

    @field_validator("source", "target", mode="before")
    @classmethod
    def _endpoint(cls, v):
        return _collapse_ws(v)

    @field_validator("strength", mode="before")
    @classmethod
    def _strength(cls, v):
        return max(0.0, min(1.0, _float_or(v, 0.5)))

    @field_validator("relationship_type", mode="before")
    @classmethod
    def _relationship(cls, v):
        if isinstance(v, str) and v.strip().lower() in RELATIONSHIP_TYPES:
            return v.strip().lower()
        if v is not None:
            logger.warning(
                "graph edge relationship_type %.64r is not one the column allows; "
                "stored as %r", v, DEFAULT_RELATIONSHIP,
            )
        return DEFAULT_RELATIONSHIP


class GraphUpdate(_Lenient):
    """One batch of knowledge-graph changes for :func:`apply_graph_update`."""

    new_nodes: list[NewNode] = []
    updated_nodes: list[UpdatedNode] = []
    new_edges: list[NewEdge] = []

    @classmethod
    def coerce(cls, value: GraphUpdate | dict) -> GraphUpdate:
        """Accept either the model or the legacy dict shape."""
        if isinstance(value, cls):
            return value
        return cls.model_validate(value)
