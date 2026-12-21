"""Showcase check items: Recursion (db/showcase_loop_items.py puts the bank together)."""

from __future__ import annotations

from db.showcase_loop._build import _free, _mc, _teach
from learning.checks import CheckItemDraft

_REC = "Recursion"

DRAFTS: tuple[CheckItemDraft, ...] = (
    _free(
        _REC,
        1,
        "What is the base case of a recursive function?",
        "The base case is the input, or inputs, for which the function returns an "
        "answer directly instead of making another recursive call; it is what makes "
        "the chain of calls stop.",
        "An input the function answers directly without calling itself",
        [
            "Describes an input the function answers without another recursive call.",
            "Explains that it is what stops the recursion.",
        ],
        [
            (
                "base_case_is_first_call",
                "Thinks the base case is the first call the program makes.",
            ),
            ("base_case_always_zero", "Thinks the base case must always be the input 0."),
        ],
    ),
    _free(
        _REC,
        2,
        "Given def f(n): return 1 if n == 0 else 2 * f(n - 1), what does f(3) return?",
        "f(0) is the base case and returns 1. Each level above it doubles the one below: "
        "f(1) = 2, f(2) = 4, and f(3) = 2 * f(2).",
        "8",
        [
            "Starts from the base case f(0) = 1.",
            "Doubles once per level up to f(3).",
        ],
        [
            (
                "stops_one_level_early",
                "Stops unwinding one level early and returns the value for n - 1.",
            ),
            ("multiplies_by_n", "Multiplies by n at each step as factorial does, instead of by 2."),
        ],
        numeric="8",
    ),
    _free(
        _REC,
        3,
        "What happens when count_down(3) is called, and why?\n"
        "def count_down(n):\n"
        "    print(n)\n"
        "    count_down(n - 1)",
        "The function prints 3, 2, 1, 0, -1 and so on, because nothing stops it: there "
        "is no input for which it returns without calling itself again. Each call adds "
        "a frame to the call stack until the stack runs out of room.",
        "It never stops and raises RecursionError, because there is no base case",
        [
            "States that the calls never stop on their own.",
            "Names the missing base case as the cause.",
            "Says that Python raises RecursionError when the call stack runs out.",
        ],
        [
            ("stops_at_zero", "Thinks the countdown stops by itself when n reaches 0."),
            (
                "loops_without_error",
                "Thinks it runs forever without any error, like an infinite while loop.",
            ),
        ],
    ),
    _teach(
        _REC,
        1,
        "Explain to a classmate who missed the lecture the two parts every recursive "
        "function needs.",
        "A recursive function needs a base case, an input it answers directly so the "
        "calls stop, and a recursive step that calls the function on a smaller input "
        "that moves toward the base case. In factorial, factorial(0) = 1 is the base "
        "case and n * factorial(n - 1) is the recursive step.",
        "A base case that stops, and a recursive step on a smaller input",
        [
            "Names a base case that is answered without recursing.",
            "Names a recursive step that calls the function on a smaller input.",
        ],
        [
            (
                "no_base_case_needed",
                "Thinks the recursion stops on its own once the input is small.",
            ),
            (
                "same_size_call",
                "Thinks the recursive call may use the same input, as long as there is a base case.",
            ),
        ],
    ),
    _teach(
        _REC,
        2,
        "Explain to a classmate who missed the lecture what the call stack holds while "
        "factorial(3) is running, and in what order the calls finish.",
        "Each call gets its own frame on the call stack with its own n. factorial(3) "
        "waits on factorial(2), which waits on factorial(1), which waits on "
        "factorial(0). factorial(0) returns 1 first, then its frame is removed, and the "
        "others finish in reverse order of calling, factorial(3) last with 6.",
        "One frame per call, each with its own n; the deepest call, factorial(0), finishes first",
        [
            "States that each call has its own frame with its own copy of n.",
            "States that the calls finish in reverse order, the deepest first.",
        ],
        [
            (
                "first_call_finishes_first",
                "Thinks the outermost call finishes first because it started first.",
            ),
            ("shared_variables", "Thinks all the calls share one copy of n."),
        ],
    ),
    _teach(
        _REC,
        3,
        "Explain to a classmate who missed the lecture how to sum a list recursively, "
        "naming the base case and the recursive step.",
        "Base case: an empty list has nothing in it, so its sum is 0. Recursive step: "
        "the sum of a non-empty list is its first item plus the sum of the rest of the "
        "list, which is one item shorter, so the calls reach the empty list.",
        "The empty list sums to 0; otherwise add the first item to the sum of the rest",
        [
            "Names the empty list, with sum 0, as the base case.",
            "Describes adding the first item to the recursive sum of the rest.",
            "Notes that each call is on a shorter list.",
        ],
        [
            (
                "no_smaller_input",
                "Calls the function on the same list again instead of a shorter one.",
            ),
            (
                "single_item_base_only",
                "Uses a one-item list as the only base case, so an empty list fails.",
            ),
        ],
    ),
    _mc(
        _REC,
        1,
        "A recursive function has a base case, but one of its recursive calls passes an "
        "input that never gets closer to it. What happens when that call runs?",
        "A call that never moves toward the base case makes another call just like "
        "itself, so the calls keep piling up on the call stack until Python runs out of "
        "room for them.",
        "The calls repeat until RecursionError is raised",
        [
            (
                "The function returns None after one call",
                "returns_none",
                "Thinks Python notices the problem and returns None instead of recursing.",
            ),
            (
                "The base case is reached anyway after enough calls",
                "base_case_always_reached",
                "Thinks having a base case guarantees that it is reached.",
            ),
            (
                "Python turns the recursion into a loop that runs forever",
                "recursion_becomes_loop",
                "Thinks deep recursion hangs like a loop instead of failing.",
            ),
        ],
        [
            "Explains that an input that never nears the base case never stops recursing.",
            "Explains that each call adds a frame until the call stack runs out.",
        ],
    ),
    _mc(
        _REC,
        2,
        "What does g(4) return?\n"
        "def g(n):\n"
        "    if n <= 1:\n"
        "        return n\n"
        "    return g(n - 1) + g(n - 2)",
        "g(0) = 0 and g(1) = 1 are the base cases. Then g(2) = 1 + 0 = 1, "
        "g(3) = 1 + 1 = 2, and g(4) = g(3) + g(2) = 2 + 1.",
        "3",
        [
            (
                "5",
                "sequence_from_one",
                "Starts the sequence at 1, 1 instead of 0, 1, which gives the next term.",
            ),
            ("4", "returns_input", "Thinks the function hands back n unchanged."),
            (
                "2",
                "stops_one_level_early",
                "Stops one level early and returns the value for n - 1.",
            ),
        ],
        [
            "Uses the base cases g(0) = 0 and g(1) = 1.",
            "Builds g(2) and g(3) and adds them to get g(4).",
        ],
    ),
    _mc(
        _REC,
        3,
        "Which change makes this function correct for every n >= 0?\n"
        "def total(n):\n"
        "    return n + total(n - 1)",
        "The function has no base case, so total(n - 1) recurses past 0 forever. "
        "Returning 0 for n == 0 before the recursive call stops it there, and then "
        "total(n) is n + (n - 1) + ... + 0.",
        "Return 0 when n is 0, before recursing",
        [
            (
                "Return 0 when n is 0, after the recursive call",
                "base_case_after_call",
                "Puts the base case after the recursive call, where it is never reached.",
            ),
            (
                "Call total(n + 1) instead of total(n - 1)",
                "wrong_direction",
                "Moves the input away from the base case instead of toward it.",
            ),
            (
                "Wrap the return in a while loop",
                "loop_fixes_recursion",
                "Thinks a loop around the call stops the recursion.",
            ),
        ],
        [
            "Identifies the missing base case as the bug.",
            "Explains that the check must come before the recursive call to stop it.",
        ],
    ),
)
