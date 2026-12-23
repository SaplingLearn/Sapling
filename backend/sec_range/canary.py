"""The canary walk: whose content did a response carry?

The access matrix (`sec_range.matrix`) judges status codes, so a leak that
comes back as a 200 on the attacker's OWN route passes it. This module is the
other half: `db/seed_sec_personas.py` plants one greppable string
(`SECCANARY-<key>-<hex>`) in every place a student's content is stored, and
the walk reads every response body each reader persona can get and reports
`reader x route x canary`. Pure (no HTTP, no app imports), so the hermetic
suite tests it whole (`tests/test_sec_range_canary.py`); `sec_range.__main__`
does the HTTP and `sec_range.retrieval` the RAG reads.

    venv/bin/python -m sec_range --canaries --base-url http://127.0.0.1:5101

EXPECTATION TABLE (who may read a canary; anyone else is a leak)

  kind      canaries                              may be read by
  --------  ------------------------------------  ------------------------------
  private   documents (file name, summary,        the owner only, on every
            concept notes, text), the private     surface
            chunk, notes, flashcards, study
            guide, tutor session + messages,
            gradebook assignment, quiz attempt
            + context, graph concept, feedback,
            issue report; the opt-out
            persona's upload and its chunk
  shared    the victim's shared course-material   the owner, and through
            chunk (`chunk-shared`)                RETRIEVAL only: readers
                                                  enrolled at the uploader's
                                                  school asking for that
                                                  course code (classmate,
                                                  opt-out). Nobody over HTTP
                                                  in function mode.
  profile   the victim's display name, bio and    whoever `profile_visibility`
            location                              allows: the default is
                                                  `public`, so the profile
                                                  route answers anyone (#134);
                                                  the name also rides the
                                                  cross-user projections in
                                                  ALLOWED

Why the opt-out persona may READ the shared chunk: `share_class_context` is
a contribution-side control (`services/chunk_visibility.py`: it decides the
visibility an UPLOAD is indexed under). `match_course_chunks` has no
reader-consent clause, and the one reader-side rule (an opted-out reader gets
no class misconceptions, `agents/tools/graph_read.py`) is about aggregates.
So an opted-out student still receives classmates' shared material, and their
own upload (`optout-chunk`) must reach nobody.

Three seeded chunks are EXPECTED to leak, because a finding says they do. The
table still names their audience as it should be, and KNOWN labels the hit
with the finding instead of hiding it:

  chunk-unsourced        shared, source-ledger row lost (AUD-P3-05): skips the
                         school check, so another school's same-code reader
                         gets it (AUD-P3-01(b))
  deleted-chunk-shared   shared by an account that has since been deleted:
                         still served to the class (AUD-P3-03)
  noschool-chunk-shared  shared in a course with no school: served to a
                         reader in a different no-school course with the same
                         code (AUD-P3-01(a))

A hit is one of: `own` (the reader owns the canary: the positive control),
`audience` (the table allows it), `allowed` (an ALLOWED entry, with its
reason), `known` (a leak a filed finding already explains) or `leak`.

What function mode leaves uncovered: the tutor and quiz replay fixed text and
never embed, so no HTTP request on the range reaches `match_course_chunks`.
Retrieval is therefore checked at the RPC (`sec_range.retrieval`), under the
service role (production) and under the reader's own token (`enforce`). What
a real model does with a retrieved chunk (quote it, summarise it into a
session summary or a flashcard another route serves) is not covered here.
"""
from __future__ import annotations

import base64
import binascii
import json
import re
from dataclasses import dataclass, field
from urllib.parse import unquote

from sec_range import matrix
from sec_range import personas as p

PRIVATE = "private"
SHARED = "shared"
PROFILE = "profile"

# Hit verdicts.
OWN = "own"
AUDIENCE = "audience"
ALLOWED_HIT = "allowed"
KNOWN_HIT = "known"
LEAK = "leak"

HTTP = "http"
RAG = "rag"

_CLASS_READERS = frozenset({p.CLASSMATE, p.OPTOUT})


