"""Showcase check items: Algorithms (db/showcase_loop_items.py puts the bank together)."""

from __future__ import annotations

from db.showcase_loop._build import _free, _mc, _teach
from learning.checks import CheckItemDraft

_ALGO = "Algorithms"

DRAFTS: tuple[CheckItemDraft, ...] = (
    _free(
        _ALGO,
        1,
        "In Big-O notation, how many steps does linear search take in the worst case on "
        "a list of n items?",
        "Linear search checks the items one by one, and in the worst case the target is "
        "last or missing, so it checks all n items.",
        "O(n)",
        [
            "Explains that the worst case checks every item.",
            "Expresses the cost as growing in proportion to n.",
        ],
        [
            (
                "linear_is_constant",
                "Thinks checking a list takes the same time however long it is.",
            ),
            (
                "confuses_with_halving",
                "Gives the cost of a search that halves the list, assuming the list is sorted.",
            ),
        ],
    ),
    _free(
        _ALGO,
        2,
        "Binary search halves the remaining items with each comparison. How many "
        "halvings narrow a sorted list of 1,024 items down to a single item?",
        "1,024 -> 512 -> 256 -> 128 -> 64 -> 32 -> 16 -> 8 -> 4 -> 2 -> 1 takes ten "
        "halvings, because 2^10 = 1,024.",
        "10",
        [
            "Halves 1,024 repeatedly or uses log2(1,024).",
            "Reaches 2^10 = 1,024.",
        ],
        [
            ("linear_count", "Thinks it may need to check every item, as linear search would."),
            ("halves_once", "Divides the size by two only once and answers with half the list."),
        ],
        numeric="10",
    ),
    _free(
        _ALGO,
        3,
        "A program sorts a list with selection sort, which takes O(n^2) time. Sorting "
        "1,000 items takes 2 seconds. About how long should sorting 4,000 items take?",
        "Quadratic time grows with the square of n. 4,000 items is 4 times as many, so "
        "the time grows by 4^2 = 16, and 16 * 2 seconds gives the estimate.",
        "32 seconds",
        [
            "States that the time grows with the square of the input size.",
            "Multiplies the 2 seconds by 16 for four times the input.",
        ],
        [
            ("linear_scaling", "Scales the time in proportion to n, as if the sort were linear."),
            ("doubles_for_square", "Doubles the growth factor instead of squaring it."),
        ],
        numeric="32",
    ),
    _teach(
        _ALGO,
        1,
        "Explain to a classmate who missed the lecture what Big-O notation describes "
        "about an algorithm.",
        "Big-O describes how an algorithm's running time grows as its input gets "
        "bigger, ignoring constant factors and details of the machine. O(n) means the "
        "time grows in proportion to the input, so twice the input takes about twice "
        "as long; O(n^2) means twice the input takes about four times as long.",
        "How its running time grows as the input size grows",
        [
            "States that Big-O describes growth of running time with input size.",
            "Notes that it ignores constant factors or exact times.",
            "Gives a correct example such as O(n) or O(n^2).",
        ],
        [
            ("big_o_is_seconds", "Thinks Big-O gives the exact running time in seconds."),
            (
                "big_o_best_case",
                "Thinks Big-O describes how fast the algorithm runs on its luckiest input.",
            ),
        ],
    ),
    _teach(
        _ALGO,
        2,
        "Explain to a classmate who missed the lecture why binary search needs a sorted list.",
        "Binary search compares the target with the middle item and throws away half of "
        "the list. That is only safe when the list is sorted: then everything left of "
        "the middle is smaller and everything right of it is larger, so the order tells "
        "which half can still hold the target. On an unsorted list the discarded half "
        "might contain it.",
        "Discarding half the list is safe only because the order shows which half holds the target",
        [
            "Describes comparing with the middle item and discarding half.",
            "Explains that sorted order tells which half can hold the target.",
        ],
        [
            ("binary_search_sorts", "Thinks binary search sorts the list as it goes."),
            (
                "sorted_only_for_speed",
                "Thinks a sorted list only makes binary search faster, not correct.",
            ),
        ],
    ),
    _teach(
        _ALGO,
        3,
        "Explain to a classmate who missed the lecture when it is worth sorting a list "
        "first so that binary search can replace linear search.",
        "Sorting costs O(n log n), more than one linear search at O(n). Each binary "
        "search afterwards costs only O(log n). So for a single search, linear search "
        "wins; when the same list is searched many times, the savings on every search "
        "add up and repay the sort.",
        "When the same list is searched many times, so one O(n log n) sort pays off",
        [
            "Compares the cost of sorting with the cost of one linear search.",
            "Concludes that sorting pays off only over many searches.",
        ],
        [
            (
                "always_sort_first",
                "Thinks sorting first is always faster, even for a single search.",
            ),
            ("sorting_is_free", "Ignores the cost of sorting when comparing the two plans."),
        ],
    ),
    _mc(
        _ALGO,
        1,
        "Binary search can be used only when the list has which property?",
        "Binary search decides which half to discard by comparing with the middle item, "
        "which only works when the items are in order.",
        "It is sorted",
        [
            (
                "It has no duplicates",
                "needs_unique_items",
                "Thinks repeated values stop binary search from working.",
            ),
            (
                "Its length is a power of two",
                "needs_power_of_two",
                "Thinks the list must split into exact halves every time.",
            ),
            (
                "It holds only numbers",
                "numbers_only",
                "Thinks binary search works only on numbers, not on other ordered values such as strings.",
            ),
        ],
        [
            "Explains that the search compares with the middle item to discard half.",
            "Explains why the items must be in order for that to be safe.",
        ],
    ),
    _mc(
        _ALGO,
        2,
        "An algorithm runs in O(n) time. Its input grows from 1,000 to 3,000 items. "
        "Roughly how does its running time change?",
        "O(n) time grows in proportion to the input. The input is three times as large, "
        "so the running time is about three times as long.",
        "It roughly triples",
        [
            (
                "It roughly multiplies by nine",
                "squares_growth",
                "Squares the growth factor, as for a quadratic algorithm.",
            ),
            (
                "It stays about the same",
                "big_o_ignores_n",
                "Thinks Big-O means the time does not depend on the input size.",
            ),
            (
                "It roughly doubles",
                "doubles_any_growth",
                "Thinks running time doubles whenever the input grows, whatever the factor.",
            ),
        ],
        [
            "States that O(n) time grows in proportion to n.",
            "Applies the factor of three from 1,000 to 3,000 items.",
        ],
    ),
    _mc(
        _ALGO,
        3,
        "You need to look up one name, once, in a list of 1,000,000 names that is "
        "already sorted. Which approach takes the fewest comparisons in the worst case?",
        "The list is already sorted, so halving it each step needs only about 20 "
        "comparisons, O(log n). Checking one by one may take a million, and re-sorting "
        "or hashing touches every name first.",
        "Binary search",
        [
            (
                "Linear search",
                "linear_for_one_lookup",
                "Thinks a single lookup is too few for halving to beat checking one by one.",
            ),
            (
                "Sort it again with merge sort, then search",
                "resorts_sorted_list",
                "Re-sorts a list that is already sorted, adding O(n log n) work.",
            ),
            (
                "Hash every name, then look it up",
                "hashing_is_free",
                "Ignores that building the hash table touches every name once.",
            ),
        ],
        [
            "Uses the fact that the list is already sorted.",
            "Compares the costs: about 20 comparisons against up to a million, or work on every name.",
        ],
    ),
)
