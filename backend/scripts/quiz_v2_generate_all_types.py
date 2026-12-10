"""Can the real writer produce every quiz v2 question type? (spec §4, §6.4, §6.5)

The unit suite proves the server can grade a hand-made item of each of the 26
types, and `test_quiz_v2_every_type_writes.py` proves a perfect reply would
survive the server's own fields. Neither asks the model anything. This does:
one slot per type, written by the real `quiz_v2_write` agent, run through the
gates production runs and through the real `checking.check`, and then each
item's own key is graded as an answer.

What it runs, in production's own order:

  * the planner is BYPASSED: one `PlannedItem` per type, so a type cannot be
    missing because a mix or a fit rule left it out. Besides the 26 there is a
    slot for each variant a plan asks for on purpose (`mc.multi`,
    `sequence.rank`), and a few extras that gate nothing (`--extras`): the
    two calculation wordings, a second `data` slot, a generated diagram;
  * `label` never reaches the writer: it goes through the drawing stage
    (`sessions._draw_diagrams` with `wire._draw`), which draws the diagram,
    blind-solves it and checks it. "Neuron" is a concept a curated template
    names, asked with NO material: the template's part list is what the
    drawer is told and what its labels are checked against. The extra row
    "label (drawn)" is a structure no template names, drawn from material;
  * `writing.write_items`: the real batches of four, the real briefs;
  * `wire._gate`: the concept check and the blind solve, per batch
    (`--no-gate` skips them);
  * `checking.check`: shape, arithmetic, gate, usefulness;
  * production's ONE top-up: a slot whose item was refused is written once
    more (`--no-topup` to see first tries only). The `tries` column says
    which rows needed it, and the note under the table says why;
  * `grading.grade`: the key's own answer must grade `correct`, and a
    deliberately wrong one must not. Deterministic graders only. A part
    only the AI grader can settle (an explanation, a case's written part)
    is reported as pending and the grader is never called.

The course content is made up (an intro biology lecture, an intro statistics
chapter). No student data, and NO DATABASE: every `db.connection` entry point
is replaced before the application is imported, and usage recording is a
no-op, so a run reads and writes nothing wherever `SUPABASE_URL` points.

Run from backend/ with ANTHROPIC_API_KEY in .env:

    venv/bin/python -m scripts.quiz_v2_generate_all_types
    venv/bin/python -m scripts.quiz_v2_generate_all_types --types calc,steps,mc.multi
    venv/bin/python -m scripts.quiz_v2_generate_all_types --fixtures   # no model: the harness on the test fixtures

Exit 0 when every required row has an item that passed checking and graded
as expected; 1 when one does not; 2 when the run could not start.

Offline tool: outside the request path, and never imported by application
code. It reaches Claude only through the Pydantic AI agents and their
`model_for(...)` slots, like everything else (ADR 0024).
"""

from __future__ import annotations

import argparse
import asyncio
import json
import logging
import sys
from dataclasses import dataclass, field
from urllib.parse import urlparse

from dotenv import load_dotenv

load_dotenv()

import db.connection as _db  # noqa: E402


class DatabaseOff(RuntimeError):
    """The harness asked for the database. It has none, on purpose."""


def _no_database(*_args, **_kwargs):
    raise DatabaseOff("quiz_v2_generate_all_types runs without a database")


async def _no_database_async(*_args, **_kwargs):
    raise DatabaseOff("quiz_v2_generate_all_types runs without a database")


# BEFORE anything else is imported: a module that does
# `from db.connection import table` binds whatever is there at import.
_db.table = _no_database  # type: ignore[assignment]
_db.rpc = _no_database  # type: ignore[assignment]
_db.page_all = _no_database  # type: ignore[assignment]

import db.async_connection as _adb  # noqa: E402

_adb.arpc = _no_database_async  # type: ignore[assignment]
_adb.apage_all = _no_database_async  # type: ignore[assignment]

import agents.usage as _usage  # noqa: E402


def _no_usage(result, **_kwargs):
    """`record_agent_usage` writes an `llm_usage` row. Not from here."""
    return result


_usage.record_agent_usage = _no_usage  # type: ignore[assignment]

