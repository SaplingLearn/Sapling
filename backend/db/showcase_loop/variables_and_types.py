"""Showcase check items: Variables and Types (db/showcase_loop_items.py puts the bank together)."""

from __future__ import annotations

from db.showcase_loop._build import _free, _mc, _teach
from learning.checks import CheckItemDraft

_VARS = "Variables and Types"

DRAFTS: tuple[CheckItemDraft, ...] = (
    _free(
        _VARS,
        1,
        "In Python, a program runs x = 4, then y = x + 1, then x = 9. What is the value "
        "of y afterwards?",
        "y = x + 1 is computed once, when that line runs, using the value x has then, "
        "which is 4. Assigning 9 to x later replaces the value under the name x and "
        "does not touch y.",
        "5",
        [
            "Computes y from the value x had when y was assigned.",
            "States that the later assignment to x does not change y.",
        ],
        [
            ("assignment_as_link", "Thinks y stays linked to x, so changing x later changes y."),
            (
                "assignment_as_equation",
                "Reads = as an equation that must stay true rather than a one-time store.",
            ),
        ],
        numeric="5",
    ),
    _free(
        _VARS,
        2,
        "In Python, what is the type of the value produced by 9 / 3?",
        "The / operator always performs true division in Python 3 and returns a float "
        "even when the division comes out exact, so 9 / 3 is 3.0.",
        "float",
        [
            "States that / is true division and always returns a float.",
            "Notes that an exact division still gives 3.0, not the int 3.",
        ],
        [
            ("exact_division_gives_int", "Expects an int because 3 divides 9 exactly."),
            (
                "type_follows_operands",
                "Thinks the result must have the same type as the operands because both are ints.",
            ),
        ],
    ),
    _free(
        _VARS,
        3,
        "A student writes a = input() and b = input(), types 3 and then 4, and prints "
        "a + b. The program prints 34 instead of 7. What change fixes it?",
        "input() always returns a str, so a and b hold the strings '3' and '4', and + "
        "joins strings. Converting them first, as in int(a) + int(b) or "
        "a = int(input()), makes them numbers, and the sum is 7.",
        "Convert each input with int() before adding",
        [
            "Explains that input() returns strings.",
            "Explains that + joins strings, which produced 34.",
            "Converts the inputs to numbers before adding them.",
        ],
        [
            (
                "plus_always_adds",
                "Thinks + always adds numerically, whatever the types of its operands.",
            ),
            ("input_returns_number", "Thinks input() returns a number when the user types digits."),
        ],
    ),
    _teach(
        _VARS,
        1,
        "Explain to a classmate who missed the lecture what a variable is in Python.",
        "A variable is a name you attach to a value so you can use it later. The "
        "assignment score = 10 stores 10 under the name score; writing score = 12 "
        "afterwards replaces it, and from then on score means 12.",
        "A name that refers to a stored value, which a later assignment can replace",
        [
            "Describes a variable as a name bound to a value.",
            "Explains that assignment stores a value and a later assignment replaces it.",
        ],
        [
            (
                "variable_is_fixed",
                "Says a variable's value can never change once it has been assigned.",
            ),
            (
                "variable_is_its_type",
                "Confuses a variable with its type, saying the variable itself is an int or a str.",
            ),
        ],
    ),
    _teach(
        _VARS,
        2,
        "Explain to a classmate who missed the lecture why '3' + '4' and 3 + 4 give "
        "different results in Python.",
        "'3' and '4' are strings, because of the quotes, while 3 and 4 are ints. The + "
        "operator depends on the types it is given: on strings it joins them, giving "
        "'34', and on numbers it adds them, giving 7.",
        "The types differ: + joins strings but adds numbers",
        [
            "States that the quoted values are strings and the others are ints.",
            "Explains that + joins strings ('34') but adds numbers (7).",
        ],
        [
            (
                "quotes_are_decoration",
                "Thinks quotation marks are only formatting and do not change the value's type.",
            ),
            (
                "plus_always_adds",
                "Thinks + always adds numerically, whatever the types of its operands.",
            ),
        ],
    ),
    _teach(
        _VARS,
        3,
        "Explain to a classmate who missed the lecture why 0.1 + 0.2 == 0.3 is False in "
        "Python, and how floats should be compared.",
        "Floats are stored in binary, and 0.1 and 0.2 have no exact binary form, so each "
        "is stored as a close approximation. Their sum is 0.30000000000000004, which is "
        "not exactly the stored 0.3, so == says False. Floats are compared within a "
        "small tolerance instead, for example math.isclose(0.1 + 0.2, 0.3).",
        "Floats are binary approximations, so compare them within a tolerance such as math.isclose",
        [
            "Explains that 0.1 and 0.2 cannot be stored exactly in binary.",
            "Recommends comparing within a tolerance (for example math.isclose) instead of ==.",
        ],
        [
            (
                "python_float_bug",
                "Thinks the result is a bug in Python rather than a property of binary floating point.",
            ),
            (
                "display_rounding_only",
                "Thinks the values are exact and only the printed result is rounded.",
            ),
        ],
    ),
    _mc(
        _VARS,
        1,
        "Which Python type does the value 2.0 have?",
        "Writing a decimal point makes a float literal, even when the fractional part "
        "is zero; 2 without the point would be an int.",
        "float",
        [
            (
                "int",
                "whole_value_is_int",
                "Thinks a number with no fractional part is an int even when written with a decimal point.",
            ),
            (
                "double",
                "other_language_types",
                "Uses the type name from Java or C, where such values are doubles.",
            ),
            (
                "decimal",
                "decimal_is_builtin_type",
                "Thinks numbers written with a decimal point have a built-in type called decimal.",
            ),
        ],
        [
            "States that a literal written with a decimal point is a float.",
            "Notes that a zero fractional part does not make the value an int.",
        ],
    ),
    _mc(
        _VARS,
        2,
        "In Python, what does 23 // 5 evaluate to?",
        "// is floor division: it divides and rounds down to a whole number. 23 / 5 is "
        "4.6, and rounding down gives the result.",
        "4",
        [
            (
                "4.6",
                "floor_div_as_true_div",
                "Treats // like /, giving the exact quotient as a float.",
            ),
            (
                "3",
                "gives_remainder",
                "Gives the remainder of the division, which is what % computes.",
            ),
            (
                "5",
                "rounds_to_nearest",
                "Rounds the quotient to the nearest whole number instead of down.",
            ),
        ],
        [
            "States that // divides and rounds down (floor division).",
            "Computes the exact quotient 4.6 and rounds it down.",
        ],
    ),
    _mc(
        _VARS,
        3,
        "What does print(int('7') + int(3.9)) display?",
        "int('7') converts the string to the number 7. int(3.9) drops the fractional "
        "part and gives 3; it does not round. 7 + 3 adds two ints.",
        "10",
        [
            (
                "11",
                "int_rounds",
                "Thinks int() rounds 3.9 to the nearest whole number instead of cutting off the fraction.",
            ),
            (
                "73",
                "plus_joins_text",
                "Thinks the result is joined as text because one argument started as a string.",
            ),
            ("10.9", "int_keeps_fraction", "Thinks int() of a float keeps its fractional part."),
        ],
        [
            "Explains that int('7') converts the string to the number 7.",
            "Explains that int(3.9) drops the fraction and gives 3.",
        ],
    ),
)
