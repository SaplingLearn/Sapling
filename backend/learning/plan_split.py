"""Tutor plans: split a plan's concepts across its learn sessions, and date them.

Pure (docs/design/tutor-plans-backend.md): no DB, no clock (today is a
parameter), no LLM. Edges are (prerequisite, dependent), as for
learning/planner.py, whose goal_scope and strongly-connected-component helper
this reuses so a plan's scope and the loop's goal scope agree.

Costs per concept: PLAN_COST_NEW (no belief), PLAN_COST_STARTED (below
Proficient), PLAN_COST_PROFICIENT (belief >= BAND_DEVELOP_MAX, bkt.band's
"profic"). A session holds at most `capacity` of them and PLAN_MAX_CONCEPTS
(the service passes PLAN_SESSION_CAPACITY). The same costs sample a practice
exam's concepts up to its own capacity (`practice_sample`, the service passes
PLAN_PRACTICE_CAPACITY). Costs are internal: nothing shows them, and no
session is timed.

Sessions are contiguous runs of the learning order, so a prerequisite is never
planned after its dependent (a cycle in the edges is the one exception: it is
broken deterministically, members in course order, and logged).
"""

from __future__ import annotations

import logging
import math
from collections import defaultdict
from collections.abc import Callable, Collection, Iterable, Mapping, Sequence
from dataclasses import dataclass, field
from datetime import date, timedelta
from heapq import heapify, heappop, heappush

from learning.bkt import band, stored_score
from learning.params import (
    PLAN_MAX_CONCEPTS,
    PLAN_COST_NEW,
    PLAN_COST_PROFICIENT,
    PLAN_COST_STARTED,
    PROBE_SESSION_CAP,
)
from learning.planner import _components, goal_scope

logger = logging.getLogger(__name__)

_EPS = 1e-9


@dataclass(frozen=True)
class SplitConcept:
    node_id: str
    belief: float | None  # decayed skill; None = not started


@dataclass(frozen=True)
class SplitResult:
    sessions: list[list[str]]  # one list of node ids per LEARN session, in order
    tight: bool  # some session went over its capacity (or PLAN_MAX_CONCEPTS)
    # per session: True when it is a practice repeat of the weakest set (fewer
    # concepts than sessions); split() always fills it, one flag per session
    repeat: list[bool] = field(default_factory=list)


# ----------------------------------------------------------------- ordering


def _ranks(*orders: Iterable[str]) -> dict[str, int]:
    """node -> its first position across the given orders, concatenated."""
    rank: dict[str, int] = {}
    for order in orders:
        for node in order:
            rank.setdefault(node, len(rank))
    return rank


def _prereq_map(edges: Iterable[tuple[str, str]], nodes: Collection[str]) -> defaultdict[str, set[str]]:
    """dependent -> its direct prerequisites, both endpoints inside `nodes`;
    self-loops dropped."""
    prereqs: defaultdict[str, set[str]] = defaultdict(set)
    for prerequisite, dependent in edges:
        if prerequisite != dependent and prerequisite in nodes and dependent in nodes:
            prereqs[dependent].add(prerequisite)
    return prereqs


def _component_members(
    nodes: Collection[str], comp: Mapping[str, int], rank: Mapping[str, int]
) -> dict[int, list[str]]:
    """component id -> members in rank order; logs every real cycle."""
    members: dict[int, list[str]] = defaultdict(list)
    for node in nodes:
        members[comp[node]].append(node)
    for group in members.values():
        group.sort(key=rank.__getitem__)
        if len(group) > 1:
            logger.warning("plan_split.cycle broken in course order: %s", group)
    return dict(members)


def _learning_order(
    nodes: Collection[str], edges: Iterable[tuple[str, str]], rank: Mapping[str, int]
) -> list[str]:
    """Topological order (prerequisites first), ties by `rank`. A cycle is one
    strongly connected component: it is placed as a block once every outside
    prerequisite is placed, its members in rank order."""
    prereqs = _prereq_map(edges, nodes)
    comp = _components(sorted(nodes), prereqs)
    members = _component_members(nodes, comp, rank)
    waiting = dict.fromkeys(members, 0)
    dependents: dict[int, set[int]] = defaultdict(set)
    for dependent, prerequisites in prereqs.items():
        for prerequisite in prerequisites:
            src, dst = comp[prerequisite], comp[dependent]
            if src != dst and dst not in dependents[src]:
                dependents[src].add(dst)
                waiting[dst] += 1
    heap = [(rank[group[0]], c) for c, group in members.items() if waiting[c] == 0]
    heapify(heap)
    order: list[str] = []
    while heap:
        _, c = heappop(heap)
        order.extend(members[c])
        for nxt in dependents[c]:
            waiting[nxt] -= 1
            if waiting[nxt] == 0:
                heappush(heap, (rank[members[nxt][0]], nxt))
    return order


