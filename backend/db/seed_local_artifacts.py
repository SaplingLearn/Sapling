"""Every kind the Tutor's artifacts pane can show, on one LOCAL account's course.

    python -m db.seed_local_artifacts --user user_123 --course rich-course-cs101
    python -m db.seed_local_artifacts --user user_123 --course rich-course-cs101 --remove

The chat-first Tutor's artifacts pane
(frontend/src/components/learn/chat/artifacts/model.ts, `ArtifactKind`) is a
VIEW of rows that already exist. This script writes one realistic CS101 set of
those rows onto a developer's own account, so each kind's tile and opened view
can be looked at:

- flashcards ..... two decks (Hash Tables: 3 new cards, one made today; Trees:
                   5 reviewed cards), read by GET /api/flashcards/user/{id};
- notes .......... one note with a saved summary (services/notes_service.py),
                   read by GET /api/notes/user/{id}?course_id=;
- guide .......... one ready, course-scope study guide with five written
                   sections (services/study_guides/store.py), read by
                   GET /api/study-guide/{id}/guides;
- practice ....... four finished quizzes with mixed scores, read by
                   GET /api/quiz/attempts;
- mistakes ....... the wrong answers in those quizzes (their quiz_responses),
                   read by GET /api/learn/artifacts/{id}/mistakes;
- example, trace, diagram, sheet .. one each, validated against
                   models/tutor_artifact.py and stored by
                   services/tutor_artifacts/store.py::create, read by
                   GET /api/learn/artifacts/{id};
- material ....... a lecture (with page_count) and a syllabus, read by
                   GET /api/documents/user/{id};
- plan, summary, map .. built by the client from a LIVE loop session's state.
                   Two sessions: a CLOSED one (approved plan, graded steps, a
                   stored close through learning/session_close.py::store_close)
                   that the session list shows, and an OPEN one parked at the
                   plan step (a finished check-in), which is the only state the
                   client builds the plan, the map and, after Wrap up, the
                   summary from (a closed session opens as a read-only
                   transcript, with no artifacts pane).

The course's concepts and their mastery are the account's own graph and are
not written: the script refuses a course with no concepts on the account.

Re-runnable: every row it writes is either under a deterministic id that
starts with ``seedart-<user hash>-`` or carries a marker (the note's
``seed-local-artifacts`` tag, the guide's seeded lecture in ``material_ids``,
the lesson artifacts' seeded ``session_id``). A run first deletes what an
earlier run wrote, then writes it again; ``--remove`` only deletes.

LOCAL ONLY: refuses unless APP_ENV is local/test and SUPABASE_URL is a
loopback host, and aborts unless ENCRYPTION_KEY opens the database's key
canary. Every 🔒 column is sealed with the app's binding (services/encryption.py).
No model is called.
"""
from __future__ import annotations

import argparse
import asyncio
import hashlib
import os
import sys
import uuid
from datetime import datetime, timedelta, timezone

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from db import seed_helpers as h  # noqa: E402
from db.connection import table  # noqa: E402

#: The tag on the seeded note (notes.tags is plaintext).
NOTE_TAG = "seed-local-artifacts"
_NS = uuid.UUID("5d3c1f4e-8a5b-4b8e-9a51-7f0e2c6b9d10")

# ── Content ──────────────────────────────────────────────────────────────────

#: (deck topic, [(front, back, reviewed?, made today?)])
DECKS: list[tuple[str, list[tuple[str, str, bool, bool]]]] = [
    ("Hash Tables", [
        ("What does a hash function do?",
         "Maps a key to an index in the table's array of buckets.", False, False),
        ("What is a collision?",
         "Two different keys hash to the same bucket.", False, False),
        ("Average cost of a lookup in a hash table with chaining?",
         "O(1) on average, O(n) in the worst case when every key lands in one bucket.", False, True),
    ]),
    ("Trees", [
        ("What is a binary search tree?",
         "A binary tree where every left descendant is smaller and every right descendant is larger.",
         True, False),
        ("In-order traversal of a BST visits keys in what order?", "Sorted, ascending order.", True, False),
        ("Height of a balanced binary tree with n nodes?", "O(log n).", True, False),
        ("What is a leaf?", "A node with no children.", True, False),
        ("Worst-case search in an unbalanced BST?",
         "O(n): inserting sorted keys builds a tree shaped like a linked list.", True, False),
    ]),
]

NOTE_TITLE = "Lecture 9: linked lists vs arrays"
NOTE_BODY = """## Linked lists vs arrays

- An **array** keeps its elements side by side in memory, so `a[i]` is one address calculation: O(1).
- A **singly linked list** keeps each element in a node with a `next` pointer. Reaching the i-th node means
  walking i pointers: O(n).
- Inserting at the **front** of a linked list is O(1): make a node, point it at the old head, move `head`.
  Inserting at the front of an array is O(n): every element shifts right by one.
- Deleting a node needs a pointer to the node *before* it (or a doubly linked list).

### Watch out
- Lose the only pointer to a node and it leaks (no garbage collector in C).
- Always handle the empty list (`head == NULL`) before dereferencing `head->next`.
"""
NOTE_SUMMARY = ("Arrays give O(1) indexing but O(n) inserts at the front; singly linked lists give O(1) "
                "inserts at the head but O(n) access by position. Handle the empty list first.")