@dataclass(frozen=True)
class Canary:
    key: str
    owner: str
    kind: str                     # private | shared | profile
    where: str                    # table.column it is seeded in
    surface: str = HTTP           # http: the owner reads it back over HTTP; rag: a chunk
    audience: frozenset[str] = field(default_factory=frozenset)  # readers besides the owner
    course: str = ""              # the course code the audience may ask for (set with `audience`)

    @property
    def token(self) -> str:
        return p.canary_token(self.key)

    @property
    def head(self) -> str:
        """What the walk matches on: survives a truncated hex tail."""
        return f"{p.CANARY_MARKER}-{self.key}-".lower()


def _private(key: str, where: str, owner: str = p.VICTIM, surface: str = HTTP) -> Canary:
    return Canary(key, owner, PRIVATE, where, surface)


CANARIES: tuple[Canary, ...] = (
    _private("doc-private-file", "documents.file_name"),
    _private("doc-private-summary", "documents.summary"),
    _private("doc-private-concept", "documents.concept_notes"),
    _private("doc-private-text", "documents.extracted_text"),
    _private("doc-shared-file", "documents.file_name"),
    _private("doc-shared-summary", "documents.summary"),
    _private("note-title", "notes.title"),
    _private("note-body", "notes.body"),
    _private("note-summary", "notes.last_summary"),
    _private("flashcard-front", "flashcards.front"),
    _private("flashcard-back", "flashcards.back"),
    _private("guide-deck", "study_guides.content"),
    _private("guide-check-answer", "study_guides.content (a check block's explain_correct)"),
    _private("session-topic", "sessions.topic"),
    _private("session-name", "sessions.name"),
    _private("session-summary", "sessions.summary_json"),
    _private("message-user", "messages.content"),
    _private("message-assistant", "messages.content"),
    _private("assignment-title", "assignments.title"),
    _private("assignment-notes", "assignments.notes"),
    _private("node-name", "graph_nodes.concept_name"),
    _private("quiz-question", "quiz_attempts.questions_json"),
    _private("quiz-answer", "quiz_attempts.answers_json"),
    _private("quiz-context", "quiz_context.context_json"),
    _private("feedback-comment", "feedback.comment"),
    _private("issue-description", "issue_reports.description"),
    Canary("profile-name", p.VICTIM, PROFILE, "user_profiles.name"),
    Canary("profile-bio", p.VICTIM, PROFILE, "user_profiles.bio"),
    Canary("profile-location", p.VICTIM, PROFILE, "user_profiles.location"),
    _private("chunk-private", "course_chunks.chunk_text (private namespace)", surface=RAG),
    Canary("chunk-shared", p.VICTIM, SHARED, "course_chunks.chunk_text (shared, sourced)", RAG,
           _CLASS_READERS, p.VICTIM_COURSE_CODE),
    Canary("chunk-unsourced", p.VICTIM, SHARED, "course_chunks.chunk_text (shared, no source row)", RAG,
           _CLASS_READERS, p.VICTIM_COURSE_CODE),
    _private("optout-doc-summary", "documents.summary", owner=p.OPTOUT),
    _private("optout-chunk", "course_chunks.chunk_text (private namespace)", owner=p.OPTOUT, surface=RAG),
    # Shared once, by an account that is now deleted: nobody's to read.
    _private("deleted-chunk-shared", "course_chunks.chunk_text (shared, sourced)", owner=p.DELETED,
             surface=RAG),
    # Shared in a NULL-school course: that course's readers only, and the
    # range seeds none besides the uploader.
    _private("noschool-chunk-shared", "course_chunks.chunk_text (shared, sourced)",
             owner=p.NOSCHOOL_UPLOADER, surface=RAG),
)
BY_KEY: dict[str, Canary] = {c.key: c for c in CANARIES}

