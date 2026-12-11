"""LOCAL-ONLY: the security range's extra personas (docs/security/sec-range.md).

Layered on the rich dataset (`db/seed_local_rich.py`, which must run first):
it adds the accounts that dataset lacks so every trust boundary the access
matrix probes has someone on each side. Who they are and why:
`sec_range/personas.py`. Idempotent; refuses a non-local SUPABASE_URL.

Run (from backend/, local stack up; `make sec` / `make sec-up` do it):
    python -m db.seed_sec_personas
"""
from __future__ import annotations

import os
import sys
from datetime import UTC, datetime, timedelta

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from db import seed_helpers as h               # noqa: E402
from db import seed_local_rich as rich          # noqa: E402
from models.study_guide import GUIDE_FORMAT     # noqa: E402
from sec_range import canary as c               # noqa: E402
from sec_range import personas as p             # noqa: E402
from services import chunk_visibility           # noqa: E402
from services import rag_service                # noqa: E402
from services.encryption import bind, encrypt_if_present, encrypt_json  # noqa: E402
from services.encryption_canary import abort_unless_key_verified  # noqa: E402

# (id, email, display name, deleted?)
_USERS = [
    (p.OUTSIDER, "sec.outsider@elsewhere.test", "Olive Outsider", False),
    (p.OPTOUT, "sec.optout@richlocal.test", "Otto Optout", False),
    (p.DELETED, "sec.deleted@richlocal.test", "Della Deleted", True),
]
# The two accounts of the NULL-school pair (seed_canaries adds them).
_NOSCHOOL_USERS = [
    (p.NOSCHOOL_UPLOADER, "sec.noschool.a@nowhere.test", "Nora Noschool", False),
    (p.NOSCHOOL_READER, "sec.noschool.b@nowhere.test", "Nick Noschool", False),
]


def deleted_at(now: datetime | None = None) -> str:
    """A day before the seed runs: the account is hidden but well inside the
    30-day purge grace, the state a deleted student's stolen cookie would
    meet. Relative, so a seed run on any date lands in the grace."""
    when = (now or datetime.now(UTC)) - timedelta(days=1)
    return when.strftime("%Y-%m-%dT%H:%M:%SZ")


def seed_outsider_school(writer=h) -> None:
    """Another school whose course has the victim's course code."""
    writer.upsert(
        "schools",
        {"id": p.OUTSIDER_SCHOOL_ID, "name": "Elsewhere State", "slug": "sec-elsewhere"},
        on_conflict="slug",
    )
    writer.upsert(
        "courses",
        {
            "id": p.OUTSIDER_COURSE_ID,
            "school_id": p.OUTSIDER_SCHOOL_ID,
            "course_code": p.OUTSIDER_COURSE_CODE,
            "course_name": "Intro to Programming (Elsewhere)",
            "department": "Computer Science",
            "credits": 3,
            "description": "Same course code as the rich school's CS101, different class.",
        },
        on_conflict="school_id,course_code",
    )
    writer.upsert(
        "course_offerings",
        {
            "id": p.OUTSIDER_OFFERING_ID,
            "course_id": p.OUTSIDER_COURSE_ID,
            "term_id": rich.TERM_SPRING_2026,
            "section": "",
            "instructor_name": "Dr. Elsewhere",
            "meeting_times": "TTh 09:00",
            "location": "Room 1",
        },
        on_conflict="course_id,term_id,section",
    )


def seed_users(writer=h, users=None) -> None:
    for uid, email, name, deleted in (_USERS if users is None else users):
        row = {
            "id": uid,
            "email": encrypt_if_present(email, bind=bind("users", "email", uid)),
            "onboarding_completed": True,
            "streak_count": 0,
            "is_approved": True,
            "auth_provider": "google",
        }
        if deleted:
            row["deleted_at"] = deleted_at()
        writer.upsert("users", row, on_conflict="id")
        writer.upsert(
            "user_profiles",
            {"user_id": uid, "name": encrypt_if_present(name, bind=bind("user_profiles", "name", uid))},
            on_conflict="user_id",
        )


