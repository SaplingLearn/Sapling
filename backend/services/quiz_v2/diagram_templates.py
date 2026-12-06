"""The curated diagram templates (spec §4.16 step 1).

Twenty diagrams a person drew, keyed by concept tag. They are tried FIRST,
before anything is generated, for three reasons that all point the same way:
they are correct, they are free, and a student recognises them from their
own textbook.

**This file is the shared contract.** The backend picks a template and
stores its `id`; `frontend/src/components/quizV2/diagrams/` draws it. Both
sides read the same registry, exported by `as_json()`, so a template the
backend can pick but the frontend cannot draw is a build-time disagreement
rather than a blank diagram in a student's quiz.

What lives here is the SHAPE of the question: how many slots a diagram has,
where they sit, and what each one is for. The artwork is the frontend's and
the labels are the writer's — the same template serves "label the heart" in
a biology course and in a nursing one, with different chips.

**`tags` is how a template is found**, and the matching is deliberately
narrow: a template fires only when a concept name contains one of its tags
as a word. Loose matching would put a plant cell diagram under "cell phone
networks", and a wrong diagram is worse than a written question.
"""

from __future__ import annotations

import re
from dataclasses import dataclass

#: Spec §4.16: a diagram with fewer slots than this is not worth the screen,
#: and one with more is a memory test. Mirrors `types/label.py`.
#: "Earth's layers" has to reach the tag "earth layers"; without this it
#: normalises to "earth s layers", which no tag matches.
_POSSESSIVE = re.compile(r"['’]s")

MIN_SLOTS = 3
MAX_SLOTS = 8


@dataclass(frozen=True)
class Template:
    """One curated diagram the frontend can draw."""

    id: str
    name: str
    #: Lower-case words that must appear in the concept name for this
    #: template to be offered.
    tags: tuple[str, ...]
    #: The drop targets, in viewbox units, in the order the frontend draws
    #: them. The backend never moves these — it fills the labels.
    slots: tuple[tuple[str, float, float], ...]
    #: What each slot is for, so the writer knows what to name. Not shown to
    #: the student: these are the ANSWERS' subjects, not the chips.
    parts: tuple[str, ...] = ()
    viewbox: tuple[float, float] = (400.0, 300.0)

    @property
    def slot_count(self) -> int:
        return len(self.slots)


def _t(id_, name, tags, slots, parts, viewbox=(400.0, 300.0)) -> Template:
    return Template(id=id_, name=name, tags=tuple(tags), slots=tuple(slots),
                    parts=tuple(parts), viewbox=viewbox)


