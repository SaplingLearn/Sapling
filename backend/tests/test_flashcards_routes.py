"""Route tests for /api/flashcards — the semester-scoped read/list and the
term-scoped generation context (#141).

The list route (`GET /user/{user_id}`) is user-wide (no course id), so its
`semester` filter works on the cards' `offering_id`: cards whose offering
belongs to the selected term stay, cards from other terms are hidden, and
term-less cards (offering_id NULL — e.g. AI-generated ones) stay visible under
ANY selection so picking a term never makes them unreachable. An unknown label
degrades to "term-less cards only" — never a 500, never everything.

Generation (`POST /generate`) grounds its context through the grounding base
(services/grounding, the `flashcards` profile) in the user's own documents
for the course (by `course_id` when sent, else the topic matched against the
user's enrolled courses); with a `semester` those documents come from THAT
term's offering — a term with no offering contributes no documents. No
course → no documents: never every document the user owns (#829).
"""
import contextlib
from unittest.mock import MagicMock, patch

import pytest

from fastapi.testclient import TestClient

from main import app
from services.flashcards.context import _course_grounding
from services.encryption import encrypt
from services.flashcards.context import FlashcardGrounding
from services.grounding import Learner, Passages
from services.grounding.profiles import FLASHCARDS_MAX_DOCUMENTS
from services.academics import COURSE_NOT_ENROLLED_DETAIL
from tests.split_patches import patch_flashcards

client = TestClient(app)

USER_ID = "user_test"

CARDS = [
    {"id": "f-fall", "user_id": USER_ID, "topic": "CS Basics",
     "offering_id": "off-f25", "front": "q1", "back": "a1",
     "times_reviewed": 0, "last_rating": None, "last_reviewed_at": None,
     "created_at": "2026-01-03T00:00:00Z"},
    {"id": "f-spring", "user_id": USER_ID, "topic": "Linear Algebra",
     "offering_id": "off-s26", "front": "q2", "back": "a2",
     "times_reviewed": 0, "last_rating": None, "last_reviewed_at": None,
     "created_at": "2026-01-02T00:00:00Z"},
    {"id": "f-unscoped", "user_id": USER_ID, "topic": "Trivia",
     "offering_id": None, "front": "q3", "back": "a3",
     "times_reviewed": 0, "last_rating": None, "last_reviewed_at": None,
     "created_at": "2026-01-01T00:00:00Z"},
]


def _tables(term_offerings):
    """table() stand-in: all CARDS for flashcards, `term_offerings` rows for
    the course_offerings term lookup."""
    def side_effect(name):
        m = MagicMock()
        if name == "flashcards":
            m.select.return_value = list(CARDS)
        elif name == "course_offerings":
            m.select.return_value = term_offerings
        else:
            m.select.return_value = []
        return m
    return side_effect


class TestListFlashcards:
    def test_unscoped_returns_every_card(self):
        with patch("services.flashcards.cards.table", side_effect=_tables([])):
            r = client.get(f"/api/flashcards/user/{USER_ID}")
        assert r.status_code == 200
        assert [c["id"] for c in r.json()["flashcards"]] == [
            "f-fall", "f-spring", "f-unscoped",
        ]

    def test_semester_keeps_that_terms_cards_plus_termless_ones(self):
        with patch("services.flashcards.cards.table", side_effect=_tables([{"id": "off-f25"}])), \
             patch("services.flashcards.cards.term_id_for_label", return_value="term-f25") as tl:
            r = client.get(f"/api/flashcards/user/{USER_ID}?semester=Fall+2025")
        assert r.status_code == 200
        ids = [c["id"] for c in r.json()["flashcards"]]
        assert ids == ["f-fall", "f-unscoped"]  # spring card hidden
        tl.assert_called_once_with("Fall 2025")

    def test_semester_asks_by_the_cards_offerings_not_the_whole_term(self):
        """A term holds more offerings than one PostgREST response (max_rows):
        a term-wide read can miss the card's offering and hide its cards. The
        filter asks for the cards' own offering ids within the term, chunked."""
        term = {"off-f25", *(f"off-other-{i}" for i in range(1500))}
        cards = [dict(CARDS[0], id=f"f-{i}", offering_id=f"off-other-{i}") for i in range(120)]
        calls: list[dict] = []

        def _offerings(cols, filters=None, **_):
            calls.append(filters)
            if "id" not in filters:  # term-wide: PostgREST stops at max_rows
                return [{"id": f"off-other-{i}"} for i in range(500, 1500)]
            asked = set(filters["id"].removeprefix("in.(").removesuffix(")").split(","))
            assert filters["term_id"] == "eq.term-f25"
            return [{"id": o} for o in sorted(asked & term)]

        def side_effect(name):
            m = MagicMock()
            if name == "flashcards":
                m.select.return_value = list(CARDS) + cards
            elif name == "course_offerings":
                m.select.side_effect = _offerings
            else:
                m.select.return_value = []
            return m

        with patch("services.flashcards.cards.table", side_effect=side_effect), \
             patch("services.flashcards.cards.term_id_for_label", return_value="term-f25"):
            r = client.get(f"/api/flashcards/user/{USER_ID}?semester=Fall+2025")
        assert r.status_code == 200
        ids = {c["id"] for c in r.json()["flashcards"]}
        assert ids == {"f-fall", "f-unscoped", *(c["id"] for c in cards)}
        assert len(calls) == 3  # 122 offering ids, 50 per request
        assert all(len(c["id"][4:-1].split(",")) <= 50 for c in calls)

    def test_unknown_semester_degrades_to_termless_cards_only(self):
        with patch("services.flashcards.cards.table", side_effect=_tables([])), \
             patch("services.flashcards.cards.term_id_for_label", return_value=None):
            r = client.get(f"/api/flashcards/user/{USER_ID}?semester=Never+2099")
        assert r.status_code == 200
        assert [c["id"] for c in r.json()["flashcards"]] == ["f-unscoped"]


