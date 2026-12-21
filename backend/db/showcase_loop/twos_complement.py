"""Showcase check items: Two's Complement (db/showcase_loop_items.py puts the bank together)."""

from __future__ import annotations

from db.showcase_loop._build import _free, _mc, _teach
from learning.checks import CheckItemDraft

_TWOS = "Two's Complement"

DRAFTS: tuple[CheckItemDraft, ...] = (
    _free(
        _TWOS,
        1,
        "In an 8-bit two's complement integer, what does a 1 in the leftmost bit tell "
        "you about the value?",
        "The leftmost bit carries a negative weight, -128 in 8 bits, which outweighs "
        "all the other bits together (at most 127). So whenever it is 1 the total is "
        "below zero.",
        "The value is negative",
        [
            "States that the leftmost bit has a negative weight (-128 in 8 bits).",
            "Concludes that a 1 there means the value is below zero.",
        ],
        [
            (
                "leftmost_bit_positive",
                "Treats the leftmost bit as the largest positive place, worth +128.",
            ),
            (
                "sign_bit_only",
                "Thinks the leftmost bit is only a minus sign and the other bits give the size directly.",
            ),
        ],
    ),
    _free(
        _TWOS,
        2,
        "Write -5 as an 8-bit two's complement number.",
        "5 is 00000101. Inverting every bit gives 11111010, and adding one gives the "
        "pattern for -5.",
        "11111011",
        [
            "Starts from 5 written in 8 bits.",
            "Inverts every bit and then adds one.",
        ],
        [
            (
                "invert_only",
                "Inverts the bits but forgets to add one, which gives the ones' complement.",
            ),
            (
                "sign_magnitude",
                "Sets only the leftmost bit to 1 and keeps the bits of 5, as in sign-and-magnitude.",
            ),
        ],
    ),
    _free(
        _TWOS,
        3,
        "In 8-bit two's complement, what value do you get when you add 1 to 127 and "
        "keep only 8 bits?",
        "127 is 01111111. Adding 1 carries all the way into the leftmost bit and gives "
        "10000000. That bit is worth -128 and every other bit is 0.",
        "-128",
        [
            "Writes 127 as 01111111 and the sum as 10000000.",
            "Reads 10000000 with the leftmost bit's negative weight.",
        ],
        [
            ("ignores_overflow", "Expects the sum to stay positive, as if 8 bits could hold it."),
            (
                "error_on_overflow",
                "Thinks the hardware stops with an error instead of wrapping around.",
            ),
        ],
        numeric="-128",
    ),
    _teach(
        _TWOS,
        1,
        "Explain to a classmate who missed the lecture how to find the two's complement "
        "negative of a number.",
        "Take the number's bits, flip every one of them, and add one to the result. For "
        "example, in 4 bits 6 is 0110; flipping gives 1001, and adding one gives 1010, "
        "which is -6. Doing the same to 1010 gets back to 0110.",
        "Invert every bit, then add one",
        [
            "Says to invert (flip) every bit.",
            "Says to add one after inverting.",
            "Gives or checks a correct example.",
        ],
        [
            (
                "invert_only",
                "Stops after flipping the bits, which gives the ones' complement and is off by one.",
            ),
            (
                "add_then_invert",
                "Adds one before flipping the bits, which gives a different pattern.",
            ),
        ],
    ),
    _teach(
        _TWOS,
        2,
        "Explain to a classmate who missed the lecture why an 8-bit two's complement "
        "integer can hold -128 but not +128.",
        "Eight bits give 256 patterns. The 128 patterns with a 1 in the leftmost bit "
        "are negative, and 10000000, where that bit alone is set, is -128. The other "
        "128 patterns start with 0, and one of them is zero, so they cover only 0 "
        "through 127.",
        "The leftmost bit is worth -128, so the largest positive value is 127",
        [
            "States that the leftmost bit is worth -128, so 10000000 is -128.",
            "Explains that zero uses one of the non-negative patterns, so the top is 127.",
        ],
        [
            ("symmetric_range", "Thinks the range is symmetric, running from -127 to +127."),
            ("forgets_zero_counts", "Forgets that zero takes one of the non-negative patterns."),
        ],
    ),
    _teach(
        _TWOS,
        3,
        "Explain to a classmate who missed the lecture why computers store signed "
        "integers in two's complement rather than with a separate sign bit.",
        "With a separate sign bit there are two zeros, +0 and -0, and adding a positive "
        "to a negative number needs its own subtraction logic. In two's complement the "
        "ordinary binary adder already gives the right signed answer, for example "
        "-1 + 1 is 11111111 + 00000001 = 00000000 once the carry is dropped, and zero "
        "has only one pattern.",
        "Ordinary binary addition gives correct signed results, and zero has one pattern",
        [
            "Explains that the same adder works for signed numbers without special cases.",
            "Mentions that a sign bit gives two zeros (+0 and -0) or needs separate subtraction logic.",
        ],
        [
            (
                "twos_has_two_zeros",
                "Thinks two's complement also has a positive and a negative zero.",
            ),
            ("saves_bits", "Claims it is chosen because it needs fewer bits than a sign bit."),
        ],
    ),
    _mc(
        _TWOS,
        1,
        "Which 4-bit two's complement pattern stands for -1?",
        "Negating 1 means inverting 0001 to 1110 and adding one. Checking: the leftmost "
        "bit is worth -8 and the other three are worth 4 + 2 + 1 = 7, and -8 + 7 = -1.",
        "1111",
        [
            (
                "1001",
                "sign_magnitude",
                "Reads the leftmost bit as a minus sign and the rest as the size, as in sign-and-magnitude.",
            ),
            ("1110", "invert_only", "Inverts the bits of 1 and forgets to add one."),
            ("0001", "ignores_sign", "Ignores the sign and writes the pattern for +1."),
        ],
        [
            "Negates 1 by inverting its bits and adding one, or checks the pattern's value.",
            "Uses the leftmost bit's negative weight (-8 in 4 bits).",
        ],
    ),
    _mc(
        _TWOS,
        2,
        "What decimal value does the 8-bit two's complement pattern 11110110 represent?",
        "The leftmost bit is worth -128 and the other 1 bits are worth "
        "64 + 32 + 16 + 4 + 2 = 118. Adding them gives -128 plus 118.",
        "-10",
        [
            (
                "246",
                "reads_unsigned",
                "Reads the pattern as an unsigned number, ignoring the negative weight of the leftmost bit.",
            ),
            (
                "-118",
                "sign_magnitude",
                "Reads the leftmost bit as a minus sign and the remaining seven bits as the size.",
            ),
            ("-9", "invert_only", "Inverts the bits to find the size but forgets to add one."),
        ],
        [
            "Gives the leftmost bit a weight of -128.",
            "Adds the positive weights of the other 1 bits to it.",
        ],
    ),
    _mc(
        _TWOS,
        3,
        "Two 8-bit two's complement numbers, 01100100 (100) and 00110010 (50), are added "
        "and the result is kept in 8 bits. What value is stored?",
        "100 + 50 = 150, which is 10010110 in binary. 150 does not fit in 8-bit two's "
        "complement, whose largest value is 127, so the leftmost bit is read as -128: "
        "-128 + 16 + 4 + 2 = -106, which is 150 - 256.",
        "-106",
        [
            ("150", "ignores_overflow", "Assumes the sum still fits, though 8 bits stop at 127."),
            (
                "-22",
                "sign_magnitude",
                "Reads the leftmost bit as a minus sign and the remaining seven bits as the size.",
            ),
            (
                "-128",
                "wraps_to_minimum",
                "Thinks an overflow always lands on the most negative value instead of wrapping by 256.",
            ),
        ],
        [
            "Notes that the sum, 150, is larger than 127 and overflows.",
            "Reads the 8-bit result 10010110 with the leftmost bit worth -128 (or subtracts 256).",
        ],
    ),
)