from agents._providers import model_mode, model_name_for  # noqa: E402
from services.quiz_v2 import (  # noqa: E402
    catalog,
    checking,
    diagram_templates,
    grading,
    grounding,
    planner,
    sessions,
    types,
    wire,
    writing,
)
from services.quiz_v2.fit import Material  # noqa: E402

USER = "harness-user"
COURSE = "harness-course"

# ── the made-up course ──────────────────────────────────────────────────────

BIO = "Cellular respiration"
STATS = "Standard error of the mean"
#: A concept a curated template names (`diagram_templates`), given no
#: material: drawn from the template's part list alone.
NEURON = "Neuron"
#: A structure no curated template names: drawn from the material.
DRAWN = "Sarcomere"

_BIO_NOTES = (
    "Cellular respiration releases the energy stored in glucose in three stages. "
    "Glycolysis happens in the cytoplasm and splits one glucose into two pyruvate, "
    "with a net gain of 2 ATP and 2 NADH. It needs no oxygen. Each pyruvate then "
    "enters the mitochondrion and is converted to acetyl-CoA, releasing one CO2. "
    "The citric acid cycle, in the mitochondrial matrix, finishes oxidising the "
    "carbon to CO2 and makes 2 ATP, 6 NADH and 2 FADH2 per glucose.",
    "Oxidative phosphorylation happens on the inner mitochondrial membrane. NADH "
    "and FADH2 hand their electrons to the electron transport chain, which uses "
    "the energy to pump protons from the matrix into the intermembrane space. The "
    "protons flow back through ATP synthase, and that flow drives the synthesis of "
    "about 26 to 28 ATP per glucose. Oxygen is the final electron acceptor and is "
    "reduced to water. Aerobic respiration yields about 30 to 32 ATP per glucose in "
    "total. A common mistake is to say most of the ATP comes from glycolysis; "
    "glycolysis makes only 2.",
    "Without oxygen the electron transport chain stops and NADH can no longer be "
    "recycled there, so the cell falls back on fermentation. In lactic acid "
    "fermentation, as in working muscle, pyruvate is reduced to lactate. In "
    "alcoholic fermentation, as in yeast, pyruvate is converted to ethanol and CO2. "
    "Both pathways regenerate NAD+ so that glycolysis can continue, and neither "
    "makes any ATP beyond the 2 from glycolysis. Students often say fermentation "
    "makes extra ATP; it does not, it only keeps glycolysis running.",
    "Lab 6. Yeast was mixed with glucose in sealed flasks held at four "
    "temperatures, and the CO2 released in ten minutes was collected: 2 mL at 10 "
    "degrees C, 7 mL at 20 degrees C, 15 mL at 30 degrees C and 4 mL at 40 degrees "
    "C. A control flask with yeast and no glucose released 0 mL. The independent "
    "variable is temperature, the dependent variable is the volume of CO2, and the "
    "glucose concentration and the amount of yeast are held constant. The rate "
    "falls at 40 degrees C because the enzymes begin to denature, not because the "
    "glucose has run out.",
)

_STATS_NOTES = (
    "The standard error of the mean (SE) measures how much a sample mean varies "
    "from one random sample to the next. For a population with standard deviation "
    "sigma and samples of size n, SE = sigma / sqrt(n). It is not the standard "
    "deviation of the data: sigma describes the spread of individual values, SE "
    "describes the spread of sample means. Because n sits under a square root, "
    "quadrupling the sample size only halves the standard error.",
    "Example 4.2. Exam scores have sigma = 12 points. For samples of n = 36 the "
    "standard error is 12 / 6 = 2 points. A 95% confidence interval for the mean "
    "is the sample mean plus or minus 1.96 x SE. With a sample mean of 74, the "
    "margin of error is 1.96 x 2 = 3.92, so the interval runs from 70.08 to 77.92.",
    "Table 4.1. Standard error for sigma = 20 at four sample sizes: n = 4 gives "
    "SE = 10; n = 16 gives SE = 5; n = 64 gives SE = 2.5; n = 256 gives SE = 1.25. "
    "Each fourfold increase in n halves SE. A common mistake is to expect a "
    "sample four times larger to be four times as precise.",
)