def _doc_tables(captured, *, courses=(), docs=None, documents_raise=None):
    """table() stand-in for the base's documents read: records the filters
    (and order/limit) sent to `courses` and `documents`."""
    docs = [{"id": "d1", "file_name": "a.pdf", "category": "notes",
             "summary": encrypt("Pointers hold addresses."), "concept_notes": None}] if docs is None else docs

    def side_effect(name):
        m = MagicMock()
        if name == "courses":
            def _courses(cols, filters=None, order=None, limit=None):
                captured["courses"] = {"filters": filters or {}, "order": order, "limit": limit}
                return list(courses)
            m.select.side_effect = _courses
        elif name == "documents":
            def _docs(cols, filters=None, order=None, limit=None):
                if documents_raise:
                    raise documents_raise
                captured["documents"] = {"filters": filters or {}, "order": order, "limit": limit}
                return [dict(d) for d in docs]
            m.select.side_effect = _docs
        else:
            m.select.return_value = []
        return m
    return side_effect


@contextlib.contextmanager
def _base(captured, **kwargs):
    """The base's documents read on `_doc_tables`; passages and the learner
    read nothing (their own tests are below and in test_grounding.py)."""
    tables = _doc_tables(captured, **kwargs)
    with patch("services.grounding.offerings.table", side_effect=tables), \
         patch("services.grounding.documents.table", side_effect=tables), \
         patch("services.grounding.passages.read_passages", return_value=Passages()), \
         patch("services.grounding.learner.read_learner", return_value=Learner()), \
         patch("services.grounding.gathering.report_empty_result"):
        yield


def _get_course_documents(user_id, topic, *, semester=None, course_id=None):
    return _course_grounding(user_id, topic, semester=semester, course_id=course_id).documents


class TestCourseDocumentsByCourseId:
    """#829 root fix: the Study screen sends the selected course's id, so the
    documents resolve by id — no name matching at all."""

    def test_course_id_reads_the_users_docs_in_every_offering_of_the_course(self):
        captured = {}
        with _base(captured), \
             patch("services.grounding.offerings.course_offering_ids",
                   return_value=["off-f25", "off-s26"]) as co, \
             patch("services.grounding.offerings.user_enrolled_course_ids") as enrolled:
            docs = _get_course_documents(USER_ID, "Intro CS", course_id="c1")
        co.assert_called_once_with("c1")
        enrolled.assert_not_called()  # no name match, no enrollment gate
        assert "courses" not in captured
        assert captured["documents"]["filters"] == {
            "user_id": f"eq.{USER_ID}",
            "offering_id": 'in.("off-f25","off-s26")',
            "deleted_at": "is.null",
        }
        assert captured["documents"]["order"] == "created_at.desc,id.desc"
        assert captured["documents"]["limit"] == FLASHCARDS_MAX_DOCUMENTS == 50
        assert docs == [{"file_name": "a.pdf", "category": "notes",
                         "summary": "Pointers hold addresses.", "concept_notes": []}]

    def test_course_id_ignores_a_misleading_topic(self):
        # The topic is only the prompt label once a course id is present.
        captured = {}
        with _base(captured), \
             patch("services.grounding.offerings.course_offering_ids", return_value=["off-1"]):
            _get_course_documents(USER_ID, "Some Other Name", course_id="c1")
        assert "courses" not in captured
        assert captured["documents"]["filters"]["offering_id"] == "eq.off-1"

    def test_course_id_with_semester_is_strict_to_that_terms_offering(self):
        captured = {}
        with _base(captured), \
             patch("services.grounding.offerings.term_id_for_label", return_value="term-f25") as tl, \
             patch("services.grounding.offerings.resolve_offering", return_value="off-f25") as ro, \
             patch("services.grounding.offerings.course_offering_ids") as co:
            docs = _get_course_documents(USER_ID, "Intro CS", semester="Fall 2025", course_id="c1")
        tl.assert_called_once_with("Fall 2025")
        ro.assert_called_once_with("c1", "term-f25", fallback=False)
        co.assert_not_called()
        assert captured["documents"]["filters"]["offering_id"] == "eq.off-f25"
        assert len(docs) == 1

    def test_semester_with_no_offering_yields_no_docs(self):
        captured = {}
        with _base(captured), \
             patch("services.grounding.offerings.term_id_for_label", return_value="term-su26"), \
             patch("services.grounding.offerings.resolve_offering", return_value=None):
            docs = _get_course_documents(USER_ID, "Intro CS", semester="Summer 2026", course_id="c1")
        assert docs == []
        assert "documents" not in captured  # never widened to other terms

    def test_unknown_semester_label_yields_no_docs(self):
        captured = {}
        with _base(captured), \
             patch("services.grounding.offerings.term_id_for_label", return_value=None), \
             patch("services.grounding.offerings.resolve_offering") as ro:
            assert _get_course_documents(USER_ID, "Intro CS", semester="Nope", course_id="c1") == []
        ro.assert_not_called()
        assert "documents" not in captured

    def test_offering_scope_unknown_yields_no_docs(self):
        # course_offering_ids -> None = "could not tell" (it logs); never all docs.
        captured = {}
        with _base(captured), \
             patch("services.grounding.offerings.course_offering_ids", return_value=None):
            assert _get_course_documents(USER_ID, "Intro CS", course_id="c1") == []
        assert "documents" not in captured

    def test_a_document_with_no_category_reads_as_a_document(self):
        captured = {}
        docs = [{"id": "d1", "file_name": "a.pdf", "category": None,
                 "summary": encrypt("S."), "concept_notes": None}]
        with _base(captured, docs=docs), \
             patch("services.grounding.offerings.course_offering_ids", return_value=["off-1"]):
            [doc] = _get_course_documents(USER_ID, "Intro CS", course_id="c1")
        assert doc["category"] == "document"