#: (key, file name, category, page_count, summary, extracted text)
MATERIALS = [
    ("lecture", "CS101 Lecture 9 - Linked Lists.pdf", "lecture_notes", 24,
     "Lecture 9: singly and doubly linked lists, insertion and deletion, and how they compare with arrays.",
     "Linked lists. A node holds a value and a pointer to the next node. Insertion at the head is O(1); "
     "access by index is O(n). Doubly linked lists keep a prev pointer so a node can be removed in O(1)."),
    ("syllabus", "CS101 Syllabus - Spring 2026.pdf", "syllabus", 6,
     "Course syllabus: weekly topics from variables to graphs, grading, and the exam schedule.",
     "Weeks 1-4 variables, control flow, functions. Weeks 5-8 pointers, recursion, Big-O. "
     "Weeks 9-12 linked lists, stacks and queues, hash tables, trees. Midterm in week 7, final in week 15."),
]

#: (concept name, difficulty, [(question, [options], correct index, chosen index, explanation)], hours ago)
QUIZZES = [
    ("Linked Lists", "medium", [
        ("What is the cost of inserting at the head of a singly linked list?",
         ["O(1)", "O(log n)", "O(n)", "O(n log n)"], 0, 0,
         "Make a node, point it at the old head and move head: a fixed number of steps."),
        ("What does the last node's next pointer hold?",
         ["Its own address", "NULL", "The head", "The previous node"], 1, 1,
         "NULL marks the end of the list."),
        ("To delete a node from a singly linked list you need a pointer to...",
         ["The node itself only", "The node before it", "The tail", "The head only"], 1, 0,
         "You must change the previous node's next pointer, so you need the node before it."),
        ("Accessing the i-th element of a linked list costs...",
         ["O(1)", "O(i)", "O(log i)", "O(1) amortised"], 1, 1,
         "You walk i pointers from the head."),
        ("What extra pointer does a doubly linked list node keep?",
         ["prev", "tail", "parent", "mid"], 0, 0,
         "prev points back to the previous node, so a node can unlink itself."),
    ], 3),
    ("Big-O Analysis", "medium", [
        ("Two nested loops, each running n times, do how much work?",
         ["O(n)", "O(2n)", "O(n^2)", "O(log n)"], 2, 1,
         "The inner body runs n times for each of n outer passes: n * n."),
        ("Binary search on a sorted array of n elements is...",
         ["O(n)", "O(log n)", "O(1)", "O(n log n)"], 1, 1,
         "Each comparison halves what is left."),
        ("Which grows fastest?",
         ["n^2", "n log n", "2^n", "n^3"], 2, 3,
         "An exponential outgrows every polynomial."),
        ("O(3n + 5) simplifies to...",
         ["O(3n)", "O(n)", "O(5)", "O(n + 5)"], 1, 1,
         "Drop constant factors and lower-order terms."),
        ("A loop where i doubles each pass until it reaches n runs...",
         ["O(n) times", "O(log n) times", "O(n^2) times", "O(1) times"], 1, 0,
         "Doubling reaches n after log2(n) passes."),
    ], 27),
    ("Recursion", "easy", [
        ("What stops a recursive function from calling itself forever?",
         ["A loop", "A base case", "A global variable", "The stack"], 1, 1,
         "The base case returns without recursing."),
        ("What does fact(0) return in the usual definition?",
         ["0", "1", "Undefined", "-1"], 1, 1, "0! is defined as 1, which is the base case."),
        ("Each recursive call gets its own...",
         ["Heap", "Stack frame", "Global copy", "Thread"], 1, 1,
         "Each call pushes a frame holding its own parameters and locals."),
        ("Too many nested calls cause a...",
         ["Stack overflow", "Heap leak", "Syntax error", "Race"], 0, 0,
         "Every frame takes stack space, and the stack is finite."),
    ], 50),
    ("Stacks and Queues", "medium", [
        ("A stack removes the element that was...",
         ["Added first", "Added last", "Smallest", "In the middle"], 1, 1, "Last in, first out."),
        ("A queue removes the element that was...",
         ["Added first", "Added last", "Largest", "Random"], 0, 2, "First in, first out."),
        ("Which structure checks balanced parentheses?",
         ["Queue", "Stack", "Hash table", "Heap"], 1, 1,
         "Push each opener and pop on each closer: the last opened must close first."),
        ("Enqueue on a linked-list queue with a tail pointer costs...",
         ["O(1)", "O(n)", "O(log n)", "O(n^2)"], 0, 0, "Link the new node after the tail and move the tail."),
    ], 75),
]