#: A generated diagram's labels must be parts the material names (§4.16
#: step 3), so the drawn concept needs notes; with none it is refused as
#: `diagram_labels_ungrounded`, which is the pipeline working.
_DRAWN_NOTES = (
    "A sarcomere is the repeating unit of a myofibril and runs from one Z-disc to "
    "the next. Thin filaments, made mostly of actin, are anchored at each Z-disc "
    "and reach toward the middle. Thick filaments, made of myosin, sit in the "
    "centre and are held in register at the M-line. The A band is the full length "
    "of the thick filaments, the I band is the region with thin filaments only, "
    "and the H zone is the central part of the A band with thick filaments only. "
    "When the muscle contracts the Z-discs move closer together.",
)

_ALL_AFFORDANCES = frozenset({
    "definition", "process", "quantity", "dataset", "experiment", "argument",
    "comparison", "structure", "category", "cause_effect", "misconception", "example",
})


def _material_source(prefix: str, title: str, notes: tuple[str, ...]) -> grounding.Source:
    return grounding.Source(
        kind=grounding.MATERIAL,
        chunks=tuple(
            grounding.Chunk(
                chunk_id=f"{prefix}-{n}", text=text, doc_id=f"doc-{prefix}",
                doc_title=title, locator=f"slide {n + 1}", similarity=0.86,
                on_topic=grounding.HIGH,
            )
            for n, text in enumerate(notes)
        ),
        affordances=_ALL_AFFORDANCES,
    )


def _words(notes: tuple[str, ...]) -> int:
    return sum(len(text.split()) for text in notes)


CONCEPTS = [
    planner.ConceptNeed(
        node_id="hx-bio", name=BIO, mastery=0.4,
        material=Material(affordances=_ALL_AFFORDANCES, prose_words=_words(_BIO_NOTES))),
    planner.ConceptNeed(
        node_id="hx-stats", name=STATS, mastery=0.4,
        material=Material(affordances=_ALL_AFFORDANCES, quantitative_course=True,
                          prose_words=_words(_STATS_NOTES))),
    planner.ConceptNeed(
        node_id="hx-neuron", name=NEURON, mastery=0.4,
        material=Material(affordances=frozenset({"structure"}), has_diagram=True)),
    planner.ConceptNeed(
        node_id="hx-drawn", name=DRAWN, mastery=0.4,
        material=Material(affordances=frozenset({"structure"}), has_diagram=True)),
]
NODE_OF = {c.name: c.node_id for c in CONCEPTS}

SOURCES = {
    "hx-bio": _material_source("hx-bio", "BIO 101 Lecture 9 (made up)", _BIO_NOTES),
    "hx-stats": _material_source("hx-stats", "STAT 101 Chapter 4 (made up)", _STATS_NOTES),
    "hx-neuron": grounding.Source(kind=grounding.GENERAL),
    "hx-drawn": _material_source("hx-drawn", "BIO 101 Lecture 14 (made up)", _DRAWN_NOTES),
}

#: The types asked on the statistics concept; the rest are biology.
_ON_STATS = frozenset({"calc", "steps", "data", "sketch", "position", "manip", "predict"})

#: row label -> (type, variant, concept). Not gating: reported, never the
#: reason the run fails.
EXTRAS: dict[str, tuple[str, str | None, str]] = {
    "mc.tf_calc": ("mc", "mc.tf_calc", STATS),
    "tf.calc": ("tf", "tf.calc", STATS),
    "data (2nd)": ("data", None, BIO),
    "label (drawn)": ("label", None, DRAWN),
}


@dataclass
class Row:
    """One line of the table: a slot, and everything that happened to it."""

    label: str
    spec: planner.PlannedItem
    required: bool = True
    candidate: checking.Candidate | None = None
    checked: checking.Checked | None = None
    detail: str = ""
    graded: str = ""
    notes: list[str] = field(default_factory=list)
    #: How many times the slot was written: 2 when the top-up filled it.
    tries: int = 0

    @property
    def written(self) -> bool:
        return self.candidate is not None

    @property
    def passed(self) -> bool:
        return bool(self.checked and self.checked.servable)

    @property
    def ok(self) -> bool:
        return self.passed and self.graded.startswith("ok")


