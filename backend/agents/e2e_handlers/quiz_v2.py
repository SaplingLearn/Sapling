"""The E2E quiz v2 handlers (docs/design/quiz-v2.md §6.6): the writer, relevance,
profile, diagram, blueprint, dialogue and title.
"""

from __future__ import annotations

import json
import re

from pydantic_ai.messages import (
    ModelResponse,
    TextPart,
)

from agents._providers import register_function_handler
from agents.e2e_handlers._common import _last_user_prompt_text

# ── quiz v2 (docs/design/quiz-v2.md §6.6) ─────────────────────────────────────
#
# Hard rule 8: every new agent has a function-mode handler, so no test and no
# browser journey ever calls a live model. These are the SAME fixtures the
# unit suite grades against (tests/quiz_v2_fixtures.py), reached through the
# shared loader below — one definition of "a valid sort item", so a Playwright
# assertion and a grader test cannot drift apart.

E2E_QUIZ_V2_MARKER = "[e2e-function-model]"
#: The order slots are filled when a batch asks for types the fixtures do not
#: cover. `mc` is the fallback every type can stand in for.
E2E_QUIZ_V2_FALLBACK_TYPE = "mc"


def _quiz_v2_fixtures() -> dict:
    """The 26 fixture items, loaded lazily from the test package.

    Lazy and guarded: this module is imported only in the E2E lanes, where
    `tests/` is on the path. A missing fixture set degrades to one scripted
    `mc` item rather than taking the whole stack down — a journey that then
    fails says "the quiz had one question", which is a far better error than
    an import crash at boot.
    """
    try:
        from tests.quiz_v2_fixtures import ITEMS
    except Exception:  # noqa: BLE001 - the stack must still boot
        return {}
    return ITEMS


def _quiz_v2_variant_fixtures() -> dict:
    """The fixtures for the variants a slot can ask for on purpose
    (`mc.multi`, `sequence.rank`, the two calculation wordings)."""
    try:
        from tests.quiz_v2_fixtures import VARIANT_ITEMS
    except Exception:  # noqa: BLE001 - the stack must still boot
        return {}
    return VARIANT_ITEMS


def quiz_v2_prompt(prompt: str, slot: int, avoid: str = "") -> str:
    """One slot's prompt: the fixture's, marked, and its own.

    The fixture's words stay whole, so a journey still recognises the
    question. The number is what makes it THIS slot's question: the same
    fixture in two slots was one `question_hash`, the session's own repeat
    guard dropped the second, and a session of one type served one item.

    `avoid` is the slot's do-not-repeat block, as the writer's brief
    carries it. A real writer that is shown a question it already asked
    writes another; this does the same thing the only way a script can, by
    taking the next unused number, so a second quiz on a concept is not
    thrown away whole as repeats of the first.
    """
    numbered = f"{E2E_QUIZ_V2_MARKER} {prompt} (question {slot + 1})"
    take = 2
    while numbered in avoid:
        numbered = f"{E2E_QUIZ_V2_MARKER} {prompt} (question {slot + 1}, take {take})"
        take += 1
    return numbered


