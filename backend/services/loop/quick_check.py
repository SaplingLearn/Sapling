"""GET /checkable, POST /chat/check and POST /chat/check/skip: a just-ask
chat's quick check (docs/design/tutor-plans-hierarchy.md, "Chat quick checks
(backend)").

"Check me on <concept>" names one of the course's graph concepts (`node_id`).
ONE check item for it is chosen from the concept's check-item pool by the same
selection a plan's check uses (`practice._concept_pool` / `_pick_item` /
`_open_step`: everything seen, revealed, reported or keyed this session
excluded, the band's target difficulty, the isomorph re-ask, the post-test
reserves kept out) and posed. Its step is marked `chat_check`
(`services/just_ask.py::CHAT_CHECK_KEY`), and from then on it IS a plan's
check: /hint and the `[ACTION: hint]` turn climb the same ladder under the
same gates, /check/answer(/stream) grades it with the same grader and writes
its evidence through the same flush to `apply_graph_update`, and the feedback
turn closes it. Nothing of a plan is touched: no probe, no cursor, no planned
concepts, no session progress (`practice._count_feedback_and_move` moves
nothing in a chat), and the chat carries on in `teach`.

The client offers "Check me on <concept>" only for a concept GET /checkable
lists in `checkable_node_ids` (`planning._servable_nodes`), and a posed check
says whether the concept has another left (`checks_left`), so the button is
gone before it could pose nothing. That list is its own read, asked for after
the chat's GET /status (owner decision 2026-12-07): it was most of a chat's
status time, it grows with the course's bank, and the composer waits on
status; when it fails, only "Check me" stays hidden. A concept whose last item
went meanwhile (withdrawn, held, or seen elsewhere between that read and the
press) answers `outcome: "no_check"`, never an error. A skip closes the open
check with no grade and no mastery change.

No model call (the inline loop-action budget, as /check/next): the pose is
the item's own prompt.
"""
from __future__ import annotations

from learning import grade_checkpoint
from learning import self_explain
from learning.help_ledger import record_posed
from models import LoopChatCheckBody, LoopChatCheckSkipBody
from services import abuse_limits, varied_practice
from services.check_item_service import get_check_item
from services.just_ask import CHAT_CHECK_KEY, is_just_ask
from services.request_limits import enforce_abuse_limit
from services.tutor import _consume_pending
from services.tutor import save_message_sync as save_message
from starlette.requests import Request

from db.connection import table
from services.loop.claims import _grading_open
from services.loop.constants import _ALREADY_GRADED
from services.loop.errors import HTTPException
from services.loop.flags import _GRADING_CLAIM, OPEN_QUESTION_KEY
from services.loop.next_check import _already_open, _drop_current, _novice_pause
from services.loop.planning import _can_pose, _servable_nodes
from services.loop.practice import (
    _concept_pool,
    _excluded_hashes,
    _open_step,
    _pick_item,
    _pose_payload,
    _worked_example_owed,
)
from services.loop.reveals import _ledger
from services.loop.sessions import _session_doc
from services.loop.state import (
    _gate,
    _load_loop_state,
    _now_s,
    _require_no_pending_feedback,
    _require_teaching,
    _session_scope,
    _steps,
    _update_loop_state,
)

#: The outcomes POST /chat/check answers with.
POSED, OPEN, PENDING_GRADE, NO_CHECK = "posed", "open", "pending_grade", "no_check"
SKIPPED = "skipped"

#: A quick check is a chat's; a session's checks are its plan's ("Check me").
_NOT_A_CHAT = "Quick checks are for chats: use Check me in a session"
_NO_SUCH_CONCEPT = "No such concept in this course"
_NO_OPEN_CHECK = "No open quick check to skip"


def _require_chat(state: dict) -> None:
    if not is_just_ask(state):
        raise HTTPException(status_code=409, detail=_NOT_A_CHAT)