#: The lesson artifacts' bodies, in models/tutor_artifact.py's shapes.
LESSONS: list[tuple[str, str, str, dict]] = [
    ("example", "Big-O of a nested loop", "Big-O Analysis", {
        "problem": "How many times does the inner statement run?\n\nfor (i = 0; i < n; i++)\n"
                   "  for (j = i; j < n; j++)\n    count++;",
        "steps": [
            {"title": "Count the inner loop for one i", "math": "n - i",
             "why": "j starts at i and stops before n, so the body runs n - i times."},
            {"title": "Add up every pass of the outer loop", "math": "n + (n-1) + ... + 1",
             "why": "i goes from 0 to n - 1, so the inner counts are n, n - 1, down to 1."},
            {"title": "Use the arithmetic series", "math": "n(n+1)/2",
             "why": "The sum of 1 to n is n(n+1)/2."},
            {"title": "Keep the dominant term", "math": "O(n^2)",
             "why": "n(n+1)/2 = n^2/2 + n/2; drop the constant and the lower-order term."},
        ],
        "result": "The body runs n(n+1)/2 times, which is O(n^2).",
    }),
    ("trace", "Step through fact(3)", "Recursion", {
        "code": "int fact(int n) {\n  if (n == 0)\n    return 1;\n  return n * fact(n - 1);\n}",
        "tags": {"1": "base case", "3": "recursive step"},
        "steps": [
            {"line": 3, "caption": "fact(3) is not the base case, so it calls fact(2) and waits.",
             "frames": [{"call": "fact(3)", "state": "waiting"}, {"call": "fact(2)", "state": "running"}]},
            {"line": 3, "caption": "fact(2) calls fact(1) and waits too.",
             "frames": [{"call": "fact(3)", "state": "waiting"}, {"call": "fact(2)", "state": "waiting"},
                        {"call": "fact(1)", "state": "running"}]},
            {"line": 3, "caption": "fact(1) calls fact(0): four frames are on the stack now.",
             "frames": [{"call": "fact(3)", "state": "waiting"}, {"call": "fact(2)", "state": "waiting"},
                        {"call": "fact(1)", "state": "waiting"}, {"call": "fact(0)", "state": "running"}]},
            {"line": 2, "caption": "fact(0) hits the base case and returns 1.",
             "frames": [{"call": "fact(3)", "state": "waiting"}, {"call": "fact(2)", "state": "waiting"},
                        {"call": "fact(1)", "state": "waiting"},
                        {"call": "fact(0)", "state": "returned", "value": "1"}]},
            {"line": 3, "caption": "fact(1) returns 1 * 1 = 1, and its frame is popped.",
             "frames": [{"call": "fact(3)", "state": "waiting"}, {"call": "fact(2)", "state": "waiting"},
                        {"call": "fact(1)", "state": "returned", "value": "1"}]},
            {"line": 3, "caption": "fact(2) returns 2 * 1 = 2.",
             "frames": [{"call": "fact(3)", "state": "waiting"},
                        {"call": "fact(2)", "state": "returned", "value": "2"}]},
            {"line": 3, "caption": "fact(3) returns 3 * 2 = 6: the stack is empty again.",
             "frames": [{"call": "fact(3)", "state": "returned", "value": "6"}]},
        ],
    }),
    ("diagram", "Insert at the front: array vs linked list", "Linked Lists", {
        "tracks": [
            {"label": "Array", "steps": [
                {"cells": [{"label": "4"}, {"label": "7"}, {"label": "9"}, {"label": ""}],
                 "caption": "The array holds 4, 7, 9 with one free slot at the end."},
                {"cells": [{"label": "4"}, {"label": "4", "on": True}, {"label": "7", "on": True},
                           {"label": "9", "on": True}],
                 "caption": "Every element shifts one slot right: n moves."},
                {"cells": [{"label": "2", "on": True}, {"label": "4"}, {"label": "7"}, {"label": "9"}],
                 "caption": "Only now can 2 go into slot 0. Total work: O(n)."},
            ]},
            {"label": "Linked list", "steps": [
                {"cells": [{"label": "head"}, {"label": "4"}, {"label": "7"}, {"label": "9"}],
                 "caption": "head points at 4; each node points at the next."},
                {"cells": [{"label": "head"}, {"label": "2", "on": True}, {"label": "4"}, {"label": "7"}, {"label": "9"}],
                 "caption": "Make a node for 2 and point its next at 4. head still points at 4."},
                {"cells": [{"label": "head", "on": True}, {"label": "2"}, {"label": "4"}, {"label": "7"}, {"label": "9"}],
                 "caption": "Move head to the new node. Nothing else moved: O(1)."},
            ]},
        ],
        "columns": ["Operation", "Array", "Linked list"],
        "rows": [
            {"label": "Insert at front", "cells": ["Insert at front", "O(n)", "O(1)"], "emphasis": True},
            {"label": "Access i-th", "cells": ["Access i-th", "O(1)", "O(n)"]},
            {"label": "Extra memory", "cells": ["Extra memory", "None", "One pointer per node"]},
        ],
    }),
    ("sheet", "Recursion cheat sheet", "Recursion", {
        "takeaways": [
            "Every recursive function needs a base case that returns without recursing.",
            "Each call must move toward the base case (n - 1, a shorter list, a smaller range).",
            "Each call gets its own stack frame; deep recursion can overflow the stack.",
            "Trust the recursive call: assume it solves the smaller problem, then combine.",
        ],
        "columns": ["Problem", "Base case", "Recursive step"],
        "rows": [
            {"label": "Factorial", "cells": ["Factorial", "n == 0 returns 1", "n * fact(n - 1)"]},
            {"label": "Sum of a list", "cells": ["Sum of a list", "empty list returns 0", "head + sum(rest)"],
             "emphasis": True},
            {"label": "Binary search", "cells": ["Binary search", "lo > hi: not found", "search one half"]},
        ],
        "traps": [
            {"title": "Missing or unreachable base case",
             "fix": "Write the base case first and check every call moves toward it."},
            {"title": "Forgetting to return the recursive result",
             "fix": "Write `return n * fact(n - 1);`, not just `n * fact(n - 1);`."},
            {"title": "Recomputing the same calls (naive Fibonacci)",
             "fix": "Cache results, or rewrite the recursion as a loop."},
        ],
        "template": {
            "title": "The shape of a recursive function",
            "code": "int solve(int n) {\n  if (n == 0)\n    return BASE;\n  int smaller = solve(n - 1);\n"
                    "  return combine(n, smaller);\n}",
            "tags": {"1": "base case", "3": "recursive step", "4": "combine"},
        },
    }),
]