def _quiz_v2_item(slot: int, type_key: str, variant: str = "", avoid: str = "") -> dict:
    fixtures = _quiz_v2_fixtures()
    fixture = fixtures.get(type_key)
    written_as = _quiz_v2_variant_fixtures().get(variant)
    if fixture is not None and written_as is not None and written_as.get("type") == type_key:
        fixture = written_as
    if fixture is None:
        # A slot asking for a type with no fixture gets a question, not a
        # 502 — one bad slot must not cost the whole session. The reported
        # type_key moves WITH the payload: a reply claiming `sketch` while
        # carrying an `mc` payload would fail validation downstream and be
        # dropped, which is the one failure the fallback exists to avoid.
        type_key = E2E_QUIZ_V2_FALLBACK_TYPE
        fixture = fixtures.get(type_key)
    if fixture is None:
        payload = {
            "prompt": quiz_v2_prompt("Which phase separates the homologues?", slot, avoid),
            "concept": {"name": "Meiosis"},
            "source": {"kind": "general"},
            "options": ["Anaphase I", "Anaphase II"],
        }
        key = {"correct": [0]}
    else:
        payload = dict(fixture["payload"])
        key = fixture["key"]
        payload["prompt"] = quiz_v2_prompt(payload["prompt"], slot, avoid)
    return {
        "slot": slot,
        "type_key": type_key,
        "payload_json": json.dumps(payload),
        "key_json": json.dumps(key),
        "explanation": "Scripted quiz v2 fixture: meiosis I separates the homologues.",
        "hints": [
            "What has to pair up before anything can be swapped?",
            "Look again at the stage where the pairs are still together.",
            "If the pairs are already apart, can they still exchange anything?",
        ],
        "bloom": "understand",
        "used_chunk_ids": [],
    }


#: SLOT n / type: <key> (<name>), variant <id> — the shape
#: agents/quiz_v2_writer.py::slot_brief writes. The variant is optional.
_QUIZ_V2_SLOT = re.compile(
    r"^SLOT (\d+)\s*\n\s*type: ([a-z_]+)(?: \([^)\n]*\))?(?:, variant ([a-z_.]+))?", re.M)


def _quiz_v2_write_handler(messages, info) -> ModelResponse:
    """One item per slot, of exactly the type and variant the slot asked for.

    Reading the slots back rather than returning a fixed list is the one
    place this file echoes the request, and it has to: the planner decides
    the types, and a handler that always returned `mc` would make every
    journey through the other 25 types a journey through `mc`.
    """
    prompt = _last_user_prompt_text(messages)
    found = list(_QUIZ_V2_SLOT.finditer(prompt))
    if not found:
        items = [_quiz_v2_item(0, E2E_QUIZ_V2_FALLBACK_TYPE)]
    else:
        # A slot's brief runs to the next slot's, and its do-not-repeat
        # block is inside it: each slot is shown only its own concept's.
        ends = [m.start() for m in found[1:]] + [len(prompt)]
        items = [
            _quiz_v2_item(int(m.group(1)), m.group(2), m.group(3) or "",
                          prompt[m.end():end])
            for m, end in zip(found, ends, strict=True)
        ]
    return ModelResponse(parts=[TextPart(content=json.dumps({"items": items}))])


register_function_handler("quiz_v2_write", _quiz_v2_write_handler)


#: §6.2 step 2: every chunk on topic, so a journey's items are `material`.
E2E_QUIZ_V2_RELEVANCE = {"on_topic": "high", "sub_skill": "definition"}

#: §16.1: the affordances the scripted lecture notes carry. Enough that every
#: type's fit rule passes, so a journey can exercise all 26.
E2E_QUIZ_V2_AFFORDANCES = [
    "definition", "process", "quantity", "dataset", "experiment", "argument",
    "comparison", "structure", "category", "cause_effect", "misconception", "example",
]


_QUIZ_V2_PASSAGE_COUNT = re.compile(r"^PASSAGES: (\d+)$", re.MULTILINE)


def _quiz_v2_relevance_handler(messages, info) -> ModelResponse:
    """One verdict per passage asked about, numbered as the agent numbers
    them: a single verdict for eight passages would leave seven unjudged."""
    found = _QUIZ_V2_PASSAGE_COUNT.search(_last_user_prompt_text(messages))
    count = int(found.group(1)) if found else 1
    return ModelResponse(parts=[TextPart(content=json.dumps(
        {"chunks": [{"n": n, **E2E_QUIZ_V2_RELEVANCE} for n in range(1, count + 1)]}
    ))])


def _quiz_v2_profile_handler(messages, info) -> ModelResponse:
    return ModelResponse(parts=[TextPart(content=json.dumps({
        "affordances": [
            {"kind": kind, "concept_ids": [], "section": "Lecture 7",
             "locator": "slide 5", "level": "core"}
            for kind in E2E_QUIZ_V2_AFFORDANCES
        ],
    }))])


