"""Showcase check items: Pointers and Memory (db/showcase_loop_items.py puts the bank together)."""

from __future__ import annotations

from db.showcase_loop._build import _free, _mc, _teach
from learning.checks import CheckItemDraft

_PTR = "Pointers and Memory"

DRAFTS: tuple[CheckItemDraft, ...] = (
    _free(
        _PTR,
        1,
        "What does a pointer store?",
        "A pointer does not hold the data itself. It holds where the data lives: the "
        "address of a location in memory, which the program follows to reach the "
        "value.",
        "The memory address of another value",
        [
            "States that a pointer holds an address.",
            "Distinguishes the address from the value stored there.",
        ],
        [
            (
                "pointer_holds_copy",
                "Thinks a pointer holds its own copy of the value it points to.",
            ),
            (
                "pointer_is_number_type",
                "Thinks a pointer is a numeric type for storing large values.",
            ),
        ],
    ),
    _free(
        _PTR,
        2,
        "In Python, a program runs a = [1, 2], then b = a, then b.append(3). What does "
        "a hold afterwards?",
        "b = a copies the reference, not the list, so a and b name the same list object. "
        "Appending through b changes that one list, and a sees the change.",
        "[1, 2, 3]",
        [
            "States that a and b refer to the same list object.",
            "Concludes that the append is visible through a.",
        ],
        [
            ("assignment_copies_list", "Thinks b = a makes a separate copy of the list."),
            (
                "append_makes_new_list",
                "Thinks append builds a new list for b and leaves the original alone.",
            ),
        ],
    ),
    _free(
        _PTR,
        3,
        'In C, the lines int *p = NULL; printf("%d", *p); compile. What happens when '
        "they run, and why?",
        "p holds NULL, which is not the address of any valid object. *p asks for the int "
        "stored at that address, so there is nothing to read; this is undefined "
        "behaviour, and on most systems the program stops with a segmentation fault.",
        "It crashes, because dereferencing NULL reads memory at no valid address",
        [
            "States that p holds no valid address.",
            "Explains that *p tries to read the value at that address.",
            "Says the program typically crashes (undefined behaviour, a segmentation fault).",
        ],
        [
            ("null_reads_zero", "Thinks dereferencing NULL simply reads the value 0."),
            ("compiles_means_safe", "Thinks code that compiles cannot fail when it runs."),
        ],
    ),
    _teach(
        _PTR,
        1,
        "Explain to a classmate who missed the lecture the difference between a value "
        "and a reference to it.",
        "A value is the data itself, like the list [1, 2]. A reference is what a "
        "variable holds to reach that data: where it lives in memory. Two variables can "
        "hold references to the same value, so a change made through one is seen "
        "through the other.",
        "A reference holds where a value lives in memory, not the value itself",
        [
            "Describes a value as the data itself.",
            "Describes a reference as where the value lives (its address).",
            "Notes that several references can reach the same value.",
        ],
        [
            ("reference_is_copy", "Says a reference is just another copy of the value."),
            ("one_name_one_value", "Thinks two variable names always mean two separate values."),
        ],
    ),
    _teach(
        _PTR,
        2,
        "Explain to a classmate who missed the lecture why, after b = a in Python, "
        "appending to b changes a when a is a list, but b = b + 1 leaves a unchanged "
        "when a is a number.",
        "b = a makes both names refer to one object. append changes that list object in "
        "place, so a sees it. b = b + 1 does not change the number; it computes a new "
        "number and rebinds b to it, so a still refers to the old one.",
        "Both names share one object; append changes it, but b + 1 rebinds b to a new object",
        [
            "States that after b = a both names refer to the same object.",
            "Explains that append changes the shared list in place.",
            "Explains that b = b + 1 makes b refer to a new object, leaving a alone.",
        ],
        [
            ("assignment_copies_list", "Thinks b = a makes a separate copy of the object."),
            (
                "types_assign_differently",
                "Thinks assignment copies numbers but shares lists, instead of seeing that only the list is mutated.",
            ),
        ],
    ),
    _teach(
        _PTR,
        3,
        "Explain to a classmate who missed the lecture what a memory leak is, and why "
        "Python programs rarely have the kind of leak C programs do.",
        "A leak is memory a program allocated, can no longer use, and never released, so "
        "the program's memory keeps growing. In C, memory from malloc() stays allocated "
        "until the program calls free(), so forgetting free() leaks it. Python's garbage "
        "collector reclaims objects that nothing references, though a program can still "
        "leak by keeping references it no longer needs.",
        "Memory allocated but never freed; Python's garbage collector frees unreferenced objects",
        [
            "Defines a leak as allocated memory that is never released.",
            "Explains that C needs a free() for every malloc().",
            "Explains that Python's garbage collector reclaims unreferenced objects.",
        ],
        [
            (
                "leak_is_overflow",
                "Confuses a memory leak with reading or writing past the end of an array.",
            ),
            (
                "gc_prevents_all_leaks",
                "Thinks a garbage collector makes leaks impossible, even when the program keeps references it no longer needs.",
            ),
        ],
    ),
    _mc(
        _PTR,
        1,
        "In C, what does the expression &x give?",
        "The unary & operator takes the address of its operand. &x is where x lives in "
        "memory, which can be stored in a pointer such as int *p = &x.",
        "The address where x is stored",
        [
            (
                "A copy of the value of x",
                "address_is_copy",
                "Thinks & makes a copy of the variable's value.",
            ),
            (
                "The value at the address x holds",
                "address_vs_dereference",
                "Mixes up & with *, which reads the value at an address.",
            ),
            (
                "x converted to a boolean",
                "ampersand_is_logical",
                "Confuses the unary & with the logical and operator, &&.",
            ),
        ],
        [
            "States that & takes the address of its operand.",
            "Distinguishes taking an address from reading the value at an address.",
        ],
    ),
    _mc(
        _PTR,
        2,
        "In Python, a program runs x = [0, 0], then y = x, then y[0] = 5. What does x "
        "hold afterwards?",
        "y = x makes y refer to the same list as x. y[0] = 5 changes the first item of "
        "that one list in place, so x sees the change.",
        "[5, 0]",
        [
            (
                "[0, 0]",
                "assignment_copies_list",
                "Thinks y = x makes a separate copy, so x keeps its old contents.",
            ),
            (
                "[5, 5]",
                "assignment_fills_all",
                "Thinks assigning to one item changes every item of the list.",
            ),
            (
                "[5]",
                "index_assignment_replaces_list",
                "Thinks y[0] = 5 replaces the whole list with a one-item list.",
            ),
        ],
        [
            "States that x and y refer to the same list.",
            "Explains that item assignment changes the list in place.",
        ],
    ),
    _mc(
        _PTR,
        3,
        "In Python, a program runs a = [1, 2], then b = a, then b += [3], then b = [9]. "
        "What does a hold afterwards?",
        "After b = a both names share one list. b += [3] extends that list in place, so "
        "a sees it. b = [9] then rebinds b to a brand-new list and leaves the shared one "
        "alone.",
        "[1, 2, 3]",
        [
            (
                "[9]",
                "rebinding_changes_original",
                "Thinks assigning a new list to b also replaces the list a refers to.",
            ),
            (
                "[1, 2]",
                "plus_equals_copies",
                "Thinks b += [3] builds a new list for b, as b = b + [3] would.",
            ),
            (
                "[1, 2, 3, 9]",
                "assignment_appends",
                "Thinks assigning to b adds its new items to the shared list.",
            ),
        ],
        [
            "Explains that += on a list changes the shared list in place.",
            "Explains that b = [9] rebinds b without touching a's list.",
        ],
    ),
)
