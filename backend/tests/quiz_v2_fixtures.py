"""One valid item per quiz v2 type, and a right and a wrong answer to it.

Shared by the type tests, the grader tests, the evidence-mapping tests and
the function-mode handlers, so "a valid `sort` item" means one thing in all of
them. A type whose fixture is missing fails
``test_every_type_has_a_fixture`` — which is the point: a new type cannot be
added without an example the rest of the suite can drive.

The content is the design simulation's BIO 201 material (cell biology), so
the fixtures read like the questions the product actually asks.
"""

from __future__ import annotations

from typing import Any

from agents.function_handlers_e2e import (
    E2E_QUIZ_V2_DIAGRAM,
    E2E_QUIZ_V2_DIAGRAM_LABELS,
)

CONCEPT = {"id": "node-meiosis", "name": "Meiosis"}
SOURCE_MATERIAL = {
    "kind": "material",
    "doc_id": "doc-1",
    "doc_title": "Lecture 7",
    "locator": "slide 5",
    "chunk_ids": ["ck-1"],
    "relevance": 0.91,
}
SOURCE_GENERAL = {"kind": "general", "relevance": 0.5}


def _base(prompt: str, **extra: Any) -> dict:
    return {
        "prompt": prompt,
        "concept": CONCEPT,
        "source": SOURCE_GENERAL,
        "explanation": "Crossing over happens in prophase I, before the homologues separate.",
        **extra,
    }