#: The closed session: (concept, p before, p after, graded checks, right first time, hints)
CLOSED_PLAN = [
    ("Linked Lists", 0.38, 0.52, 2, 2, 0),
    ("Big-O Analysis", 0.18, 0.28, 2, 1, 2),
    ("Stacks and Queues", 0.08, 0.11, 1, 0, 1),
]
CLOSED_TOPIC = "Linked lists and Big-O"
CLOSED_SUMMARY = ("You can now insert and delete at the head of a linked list without losing the rest of "
                  "the list, and you counted the work in a nested loop with one hint. Stacks are next.")
CLOSED_IF_THEN = ("If I see a nested loop, then I will count how many times the inner body runs for one "
                  "pass of the outer loop before naming its Big-O.")
CLOSED_MESSAGES = [
    ("user", "Can we go over linked lists and Big-O before the quiz?"),
    ("assistant", "Sure. Start here: what does it cost to insert a new value at the head of a singly "
                  "linked list, and why?"),
    ("user", "O(1), because you only change the head pointer and the new node's next."),
    ("assistant", "Right. Now a nested loop where j starts at i: how many times does the inner body run?"),
    ("user", "n squared?"),
    ("assistant", "Close: count the inner loop for one value of i first. It runs n - i times. Add those up."),
    ("user", "n + (n-1) + ... + 1, so n(n+1)/2, which is still O(n^2)."),
    ("assistant", "Exactly. You have earned a break. Next time we will start on stacks and queues."),
]
#: The open session waiting at the plan: its check-in, as (concept, [(difficulty, correct)]).
PLAN_TOPIC = "Recursion and the call stack"
#: The plan itself is the app's (GET /plan, from the account's graph and
#: learner state); it plans the course's ready concepts, which are its early
#: ones, so the check-in covers those too: the session summary lists only
#: planned concepts the check-in measured.
PLAN_CHECK_IN = [
    ("Variables and Types", [(1, True), (2, True), (3, False)]),
    ("Control Flow", [(1, True), (2, False)]),
    ("Recursion", [(1, True), (2, False)]),
    ("Stacks and Queues", [(1, False)]),
    ("Big-O Analysis", [(1, True), (2, True), (3, False)]),
    ("Linked Lists", [(1, True), (2, True)]),
]


# ── Ids and markers ──────────────────────────────────────────────────────────


def _tag(user_id: str) -> str:
    return hashlib.sha256(user_id.encode()).hexdigest()[:10]


def seeded_id(user_id: str, key: str) -> str:
    """A deterministic id for one seeded row of `user_id`."""
    return f"seedart-{_tag(user_id)}-{key}"


def session_id(user_id: str, key: str) -> str:
    """A seeded session's id: a UUID, like every session the app makes."""
    return str(uuid.uuid5(_NS, f"{user_id}|{key}"))


def _iso(at: datetime) -> str:
    return at.astimezone(timezone.utc).isoformat()


def _nodes(user_id: str, course_id: str) -> dict[str, str]:
    """The account's concepts in the course: name -> node id."""
    rows = table("graph_nodes").select(
        "id,concept_name", filters={"user_id": f"eq.{user_id}", "course_id": f"eq.{course_id}"},
    ) or []
    return {r["concept_name"]: r["id"] for r in rows}


def _course_offering(user_id: str, course_id: str) -> str:
    from services.academics import enrolled_offering_for_course

    offering = enrolled_offering_for_course(user_id, course_id)
    if not offering:
        raise ValueError(f"{user_id} is not enrolled in {course_id}.")
    return offering