def scope_order(
    picked: list[str], edges: list[tuple[str, str]], course_order: list[str]
) -> tuple[list[str], list[str]]:
    """(all concepts in learning order, the added prerequisites). edges are
    (prerequisite, dependent). Transitive prerequisites of `picked` are added;
    order is topological, ties by course_order.

    The scope is planner.goal_scope over the course's nodes (course_order plus
    the picked ones): an edge endpoint outside the course never bridges into
    the plan. A picked concept missing from course_order ranks after the
    course's concepts, in picked order."""
    rank = _ranks(course_order, picked)
    scope = goal_scope(picked, edges, nodes=rank)
    order = _learning_order(scope, edges, rank)
    chosen = set(picked)
    return order, [node for node in order if node not in chosen]


# ------------------------------------------------------------------- costs


def concept_cost(belief: float | None) -> int:
    """A concept's budget in one plan session: new, started or Proficient."""
    if belief is None:
        return PLAN_COST_NEW
    if band(stored_score(belief)) == "profic":
        return PLAN_COST_PROFICIENT
    return PLAN_COST_STARTED


def practice_cost(belief: float | None) -> int:
    """A concept's cost in a practice session: it was taught earlier in the
    plan, so at most PLAN_COST_STARTED."""
    return min(concept_cost(belief), PLAN_COST_STARTED)


@dataclass(frozen=True)
class _Budget:
    """Prefix sums over the ordered concepts' costs, and the session caps."""

    prefix: tuple[int, ...]
    capacity: int
    segments: int  # learn sessions that get new material: min(concepts, sessions)

    @property
    def n(self) -> int:
        return len(self.prefix) - 1

    def fits(self, start: int, end: int) -> bool:
        return end - start <= PLAN_MAX_CONCEPTS and self.prefix[end] - self.prefix[start] <= self.capacity

    def load(self, start: int, end: int) -> float:
        """How full [start, end) makes a session: 1.0 is exactly at a cap."""
        return max((self.prefix[end] - self.prefix[start]) / self.capacity, (end - start) / PLAN_MAX_CONCEPTS)

    def room(self, start: int, k: int) -> int:
        """The most concepts session k (0-based) may take from `start` while
        leaving at least one for every later session."""
        return max(1, (self.n - start) - (self.segments - k - 1))

    def tight(self, ends: Sequence[int]) -> bool:
        return any(not self.fits(start, end) for start, end in zip((0, *ends), ends, strict=False))


# --------------------------------------------------------------- partitions

# A contiguous-split DP's hooks: allowed(k, i, j) says session k (1-based) may
# be [i, j); score(prev, k, i, j) folds that session into the best score so far.
_Allowed = Callable[[int, int, int], bool]
_Score = Callable[[float, int, int, int], float]

# Pass 3 counts a separated prerequisite pair above any sum of squared loads:
# every load is <= 1 there and there are at most 8 sessions.
_PAIR_WEIGHT = 1000.0


def _greedy_ends(budget: _Budget) -> list[int]:
    """The feasibility check only: fill in order up to the caps, at least one
    concept a session, the last taking what is left. If this overflows, no
    contiguous split fits (greedy maximal filling needs the fewest sessions)."""
    ends: list[int] = []
    start = 0
    for k in range(budget.segments - 1):
        limit = start + budget.room(start, k)
        end = start + 1
        while end < limit and budget.fits(start, end + 1):
            end += 1
        ends.append(end)
        start = end
    return [*ends, budget.n]


def _partition(budget: _Budget, allowed: _Allowed, score: _Score) -> tuple[float, list[int]]:
    """Contiguous split into budget.segments non-empty sessions minimising the
    folded score. Ties go to the split with the earlier sessions fuller (the
    candidate cut is tried from the latest back), so the result is
    deterministic."""
    n, segs = budget.n, budget.segments
    best: dict[tuple[int, int], float] = {(0, 0): 0.0}
    parent: dict[tuple[int, int], int] = {}
    for k in range(1, segs + 1):
        for j in range(k, n - (segs - k) + 1):
            for i in range(j - 1, k - 2, -1):
                prev = best.get((k - 1, i))
                if prev is None or not allowed(k, i, j):
                    continue
                value = score(prev, k, i, j)
                if (k, j) not in best or value < best[(k, j)] - _EPS:
                    best[(k, j)] = value
                    parent[(k, j)] = i
    if (segs, n) not in best:
        raise ValueError("no contiguous split satisfies the constraints")
    ends: list[int] = []
    j = n
    for k in range(segs, 0, -1):
        ends.append(j)
        j = parent[(k, j)]
    return best[(segs, n)], ends[::-1]