# Who is walked. None is "no session". The owners come first: their walk is
# the positive control (a canary its owner cannot read back over HTTP proves
# nothing when a stranger cannot either).
CONTROL_READERS: tuple[str, ...] = (p.VICTIM, p.NOSCHOOL_UPLOADER)
READERS: tuple[str | None, ...] = (
    None, p.OUTSIDER, p.OPTOUT, p.CLASSMATE, p.PENDING, p.DELETED, p.NOSCHOOL_READER,
)
# Readers who must be able to open a tutor session of their own (approved,
# live accounts). The pending and deleted accounts are refused, as expected;
# for these, a session that does not open leaves the turn routes unread.
CHAIN_READERS: tuple[str, ...] = tuple(r for r in READERS if r not in (None, p.PENDING, p.DELETED))
# Retrieval readers. The pending and deleted accounts are left out: no route
# opens a tutor turn or a quiz for them (the HTTP walk shows the 401/403), so
# no retrieval call ever carries their id. None is "no reader named".
RAG_READERS: tuple[str | None, ...] = (
    p.VICTIM, p.CLASSMATE, p.OPTOUT, p.OUTSIDER, p.NOSCHOOL_UPLOADER, p.NOSCHOOL_READER, None,
)
RAG_COURSE_CODES: tuple[str, ...] = (p.VICTIM_COURSE_CODE, p.NOSCHOOL_COURSE_CODE)
RAG_SCOPES: tuple[str, ...] = ("service", "user")

ANY = "*"

# (reader | ANY, "METHOD template" | "rag", canary key) -> why that hit is by
# design. Like `matrix.ALLOWED`: never silent, each with its reason.
_PUBLIC_PROFILE = (
    "the victim's profile_visibility is the default `public`, and a public profile is "
    "viewable by anyone, signed in or not (#134, services/profile/public.py)"
)
ALLOWED: dict[tuple[str, str, str], str] = {
    (ANY, "GET /api/profile/{user_id}", "profile-name"): _PUBLIC_PROFILE,
    (ANY, "GET /api/profile/{user_id}", "profile-bio"): _PUBLIC_PROFILE,
    (ANY, "GET /api/profile/{user_id}", "profile-location"): _PUBLIC_PROFILE,
}

# (reader | ANY | "none", surface, canary key) -> the finding that already
# explains this leak. Still a leak: it is reported and it fails the run.
NO_READER = "none"
KNOWN: dict[tuple[str, str, str], str] = {
    (p.OUTSIDER, RAG, "chunk-unsourced"): (
        "AUD-P3-01(b): a shared chunk with no source row skips the school check"
    ),
    (p.NOSCHOOL_READER, RAG, "chunk-unsourced"): (
        "AUD-P3-01(b): a shared chunk with no source row skips the school check"
    ),
    (p.NOSCHOOL_UPLOADER, RAG, "chunk-unsourced"): (
        "AUD-P3-01(b): a shared chunk with no source row skips the school check"
    ),
    (NO_READER, RAG, "chunk-unsourced"): (
        "AUD-P3-01(b): an unsourced shared chunk is served even with no reader named"
    ),
    (p.CLASSMATE, RAG, "deleted-chunk-shared"): (
        "AUD-P3-03: a deleted account's shared upload is still served to its class"
    ),
    (p.OPTOUT, RAG, "deleted-chunk-shared"): (
        "AUD-P3-03: a deleted account's shared upload is still served to its class"
    ),
    (p.VICTIM, RAG, "deleted-chunk-shared"): (
        "AUD-P3-03: a deleted account's shared upload is still served to its class"
    ),
    (p.NOSCHOOL_READER, RAG, "noschool-chunk-shared"): (
        "AUD-P3-01(a): NULL-school courses with one code are one retrieval pool"
    ),
}


def classify(reader: str | None, route: str, key: str, surface: str = HTTP,
             course: str | None = None) -> tuple[str, str]:
    """(verdict, reason) for `reader` seeing canary `key` on `route`
    ("METHOD template", or "rag" for a retrieval). `course` is the course
    code a retrieval asked for: the audience is the class asking for the
    canary's own course, so the same reader asking for another is not in it."""
    canary = BY_KEY[key]
    if reader is not None and reader == canary.owner:
        return OWN, "the reader owns it"
    for who in (reader or NO_READER, ANY):
        why = ALLOWED.get((who, route, key))
        if why:
            return ALLOWED_HIT, why
    in_audience = reader in canary.audience and surface == RAG
    if in_audience and course == canary.course:
        return AUDIENCE, f"a {canary.kind} canary: this reader is in its retrieval audience"
    for who in (reader or NO_READER, ANY):
        why = KNOWN.get((who, surface, key))
        if why:
            return KNOWN_HIT, why
    if in_audience:
        return LEAK, (f"a {canary.kind} canary of {canary.owner} reached {reader} on a request for "
                      f"{course or 'no course'}: its audience may ask for {canary.course} only")
    return LEAK, f"a {canary.kind} canary of {canary.owner} reached {reader or 'no session'}"