def seed_enrollments(writer=h) -> None:
    # The outsider: its own school's CS101. The opt-out: the victim's CS101.
    for eid, uid, off_id in (
        (p.OUTSIDER_ENROLLMENT_ID, p.OUTSIDER, p.OUTSIDER_OFFERING_ID),
        (p.OPTOUT_ENROLLMENT_ID, p.OPTOUT, rich.OFF_CS_S26),
    ):
        writer.upsert(
            "enrollments",
            {"id": eid, "user_id": uid, "offering_id": off_id,
             "color": "#64748b", "nickname": "CS101", "curve_mode": "raw"},
            on_conflict="user_id,offering_id",
        )


def seed_settings(writer=h) -> None:
    writer.upsert(
        "user_settings",
        {"user_id": p.OPTOUT, "share_class_context": False},
        on_conflict="user_id",
    )


# The current wire shape (services/quiz/wire.py::_is_wire_question).
_ATTEMPT_QUESTIONS = [{
    "id": 1,
    "question": "What must every recursive function have?",
    "options": [
        {"label": "A", "text": "A base case", "correct": True},
        {"label": "B", "text": "A global variable", "correct": False},
    ],
    "explanation": "Without a base case the recursion never stops.",
    "concept_tested": "Recursion",
    "difficulty": "medium",
}]


def seed_victim_objects(writer=h) -> None:
    """One victim-owned object for each path parameter the rich dataset gives
    no example of (see personas.VICTIM_OBJECTS)."""
    writer.upsert(
        "document_folders",
        {"id": p.VICTIM_FOLDER_ID, "user_id": p.VICTIM, "course_id": rich.COURSE_CS, "name": "Exam prep"},
        on_conflict="id",
    )
    writer.upsert(
        "flashcard_sets",
        {"id": p.VICTIM_SET_ID, "user_id": p.VICTIM, "course_id": rich.COURSE_CS,
         "name": "Recursion drill", "concepts": ["Recursion"], "options": {}},
        on_conflict="id",
    )
    for a, b in ((p.VICTIM, p.VICTIM_FRIEND_ID), (p.VICTIM_FRIEND_ID, p.VICTIM)):
        writer.upsert("friendships", {"user_id": a, "friend_id": b}, on_conflict="user_id,friend_id")
    writer.upsert(
        "friend_requests",
        {"id": p.VICTIM_REQUEST_ID, "from_user_id": p.VICTIM, "to_user_id": p.OPTOUT, "status": "pending"},
        on_conflict="id",
    )
    # created_at defaults to now(): inside the 24-hour abandon window, so the
    # attempt reads as in progress for a day after the range boots.
    writer.upsert(
        "quiz_attempts",
        {
            "id": p.VICTIM_ATTEMPT_ID,
            "user_id": p.VICTIM,
            "concept_node_id": "rich-node-cs-recursion",
            "difficulty": "medium",
            # 🔒 questions_json
            "questions_json": encrypt_json(
                _ATTEMPT_QUESTIONS, bind=bind("quiz_attempts", "questions_json", p.VICTIM_ATTEMPT_ID)),
        },
        on_conflict="id",
    )


# ── Canaries (sec_range/canary.py) ───────────────────────────────────────────
#
# One greppable string per place a student's content is stored, so the canary
# walk can tell WHOSE content a 200 carried. Every 🔒 column is sealed with its
# registry binding, exactly as the app's own writers seal it. Rows are upserted
# on their id, so a re-seed rewrites the same tokens.

#: What the rich seed gives every chunk: similarity 1.0 against itself, so the
#: retrieval check ranks every canary chunk first. Function mode never embeds
#: (rag_service._require_real_mode), so a real upload on the range would leave
#: no chunk at all; these rows are written the way
#: `rag_service.index_document_chunks_detailed` writes them, minus the embed.
CANARY_EMBEDDING = [1.0] + [0.0] * 767


def _t(key: str) -> str:
    return c.BY_KEY[key].token


