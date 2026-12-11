"""`compare` — Compare (spec §4.13).

A grid: two things down the columns, attributes down the rows, a cell at each
crossing. Comparing is where most confusable pairs live (mitosis/meiosis,
weathering/erosion), and a grid makes the student fill in every crossing
instead of recalling one side.

Cells come two ways. With ``cell_options`` the student picks from a shared
list and the whole item is deterministic; without, each cell is free text,
matched normalised first and only then checked for equivalence by the model.
Credit is per cell either way.
"""

from __future__ import annotations

from typing import Annotated

from pydantic import Field

from services.quiz_v2.types.base import (
    BaseAnswer,
    BaseKey,
    BasePayload,
    ItemInvalid,
    check_distinct,
    check_index,
    clip_list,
)

KEY = "compare"

MIN_ROWS = 2
MAX_ROWS = 6


#: Said to the writer beside the shape, which says only "arrays of integers
#: or strings". The real writer sent rows that were not pairs, and option
#: TEXT where an option's index belongs.
WRITER_RULES = (
    "cells has one entry per row, in the rows' order, each a pair [first "
    "column, second column]; with cell_options a cell is the index of an "
    "option in cell_options, and without it a cell is the expected text"
)


class Payload(BasePayload):
    #: Exactly two: the grid is a comparison, not a table.
    columns: list[str] = Field(min_length=2, max_length=2)
    rows: Annotated[list[str], clip_list(MAX_ROWS, "compare rows")] = Field(
        min_length=MIN_ROWS, max_length=MAX_ROWS)
    #: Present: every cell is a pick from this list. Absent: free text.
    cell_options: Annotated[list[str], clip_list(12, "compare cell_options")] = Field(
        default_factory=list, max_length=12)


class Key(BaseKey):
    #: One [column A, column B] pair per row. Option indices when
    #: `cell_options` is set, otherwise the expected text.
    cells: Annotated[list[list[int | str]], clip_list(MAX_ROWS, "compare cells")] = Field(
        min_length=MIN_ROWS, max_length=MAX_ROWS)
    #: Extra accepted phrasings for a free-text cell, keyed "row,col".
    accepted: dict[str, list[str]] = Field(default_factory=dict)


class Answer(BaseAnswer):
    #: Same shape as the key's cells, with blanks for what was not filled.
    cells: list[list[int | str | None]] = Field(default_factory=list)


def _same(text: object) -> str:
    return " ".join(str(text).split()).casefold()


def repair(payload: dict, key: dict) -> tuple[dict, dict]:
    """A key cell that is an option's TEXT becomes that option's index.

    "Yes" where 0 belongs names the same option, and only one: an item
    with two identical options is refused anyway. A cell that matches no
    option is left for `validate_item` to refuse.
    """
    options, cells = payload.get("cell_options"), key.get("cells")
    if not (isinstance(options, list) and options and isinstance(cells, list)):
        return payload, key
    index_of = {_same(option): index for index, option in reversed(list(enumerate(options)))}
    fixed = [
        [index_of.get(_same(cell), cell) if isinstance(cell, str) else cell for cell in row]
        if isinstance(row, list) else row
        for row in cells
    ]
    return payload, ({**key, "cells": fixed} if fixed != cells else key)


def validate_item(payload: Payload, key: Key) -> None:
    check_distinct(payload.columns, "compare columns")
    check_distinct(payload.rows, "compare rows")
    if len(key.cells) != len(payload.rows):
        raise ItemInvalid("compare: one key row per row")
    for r, row in enumerate(key.cells):
        if len(row) != 2:
            raise ItemInvalid(f"compare row {r}: a row has two cells")
        for value in row:
            if payload.cell_options:
                if not isinstance(value, int):
                    raise ItemInvalid(f"compare row {r}: an option cell needs an index")
                check_index(value, len(payload.cell_options), f"compare row {r} key")
            elif not isinstance(value, str) or not value.strip():
                raise ItemInvalid(f"compare row {r}: a free cell needs expected text")
    if payload.cell_options:
        check_distinct(payload.cell_options, "compare cell options")


def answered(answer: Answer) -> bool:
    return any(
        cell is not None and (not isinstance(cell, str) or cell.strip())
        for row in answer.cells for cell in row
    )