class TestCourseDocumentsByName:
    """No course id (an older client, or a free-text topic): the name is
    matched against the courses the user is ENROLLED in. Regression for the
    original bug: the lookup filtered `courses.user_id`, a column the abstract
    catalog does not have (0020) — PostgREST 400'd, the blanket except
    returned [], and every generation ran with no documents."""

    def test_name_matched_within_enrolled_courses_deterministically(self):
        captured = {}
        with _base(captured, courses=[{"id": "c-a"}]), \
             patch("services.grounding.offerings.user_enrolled_course_ids",
                   return_value={"c-b", "c-a"}) as enrolled, \
             patch("services.grounding.offerings.course_offering_ids", return_value=["off-1"]) as co:
            docs = _get_course_documents(USER_ID, "Intro CS")
        enrolled.assert_called_once_with(USER_ID)
        assert captured["courses"] == {
            "filters": {"course_name": "eq.Intro CS", "id": "in.(c-a,c-b)"},
            "order": "id.asc",
            "limit": 1,
        }
        co.assert_called_once_with("c-a")
        assert captured["documents"]["filters"]["user_id"] == f"eq.{USER_ID}"
        assert len(docs) == 1

    def test_name_match_with_semester_is_strict(self):
        captured = {}
        with _base(captured, courses=[{"id": "c1"}]), \
             patch("services.grounding.offerings.user_enrolled_course_ids", return_value={"c1"}), \
             patch("services.grounding.offerings.term_id_for_label", return_value="term-f25"), \
             patch("services.grounding.offerings.resolve_offering", return_value="off-f25") as ro:
            _get_course_documents(USER_ID, "Intro CS", semester="Fall 2025")
        ro.assert_called_once_with("c1", "term-f25", fallback=False)
        assert captured["documents"]["filters"]["offering_id"] == "eq.off-f25"

    def test_no_enrolled_course_matches_yields_no_docs_never_the_whole_library(self):
        captured = {}
        with _base(captured, courses=[]), \
             patch("services.grounding.offerings.user_enrolled_course_ids", return_value={"c-other"}):
            docs = _get_course_documents(USER_ID, "Mitosis")
        assert docs == []
        assert "documents" not in captured  # the all-docs read is gone

    def test_no_enrollments_yields_no_docs_without_a_courses_read(self):
        captured = {}
        with _base(captured), \
             patch("services.grounding.offerings.user_enrolled_course_ids", return_value=set()):
            assert _get_course_documents(USER_ID, "Intro CS") == []
            assert _get_course_documents(USER_ID, "Intro CS", semester="Fall 2025") == []
        assert captured == {}


class TestCourseDocumentsFailure:
    def test_lookup_failure_is_logged_and_degrades_to_no_docs(self, caplog):
        captured = {}
        with _base(captured, documents_raise=RuntimeError("PostgREST 400")), \
             patch("services.grounding.offerings.course_offering_ids", return_value=["off-1"]), \
             caplog.at_level("WARNING", logger="services.grounding.gathering"):
            assert _get_course_documents(USER_ID, "Intro CS", course_id="c1") == []
        assert "the documents read failed" in caplog.text
        assert any(r.exc_info for r in caplog.records)

    def test_a_failed_course_lookup_degrades_to_no_grounding(self, caplog):
        with patch("services.grounding.offerings.user_enrolled_course_ids",
                   side_effect=RuntimeError("db down")), \
             caplog.at_level("WARNING", logger="services.flashcards.context"):
            assert _course_grounding(USER_ID, "Intro CS") == FlashcardGrounding()
        assert "could not resolve the course" in caplog.text


class TestGenerateThreadsSemester:
    def test_route_passes_the_semester_into_the_docs_context(self):
        with patch_flashcards("_course_grounding", return_value=FlashcardGrounding()) as gd, \
             patch_flashcards("generate_flashcards", return_value=[{"front": "q", "back": "a"}]), \
             patch_flashcards("table", side_effect=_tables([])), \
             patch_flashcards("check_achievements"):
            r = client.post("/api/flashcards/generate", json={
                "user_id": USER_ID, "topic": "Intro CS", "count": 1,
                "semester": "Fall 2025",
            })
        assert r.status_code == 200
        gd.assert_called_once_with(USER_ID, "Intro CS", semester="Fall 2025", course_id=None,
                                   weak_concepts=True)

    def test_route_passes_the_course_id_into_the_docs_context(self):
        with patch_flashcards("_course_grounding", return_value=FlashcardGrounding()) as gd, \
             patch_flashcards("generate_flashcards", return_value=[{"front": "q", "back": "a"}]), \
             patch_flashcards("enrolled_offering_for_course", return_value="off-c1"), \
             patch_flashcards("table", side_effect=_tables([])), \
             patch_flashcards("check_achievements"):
            r = client.post("/api/flashcards/generate", json={
                "user_id": USER_ID, "topic": "Intro CS", "count": 1, "course_id": "c1",
            })
        assert r.status_code == 200
        gd.assert_called_once_with(USER_ID, "Intro CS", semester=None, course_id="c1",
                                   weak_concepts=True)


class TestOnTopicOnly:
    def test_a_deck_on_one_topic_reads_no_weak_concepts(self):
        from services.flashcards import generate_topic_cards

        with patch_flashcards("_course_grounding", return_value=FlashcardGrounding()) as read, \
             patch_flashcards("generate_flashcards", return_value=[{"front": "q", "back": "a"}]) as gen, \
             patch_flashcards("table", side_effect=_tables([])), \
             patch_flashcards("check_achievements"):
            generate_topic_cards(USER_ID, topic="Bitwise Operators", count=1, on_topic_only=True)
        assert read.call_args.kwargs["weak_concepts"] is False
        assert gen.call_args.kwargs["weak_concepts"] == [] and gen.call_args.kwargs["on_topic_only"] is True


# ── Encryption at rest (#518) ────────────────────────────────────────────────

def _table_recording_flashcard_inserts(captured_inserts):
    """table() stand-in that records every row passed to flashcards.insert()
    into `captured_inserts`, and returns [] for every other select (so
    grounding reads, when not mocked out, degrade harmlessly)."""
    def side_effect(name):
        m = MagicMock()
        m.select.return_value = []
        if name == "flashcards":
            m.insert.side_effect = lambda row: captured_inserts.append(row)
        return m
    return side_effect


