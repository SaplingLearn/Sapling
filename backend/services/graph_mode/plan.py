"""The stored plan: "Plan these" (spec 7.7, 8.6).

A student's plan is the concepts they chose to study next, one
``study_plan_items`` row each. The bodies of the three ``/plan`` handlers in
``routes/graph_mode.py`` live here under the handlers' names; the map carries
the same items (``map.get_map``'s ``plan`` key).

An item is OPEN until its concept is studied. "Studied" is the graph's own
record: an item whose concept's ``last_studied_at`` is later than the item's
``added_at`` is done. Nothing tells this table when a quiz or a tutor turn
moves a concept, so the rule is applied when a plan is read: the done items
are left out of the answer and their ``done_at`` is stamped in one update.
The answer never depends on that stamp landing, only on the rule.

The graph is read through ``graph_service.aget_graph``, like everything else
in this package, and never written. Only ids this package read from the
database go into a filter: a request's ids are matched in Python.
"""

from __future__ import annotations

import asyncio
import logging
from datetime import datetime, timezone
from typing import Literal

import httpx

from db.connection import is_unique_violation, pg_quote_value, table
from services.graph_service import aget_graph
from services.tool_signals import Expect, report_empty_result_async

from . import limits
from .errors import ConceptNotFound, MapChanged, TooMany
from .model import build_model

logger = logging.getLogger(__name__)

TABLE = "study_plan_items"

#: The Graph Mode tool an item was added from (the table's CHECK).
Source = Literal["what_if", "ready", "route"]

_COLUMNS = "id,node_id,source,added_at"


def _in(values: list[str]) -> str:
    return f"in.({','.join(pg_quote_value(str(v)) for v in values)})"


async def read_open(user_id: str) -> list[dict]:
    """The student's open rows, oldest first, as stored.

    Not yet the plan: a row whose concept was studied since is still here
    until ``open_items`` settles it. One row per concept at most (the partial
    unique index), so this is bounded by the size of the student's graph.
    """
    return await table(TABLE).aselect(
        _COLUMNS,
        filters={"user_id": f"eq.{user_id}", "done_at": "is.null"},
        order="added_at.asc,id.asc",
    ) or []


def _moment(value: object) -> datetime | None:
    """A stored timestamp as an aware datetime; ``None`` when there is none."""
    if not isinstance(value, str) or not value:
        return None
    try:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None
    return parsed if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)


def _studied_since_added(row: dict, last_studied_at: object) -> bool:
    studied, added = _moment(last_studied_at), _moment(row.get("added_at"))
    return studied is not None and added is not None and studied > added


async def _settle(user_id: str, rows: list[dict], nodes: list[dict]) -> list[dict]:
    """The rows that are still open, given the graph that was read.

    A row whose concept was studied after it was added is done: it is left
    out, and ``done_at`` is stamped on all of them in one update. A row whose
    concept is not among ``nodes`` (a map of one term does not hold another
    term's concepts) is left out too, and left alone: nothing was read that
    could say whether it is done.
    """
    last_studied = {
        n["id"]: n.get("last_studied_at") for n in nodes if not n.get("is_subject_root")
    }
    still_open: list[dict] = []
    done_ids: list[str] = []
    for row in rows:
        node_id = row.get("node_id")
        if node_id not in last_studied:
            continue
        if _studied_since_added(row, last_studied[node_id]):
            done_ids.append(row["id"])
        else:
            still_open.append(row)
    if done_ids:
        try:
            await table(TABLE).aupdate(
                {"done_at": datetime.now(timezone.utc).isoformat()},
                filters={
                    "id": _in(done_ids),
                    "user_id": f"eq.{user_id}",
                    "done_at": "is.null",
                },
                prefer_return_minimal=True,
            )
        except httpx.HTTPError:
            # The answer is the rule, not the stamp: these items are done
            # either way, and the next read stamps them.
            logger.warning(
                "graph_mode: %d done plan item(s) could not be stamped",
                len(done_ids), exc_info=True,
            )
    return still_open


def _items(rows: list[dict]) -> list[dict]:
    return [
        {"node_id": r["node_id"], "source": r.get("source"), "added_at": r.get("added_at")}
        for r in rows
    ]