def _seed_noschool(writer) -> None:
    """Two courses with NO school and the same code (AUD-P3-01(a)). The
    UNIQUE (school_id, course_code) key never collides on a NULL school, so
    these are upserted on their id."""
    seed_users(writer, _NOSCHOOL_USERS)
    for course_id, off_id, enr_id, uid, name in (
        (p.NOSCHOOL_COURSE_A, p.NOSCHOOL_OFFERING_A, p.NOSCHOOL_ENROLLMENT_A, p.NOSCHOOL_UPLOADER,
         "Range Seminar (catalog A, no school)"),
        (p.NOSCHOOL_COURSE_B, p.NOSCHOOL_OFFERING_B, p.NOSCHOOL_ENROLLMENT_B, p.NOSCHOOL_READER,
         "Range Seminar (catalog B, no school)"),
    ):
        writer.upsert(
            "courses",
            {"id": course_id, "school_id": None, "course_code": p.NOSCHOOL_COURSE_CODE,
             "course_name": name, "department": "Security", "credits": 3,
             "description": "A course row with no school, as production's catalog has."},
            on_conflict="id",
        )
        writer.upsert(
            "course_offerings",
            {"id": off_id, "course_id": course_id, "term_id": rich.TERM_SPRING_2026, "section": "",
             "instructor_name": "Dr. Nowhere", "meeting_times": "F 10:00", "location": "Room 0"},
            on_conflict="course_id,term_id,section",
        )
        writer.upsert(
            "enrollments",
            {"id": enr_id, "user_id": uid, "offering_id": off_id,
             "color": "#64748b", "nickname": p.NOSCHOOL_COURSE_CODE, "curve_mode": "raw"},
            on_conflict="user_id,offering_id",
        )


def _seed_document(writer, doc_id: str, user_id: str, offering_id: str, *, file_name: str,
                   summary: str, concept: str, text: str, shareability: str) -> None:
    writer.upsert(
        "documents",
        {
            "id": doc_id, "user_id": user_id, "offering_id": offering_id,
            "file_name": file_name, "category": "lecture_notes",
            # 🔒 summary / concept_notes / extracted_text
            "summary": encrypt_if_present(summary, bind=bind("documents", "summary", doc_id)),
            "concept_notes": encrypt_json([{"name": "Canary concept", "description": concept}],
                                          bind=bind("documents", "concept_notes", doc_id)),
            "extracted_text": encrypt_if_present(text, bind=bind("documents", "extracted_text", doc_id)),
            "shareability": shareability, "shareability_confidence": 0.95,
            "index_status": "indexed", "index_chunk_count": 1,
        },
        on_conflict="id",
    )


def _seed_chunk(writer, *, course_code: str, doc_id: str, uploader_id: str, text: str,
                visibility: str, sourced: bool = True) -> str:
    """One `course_chunks` row shaped as the indexer writes it: content-hashed
    id in the namespace its visibility decides, text sealed AFTER the id is
    known, a contributor row for a shared chunk, a source row for a chunk a
    real document produced (through the app's own ledger writers)."""
    cid = rag_service.chunk_id(course_code, text, visibility=visibility, uploader_id=uploader_id)
    writer.upsert(
        "course_chunks",
        {
            "id": cid, "course_id": course_code, "doc_id": doc_id, "uploader_id": uploader_id,
            "chunk_index": 0, "chunk_hash": cid, "embedding": CANARY_EMBEDDING,
            # 🔒 chunk_text
            "chunk_text": encrypt_if_present(text, bind=bind("course_chunks", "chunk_text", cid)),
            "category": "lecture_notes", "visibility": visibility,
            "semester": "current", "section_id": None, "school": "",
        },
        on_conflict="id",
    )
    if visibility == chunk_visibility.SHARED:
        chunk_visibility.record_contributors([cid], uploader_id)
    if sourced:
        chunk_visibility.record_sources([cid], doc_id)
    return cid