class TestGeneratedCardsAreFiledUnderTheirCourse:
    """A card generated for a course is stamped with one of that course's
    offerings, so the list can say which course it belongs to (before this
    every generated card came back with no course at all) — and with the
    offering the list will look for it under: the SELECTED semester's, else
    the one the student is enrolled in. A course the student is not enrolled
    in is refused."""

    def _generate(self, body, *, held=None, enrolled=None, term_id="term-f25", status=200):
        """`held` maps each offering of the course the student is ENROLLED in
        to its term id; `enrolled` is the offering the enrollment gate answers
        (the current term's, else the latest)."""
        captured: list[dict] = []
        held = held or {}

        with patch_flashcards("_course_grounding", return_value=FlashcardGrounding()), \
             patch_flashcards("generate_flashcards", return_value=[{"front": "Q", "back": "A"}]), \
             patch_flashcards("user_offering_ids_for_course",
                              return_value=list(held)) as held_mock, \
             patch_flashcards("term_for_offering",
                              side_effect=lambda oid: {"id": held.get(oid)}), \
             patch_flashcards("enrolled_offering_for_course", return_value=enrolled) as enrolled_mock, \
             patch_flashcards("term_id_for_label", return_value=term_id), \
             patch_flashcards("table",
                              side_effect=_table_recording_flashcard_inserts(captured)), \
             patch_flashcards("check_achievements"):
            r = client.post("/api/flashcards/generate", json={"user_id": USER_ID, "count": 1, **body})
        assert r.status_code == status, r.text
        self.response = r.json()
        self.response_cards = self.response.get("flashcards")
        self.enrolled_mock = enrolled_mock
        return captured, held_mock

    def test_the_selected_semesters_offering_wins(self):
        """With a semester selected the list keeps only that term's cards
        (and term-less ones): filed under the current term's offering instead,
        the cards vanished on reload and were generated (and billed) again."""
        rows, held = self._generate(
            {"topic": "Recursion", "course_id": "c1", "semester": "Fall 2025"},
            held={"off-s26": "term-s26", "off-f25": "term-f25"}, enrolled="off-s26",
        )
        held.assert_called_once_with(USER_ID, "c1")
        assert [r["offering_id"] for r in rows] == ["off-f25"]

    def test_the_selected_semesters_offering_must_be_one_the_student_is_enrolled_in(self):
        """A term holds one offering per section once the offerings sync has
        run, and a student may hold the course in another term only: "the
        selected term's first offering" is then a class they are not in. The
        cards go to the offering they ARE enrolled in."""
        rows, _ = self._generate(
            {"topic": "Recursion", "course_id": "c1", "semester": "Fall 2025"},
            held={"off-s26": "term-s26"}, enrolled="off-s26",
        )
        assert [r["offering_id"] for r in rows] == ["off-s26"]

    def test_a_semester_without_an_offering_of_the_course_falls_to_the_enrollment(self):
        rows, _ = self._generate(
            {"topic": "Recursion", "course_id": "c1", "semester": "Summer 2026"},
            held={}, enrolled="off-s26",
        )
        self.enrolled_mock.assert_called_once_with(USER_ID, "c1")
        assert [r["offering_id"] for r in rows] == ["off-s26"]

    def test_an_unknown_semester_label_falls_to_the_enrollment(self):
        rows, held = self._generate(
            {"topic": "Recursion", "course_id": "c1", "semester": "Nonsense"},
            held={"never": "term-f25"}, enrolled="off-s26", term_id=None,
        )
        held.assert_not_called()
        assert [r["offering_id"] for r in rows] == ["off-s26"]

    def test_without_a_semester_the_students_enrolled_offering_is_stamped(self):
        rows, held = self._generate({"topic": "Recursion", "course_id": "c1"}, enrolled="off-s26")
        held.assert_not_called()
        assert [r["offering_id"] for r in rows] == ["off-s26"]

    @pytest.mark.parametrize("semester", [None, "Fall 2025"])
    @pytest.mark.parametrize("course_id", ["c-not-mine", "no-such-course"])
    def test_a_course_the_student_is_not_enrolled_in_is_refused(self, course_id, semester):
        """As a saved set for it is (404, the "not yours" answer): the cards
        would otherwise be filed under an offering of a class the student is
        not in. Refused before any context read or model call."""
        body = {"topic": "Recursion", "course_id": course_id}
        if semester:
            body["semester"] = semester
        with patch_flashcards("generate_flashcards") as agent, \
             patch_flashcards("_course_grounding") as docs:
            rows, resolve = self._generate(body, enrolled=None,
                                           held={"off-f25": "term-f25"}, status=404)
        assert self.response["detail"] == COURSE_NOT_ENROLLED_DETAIL
        self.enrolled_mock.assert_called_once_with(USER_ID, course_id)
        resolve.assert_not_called()
        agent.assert_not_called()
        docs.assert_not_called()
        assert rows == []

    def test_without_a_course_the_card_stays_unfiled(self):
        rows, resolve = self._generate({"topic": "Anything"})
        resolve.assert_not_called()
        self.enrolled_mock.assert_not_called()
        assert [r["offering_id"] for r in rows] == [None]

    def test_the_response_says_which_course_the_cards_were_filed_under(self):
        """`course_id` is the key the card list derives; the response carries
        it too, so the page need not guess before its next list fetch. It is
        not a `flashcards` column, so it is never part of the insert."""
        rows, _ = self._generate({"topic": "Recursion", "course_id": "c1"}, enrolled="off-s26")
        assert [(c["course_id"], c["offering_id"]) for c in self.response_cards] == [("c1", "off-s26")]
        assert all("course_id" not in row for row in rows)

    def test_a_failed_offering_lookup_costs_no_generation(self):
        """The offering is resolved BEFORE the model is called, so a database
        failure there never throws away cards the student's budget paid for."""
        with patch_flashcards("_course_grounding", return_value=FlashcardGrounding()), \
             patch_flashcards("generate_flashcards") as model, \
             patch_flashcards("enrolled_offering_for_course",
                              side_effect=RuntimeError("db down")), \
             patch_flashcards("table") as t:
            r = TestClient(app, raise_server_exceptions=False).post(
                "/api/flashcards/generate",
                json={"user_id": USER_ID, "topic": "Recursion", "count": 1, "course_id": "c1"},
            )
        assert r.status_code == 500
        model.assert_not_called()
        t.return_value.insert.assert_not_called()