def _rows(extras: bool) -> list[Row]:
    wanted: list[tuple[str, str, str | None, str, bool]] = []
    for question_type in catalog.TYPES:
        key = question_type.key
        concept = NEURON if key == "label" else STATS if key in _ON_STATS else BIO
        wanted.append((key, key, catalog.planned_variant(key, 0), concept, True))
        if key == "mc":
            wanted.append(("mc.multi", "mc", "mc.multi", BIO, True))
        if key == "sequence":
            wanted.append(("sequence.rank", "sequence", "sequence.rank", BIO, True))
    if extras:
        wanted += [(label, t, v, c, False) for label, (t, v, c) in EXTRAS.items()]
    return [
        Row(label=label, required=required, spec=planner.PlannedItem(
            position=position, concept_node_id=NODE_OF[concept], concept_name=concept,
            type_key=type_key, difficulty="medium", variant=variant, mastery=0.4))
        for position, (label, type_key, variant, concept, required) in enumerate(wanted)
    ]


# ── an answer from the key, and one that is not it ──────────────────────────


def _other(index: int, count: int) -> int:
    """An index that is not `index`."""
    return (index + 1) % max(2, count)


def _text(payload: dict, key: dict) -> dict:
    return {"text": (key.get("accepted") or [key.get("model_answer", "")])[0]}


def _fill(payload: dict, key: dict) -> dict:
    blanks = {}
    for blank_id, spec in (key.get("blanks") or {}).items():
        numeric = spec.get("numeric") or {}
        accepted = spec.get("accepted") or []
        blanks[blank_id] = accepted[0] if accepted else str(numeric.get("value", ""))
    return {"blanks": blanks}


def _data(payload: dict, key: dict) -> dict:
    if payload.get("options"):
        return {"selected": key["correct"]}
    return {"parts": {str(i): k for i, k in enumerate(key["parts"])}}


def _data_wrong(payload: dict, key: dict) -> dict:
    if payload.get("options"):
        return {"selected": _other(key["correct"], len(payload["options"]))}
    return {"parts": {
        str(i): _other(k, len(payload["parts"][i]["options"]))
        for i, k in enumerate(key["parts"])}}


def _passage(payload: dict, key: dict) -> dict:
    return {"parts": {
        str(i): part["correct"] if "correct" in part else part["sentence"]
        for i, part in enumerate(key["parts"])}}


def _passage_wrong(payload: dict, key: dict) -> dict:
    parts = {}
    for i, part in enumerate(key["parts"]):
        if "correct" in part:
            parts[str(i)] = _other(part["correct"], len(payload["parts"][i]["options"]))
        else:
            good = {part["sentence"], *part.get("also_accept", [])}
            parts[str(i)] = next(
                n for n in range(len(payload["sentences"])) if n not in good)
    return {"parts": parts}


def _case(payload: dict, key: dict) -> dict:
    return {"parts": {
        str(i): part["correct"] if "correct" in part else part["model_answer"]
        for i, part in enumerate(key["parts"])}}


def _case_wrong(payload: dict, key: dict) -> dict:
    return {"parts": {
        str(i): (_other(part["correct"], len(payload["parts"][i]["options"]))
                 if "correct" in part else "I am not sure.")
        for i, part in enumerate(key["parts"])}}


def _compare_wrong(payload: dict, key: dict) -> dict:
    count = len(payload.get("cell_options") or [])
    return {"cells": [
        [_other(cell, count) if isinstance(cell, int) else "not this" for cell in row]
        for row in key["cells"]]}


def _rotated(values: list) -> list:
    return values[1:] + values[:1]


def _label_wrong(payload: dict, key: dict) -> dict:
    ids = list(key["slots"])
    return {"slots": dict(zip(ids, _rotated([key["slots"][i] for i in ids]), strict=True))}


def _positions(payload: dict, key: dict) -> list[float]:
    """Each marker's place, evenly spaced in the key's order."""
    count = len(key["order"])
    placed = [0.0] * count
    for rank, marker in enumerate(key["order"]):
        placed[marker] = (rank + 0.5) / count
    return placed


