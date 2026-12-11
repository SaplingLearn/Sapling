"""How each question TYPE actually performs (spec §13, §19.5).

Twenty-six types is a lot of types, and the honest position on day one is
that we do not know which of them teach. This is the report that answers it:
per type, how often students get it right, how often a type's items are
dropped before they are served, and how often a student reports one as
broken.

Three numbers, because each one fails differently and the other two catch
it:

- **p-value** alone cannot tell a type that is too hard from a type whose
  items are wrong. A type at 20% with a high report rate is broken; a type
  at 20% with no reports is hard, which may be exactly right.
- **drop rate** alone cannot tell a type the generator struggles to write
  from a type the checks are right to refuse. Read beside the other two it
  can: a type that drops half its items and scores normally on the half
  that survive is a writing problem, not a type problem.
- **discrimination** is the one that says whether a type MEASURES anything.
  A type every student gets right and a type every student gets wrong both
  discriminate at zero, and a type with a good p-value and no discrimination
  is a coin toss with a prompt.

Pure: hand it rows, it returns the table. The reads live in the admin
endpoint, and nothing here knows what a database is.

**Counts and enums only** (invariant 14). A type key, a number. Nothing a
student wrote reaches this module, so nothing a student wrote can reach the
admin screen through it.
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping
from dataclasses import dataclass

#: Below this many answers a type's numbers are noise. A type three students
#: have seen twice does not have a p-value; it has an anecdote, and ranking
#: types by anecdotes is how a planner learns to avoid something that was
#: never actually bad.
MIN_ANSWERS = 20

#: And below this many sessions, discrimination is not worth computing: the
#: correlation is against a student's own overall accuracy, and a handful of
#: sessions makes that comparison mostly about who happened to take them.
MIN_SESSIONS_FOR_DISCRIMINATION = 10


@dataclass(frozen=True)
class TypeStat:
    """One question type's record over the range."""

    type_key: str
    #: Items written for this type (served plus dropped at checking).
    written: int = 0
    dropped: int = 0
    served: int = 0
    answered: int = 0
    correct: int = 0
    reported: int = 0

    @property
    def p_value(self) -> float | None:
        """Share answered correctly. None below `MIN_ANSWERS`."""
        if self.answered < MIN_ANSWERS:
            return None
        return self.correct / self.answered

    @property
    def drop_rate(self) -> float | None:
        """Share of written items the checks refused."""
        if not self.written:
            return None
        return self.dropped / self.written

    @property
    def report_rate(self) -> float | None:
        """Share of SERVED items a student reported as broken.

        Of served, not of answered: a student can report a question they
        could not answer, and those are the reports that matter most.
        """
        if not self.served:
            return None
        return self.reported / self.served

    @property
    def meaningful(self) -> bool:
        return self.answered >= MIN_ANSWERS

    def as_dict(self, discrimination: float | None = None) -> dict:
        return {
            "type": self.type_key,
            "written": self.written,
            "dropped": self.dropped,
            "served": self.served,
            "answered": self.answered,
            "correct": self.correct,
            "reported": self.reported,
            "p_value": _round(self.p_value),
            "drop_rate": _round(self.drop_rate),
            "report_rate": _round(self.report_rate),
            "discrimination": _round(discrimination),
        }


def _round(value: float | None) -> float | None:
    return None if value is None else round(float(value), 4)


def tally(
    items: Iterable[Mapping],
    responses: Iterable[Mapping],
    reports: Iterable[Mapping],
    generations: Iterable[Mapping] = (),
) -> dict[str, TypeStat]:
    """The per-type table.

    `items` are `quiz_v2_items` rows (id, type), `responses` are first
    attempts with their outcome, `reports` are the report events, and
    `generations` are the sessions' `dropped_by_type` blocks.

    A response is counted once per ITEM — the student's first attempt. A
    retry is a second look at a question they have already seen, and
    counting it would make every type look easier the more a student
    struggled with it.
    """
    by_item: dict[str, str] = {}
    stats: dict[str, TypeStat] = {}

    def row(key: str) -> TypeStat:
        return stats.setdefault(key, TypeStat(type_key=key))

    def bump(key: str, **deltas: int) -> None:
        current = row(key)
        stats[key] = TypeStat(
            type_key=key,
            **{
                field: getattr(current, field) + deltas.get(field, 0)
                for field in ("written", "dropped", "served", "answered",
                              "correct", "reported")
            },
        )

    for item in items:
        key = str(item.get("type") or "")
        item_id = str(item.get("id") or "")
        if not key or not item_id:
            continue
        by_item[item_id] = key
        bump(key, served=1)

    seen: set[str] = set()
    for response in _first_attempts(responses):
        key = by_item.get(str(response.get("item_id") or ""))
        if key is None:
            continue
        seen.add(str(response.get("item_id")))
        bump(key, answered=1, correct=1 if _is_correct(response) else 0)

    for event in reports:
        key = by_item.get(str(event.get("item_id") or ""))
        if key is not None:
            bump(key, reported=1)

    # Written and dropped come from the generation rows, because a dropped
    # item was never stored: counting only what reached `quiz_v2_items`
    # would make the drop rate zero for every type, every time.
    for generation in generations:
        for key, counts in (generation or {}).items():
            if not isinstance(counts, Mapping):
                continue
            bump(str(key),
                 written=int(counts.get("written") or 0),
                 dropped=int(counts.get("dropped") or 0))
    return stats


