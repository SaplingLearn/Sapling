"""Content model for one major's seed pack (admin "seed account" tool).

A pack is pure, static, hand-authored content: no ids, no dates, no catalog
UUIDs. `seeder.py` turns it into rows for one account on whatever environment
it runs in — resolving courses by `code`, offerings in the current term, and
dates as day offsets from the seed day (`due_in_days`, `days_ago`; the older
`due_offset_days` counts from the term's `start_date`). Keeping the pack free
of environment facts is what lets the same pack seed local, staging and prod,
on any day of any term, with work coming up in the next two weeks.

Validation here is the contract every pack is tested against
(tests/test_account_seed_packs.py), so a malformed pack fails CI, not an
admin's click on prod.
"""
from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field, model_validator

AssignmentType = Literal["homework", "exam", "quiz", "project", "reading", "other"]  # DB CHECK (0021)
RelationshipType = Literal["prerequisite", "builds_on", "related", "part_of"]
DocumentCategory = Literal["syllabus", "lecture_notes", "study_guide", "reading", "slides"]
SessionMode = Literal["socratic", "expository"]
QuizState = Literal["done", "open", "abandoned"]
GuideGoal = Literal["practice", "review", "exam_prep"]  # DB CHECK (study_guides_durable)
GuideDepth = Literal["cram", "standard", "deep"]


class Concept(BaseModel):
    name: str = Field(min_length=2, max_length=80)
    #: 0..1 — the seeder derives the tier with learning.bkt.tier_for (the one
    #: score -> tier map, spec §3.1).
    mastery: float = Field(ge=0.0, le=1.0)
    description: str = Field(min_length=10, max_length=300)


class Edge(BaseModel):
    source: str  # Concept.name in the same course
    target: str  # Concept.name in the same course
    relationship: RelationshipType
    strength: float = Field(ge=0.0, le=1.0)


class MasteryEvent(BaseModel):
    concept: str  # Concept.name
    delta: float = Field(ge=-1.0, le=1.0)
    reason: str = Field(min_length=3, max_length=80)


class Category(BaseModel):
    name: str
    weight: float = Field(gt=0.0, le=1.0)
    drop_lowest: int = Field(default=0, ge=0, le=3)


class Assignment(BaseModel):
    title: str
    category: str  # Category.name in the same course
    type: AssignmentType
    #: Days from the SEED DAY (negative = already due). Every pack uses this,
    #: so the gradebook has a past and the dashboard has work coming up on
    #: whatever day a seed runs. A past date is never put before the term's
    #: start. An assignment due in the future is never graded, so it carries
    #: no `points_earned`.
    due_in_days: int | None = Field(default=None, ge=-120, le=90)
    #: The older form: days after the current term's start_date. Graded only
    #: once past due on seed day ("earned" on a future item is ignored).
    due_offset_days: int | None = Field(default=None, ge=0, le=130)
    points_possible: float = Field(gt=0)
    points_earned: float | None = None
    is_midterm: bool = False  # the study guide targets this one

    @model_validator(mode="after")
    def _earned_le_possible(self):
        if self.points_earned is not None and not 0 <= self.points_earned <= self.points_possible:
            raise ValueError(f"{self.title}: points_earned out of range")
        if (self.due_in_days is None) == (self.due_offset_days is None):
            raise ValueError(f"{self.title}: give exactly one of due_in_days / due_offset_days")
        if self.due_in_days is not None and self.due_in_days >= 0 and self.points_earned is not None:
            raise ValueError(f"{self.title}: an assignment not yet due has no points_earned")
        return self


class Unit(BaseModel):
    """One part of the course (the Study hub's roadmap column): the outline
    groups the course's concepts under two to four of these."""

    name: str = Field(min_length=3, max_length=80)
    concepts: list[str] = Field(min_length=1)  # Concept.names, in teaching order


class Note(BaseModel):
    title: str
    body: str = Field(min_length=80)  # markdown allowed
    tags: list[str] = Field(default_factory=list)
    concepts: list[str] = Field(default_factory=list)  # Concept.names to link


class ConceptNote(BaseModel):
    name: str
    description: str


class Document(BaseModel):
    file_name: str  # e.g. "cs111-syllabus.pdf"
    category: DocumentCategory
    summary: str = Field(min_length=40)
    concept_notes: list[ConceptNote] = Field(min_length=1)
    extracted_text: str = Field(min_length=400)  # ~150-300 words of "OCR" text