#: The twenty the spec names. Each one is a diagram a first-year student
#: meets in a real course; none of them is decorative.
TEMPLATES: tuple[Template, ...] = (
    _t("animal_cell", "Animal cell", ("animal cell", "cell structure", "organelle"),
       [("s1", 200, 60), ("s2", 320, 150), ("s3", 200, 250), ("s4", 80, 150),
        ("s5", 250, 120)],
       ("nucleus", "cell membrane", "cytoplasm", "mitochondrion", "ribosome")),
    _t("plant_cell", "Plant cell", ("plant cell", "chloroplast", "cell wall"),
       [("s1", 200, 60), ("s2", 330, 150), ("s3", 200, 250), ("s4", 70, 150),
        ("s5", 260, 200)],
       ("nucleus", "cell wall", "vacuole", "chloroplast", "cytoplasm")),
    _t("heart", "Heart", ("heart", "cardiac", "circulation"),
       [("s1", 140, 80), ("s2", 260, 80), ("s3", 140, 200), ("s4", 260, 200)],
       ("right atrium", "left atrium", "right ventricle", "left ventricle")),
    _t("neuron", "Neuron", ("neuron", "nerve cell", "synapse", "action potential"),
       [("s1", 70, 150), ("s2", 150, 150), ("s3", 260, 150), ("s4", 350, 150)],
       ("dendrite", "cell body", "axon", "axon terminal")),
    _t("mitochondrion", "Mitochondrion", ("mitochondri", "respiration", "atp"),
       [("s1", 200, 60), ("s2", 200, 150), ("s3", 320, 150), ("s4", 200, 240)],
       ("outer membrane", "cristae", "inner membrane", "matrix")),
    _t("dna", "DNA", ("dna", "double helix", "nucleotide", "base pair"),
       [("s1", 120, 70), ("s2", 280, 70), ("s3", 200, 150), ("s4", 120, 230)],
       ("sugar-phosphate backbone", "hydrogen bond", "base pair", "nucleotide")),
    _t("flower", "Flower", ("flower", "pollination", "angiosperm"),
       [("s1", 200, 50), ("s2", 120, 120), ("s3", 280, 120), ("s4", 200, 230)],
       ("stigma", "anther", "filament", "ovary")),
    _t("eye", "Eye", ("eye", "vision", "retina", "optics of the eye"),
       [("s1", 90, 150), ("s2", 160, 150), ("s3", 310, 120), ("s4", 310, 190)],
       ("cornea", "lens", "retina", "optic nerve")),
    _t("ear", "Ear", ("ear", "hearing", "cochlea"),
       [("s1", 80, 150), ("s2", 190, 150), ("s3", 280, 120), ("s4", 320, 200)],
       ("pinna", "eardrum", "ossicles", "cochlea")),
    _t("nephron", "Nephron", ("nephron", "kidney", "filtration", "urinary"),
       [("s1", 100, 90), ("s2", 190, 150), ("s3", 290, 120), ("s4", 290, 230)],
       ("glomerulus", "proximal tubule", "loop of Henle", "collecting duct")),
    _t("circuit", "Simple circuit", ("circuit", "ohm", "resistor", "current"),
       [("s1", 90, 90), ("s2", 310, 90), ("s3", 200, 240)],
       ("cell", "resistor", "switch")),
    _t("cell_membrane", "Cell membrane", ("membrane", "phospholipid", "transport"),
       [("s1", 200, 70), ("s2", 200, 150), ("s3", 110, 150), ("s4", 300, 230)],
       ("phospholipid head", "hydrophobic tail", "channel protein", "cholesterol")),
    _t("atom", "Atom", ("atom", "electron", "proton", "nucleus of an atom"),
       [("s1", 200, 150), ("s2", 200, 60), ("s3", 330, 150)],
       ("nucleus", "electron shell", "electron")),
    _t("water_cycle", "Water cycle", ("water cycle", "evaporation", "precipitation"),
       [("s1", 100, 230), ("s2", 100, 90), ("s3", 280, 70), ("s4", 320, 200)],
       ("evaporation", "condensation", "precipitation", "runoff")),
    _t("rock_cycle", "Rock cycle", ("rock cycle", "igneous", "sedimentary", "metamorphic"),
       [("s1", 200, 60), ("s2", 320, 200), ("s3", 80, 200)],
       ("igneous", "sedimentary", "metamorphic")),
    _t("plate_boundary", "Plate boundary", ("plate", "tectonic", "subduction", "fault"),
       [("s1", 110, 120), ("s2", 290, 120), ("s3", 200, 230)],
       ("oceanic plate", "continental plate", "subduction zone")),
    _t("supply_demand", "Supply and demand", ("supply", "demand", "equilibrium price"),
       [("s1", 120, 80), ("s2", 120, 220), ("s3", 220, 150)],
       ("supply curve", "demand curve", "equilibrium")),
    _t("free_body", "Free-body diagram", ("free-body", "forces", "newton", "friction"),
       [("s1", 200, 60), ("s2", 200, 250), ("s3", 90, 150), ("s4", 310, 150)],
       ("normal force", "weight", "friction", "applied force")),
    _t("right_triangle", "Right triangle", ("triangle", "trigonometry", "pythagorean", "pythagoras"),
       [("s1", 200, 240), ("s2", 100, 150), ("s3", 300, 150)],
       ("adjacent", "opposite", "hypotenuse")),
    _t("earth_layers", "Earth's layers", ("earth layers", "layers of the earth", "mantle", "crust", "inner core"),
       [("s1", 200, 50), ("s2", 200, 110), ("s3", 200, 170), ("s4", 200, 230)],
       ("crust", "mantle", "outer core", "inner core")),
)

BY_ID: dict[str, Template] = {t.id: t for t in TEMPLATES}


def _words(text: str) -> str:
    """Lower-case, possessives dropped, punctuation to spaces, padded.

    The padding is what makes the membership test below a WORD test: a tag
    is looked for as " tag ", so "ear" cannot match inside "earth". That
    detail is the whole safety property — an earlier version also allowed a
    prefix match and put the EAR diagram under "Earth's layers".

    Possessives go first so "Earth's layers" reads as "earth layers" rather
    than "earth s layers", which no tag would match.
    """
    cleaned = _POSSESSIVE.sub("", text.lower())
    return " " + re.sub(r"[^a-z0-9]+", " ", cleaned).strip() + " "


def match(concept_name: str) -> Template | None:
    """The template for this concept, or None.

    Narrow on purpose: a tag has to appear as a run of whole words. Loose
    matching would put a plant-cell diagram under "cell phone networks", and
    a wrong diagram is worse than a written question — a student cannot
    argue with a picture.

    The FIRST match in registry order wins, so the order above is a
    priority: `animal_cell` before `cell_membrane` means "cell structure"
    gets the cell, not the membrane.
    """
    haystack = _words(concept_name)
    for template in TEMPLATES:
        for tag in template.tags:
            # ` tag `, never a prefix or a substring: "ear" must not match
            # inside "earth", and a plant-cell diagram must not reach "cell
            # phone networks".
            if f" {tag} " in haystack:
                return template
    return None


def as_json() -> list[dict]:
    """The registry, for the frontend.

    Written to `frontend/src/lib/quizV2/diagramTemplates.json` by
    `scripts/export_diagram_templates.py`, so both sides read one list and a
    template the backend can pick but the frontend cannot draw is a
    build-time disagreement rather than a blank diagram in a quiz.
    """
    return [
        {
            "id": t.id,
            "name": t.name,
            "viewbox": list(t.viewbox),
            "slots": [{"id": sid, "x": x, "y": y} for sid, x, y in t.slots],
            "parts": list(t.parts),
        }
        for t in TEMPLATES
    ]


__all__ = [
    "BY_ID",
    "MAX_SLOTS",
    "MIN_SLOTS",
    "TEMPLATES",
    "Template",
    "as_json",
    "match",
]
