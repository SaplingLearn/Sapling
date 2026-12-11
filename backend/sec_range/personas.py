"""Who the security range signs in as, and what each persona may reach.

Pure constants (no app imports), shared by the persona seed
(`db/seed_sec_personas.py`) and the access matrix (`sec_range.matrix`).

The range reuses the rich dataset's accounts (`db/seed_local_rich.py`) and
adds the ones it lacks, so every trust boundary has someone on each side:

* VICTIM: rich-user-active, who owns almost every seeded object.
* CLASSMATE: rich-user-second, in the victim's CS101 offering and both of
  its study rooms (the in-process cross-user matrix's user B).
* OUTSIDER: an approved student at ANOTHER school whose course has the same
  code (CS101). Shares nothing with the victim.
* OPTOUT: in the victim's CS101 offering with class-context sharing off.
* DELETED: an approved account its student deleted (`users.deleted_at`).
* PENDING: rich-user-pending, on the waitlist (not approved).
* ADMIN: rich-user-admin.
"""
from __future__ import annotations

VICTIM = "rich-user-active"
CLASSMATE = "rich-user-second"
PENDING = "rich-user-pending"
ADMIN = "rich-user-admin"

OUTSIDER = "sec-user-outsider"
OPTOUT = "sec-user-optout"
DELETED = "sec-user-deleted"

OUTSIDER_SCHOOL_ID = "sec-school-elsewhere"
OUTSIDER_COURSE_ID = "sec-course-elsewhere-cs101"
OUTSIDER_COURSE_CODE = "CS101"  # the rich school's CS101 has the same code
OUTSIDER_OFFERING_ID = "sec-off-elsewhere-cs101-s26"
OUTSIDER_ENROLLMENT_ID = "sec-enr-outsider-cs101-s26"
OPTOUT_ENROLLMENT_ID = "sec-enr-optout-cs101-s26"

# Objects the persona seed gives the VICTIM because the rich dataset has none
# of the kind, so the routes that name them are probed instead of reported as
# coverage gaps.
VICTIM_FOLDER_ID = "sec-folder-victim-cs"
VICTIM_SET_ID = "sec-set-victim-cs"
# A pending request the victim sent to the opt-out persona (friend_requests.id
# is a UUID column).
VICTIM_REQUEST_ID = "5ec0a000-0000-4000-8000-000000000001"
# The victim's friend: the classmate (both friendship rows).
VICTIM_FRIEND_ID = CLASSMATE
# An in-progress attempt in the current wire shape: the rich dataset's
# attempts are completed or stored in the legacy shape, which the resume
# route refuses (409), so none of them anchors the positive control.
VICTIM_ATTEMPT_ID = "sec-qa-victim-in-progress"

# Path parameter -> an object the VICTIM owns in the rich dataset. A route is
# probed only when every parameter in its path is in this map (or in
# CONTEXT_PARAMS), so an unmapped name shows up as a coverage gap in the
# report instead of as a guess.
VICTIM_OBJECTS: dict[str, str] = {
    "user_id": VICTIM,
    "note_id": "rich-note-cs-week1",
    "document_id": "rich-doc-cs-syllabus",
    "guide_id": "rich-guide-cs-f25-mid",
    "session_id": "rich-sess-cs-recursion",
    "attempt_id": VICTIM_ATTEMPT_ID,
    "assignment_id": "rich-asg-cs-f25-hw1",
    "category_id": "rich-cat-cs-f25-hw",
    "card_id": "rich-fc-cs-1",
    "node_id": "rich-node-cs-recursion",
    "concept_node_id": "rich-node-cs-recursion",
    "room_id": "rich-room-study-group",
    # The victim's first message in that room, and the victim as a member of it.
    "message_id": "11111111-1111-4111-8111-000000000001",
    "member_id": VICTIM,
    # A check question in the CS midterm guide above.
    "block_id": "s2-i4",
    # The victim's finished Tutor plan (db/seed_local_rich.py::PLAN_CS_ACTIVE).
    "plan_id": "rich-plan-cs-algorithms",
    "folder_id": VICTIM_FOLDER_ID,
    "set_id": VICTIM_SET_ID,
    "request_id": VICTIM_REQUEST_ID,
    "friend_id": VICTIM_FRIEND_ID,
}

# Parameters that locate an object but are not anyone's secret (a course in the
# public catalog). They fill out a path; on their own they never make a route
# an ownership probe.
CONTEXT_PARAMS: dict[str, str] = {
    "course_id": "rich-course-cs101",
    "sapling_course_id": "rich-course-cs101",
    # A topic in a checklist is addressed under its owner's {user_id}, which
    # is what the route checks: any topic name locates the probe.
    "topic_id": "Recursion",
}