class TestFlashcardEncryption:
    def test_generated_cards_encrypted_at_write(self):
        from services.encryption import bind, decrypt

        plaintext_front = "What is a variable?"
        plaintext_back = "A named storage location for a value."
        plaintext_topic = "CS Basics"
        captured_inserts: list[dict] = []

        with patch_flashcards("_course_grounding", return_value=FlashcardGrounding()), \
             patch_flashcards("generate_flashcards", return_value=[
                 {"front": plaintext_front, "back": plaintext_back},
             ]), \
             patch_flashcards("table",
                   side_effect=_table_recording_flashcard_inserts(captured_inserts)), \
             patch_flashcards("check_achievements"):
            r = client.post("/api/flashcards/generate", json={
                "user_id": USER_ID, "topic": plaintext_topic, "count": 1,
            })

        assert r.status_code == 200
        assert len(captured_inserts) == 1
        for row in captured_inserts:
            assert row["front"] != plaintext_front
            assert row["back"] != plaintext_back
            assert decrypt(row["front"], bind=bind("flashcards", "front", row)) == plaintext_front
            assert decrypt(row["back"], bind=bind("flashcards", "back", row)) == plaintext_back
            # topic stays plaintext (it's a filter column):
            assert row["topic"] == plaintext_topic

        # The API response itself still carries plaintext front/back — the
        # frontend must not see ciphertext for cards it just generated.
        returned = r.json()["flashcards"]
        assert len(returned) == 1
        assert returned[0]["front"] == plaintext_front
        assert returned[0]["back"] == plaintext_back

    def test_import_commit_cards_encrypted_at_write(self):
        from services.encryption import bind, decrypt

        plaintext_front = "Mitosis"
        plaintext_back = "Cell division"
        captured_inserts: list[dict] = []

        def side_effect(name):
            m = MagicMock()
            m.select.return_value = []
            if name == "flashcards":
                m.insert.side_effect = lambda rows: captured_inserts.extend(rows)
            return m

        with patch("routes.flashcards.require_self", return_value=None), \
             patch_flashcards("table", side_effect=side_effect), \
             patch_flashcards("check_achievements"):
            r = client.post("/api/flashcards/import/commit", json={
                "user_id": USER_ID,
                "topic": "Bio",
                "cards": [{"front": plaintext_front, "back": plaintext_back}],
                "dedup": False,
            })

        assert r.status_code == 200
        assert len(captured_inserts) == 1
        row = captured_inserts[0]
        assert row["front"] != plaintext_front
        assert row["back"] != plaintext_back
        assert decrypt(row["front"], bind=bind("flashcards", "front", row)) == plaintext_front
        assert decrypt(row["back"], bind=bind("flashcards", "back", row)) == plaintext_back

    def test_list_decrypts_front_and_back(self):
        from services.encryption import encrypt

        def side_effect(name):
            m = MagicMock()
            if name == "flashcards":
                m.select.return_value = [{
                    "id": "f1", "user_id": USER_ID, "topic": "Bio",
                    "offering_id": None,
                    "front": encrypt("Q"), "back": encrypt("A"),
                    "times_reviewed": 0, "last_rating": None,
                    "last_reviewed_at": None, "created_at": "2026-01-01T00:00:00Z",
                }]
            else:
                m.select.return_value = []
            return m

        with patch("services.flashcards.cards.table", side_effect=side_effect):
            r = client.get(f"/api/flashcards/user/{USER_ID}")

        assert r.status_code == 200
        card = r.json()["flashcards"][0]
        assert card["front"] == "Q"
        assert card["back"] == "A"

    def test_list_tolerates_legacy_plaintext_rows(self):
        def side_effect(name):
            m = MagicMock()
            if name == "flashcards":
                m.select.return_value = [{
                    "id": "f1", "user_id": USER_ID, "topic": "Bio",
                    "offering_id": None,
                    "front": "Q", "back": "A",
                    "times_reviewed": 0, "last_rating": None,
                    "last_reviewed_at": None, "created_at": "2026-01-01T00:00:00Z",
                }]
            else:
                m.select.return_value = []
            return m

        with patch("services.flashcards.cards.table", side_effect=side_effect):
            r = client.get(f"/api/flashcards/user/{USER_ID}")

        assert r.status_code == 200
        card = r.json()["flashcards"][0]
        assert card["front"] == "Q"
        assert card["back"] == "A"


# ── POST /rate and DELETE /{card_id}: the caller's own card only ─────────────


def _one_card_table(found):
    cards_table = MagicMock()
    cards_table.select.return_value = found
    return cards_table


