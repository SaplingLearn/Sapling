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
    "attempt_id": "rich-qa-cs-recursion-1",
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
}

# Parameters that locate an object but are not anyone's secret (a course in the
# public catalog). They fill out a path; on their own they never make a route
# an ownership probe.
CONTEXT_PARAMS: dict[str, str] = {
    "course_id": "rich-course-cs101",
    "sapling_course_id": "rich-course-cs101",
}