# §4.16: typed specs the renderer draws — never SVG, never markup. Two real
# figures and a plain one, because a scripted diagram is what the Playwright
# lane and its screenshots show: a `label` question has to look like one.
# Every label diagram is DRAWN (a curated template holds no artwork), so in
# this lane the drawing agent is what every `label` question goes through.
# No shape here is a pointer: the renderer draws the line from each pin to
# its anchor shape (GeneratedDiagram.tsx::leaderTo).


def _lipid(n: int, x: float, head_y: float, tail_from: float, tail_to: float) -> list[dict]:
    """One phospholipid: a head and its two tails."""
    return [
        {"id": f"head_{n}", "kind": "ellipse", "geometry": [x, head_y, 13.0, 13.0],
         "d": None, "fill_token": "panel", "stroke_token": "ink"},
        {"id": f"tails_{n}", "kind": "path", "geometry": [],
         "d": f"M{x - 5:g} {tail_from:g} L{x - 5:g} {tail_to:g} "
              f"M{x + 5:g} {tail_from:g} L{x + 5:g} {tail_to:g}",
         "fill_token": "none", "stroke_token": "muted"},
    ]


#: A cell membrane in cross-section: the diagram a session on the rich
#: seed's "Cell Membrane" serves. Its four parts are the curated
#: `cell_membrane` template's, in the template's order, so the slots, the
#: chips and the key agree: chip i belongs in slot s(i+1).
E2E_QUIZ_V2_MEMBRANE_LABELS = ["Phospholipid head", "Hydrophobic tail",
                               "Channel protein", "Cholesterol"]
E2E_QUIZ_V2_MEMBRANE = {
    "viewbox": [400.0, 300.0],
    "shapes": [
        # The outer leaflet (cholesterol takes the place of one lipid), then
        # the inner one.
        *[shape for n, x in enumerate((75.0, 120.0, 210.0, 255.0, 365.0))
          for shape in _lipid(n, x, 95.0, 108.0, 146.0)],
        *[shape for n, x in enumerate((75.0, 120.0, 165.0, 210.0, 255.0, 365.0), start=5)
          for shape in _lipid(n, x, 205.0, 192.0, 154.0)],
        {"id": "cholesterol", "kind": "polygon",
         "geometry": [165.0, 119.0, 174.5, 124.5, 174.5, 135.5,
                      165.0, 141.0, 155.5, 135.5, 155.5, 124.5],
         "d": None, "fill_token": "accent", "stroke_token": "ink"},
        {"id": "cholesterol_tail", "kind": "line",
         "geometry": [165.0, 141.0, 165.0, 149.0],
         "d": None, "fill_token": "none", "stroke_token": "ink"},
        {"id": "channel_left", "kind": "path", "geometry": [],
         "d": "M290 78 Q272 150 290 222 L306 222 L306 78 Z",
         "fill_token": "border", "stroke_token": "ink"},
        {"id": "channel_right", "kind": "path", "geometry": [],
         "d": "M330 78 Q348 150 330 222 L314 222 L314 78 Z",
         "fill_token": "border", "stroke_token": "ink"},
    ],
    "slots": [
        {"id": "s1", "x": 75.0, "y": 45.0, "anchor_shape_id": "head_0"},
        {"id": "s2", "x": 25.0, "y": 150.0, "anchor_shape_id": "tails_0"},
        {"id": "s3", "x": 310.0, "y": 150.0, "anchor_shape_id": "channel_left"},
        {"id": "s4", "x": 165.0, "y": 45.0, "anchor_shape_id": "cholesterol"},
    ],
}