#: The stored round is a word; the main round comes first.
_ROUND_RANK = {"main": 0, "retry": 1}


def _round_rank(value) -> int:
    """Where a response's round sorts. The column holds `main` or `retry`,
    and `int("main")` raised: the whole report was lost to it."""
    if isinstance(value, int):
        return value
    return _ROUND_RANK.get(str(value or ""), 0)


def _first_attempts(responses: Iterable[Mapping]) -> list[Mapping]:
    """One row per item: the student's FIRST attempt.

    A retry is a second look at a question they have already seen. Counting
    it would make a type look easier the more students struggled with it,
    which is precisely backwards.
    """
    best: dict[str, Mapping] = {}
    for response in sorted(
        responses,
        key=lambda r: (_round_rank(r.get("round")), int(r.get("attempt") or 0),
                       str(r.get("answered_at") or r.get("created_at") or "")),
    ):
        item_id = str(response.get("item_id") or "")
        if item_id and item_id not in best:
            best[item_id] = response
    return list(best.values())


def _is_correct(response: Mapping) -> bool:
    """Spec §5: full credit only.

    A partial credit is not a correct answer, and a p-value that counted it
    as one would say a type is easier than the students found it.
    """
    outcome = str(response.get("outcome") or "")
    return outcome == "correct"


def discrimination(
    items: Iterable[Mapping], responses: Iterable[Mapping]
) -> dict[str, float | None]:
    """Per type, how well it separates students who did well overall.

    The point-biserial between "right on this type's items" and "accuracy
    on everything else", over students with enough sessions. Near zero means
    the type is not measuring what the rest of the quiz measures — which is
    either a bad type or a genuinely different skill, and the admin screen
    is where a person decides which.

    None when there is not enough to say, which is the common case early on
    and is reported rather than hidden: a confident-looking 0.0 from four
    students is worse than an honest blank.
    """
    by_item = {str(i.get("id") or ""): str(i.get("type") or "")
               for i in items if i.get("id")}
    per_student: dict[str, list[tuple[str, bool]]] = {}
    for response in _first_attempts(responses):
        key = by_item.get(str(response.get("item_id") or ""))
        user = str(response.get("user_id") or "")
        if key and user:
            per_student.setdefault(user, []).append((key, _is_correct(response)))

    out: dict[str, float | None] = {}
    for key in set(by_item.values()):
        pairs = []
        for answers in per_student.values():
            mine = [ok for k, ok in answers if k == key]
            rest = [ok for k, ok in answers if k != key]
            if not mine or not rest:
                continue
            pairs.append((sum(mine) / len(mine), sum(rest) / len(rest)))
        out[key] = _pearson(pairs) if len(pairs) >= MIN_SESSIONS_FOR_DISCRIMINATION else None
    return out


def _pearson(pairs: list[tuple[float, float]]) -> float | None:
    """Correlation, or None when one side does not vary.

    A type every student gets right has no variance, and a correlation
    against a constant is undefined rather than zero — reporting 0.0 there
    would read as "this type measures nothing" when the truth is "every
    student is at the ceiling".
    """
    n = len(pairs)
    if n < 2:
        return None
    mean_x = sum(x for x, _ in pairs) / n
    mean_y = sum(y for _, y in pairs) / n
    sx = sum((x - mean_x) ** 2 for x, _ in pairs)
    sy = sum((y - mean_y) ** 2 for _, y in pairs)
    if sx <= 0 or sy <= 0:
        return None
    cov = sum((x - mean_x) * (y - mean_y) for x, y in pairs)
    return cov / (sx ** 0.5 * sy ** 0.5)


def report(
    items: Iterable[Mapping],
    responses: Iterable[Mapping],
    reports: Iterable[Mapping],
    generations: Iterable[Mapping] = (),
) -> dict:
    """The §13 block: one row per type, worst p-value first.

    Sorted so the screen opens on the types that need looking at. Types
    below `MIN_ANSWERS` sort last whatever their raw accuracy, because a
    type three students have seen is not evidence of anything.
    """
    items = list(items)
    responses = list(responses)
    stats = tally(items, responses, reports, generations)
    separates = discrimination(items, responses)
    rows = [s.as_dict(separates.get(key)) for key, s in stats.items()]
    rows.sort(key=lambda r: (r["p_value"] is None, r["p_value"] or 0.0, r["type"]))
    return {
        "types": rows,
        "min_answers": MIN_ANSWERS,
        "answered": sum(s.answered for s in stats.values()),
        "reported": sum(s.reported for s in stats.values()),
    }


__all__ = [
    "MIN_ANSWERS",
    "MIN_SESSIONS_FOR_DISCRIMINATION",
    "TypeStat",
    "discrimination",
    "report",
    "tally",
]