def _balanced_ends(budget: _Budget, tight: bool) -> list[int]:
    """The most even split: the lightest possible heaviest session (within the
    caps unless the plan is tight), then the least sum of squared loads under it."""
    limit = math.inf if tight else 1.0 + _EPS
    heaviest, _ = _partition(
        budget,
        lambda _k, i, j: budget.load(i, j) <= limit,
        lambda prev, _k, i, j: max(prev, budget.load(i, j)),
    )
    _, ends = _partition(
        budget,
        lambda _k, i, j: budget.load(i, j) <= heaviest + _EPS,
        lambda prev, _k, i, j: prev + budget.load(i, j) ** 2,
    )
    return ends


class _Pairs:
    """Prerequisite -> dependent position pairs that fit one session together
    (the two and everything between them)."""

    def __init__(self, budget: _Budget, order: Sequence[str], edges: Iterable[tuple[str, str]]):
        pos = {node: i for i, node in enumerate(order)}
        pairs: set[tuple[int, int]] = set()
        for prerequisite, dependent in edges:
            p, d = pos.get(prerequisite), pos.get(dependent)
            if p is not None and d is not None and p < d and budget.fits(p, d + 1):
                pairs.add((p, d))
        self._pairs = sorted(pairs)
        self._memo: dict[tuple[int, int], int] = {}

    def separated(self, i: int, j: int) -> int:
        """Pairs whose prerequisite is in session [i, j) and dependent after it."""
        if (i, j) not in self._memo:
            self._memo[(i, j)] = sum(1 for p, d in self._pairs if i <= p < j <= d)
        return self._memo[(i, j)]

    def total(self, ends: Sequence[int]) -> int:
        return sum(self.separated(s, e) for s, e in zip((0, *ends), ends, strict=False))


def _keep_pairs(budget: _Budget, ends: list[int], pairs: _Pairs) -> list[int]:
    """Re-cut a balanced, untight split so fewer prerequisites are parted from a
    dependent they fit with, moving no session by more than one concept and
    keeping every session within the caps. Unchanged if nothing improves."""
    separated = pairs.total(ends)
    if separated == 0:
        return ends
    sizes = [e - s for s, e in zip((0, *ends), ends, strict=False)]
    _, alt = _partition(
        budget,
        lambda k, i, j: budget.load(i, j) <= 1.0 + _EPS and abs((j - i) - sizes[k - 1]) <= 1,
        lambda prev, _k, i, j: prev + _PAIR_WEIGHT * pairs.separated(i, j) + budget.load(i, j) ** 2,
    )
    return alt if pairs.total(alt) < separated else ends


# ------------------------------------------------------------------- split


def _weakness(belief: float | None) -> float:
    """Sorts the weakest first: never started, then the lowest belief."""
    return -1.0 if belief is None else stored_score(belief)


def _practice(order: Sequence[SplitConcept], capacity: int) -> tuple[list[str], bool]:
    """One practice session: the weakest concepts (no belief first, then the
    lowest belief, ties in learning order) up to the caps, at least one, back
    in learning order. A repeat of a new concept costs PLAN_COST_STARTED: it was
    taught earlier in the plan."""
    weakest = sorted(range(len(order)), key=lambda i: (_weakness(order[i].belief), i))
    chosen: list[int] = []
    spent = 0
    for i in weakest:
        cost = practice_cost(order[i].belief)
        if chosen and (len(chosen) >= PLAN_MAX_CONCEPTS or spent + cost > capacity):
            break
        chosen.append(i)
        spent += cost
    return [order[i].node_id for i in sorted(chosen)], spent > capacity


def _ordered(concepts: Sequence[SplitConcept], edges: Iterable[tuple[str, str]]) -> list[SplitConcept]:
    """The concepts deduplicated and in learning order (ties keep the given order)."""
    by_id: dict[str, SplitConcept] = {}
    for concept in concepts:
        by_id.setdefault(concept.node_id, concept)
    rank = _ranks(by_id)
    return [by_id[node] for node in _learning_order(by_id, edges, rank)]