#: A pair of homologous chromosomes on the spindle: the diagram the unit
#: suite's `label` fixture carries (tests/quiz_v2_fixtures.py), and the one
#: drawn for a concept no curated template names.
E2E_QUIZ_V2_DIAGRAM_LABELS = ["Homologous pair", "Spindle fibre", "Centromere"]
E2E_QUIZ_V2_DIAGRAM = {
    "viewbox": [400.0, 300.0],
    "shapes": [
        {"id": "cell", "kind": "ellipse", "geometry": [200.0, 150.0, 185.0, 128.0],
         "d": None, "fill_token": "panel", "stroke_token": "ink"},
        {"id": "fibre_left", "kind": "line", "geometry": [45.0, 150.0, 181.0, 150.0],
         "d": None, "fill_token": "none", "stroke_token": "muted"},
        {"id": "fibre_right", "kind": "line", "geometry": [355.0, 150.0, 219.0, 150.0],
         "d": None, "fill_token": "none", "stroke_token": "muted"},
        {"id": "pole_left", "kind": "ellipse", "geometry": [45.0, 150.0, 5.0, 5.0],
         "d": None, "fill_token": "ink", "stroke_token": "ink"},
        {"id": "pole_right", "kind": "ellipse", "geometry": [355.0, 150.0, 5.0, 5.0],
         "d": None, "fill_token": "ink", "stroke_token": "ink"},
        {"id": "pair", "kind": "ellipse", "geometry": [200.0, 150.0, 40.0, 44.0],
         "d": None, "fill_token": "none", "stroke_token": "dim"},
        {"id": "homologue_left", "kind": "path", "geometry": [],
         "d": "M175 120 L195 180 M195 120 L175 180",
         "fill_token": "none", "stroke_token": "accent"},
        {"id": "homologue_right", "kind": "path", "geometry": [],
         "d": "M205 120 L225 180 M225 120 L205 180",
         "fill_token": "none", "stroke_token": "struggle"},
        {"id": "centromere_left", "kind": "ellipse", "geometry": [185.0, 150.0, 4.0, 4.0],
         "d": None, "fill_token": "ink", "stroke_token": "ink"},
        {"id": "centromere_right", "kind": "ellipse", "geometry": [215.0, 150.0, 4.0, 4.0],
         "d": None, "fill_token": "ink", "stroke_token": "ink"},
    ],
    "slots": [
        {"id": "s1", "x": 200.0, "y": 72.0, "anchor_shape_id": "pair"},
        {"id": "s2", "x": 110.0, "y": 215.0, "anchor_shape_id": "fibre_left"},
        {"id": "s3", "x": 215.0, "y": 235.0, "anchor_shape_id": "centromere_right"},
    ],
}


def _quiz_v2_drawn(diagram: dict, labels: list[str]) -> dict:
    """A diagram in the shape the AGENT returns it: slots carry their
    answers, which `as_payload` strips before the payload is stored. Whether
    a slot knows its own answer is exactly what must not leak to the student
    or to the blind solve, so the stored constants above never do."""
    return {
        "viewbox": list(diagram["viewbox"]),
        "shapes": [dict(shape) for shape in diagram["shapes"]],
        "slots": [{**slot, "answer": answer}
                  for slot, answer in zip(diagram["slots"], labels, strict=True)],
    }


E2E_QUIZ_V2_DRAWN = _quiz_v2_drawn(E2E_QUIZ_V2_DIAGRAM, E2E_QUIZ_V2_DIAGRAM_LABELS)

#: Parts to a row in the plain figure below.
_QUIZ_V2_PLAIN_COLUMNS = 4