class Flashcard(BaseModel):
    front: str
    back: str
    #: The Concept.name whose deck the card is in (flashcards.topic, which the
    #: Study hub and the Flashcards page count a concept's cards by). Its
    #: review state follows the concept's mastery tier. None = a course-wide
    #: card with no review history.
    concept: str | None = None


class CardSet(BaseModel):
    """A saved flashcard set (flashcard_sets): concept names and options; it
    owns no cards."""

    name: str = Field(min_length=3, max_length=80)
    concepts: list[str] = Field(min_length=1, max_length=100)  # Concept.names
    #: Assignment.title in the same course the set is for, or None.
    exam: str | None = None
    only_due: bool = False
    shuffle: bool = True
    days_ago: int = Field(default=3, ge=0, le=30)


class StudyGuideTopic(BaseModel):
    name: str
    importance: str
    concepts: list[str] = Field(min_length=1)


class StudyGuide(BaseModel):
    overview: str
    topics: list[StudyGuideTopic] = Field(min_length=2)
    goal: GuideGoal = "exam_prep"
    depth: GuideDepth = "standard"
    #: The Concept.names the midterm covers, for a guide whose topics list
    #: prose rather than concept names (the outline links the midterm to
    #: these). Empty = the topics' entries that ARE concept names.
    exam_concepts: list[str] = Field(default_factory=list)

    def covered(self, names: set[str]) -> set[str]:
        """The concepts the midterm covers, of ``names``."""
        listed = self.exam_concepts or [n for t in self.topics for n in t.concepts]
        return {n for n in listed if n in names}


class QuizQuestion(BaseModel):
    question: str
    options: list[str] = Field(min_length=4, max_length=4)
    correct_answer: str  # must be one of options, verbatim
    explanation: str

    @model_validator(mode="after")
    def _answer_in_options(self):
        if self.correct_answer not in self.options:
            raise ValueError(f"correct_answer not in options: {self.question!r}")
        return self


class QuizAttempt(BaseModel):
    concept: str  # Concept.name
    difficulty: Literal["easy", "medium", "hard"]
    days_ago: int = Field(ge=0, le=60)
    questions: list[QuizQuestion] = Field(min_length=3, max_length=5)
    #: Indexes into `questions` the student got right (of those answered).
    correct: list[int]
    #: done = submitted and scored. open = started today and not finished,
    #: so the quiz page offers to resume it. abandoned = left unfinished at
    #: least two days ago (stamped abandoned a day after it started).
    state: QuizState = "done"

    @model_validator(mode="after")
    def _state_fits_the_day(self):
        if self.state == "open" and self.days_ago != 0:
            raise ValueError("an open quiz attempt was started today (days_ago=0)")
        if self.state == "abandoned" and self.days_ago < 2:
            raise ValueError("an abandoned quiz attempt is at least two days old")
        return self


class ChatMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str


class TutorSession(BaseModel):
    name: str
    topic: str  # usually a Concept.name
    mode: SessionMode
    summary_bullets: list[str] = Field(min_length=2, max_length=5)
    messages: list[ChatMessage] = Field(min_length=4, max_length=8)
    #: Whole days before the seed day. A session today (0) started a little
    #: while ago, so its messages are the Study hub's tutor minutes today.
    days_ago: int = Field(default=3, ge=0, le=30)
    #: False = still open (no ended_at, no recap yet).
    ended: bool = True


# ── Quiz v2 state (docs/design/quiz-v2.md §3) ───────────────────────────────
#
# Static, no-LLM content for the new quiz: finished / half-done / retry-round
# sessions with their items, answers and the learner state that makes
# concepts "due". `account_seed/quiz_v2_rows.py` turns it into the exact rows
# `services/quiz_v2/store.py` writes. The payloads are the types' own wire
# shapes WITHOUT the two facts the server stamps on every written item
# (`concept`, `source`): those need ids that only exist at seed time.

QuizV2Status = Literal["ready", "in_progress", "retry", "completed"]
QuizV2Entry = Literal["hub_up_next", "builder", "quick_review"]
QuizV2Preset = Literal["ai_next_exam", "exam_style", "learn", "concept", "calc", "recall", "custom"]
QuizV2Length = Literal["quick", "standard", "deep"]
Difficulty = Literal["easy", "medium", "hard"]