class TestRateAndDeleteAreTheOwnersOnly:
    """Both look the card up by id AND user id; a card that is another
    student's answers exactly like one that does not exist, and is not
    written. The write carries the same two filters."""

    OWN = {"id": "eq.f1", "user_id": f"eq.{USER_ID}"}

    def test_rating_records_the_review_on_the_users_card(self):
        cards_table = _one_card_table([{"id": "f1", "times_reviewed": 2}])
        with patch_flashcards("table", return_value=cards_table), \
             patch_flashcards("check_achievements"):
            r = client.post("/api/flashcards/rate",
                            json={"user_id": USER_ID, "card_id": "f1", "rating": 2})
        # PKG-11 / PKG-14b: every rating is an FSRS review (2 = hard -> FSRS Hard)
        assert r.status_code == 200
        assert r.json()["ok"] is True and r.json()["fsrs_rating"] == 2 and r.json()["due_at"]
        assert cards_table.select.call_args.kwargs["filters"] == self.OWN
        written, = cards_table.update.call_args.args
        assert (written["times_reviewed"], written["last_rating"]) == (3, 2)
        assert written["last_reviewed_at"]
        assert cards_table.update.call_args.kwargs["filters"] == self.OWN

    @pytest.mark.parametrize("rating", [0, 4, 99, -4, 2.5, "easy", None])
    def test_a_rating_the_review_screen_cannot_send_is_a_422_and_unwritten(self, rating):
        """The review screen rates 1 (forgot), 2 (hard) or 3 (easy); nothing
        else is stored in `flashcards.last_rating`."""
        cards_table = _one_card_table([{"id": "f1", "times_reviewed": 2}])
        with patch_flashcards("table", return_value=cards_table), \
             patch_flashcards("check_achievements"):
            r = client.post("/api/flashcards/rate",
                            json={"user_id": USER_ID, "card_id": "f1", "rating": rating})
        assert r.status_code == 422
        cards_table.select.assert_not_called()
        cards_table.update.assert_not_called()

    @pytest.mark.parametrize("rating", [1, 2, 3])
    def test_each_rating_the_review_screen_sends_is_stored(self, rating):
        cards_table = _one_card_table([{"id": "f1", "times_reviewed": 0}])
        with patch_flashcards("table", return_value=cards_table), \
             patch_flashcards("check_achievements"):
            r = client.post("/api/flashcards/rate",
                            json={"user_id": USER_ID, "card_id": "f1", "rating": rating})
        assert r.status_code == 200
        assert cards_table.update.call_args.args[0]["last_rating"] == rating

    def test_rating_a_card_that_is_not_the_users_is_404_and_unwritten(self):
        cards_table = _one_card_table([])
        with patch_flashcards("table", return_value=cards_table), \
             patch_flashcards("check_achievements") as check:
            r = client.post("/api/flashcards/rate",
                            json={"user_id": USER_ID, "card_id": "f1", "rating": 3})
        assert r.status_code == 404 and r.json()["detail"] == "Flashcard not found"
        cards_table.update.assert_not_called()
        check.assert_not_called()

    def test_delete_removes_the_users_card(self):
        cards_table = _one_card_table([{"id": "f1"}])
        with patch_flashcards("table", return_value=cards_table):
            r = client.delete("/api/flashcards/f1", params={"user_id": USER_ID})
        assert r.status_code == 200 and r.json() == {"ok": True}
        assert cards_table.select.call_args.kwargs["filters"] == self.OWN
        assert cards_table.delete.call_args.kwargs["filters"] == self.OWN

    def test_deleting_a_card_that_is_not_the_users_is_404_and_kept(self):
        cards_table = _one_card_table([])
        with patch_flashcards("table", return_value=cards_table):
            r = client.delete("/api/flashcards/f1", params={"user_id": USER_ID})
        assert r.status_code == 404 and r.json()["detail"] == "Flashcard not found"
        cards_table.delete.assert_not_called()

    def test_a_failed_card_read_is_a_500_with_the_error(self):
        cards_table = MagicMock()
        cards_table.select.side_effect = RuntimeError("connection reset")
        with patch_flashcards("table", return_value=cards_table):
            rated = client.post("/api/flashcards/rate",
                                json={"user_id": USER_ID, "card_id": "f1", "rating": 3})
            deleted = client.delete("/api/flashcards/f1", params={"user_id": USER_ID})
        assert (rated.status_code, deleted.status_code) == (500, 500)
        assert rated.json()["detail"] == "connection reset"
        cards_table.update.assert_not_called()
        cards_table.delete.assert_not_called()


class TestListErrors:
    @staticmethod
    def _postgrest_error(status: int, body: dict) -> Exception:
        import httpx

        request = httpx.Request("GET", "http://db/rest/v1/flashcards")
        response = httpx.Response(status, json=body, request=request)
        return httpx.HTTPStatusError(f"{status} error", request=request, response=response)

    def test_a_database_without_the_table_lists_no_cards(self):
        missing = self._postgrest_error(
            404, {"code": "PGRST205", "message": "Could not find the table 'public.flashcards'"})
        with patch("services.flashcards.cards.table", side_effect=missing):
            r = client.get(f"/api/flashcards/user/{USER_ID}")
        assert r.status_code == 200 and r.json() == {"flashcards": [], "due_count": 0}

    def test_a_not_found_that_is_not_the_missing_table_is_a_500(self):
        """Matched on PostgREST's error code, not its text: a 404 from a proxy or
        a missing column says "not found" too, and must not read as no deck."""
        other = self._postgrest_error(
            400, {"code": "42703", "message": "column flashcards.due_at not found"})
        with patch("services.flashcards.cards.table", side_effect=other):
            r = client.get(f"/api/flashcards/user/{USER_ID}")
        assert r.status_code == 500

    def test_any_other_failure_is_a_500_with_the_error(self):
        with patch("services.flashcards.cards.table", side_effect=RuntimeError("connection reset")):
            r = client.get(f"/api/flashcards/user/{USER_ID}")
        assert r.status_code == 500 and r.json()["detail"] == "connection reset"



# ── Weak concepts: the request's course only, off the one skill read ────────


#: (course, node id, concept, stored mirror, (p_known, opps) or None).
#: `graph_nodes.subject` is NULL on every row, as it is for a real account:
#: only seeds ever write it. The mirror column is deliberately the opposite
#: of the skill where the two differ: weak concepts are the A160 skill's.
_NODES = [
    ("c-cs", "n-rec", "Recursion", 0.95, (0.10, 4)),
    ("c-cs", "n-ptr", "Pointers and Memory", 0.90, (0.20, 3)),
    ("c-cs", "n-flow", "Control Flow", 0.05, (0.97, 6)),
    ("c-cs", "n-new", "Big O", 0.90, None),  # never graded: Not started
    ("c-math", "n-eig", "Eigenvalues", 0.05, (0.05, 2)),
    ("c-math", "n-det", "Determinants", 0.15, (0.15, 2)),
]