# ── Remove ───────────────────────────────────────────────────────────────────


def _delete(name: str, filters: dict) -> int:
    return len(table(name).delete(filters=filters) or [])


def remove(user_id: str) -> dict[str, int]:
    """Delete everything a run wrote for `user_id`; returns rows deleted per table."""
    me = {"user_id": f"eq.{user_id}"}
    sessions = [session_id(user_id, "closed"), session_id(user_id, "plan")]
    quiz_ids = [seeded_id(user_id, f"qa-{i}") for i in range(len(QUIZZES))]
    lecture = seeded_id(user_id, "doc-lecture")
    out = {
        # the lesson artifacts' marker is their session: delete them before it
        "tutor_artifacts": _delete("tutor_artifacts", {**me, "session_id": f"in.({','.join(sessions)})"}),
        "messages": _delete("messages", {"session_id": f"in.({','.join(sessions)})"}),
        "sessions": _delete("sessions", {**me, "id": f"in.({','.join(sessions)})"}),
        "quiz_responses": _delete("quiz_responses", {"attempt_id": f"in.({','.join(quiz_ids)})"}),
        "quiz_attempts": _delete("quiz_attempts", {**me, "id": f"in.({','.join(quiz_ids)})"}),
        # material_ids is a JSONB array: `cs.["<id>"]`, JSON containment
        "study_guides": _delete("study_guides", {**me, "material_ids": f'cs.["{lecture}"]'}),
        "notes": _delete("notes", {**me, "tags": f"cs.{{{NOTE_TAG}}}"}),
        "flashcards": _delete("flashcards", {**me, "id": f"like.{seeded_id(user_id, 'fc-')}*"}),
        "documents": _delete("documents", {**me, "id": f"like.{seeded_id(user_id, 'doc-')}*"}),
    }
    return out


# ── Writers ──────────────────────────────────────────────────────────────────


def seed_flashcards(user_id: str, offering_id: str, now: datetime) -> int:
    from services.encryption import bind, encrypt_if_present

    rows = []
    for d, (topic, cards) in enumerate(DECKS):
        for i, (front, back, reviewed, today) in enumerate(cards):
            fid = seeded_id(user_id, f"fc-{d}-{i}")
            made = now - timedelta(minutes=30) if today else now - timedelta(days=12 - d, minutes=i)
            row = {
                "id": fid, "user_id": user_id, "offering_id": offering_id, "topic": topic,
                "front": encrypt_if_present(front, bind=bind("flashcards", "front", fid)),  # 🔒
                "back": encrypt_if_present(back, bind=bind("flashcards", "back", fid)),  # 🔒
                "created_at": _iso(made),
            }
            if reviewed:
                row.update({
                    "times_reviewed": 2 + i % 3, "reps": 2 + i % 3, "last_rating": 3 if i % 4 else 2,
                    "last_reviewed_at": _iso(now - timedelta(days=1 + i)),
                    "due_at": _iso(now + timedelta(days=2 + i)),
                    "fsrs_s": 4.0 + i, "fsrs_d": 5.0, "lapses": 1 if i == 4 else 0,
                })
            rows.append(row)
    for row in rows:  # one at a time: a bulk insert needs every row to carry the same keys
        table("flashcards").insert(row)
    return len(rows)


def seed_documents(user_id: str, offering_id: str, now: datetime) -> int:
    from services.encryption import bind, encrypt_if_present, encrypt_json

    for days, (key, file_name, category, pages, summary, text) in zip((9, 40), MATERIALS, strict=True):
        did = seeded_id(user_id, f"doc-{key}")
        made = now - timedelta(days=days)
        table("documents").insert({
            "id": did, "user_id": user_id, "offering_id": offering_id,
            "file_name": file_name, "category": category, "page_count": pages,
            "summary": encrypt_if_present(summary, bind=bind("documents", "summary", did)),  # 🔒
            "concept_notes": encrypt_json([{"name": file_name, "description": summary}],
                                          bind=bind("documents", "concept_notes", did)),  # 🔒
            "extracted_text": encrypt_if_present(text, bind=bind("documents", "extracted_text", did)),  # 🔒
            # Not indexed, on purpose: `skipped` is a terminal state the indexing
            # sweeper never claims, and with no `shareability` (private) the
            # loop never drafts check items from it.
            "index_status": "skipped",
            "created_at": _iso(made), "processed_at": _iso(made + timedelta(minutes=1)),
        })
    return len(MATERIALS)


def seed_note(user_id: str, offering_id: str) -> int:
    from services import notes_service

    async def run() -> None:
        note = await notes_service.create_note(user_id, offering_id, title=NOTE_TITLE, body=NOTE_BODY,
                                               tags=[NOTE_TAG, "linked-lists"])
        await notes_service.save_summary(note["id"], user_id, NOTE_SUMMARY)

    asyncio.run(run())
    return 1