def _course_concept(user_id: str, course_id: str, node_id: str) -> str:
    """The concept's name when `node_id` is one of the student's graph concepts
    in this course; 404 otherwise. One `graph_nodes` read."""
    rows = table("graph_nodes").select(
        "id,concept_name",
        filters={"id": f"eq.{node_id}", "user_id": f"eq.{user_id}", "course_id": f"eq.{course_id}"},
        limit=1,
    ) or []
    if not rows:
        raise HTTPException(status_code=404, detail=_NO_SUCH_CONCEPT)
    return rows[0].get("concept_name") or ""


def _activate_chat_check(
    st: dict, out: dict, user_id: str, course_id: str, node_id: str, session_id: str, now: float
) -> None:
    """The activation, on the read copy (the trial) and again on the fresh CAS
    document: fills `out` with `pending_grade`, or `qh` (the activated or
    already open item; None when the concept has none) and `open` (it was
    open already), and for an activated item `checks_left` (the concept's
    pool still holds another it could pose). Never moves a cursor."""
    out.clear()
    _require_chat(st)
    _require_teaching(st)
    _require_no_pending_feedback(st)  # recheck on the fresh CAS document too
    cur = st.get("current")
    cur_entry = (st.get("steps") or {}).get(cur) if cur else None
    if isinstance(cur_entry, dict) and grade_checkpoint.KEY in cur_entry:
        out["pending_grade"] = {"kind": "check", "question_hash": cur}
        return
    open_item = cur_entry.get("check_item_id") if isinstance(cur_entry, dict) and _grading_open(cur_entry, now) else None
    if open_item and get_check_item(open_item):
        out["qh"], out["open"] = cur, True  # another request activated one meanwhile
        return
    if cur:
        _drop_current(st, cur_entry)
    excluded = _excluded_hashes(user_id, st)
    items, exclude = _concept_pool(user_id, course_id, node_id, excluded, st)
    item = learner = band = None
    if items:
        item, learner, band = _pick_item(
            user_id, course_id, st, node_id, items, exclude, excluded, session_id=session_id,
        )
    if item is None:
        out["qh"] = None
        return
    qh = _open_step(user_id, st, node_id, item, learner, band, now)
    out["checks_left"] = _can_pose(items, exclude | {item.question_hash})
    _steps(st)[qh][CHAT_CHECK_KEY] = True
    # the card is now the one open prompt (spec §13 A121 / A139)
    st[OPEN_QUESTION_KEY] = False
    self_explain.close_open(st)
    out["qh"] = qh


def _open_view(user_id: str, state: dict, found: dict) -> dict:
    """The answer when the chat already has a check open (or a grade being
    written): that check, whatever concept it is on."""
    if found.get("pending_grade"):
        return {"outcome": PENDING_GRADE, **found}
    entry = (state.get("steps") or {}).get(state.get("current")) or {}
    return {"outcome": OPEN, **found, "node_id": entry.get("node_id")}


def checkable_concepts(request: Request, user_id: str, session_id: str) -> dict:
    """The course concepts a just-ask chat's "Check me on <concept>" may pose a
    check on now: `{checkable_node_ids: [...]}`, sorted — those with an item
    activation could pose this student (`planning._servable_nodes`: not seen,
    revealed, reported or keyed this session, no post-test reserve, servable).
    Read-only, no model. The session is read as GET /status reads it
    (`sessions._session_doc`): require_self, and a session that is not the
    student's chat (a plan session, another student's, an unknown id, a chat
    with no course) lists none — the same answer, never a 404. A failed read is
    a 503 (retry): an outage is not depletion. The client asks for it after
    the chat's status and shows "Check me" only once it is here."""
    _gate(user_id, request)
    state, course_id, _ = _session_doc(user_id, session_id)
    if not is_just_ask(state) or not course_id:
        return {"checkable_node_ids": []}
    return {"checkable_node_ids": sorted(_servable_nodes(user_id, course_id, state))}