def split(
    concepts: list[SplitConcept], edges: list[tuple[str, str]], learn_sessions: int, capacity: int
) -> SplitResult:
    """Concepts across `learn_sessions` sessions of `capacity`.

    Sessions are contiguous runs of the learning order, as even as they can be:
    the lightest heaviest session, then the least sum of squared loads (a load
    is the larger of cost/`capacity` and count/PLAN_MAX_CONCEPTS), within the
    caps when any split fits them (greedy filling decides that; when none does,
    `tight`). A prerequisite is then kept with a dependent it fits with if that
    keeps the plan untight and moves no session by more than one concept. With
    fewer concepts than sessions the later sessions repeat the weakest concepts
    as practice (`repeat`). No concepts -> no sessions (the caller refuses an
    empty plan)."""
    if learn_sessions < 1 or capacity < 1:
        raise ValueError(f"learn_sessions and capacity must be >= 1, got {learn_sessions}, {capacity}")
    order = _ordered(concepts, edges)
    if not order:
        return SplitResult([], False, [])
    prefix = [0]
    for concept in order:
        prefix.append(prefix[-1] + concept_cost(concept.belief))
    budget = _Budget(tuple(prefix), capacity, min(len(order), learn_sessions))
    tight = budget.tight(_greedy_ends(budget))
    ends = _balanced_ends(budget, tight)
    if not tight:
        ends = _keep_pairs(budget, ends, _Pairs(budget, [c.node_id for c in order], edges))
    sessions = [[c.node_id for c in order[s:e]] for s, e in zip((0, *ends), ends, strict=False)]
    learned = len(sessions)
    if learn_sessions > learned:
        practice, over = _practice(order, capacity)
        sessions.extend(list(practice) for _ in range(learn_sessions - learned))
        tight = tight or over
    return SplitResult(sessions, tight, [i >= learned for i in range(len(sessions))])


# ------------------------------------------------------------ practice exam


def _proficient(belief: float | None) -> bool:
    return belief is not None and band(stored_score(belief)) == "profic"


def _round_robin(members: Sequence[int], group_of: Mapping[int, int], key: Callable[[int], tuple]) -> list[int]:
    """`members` taken in turns across their groups: each group's weakest
    (the groups led by their own weakest), then each group's next, and so on."""
    by_group: defaultdict[int, list[int]] = defaultdict(list)
    for i in sorted(members, key=key):
        by_group[group_of[i]].append(i)
    ranked = sorted(by_group.values(), key=lambda m: key(m[0]))
    return [m[r] for r in range(max(map(len, ranked), default=0)) for m in ranked if r < len(m)]


def _turns(concepts: Sequence[SplitConcept], groups: Sequence[Sequence[str]]) -> list[int]:
    """Positions in `concepts` in the order a practice exam takes them: every
    concept below Proficient before any Proficient one, each tier taken in
    turns across `groups` (`_round_robin`). A concept in no group is a group of
    its own; one in several belongs to the first."""
    pos = {c.node_id: i for i, c in enumerate(concepts)}
    group_of: dict[int, int] = {}
    for g, group in enumerate(groups):
        for node in group:
            if node in pos:
                group_of.setdefault(pos[node], g)
    for i in range(len(concepts)):
        group_of.setdefault(i, len(groups) + i)
    def key(i: int) -> tuple:
        return (_weakness(concepts[i].belief), i)
    weak = [i for i in range(len(concepts)) if not _proficient(concepts[i].belief)]
    strong = [i for i in range(len(concepts)) if _proficient(concepts[i].belief)]
    return _round_robin(weak, group_of, key) + _round_robin(strong, group_of, key)


def practice_sample(concepts: Sequence[SplitConcept], groups: Sequence[Sequence[str]], capacity: int) -> list[str]:
    """A practice exam's concepts, out of the plan's `concepts` (in plan
    order): the weakest first (every one below Proficient before a Proficient
    one), taken in turns across `groups` (the plan's learn sessions) so the
    exam spreads over the plan (`_turns`), until the next one
    would pass `capacity` at practice cost (`practice_cost`) or
    PROBE_SESSION_CAP concepts (the exam asks each at least once). At least
    one while there is a concept; back in plan order."""
    chosen: list[int] = []
    spent = 0
    for i in _turns(concepts, groups):
        cost = practice_cost(concepts[i].belief)
        if chosen and (len(chosen) >= PROBE_SESSION_CAP or spent + cost > capacity):
            break
        chosen.append(i)
        spent += cost
    return [concepts[i].node_id for i in sorted(chosen)]


# -------------------------------------------------------------------- days


def plan_days(count: int, today: date, target_date: date | None, chosen: list[date]) -> list[date]:
    """chosen if len(chosen) == count; else spread evenly from today to the day
    before target_date (inclusive), or every other day from today with no
    target date (or a target date too close: then consecutive days from today).

    A target due today (or already past) leaves only today, chosen days or
    not: one session, today; ValueError for more (the service answers 422,
    and makes a new plan for it one session)."""
    if count <= 0:
        return []
    if target_date is not None and target_date <= today:
        if count > 1:
            raise ValueError(f"{count} sessions do not fit before a target due {target_date}")
        return [today]
    if len(chosen) == count:
        return sorted(chosen)
    if target_date is None:
        return [today + timedelta(days=2 * i) for i in range(count)]
    window = (target_date - today).days  # days from today to the day before, inclusive
    if window < count:
        return [today + timedelta(days=i) for i in range(count)]
    if count == 1:
        return [today]
    return [today + timedelta(days=i * (window - 1) // (count - 1)) for i in range(count)]
