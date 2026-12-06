"""`tutor_artifacts`: the lesson artifacts the Tutor made for a student
(learning-loop spec §13 A154), and the references to a deck, a practice set or
a study guide made in a chat (the kinds `kinds.STORED` names). The request
path's only reader and writer of the table. `title`, `topic` and `content` are 🔒
columns sealed to the row id, which is minted here before the insert."""
from __future__ import annotations

import asyncio
import uuid

from db.connection import table
from services import encryption
from services.tutor_artifacts import kinds
from services.tutor_artifacts.errors import TutorArtifactError

TABLE = "tutor_artifacts"
#: A course holds a shelf of artifacts, not an archive: past this a student
#: deletes one before making another.
PER_COURSE_MAX = 60
_COLUMNS = "id,user_id,course_id,session_id,kind,title,topic,content,created_at"


def _bind(column: str, artifact_id: str):
    return encryption.bind(TABLE, column, {"id": artifact_id})


def public(row: dict) -> dict:
    """A row as the pane reads it, in the clear."""
    aid = row["id"]
    return {
        "id": aid,
        "course_id": row.get("course_id"),
        "session_id": row.get("session_id"),
        "kind": row.get("kind"),
        "title": encryption.decrypt_if_present(row.get("title"), bind=_bind("title", aid)) or "",
        "topic": encryption.decrypt_if_present(row.get("topic"), bind=_bind("topic", aid)) or "",
        "content": encryption.decrypt_json_column(row.get("content"), bind=_bind("content", aid)) or {},
        "created_at": row.get("created_at"),
    }


def list_artifacts(user_id: str, course_id: str) -> list[dict]:
    """The student's artifacts for one course, newest first. A kind whose
    section is hidden from them (`kinds.hidden_kinds`: a deck while Study is,
    a practice set while Quiz is) is left out, and never decrypted."""
    rows = table(TABLE).select(_COLUMNS, filters={"user_id": f"eq.{user_id}", "course_id": f"eq.{course_id}"},
                               order="created_at.desc", limit=PER_COURSE_MAX) or []
    off = kinds.hidden_kinds(user_id) if rows else frozenset()
    return [public(r) for r in rows if r.get("kind") not in off]


async def akinds_by_session(user_id: str, session_ids: list[str]) -> dict[str, list[str]]:
    """session id -> the kinds of the artifacts made in it, oldest first. Reads
    the plaintext `session_id`/`kind` columns only (nothing is decrypted). A
    kind whose section is hidden from the student is left out, as the list
    leaves it out (the session line never names a deck while Study is hidden)."""
    ids = [s for s in dict.fromkeys(session_ids) if s]
    if not ids:
        return {}
    rows = await table(TABLE).aselect(
        "session_id,kind",
        filters={"user_id": f"eq.{user_id}", "session_id": f"in.({','.join(ids)})"},
        order="created_at.asc",
    ) or []
    off = await asyncio.to_thread(kinds.hidden_kinds, user_id) if rows else frozenset()
    out: dict[str, list[str]] = {}
    for row in rows:
        if row.get("session_id") and row.get("kind") and row["kind"] not in off:
            out.setdefault(row["session_id"], []).append(row["kind"])
    return out


def assert_room(user_id: str, course_id: str) -> None:
    held = table(TABLE).select("id", filters={"user_id": f"eq.{user_id}", "course_id": f"eq.{course_id}"},
                               limit=PER_COURSE_MAX + 1) or []
    if len(held) >= PER_COURSE_MAX:
        raise TutorArtifactError(409, "This course has a full shelf of artifacts. Delete one to make another.")


def create(user_id: str, *, course_id: str, session_id: str | None, kind: str, title: str, topic: str, content: dict) -> dict:
    if kind not in kinds.STORED:
        raise TutorArtifactError(422, "Unknown artifact")
    aid = str(uuid.uuid4())
    row = {
        "id": aid,
        "user_id": user_id,
        "course_id": course_id,
        "session_id": session_id,
        "kind": kind,
        "title": encryption.encrypt_if_present(title, bind=_bind("title", aid)),
        "topic": encryption.encrypt_if_present(topic, bind=_bind("topic", aid)),
        "content": encryption.encrypt_json(content, bind=_bind("content", aid)),
    }
    saved = table(TABLE).insert(row) or [row]
    return public({**row, **(saved[0] if isinstance(saved, list) and saved else {})})


def owned(user_id: str, artifact_id: str) -> dict:
    """The student's own row, in the clear (404 for anyone else's or none)."""
    rows = table(TABLE).select(_COLUMNS, filters={"id": f"eq.{artifact_id}"}, limit=1) or []
    if not rows or rows[0].get("user_id") != user_id:
        raise TutorArtifactError(404, "Artifact not found")
    return public(rows[0])


def set_content(user_id: str, row: dict, content: dict) -> dict:
    """The student's `row` (as `owned` read it) with its content replaced, sealed to its id."""
    aid = row["id"]
    sealed = encryption.encrypt_json(content, bind=_bind("content", aid))
    table(TABLE).update({"content": sealed}, filters={"id": f"eq.{aid}", "user_id": f"eq.{user_id}"})
    return {**row, "content": content}


def delete(user_id: str, artifact_id: str) -> None:
    rows = table(TABLE).select("id,user_id", filters={"id": f"eq.{artifact_id}"}, limit=1) or []
    if not rows or rows[0].get("user_id") != user_id:
        raise TutorArtifactError(404, "Artifact not found")
    table(TABLE).delete(filters={"id": f"eq.{artifact_id}", "user_id": f"eq.{user_id}"})
