"""Showcase check items: Bitwise Operators (db/showcase_loop_items.py puts the bank together)."""

from __future__ import annotations

from db.showcase_loop._build import _free, _mc, _teach
from learning.checks import CheckItemDraft

_BITWISE = "Bitwise Operators"

DRAFTS: tuple[CheckItemDraft, ...] = (
    _free(
        _BITWISE,
        1,
        "What is the 4-bit result of 1100 AND 1010, computed bit by bit?",
        "AND gives 1 only in the places where both numbers have a 1. Place by place "
        "from the left: 1 and 1 give 1, 1 and 0 give 0, 0 and 1 give 0, 0 and 0 give 0.",
        "1000",
        [
            "Combines the numbers place by place.",
            "Gives 1 only where both bits are 1.",
        ],
        [
            ("and_as_or", "Treats AND like OR, giving 1 where either bit is 1."),
            (
                "adds_numbers",
                "Adds the two numbers in binary instead of combining them place by place.",
            ),
        ],
    ),
    _free(
        _BITWISE,
        2,
        "A program tests whether an integer x is odd with the expression x & 1. What "
        "does x & 1 evaluate to when x is 22?",
        "22 is 10110 in binary. Masking with 1 keeps only the lowest bit, and the "
        "lowest bit of an even number is 0.",
        "0",
        [
            "Writes 22 in binary or notes that its lowest bit decides the result.",
            "Explains that & 1 keeps only the lowest bit.",
        ],
        [
            (
                "mask_keeps_value",
                "Thinks the mask returns the whole value of x instead of only its lowest bit.",
            ),
            (
                "and_as_logical",
                "Treats & as a logical and that is true whenever both sides are nonzero.",
            ),
        ],
        numeric="0",
    ),
    _free(
        _BITWISE,
        3,
        "Without using *, write an expression with a single bitwise operator that "
        "computes x times 8 for a non-negative integer x.",
        "Shifting left by one place doubles a non-negative value, so shifting by three "
        "places doubles it three times, and 2 * 2 * 2 is 8.",
        "x << 3",
        [
            "Uses a left shift.",
            "Explains that each place of shift doubles the value, so three places multiply by 8.",
        ],
        [
            (
                "shifts_by_multiplier",
                "Shifts by the multiplier itself instead of by its power of two.",
            ),
            (
                "shifts_right",
                "Uses a right shift, which divides by a power of two instead of multiplying.",
            ),
        ],
    ),
    _teach(
        _BITWISE,
        1,
        "Explain to a classmate who missed the lecture the difference between bitwise "
        "AND and bitwise OR.",
        "Both work on two numbers place by place. AND puts a 1 in a place only when "
        "both numbers have a 1 there, so 1100 AND 1010 is 1000. OR puts a 1 where at "
        "least one of them has a 1, so 1100 OR 1010 is 1110.",
        "AND needs both bits to be 1; OR needs at least one",
        [
            "States that AND gives 1 only where both bits are 1.",
            "States that OR gives 1 where at least one bit is 1.",
            "Notes that both operators work place by place on the bits.",
        ],
        [
            ("or_as_exclusive", "Says OR gives 0 when both bits are 1, confusing it with XOR."),
            (
                "logical_not_bitwise",
                "Describes them as true/false tests on whole numbers rather than operations on each bit.",
            ),
        ],
    ),
    _teach(
        _BITWISE,
        2,
        "Explain to a classmate who missed the lecture how a mask and the & operator "
        "can test whether the 4s place of a number holds a 1.",
        "A mask is a number with 1s only in the places you care about. The 4s place on "
        "its own is 100 in binary, which is 4. ANDing the number with 4 clears every "
        "other place, so the result is 4 when that bit is 1 and 0 when it is not; for "
        "example 13 & 4 is 4 but 9 & 4 is 0.",
        "AND the number with the mask 4; a nonzero result means the bit is set",
        [
            "Describes a mask with a 1 only in the 4s place (the value 4, or 100 in binary).",
            "Explains that AND clears every other bit.",
            "States that a nonzero result means the bit is set and zero means it is not.",
        ],
        [
            ("mask_with_or", "Uses OR with the mask, which sets the bit instead of testing it."),
            (
                "mask_is_position",
                "Uses the position number 2 as the mask instead of the place value 4.",
            ),
        ],
    ),
    _teach(
        _BITWISE,
        3,
        "Explain to a classmate who missed the lecture why x >> 1 halves a non-negative "
        "integer x, and what happens when x is odd.",
        "Shifting right moves every bit one place toward the low end, and each place is "
        "worth half the one to its left, so every bit's contribution halves. The lowest "
        "bit falls off the end: for an odd number that bit was the 1, so the result is "
        "rounded down, and 7 >> 1 is 3.",
        "Each bit moves to a place worth half as much; an odd x loses its lowest bit and rounds down",
        [
            "Explains that each bit moves to a place worth half as much.",
            "States that the lowest bit is dropped.",
            "Concludes that an odd number is rounded down, with a correct example.",
        ],
        [
            ("shift_rounds_up", "Thinks an odd number is rounded up when shifted right."),
            (
                "shift_direction_swapped",
                "Thinks >> moves the bits toward the high places, doubling the value.",
            ),
        ],
    ),
    _mc(
        _BITWISE,
        1,
        "What is the bitwise XOR of 0110 and 0101?",
        "XOR gives 1 in each place where the two bits differ. Place by place from the "
        "left: 0 and 0 give 0, 1 and 1 give 0, 1 and 0 give 1, 0 and 1 give 1.",
        "0011",
        [
            ("0100", "xor_as_and", "Computes AND, keeping only the places where both bits are 1."),
            ("0111", "xor_as_or", "Computes OR, giving 1 wherever either bit is 1."),
            (
                "1011",
                "adds_numbers",
                "Adds the two numbers instead of comparing their bits place by place.",
            ),
        ],
        [
            "Compares the two numbers place by place.",
            "Gives 1 exactly where the bits differ.",
        ],
    ),
    _mc(
        _BITWISE,
        2,
        "A permissions value p uses bit 0 for read, bit 1 for write and bit 2 for "
        "execute. Which operation turns write on and leaves the other bits of p "
        "unchanged?",
        "Write is bit 1, the 2s place, so the mask is 010. ORing with a mask sets the "
        "mask's bits to 1 and leaves every other bit as it was, whether write was "
        "already on or not.",
        "OR with the mask 010",
        [
            (
                "AND with the mask 010",
                "and_to_set",
                "Thinks AND sets the bits in the mask, but it clears every bit the mask leaves out.",
            ),
            (
                "XOR with the mask 010",
                "xor_to_set",
                "Uses XOR, which turns write off again when it was already on.",
            ),
            (
                "AND with the mask 101",
                "clear_for_set",
                "Uses the clearing idiom, an inverted mask with AND, which turns write off.",
            ),
        ],
        [
            "Identifies the mask for bit 1 as 010 (the value 2).",
            "Explains that the chosen operation sets that bit whatever it was and leaves the other bits unchanged.",
        ],
    ),
    _mc(
        _BITWISE,
        3,
        "For a non-negative integer x, which expression always equals x % 8, the "
        "remainder when x is divided by 8?",
        "8 is 1000 in binary, so the remainder is whatever the lowest three bits of x "
        "hold. 7 is 0111, and AND with it keeps exactly those three bits and clears the "
        "rest.",
        "x & 7",
        [
            (
                "x & 8",
                "mask_equals_divisor",
                "Uses the divisor itself as the mask instead of one less than it.",
            ),
            (
                "x >> 3",
                "shift_gives_remainder",
                "Thinks shifting right by three gives the remainder, but it gives the quotient.",
            ),
            (
                "(x >> 3) << 3",
                "clears_low_bits",
                "Clears the low three bits, which leaves the largest multiple of 8 instead of the remainder.",
            ),
        ],
        [
            "Explains that the remainder by 8 is held in the lowest three bits.",
            "Explains that the mask 7 (0111) keeps those bits and clears the rest.",
        ],
    ),
)
