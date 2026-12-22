"""Showcase check items for the CS101 demo course (the learning loop).

The rich local seed (db/seed_local_rich.py) fills the loop's check items with
the E2E placeholder constants ("[e2e-loop] Check item: type the e2e grader's
correct token…"), because the deterministic Chapter 1 journeys type the
grader's token and assert on those strings. A person demoing the tutor with
REAL models sees those placeholders as nonsense questions. This module is the
hand-written replacement: a real, correct item bank for every CS101 concept the
rich seed puts on a graph, applied by `python -m db.seed_showcase_loop` and
never by an E2E lane.

Pure data. It imports learning.checks only (no services, no SDK), so the
content can be validated by a unit test without a database
(tests/test_seed_showcase_loop.py runs every draft through the drafting path's
own repair, validation and item lint).

Shape. One draft per (concept, format, difficulty) — the bank the drafting
agent writes for a concept (CHECK_ITEM_INITIAL_PER_CONCEPT = 3 formats x 3
difficulties), so the post-test keeps its two reserves (learning.checks::
posttest_reserve_hashes: the free item at difficulty 2, then its parallel
form) and the probe still has at least PROBE_ITEMS_PER_SKILL_MIN items beside
them. Every reference ends with "Final answer: <final_answer>." (A34), every
free and teachback item names its common wrong reasons, and every mc_reason
distractor carries its own misconception key (A37). Each concept's passage is
the course-notes chunk the items cite, so the H2 rung has real text to show.
"""

from __future__ import annotations

from db.showcase_loop import (
    algorithms,
    binary_numbers,
    bitwise_operators,
    control_flow,
    pointers_and_memory,
    recursion,
    twos_complement,
    variables_and_types,
)
from db.showcase_loop._build import FREE, MC_REASON, TEACHBACK
from learning.checks import CheckItemDraft

# ── concepts and their course-notes passages ────────────────────────────────
#
# (concept name exactly as the rich seed's graph_nodes carry it, passage). The
# first three are the loop users' prerequisite chain (seed_local_rich.
# LOOP_NODES); the other five are rich-user-active's CS101 graph
# (seed_local_rich._GRAPH_NODES). Items are course assets keyed on the
# concept's normalized name, so one bank serves every CS101 student whose
# graph has the concept.

