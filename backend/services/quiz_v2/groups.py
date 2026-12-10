"""Two or three questions about one scenario (spec §4.0, from PR #846).

A lab setup worth reading is worth asking three things about: read the data,
explain the result, design the follow-up. Setting it up three times wastes a
student's attention, and asking only one thing about it wastes the setup.

The rule that makes it safe is that **every member stands alone**. A later
member that needs an earlier result STATES that result in its own prompt
("The drug-X cells stall at metaphase. Why…?"), so:

- a wrong answer on member 1 never blocks member 2 — the student is not
  punished twice for one mistake;
- nothing leaks by order — member 2 does not tell a student what member 1's
  answer was, because it says it outright, and it says it only after member
  1 has been answered.

The second rule is that a group is CHECKED as a whole and dropped in
dependency order. A member whose scenario was dropped has nothing to stand
on; a member that stands alone survives its siblings.

Pure: shapes and rules. The gating is `checking.py`'s, the writing is the
writer's; this decides where a group may go and what happens when part of
one fails.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass

#: Spec §4.0: two or three. Four questions about one setup is a case study,
#: which is what the `case` type is for.
MIN_MEMBERS = 2
MAX_MEMBERS = 3

#: Spec §4.0: at most one group per this many items. A session that is mostly
#: groups is a session about two scenarios, however many questions it has.
ITEMS_PER_GROUP = 6

#: Spec §4.0 (§16.1): the material affordances a scenario can be built from.
#: A concept whose material is all definitions has no scenario to share —
#: inventing one would make every member a `general` item wearing a citation.
GROUP_AFFORDANCES = frozenset({"experiment", "dataset", "example", "argument"})


@dataclass(frozen=True)
class Group:
    """One shared scenario and the slots that hang off it."""

    group_id: str
    stem: str
    #: The slots, in the order they are served. Position is 1-based for the
    #: student ("2 of 3"), so it is stored that way rather than converted in
    #: three different renderers.
    slots: tuple[int, ...] = ()
    #: A chart drawn on the member that needs it, never on all of them.
    chart_slot: int | None = None
    #: slot -> the slot whose result its prompt states. A member with no
    #: entry stands entirely alone.
    depends_on: dict[int, int] | None = None

    @property
    def of(self) -> int:
        return len(self.slots)

    def payload_for(self, slot: int, *, chart: dict | None = None) -> dict:
        """The `group` block on one member's payload (spec §4.0).

        The stem goes on EVERY member — the student reads it above each
        question rather than being asked to remember it — and the chart only
        on the member that needs it.
        """
        block = {
            "id": self.group_id,
            "stem": self.stem,
            "position": self.slots.index(slot) + 1,
            "of": self.of,
        }
        if chart is not None and slot == self.chart_slot:
            block["chart"] = chart
        return block


def allowed(
    *,
    affordances: frozenset[str],
    length: int,
    groups_so_far: int = 0,
) -> bool:
    """Spec §4.0: may this session open another group?

    Two conditions, and the affordance one is the load-bearing half: a
    scenario invented for a concept whose material has none is a `general`
    item wearing a citation, which is the §6.2 lie in a different shape.
    """
    if not (affordances & GROUP_AFFORDANCES):
        return False
    return groups_so_far < length // ITEMS_PER_GROUP


def size_for(length: int, remaining: int) -> int:
    """How many members this group gets, or 0 for none.

    Never more than the slots actually left: a group of three with two slots
    remaining would either overrun the session or leave a scenario with one
    question hanging off it, and a one-member group is just an item with an
    unnecessarily long prompt.
    """
    room = min(MAX_MEMBERS, remaining)
    return room if room >= MIN_MEMBERS else 0


def drop(group: Group, dropped: Sequence[int]) -> set[int]:
    """Which slots a dropped member takes with it (spec §4.0).

    A member whose scenario-mate was dropped survives UNLESS it depended on
    it: its prompt states the earlier result, so it stands on its own. Only
    the dependents fall, and they fall transitively — a chain of three loses
    all three when the first goes.
    """
    gone = set(dropped)
    changed = True
    while changed:
        changed = False
        for slot, parent in (group.depends_on or {}).items():
            if parent in gone and slot not in gone:
                gone.add(slot)
                changed = True
    return gone & set(group.slots)


def survives(group: Group, dropped: Sequence[int]) -> tuple[int, ...]:
    """The slots still served after `dropped` is applied.

    A group reduced below two members is not a group any more: its survivor
    is served as an ordinary item, and `regroup` strips the block.
    """
    gone = drop(group, dropped)
    return tuple(slot for slot in group.slots if slot not in gone)


def regroup(group: Group, dropped: Sequence[int]) -> Group | None:
    """The group as it will actually be served, or None when it is gone.

    Positions are RENUMBERED. A student shown "1 of 3" and then "3 of 3" has
    been told a question went missing, which reads as a bug and invites them
    to wonder what they missed.
    """
    kept = survives(group, dropped)
    if len(kept) < MIN_MEMBERS:
        return None
    return Group(
        group_id=group.group_id,
        stem=group.stem,
        slots=kept,
        chart_slot=group.chart_slot if group.chart_slot in kept else None,
        depends_on={
            slot: parent
            for slot, parent in (group.depends_on or {}).items()
            if slot in kept and parent in kept
        } or None,
    )


def stems_for(planned_groups) -> dict[int, str]:
    """Slot position -> the instruction that makes it a group member (§4.0).

    Not a scenario composed here: the writer is told WHICH slots share one,
    which slot sets the scene, and that each member must stand alone — and
    it writes the setup from the material. A stem invented in this module
    would be a scenario with nothing behind it.

    The "states that result" sentence is the load-bearing one. It is what
    makes a wrong answer on member 1 cost the student nothing on member 2,
    and what stops member 2 leaking member 1's answer by implication.
    """
    stems: dict[int, str] = {}
    for _node_id, positions in planned_groups or []:
        if len(positions) < MIN_MEMBERS:
            continue
        lead = positions[0]
        for n, position in enumerate(positions):
            stems[position] = (
                f"one scenario shared with slots {list(positions)}; this is "
                f"member {n + 1} of {len(positions)}. Slot {lead} sets the "
                "scene and every member repeats it above its own question. A "
                "later member that needs an earlier result STATES that result "
                "in its own prompt, so a wrong answer on one never blocks the "
                "next and nothing is given away by order."
            )
    return stems


def interleaved(group: Group, order: Sequence[int]) -> bool:
    """Spec §4.0: are this group's members consecutive in the served order?

    An ungrouped item between two members breaks the shared scenario: the
    student reads the setup, answers something unrelated, then reads the
    setup again.
    """
    positions = [i for i, slot in enumerate(order) if slot in group.slots]
    if not positions:
        return True
    return positions == list(range(positions[0], positions[0] + len(positions)))


__all__ = [
    "GROUP_AFFORDANCES",
    "ITEMS_PER_GROUP",
    "MAX_MEMBERS",
    "MIN_MEMBERS",
    "Group",
    "allowed",
    "drop",
    "interleaved",
    "regroup",
    "size_for",
    "stems_for",
    "survives",
]
