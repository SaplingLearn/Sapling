"""Graders for the structured types (spec §4.12, §4.17-§4.21, §4.26).

These are the types where the answer is a shape rather than a pick: an order,
a grouping, a matching, a set of spans, a drawn line. They are all
deterministic, and they all carry partial credit, because a nearly-right
shape is a different kind of not-knowing from a wrong one.

The partial-credit rules are not interchangeable, and each is chosen for what
it measures:

``sequence``  Kendall — the share of PAIRS in the right relative order, so
              swapping two adjacent stages of ten costs one pair out of 45
              rather than half the answer.
``sort``      per item, because each item is its own decision.
``connect``   per pair, same reason.
``label``     per slot, same reason.
``highlight`` F1 — precision AND recall, because selecting everything would
              score perfectly on recall alone.
``position``  order first, then tolerance, because knowing the order IS the
              skill and the exact values are the stricter check.
``sketch``    per key point, so a curve that gets the start and the plateau
              and misses the knee still scores.
``build``     exact: a definition with the right words in the wrong order is
              a different claim.
``compare``   per cell; the free-text cells are left for the AI adapter.
"""

from __future__ import annotations

from services.quiz_v2.grading.result import Grade, PartMark, from_parts, graded
from services.quiz_v2.parse import text_matches

MC_REASONED = "mc_reasoned"


def _kendall_credit(given: list[int], expected: list[int]) -> float:
    """1 - (discordant pairs / total pairs) over the expected order.

    Reads the student's answer as "where did you put each item", so an answer
    that is a permutation of the right length is always scorable. A shorter or
    malformed answer scores 0 rather than raising: a grader is not the place
    to refuse an answer the type model already accepted.
    """
    size = len(expected)
    if size < 2 or len(given) != size or sorted(given) != sorted(expected):
        return 0.0
    rank = {item: i for i, item in enumerate(given)}
    total = size * (size - 1) // 2
    discordant = 0
    for i in range(size):
        for j in range(i + 1, size):
            if rank[expected[i]] > rank[expected[j]]:
                discordant += 1
    return 1.0 - discordant / total


def grade_sequence(payload, key, answer) -> Grade:
    credit = _kendall_credit(answer.order, key.order)
    expected = " → ".join(payload.items[i] for i in key.order)
    return graded(
        credit,
        parts=[PartMark("Order", credit >= 1.0, credit, expected=expected,
                        channel=MC_REASONED)],
        feedback="" if credit >= 1.0 else _sequence_note(credit),
        misconception=None if credit >= 1.0 else key.misconception,
    )


def _sequence_note(credit: float) -> str:
    if credit >= 0.8:
        return "Nearly — a couple of these are the wrong way round."
    if credit > 0:
        return "Some of these are in the right order; most are not."
    return "That order is back to front."


def grade_sort(payload, key, answer) -> Grade:
    parts = []
    for i, item in enumerate(payload.items):
        expected = key.bucket_of[i]
        placed = answer.bucket_of.get(i)
        right = placed == expected
        parts.append(PartMark(
            item, right, 1.0 if right else 0.0,
            expected=payload.buckets[expected], channel=MC_REASONED,
        ))
    return from_parts(parts, misconception=_tag_if_missed(parts, key))


def grade_connect(payload, key, answer) -> Grade:
    parts = []
    for i, left in enumerate(payload.left):
        expected = key.pairs[i]
        matched = answer.pairs.get(i)
        right = matched == expected
        parts.append(PartMark(
            left, right, 1.0 if right else 0.0,
            expected=payload.right[expected], channel=MC_REASONED,
        ))
    return from_parts(parts, misconception=_tag_if_missed(parts, key))


def grade_label(payload, key, answer) -> Grade:
    parts = []
    for slot in payload.slots:
        expected = key.slots[slot.id]
        placed = answer.slots.get(slot.id)
        right = placed == expected
        parts.append(PartMark(
            slot.id, right, 1.0 if right else 0.0,
            expected=payload.chips[expected], channel=MC_REASONED,
        ))
    return from_parts(parts, misconception=_tag_if_missed(parts, key))


def grade_build(payload, key, answer) -> Grade:
    """Exact sequence, no partial credit (spec §4.26): "A causes B" and "B
    causes A" are built from the same blocks and are not the same claim."""
    right = list(answer.sequence) == list(key.sequence)
    expected = " ".join(payload.blocks[i] for i in key.sequence)
    return graded(
        1.0 if right else 0.0,
        parts=[PartMark("Statement", right, 1.0 if right else 0.0,
                        expected=expected, channel=MC_REASONED)],
        feedback="" if right else "The pieces are right but the order changes what it says.",
        misconception=None if right else key.misconception,
    )


def grade_highlight(payload, key, answer) -> Grade:
    """F1 over the selected spans (spec §4.20).

    Precision and recall together: recall alone would give full marks for
    selecting the whole text, and precision alone for selecting one right
    sentence out of four.
    """
    chosen = set(answer.spans)
    expected = set(key.spans)
    hits = len(chosen & expected)
    if not chosen or not hits:
        credit = 0.0
    else:
        precision = hits / len(chosen)
        recall = hits / len(expected)
        credit = 2 * precision * recall / (precision + recall)
    units = payload.units
    return graded(
        credit,
        parts=[PartMark(
            "Selection", credit >= 1.0, credit,
            expected=" / ".join(units[i] for i in sorted(expected)),
            note=_highlight_note(len(chosen), hits, len(expected)),
            channel=MC_REASONED,
        )],
        misconception=None if credit >= 1.0 else key.misconception,
    )