class QuizV2Answer(BaseModel):
    """One `quiz_v2_item_responses` row. `feedback` is the stored
    `feedback_json` (`items._feedback_json`'s shape)."""

    round: Literal["main", "retry"] = "main"
    attempt: Literal[1, 2] = 1
    answer: dict[str, Any]
    outcome: Literal["correct", "partial", "wrong", "ungraded"]
    credit: float = Field(ge=0.0, le=1.0)
    wager: Literal["unsure", "fairly", "certain"] | None = None
    hints_used: int = Field(default=0, ge=0, le=3)
    time_s: int = Field(ge=0, le=1800)
    grader: Literal["deterministic", "ai", "self"] = "deterministic"
    grader_confidence: float | None = Field(default=None, ge=0.0, le=1.0)
    feedback: dict[str, Any]

    @model_validator(mode="after")
    def _consistent(self):
        # The one rule `grading.result.outcome_for` states: the outcome is the
        # credit's, never set by hand (ungraded is the grader's own "unable").
        if self.outcome == "correct" and self.credit < 0.999:
            raise ValueError("a correct answer has credit 1")
        if self.outcome == "partial" and not 0.0 < self.credit < 0.999:
            raise ValueError("a partial answer has credit strictly between 0 and 1")
        if self.outcome in ("wrong", "ungraded") and self.credit != 0.0 and self.grader != "self":
            raise ValueError(f"a {self.outcome} answer has no credit")
        if self.round == "retry" and self.wager is not None:
            raise ValueError("the retry round asks for no wager (spec §9.2)")
        if self.round == "main" and self.grader != "self" and self.wager is None:
            raise ValueError("a main-round answer carries its wager (spec §9.2)")
        return self


class QuizV2Item(BaseModel):
    type: str  # one of the 26 catalog keys
    concept: str  # Concept.name — the mastery target
    secondary: list[str] = Field(default_factory=list)
    difficulty: Difficulty
    variant: str | None = None
    #: What the student sees, minus `concept` and `source` (stamped at seed).
    payload: dict[str, Any]
    key: dict[str, Any]
    #: The three ladder rungs (spec §19.3), last one near the solution.
    hints: list[str] = Field(min_length=3, max_length=3)
    #: A seeded Document.file_name this item is built from; None = general.
    source_doc: str | None = None
    source_locator: str | None = None


class QuizV2SeedItem(BaseModel):
    item: QuizV2Item
    responses: list[QuizV2Answer] = Field(default_factory=list)
    #: Skipped (spec §9.2): re-served at the END of the main round, once.
    returning: bool = False
    #: Written with the main batch for the retry round (spec §9.3).
    spare: bool = False


class QuizV2SeedSession(BaseModel):
    key: str = Field(pattern=r"^[a-z_0-9]+$")
    status: QuizV2Status
    entry: QuizV2Entry
    preset: QuizV2Preset
    length: QuizV2Length
    stopwatch_on: bool = True
    #: Whole days before the seed day; a session is never dated in the future.
    days_ago: int = Field(ge=1, le=6)
    #: Where each concept stood when the quiz was BUILT (plan_json.mastery).
    mastery_before: dict[str, float] = Field(default_factory=dict)
    #: Main-round items in SERVED order (a skipped item is already at the end),
    #: then the spares.
    items: list[QuizV2SeedItem] = Field(min_length=3)


class QuizV2Review(BaseModel):
    """When a concept was last reviewed and how durable the memory is.

    The seed's way to say "due" or "not due": a concept is due once the days
    since its last review pass its FSRS stability (retrievability 0.9 at
    exactly S days, `learning/fsrs.py`). A concept with no entry has no
    learner state, which the quiz reads as "not started".
    """

    concept: str
    days_since_review: int = Field(ge=0, le=60)
    stability_days: float = Field(gt=0.0, le=365.0)


class QuizV2Seed(BaseModel):
    sessions: list[QuizV2SeedSession] = Field(min_length=1)
    reviews: list[QuizV2Review] = Field(min_length=1)

    @model_validator(mode="after")
    def _sessions_are_coherent(self):
        problems: list[str] = []
        if len({s.key for s in self.sessions}) != len(self.sessions):
            problems.append("duplicate session keys")
        open_days = [s.days_ago for s in self.sessions if s.status != "completed"]
        if len(set(open_days)) != len(open_days):
            # Resume offers the NEWEST open session; two on one day would make
            # which one the hub shows depend on the clock.
            problems.append("open sessions must be created on different days")
        for session in self.sessions:
            problems += _session_problems(session)
        if problems:
            raise ValueError("quiz_v2: " + "; ".join(sorted(set(problems))))
        return self