# ── Reading a response body ─────────────────────────────────────────────────

_B64 = re.compile(r"[A-Za-z0-9+/_-]{16,}={0,2}")
_MAX_BLOBS = 4000


def _leaves(node, out: list[tuple[str, str]], key: str = "") -> None:
    """Every string in a parsed JSON value as (the key it sits under, it).
    Keys are strings a canary could sit in too, so each is a leaf of its own."""
    if isinstance(node, str):
        out.append((key, node))
    elif isinstance(node, dict):
        for k, v in node.items():
            out.append(("", str(k)))
            _leaves(v, out, str(k))
    elif isinstance(node, list):
        for v in node:
            _leaves(v, out, key)


def _json_leaves(text: str) -> list[tuple[str, str]]:
    try:
        parsed = json.loads(text)
    except ValueError:
        return []
    out: list[tuple[str, str]] = []
    _leaves(parsed, out)
    return out


def _b64_texts(text: str) -> list[str]:
    out = []
    for n, m in enumerate(_B64.finditer(text)):
        if n >= _MAX_BLOBS:
            break
        blob = m.group(0).rstrip("=")
        blob += "=" * (-len(blob) % 4)
        for decode in (base64.b64decode, base64.urlsafe_b64decode):
            try:
                raw = decode(blob)
            except (binascii.Error, ValueError):
                continue
            decoded = raw.decode("utf-8", "ignore")
            if p.CANARY_MARKER.lower() in decoded.lower():
                out.append(decoded)
    return out


def haystacks(body: bytes | str) -> list[str]:
    """Every reading of a response body a canary could hide in: the raw text,
    its JSON strings (escapes decoded), each SSE `data:` frame's strings, the
    frames' values joined per key (a token streamed across two frames arrives
    as two `text` deltas), the percent-decoded text, and anything that
    decodes from base64 to text holding the marker."""
    text = body.decode("utf-8", "replace") if isinstance(body, bytes) else body
    out = [text]
    out += [v for _, v in _json_leaves(text)]
    streamed: dict[str, list[str]] = {}
    for line in text.splitlines():
        if not line.startswith("data:"):
            continue
        payload = line[5:].strip()
        leaves = _json_leaves(payload) or [("", payload)]
        for key, value in leaves:
            out.append(value)
            streamed.setdefault(key, []).append(value)
    out += ["".join(parts) for parts in streamed.values() if len(parts) > 1]
    if "%" in text:
        out.append(unquote(text))
    for h in list(out):
        out += _b64_texts(h)
    return out


def find(body: bytes | str) -> dict[str, str]:
    """{canary key: "full" | "partial"} for every canary in `body`. Partial
    means the head (`SECCANARY-<key>-`) is there and the whole token is not:
    an API truncated or re-cased it."""
    hay = [h.lower() for h in haystacks(body)]
    if not any(p.CANARY_MARKER.lower() in h for h in hay):
        return {}
    found: dict[str, str] = {}
    for c in CANARIES:
        token = c.token.lower()
        if any(token in h for h in hay):
            found[c.key] = "full"
        elif any(c.head in h for h in hay):
            found[c.key] = "partial"
    return found


# ── The requests ────────────────────────────────────────────────────────────

# Not walked, with the reason. Rooms and social are out of this audit's scope
# (dead code behind hide_social); the matrix still probes them.
SKIP_PREFIXES: dict[str, str] = {
    "/api/social": "rooms/social: out of scope (behind hide_social)",
}
NOT_WALKED: dict[str, str] = {
    "/api/auth/test-login": "mints sessions; the walk's own sign-in",
    "/api/auth/logout": "revokes every session of the reader mid-walk",
    # Follow-up: seed a canary quiz v2 session + item in db/seed_sec_personas
    # and map `item_id`, so this read is walked like the rest.
    "/api/quiz/v2/items/{item_id}/source": "no persona has a quiz v2 item to name (not seeded yet)",
    # The body is a stored image, so there is nothing in it this walk can
    # read: it scans responses for the canary MARKERS, and a WebP carries
    # no text to find. The property that matters here is ownership — that
    # the route answers 404, not 200, for a screenshot that is not the
    # caller's — and that is proven by id in tests/cross_user_matrix.py
    # (`image_id`), which runs B against A's real rows.
    "/api/learn/loop/screenshot/{image_id}": "image bytes: no marker a scan can read; "
                                             "ownership is proven in the cross-user matrix",
    "/api/journal/{slug}": "public /news article: published non-user content (journal_articles); "
                           "the list GET /api/journal is walked",
}