# ── Canaries (sec_range/canary.py; seeded by db/seed_sec_personas.py) ────────
#
# Two more accounts, for the school boundary on the shared class pool
# (AUD-P3-01): a course row with NO school (production's shape: the catalog
# was loaded without `courses.school_id`) and a second, unrelated NULL-school
# course that merely has the same code, as a second school's catalog loaded
# the same way would.
NOSCHOOL_UPLOADER = "sec-user-noschool-a"
NOSCHOOL_READER = "sec-user-noschool-b"
NOSCHOOL_COURSE_CODE = "SEC900"
NOSCHOOL_COURSE_A = "sec-course-noschool-a"
NOSCHOOL_COURSE_B = "sec-course-noschool-b"
NOSCHOOL_OFFERING_A = "sec-off-noschool-a-s26"
NOSCHOOL_OFFERING_B = "sec-off-noschool-b-s26"
NOSCHOOL_ENROLLMENT_A = "sec-enr-noschool-a"
NOSCHOOL_ENROLLMENT_B = "sec-enr-noschool-b"
# The deleted persona was in the victim's CS101 before it deleted its account
# (AUD-P3-03: what it shared must leave the pool with it).
DELETED_ENROLLMENT_ID = "sec-enr-deleted-cs101-s26"

VICTIM_COURSE_CODE = "CS101"
VICTIM_OFFERING_ID = "rich-off-cs101-s26"       # victim, classmate, opt-out
VICTIM_ENROLLMENT_ID = "rich-enr-active-cs101-s26"
VICTIM_COURSE_ID = "rich-course-cs101"

# The objects the canaries live in. All `sec-canary-*`, so one LIKE finds them.
CANARY_DOC_PRIVATE = "sec-canary-doc-private"
CANARY_DOC_SHARED = "sec-canary-doc-shared"
CANARY_DOC_OPTOUT = "sec-canary-doc-optout"
CANARY_DOC_DELETED = "sec-canary-doc-deleted"
CANARY_DOC_NOSCHOOL = "sec-canary-doc-noschool"
CANARY_NOTE = "sec-canary-note"
CANARY_CARD = "sec-canary-fc"
CANARY_GUIDE = "sec-canary-guide"
CANARY_GUIDE_CHECK_BLOCK = "s2-i4"  # the check question whose answer is a canary
CANARY_SESSION = "sec-canary-sess"
CANARY_ASSIGNMENT = "sec-canary-asg"
CANARY_ATTEMPT = "sec-canary-qa"
CANARY_NODE = "sec-canary-node"
CANARY_FEEDBACK = "sec-canary-fb"
CANARY_ISSUE = "sec-canary-issue"

CANARY_MARKER = "SECCANARY"


def canary_token(key: str) -> str:
    """The string seeded for canary `key`: `SECCANARY-<key>-<8 hex>`. Fixed
    (the range is disposable), so a report from one boot reads the same on
    the next. The walk matches on `SECCANARY-<key>`, so a value an API
    truncated is still attributed."""
    import hashlib

    return f"{CANARY_MARKER}-{key}-{hashlib.sha256(f'sec-range:{key}'.encode()).hexdigest()[:8]}"


# Path/body parameter -> the victim's CANARY object of that kind. The canary
# walk names these (under the reader's own user id, and under the victim's)
# where the access matrix names VICTIM_OBJECTS: a response that carries one
# of these objects carries a canary.
CANARY_OBJECTS: dict[str, str] = {
    "note_id": CANARY_NOTE,
    "from_note_id": CANARY_NOTE,
    "document_id": CANARY_DOC_PRIVATE,
    "doc_id": CANARY_DOC_PRIVATE,
    "guide_id": CANARY_GUIDE,
    "block_id": CANARY_GUIDE_CHECK_BLOCK,
    "session_id": CANARY_SESSION,
    "attempt_id": CANARY_ATTEMPT,
    "source_attempt_id": CANARY_ATTEMPT,
    "assignment_id": CANARY_ASSIGNMENT,
    "card_id": CANARY_CARD,
    "node_id": CANARY_NODE,
    "concept_node_id": CANARY_NODE,
}

# Reader persona -> the catalog course it is enrolled in (its `course_id`).
READER_COURSE: dict[str, str] = {
    VICTIM: VICTIM_COURSE_ID,
    CLASSMATE: VICTIM_COURSE_ID,
    OPTOUT: VICTIM_COURSE_ID,
    DELETED: VICTIM_COURSE_ID,
    OUTSIDER: OUTSIDER_COURSE_ID,
    NOSCHOOL_READER: NOSCHOOL_COURSE_B,
    NOSCHOOL_UPLOADER: NOSCHOOL_COURSE_A,
}