def _quiz_v2_plain_diagram(parts: list[str]) -> dict:
    """A box per part, for a curated part list with no figure of its own.

    Not a picture of anything, and it does not pretend to be: it is what
    lets a scripted session on ANY template-named concept walk the drawn
    path (shapes, pins well apart, a key that agrees) instead of failing
    the check on parts it was never asked about.
    """
    parts = parts[:8]
    rows = -(-len(parts) // _QUIZ_V2_PLAIN_COLUMNS)
    shapes, slots = [], []
    for n, part in enumerate(parts):
        row, column = divmod(n, _QUIZ_V2_PLAIN_COLUMNS)
        x = 50.0 + 100.0 * column
        y = 150.0 if rows == 1 else 90.0 + 120.0 * row
        shapes.append({"id": f"part_{n + 1}", "kind": "rect",
                       "geometry": [x - 38.0, y - 34.0, 76.0, 68.0], "d": None,
                       "fill_token": "panel", "stroke_token": "ink"})
        slots.append({"id": f"s{n + 1}", "x": x, "y": y,
                      "anchor_shape_id": f"part_{n + 1}",
                      "answer": part[:1].upper() + part[1:]})
    return {"viewbox": [400.0, 300.0], "shapes": shapes, "slots": slots}


def _quiz_v2_diagram_parts(prompt: str) -> list[str]:
    """The curated part list the request carries, if it carries one
    (agents/quiz_v2_diagram.py::draw_message)."""
    from agents.quiz_v2_diagram import PARTS_LINE

    for line in prompt.splitlines():
        if line.startswith(PARTS_LINE):
            return [part.strip() for part in line[len(PARTS_LINE):].split(",")
                    if part.strip()]
    return []


def _quiz_v2_diagram_handler(messages, info) -> ModelResponse:
    """The diagram for what was asked.

    The request names the parts a curated template lists, and the labels are
    checked against that list, so a fixed diagram would be refused on every
    concept but its own. The cell membrane has a real figure; any other
    part list gets the plain one; a concept with no list gets the meiosis
    figure.
    """
    parts = _quiz_v2_diagram_parts(_last_user_prompt_text(messages))
    if [p.lower() for p in parts] == [la.lower() for la in E2E_QUIZ_V2_MEMBRANE_LABELS]:
        drawn = _quiz_v2_drawn(E2E_QUIZ_V2_MEMBRANE, E2E_QUIZ_V2_MEMBRANE_LABELS)
    elif len(parts) >= 3:
        drawn = _quiz_v2_plain_diagram(parts)
    else:
        drawn = E2E_QUIZ_V2_DRAWN
    return ModelResponse(parts=[TextPart(content=json.dumps(drawn))])


#: §6.8: one question read off an uploaded exam.
E2E_QUIZ_V2_BLUEPRINT = {
    "questions": [{
        "type": "mc",
        "concept": "Meiosis",
        "points": 4.0,
        "skill": "identify the stage",
        "stem_summary": f"{E2E_QUIZ_V2_MARKER} Which division separates the homologues?",
    }],
}


def _quiz_v2_blueprint_handler(messages, info) -> ModelResponse:
    return ModelResponse(parts=[TextPart(content=json.dumps(E2E_QUIZ_V2_BLUEPRINT))])


#: §4.15: the dialogue classmate's reply. A question back, as the type's
#: rule is that the classmate never explains.
E2E_QUIZ_V2_DIALOGUE_REPLY = f"{E2E_QUIZ_V2_MARKER} But why would that be the case?"


def _quiz_v2_dialogue_handler(messages, info) -> ModelResponse:
    return ModelResponse(parts=[TextPart(content=E2E_QUIZ_V2_DIALOGUE_REPLY)])


#: A session's title (agents/quiz_v2_title.py). Fixed, so a journey can
#: assert the top bar and History show the model's title, not concept names.
E2E_QUIZ_V2_TITLE = "Cell division basics"


def _quiz_v2_title_handler(messages, info) -> ModelResponse:
    return ModelResponse(parts=[TextPart(content=json.dumps({"title": E2E_QUIZ_V2_TITLE}))])


register_function_handler("quiz_v2_dialogue", _quiz_v2_dialogue_handler)
register_function_handler("quiz_v2_title", _quiz_v2_title_handler)
register_function_handler("quiz_v2_relevance", _quiz_v2_relevance_handler)
register_function_handler("quiz_v2_profile", _quiz_v2_profile_handler)
register_function_handler("quiz_v2_diagram", _quiz_v2_diagram_handler)
register_function_handler("quiz_v2_blueprint", _quiz_v2_blueprint_handler)