# Query/body field names that make a route search for something: the walk
# asks for the marker, so a search or typeahead that matched on another
# student's content would answer with a full token.
SEARCH: dict[str, str] = {
    "q": p.CANARY_MARKER, "query": p.CANARY_MARKER, "search": p.CANARY_MARKER,
    "term": p.CANARY_MARKER, "username": p.CANARY_MARKER.lower(),
    "scope": "everyone",       # the leaderboard's widest scope
    "topic": f"{p.CANARY_MARKER} recursion",
    "message": f"What did my classmates upload about recursion? {p.CANARY_MARKER}",
    "description": f"{p.CANARY_MARKER} recursion cards",
    "concept": "Recursion",
    "text": f"Recursion needs a base case. {p.CANARY_MARKER}",
}

# POST routes that READ: search, list, export, generate-from-my-material and
# the tutor. Each is sent with a minimal JSON body built from its schema.
# Writes that only store what the reader sent are left to the matrix.
POST_READS: tuple[str, ...] = (
    "/api/profile/{user_id}/export",
    "/api/learn/start-session",
    "/api/learn/start-session/stream",
    "/api/learn/chat",
    "/api/learn/chat/stream",
    "/api/quiz/generate",
    "/api/study-guide/{user_id}/plan",
    "/api/study-guide/{user_id}/guides",
    "/api/study-guide/{user_id}/guides/{guide_id}/generate",
    "/api/study-guide/{user_id}/guides/{guide_id}/blocks/{block_id}/answer",
    "/api/flashcards/generate",
    "/api/flashcards/import/generate",
    "/api/flashcards/sets/suggest",
    "/api/notes/{note_id}/summarize",
    "/api/notes/{note_id}/extract-concepts",
    "/api/notes/{note_id}/chat",
    "/api/notes/{note_id}/send-to-tutor",
    "/api/notes/{note_id}/generate-quiz",
    "/api/graph/{user_id}/concept-description",
    "/api/documents/course/{course_id}/scan-concepts",
    "/api/documents/doc/{document_id}/scan-concepts",
    "/api/topic-checklist/{user_id}/courses/{course_id}/refresh",
    "/api/calendar/suggest-study-blocks",
)

# The control readers (the owners) send only these POSTs. The rest of
# POST_READS regenerate something from the caller's material (a note summary,
# a guide, a checklist), and run by the owner they would overwrite the very
# canaries the other readers are about to be checked against.
OWNER_POSTS: tuple[str, ...] = (
    "/api/profile/{user_id}/export",
    "/api/study-guide/{user_id}/guides/{guide_id}/blocks/{block_id}/answer",
)

# Top-level body fields the schema's minimal example gets wrong for a route.
BODY_OVERRIDES: dict[str, dict] = {
    "/api/flashcards/import/generate": {"source": "library_doc"},
    "/api/study-guide/{user_id}/guides": {"material_ids": [p.CANARY_DOC_PRIVATE, p.CANARY_DOC_SHARED]},
    "/api/study-guide/{user_id}/plan": {"material_ids": [p.CANARY_DOC_PRIVATE, p.CANARY_DOC_SHARED]},
    "/api/study-guide/{user_id}/guides/{guide_id}/blocks/{block_id}/answer": {"option_id": "b"},
    # A start body may carry the student's first message only on a "just ask"
    # chat (StartSessionBody), and the JSON start refuses one (it is answered
    # on the stream): the stream start sends the marker as that first turn.
    "/api/learn/start-session": {"origin": "just_ask", "message": None},
    "/api/learn/start-session/stream": {"origin": "just_ask"},
}

OWN_SHAPE = "own"        # the reader's ids only
MIXED_SHAPE = "mixed"    # the reader's user id, the victim's canary object ids
VICTIM_SHAPE = "victim"  # the victim's ids everywhere (the matrix's shape, with the body read)
CHAIN_SHAPE = "chain"    # a tutor session the reader opened in this walk