def _dialogue(text: str):
    def answer(payload: dict, key: dict) -> dict:
        return {"transcript": [
            {"speaker": "persona", "text": payload["opening"]},
            {"speaker": "student", "text": text or key["model_answer"]},
        ]}
    return answer


def _wrong_span(payload: dict, key: dict) -> dict:
    count = len(payload.get("sentences") or payload.get("tokens") or [])
    return {"spans": [next(n for n in range(count) if n not in set(key["spans"]))]}


def _wrong_build(payload: dict, key: dict) -> dict:
    return {"sequence": list(reversed(key["sequence"]))}


#: type -> (the key's own answer, an answer that is not it)
ANSWERS = {
    "mc": (lambda p, k: {"selected": list(k["correct"])},
           lambda p, k: {"selected": [next(
               i for i in range(len(p["options"])) if i not in k["correct"])]}),
    "tf": (lambda p, k: {"value": k["value"]}, lambda p, k: {"value": not k["value"]}),
    "fill": (_fill, lambda p, k: {"blanks": {b: "not this" for b in k["blanks"]}}),
    "short": (_text, lambda p, k: {"text": "I am not sure."}),
    "data": (_data, _data_wrong),
    "passage": (_passage, _passage_wrong),
    "design": (lambda p, k: {"roles": dict(k["roles"])},
               lambda p, k: {"roles": {
                   role["key"]: _other(k["roles"][role["key"]], len(role["options"]))
                   for role in p["roles"]}}),
    "scenario": (_text, lambda p, k: {"text": "I am not sure."}),
    "why": (lambda p, k: {"answer": k["correct"], "reason": k["reason"]},
            lambda p, k: {"answer": _other(k["correct"], len(p["options"])),
                          "reason": _other(k["reason"], len(p["reasons"]))}),
    "case": (_case, _case_wrong),
    "explain": (_text, lambda p, k: {"text": "I am not sure."}),
    "connect": (lambda p, k: {"pairs": {str(i): v for i, v in enumerate(k["pairs"])}},
                lambda p, k: {"pairs": {
                    str(i): v for i, v in enumerate(_rotated(list(k["pairs"])))}}),
    "compare": (lambda p, k: {"cells": k["cells"]}, _compare_wrong),
    "flaw": (lambda p, k: {"line": k["wrong_line"], "fix": k["fix_model"]},
             lambda p, k: {"line": _other(k["wrong_line"], len(p["lines"])),
                           "fix": "It is fine as written."}),
    "dialogue": (_dialogue(""), _dialogue("Yes, that sounds right to me.")),
    "label": (lambda p, k: {"slots": dict(k["slots"])}, _label_wrong),
    "sequence": (lambda p, k: {"order": list(k["order"])},
                 lambda p, k: {"order": list(reversed(k["order"]))}),
    "sketch": (lambda p, k: {"strokes": [[pt["x"], pt["y"]] for pt in k["points"]],
                             "shape": k.get("shape")},
               lambda p, k: {"strokes": [[pt["x"], 1.0 - pt["y"]] for pt in k["points"]]}),
    "sort": (lambda p, k: {"bucket_of": {str(i): b for i, b in enumerate(k["bucket_of"])}},
             lambda p, k: {"bucket_of": {
                 str(i): _other(b, len(p["buckets"])) for i, b in enumerate(k["bucket_of"])}}),
    "highlight": (lambda p, k: {"spans": list(k["spans"])}, _wrong_span),
    "position": (lambda p, k: {"positions": _positions(p, k)},
                 lambda p, k: {"positions": [1.0 - v for v in _positions(p, k)]}),
    "calc": (lambda p, k: {"value": str(k["value"]), "unit": k.get("unit")},
             lambda p, k: {"value": str(k["value"] * 3 + 7), "unit": k.get("unit")}),
    "steps": (lambda p, k: {"steps": [str(s["value"]) for s in k["steps"]]},
              lambda p, k: {"steps": ["-987654" for _ in k["steps"]]}),
    "manip": (lambda p, k: {"stop": k["stop"]},
              lambda p, k: {"stop": _other(k["stop"], len(p["control"]["stops"]))}),
    "predict": (lambda p, k: {"selected": k["correct"]},
                lambda p, k: {"selected": _other(k["correct"], len(p["options"]))}),
    "build": (lambda p, k: {"sequence": list(k["sequence"])}, _wrong_build),
}