def chat_check(body: LoopChatCheckBody, request: Request) -> dict:
    """ "Check me on <concept>" in a just-ask chat: ONE check item on the course
    concept `node_id`, posed as the plan's "Check me" poses one (no model).

    Answers `outcome`:
    - "posed": `{phase: "check", check: <pose>, node_id, concept_name,
      checks_left}` — `checks_left` false when this was the concept's last
      check for the student (the client then stops offering it);
    - "open": a check is already open in the chat (`check`, its `node_id`),
      answer or skip it first;
    - "pending_grade": an answer of the chat's check is still being graded;
    - "no_check": `{phase: "teach", check: null, node_id, concept_name}` —
      the concept has no check item left: its last one went after the
      client's status read (a race; the client stops offering it).
    409 outside a just-ask chat (a session's checks are its plan's), 404 for
    a concept that is not the course's."""
    _gate(body.user_id, request)
    enforce_abuse_limit(abuse_limits.LOOP_ACTION, body.user_id)
    _consume_pending(body.session_id, body.user_id)
    _, course_id = _session_scope(body.session_id, body.user_id)
    state = _load_loop_state(body.session_id)
    _require_chat(state)
    _require_teaching(state)
    _require_no_pending_feedback(state)
    name = _course_concept(body.user_id, course_id, body.node_id)
    now = _now_s()
    already = _already_open(body.user_id, state, now)
    if already is not None:
        return _open_view(body.user_id, state, already)

    def activate(st: dict, out: dict) -> None:
        _activate_chat_check(st, out, body.user_id, course_id, body.node_id, body.session_id, now)

    trial: dict = {}
    activate(state, trial)
    if trial.get("qh") is not None and not trial.get("open"):
        _novice_pause(body.user_id, request, state, trial["qh"])  # spec §3.5
    out: dict = {}
    saved = _update_loop_state(body.session_id, lambda st: activate(st, out))
    if out.get("pending_grade"):
        return {"outcome": PENDING_GRADE, "phase": "check", "pending_grade": out["pending_grade"]}
    qh = out.get("qh")
    if qh is None:
        return {"outcome": NO_CHECK, "phase": "teach", "check": None, "node_id": body.node_id,
                "concept_name": name}
    item = get_check_item(saved["steps"][qh]["check_item_id"])
    pose = _pose_payload(item, worked_first=_worked_example_owed(body.user_id, saved, qh))
    if out.get("open"):
        node = saved["steps"][qh].get("node_id")
        return {"outcome": OPEN, "phase": "check", "check": pose, "node_id": node}
    _ledger(record_posed, body.user_id, qh, source="loop", session_id=body.session_id)  # A93
    varied_practice.note_posed(body.user_id, body.session_id, item)  # A141
    save_message(body.session_id, "assistant", pose["prompt"])
    return {"outcome": POSED, "phase": "check", "check": pose, "node_id": body.node_id, "concept_name": name,
            "checks_left": bool(out.get("checks_left"))}


def chat_check_skip(body: LoopChatCheckSkipBody, request: Request) -> dict:
    """Skip the chat's open quick check: it closes with no grade, no evidence
    and no mastery change, and the chat carries on in `teach`. The step stays
    keyed (never posed again this session), marked `skipped_at`. 409 outside a
    just-ask chat or for a check already graded or being graded; 404 when
    `question_hash` is not the chat's open quick check. Answers `{outcome:
    "skipped", phase: "teach"}`."""
    _gate(body.user_id, request)
    _session_scope(body.session_id, body.user_id)
    _require_chat(_load_loop_state(body.session_id))
    qh, now = body.question_hash, _now_s()

    def skip(doc: dict) -> None:
        _require_chat(doc)
        entry = _steps(doc).get(qh)
        if not isinstance(entry, dict) or entry.get(CHAT_CHECK_KEY) is not True or doc.get("current") != qh:
            raise HTTPException(status_code=404, detail=_NO_OPEN_CHECK)
        if (entry.get("graded_at") is not None or entry.get(_GRADING_CLAIM)
                or grade_checkpoint.KEY in entry):
            raise HTTPException(status_code=409, detail=_ALREADY_GRADED)
        entry["skipped_at"] = now
        doc["current"] = None

    _update_loop_state(body.session_id, skip, require_open=True, require_existing=True)
    return {"outcome": SKIPPED, "phase": "teach"}