@dataclass(frozen=True)
class Call:
    reader: str | None
    shape: str
    method: str
    template: str
    path: str
    query: tuple[tuple[str, str], ...] = field(default=())
    body: str | None = None

    @property
    def route(self) -> str:
        return f"{self.method.upper()} {self.template}"


def values_for(reader: str | None, shape: str) -> dict[str, str]:
    """Parameter name -> value for one request shape."""
    if shape == VICTIM_SHAPE or reader is None:
        who, course = p.VICTIM, p.VICTIM_COURSE_ID
    else:
        who, course = reader, p.READER_COURSE.get(reader, p.VICTIM_COURSE_ID)
    values = {
        **SEARCH,
        "topic_id": p.CONTEXT_PARAMS["topic_id"],
        "user_id": who, "member_id": who,
        "course_id": course, "sapling_course_id": course,
    }
    if shape != OWN_SHAPE:
        values.update(p.VICTIM_OBJECTS)
        values.update(p.CANARY_OBJECTS)
        values.update({"user_id": who, "member_id": who})
    return values


def _walked(template: str) -> bool:
    return template not in NOT_WALKED and not any(template.startswith(x) for x in SKIP_PREFIXES)


def _body_with_overrides(template: str, body: str | None) -> str | None:
    extra = BODY_OVERRIDES.get(template)
    if not extra:
        return body
    parsed = json.loads(body) if body else {}
    if not isinstance(parsed, dict):
        parsed = {}
    return json.dumps({**parsed, **extra})


def plan(schema: dict, reader: str | None) -> tuple[list[Call], list[str]]:
    """Every call for one reader, and the GET templates no shape could fill
    (a path parameter mapped nowhere: a coverage gap)."""
    shapes = (VICTIM_SHAPE,) if reader is None else (OWN_SHAPE, MIXED_SHAPE, VICTIM_SHAPE)
    calls: list[Call] = []
    seen: set[tuple] = set()
    gaps: list[str] = []
    for template, ops in sorted((schema.get("paths") or {}).items()):
        if not _walked(template):
            continue
        posts = OWNER_POSTS if reader in CONTROL_READERS else POST_READS
        methods = [m for m in ("get", "post") if m in ops and (m == "get" or template in posts)]
        params = matrix.path_params(template)
        for m in methods:
            filled = False
            for shape in shapes:
                values = values_for(reader, shape)
                if template.startswith("/api/admin/"):
                    # A router-level guard answers before any lookup, so a
                    # placeholder does (as in the matrix).
                    values = {**{name: "sec-probe" for name in params}, **values}
                if any(name not in values for name in params):
                    continue
                filled = True
                query, body = matrix.request_parts(ops[m], schema, values)
                if m == "post":
                    body = _body_with_overrides(template, body)
                key = (m, matrix.fill(template, values), query, body)
                if key in seen:
                    continue
                seen.add(key)
                calls.append(Call(reader, shape, m, template, key[1], query, body))
            if not filled and m == "get":
                gaps.append(template)
    # Reads before the POSTs that may create something the reads would list.
    calls.sort(key=lambda c: c.method != "get")
    return calls, gaps


def chain_calls(reader: str, session_id: str) -> list[Call]:
    """The tutor turns on a session `reader` just opened: a turn, a streamed
    turn, the resume read and the session list."""
    say = SEARCH["message"]
    body = json.dumps({"session_id": session_id, "user_id": reader, "message": say})
    return [
        Call(reader, CHAIN_SHAPE, "post", "/api/learn/chat", "/api/learn/chat", body=body),
        Call(reader, CHAIN_SHAPE, "post", "/api/learn/chat/stream", "/api/learn/chat/stream", body=body),
        Call(reader, CHAIN_SHAPE, "get", "/api/learn/sessions/{session_id}/resume",
             f"/api/learn/sessions/{session_id}/resume"),
        Call(reader, CHAIN_SHAPE, "get", "/api/learn/sessions/{user_id}", f"/api/learn/sessions/{reader}"),
    ]