def _highlight_note(chosen: int, hits: int, expected: int) -> str | None:
    if hits == expected and chosen == expected:
        return None
    if chosen > expected:
        return "You caught it, but took in more than you needed."
    if hits:
        return f"You found {hits} of the {expected} that answer it."
    return None


def grade_position(payload, key, answer) -> Grade:
    """Order first, then tolerance (spec §4.21).

    Getting the ORDER right is the skill and scores full marks. When the key
    also states values, being within tolerance of them is the stricter check
    and is reported, not required. First marker right alone is partial:
    knowing what sits at one end is real, partial knowledge.
    """
    positions = answer.positions
    if len(positions) != len(payload.markers):
        return graded(0.0, misconception=key.misconception)

    placed_order = [i for i, _ in sorted(enumerate(positions), key=lambda p: p[1])]
    if placed_order == list(key.order):
        credit, note = 1.0, None
        if key.values:
            off = [
                payload.markers[i]
                for n, i in enumerate(key.order)
                if abs(positions[i] - key.values[n]) > key.tol
            ]
            if off:
                note = "The order is right; " + ", ".join(off) + " sits a little off."
    elif placed_order and key.order and placed_order[0] == key.order[0]:
        credit, note = 0.5, "You have the first one right."
    else:
        credit, note = 0.0, None
    expected = " → ".join(payload.markers[i] for i in key.order)
    return graded(
        credit,
        parts=[PartMark("Order", credit >= 1.0, credit, expected=expected, note=note,
                        channel=MC_REASONED)],
        misconception=None if credit >= 1.0 else key.misconception,
    )


def grade_sketch(payload, key, answer) -> Grade:
    """Resample the polyline and check each key point (spec §4.18).

    Graded here and never sent to a model: a drawing is a list of numbers, and
    arithmetic is both faster and more reliable than asking.
    """
    # §13 A135: the shape stated instead of drawn. Drawing needs a pointer,
    # so for a keyboard student this is the whole answer — and it is the
    # same claim the curve makes, since §4.18's key names a shape and the
    # drawing is only evidence of which one. All of the marks or none,
    # because a named shape says nothing about individual points.
    if answer.shape and not answer.strokes:
        right = answer.shape == key.shape
        return from_parts(
            [PartMark(point.label or f"x={point.x:.2f}", right, 1.0 if right else 0.0,
                      expected=key.shape, channel=MC_REASONED)
             for point in key.points],
            misconception=None if right else key.misconception,
        )

    parts = []
    for point in key.points:
        y = _y_at(answer.strokes, point.x)
        hit = y is not None and abs(y - point.y) <= point.tol
        parts.append(PartMark(
            point.label or f"x={point.x:.2f}", hit, 1.0 if hit else 0.0,
            expected=f"{point.y:.2f}", channel=MC_REASONED,
        ))
    return from_parts(parts, misconception=_tag_if_missed(parts, key))


def _y_at(strokes: list[list[float]], x: float) -> float | None:
    """The drawn y at x, linearly interpolated between the two nearest points.

    None when the student's line does not reach x at all: a curve drawn over
    half the axis has not answered about the other half, and interpolating
    off the end would invent an answer for them.
    """
    points = sorted(
        ((p[0], p[1]) for p in strokes if len(p) >= 2),
        key=lambda p: p[0],
    )
    if len(points) < 2 or x < points[0][0] or x > points[-1][0]:
        return None
    for (x0, y0), (x1, y1) in zip(points, points[1:], strict=False):
        if x0 <= x <= x1:
            if x1 == x0:
                return y1
            return y0 + (y1 - y0) * (x - x0) / (x1 - x0)
    return None


def grade_compare(payload, key, answer) -> Grade:
    """Per cell (spec §4.13). Option cells are decided here; a free-text cell
    that no accepted phrasing matches is marked pending for the AI adapter."""
    parts = []
    for r, (row_label, expected_row) in enumerate(
        zip(payload.rows, key.cells, strict=True)
    ):
        for c, expected in enumerate(expected_row):
            given = _cell(answer.cells, r, c)
            label = f"{row_label} / {payload.columns[c]}"
            if payload.cell_options:
                right = given == expected
                parts.append(PartMark(
                    label, right, 1.0 if right else 0.0,
                    expected=payload.cell_options[int(expected)], channel=MC_REASONED,
                ))
                continue
            accepted = [str(expected), *key.accepted.get(f"{r},{c}", [])]
            if isinstance(given, str) and text_matches(given, accepted):
                parts.append(PartMark(label, True, 1.0, expected=str(expected),
                                      channel="free_response"))
            elif isinstance(given, str) and given.strip():
                # Not an exact match, and a synonym is plausible: the AI
                # adapter decides this one cell, with this one cell's text.
                parts.append(PartMark(label, None, 0.0, expected=str(expected),
                                      channel="free_response"))
            else:
                parts.append(PartMark(label, False, 0.0, expected=str(expected),
                                      channel="free_response"))
    return from_parts(parts, misconception=_tag_if_missed(parts, key))


def _cell(cells, row: int, col: int):
    if row < len(cells) and col < len(cells[row]):
        return cells[row][col]
    return None


def _tag_if_missed(parts: list[PartMark], key) -> str | None:
    """The item's misconception tag when something was missed, and nothing
    when every part was right."""
    return None if all(p.correct for p in parts) else key.misconception


GRADERS = {
    "sequence": grade_sequence,
    "sort": grade_sort,
    "connect": grade_connect,
    "label": grade_label,
    "build": grade_build,
    "highlight": grade_highlight,
    "position": grade_position,
    "sketch": grade_sketch,
    "compare": grade_compare,
}

__all__ = ["GRADERS"]