#: The types whose whole answer is the AI grader's (spec §5.3). The
#: deterministic pass marks them pending and that is all this checks.
AI_ONLY = frozenset(
    t.key for t in catalog.TYPES if t.grader == "ai")


def grade_both(type_key: str, payload: dict, key: dict) -> str:
    """Grade the key's own answer and a wrong one; say what happened.

    `ok` means the deterministic grader agreed with the key and refused
    the wrong answer. Anything else names what it did instead.
    """
    right_of, wrong_of = ANSWERS[type_key]
    try:
        right = grading.grade(type_key, payload, key, right_of(payload, key))
        wrong = grading.grade(type_key, payload, key, wrong_of(payload, key))
    except Exception as exc:  # noqa: BLE001 - reported in the table, never raised
        return f"FAIL: could not be graded ({type(exc).__name__}: {str(exc)[:80]})"
    if wrong.outcome == grading.CORRECT:
        return "FAIL: a wrong answer graded correct"
    pending = list(getattr(right, "needs_ai", []) or [])
    if type_key in AI_ONLY:
        return "ok (AI-graded; pending, not called)" if pending else \
            f"FAIL: expected the AI grader, got {right.outcome}"
    if right.outcome == grading.CORRECT:
        return "ok"
    if pending:
        settled = [p for p in right.parts if p.correct is not None]
        if all(p.correct for p in settled):
            return f"ok ({len(settled)} part(s) right, {len(pending)} for the AI grader)"
        return "FAIL: a fixed part of the key's own answer graded wrong"
    return f"FAIL: the key's own answer graded {right.outcome} ({right.credit:.2f})"


# ── the run ─────────────────────────────────────────────────────────────────


async def _write(rows: list[Row]) -> list[checking.Candidate]:
    """Diagrams first, then the writer: production's order (§4.16)."""
    specs = [row.spec for row in rows]
    labels = [s for s in specs if s.type_key == "label"]
    plain = [s for s in specs if s.type_key != "label"]
    drawn: list[checking.Candidate] = []
    if labels:
        # `types=["label"]`: nothing to substitute, so a diagram that could
        # not be drawn leaves its row empty and the table says so, where a
        # session would have written the slot as another type.
        _kept, drawn, notes = await sessions._draw_diagrams(
            labels, SOURCES, CONCEPTS, types=["label"], draw=wire._draw(USER, COURSE))
        by_position = {row.spec.position: row for row in rows}
        drawn_at = {c.slot for c in drawn}
        for spec in labels:
            if spec.position not in drawn_at:
                by_position[spec.position].notes.append(
                    "the diagram was refused: " + "; ".join(n for n in notes if n))
    written = await writing.write_items(
        plain, SOURCES, user_id=USER, course_id=COURSE) if plain else []
    return [*written, *drawn]


async def _gated(candidates: list[checking.Candidate]) -> list[checking.Candidate]:
    """Both gates, a writer's batch at a time, as `sessions._run` calls them."""
    gate = wire._gate(USER, COURSE, CONCEPTS)
    size = writing.quiz_v2_writer.MAX_BATCH_ITEMS
    batches = [candidates[i:i + size] for i in range(0, len(candidates), size)]
    limit = asyncio.Semaphore(4)

    async def one(batch):
        async with limit:
            return await gate(batch)

    done = await asyncio.gather(*(one(batch) for batch in batches))
    return [candidate for batch in done for candidate in batch]


def _fixture_candidates(rows: list[Row]) -> list[checking.Candidate]:
    """`--fixtures`: the unit suite's items in place of the model's."""
    from tests.quiz_v2_fixtures import ITEMS, VARIANT_ITEMS

    out = []
    for row in rows:
        fixture = VARIANT_ITEMS.get(row.spec.variant or "") or ITEMS[row.spec.type_key]
        out.append(checking.Candidate(
            slot=row.spec.position, type_key=row.spec.type_key,
            payload=dict(fixture["payload"]), key=dict(fixture["key"]),
            concept_node_id=row.spec.concept_node_id))
    return out