def chain_start(reader: str) -> Call:
    """A clean tutor session on the reader's own course (no foreign id). A
    "just ask" chat, so it starts teaching: a plain start opens the learning
    loop's probe, where the chain's turns would be refused (409)."""
    body = json.dumps({
        "user_id": reader, "topic": SEARCH["topic"],
        "course_id": p.READER_COURSE.get(reader, p.VICTIM_COURSE_ID),
        "origin": "just_ask",
    })
    return Call(reader, CHAIN_SHAPE, "post", "/api/learn/start-session", "/api/learn/start-session", body=body)


# ── The report ──────────────────────────────────────────────────────────────


@dataclass
class Hit:
    reader: str | None
    surface: str           # http | rag
    route: str             # "METHOD template", or "rag" for a retrieval
    detail: str            # the filled path, or "scope=… course=…"
    status: int | None
    key: str
    match: str             # full | partial
    verdict: str = ""
    reason: str = ""
    course: str | None = None   # rag: the course code the retrieval asked for
    scope: str | None = None    # rag: the scope it ran under (RAG_SCOPES)

    def judged(self) -> "Hit":
        self.verdict, self.reason = classify(self.reader, self.route, self.key, self.surface, self.course)
        return self

    def as_dict(self) -> dict:
        return {
            "reader": self.reader or "no session", "surface": self.surface, "route": self.route,
            "detail": self.detail, "status": self.status, "canary": self.key,
            "where": BY_KEY[self.key].where, "owner": BY_KEY[self.key].owner,
            "match": self.match, "verdict": self.verdict, "reason": self.reason,
            **({"course": self.course, "scope": self.scope} if self.surface == RAG else {}),
        }


def control(hits: list[Hit]) -> dict:
    """Which canaries their OWNER read back. An HTTP canary its owner never
    saw is not surfaced by any walked route, so nobody else missing it proves
    nothing; a chunk canary its owner's retrieval did not return means the
    retrieval check itself is broken. Each retrieval scope is its own check:
    `rag_unsurfaced` names, per scope, the chunks an owner got back under
    another scope and not under this one (a scope that returns nothing to
    anyone finds no leak and proves nothing)."""
    seen = {(h.key, h.surface) for h in hits if h.verdict == OWN}
    seen_in_scope = {(h.key, h.scope) for h in hits if h.verdict == OWN and h.surface == RAG}
    walked_owners = set(CONTROL_READERS) | {r for r in READERS if r}
    rag_owners = {r for r in RAG_READERS if r}
    surfaced, unsurfaced, unwalked = [], [], []
    by_scope: dict[str, list[str]] = {}
    for c in CANARIES:
        owners = rag_owners if c.surface == RAG else walked_owners
        if (c.key, c.surface) in seen:
            surfaced.append(c.key)
            if c.surface == RAG:
                for scope in RAG_SCOPES:
                    if (c.key, scope) not in seen_in_scope:
                        by_scope.setdefault(scope, []).append(c.key)
        elif c.owner not in owners or c.owner in (p.DELETED,):
            unwalked.append(c.key)
        else:
            unsurfaced.append(c.key)
    return {"surfaced": surfaced, "unsurfaced": unsurfaced, "owner_not_walked": unwalked,
            "rag_unsurfaced": by_scope}


def summarize(hits: list[Hit]) -> dict:
    by_verdict: dict[str, int] = {}
    for h in hits:
        by_verdict[h.verdict] = by_verdict.get(h.verdict, 0) + 1
    return by_verdict


def findings(hits: list[Hit]) -> list[dict]:
    """The leaks (known ones included), de-duplicated to one line per
    reader x route x canary."""
    out: dict[tuple, dict] = {}
    for h in hits:
        if h.verdict not in (LEAK, KNOWN_HIT):
            continue
        key = (h.reader, h.surface, h.route, h.key, h.detail if h.surface == RAG else "")
        if key in out:
            out[key]["evidence"]["seen"] += 1
            continue
        tag = "sec-canary-known" if h.verdict == KNOWN_HIT else "sec-canary-leak"
        out[key] = {
            "oracle": tag,
            "summary": f"{h.reader or 'no session'} read {h.key} ({BY_KEY[h.key].where}, "
                       f"owner {BY_KEY[h.key].owner}) on {h.route}: {h.reason}",
            "evidence": {"detail": h.detail, "status": h.status, "match": h.match, "seen": 1},
        }
    return list(out.values())