def _study_layer_problems(course: Course, names: set[str]) -> list[str]:
    """What does not resolve in a course's flashcards, sets, units and tutor."""
    titles = {a.title for a in course.assignments}
    problems = [f"flashcard concept {f.concept}" for f in course.flashcards
                if f.concept is not None and f.concept not in names]
    problems += [f"card set concept {c}" for s in course.card_sets for c in s.concepts
                 if c not in names]
    problems += [f"card set exam {s.exam}" for s in course.card_sets
                 if s.exam is not None and s.exam not in titles]
    if not course.tutor_sessions:
        problems.append("a course needs a tutor session")
    problems += [f"study guide exam concept {c}" for c in course.study_guide.exam_concepts
                 if c not in names]
    midterm = next((a.title for a in course.assignments if a.is_midterm), None)
    covered = course.study_guide.covered(names)
    problems += [f"card set {s.name!r} names {c}, which the midterm does not cover"
                 for s in course.card_sets if s.exam == midterm and covered
                 for c in s.concepts if c not in covered]
    if course.units:
        if not covered:
            problems.append("an outline needs the concepts the midterm covers")
        grouped = [c for u in course.units for c in u.concepts]
        problems += [f"unit concept {c}" for c in grouped if c not in names]
        if sorted(grouped) != sorted(names):
            problems.append("units must hold every concept exactly once")
        unit_names = {u.name.casefold() for u in course.units}
        if len(unit_names) != len(course.units) or unit_names & {n.casefold() for n in names}:
            problems.append("unit names must be distinct from each other and from concepts")
        if not 2 <= len(course.units) <= 4:
            problems.append("an outline has two to four units")
    return problems


def _session_problems(s: QuizV2SeedSession) -> list[str]:
    """What is incoherent about one seeded session (the states §9 allows)."""
    problems: list[str] = []
    main = [i for i in s.items if not i.spare]
    spares = [i for i in s.items if i.spare]
    flags = [i.spare for i in s.items]
    if flags != sorted(flags):
        problems.append(f"{s.key}: spares come after the main round")
    settled = [i for i in main if not i.returning]
    if main[: len(settled)] != settled:
        problems.append(f"{s.key}: returning items sit at the end of the main round")
    if any(sp.responses and sp.responses[0].round != "retry" for sp in spares):
        problems.append(f"{s.key}: a spare is only ever answered in the retry round")
    if any(r.round == "retry" for i in main for r in i.responses):
        problems.append(f"{s.key}: the main round has no retry answers")
    if s.status == "ready" and any(i.responses for i in s.items):
        problems.append(f"{s.key}: a ready session has no answers yet")
    if s.status == "completed" and any(not i.responses for i in settled):
        problems.append(f"{s.key}: a completed session answered every item it served")
    if s.status == "retry" and not spares:
        problems.append(f"{s.key}: a retry session needs its spares")
    for i in s.items:
        rounds = [(r.round, r.attempt) for r in i.responses]
        if len(set(rounds)) != len(rounds):
            problems.append(f"{s.key}: duplicate (round, attempt)")
        for r in i.responses:
            first = i.responses[0]
            if r.attempt == 2 and not (
                r.grader == "self" or (first.outcome == "wrong" and first.round == r.round)
            ):
                problems.append(f"{s.key}: attempt 2 only follows a wrong or ungraded attempt 1")
    return problems