#: type key -> {payload, key, right, wrong, unanswered}
#:   right/wrong   answers that must grade correct / wrong
#:   unanswered    a body `answered()` must reject
ITEMS: dict[str, dict[str, Any]] = {
    "mc": {
        "payload": _base(
            "Which phase separates homologous chromosomes?",
            options=["Anaphase I", "Anaphase II", "Metaphase I", "Telophase II"],
        ),
        "key": {"correct": [0], "misconception": "confuses_meiosis_i_and_ii"},
        "right": {"selected": [0]},
        "wrong": {"selected": [1]},
        "unanswered": {"selected": []},
    },
    "tf": {
        "payload": _base(
            "True or false?",
            statement="Sister chromatids separate during meiosis I.",
        ),
        "key": {"value": False, "misconception": "sister_chromatids_separate_in_mi"},
        "right": {"value": False},
        "wrong": {"value": True},
        "unanswered": {"value": None},
    },
    "fill": {
        "payload": _base(
            "Complete the sentence.",
            segments=[
                "Crossing over happens during ",
                {"blank": "phase"},
                " of meiosis I, at the ",
                {"blank": "structure"},
                ".",
            ],
        ),
        "key": {
            "blanks": {
                "phase": {"accepted": ["prophase I", "prophase 1"]},
                "structure": {"accepted": ["chiasma", "chiasmata"]},
            }
        },
        "right": {"blanks": {"phase": "Prophase I", "structure": "chiasmata"}},
        "wrong": {"blanks": {"phase": "anaphase", "structure": "centromere"}},
        "unanswered": {"blanks": {"phase": "  ", "structure": ""}},
    },
    "short": {
        "payload": _base("Why does meiosis produce genetic variation?", max_words=40),
        "key": {
            "accepted": ["crossing over and independent assortment"],
            "keywords": [["crossing over", "recombination"], ["independent assortment"]],
            "model_answer": (
                "Crossing over swaps segments between homologues and independent "
                "assortment shuffles which homologue goes to which cell."
            ),
        },
        "right": {"text": "Crossing over and independent assortment"},
        "wrong": {"text": "Because the cell divides twice"},
        "unanswered": {"text": "   "},
    },
    "data": {
        "payload": _base(
            "Which treatment stalls cells before anaphase?",
            chart={
                "kind": "bar",
                "title": "Cells per stage after 6 hours",
                "description": (
                    "A bar chart. Control: 40 in metaphase, 35 in anaphase. "
                    "Drug X: 78 in metaphase, 4 in anaphase."
                ),
                "categories": ["Metaphase", "Anaphase"],
                "series": [
                    {"name": "Control", "values": [40.0, 35.0]},
                    {"name": "Drug X", "values": [78.0, 4.0]},
                ],
                "units": "cells",
            },
            options=["Drug X", "Control", "Neither"],
        ),
        "key": {"correct": 0},
        "right": {"selected": 0},
        "wrong": {"selected": 1},
        "unanswered": {},
    },
    "passage": {
        "payload": _base(
            "Answer from the passage.",
            source_label="Adapted from Lecture 7",
            sentences=[
                "Meiosis is the cell division that produces gametes in sexually "
                "reproducing organisms, and it differs from mitosis in both its "
                "outcome and its mechanism.",
                "Where mitosis makes two cells identical to the parent, meiosis "
                "makes four cells with half the chromosome number.",
                "The reduction happens in the first division, when homologous "
                "chromosomes rather than sister chromatids are pulled apart.",
                "Before that separation, the homologues pair along their length "
                "and exchange segments at structures called chiasmata.",
                "This exchange, called crossing over, is one of the two sources "
                "of the genetic variation meiosis produces.",
                "The other is independent assortment: which member of each "
                "homologous pair goes to which daughter cell is decided "
                "independently for every pair.",
                "Together these two mechanisms mean that the number of "
                "genetically distinct gametes a single organism can produce is "
                "far larger than its chromosome number alone would suggest.",
                "Errors in either division produce gametes with the wrong "
                "chromosome number, a condition called aneuploidy.",
            ],
            paragraph_starts=[0, 3, 7],
            parts=[
                {
                    "kind": "choice",
                    "prompt": "What is reduced in the first division?",
                    "options": ["Chromosome number", "Cell size", "Chromatid number"],
                },
                {
                    "kind": "evidence",
                    "prompt": "Which sentence says where crossing over happens?",
                },
            ],
        ),
        "key": {"parts": [{"correct": 0}, {"sentence": 3, "also_accept": [4]}]},
        "right": {"parts": {0: 0, 1: 3}},
        "wrong": {"parts": {0: 1, 1: 7}},
        "unanswered": {"parts": {}},
    },
    "design": {
        "payload": _base(
            "A lab tests whether Drug X blocks anaphase. Name the roles.",
            roles=[
                {
                    "key": "iv",
                    "prompt": "Independent variable",
                    "options": ["Presence of Drug X", "Number of cells in anaphase",
                                "Incubation temperature"],
                },
                {
                    "key": "dv",
                    "prompt": "Dependent variable",
                    "options": ["Presence of Drug X", "Number of cells in anaphase",
                                "Incubation temperature"],
                },
                {
                    "key": "control",
                    "prompt": "Control",
                    "options": ["Cells with no Drug X", "Cells with twice the Drug X",
                                "No cells at all"],
                },
            ],
        ),
        "key": {"roles": {"iv": 0, "dv": 1, "control": 0}},
        "right": {"roles": {"iv": 0, "dv": 1, "control": 0}},
        "wrong": {"roles": {"iv": 1, "dv": 0, "control": 2}},
        "unanswered": {"roles": {}},
    },
    "scenario": {
        "payload": _base(
            "What would you expect in the gametes, and why?",
            stem=(
                "A plant cell enters meiosis with a mutation that prevents the "
                "homologues from pairing in prophase I."
            ),
        ),
        "key": {
            "model_answer": (
                "Without pairing there is no crossing over and the homologues "
                "segregate at random, so gametes get the wrong chromosome number."
            ),
            "rubric": [
                {"id": "c1", "criterion": "Names the loss of crossing over", "weight": 0.5},
                {"id": "c2", "criterion": "Predicts aneuploid gametes", "weight": 0.5},
            ],
            "keywords": ["crossing over", "aneuploid"],
        },
        "right": {
            "text": "No crossing over happens, so the homologues segregate at "
                    "random and the gametes end up aneuploid."
        },
        "wrong": {"text": "The cell would simply divide faster than usual here."},
        "unanswered": {"text": "no idea"},
    },
    "why": {
        "payload": _base(
            "Does meiosis I or meiosis II reduce the chromosome number, and why?",
            options=["Meiosis I", "Meiosis II"],
            reasons=[
                "Homologous pairs are separated",
                "Sister chromatids are separated",
                "The cell divides twice",
            ],
        ),
        "key": {"correct": 0, "reason": 0},
        "right": {"answer": 0, "reason": 0},
        "wrong": {"answer": 1, "reason": 1},
        "unanswered": {"answer": 0, "reason": None},
    },
    "case": {
        "payload": _base(
            "Work through the case.",
            stem=(
                "A karyotype from a patient shows three copies of chromosome 21 "
                "in every cell examined."
            ),
            parts=[
                {
                    "prompt": "Which division most likely failed?",
                    "options": ["Meiosis I", "Mitosis after fertilisation", "Neither"],
                },
                {"prompt": "What is this condition called?", "written": True},
            ],
        ),
        "key": {
            "parts": [
                {"correct": 0},
                {"model_answer": "Trisomy 21", "keywords": [["trisomy", "down"]]},
            ]
        },
        "right": {"parts": {0: 0, 1: "Trisomy 21"}},
        "wrong": {"parts": {0: 2, 1: "A normal karyotype"}},
        "unanswered": {"parts": {}},
    },
    "explain": {
        "payload": _base("Explain why meiosis halves the chromosome number."),
        "key": {
            "model_answer": (
                "The first division separates homologous pairs rather than sister "
                "chromatids, so each daughter cell gets one of each pair."
            ),
            "rubric": [
                {"id": "c1", "criterion": "Names the first division", "weight": 0.5},
                {"id": "c2", "criterion": "Says homologues, not chromatids", "weight": 0.5},
            ],
        },
        "right": {
            "text": "Meiosis I separates the homologous pairs, so each cell gets "
                    "one chromosome from each pair instead of both."
        },
        "wrong": {"text": "Because it happens twice."},
        "unanswered": {"text": "ok"},
    },
    "connect": {
        "payload": _base(
            "Match each stage to what happens in it.",
            left=["Prophase I", "Metaphase I", "Anaphase I", "Telophase II"],
            right=[
                "Nuclei re-form around four haploid sets",
                "Homologues line up at the equator",
                "Crossing over at chiasmata",
                "Homologues are pulled to opposite poles",
            ],
        ),
        "key": {"pairs": [2, 1, 3, 0]},
        "right": {"pairs": {0: 2, 1: 1, 2: 3, 3: 0}},
        "wrong": {"pairs": {0: 0, 1: 3, 2: 1, 3: 2}},
        "unanswered": {"pairs": {}},
    },
    "compare": {
        "payload": _base(
            "Fill in the grid.",
            columns=["Mitosis", "Meiosis"],
            rows=["Divisions", "Daughter cells", "Crossing over"],
            cell_options=["One", "Two", "Four", "Yes", "No"],
        ),
        "key": {"cells": [[0, 1], [1, 2], [4, 3]]},
        "right": {"cells": [[0, 1], [1, 2], [4, 3]]},
        "wrong": {"cells": [[1, 0], [2, 1], [3, 4]]},
        "unanswered": {"cells": []},
    },
    "flaw": {
        "payload": _base(
            "One line of this explanation is wrong. Which, and why?",
            lines=[
                "Meiosis begins with one diploid cell.",
                "In meiosis I, sister chromatids are pulled to opposite poles.",
                "In meiosis II, the chromatids separate.",
                "The result is four haploid cells.",
            ],
        ),
        "key": {
            "wrong_line": 1,
            "fix_model": "In meiosis I it is the homologous chromosomes that separate, "
                         "not the sister chromatids.",
            "fix_keywords": [["homolog", "homologous"]],
        },
        "right": {"line": 1, "fix": "Homologous chromosomes separate in meiosis I."},
        "wrong": {"line": 3, "fix": "It should say two cells."},
        "unanswered": {"line": None, "fix": ""},
    },
    "dialogue": {
        "payload": _base(
            "Talk them through it.",
            persona="A classmate who is sure sister chromatids separate in meiosis I.",
            opening="Meiosis I splits the sister chromatids, right? That's why you get "
                    "half the chromosomes.",
        ),
        "key": {
            "held_belief": "Sister chromatids separate in meiosis I",
            "model_answer": "Meiosis I separates homologous pairs; the sister chromatids "
                            "stay together until meiosis II.",
            "rubric": [
                {"id": "c1", "criterion": "Corrects the belief", "weight": 0.6},
                {"id": "c2", "criterion": "Says when chromatids do separate", "weight": 0.4},
            ],
        },
        "right": {
            "transcript": [
                {"speaker": "persona", "text": "Meiosis I splits the sister chromatids, right?"},
                {"speaker": "student",
                 "text": "No, meiosis I separates the homologous pairs. The sister "
                         "chromatids stay joined until anaphase II."},
            ]
        },
        "wrong": {
            "transcript": [
                {"speaker": "persona", "text": "Meiosis I splits the sister chromatids, right?"},
                {"speaker": "student", "text": "Yes, that sounds right to me."},
            ]
        },
        "unanswered": {"transcript": []},
    },
    "label": {
        # A DRAWN diagram, as every served `label` item has: a payload with
        # no shapes is an empty box with pins on it, and `validate_item`
        # refuses one. The fourth chip is a distractor.
        "payload": _base(
            "Label the stage.",
            diagram={"kind": "generated", "spec": E2E_QUIZ_V2_DIAGRAM},
            slots=[
                {"id": slot["id"], "x": slot["x"], "y": slot["y"]}
                for slot in E2E_QUIZ_V2_DIAGRAM["slots"]
            ],
            chips=[*E2E_QUIZ_V2_DIAGRAM_LABELS, "Nuclear envelope"],
            drawn_by="ai",
        ),
        "key": {"slots": {"s1": 0, "s2": 1, "s3": 2}},
        "right": {"slots": {"s1": 0, "s2": 1, "s3": 2}},
        "wrong": {"slots": {"s1": 2, "s2": 3, "s3": 1}},
        "unanswered": {"slots": {}},
    },
    "sequence": {
        "payload": _base(
            "Put the stages of meiosis I in order.",
            items=["Anaphase I", "Prophase I", "Telophase I", "Metaphase I"],
        ),
        "key": {"order": [1, 3, 0, 2]},
        "right": {"order": [1, 3, 0, 2]},
        "wrong": {"order": [2, 0, 3, 1]},
        "unanswered": {"order": []},
    },
    "sketch": {
        "payload": _base(
            "Sketch the DNA content of one cell through meiosis.",
            axes={
                "x_labels": ["G1", "S", "Meiosis I", "Meiosis II"],
                "y_label": "DNA per cell",
            },
            key_points_hint="It doubles once and halves twice.",
        ),
        "key": {
            "points": [
                {"x": 0.1, "y": 0.5, "tol": 0.15, "label": "G1"},
                {"x": 0.4, "y": 1.0, "tol": 0.15, "label": "after S"},
                {"x": 0.7, "y": 0.5, "tol": 0.15, "label": "after meiosis I"},
                {"x": 0.95, "y": 0.25, "tol": 0.15, "label": "after meiosis II"},
            ],
            "shape": "step",
        },
        "right": {
            "strokes": [[0.1, 0.5], [0.3, 0.75], [0.4, 1.0], [0.6, 1.0],
                        [0.7, 0.5], [0.85, 0.5], [0.95, 0.25]]
        },
        "wrong": {"strokes": [[0.0, 0.1], [0.5, 0.2], [1.0, 0.95]]},
        "unanswered": {"strokes": [[0.5, 0.5]]},
    },
    "sort": {
        "payload": _base(
            "Sort these into the division they happen in.",
            buckets=["Meiosis I only", "Meiosis II only"],
            items=[
                "Homologues pair",
                "Crossing over",
                "Sister chromatids separate",
                "Homologues separate",
                "Four haploid cells form",
            ],
        ),
        "key": {"bucket_of": [0, 0, 1, 0, 1]},
        "right": {"bucket_of": {0: 0, 1: 0, 2: 1, 3: 0, 4: 1}},
        "wrong": {"bucket_of": {0: 1, 1: 1, 2: 0, 3: 1, 4: 0}},
        "unanswered": {"bucket_of": {}},
    },
    "highlight": {
        "payload": _base(
            "Highlight the sentence that explains independent assortment.",
            sentences=[
                "Meiosis makes four haploid cells from one diploid cell.",
                "Which member of each homologous pair goes to which daughter cell "
                "is decided independently for every pair.",
                "Errors in either division produce aneuploid gametes.",
            ],
        ),
        "key": {"spans": [1]},
        "right": {"spans": [1]},
        "wrong": {"spans": [0]},
        "unanswered": {"spans": []},
    },
    "position": {
        "payload": _base(
            "Place these by how much DNA the cell holds.",
            scale={"min_label": "Least DNA", "max_label": "Most DNA"},
            markers=["After meiosis II", "After meiosis I", "After S phase"],
        ),
        "key": {"order": [0, 1, 2], "values": [0.15, 0.5, 1.0], "tol": 0.15},
        "right": {"positions": [0.15, 0.5, 1.0]},
        "wrong": {"positions": [1.0, 0.5, 0.15]},
        "unanswered": {"positions": []},
    },
    "calc": {
        "payload": _base(
            "A cell holds 6.4 pg of DNA after S phase. How much per cell after "
            "meiosis II?",
            units=["pg", "ng", "g"],
        ),
        "key": {
            "value": 1.6,
            "unit": "pg",
            "tol_rel": 0.01,
            "worked": ["6.4 pg / 2 = 3.2 pg after meiosis I",
                       "3.2 pg / 2 = 1.6 pg after meiosis II"],
        },
        "right": {"value": "1.6", "unit": "pg"},
        "wrong": {"value": "3.2", "unit": "pg"},
        "unanswered": {"value": "", "unit": "pg"},
    },
    "steps": {
        "payload": _base(
            "Work out the DNA per cell after meiosis II, starting from 6.4 pg.",
            steps=[
                {"label": "DNA per cell after meiosis I", "unit": "pg"},
                {"label": "DNA per cell after meiosis II", "unit": "pg"},
            ],
        ),
        "key": {
            "steps": [
                {"value": "3.2", "tol": 0.01, "show": "3.2 pg",
                 "why": "Meiosis I halves the chromosome number."},
                {"value": "1.6", "tol": 0.01, "show": "1.6 pg",
                 "why": "Meiosis II separates the chromatids."},
            ]
        },
        "right": {"steps": ["3.2", "1.6"]},
        "wrong": {"steps": ["6.4", "6.4"]},
        "unanswered": {"steps": ["", ""]},
    },
    "manip": {
        "payload": _base(
            "Set the spindle checkpoint so the cell arrests in metaphase I.",
            control={
                "kind": "slider",
                "label": "Spindle checkpoint",
                "stops": ["Off", "Partly active", "Fully active"],
            },
            render="cells",
        ),
        "key": {"stop": 2, "outcome": "Cells pile up in metaphase I and never separate."},
        "right": {"stop": 2},
        "wrong": {"stop": 0},
        "unanswered": {"stop": None},
    },
    "predict": {
        "payload": _base(
            "Predict what happens if the homologues fail to separate in anaphase I.",
            options=[
                "Two gametes get an extra chromosome and two get none",
                "All four gametes are normal",
                "The cell stops dividing",
            ],
            reveal="cells",
        ),
        "key": {
            "correct": 0,
            "reveal_text": "Both homologues go to one pole: two gametes are n+1 "
                           "and two are n-1.",
        },
        "right": {"selected": 0},
        "wrong": {"selected": 1},
        "unanswered": {"selected": None},
    },
    "build": {
        "payload": _base(
            "Build the definition of independent assortment.",
            blocks=[
                "Which member of each homologous pair",
                "goes to which daughter cell",
                "is decided independently for every pair.",
                "is decided by the order of crossing over.",
                "Which sister chromatid",
            ],
        ),
        "key": {"sequence": [0, 1, 2]},
        "right": {"sequence": [0, 1, 2]},
        "wrong": {"sequence": [4, 1, 3]},
        "unanswered": {"sequence": []},
    },
}