async def open_items(user_id: str, rows: list[dict], nodes: list[dict]) -> list[dict]:
    """The plan as the routes and the map answer it: the open items among
    ``rows`` (``read_open``), oldest first, judged against ``nodes`` (the
    graph the caller already read)."""
    items = _items(await _settle(user_id, rows, nodes))
    if not items:
        # An empty plan is the normal state for every student: an item exists
        # only after they press "Plan these", so nothing else they have (a
        # graph, an enrollment, a quiz history) makes one plausible, and a
        # probe of this table would only repeat the read above. So
        # `plausible=False` is passed as the fact it is, and this never emits
        # `quiz.tool_empty`. `expect` is still required: a plan can only exist
        # over a graph, so HAS_GRAPH is the one that would apply.
        await report_empty_result_async(
            "graph_mode_plan",
            user_id=user_id,
            count=0,
            expect=Expect.HAS_GRAPH,
            feature="graph_mode",
            plausible=False,
        )
    return items


async def _graph_and_rows(user_id: str) -> tuple[dict, list[dict]]:
    """The student's whole graph (every term) and their open rows, together."""
    graph, rows = await asyncio.gather(aget_graph(user_id), read_open(user_id))
    return graph, rows


async def get_plan(user_id: str) -> dict:
    """The student's open plan items, oldest first."""
    graph, rows = await _graph_and_rows(user_id)
    return {"items": await open_items(user_id, rows, graph.get("nodes") or [])}


def _check_count(node_ids: list[str]) -> None:
    if len(node_ids) > limits.MAX_PLAN_IDS:
        raise TooMany("concepts", limits.MAX_PLAN_IDS)


def _is_conflict(err: httpx.HTTPStatusError) -> bool:
    return err.response is not None and err.response.status_code == 409


async def add_to_plan(user_id: str, node_ids: list[str], source: Source) -> dict:
    """Put these concepts in the plan. ``added`` are the new items,
    ``already`` the ones that were open in the plan before.

    Every id must be a concept on the student's own map; one that is not
    (someone else's, a course root, unknown) refuses the whole call before
    anything is written.
    """
    _check_count(node_ids)
    wanted = list(dict.fromkeys(node_ids))
    graph, rows = await _graph_and_rows(user_id)
    nodes = graph.get("nodes") or []
    concepts = build_model(nodes, graph.get("edges") or []).concepts
    for node_id in wanted:
        if node_id not in concepts:
            raise ConceptNotFound(node_id)

    # Settled first: a concept studied since it was planned is done, so adding
    # it again starts a new item instead of answering "already".
    planned = {r["node_id"] for r in await _settle(user_id, rows, nodes)}
    added: list[str] = []
    for last_try in (False, True):
        fresh = [i for i in wanted if i not in planned]
        if not fresh:
            break
        try:
            await table(TABLE).ainsert(
                [{"user_id": user_id, "node_id": i, "source": source} for i in fresh]
            )
        except httpx.HTTPStatusError as err:
            if _is_conflict(err) and not is_unique_violation(err):
                # PostgREST's 409 is a foreign-key refusal too: a concept was
                # deleted after the map was read. Nothing was written.
                raise MapChanged() from err
            if last_try or not is_unique_violation(err):
                raise
            # Another request (a double press) added one of them first, and the
            # batch was refused whole. Whatever is open now is "already".
            planned = {r["node_id"] for r in await read_open(user_id)}
            continue
        added = fresh
        break
    return {"added": added, "already": [i for i in wanted if i not in added]}


async def remove_from_plan(user_id: str, node_ids: list[str]) -> dict:
    """Take these concepts out of the plan, and answer the plan that is left.

    An id that is not in the plan is not an error: the answer is the same plan.
    """
    _check_count(node_ids)
    graph, rows = await _graph_and_rows(user_id)
    still_open = await _settle(user_id, rows, graph.get("nodes") or [])
    unwanted = set(node_ids)
    gone = [r["id"] for r in still_open if r["node_id"] in unwanted]
    if gone:
        await table(TABLE).adelete(
            filters={"id": _in(gone), "user_id": f"eq.{user_id}"}
        )
    return {"items": _items([r for r in still_open if r["node_id"] not in unwanted])}