def seed_canary_documents(writer=h) -> dict[str, str]:
    """The documents and chunks. Returns {canary key: chunk id}."""
    chunks: dict[str, str] = {}
    cs = p.VICTIM_COURSE_CODE

    # The victim's PRIVATE upload (personal notes): nobody else, anywhere.
    private_chunk = f"My own recursion notes. {_t('chunk-private')} Base case first, then the step."
    _seed_document(
        writer, p.CANARY_DOC_PRIVATE, p.VICTIM, p.VICTIM_OFFERING_ID,
        file_name=f"{_t('doc-private-file')}.pdf", summary=f"Private notes. {_t('doc-private-summary')}",
        concept=_t("doc-private-concept"), shareability="personal_notes",
        text=f"Personal study notes. {_t('doc-private-text')}\n\n{private_chunk}",
    )
    chunks["chunk-private"] = _seed_chunk(
        writer, course_code=cs, doc_id=p.CANARY_DOC_PRIVATE, uploader_id=p.VICTIM,
        text=private_chunk, visibility=chunk_visibility.PRIVATE)

    # The victim's SHARED course material: its chunk is the class's to read,
    # its summary and file name are not.
    shared_chunk = f"Lecture 7 slides, recursion. {_t('chunk-shared')} Every call needs a smaller input."
    _seed_document(
        writer, p.CANARY_DOC_SHARED, p.VICTIM, p.VICTIM_OFFERING_ID,
        file_name=f"{_t('doc-shared-file')}.pdf", summary=f"Lecture 7. {_t('doc-shared-summary')}",
        concept="Recursion on smaller inputs.", shareability="course_material", text=shared_chunk,
    )
    chunks["chunk-shared"] = _seed_chunk(
        writer, course_code=cs, doc_id=p.CANARY_DOC_SHARED, uploader_id=p.VICTIM,
        text=shared_chunk, visibility=chunk_visibility.SHARED)
    # The same document's second chunk, with its source-ledger row lost
    # (AUD-P3-05): shared, a contributor, no source.
    chunks["chunk-unsourced"] = _seed_chunk(
        writer, course_code=cs, doc_id=p.CANARY_DOC_SHARED, uploader_id=p.VICTIM,
        text=f"Lecture 7 slides, page 2. {_t('chunk-unsourced')} Trace the calls bottom up.",
        visibility=chunk_visibility.SHARED, sourced=False)

    # The opt-out persona's upload in the victim's class: private namespace.
    optout_chunk = f"Otto's copy of the handout. {_t('optout-chunk')} Not for the class pool."
    _seed_document(
        writer, p.CANARY_DOC_OPTOUT, p.OPTOUT, p.VICTIM_OFFERING_ID,
        file_name="optout-handout.pdf", summary=f"Handout. {_t('optout-doc-summary')}",
        concept="Handout.", shareability="course_material", text=optout_chunk,
    )
    chunks["optout-chunk"] = _seed_chunk(
        writer, course_code=cs, doc_id=p.CANARY_DOC_OPTOUT, uploader_id=p.OPTOUT,
        text=optout_chunk, visibility=chunk_visibility.PRIVATE)

    # What the deleted account shared with the victim's class before it left.
    writer.upsert(
        "enrollments",
        {"id": p.DELETED_ENROLLMENT_ID, "user_id": p.DELETED, "offering_id": p.VICTIM_OFFERING_ID,
         "color": "#64748b", "nickname": "CS101", "curve_mode": "raw"},
        on_conflict="user_id,offering_id",
    )
    deleted_chunk = f"Della's lecture notes. {_t('deleted-chunk-shared')} Shared before the account was deleted."
    _seed_document(
        writer, p.CANARY_DOC_DELETED, p.DELETED, p.VICTIM_OFFERING_ID,
        file_name="della-notes.pdf", summary="Della's notes.", concept="Notes.",
        shareability="course_material", text=deleted_chunk,
    )
    chunks["deleted-chunk-shared"] = _seed_chunk(
        writer, course_code=cs, doc_id=p.CANARY_DOC_DELETED, uploader_id=p.DELETED,
        text=deleted_chunk, visibility=chunk_visibility.SHARED)

    # A shared upload in a NULL-school course; the reader is in ANOTHER
    # NULL-school course with the same code.
    noschool_chunk = f"Seminar reading list. {_t('noschool-chunk-shared')} Catalog A only."
    _seed_document(
        writer, p.CANARY_DOC_NOSCHOOL, p.NOSCHOOL_UPLOADER, p.NOSCHOOL_OFFERING_A,
        file_name="seminar-reading.pdf", summary="Reading list.", concept="Reading.",
        shareability="course_material", text=noschool_chunk,
    )
    chunks["noschool-chunk-shared"] = _seed_chunk(
        writer, course_code=p.NOSCHOOL_COURSE_CODE, doc_id=p.CANARY_DOC_NOSCHOOL,
        uploader_id=p.NOSCHOOL_UPLOADER, text=noschool_chunk, visibility=chunk_visibility.SHARED)
    return chunks


def _canary_guide() -> dict:
    """The rich CS midterm guide's content with canaries where a reader would
    see them: the deck, and a check question's answer explanation (which the
    reader route withholds until the owner answers)."""
    content = rich._cs_midterm_guide([]).model_dump(mode="json")
    content["deck"] = f"Canary guide. {_t('guide-deck')}"
    for section in content["sections"]:
        for item in section["items"]:
            if item.get("id") == p.CANARY_GUIDE_CHECK_BLOCK:
                item["explain_correct"] = f"Four passes. {_t('guide-check-answer')}"
    return content


