"""Showcase check items: Control Flow (db/showcase_loop_items.py puts the bank together)."""

from __future__ import annotations

from db.showcase_loop._build import _free, _mc, _teach
from learning.checks import CheckItemDraft

_FLOW = "Control Flow"

DRAFTS: tuple[CheckItemDraft, ...] = (
    _free(
        _FLOW,
        1,
        "List the values the variable i takes in for i in range(4).",
        "range(4) starts at 0 and stops before 4, so the loop runs four times.",
        "0, 1, 2, 3",
        [
            "Starts at 0.",
            "Stops before 4, without including it.",
        ],
        [
            (
                "range_includes_end",
                "Thinks range includes its end value, so the loop also runs with the end number.",
            ),
            ("range_starts_at_one", "Thinks range starts counting at 1."),
        ],
    ),
    _free(
        _FLOW,
        2,
        "What is the value of total after this code runs?\n"
        "total = 0\n"
        "for n in range(1, 5):\n"
        "    if n % 2 == 0:\n"
        "        total += n",
        "range(1, 5) gives n = 1, 2, 3 and 4. The if adds only the even values, 2 and 4, to total.",
        "6",
        [
            "Lists the values of n as 1 to 4, stopping before 5.",
            "Adds only the even values, 2 and 4.",
        ],
        [
            ("adds_every_n", "Adds every value of n instead of only those that pass the if test."),
            (
                "counts_instead_of_sums",
                "Counts how many values pass the test instead of adding them.",
            ),
        ],
        numeric="6",
    ),
    _free(
        _FLOW,
        3,
        "This loop is meant to print 1 through 5 but never stops:\n"
        "i = 1\n"
        "while i <= 5:\n"
        "    print(i)\n"
        "What line must be added to the loop body?",
        "The condition i <= 5 stays true because i never changes. Increasing i on every "
        "pass, after the print, makes it reach 6, and the loop stops.",
        "i += 1",
        [
            "Explains that the condition never becomes false because i never changes.",
            "Adds a statement in the body that increases i by one.",
        ],
        [
            ("while_runs_once", "Thinks a while loop checks its condition only once, like an if."),
            (
                "change_condition",
                "Tries to fix it by changing the condition instead of updating i in the body.",
            ),
        ],
    ),
    _teach(
        _FLOW,
        1,
        "Explain to a classmate who missed the lecture the difference between an if "
        "statement and a while loop.",
        "Both test a condition. An if statement tests it once and runs its body once if "
        "it is true, then moves on. A while loop tests it again after every run of the "
        "body and keeps repeating until the condition is false.",
        "if runs its body at most once; while repeats it as long as the condition holds",
        [
            "States that an if statement runs its body at most once.",
            "States that a while loop re-checks the condition and repeats while it is true.",
        ],
        [
            (
                "if_repeats",
                "Thinks an if statement re-checks its condition and repeats like a loop.",
            ),
            ("while_runs_once", "Thinks a while loop checks its condition only once, like an if."),
        ],
    ),
    _teach(
        _FLOW,
        2,
        "Explain to a classmate who missed the lecture why only one branch of an "
        "if/elif/else chain runs, even when several of its conditions are true.",
        "The chain checks its conditions in order from the top. As soon as one is true, "
        "its branch runs and the rest of the chain is skipped, so with x = 15, "
        "if x > 10 runs and elif x > 5 is never checked. else runs only when no "
        "condition was true.",
        "The chain stops at the first true condition and skips the rest",
        [
            "States that the conditions are checked from top to bottom.",
            "Explains that the first true condition's branch runs and the rest are skipped.",
        ],
        [
            ("all_true_branches_run", "Thinks every branch whose condition is true runs."),
            ("else_always_runs", "Thinks the else branch runs after the others no matter what."),
        ],
    ),
    _teach(
        _FLOW,
        3,
        "Explain to a classmate who missed the lecture the difference between break and "
        "continue inside a loop, with an example of when to use each.",
        "break leaves the loop at once, so it suits a search that can stop when it finds "
        "what it wants. continue skips the rest of the current pass and goes on with the "
        "next item, so it suits skipping items you do not want, such as blank lines in "
        "a file.",
        "break ends the loop; continue skips to the next iteration",
        [
            "States that break leaves the loop immediately.",
            "States that continue skips the rest of the body and moves to the next iteration.",
            "Gives a sensible example for each.",
        ],
        [
            ("break_exits_program", "Thinks break stops the whole program, not just the loop."),
            (
                "continue_restarts_loop",
                "Thinks continue restarts the loop from its first iteration.",
            ),
        ],
    ),
    _mc(
        _FLOW,
        1,
        "How many times does the body of for i in range(2, 6) run?",
        "range(2, 6) gives 2, 3, 4 and 5: it includes the start and stops before the "
        "end, so it runs 6 - 2 times.",
        "4",
        [
            ("5", "range_includes_end", "Counts both ends, as if range included its end value."),
            ("6", "uses_end_as_count", "Takes the end value as the number of runs."),
            ("3", "excludes_both_ends", "Leaves out the start as well as the end."),
        ],
        [
            "Lists the values 2, 3, 4 and 5 or states that the end is excluded.",
            "Counts the values from start up to, but not including, the end.",
        ],
    ),
    _mc(
        _FLOW,
        2,
        "What does this code print?\n"
        "count = 0\n"
        "for ch in 'banana':\n"
        "    if ch == 'a':\n"
        "        continue\n"
        "    count += 1\n"
        "print(count)",
        "continue skips count += 1 for each a, so only the letters that are not a are "
        "counted: b, n and n.",
        "3",
        [
            ("6", "continue_ignored", "Ignores continue and counts every letter."),
            (
                "1",
                "continue_as_break",
                "Treats continue like break, so the loop stops at the first a.",
            ),
            (
                "0",
                "misreads_indentation",
                "Reads count += 1 as part of the if block, after continue, so it never runs.",
            ),
        ],
        [
            "Explains that continue skips the rest of the body for each a.",
            "Counts the letters of banana that are not a.",
        ],
    ),
    _mc(
        _FLOW,
        3,
        "A loop should store the first negative number of a list in found and then "
        "stop looking. Which statement belongs right after found = n inside "
        "if n < 0:?",
        "Once the first negative number is stored, the loop has nothing left to do. "
        "break leaves the loop immediately, so a later negative number cannot overwrite "
        "found.",
        "break",
        [
            (
                "continue",
                "continue_as_break",
                "Treats continue as if it ended the loop, when it only skips to the next item.",
            ),
            ("pass", "pass_stops", "Thinks pass stops the loop, though it does nothing at all."),
            (
                "exit()",
                "exit_ends_loop",
                "Uses exit(), which ends the whole program rather than just the loop.",
            ),
        ],
        [
            "Explains that the loop must end as soon as the first negative is stored.",
            "Explains that the chosen statement leaves only the loop, so later items cannot overwrite found.",
        ],
    ),
)
