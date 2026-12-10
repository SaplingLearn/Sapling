"""What a plan reads off the student's course graph: the course's concepts in
course order, the prerequisite edges between them, and the belief on each.

Every read here is the loop's own, so a plan and the Tutor never disagree:

- the concepts are the (user, course) graph nodes in the order the loop's
  planner breaks ties in (``services/loop/planning.py::_plan_states``: oldest
  first), less the course's subject root;
- the edges are the prerequisite edges among them, oriented (prerequisite,
  dependent) exactly as ``services/loop/planning.py::_plan_prereq_edges``
  orients them;
- a belief is the concept's ``skill`` as ``GET /api/graph`` serves it
  (``services/graph_service.py::_attach_skill`` over
  ``learning/learner_state.py::read_states``): the decayed belief once the
  concept has a graded answer of its own, else None (Not started).

Read-only: a plan never writes the graph.
"""
from __future__ import annotations

from dataclasses import dataclass

from db.connection import page_all, table
from learning.evidence import PREREQ_RELATIONSHIP_TYPE
from learning.learner_state import read_states
from learning.bkt import band, stored_score
from learning.params import EDGE_PREREQ_SOURCE_IS_PREREQ
from services.graph_service import _attach_skill


@dataclass(frozen=True)
class CourseGraph:
    """The course's concepts, oldest first, and the prerequisite edges among
    them as (prerequisite, dependent)."""

    order: list[str]
    names: dict[str, str]
    edges: list[tuple[str, str]]

    def has(self, node_id: str) -> bool:
        return node_id in self.names


def course_concepts(user_id: str, course_id: str) -> tuple[list[str], dict[str, str]]:
    """The student's concepts of the course, oldest first (the loop planner's
    tie order), with their names. One paged ``graph_nodes`` read."""
    rows = page_all(
        table("graph_nodes"), "id,concept_name,mastery_tier",
        filters={"user_id": f"eq.{user_id}", "course_id": f"eq.{course_id}"},
        order="created_at.asc,id.asc",
    )
    names: dict[str, str] = {}
    for row in rows:
        node_id = row.get("id")
        if isinstance(node_id, str) and node_id and row.get("mastery_tier") != "subject_root":
            names[node_id] = row.get("concept_name") or ""
    return list(names), names


def prerequisite_edges(user_id: str, node_ids: list[str]) -> list[tuple[str, str]]:
    """The student's prerequisite edges among ``node_ids``, as (prerequisite,
    dependent), in edge-id order. One paged ``graph_edges`` read."""
    rows = page_all(
        table("graph_edges"), "id,source_node_id,target_node_id",
        filters={"user_id": f"eq.{user_id}", "relationship_type": f"eq.{PREREQ_RELATIONSHIP_TYPE}"},
        order="id.asc",
    )
    keep = set(node_ids)
    out: list[tuple[str, str]] = []
    for edge in rows:
        source, target = edge.get("source_node_id"), edge.get("target_node_id")
        if source in keep and target in keep and source != target:
            out.append((source, target) if EDGE_PREREQ_SOURCE_IS_PREREQ else (target, source))
    return out


def course_graph(user_id: str, course_id: str, *, edges: bool = True) -> CourseGraph:
    """``course_concepts`` and (unless ``edges=False``) ``prerequisite_edges``
    together: one read, or two."""
    order, names = course_concepts(user_id, course_id)
    return CourseGraph(
        order=order, names=names, edges=prerequisite_edges(user_id, order) if edges and order else [],
    )


def beliefs(user_id: str, node_ids: list[str]) -> dict[str, float | None]:
    """node id -> its ``skill`` as the graph route serves it (None: not
    started), for every id given, in the order given. One batched
    ``learner_state`` read."""
    ids = list(dict.fromkeys(n for n in node_ids if n))
    if not ids:
        return {}
    nodes: list[dict] = [{"id": node_id} for node_id in ids]
    _attach_skill(nodes, read_states(user_id, ids))
    return {node["id"]: node.get("skill") for node in nodes}


def is_proficient(belief: float | None) -> bool:
    """Proficient: the belief's band is ``profic`` (at or above
    ``learning.params.BAND_DEVELOP_MAX``), the rule ``plan_split`` costs a
    concept by."""
    return belief is not None and band(stored_score(belief)) == "profic"