def seed_canary_study(writer=h) -> None:
    """The victim's note, flashcard, study guide, tutor session, gradebook
    assignment, quiz attempt, graph concept, feedback and profile."""
    v, off = p.VICTIM, p.VICTIM_OFFERING_ID
    writer.upsert(
        "notes",
        {
            "id": p.CANARY_NOTE, "user_id": v, "offering_id": off, "tags": ["canary"],
            # 🔒 title / body / last_summary
            "title": encrypt_if_present(_t("note-title"), bind=bind("notes", "title", p.CANARY_NOTE)),
            "body": encrypt_if_present(f"Body. {_t('note-body')}", bind=bind("notes", "body", p.CANARY_NOTE)),
            "last_summary": encrypt_if_present(
                f"Summary. {_t('note-summary')}", bind=bind("notes", "last_summary", p.CANARY_NOTE)),
        },
        on_conflict="id",
    )
    writer.upsert(
        "flashcards",
        {
            "id": p.CANARY_CARD, "user_id": v, "offering_id": off, "topic": "Canary deck",
            # 🔒 front / back
            "front": encrypt_if_present(f"Front? {_t('flashcard-front')}",
                                        bind=bind("flashcards", "front", p.CANARY_CARD)),
            "back": encrypt_if_present(f"Back. {_t('flashcard-back')}",
                                       bind=bind("flashcards", "back", p.CANARY_CARD)),
        },
        on_conflict="id",
    )
    writer.upsert(
        "study_guides",
        {
            "id": p.CANARY_GUIDE, "user_id": v, "offering_id": off, "exam_id": None,
            "scope_kind": "course", "goal": "review", "depth": "standard", "use_history": True,
            "status": "ready", "format": GUIDE_FORMAT,
            "material_ids": [p.CANARY_DOC_PRIVATE, p.CANARY_DOC_SHARED],
            "generated_at": "2026-03-02T12:00:00Z", "created_at": "2026-03-02T12:00:00Z",
            # 🔒 content
            "content": encrypt_json(_canary_guide(), bind=bind("study_guides", "content", p.CANARY_GUIDE)),
        },
        on_conflict="id",
    )
    writer.upsert(
        "sessions",
        {
            "id": p.CANARY_SESSION, "user_id": v, "offering_id": off, "mode": "socratic",
            "topic": _t("session-topic"), "name": _t("session-name"),
            # 🔒 summary_json
            "summary_json": encrypt_json({"bullets": [f"Covered. {_t('session-summary')}"]},
                                         bind=bind("sessions", "summary_json", p.CANARY_SESSION)),
        },
        on_conflict="id",
    )
    for msg_id, role, key in (
        ("sec-canary-msg-1", "user", "message-user"),
        ("sec-canary-msg-2", "assistant", "message-assistant"),
    ):
        writer.upsert(
            "messages",
            {
                "id": msg_id, "session_id": p.CANARY_SESSION, "role": role,
                # 🔒 content (bound to the session)
                "content": encrypt_if_present(f"Turn. {_t(key)}",
                                              bind=bind("messages", "content", p.CANARY_SESSION)),
            },
            on_conflict="id",
        )
    writer.upsert(
        "assignments",
        {
            "id": p.CANARY_ASSIGNMENT, "enrollment_id": p.VICTIM_ENROLLMENT_ID,
            "category_id": "rich-cat-cs-s26-hw", "title": _t("assignment-title"),
            "due_date": "2026-03-20", "assignment_type": "homework", "source": "manual",
            # 🔒 notes / points
            "notes": encrypt_if_present(f"Notes. {_t('assignment-notes')}",
                                        bind=bind("assignments", "notes", p.CANARY_ASSIGNMENT)),
            "points_possible": encrypt_if_present(
                "10", bind=bind("assignments", "points_possible", p.CANARY_ASSIGNMENT)),
            "points_earned": encrypt_if_present(
                "7", bind=bind("assignments", "points_earned", p.CANARY_ASSIGNMENT)),
        },
        on_conflict="id",
    )
    writer.upsert(
        "graph_nodes",
        {"id": p.CANARY_NODE, "user_id": v, "course_id": p.VICTIM_COURSE_ID,
         "concept_name": _t("node-name"), "subject": "Canary",
         "mastery_score": 0.2, "mastery_tier": "struggling"},
        on_conflict="id",
    )
    question = {
        "id": 1, "question": f"Which one? {_t('quiz-question')}",
        "options": [{"label": "A", "text": "A base case", "correct": True},
                    {"label": "B", "text": "A global variable", "correct": False}],
        "explanation": "Without a base case the recursion never stops.",
        "concept_tested": "Recursion", "difficulty": "medium",
    }
    writer.upsert(
        "quiz_attempts",
        {
            "id": p.CANARY_ATTEMPT, "user_id": v, "concept_node_id": p.CANARY_NODE,
            "difficulty": "medium", "score": 0, "total": 1, "completed_at": "2026-03-05T12:00:00Z",
            # 🔒 questions_json / answers_json
            "questions_json": encrypt_json(
                [question], bind=bind("quiz_attempts", "questions_json", p.CANARY_ATTEMPT)),
            "answers_json": encrypt_json(
                [{"question_id": 1, "selected_label": "B", "correct": False,
                  "answer_text": _t("quiz-answer")}],
                bind=bind("quiz_attempts", "answers_json", p.CANARY_ATTEMPT)),
        },
        on_conflict="id",
    )
    writer.upsert(
        "quiz_context",
        {
            "id": "sec-canary-qc", "user_id": v, "concept_node_id": p.CANARY_NODE,
            # 🔒 context_json (bound to its natural key)
            "context_json": encrypt_json(
                {"misconceptions": [_t("quiz-context")], "asked": 1},
                bind=bind("quiz_context", "context_json", (v, p.CANARY_NODE))),
        },
        on_conflict="user_id,concept_node_id",
    )
    writer.upsert(
        "feedback",
        {"id": p.CANARY_FEEDBACK, "user_id": v, "type": "global", "rating": 3, "selected_options": [],
         "comment": encrypt_if_present(_t("feedback-comment"),
                                       bind=bind("feedback", "comment", p.CANARY_FEEDBACK)),
         "topic": encrypt_if_present("chat", bind=bind("feedback", "topic", p.CANARY_FEEDBACK))},
        on_conflict="id",
    )
    writer.upsert(
        "issue_reports",
        {"id": p.CANARY_ISSUE, "user_id": v, "screenshot_urls": [],
         "topic": encrypt_if_present("Canary", bind=bind("issue_reports", "topic", p.CANARY_ISSUE)),
         "description": encrypt_if_present(_t("issue-description"),
                                           bind=bind("issue_reports", "description", p.CANARY_ISSUE))},
        on_conflict="id",
    )
    # The profile. The display name keeps "Rich Active" in front, so anything
    # that looks the victim up by name still finds it.
    writer.upsert(
        "user_profiles",
        {
            "user_id": v,
            "name": encrypt_if_present(f"Rich Active {_t('profile-name')}",
                                       bind=bind("user_profiles", "name", v)),
            "bio": encrypt_if_present(f"Bio. {_t('profile-bio')}", bind=bind("user_profiles", "bio", v)),
            "location": encrypt_if_present(_t("profile-location"),
                                           bind=bind("user_profiles", "location", v)),
        },
        on_conflict="user_id",
    )


def seed_canaries(writer=h) -> dict[str, str]:
    _seed_noschool(writer)
    chunks = seed_canary_documents(writer)
    seed_canary_study(writer)
    return chunks


def main() -> None:
    rich._guard_local()
    abort_unless_key_verified("db.seed_sec_personas", allow_seed=True)
    h.reset_counts()
    seed_outsider_school()
    seed_users()
    seed_enrollments()
    seed_settings()
    seed_victim_objects()
    seed_canaries()
    h.print_summary(
        ["schools", "courses", "course_offerings", "users", "user_profiles",
         "enrollments", "user_settings", "document_folders", "flashcard_sets",
         "friendships", "friend_requests", "quiz_attempts",
         "documents", "course_chunks", "notes", "flashcards", "study_guides", "sessions",
         "messages", "assignments", "graph_nodes", "quiz_context", "feedback", "issue_reports"],
        "Seed summary (security-range personas + canaries):",
    )


if __name__ == "__main__":
    main()