#: variant id -> the same five things, plus the `type` it is a form of.
#:
#: Only the variants that are WRITTEN differently (spec §4): a payload flag
#: the planner asks for on purpose (`catalog.VARIANT_FLAGS`). The plain forms
#: (`mc.single`, `sequence.time`, both `fill` ones) are the fixtures above.
#: A separate table, because every table-driven test iterates `ITEMS` as
#: "one per type" and a twenty-seventh key would be a type that is not one.
#:
#: `sequence.rank` keeps the plain fixture's right and wrong ORDERS, so a
#: journey that drags the same way answers both forms.
VARIANT_ITEMS: dict[str, dict[str, Any]] = {
    "mc.multi": {
        "type": "mc",
        "payload": _base(
            "Which of these happen during meiosis I? Select all that apply.",
            options=[
                "Homologues pair",
                "Sister chromatids separate",
                "Crossing over",
                "Four haploid cells form",
            ],
            multi=True,
        ),
        "key": {"correct": [0, 2]},
        "right": {"selected": [0, 2]},
        "wrong": {"selected": [1]},
        "unanswered": {"selected": []},
    },
    "mc.tf_calc": {
        "type": "mc",
        "payload": _base(
            "A cell holds 6.4 pg of DNA after S phase. How much does each cell "
            "hold after meiosis II?",
            options=["1.6 pg", "3.2 pg", "6.4 pg", "12.8 pg"],
            calculation=True,
        ),
        "key": {"correct": [0]},
        "right": {"selected": [0]},
        "wrong": {"selected": [1]},
        "unanswered": {"selected": []},
    },
    "tf.calc": {
        "type": "tf",
        "payload": _base(
            "True or false?",
            statement="A cell with 6.4 pg of DNA after S phase gives cells of "
                      "3.2 pg each after meiosis II.",
            calculation=True,
        ),
        "key": {"value": False},
        "right": {"value": False},
        "wrong": {"value": True},
        "unanswered": {"value": None},
    },
    "sequence.rank": {
        "type": "sequence",
        "payload": _base(
            "Rank these human cells by DNA per cell, most first.",
            items=[
                "Sperm cell",
                "Primary spermatocyte after S phase",
                "Mature red blood cell",
                "Secondary spermatocyte",
            ],
            rank=True,
        ),
        "key": {"order": [1, 3, 0, 2]},
        "right": {"order": [1, 3, 0, 2]},
        "wrong": {"order": [2, 0, 3, 1]},
        "unanswered": {"order": []},
    },
}


def item(type_key: str) -> tuple[dict, dict]:
    """The fixture's (payload, key) for one type."""
    fixture = ITEMS[type_key]
    return fixture["payload"], fixture["key"]
