"""The curated diagram templates (spec §4.16 step 1).

Twenty diagrams a first-year student meets in a real course, keyed by
concept tag. A template is what a PERSON knows about such a diagram: which
concepts it belongs to, and the parts a labelled drawing of it names.

**A template holds no artwork and is never served.** The design handoff's
"vetted SVG template library" was never delivered, and a template drawn
from this file alone was an empty box with numbered pins on it. So a
concept a template names goes through the same drawing stage as any other
(`drawing.py`): the model draws the shapes, and the template supplies what
it legitimately knows, twice over.

- **To the drawer**, as guidance: these are the parts such a diagram
  labels, and about how many.
- **To the check**, as grounding: a label is fair when the course's
  material discusses it OR the curated list names it (`diagrams.check`).
  That is what lets a concept like "Neuron" be planned and drawn on a
  course with no lecture indexed yet (`profiles.material_for_concept`).

Every other safeguard on a drawn diagram still applies: the geometry
checks, the blind solve, the redraw, and the substituted type when none of
it works.

**`tags` is how a template is found**, and the matching is deliberately
narrow: a template fires only when a concept name contains one of its tags
as a word. Loose matching would put plant-cell parts under "cell phone
networks", and a wrong diagram is worse than a written question.
"""

from __future__ import annotations

import re
from dataclasses import dataclass

#: "Earth's layers" has to reach the tag "earth layers"; without this it
#: normalises to "earth s layers", which no tag matches.
_POSSESSIVE = re.compile(r"['’]s")

#: Spec §4.16: a diagram with fewer slots than this is not worth the screen,
#: and one with more is a memory test. Mirrors `types/label.py`.
MIN_SLOTS = 3
MAX_SLOTS = 8


@dataclass(frozen=True)
class Template:
    """What is known about one curated diagram: its tags and its parts."""

    id: str
    name: str
    #: Lower-case words that must appear in the concept name for this
    #: template to be offered.
    tags: tuple[str, ...]
    #: The parts a labelled diagram of this names, in a sensible reading
    #: order. Guidance for the drawer and grounding for the check; never
    #: shown to a student as they stand.
    parts: tuple[str, ...]

    @property
    def slot_count(self) -> int:
        """How many parts the diagram labels."""
        return len(self.parts)


def _t(id_, name, tags, parts) -> Template:
    return Template(id=id_, name=name, tags=tuple(tags), parts=tuple(parts))


#: The twenty the spec names. Each one is a diagram a first-year student
#: meets in a real course; none of them is decorative.
TEMPLATES: tuple[Template, ...] = (
    _t("animal_cell", "Animal cell", ("animal cell", "cell structure", "organelle"),
       ("nucleus", "cell membrane", "cytoplasm", "mitochondrion", "ribosome")),
    _t("plant_cell", "Plant cell", ("plant cell", "chloroplast", "cell wall"),
       ("nucleus", "cell wall", "vacuole", "chloroplast", "cytoplasm")),
    _t("heart", "Heart", ("heart", "cardiac", "circulation"),
       ("right atrium", "left atrium", "right ventricle", "left ventricle")),
    _t("neuron", "Neuron", ("neuron", "nerve cell", "synapse", "action potential"),
       ("dendrite", "cell body", "axon", "axon terminal")),
    _t("mitochondrion", "Mitochondrion", ("mitochondrion", "mitochondria", "respiration", "atp"),
       ("outer membrane", "cristae", "inner membrane", "matrix")),
    _t("dna", "DNA", ("dna", "double helix", "nucleotide", "base pair"),
       ("sugar-phosphate backbone", "hydrogen bond", "base pair", "nucleotide")),
    _t("flower", "Flower", ("flower", "pollination", "angiosperm"),
       ("stigma", "anther", "filament", "ovary")),
    _t("eye", "Eye", ("eye", "vision", "retina", "optics of the eye"),
       ("cornea", "lens", "retina", "optic nerve")),
    _t("ear", "Ear", ("ear", "hearing", "cochlea"),
       ("pinna", "eardrum", "ossicles", "cochlea")),
    _t("nephron", "Nephron", ("nephron", "kidney", "filtration", "urinary"),
       ("glomerulus", "proximal tubule", "loop of Henle", "collecting duct")),
    _t("circuit", "Simple circuit", ("circuit", "ohm", "resistor", "current"),
       ("cell", "resistor", "switch")),
    _t("cell_membrane", "Cell membrane", ("membrane", "phospholipid", "transport"),
       ("phospholipid head", "hydrophobic tail", "channel protein", "cholesterol")),
    _t("atom", "Atom", ("atom", "electron", "proton", "nucleus of an atom"),
       ("nucleus", "electron shell", "electron")),
    _t("water_cycle", "Water cycle", ("water cycle", "evaporation", "precipitation"),
       ("evaporation", "condensation", "precipitation", "runoff")),
    _t("rock_cycle", "Rock cycle", ("rock cycle", "igneous", "sedimentary", "metamorphic"),
       ("igneous", "sedimentary", "metamorphic")),
    _t("plate_boundary", "Plate boundary", ("plate", "tectonic", "subduction", "fault"),
       ("oceanic plate", "continental plate", "subduction zone")),
    _t("supply_demand", "Supply and demand", ("supply", "demand", "equilibrium price"),
       ("supply curve", "demand curve", "equilibrium")),
    _t("free_body", "Free-body diagram", ("free body", "forces", "newton", "friction"),
       ("normal force", "weight", "friction", "applied force")),
    _t("right_triangle", "Right triangle", ("triangle", "trigonometry", "pythagorean", "pythagoras"),
       ("adjacent", "opposite", "hypotenuse")),
    _t("earth_layers", "Earth's layers", ("earth layers", "layers of the earth", "mantle", "crust", "inner core"),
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


__all__ = [
    "BY_ID",
    "MAX_SLOTS",
    "MIN_SLOTS",
    "TEMPLATES",
    "Template",
    "match",
]