def _guide_content(user_id: str, nodes: dict[str, str]):
    from models.study_guide import GuideContent, Source

    tiers = _tiers(user_id, nodes)
    source = Source(id=f"document:{seeded_id(user_id, 'doc-lecture')}", name=MATERIALS[0][1], kind="PDF")
    cite = [source.id]

    def section(n: int, concept: str, weight: int, one_line: str, items: list[dict]) -> dict:
        return {"id": f"s{n}", "title": concept, "concept": concept, "tier": tiers.get(concept, "unexplored"),
                "weight": weight, "one_line": one_line, "status": "written", "items": items}

    def prose(pid: str, text: str, summary: str) -> dict:
        return {"type": "prose", "id": pid, "paragraphs": [{"text": text, "citations": cite}], "summary": summary}

    sections = [
        section(1, "Linked Lists", 30, "Nodes and pointers: cheap inserts at the head, slow access by index.", [
            prose("p1", "A **linked list** stores each value in a node that points at the next one. Inserting "
                        "at the head changes two pointers, so it is O(1); finding the i-th value walks i "
                        "pointers, so it is O(n).", "Head inserts are O(1); access by index is O(n)."),
            {"type": "key_terms", "id": "k1", "title": "Terms", "terms": [
                {"term": "node", "definition": "A value plus a pointer to the next node."},
                {"term": "head", "definition": "The pointer to the first node; NULL for an empty list."},
            ]},
            {"type": "check", "id": "c1", "question": "What does inserting at the head of a singly linked list cost?",
             "options": [{"id": "a", "text": "O(1)"}, {"id": "b", "text": "O(n)"}, {"id": "c", "text": "O(log n)"}],
             "correct_id": "a", "explain_correct": "Only the new node's next and the head change.",
             "explain_incorrect": "Count the pointers you change: does it depend on n?", "concept": "Linked Lists"},
        ]),
        section(2, "Big-O Analysis", 30, "Count the work, keep the dominant term.", [
            prose("p2", "Big-O describes how work grows with n. Count how often the innermost statement runs, "
                        "then drop constants and lower-order terms: $n(n+1)/2$ is $O(n^2)$.",
                  "Count the inner work, then keep the dominant term."),
            {"type": "worked_example", "id": "w1", "title": "A triangular nested loop",
             "problem": "for i in 0..n-1: for j in i..n-1: count++",
             "steps": [{"title": "Inner count", "math": "n - i", "why": "j runs from i to n - 1."},
                       {"title": "Sum", "math": "n(n+1)/2", "why": "Add n, n - 1, ..., 1."},
                       {"title": "Simplify", "math": "O(n^2)", "why": "Keep the n^2 term."}]},
        ]),
        section(3, "Stacks and Queues", 20, "LIFO and FIFO, and what each is good for.", [
            prose("p3", "A **stack** removes the newest element first (LIFO); a **queue** removes the oldest "
                        "first (FIFO). Both run in O(1) per operation on a linked list with a tail pointer.",
                  "Stack: last in, first out. Queue: first in, first out."),
        ]),
        section(4, "Recursion", 15, "Base case first, then trust the smaller call.", [
            prose("p4", "Every recursive function needs a **base case** and a step that moves toward it. Each "
                        "call has its own stack frame, so very deep recursion can overflow the stack.",
                  "A base case, and a step toward it."),
        ]),
        section(5, "Hash Tables", 5, "Buckets, collisions and O(1) average lookups.", [
            prose("p5", "A hash function maps a key to a bucket. Two keys in one bucket are a **collision**; "
                        "chaining keeps a short list per bucket.", "Hash to a bucket; chain collisions."),
        ]),
    ]
    return GuideContent.model_validate({
        "title": "Data structures review", "deck": "Linked lists, Big-O, stacks and recursion before the quiz.",
        "takeaways": ["Head inserts on a linked list are O(1).", "Count the inner loop to find Big-O.",
                      "Every recursion needs a base case."],
        "sections": sections, "sources": [source.model_dump()], "scope_label": "Whole course",
        "last_section_number": len(sections),
    })


def _tiers(user_id: str, nodes: dict[str, str]) -> dict[str, str]:
    rows = table("graph_nodes").select(
        "concept_name,mastery_tier", filters={"user_id": f"eq.{user_id}", "id": f"in.({','.join(nodes.values())})"},
    ) or []
    return {r["concept_name"]: r.get("mastery_tier") or "unexplored" for r in rows}


def seed_guide(user_id: str, offering_id: str, nodes: dict[str, str], now: datetime) -> int:
    """Through the guide store, as a generation run leaves a guide: inserted
    `generating`, then its written content saved `ready`."""
    from services.study_guides import store

    content = _guide_content(user_id, nodes)

    async def run() -> None:
        guide_id = await store.ainsert_guide(
            user_id=user_id, offering_id=offering_id, scope_kind="course", exam_id=None, goal="review",
            depth="standard", use_history=True, material_ids=[seeded_id(user_id, "doc-lecture")], content=content,
        )
        guide = await store.aload_guide(user_id, guide_id)
        await store.asave_content(guide, content, status="ready", generated_at=_iso(now - timedelta(hours=6)))

    asyncio.run(run())
    return 1