def _graph_tables(reads):
    """`graph_nodes` honouring the `user_id` / `course_id` filters the
    learner read sends; every read's filters land in `reads`."""
    def side_effect(name):
        m = MagicMock()
        m.select.return_value = []
        m.aselect.return_value = []
        if name == "graph_nodes":
            def _select(columns, filters=None, **_):
                reads.append(dict(filters or {}))
                course = (filters or {}).get("course_id", "").removeprefix("eq.")
                return [{"id": i, "concept_name": n, "mastery_score": mirror}
                        for c, i, n, mirror, _ in _NODES if c == course]
            m.select.side_effect = _select
        return m
    return side_effect


def _read_states(user_id, node_ids, now=None):
    from types import SimpleNamespace

    states = {i: state for _, i, _, _, state in _NODES if state}
    return {n: SimpleNamespace(p_known=states[n][0], opps=states[n][1]) for n in node_ids if n in states}


@contextlib.contextmanager
def _learner_base(reads, *, enrolled=frozenset(), courses=()):
    """The base's learner read on `_graph_tables`; no documents, no passages."""
    def courses_table(name):
        m = MagicMock()
        m.select.return_value = list(courses)
        return m

    with patch("services.grounding.learner.table", side_effect=_graph_tables(reads)), \
         patch("services.grounding.learner.read_states", side_effect=_read_states), \
         patch("services.grounding.learner.report_empty_result"), \
         patch("services.grounding.offerings.offering_ids_for", return_value=[]), \
         patch("services.grounding.offerings.user_enrolled_course_ids", return_value=set(enrolled)), \
         patch("services.grounding.offerings.table", side_effect=courses_table), \
         patch("services.grounding.passages.read_passages", return_value=Passages()), \
         patch("services.grounding.gathering.report_empty_result"):
        yield


class TestWeakConceptsStayInTheRequestsCourse:
    """Generation is told to prioritise the student's weak concepts. With no
    course on the read it took them from EVERY course (the `subject` filter
    matches nothing on a real account, so the fall-back to all nodes always
    fired): a "Recursion" deck in CS was told to prioritise linear algebra."""

    def _weak(self, topic, course_id=None, **base):
        reads: list[dict] = []
        with _learner_base(reads, **base):
            return _course_grounding(USER_ID, topic, course_id=course_id).weak_concepts, reads

    def test_a_course_id_reads_that_courses_concepts_only(self):
        weak, reads = self._weak("Intro to CS", course_id="c-cs")
        # Not started first (as 0), then the lowest skill: never the mirror
        assert weak == ["Big O", "Recursion", "Pointers and Memory"]
        assert reads == [{"user_id": f"eq.{USER_ID}", "course_id": "eq.c-cs"}]

    def test_a_course_with_no_concepts_never_falls_back_to_other_courses(self):
        weak, reads = self._weak("Intro to Bio", course_id="c-bio")
        assert weak == []
        assert reads == [{"user_id": f"eq.{USER_ID}", "course_id": "eq.c-bio"}]

    @pytest.mark.parametrize("topic", ["Recursion", "  recursion "])
    def test_a_topic_that_is_itself_a_concept_gets_no_other_weak_concepts(self, topic):
        weak, _ = self._weak(topic, course_id="c-cs")
        assert weak == []

    def test_without_a_course_a_free_topic_reads_no_weak_concepts(self):
        """No course, no weak concepts (as no documents): the old answer was
        every concept in every course."""
        weak, reads = self._weak("Exam cram", enrolled={"c-cs"}, courses=[])
        assert weak == [] and reads == []

    def test_without_a_course_id_a_topic_naming_an_enrolled_course_reads_that_course(self):
        weak, reads = self._weak("Intro to CS", enrolled={"c-cs"}, courses=[{"id": "c-cs"}])
        assert weak == ["Big O", "Recursion", "Pointers and Memory"]
        assert reads == [{"user_id": f"eq.{USER_ID}", "course_id": "eq.c-cs"}]

    def _prompt_for(self, topic):
        """The prompt the flashcard agent is handed by a real `/generate`."""
        prompts: list[str] = []
        reads: list[dict] = []

        def fake_agent(prompt, **_):
            prompts.append(prompt)
            return [{"front": "Q", "back": "A"}]

        with _learner_base(reads), \
             patch("services.flashcards.importing._run_flashcard_agent", side_effect=fake_agent), \
             patch_flashcards("enrolled_offering_for_course", return_value="off-cs"), \
             patch_flashcards("table"), \
             patch_flashcards("check_achievements"):
            r = client.post("/api/flashcards/generate", json={
                "user_id": USER_ID, "topic": topic, "count": 2, "course_id": "c-cs",
            })
        assert r.status_code == 200
        [prompt] = prompts
        return prompt, r.json()

    def test_the_prompt_for_one_concept_names_no_other_concept(self):
        prompt, body = self._prompt_for("Recursion")
        assert 'Course/Topic: "Recursion"' in prompt
        assert "LOW MASTERY" not in prompt
        for other in ("Eigenvalues", "Determinants", "Pointers and Memory"):
            assert other not in prompt
        assert body["context_used"]["weak_concepts_found"] == 0

    def test_the_prompt_for_a_course_prioritises_that_courses_weak_concepts(self):
        prompt, body = self._prompt_for("Intro to CS")
        assert "prioritize them: Big O, Recursion, Pointers and Memory" in prompt
        assert "Control Flow" not in prompt  # weak on the mirror, strong on the skill
        assert "Eigenvalues" not in prompt and "Determinants" not in prompt
        assert body["context_used"]["weak_concepts_found"] == 3

    def test_the_route_hands_the_course_to_the_grounding_read(self):
        with patch_flashcards("_course_grounding", return_value=FlashcardGrounding()) as read, \
             patch_flashcards("generate_flashcards", return_value=[]), \
             patch_flashcards("enrolled_offering_for_course", return_value="off-cs"), \
             patch_flashcards("table"), \
             patch_flashcards("check_achievements"):
            client.post("/api/flashcards/generate", json={
                "user_id": USER_ID, "topic": "Recursion", "count": 1, "course_id": "c-cs",
            })
        read.assert_called_once_with(USER_ID, "Recursion", semester=None, course_id="c-cs",
                                     weak_concepts=True)