def _why_dropped(candidate: checking.Candidate, checked: checking.Checked) -> str:
    if checked.reason != checking.SHAPE:
        return ""
    try:
        types.validate_item(candidate.type_key, candidate.payload, candidate.key)
    except types.ItemInvalid as exc:
        return str(exc)
    return ""


def _diagram_note(payload: dict) -> str:
    """What was drawn: a `label` row with no shapes is the empty box."""
    diagram = payload.get("diagram") or {}
    spec = diagram.get("spec") or {}
    shapes = spec.get("shapes") or []
    kinds = sorted({str(shape.get("kind")) for shape in shapes})
    width, height = (spec.get("viewbox") or [0, 0])[:2]
    return (f"diagram: {diagram.get('kind')}, drawn by {payload.get('drawn_by')}, "
            f"{len(shapes)} shapes ({', '.join(kinds)}) on {width:g}x{height:g}, "
            f"{len(payload.get('slots') or [])} slots, chips: "
            + " | ".join(str(chip) for chip in payload.get("chips") or []))


def _observe(row: Row) -> None:
    """What the table should say about one written item."""
    candidate = row.candidate
    assert candidate is not None
    row.checked = checking.check(candidate)
    row.detail = _why_dropped(candidate, row.checked)
    found = catalog.variant_of(candidate.type_key, candidate.payload)
    if row.spec.variant and found != row.spec.variant:
        row.notes.append(f"asked for {row.spec.variant}, written as {found}")
    if candidate.type_key == "data":
        row.notes.append("form: " + ("options" if candidate.payload.get("options") else "parts"))
    if candidate.type_key == "label":
        row.notes.append(_diagram_note(candidate.payload))
    row.notes.append(f"gate: {candidate.gate_status}")
    if row.checked.servable:
        row.graded = grade_both(candidate.type_key, candidate.payload, candidate.key)


async def _attempt(rows: list[Row], *, gate: bool, fixtures: bool) -> None:
    """Write these rows once, and record what happened to each."""
    if fixtures:
        candidates = _fixture_candidates(rows)
    else:
        candidates = await _write(rows)
        if gate and candidates:
            candidates = await _gated(candidates)
    by_slot = {c.slot: c for c in candidates}
    for row in rows:
        row.tries += 1
        row.candidate = by_slot.get(row.spec.position)
        row.checked, row.detail, row.graded = None, "", ""
        if row.candidate is not None:
            _observe(row)


def _first_try(row: Row) -> str:
    if row.candidate is None:
        return "first try: not written"
    reason = row.checked.reason if row.checked else ""
    said = f"first try: {reason or row.graded}"
    return said + (f" ({row.detail})" if row.detail else "")


async def run(rows: list[Row], *, gate: bool, fixtures: bool, topup: bool) -> None:
    """Every row, then production's ONE top-up for the slots still empty
    (§6.5 step 5, `checking.MAX_TOPUP_ROUNDS`). A slot the top-up filled
    says so, and keeps the reason its first item was refused."""
    await _attempt(rows, gate=gate, fixtures=fixtures)
    holes = [row for row in rows if not row.ok]
    if not holes or not topup or fixtures or not checking.MAX_TOPUP_ROUNDS:
        return
    for row in holes:
        row.notes = [_first_try(row)]
    await _attempt(holes, gate=gate, fixtures=fixtures)


def _excerpt(row: Row, width: int = 58) -> str:
    if row.candidate is None:
        return ""
    text = " ".join(str(row.candidate.payload.get("prompt") or "").split())
    return text if len(text) <= width else text[:width - 1] + "…"


def _yes(flag: bool) -> str:
    return "yes" if flag else "NO"


def report(rows: list[Row]) -> None:
    head = ("type", "tries", "written", "passed", "drop reason", "graded", "prompt")
    lines = [
        (row.label + ("" if row.required else " *"), str(row.tries),
         _yes(row.written), _yes(row.passed),
         (row.checked.reason or "") if row.checked else ("not written" if not row.written else ""),
         row.graded, _excerpt(row))
        for row in rows
    ]
    widths = [max(len(str(line[i])) for line in [head, *lines]) for i in range(len(head))]
    for line in [head, tuple("-" * w for w in widths), *lines]:
        print(" | ".join(str(cell).ljust(widths[i]) for i, cell in enumerate(line)).rstrip())
    print()
    for row in rows:
        said = [n for n in ([row.detail] if row.detail else []) + row.notes if n]
        if said and (not row.ok or len(said) > 1 or "gate: verified" not in said):
            print(f"  {row.label}: " + "; ".join(said))
    if any(not row.required for row in rows):
        print("\n  * extra: reported, never the reason the run fails")