def seed_quizzes(user_id: str, nodes: dict[str, str], now: datetime) -> int:
    from services.encryption import bind, encrypt_json

    labels = "ABCD"
    for q, (concept, difficulty, items, hours_ago) in enumerate(QUIZZES):
        qid = seeded_id(user_id, f"qa-{q}")
        done = now - timedelta(hours=hours_ago)
        questions = [{
            "id": i + 1, "question": question, "explanation": why, "concept_tested": concept,
            "difficulty": difficulty,
            "options": [{"label": labels[o], "text": text, "correct": o == right} for o, text in enumerate(options)],
        } for i, (question, options, right, _chosen, why) in enumerate(items)]
        answers = [{"question_id": i + 1, "selected_label": labels[chosen]}
                   for i, (_q, _o, _r, chosen, _w) in enumerate(items)]
        score = sum(1 for _q, _o, right, chosen, _w in items if right == chosen)
        table("quiz_attempts").insert({
            "id": qid, "user_id": user_id, "concept_node_id": nodes[concept],
            "score": score, "total": len(items), "difficulty": difficulty,
            "questions_json": encrypt_json(questions, bind=bind("quiz_attempts", "questions_json", qid)),  # 🔒
            "answers_json": encrypt_json(answers, bind=bind("quiz_attempts", "answers_json", qid)),  # 🔒
            "created_at": _iso(done - timedelta(minutes=2 * len(items) + 1)), "completed_at": _iso(done),
            "mastery_before": 0.3 + 0.05 * q, "mastery_after": 0.3 + 0.05 * q + (0.08 if score * 2 > len(items)
                                                                                 else -0.04),
        })
        table("quiz_responses").insert([{
            "attempt_id": qid, "question_index": i, "selected_index": chosen, "is_correct": right == chosen,
            "time_ms": 20000 + 4000 * i, "answered_at": _iso(done - timedelta(minutes=2 * (len(items) - i))),
        } for i, (_q, _o, right, chosen, _w) in enumerate(items)])
    return len(QUIZZES)


def seed_lessons(user_id: str, course_id: str, closed_session: str) -> int:
    """Through the lesson artifacts' own store, each body validated as the
    writer's answer is (models/tutor_artifact.py)."""
    from models.tutor_artifact import BODIES
    from services.tutor_artifacts import store

    for kind, title, topic, body in LESSONS:
        content = BODIES[kind].model_validate(body).model_dump(exclude_none=True)
        store.create(user_id, course_id=course_id, session_id=closed_session, kind=kind, title=title,
                     topic=topic, content=content)
    return len(LESSONS)


def _session_row(user_id: str, offering_id: str, sid: str, topic: str, started: datetime,
                 ended: datetime | None) -> dict:
    return {"id": sid, "user_id": user_id, "offering_id": offering_id, "mode": "socratic", "topic": topic,
            "name": topic, "started_at": _iso(started), "ended_at": _iso(ended) if ended else None,
            "loop_state_rev": 0}


def _set_loop_state(sid: str, doc: dict) -> None:
    """Write the document through the loop-state store (validated by
    learning.policy.LoopState, compare-and-set on the revision)."""
    from learning.loop_state_store import update_loop_state
    from learning.policy import LoopState

    if update_loop_state(sid, lambda _state: LoopState.from_json(doc)) is None:
        raise RuntimeError(f"loop state not saved: session {sid} is missing")


def seed_closed_session(user_id: str, offering_id: str, nodes: dict[str, str], now: datetime) -> str:
    """A wrapped-up loop session: approved plan, graded steps, the stored close."""
    from learning.session_close import CloseRecord, ConceptDelta, store_close
    from services.encryption import bind, encrypt_if_present

    sid = session_id(user_id, "closed")
    started = now - timedelta(days=2, hours=3)
    ended = started + timedelta(minutes=34)
    table("sessions").insert(_session_row(user_id, offering_id, sid, CLOSED_TOPIC, started, ended))
    approved = [nodes[c] for c, *_ in CLOSED_PLAN]
    steps: dict[str, dict] = {}
    at = started.timestamp() + 300
    for c, (concept, _b, _a, graded, first, hints) in enumerate(CLOSED_PLAN):
        for k in range(graded):
            at += 240
            steps[f"seedart-{c}-{k}"] = {
                "first_shown_at": at, "attempted_at": [at + 60], "attempts": 1, "rung": 0,
                "node_id": nodes[concept], "graded_at": at + 90, "first_attempt_correct": k < first,
                "feedback_given": True,
                "rungs": [{"rung": r + 1, "at": at + 30} for r in range(hints if k == 0 else 0)],
            }
    _set_loop_state(sid, {
        "phase": "close", "current": None, "steps": steps,
        "plan": {"proposed": approved, "proposed_kinds": dict.fromkeys(approved, "new"),
                 "approved": approved, "cursor": len(approved) - 1},
        "concept": approved[-1],
    })
    record = CloseRecord(
        summary=CLOSED_SUMMARY, if_then=CLOSED_IF_THEN, misconceptions=[], model_written=True,
        self_eval="Which step of the nested-loop count would you check first next time?",
        concepts=[ConceptDelta(node_id=nodes[c], p_before=b, p_after=a) for c, b, a, *_ in CLOSED_PLAN],
    )
    if not store_close(sid, user_id, record, "teach", row_defaults=None):
        raise RuntimeError(f"close not stored for session {sid}")
    table("messages").insert([{
        "id": seeded_id(user_id, f"msg-closed-{i}"), "session_id": sid, "role": role,
        "content": encrypt_if_present(text, bind=bind("messages", "content", sid)),  # 🔒 bound to the session
        "created_at": _iso(started + timedelta(minutes=4 * i)),
    } for i, (role, text) in enumerate(CLOSED_MESSAGES)])
    return sid