PASSAGES: dict[str, str] = {
    "Binary Numbers": (
        "A binary number writes a value in base two: each place holds a bit, 0 or 1, "
        "and each place is worth twice the place to its right, so from the right the "
        "places are worth 1, 2, 4, 8, 16 and so on. To read a binary number, add the "
        "place values of its 1 bits: 1101 is 8 + 4 + 1 = 13. To write a decimal number "
        "in binary, divide it by two repeatedly and read the remainders from the last "
        "one to the first. With n bits there are 2^n patterns, covering 0 to 2^n - 1, "
        "so a byte (8 bits) holds 0 through 255. A fixed-width number that grows past "
        "its largest value loses the carry out of its top bit and wraps around."
    ),
    "Bitwise Operators": (
        "Bitwise operators combine two numbers bit by bit, place by place. AND (&) "
        "gives 1 only where both bits are 1; OR (|) gives 1 where at least one bit is "
        "1; XOR (^) gives 1 where the two bits differ; NOT (~) flips every bit. Shifts "
        "move every bit at once: x << k moves the bits k places left, multiplying a "
        "non-negative value by 2^k, and x >> k moves them k places right, dividing by "
        "2^k and dropping the bits that fall off the end. A mask is a number chosen "
        "to pick out bits: x & 1 is 1 exactly when x is odd, OR with a mask sets the "
        "mask's bits, and AND with a mask keeps only the mask's bits."
    ),
    "Two's Complement": (
        "Two's complement is how computers store signed integers. In an n-bit number "
        "the leftmost bit carries a negative weight, -2^(n-1), and every other bit its "
        "usual positive weight, so a 1 in the leftmost bit means the value is below "
        "zero. To negate a number, invert every bit and then add one: in 8 bits, 6 is "
        "00000110 and -6 is 11111010. An n-bit two's complement integer ranges from "
        "-2^(n-1) to 2^(n-1) - 1, so 8 bits hold -128 through 127, and a sum past 127 "
        "wraps around to the negative end. Zero has a single pattern, and ordinary "
        "binary addition gives the right signed result, which is why hardware uses it "
        "instead of a separate sign bit."
    ),
    "Variables and Types": (
        "A variable is a name bound to a value: the assignment x = 5 stores 5 under the "
        "name x, and a later assignment replaces it. Assignment happens once, when the "
        "line runs; it is not an equation that stays true. Every value has a type that "
        "decides which operations make sense: int for whole numbers, float for numbers "
        "with a fractional part, str for text and bool for True and False. In Python "
        "7 / 2 is 3.5, a float, while 7 // 2 is 3, the floor of the quotient. The + "
        "operator adds numbers but joins strings, so '3' + '4' is '34'. input() always "
        "returns a str, and conversions are explicit: int('42') is the number 42, and "
        "int(3.9) is 3 because int() drops the fractional part. Floats are stored in "
        "binary, so most decimal fractions are approximations: 0.1 + 0.2 is "
        "0.30000000000000004, and floats are compared with a tolerance such as "
        "math.isclose rather than with ==."
    ),
    "Control Flow": (
        "Control flow is the order in which statements run. An if/elif/else chain tests "
        "its conditions from top to bottom and runs only the first branch whose "
        "condition is true; the else branch runs only when none was. A while loop "
        "repeats its body as long as its condition stays true, so something in the body "
        "must eventually make the condition false. A for loop runs its body once per "
        "item: for i in range(a, b) gives i the values a, a + 1, ..., b - 1, and "
        "range(n) starts at 0, so it runs n times. Inside a loop, break leaves the loop "
        "at once and continue skips the rest of the body and moves on to the next "
        "iteration."
    ),
    "Recursion": (
        "A recursive function solves a problem by calling itself on a smaller version "
        "of the same problem. Every recursive function needs a base case, an input it "
        "answers directly without calling itself, and every recursive call must move "
        "closer to that base case; otherwise the calls never stop, and Python raises "
        "RecursionError when the call stack runs out of room. Each call gets its own "
        "frame on the call stack holding its own local variables, and the frames are "
        "removed in reverse order as the calls return, the deepest call first. "
        "factorial(n) = n * factorial(n - 1) with factorial(0) = 1 is the classic "
        "example; a list can be summed the same way, with the empty list as the base "
        "case."
    ),
    "Pointers and Memory": (
        "A program's data lives in memory, and every value has an address. A pointer "
        "(in C) or a reference (in Python) holds the address of a value rather than the "
        "value itself. In C, &x gives the address of x, and *p reads or writes the value "
        "at the address p holds; dereferencing a pointer that holds no valid address, "
        "such as NULL, is undefined behaviour and usually crashes the program. In Python "
        "every variable is a reference: after b = a both names refer to the same "
        "object, so changing a mutable object such as a list through b is visible "
        "through a, while rebinding b to a new object leaves a alone. Memory a program "
        "allocated and can no longer reach, but never released, is a leak: in C every "
        "malloc() needs a matching free(), while Python's garbage collector reclaims "
        "objects that nothing references."
    ),
    "Algorithms": (
        "An algorithm is a finite sequence of precise steps that solves a problem. "
        "Algorithms are compared by how their running time grows with the input size "
        "n, written in Big-O notation, which ignores constant factors. Linear search "
        "checks the items one by one and takes O(n) steps in the worst case. Binary "
        "search works only on a sorted list: it compares the target with the middle "
        "item and discards the half that cannot hold it, so it takes O(log n) steps, "
        "about 20 comparisons for a million items. Simple sorts such as selection sort "
        "take O(n^2) steps, so doubling the input quadruples the time, while merge sort "
        "takes O(n log n). Sorting once pays off when the same list is searched many "
        "times."
    ),
}

#: The concepts in bank order (the dict's order).
CONCEPTS: tuple[str, ...] = tuple(PASSAGES)


def passage_text(concept: str) -> str:
    """The course-notes chunk a concept's items cite: '<concept>. <passage>',
    the shape the rich seed's loop document uses."""
    return f"{concept}. {PASSAGES[concept]}"


# ── the bank ────────────────────────────────────────────────────────────────
#
# One module per concept under db/showcase_loop/, nine drafts each, put
# together here in bank order (the order of PASSAGES).

DRAFTS: tuple[CheckItemDraft, ...] = (
    *binary_numbers.DRAFTS,
    *bitwise_operators.DRAFTS,
    *twos_complement.DRAFTS,
    *variables_and_types.DRAFTS,
    *control_flow.DRAFTS,
    *recursion.DRAFTS,
    *pointers_and_memory.DRAFTS,
    *algorithms.DRAFTS,
)

__all__ = ["CONCEPTS", "DRAFTS", "FREE", "MC_REASON", "PASSAGES", "TEACHBACK", "passage_text"]