def _dump(rows: list[Row], path: str) -> None:
    with open(path, "w", encoding="utf-8") as out:
        json.dump([
            {"row": row.label, "type": row.spec.type_key, "variant": row.spec.variant,
             "payload": row.candidate.payload if row.candidate else None,
             "key": row.candidate.key if row.candidate else None,
             "hints": list(row.candidate.hints) if row.candidate else [],
             "reason": row.checked.reason if row.checked else None,
             "detail": row.detail, "graded": row.graded, "notes": row.notes}
            for row in rows], out, indent=2)
    print(f"\n  wrote {path}")


def _preflight(fixtures: bool) -> str | None:
    """Why the run cannot start, or None."""
    import os

    host = (urlparse(os.environ.get("SUPABASE_URL", "")).hostname or "").lower()
    local = host in ("localhost", "127.0.0.1", "::1")
    print(f"database: OFF (every db entry point is replaced); SUPABASE_URL is "
          f"{'a local host' if local else 'NOT a local host' if host else 'unset'}")
    if fixtures:
        print("model: none (--fixtures)")
        return None
    if model_mode() != "real":
        return (f"SAPLING_MODEL_MODE is {model_mode()!r}: this asks the real "
                "writer. Unset it, or pass --fixtures.")
    print("model: writer " + model_name_for("quiz_v2_write")
          + ", concept check " + model_name_for("check_items_verify")
          + ", blind solve " + model_name_for("check_items_solve")
          + ", diagram solve " + model_name_for("quiz_check"))
    if diagram_templates.match(NEURON) is None:
        return f"{NEURON!r} no longer matches a curated template; pick another NEURON concept"
    if diagram_templates.match(DRAWN) is not None:
        return f"{DRAWN!r} now matches a curated template; pick another DRAWN concept"
    return None


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=(__doc__ or "").splitlines()[0])
    parser.add_argument("--types", default="",
                        help="comma-separated row labels to run (default: all)")
    parser.add_argument("--no-gate", action="store_true",
                        help="skip the concept check and the blind solve")
    parser.add_argument("--no-topup", dest="topup", action="store_false",
                        help="one write per slot: no second try for a refused one")
    parser.add_argument("--no-extras", dest="extras", action="store_false",
                        help="only the rows that gate the exit code")
    parser.add_argument("--fixtures", action="store_true",
                        help="no model: run the harness on the test fixtures")
    parser.add_argument("--dump", default="", help="write every item to this JSON file")
    parser.add_argument("-v", "--verbose", action="store_true",
                        help="the pipeline's own log lines")
    args = parser.parse_args(argv)

    logging.basicConfig(level=logging.INFO if args.verbose else logging.ERROR,
                        format="%(name)s: %(message)s")
    stopped = _preflight(args.fixtures)
    if stopped:
        print(stopped, file=sys.stderr)
        return 2

    rows = _rows(args.extras)
    if args.types:
        asked = {t.strip() for t in args.types.split(",") if t.strip()}
        unknown = asked - {row.label for row in rows}
        if unknown:
            print(f"unknown rows: {', '.join(sorted(unknown))}", file=sys.stderr)
            return 2
        rows = [row for row in rows if row.label in asked]

    asyncio.run(run(rows, gate=not args.no_gate, fixtures=args.fixtures,
                    topup=args.topup))
    print()
    report(rows)
    if args.dump:
        _dump(rows, args.dump)
    failed = [row.label for row in rows if row.required and not row.ok]
    print(f"\n{sum(row.ok for row in rows if row.required)} of "
          f"{sum(row.required for row in rows)} required rows have a servable, "
          "gradable item" + (f"; failing: {', '.join(failed)}" if failed else ""))
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
