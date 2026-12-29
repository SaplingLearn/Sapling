"""Showcase check items: Binary Numbers (db/showcase_loop_items.py puts the bank together)."""

from __future__ import annotations

from db.showcase_loop._build import _free, _mc, _teach
from learning.checks import CheckItemDraft

_BINARY = "Binary Numbers"

DRAFTS: tuple[CheckItemDraft, ...] = (
    _free(
        _BINARY,
        1,
        "What decimal value does the binary number 1011 represent?",
        "Reading from the right, the places are worth 1, 2, 4 and 8. The 1 bits sit "
        "in the 8, 2 and 1 places, so the value is 8 + 2 + 1.",
        "11",
        [
            "Uses place values that double from the right (1, 2, 4, 8).",
            "Adds the place values of the 1 bits to reach the decimal value.",
        ],
        [
            (
                "reads_binary_as_decimal",
                "Reads the digits as a decimal numeral instead of as powers of two.",
            ),
            (
                "reverses_place_values",
                "Gives the leftmost bit the smallest place value, reading the number backwards.",
            ),
        ],
        numeric="11",
    ),
    _free(
        _BINARY,
        2,
        "Convert the decimal number 37 to binary, written without leading zeros.",
        "Dividing by two repeatedly gives 37 -> 18 remainder 1, 18 -> 9 remainder 0, "
        "9 -> 4 remainder 1, 4 -> 2 remainder 0, 2 -> 1 remainder 0 and 1 -> 0 "
        "remainder 1. Reading the remainders from the last one to the first gives the "
        "bits, and the check 32 + 4 + 1 = 37 confirms them.",
        "100101",
        [
            "Uses repeated division by two (or subtracts powers of two: 32, 4, 1).",
            "Reads the remainders from the last one to the first.",
            "Gives the six-bit result for 37.",
        ],
        [
            (
                "reads_remainders_in_order",
                "Writes the remainders in the order they were produced, which reverses the bits.",
            ),
            (
                "drops_zero_places",
                "Leaves out the 0 bits of the empty places and writes only the 1s.",
            ),
        ],
    ),
    _free(
        _BINARY,
        3,
        "A sensor reports each reading as an unsigned 6-bit binary number. What is "
        "the largest reading it can report, in decimal?",
        "Six bits give 2^6 = 64 different patterns. Counting starts at 0 (000000), so "
        "the largest pattern, 111111, is 32 + 16 + 8 + 4 + 2 + 1.",
        "63",
        [
            "States that 6 bits give 2^6 = 64 patterns.",
            "Explains that one pattern is zero, so the largest value is one less than 64.",
        ],
        [
            (
                "forgets_zero_counts",
                "Answers with the number of patterns, forgetting that one of them stands for zero.",
            ),
            (
                "bits_times_two",
                "Multiplies the number of bits by two instead of raising two to that power.",
            ),
        ],
        numeric="63",
    ),
    _teach(
        _BINARY,
        1,
        "Explain to a classmate who missed the lecture what each digit position in a "
        "binary number is worth.",
        "In binary every digit is a bit, either 0 or 1. The rightmost place is worth "
        "1, the next one 2, then 4, 8, 16 and so on. The value of the number is the "
        "sum of the places that hold a 1, so 101 is 4 + 1 = 5.",
        "Each place is worth twice the place to its right, starting at 1",
        [
            "States that the rightmost place is worth 1.",
            "States that each place to the left doubles in value (1, 2, 4, 8, ...).",
            "Explains that the value is the sum of the places holding a 1.",
        ],
        [
            (
                "places_worth_ten",
                "Says the digit positions grow by a factor of ten, as in decimal.",
            ),
            ("places_increase_by_one", "Says the places are worth 1, 2, 3, 4 instead of doubling."),
        ],
    ),
    _teach(
        _BINARY,
        2,
        "Explain to a classmate who missed the lecture how to convert a decimal number "
        "such as 13 into binary.",
        "Divide the number by two and write down the remainder, then keep dividing the "
        "quotient until it reaches 0. For 13: 13 -> 6 remainder 1, 6 -> 3 remainder 0, "
        "3 -> 1 remainder 1, 1 -> 0 remainder 1. Reading the remainders backwards gives "
        "1101, and 8 + 4 + 1 = 13 checks it.",
        "Divide by two repeatedly and read the remainders from last to first",
        [
            "Describes dividing by two repeatedly and keeping the remainders.",
            "Says the remainders are read from the last one to the first.",
            "Works an example correctly or checks the result by adding place values.",
        ],
        [
            (
                "reads_remainders_in_order",
                "Writes the remainders in the order they were produced, which reverses the bits.",
            ),
            ("divides_by_ten", "Divides by ten as in decimal, so the digits never become bits."),
        ],
    ),
    _teach(
        _BINARY,
        3,
        "Explain to a classmate who missed the lecture why a byte, which has 8 bits, "
        "has 256 different patterns but its largest unsigned value is 255.",
        "Each extra bit doubles the number of patterns: 1 bit gives 2, 2 bits give 4, "
        "and 8 bits give 2^8 = 256. The smallest pattern, 00000000, stands for 0, so "
        "the 256 patterns cover 0 through 255 and the largest, 11111111, is 255.",
        "Zero takes one of the 256 patterns",
        [
            "States that n bits give 2^n patterns, 256 for 8 bits.",
            "Explains that one pattern represents zero, so the top value is 255.",
        ],
        [
            (
                "values_start_at_one",
                "Thinks the values run from 1 to 256, as if counting started at one.",
            ),
            (
                "bits_add_linearly",
                "Thinks each extra bit adds a fixed number of values instead of doubling them.",
            ),
        ],
    ),
    _mc(
        _BINARY,
        1,
        "In the binary number 10010, how much is the leftmost 1 worth?",
        "Counting from the right, the places of 10010 are worth 1, 2, 4, 8 and 16. The "
        "leftmost 1 sits in the fifth place, which is 2^4.",
        "16",
        [
            (
                "32",
                "counts_places_from_one",
                "Numbers the places from 1 instead of 0, so the fifth place is taken as 2^5.",
            ),
            (
                "5",
                "uses_position_number",
                "Gives the bit's position number rather than its place value.",
            ),
            ("1", "reads_bit_value", "Gives the bit's own value without its place value."),
        ],
        [
            "Locates the leftmost 1 in the fifth place from the right.",
            "Explains that the places double from 1, so the fifth is worth 2^4.",
        ],
    ),
    _mc(
        _BINARY,
        2,
        "Which decimal number is written 110110 in binary?",
        "The 1 bits of 110110 sit in the 32, 16, 4 and 2 places, so the value is 32 + 16 + 4 + 2.",
        "54",
        [
            (
                "27",
                "reverses_place_values",
                "Gives the leftmost bit the smallest place value, reading the number backwards.",
            ),
            (
                "108",
                "counts_places_from_one",
                "Numbers the places from 1 instead of 0, so every place value is doubled.",
            ),
            (
                "4",
                "counts_ones",
                "Counts how many bits are 1 instead of adding their place values.",
            ),
        ],
        [
            "Names the place values of the 1 bits (32, 16, 4 and 2).",
            "Adds those place values to reach the decimal value.",
        ],
    ),
    _mc(
        _BINARY,
        3,
        "A program keeps a counter in exactly 4 bits. The counter holds 1111 and the "
        "program adds 1. What does the counter hold afterwards?",
        "1111 is 15, the largest 4-bit value. Adding 1 gives 16, which is 10000 and "
        "needs five bits. Only the low 4 bits are kept, so the carry out of the top "
        "bit is lost and the counter wraps around.",
        "0000",
        [
            (
                "10000",
                "ignores_bit_width",
                "Keeps the carry as a fifth bit, ignoring that only 4 bits are stored.",
            ),
            (
                "1111",
                "saturates_at_max",
                "Thinks a full counter simply stays at its largest value.",
            ),
            (
                "1000",
                "carry_into_top_bit",
                "Keeps the carry inside the 4 bits by moving it into the leftmost place.",
            ),
        ],
        [
            "States that 1111 + 1 is 10000, which needs five bits.",
            "Explains that only the low 4 bits are kept, so the carry is lost.",
        ],
    ),
)