class TestWeakConceptsAreTheSkillsNotTheMirror:
    """Spec §13 A160: one mastery read. The stored `graph_nodes.mastery_score`
    mirror is not decayed and can disagree with the skill; flashcards used to
    read it, so a concept could be weak on the Tree and fine here."""

    def test_a_concept_the_mirror_calls_strong_but_the_skill_calls_weak_is_drilled(self):
        reads: list[dict] = []
        with _learner_base(reads):
            weak = _course_grounding(USER_ID, "Intro to CS", course_id="c-cs").weak_concepts
        assert "Recursion" in weak and "Pointers and Memory" in weak  # mirror 0.95 / 0.90

    def test_a_concept_the_mirror_calls_weak_but_the_skill_calls_strong_is_not(self):
        reads: list[dict] = []
        with _learner_base(reads):
            weak = _course_grounding(USER_ID, "Intro to CS", course_id="c-cs").weak_concepts
        assert "Control Flow" not in weak  # mirror 0.05, skill 0.97

    def test_a_failed_learner_read_costs_only_the_weak_concepts(self):
        reads: list[dict] = []
        with _learner_base(reads), \
             patch("services.grounding.learner.read_states", side_effect=RuntimeError("db down")):
            got = _course_grounding(USER_ID, "Intro to CS", course_id="c-cs")
        assert got.weak_concepts == []


class TestFlashcardPassages:
    """Flashcards read a few course passages for the topic beside the
    documents (the `flashcards` profile: the course's index, the class pool
    plus the reader's own rows, the student named as the reader)."""

    def _read(self, retrieval, **kwargs):
        from services import rag_service

        asked: list[dict] = []

        def retrieve(query, course_id=None, k=5, *args, **kw):
            asked.append({"query": query, "course_id": course_id, "k": k, **kw})
            if isinstance(retrieval, Exception):
                raise retrieval
            return retrieval

        def courses(name):
            m = MagicMock()
            m.select.return_value = [{"course_code": "CAS CS 111"}] if name == "courses" else []
            return m

        with patch.object(rag_service, "retrieve_chunks_detailed", side_effect=retrieve), \
             patch("services.grounding.passages.table", side_effect=courses), \
             patch("services.grounding.offerings.offering_ids_for", return_value=[]), \
             patch("services.grounding.learner.read_learner", return_value=Learner()), \
             patch("services.grounding.gathering.report_empty_result"):
            return _course_grounding(USER_ID, "Recursion", course_id="c-cs", **kwargs), asked

    def test_passages_are_read_for_the_topic_with_the_reader_named(self):
        from services import rag_service

        rows = [{"id": "c1", "chunk_text": " A base case stops it. "}, {"id": "c2", "chunk_text": "  "}]
        got, [asked] = self._read(rag_service.Retrieval(chunks=rows))
        assert got.passages == ["A base case stops it."]
        assert (asked["query"], asked["course_id"], asked["k"]) == ("Recursion", "CAS CS 111", 4)
        assert asked["user_id"] == USER_ID and asked["own_only"] is False
        assert asked["feature"] == "flashcards"

    def test_a_failed_or_skipped_retrieval_degrades_to_no_passages(self):
        from services import rag_service

        assert self._read(rag_service.Retrieval(chunks=[], failed=True))[0].passages == []
        assert self._read(rag_service.Retrieval(chunks=[], skipped=True))[0].passages == []
        assert self._read(RuntimeError("index down"))[0].passages == []

    def test_no_course_reads_no_passages(self):
        from services import rag_service

        with patch.object(rag_service, "retrieve_chunks_detailed") as retrieve, \
             patch("services.grounding.offerings.user_enrolled_course_ids", return_value=set()):
            assert _course_grounding(USER_ID, "Exam cram").passages == []
        retrieve.assert_not_called()

    def test_the_route_puts_the_passages_in_the_prompt_inside_the_envelope(self):
        from services.prompt_safety import UNTRUSTED_END

        prompts: list[str] = []
        material = FlashcardGrounding(passages=["A base case stops it."])
        with patch_flashcards("_course_grounding", return_value=material), \
             patch("services.flashcards.importing._run_flashcard_agent",
                   side_effect=lambda prompt, **_: prompts.append(prompt) or [{"front": "Q", "back": "A"}]), \
             patch_flashcards("enrolled_offering_for_course", return_value="off-cs"), \
             patch_flashcards("table"), \
             patch_flashcards("check_achievements"):
            r = client.post("/api/flashcards/generate", json={
                "user_id": USER_ID, "topic": "Recursion", "count": 1, "course_id": "c-cs",
            })
        assert r.status_code == 200
        [prompt] = prompts
        envelope = prompt[prompt.index("MATERIAL:"):]
        assert "COURSE PASSAGES" in envelope and "A base case stops it." in envelope
        assert envelope.index("A base case stops it.") < envelope.index(UNTRUSTED_END)


def test_flashcards_llm_http_error_answers_as_before_the_split():
    from fastapi import HTTPException

    from routes.flashcards import llm_http_error
    from services.llm_budget import LLMBudgetExceeded, next_reset

    err = llm_http_error(RuntimeError("model down"))
    assert isinstance(err, HTTPException)
    assert (err.status_code, err.detail) == (502, "Gemini error: model down")

    refusal = LLMBudgetExceeded(limit=1, used=2, reset_at=next_reset())
    with pytest.raises(LLMBudgetExceeded):
        llm_http_error(refusal)