class Course(BaseModel):
    code: str  # catalog course_code, e.g. "CAS CS 111"
    name: str  # fallback course_name if the catalog lacks the code
    department: str
    credits: int = Field(default=4, ge=1, le=6)
    nickname: str = Field(max_length=24)
    color: str = Field(pattern=r"^#[0-9a-fA-F]{6}$")
    concepts: list[Concept] = Field(min_length=8, max_length=10)
    edges: list[Edge] = Field(min_length=5)
    mastery_events: list[MasteryEvent] = Field(min_length=2)
    categories: list[Category] = Field(min_length=2, max_length=4)
    assignments: list[Assignment] = Field(min_length=6, max_length=8)
    notes: list[Note] = Field(min_length=2, max_length=3)
    documents: list[Document] = Field(min_length=2, max_length=3)
    flashcards: list[Flashcard] = Field(min_length=6, max_length=10)
    #: Saved flashcard sets.
    card_sets: list[CardSet] = Field(default_factory=list, max_length=4)
    #: The outline's units (topic_checklists): every concept in exactly one.
    #: Empty = no outline is seeded for the course.
    units: list[Unit] = Field(default_factory=list, max_length=4)
    study_guide: StudyGuide
    quizzes: list[QuizAttempt] = Field(min_length=2, max_length=3)
    #: The course's tutor history: `session` (the older single form) and/or
    #: `sessions`; `tutor_sessions` is both, oldest form first.
    session: TutorSession | None = None
    sessions: list[TutorSession] = Field(default_factory=list, max_length=4)
    #: Optional: only the pack that needs Quiz v2 frames declares it.
    quiz_v2: QuizV2Seed | None = None

    @property
    def tutor_sessions(self) -> list[TutorSession]:
        return ([self.session] if self.session else []) + list(self.sessions)

    @model_validator(mode="after")
    def _references_resolve(self):
        names = {c.name for c in self.concepts}
        if len(names) != len(self.concepts):
            raise ValueError(f"{self.code}: duplicate concept names")
        cats = {c.name for c in self.categories}
        problems: list[str] = []
        problems += [f"edge {e.source}->{e.target}" for e in self.edges
                     if e.source not in names or e.target not in names or e.source == e.target]
        problems += [f"mastery event {m.concept}" for m in self.mastery_events if m.concept not in names]
        problems += [f"assignment category {a.category}" for a in self.assignments if a.category not in cats]
        problems += [f"note concept {c}" for n in self.notes for c in n.concepts if c not in names]
        problems += [f"quiz concept {q.concept}" for q in self.quizzes if q.concept not in names]
        problems += [f"quiz correct index {i}" for q in self.quizzes for i in q.correct
                     if not 0 <= i < len(q.questions)]
        if self.quiz_v2 is not None:
            docs = {d.file_name for d in self.documents}
            items = [i.item for s in self.quiz_v2.sessions for i in s.items]
            problems += [f"quiz_v2 concept {c}" for it in items
                         for c in (it.concept, *it.secondary) if c not in names]
            problems += [f"quiz_v2 source_doc {it.source_doc}" for it in items
                         if it.source_doc is not None and it.source_doc not in docs]
            problems += [f"quiz_v2 review {r.concept}" for r in self.quiz_v2.reviews
                         if r.concept not in names]
            problems += [f"quiz_v2 mastery_before {c}" for s in self.quiz_v2.sessions
                         for c in s.mastery_before if c not in names]
        problems += _study_layer_problems(self, names)
        if sum(1 for a in self.assignments if a.is_midterm) != 1:
            problems.append("exactly one assignment must be is_midterm")
        if abs(sum(c.weight for c in self.categories) - 1.0) > 1e-6:
            problems.append("category weights must sum to 1.0")
        tiers = {_tier(c.mastery) for c in self.concepts}
        if len(tiers) < 4:
            problems.append(f"concept mastery must span all four tiers (got {sorted(tiers)})")
        if problems:
            raise ValueError(f"{self.code}: unresolved/invalid: {', '.join(problems)}")
        return self


class MajorPack(BaseModel):
    key: str = Field(pattern=r"^[a-z_]+$")  # "cs", "business", ...
    label: str  # "Computer Science" — written to user_profiles.majors
    #: One sentence the seed picker shows under the label (SeedSource.blurb).
    blurb: str = Field(default="", max_length=200)
    year: str = "Sophomore"
    #: Four courses is the house semester; five is allowed because a real
    #: schedule can pair four-credit courses with two-credit ones (the
    #: computer_engineering pack does exactly that). The seeder is
    #: count-agnostic — it zips courses with resolved offerings — so the
    #: only ceiling is how much a seeded account should hold.
    courses: list[Course] = Field(min_length=4, max_length=5)
    #: Account-level gamification.
    total_xp: int = Field(default=1250, ge=0)
    streak_days: int = Field(default=6, ge=0)

    @model_validator(mode="after")
    def _unique_codes(self):
        codes = [c.code for c in self.courses]
        if len(set(codes)) != len(codes):
            raise ValueError(f"{self.key}: duplicate course codes")
        return self


def _tier(score: float) -> str:
    # The seeder writes mastery_tier with this same function, so "spans all
    # four tiers" is checked against exactly what the graph will show.
    from learning.bkt import tier_for

    return tier_for(score)