def seed_plan_session(user_id: str, offering_id: str, nodes: dict[str, str], now: datetime) -> str:
    """An open loop session whose check-in is done: it opens on the plan.
    Started before any session made today, so it is not the one the Tutor
    resumes by itself."""
    sid = session_id(user_id, "plan")
    started = now - timedelta(hours=20)
    table("sessions").insert(_session_row(user_id, offering_id, sid, PLAN_TOPIC, started, None))
    history = []
    p = 0.3
    for concept, answers in PLAN_CHECK_IN:
        for n, (difficulty, correct) in enumerate(answers):
            p = min(0.95, p + 0.15) if correct else max(0.05, p - 0.12)
            history.append({
                "node_id": nodes[concept], "question_hash": f"seedart-probe-{nodes[concept]}-{n}",
                "difficulty": difficulty, "channel": "mc_reasoned", "correct": correct, "idk": False,
                "p_after": round(p, 3), "independent": True,
            })
    _set_loop_state(sid, {
        "phase": "plan", "current": None, "steps": {},
        "probe": {"scope": [nodes[c] for c, _ in PLAN_CHECK_IN], "history": history, "unavailable": [],
                  "refusals": {}, "current": None, "stop_reason": "observed_boundaries"},
    })
    return sid


# ── CLI ──────────────────────────────────────────────────────────────────────


def _needed(nodes: dict[str, str]) -> list[str]:
    wanted = {c for c, *_ in QUIZZES} | {c for c, *_ in CLOSED_PLAN} | {c for c, _ in PLAN_CHECK_IN}
    return sorted(wanted - set(nodes))


def seed(user_id: str, course_id: str, now: datetime | None = None) -> dict[str, int]:
    """Replace this script's rows on the account; returns rows written per kind."""
    now = now or datetime.now(timezone.utc)
    offering = _course_offering(user_id, course_id)
    nodes = _nodes(user_id, course_id)
    missing = _needed(nodes)
    if missing:
        raise ValueError(f"{course_id} has no concept named {', '.join(missing)} on this account's graph. "
                         "Run the rich/study seed for the account first.")
    remove(user_id)
    written = {"documents": seed_documents(user_id, offering, now)}
    closed = seed_closed_session(user_id, offering, nodes, now)
    seed_plan_session(user_id, offering, nodes, now)
    written["sessions"] = 2
    written["flashcards"] = seed_flashcards(user_id, offering, now)
    written["notes"] = seed_note(user_id, offering)
    written["study_guides"] = seed_guide(user_id, offering, nodes, now)
    written["quiz_attempts"] = seed_quizzes(user_id, nodes, now)
    written["tutor_artifacts"] = seed_lessons(user_id, course_id, closed)
    return written


def _guard() -> None:
    if not h.local_app_env():
        sys.exit("REFUSING: seed_local_artifacts requires APP_ENV=local or APP_ENV=test.")
    if not h.local_supabase_url():
        url = (os.getenv("SUPABASE_URL") or "").strip()
        sys.exit(f"REFUSING: SUPABASE_URL {url!r} is not local; seed_local_artifacts only writes to local.")


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description="Seed every Tutor artifact kind onto a local account's course.")
    parser.add_argument("--user", required=True, help="The account's users.id (user_<google id>)")
    parser.add_argument("--course", required=True, help="The abstract course id (courses.id)")
    parser.add_argument("--remove", action="store_true", help="Only delete what this script seeded")
    args = parser.parse_args(argv if argv is not None else sys.argv[1:])
    _guard()
    from services.encryption_canary import abort_unless_key_verified

    # M14: never seal under a key the database was not written with.
    abort_unless_key_verified("db.seed_local_artifacts")
    if not table("users").select("id", filters={"id": f"eq.{args.user}"}, limit=1):
        parser.exit(1, f"No account {args.user!r} on this database.\n")
    if args.remove:
        for name, count in remove(args.user).items():
            print(f"  {name:18s} deleted {count}")
        return
    try:
        written = seed(args.user, args.course)
    except ValueError as exc:
        parser.exit(1, f"{exc}\n")
    print(f"\nTutor artifacts seeded for {args.user} in {args.course}:")
    for name, count in written.items():
        print(f"  {name:18s} {count}")


if __name__ == "__main__":
    main()
