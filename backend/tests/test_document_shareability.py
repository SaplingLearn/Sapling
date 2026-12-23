"""#630: the real document category on chunks, and what may be shared at all.

`index_document_chunks` hardcoded `"category": "document"`. The classifier's
category did reach the indexer — it picks the chunking strategy — and was then
dropped at the persist call, so every chunk in the store claimed to be the same
kind of thing. Worse, nothing asked whether the document was the *course's* to
share: completed homework, graded work and private notes all entered the shared
pool on the strength of the uploader's consent flag alone, which is an
academic-integrity problem as well as a privacy one.

The policy matrix lives in tests/test_chunk_visibility.py
(`TestDecideVisibility`). These pin the plumbing: the classifier's new field,
the category reaching the row, and the route feeding both into the decision.
"""
from unittest.mock import MagicMock, patch

import pytest
from tests.split_patches import patch_documents


# ── The classifier's new field ───────────────────────────────────────────────


def test_classifier_declares_the_three_shareability_buckets():
    """One flat Literal, per the #153 output-schema budget — and the same three
    values the service layer decides on. Two lists that must agree, pinned so
    a value added on one side cannot silently become "unknown" (and therefore
    private) on the other."""
    from typing import get_args

    from agents.classifier import DocumentClassification
    from services.chunk_visibility import SHAREABILITY_VALUES

    field = DocumentClassification.model_fields["shareability"]
    # `Shareability | None`, so the Literal sits one level inside the union —
    # and that optionality is itself deliberate: Gemini can omit a
    # non-required field, and an omission has to arrive as None (private,
    # logged) rather than as a value nobody produced.
    members = get_args(field.annotation)
    assert type(None) in members
    literal = [
        a for m in members for a in get_args(m) if isinstance(a, str)
    ]
    assert set(literal) == set(SHAREABILITY_VALUES)


def test_shareability_is_absent_rather_than_guessed():
    """The field has no shareable default. A cassette or a model response that
    omits it must arrive as None — which `decide_visibility` treats as private
    and logs — rather than as a value nobody produced."""
    from agents.classifier import DocumentClassification

    parsed = DocumentClassification.model_validate({
        "category": "lecture_notes",
        "is_syllabus": False,
        "confidence": 0.9,
        "rationale": "narrative notes",
    })
    assert parsed.shareability is None


def test_the_classifier_prompt_defines_every_bucket():
    """A Literal the prompt never explains is a coin flip. The model has to be
    told what each value means, or the field measures nothing."""
    from agents.classifier import _SYSTEM_PROMPT
    from services.chunk_visibility import SHAREABILITY_VALUES

    for value in SHAREABILITY_VALUES:
        assert value in _SYSTEM_PROMPT, value


# ── The category reaching the row ───────────────────────────────────────────


@patch("services.rag_service._embed_documents_batch")
def test_index_document_chunks_stores_the_category_it_is_given(mock_embed):
    mock_embed.return_value = [[0.1] * 768]
    with patch("services.rag_service.table") as mock_table, \
         patch("services.rag_service.record_contributors"), \
         patch("services.chunk_visibility.shares_class_context", return_value=True):
        mock_table.return_value.upsert.return_value = []
        from services.rag_service import index_document_chunks
        index_document_chunks(
            "CAS CS 330", "doc-1", "u1", ["content"],
            visibility="shared", category="lecture_notes",
        )
        records = mock_table.return_value.upsert.call_args[0][0]

    assert records[0]["category"] == "lecture_notes"


def test_index_document_chunks_refuses_the_catalog_category():
    """`category='catalog'` is the partition two readers key on —
    `learn._get_catalog_chunk` and the quiz's catalog de-dup. A document row
    claiming it would be served as official BU course data, and the id
    namespaces that keep the two apart would no longer be visible in the row."""
    from services.rag_service import index_document_chunks

    with pytest.raises(ValueError, match="catalog"):
        index_document_chunks(
            "CAS CS 330", "doc-1", "u1", ["content"],
            visibility="shared", category="catalog",
        )


def test_index_document_chunks_refuses_to_guess_a_category():
    """Required, for the same reason `visibility` is: a `= "document"` default
    would let a new indexing surface reinstate the hardcoded value silently,
    and every existing test would still pass."""
    from services.rag_service import index_document_chunks

    with pytest.raises(TypeError):
        index_document_chunks(
            "CAS CS 330", "doc-1", "u1", ["content"], visibility="shared",
        )


# ── The route feeds the decision ────────────────────────────────────────────


def _indexer_row(**kw):
    from services.encryption import encrypt_if_present

    row = {
        "id": "doc-1", "user_id": "user-1", "offering_id": "off-1",
        "category": "lecture_notes", "shareability": "course_material",
        "shareability_confidence": 0.9,
        "extracted_text": encrypt_if_present("some extracted text"),
        "summary": None, "deleted_at": None,
        # documents.source (20261212223706_mcp_connect.sql): NOT NULL DEFAULT
        # 'app', so every row the indexer's `*` read returns carries it.
        "source": "app",
    }
    if "confidence" in kw:
        row["shareability_confidence"] = kw.pop("confidence")
    row.update(kw)
    return row


def _run_indexer(**kw):
    """Index one document the way every caller does since #482: through
    `services.document_indexing.index_document`, which reads the category,
    shareability and confidence off the STORED row. These tests used to pass
    them to `routes.documents._index_document_chunks` as arguments; reading
    them back is what lets a re-drive days later reproduce the upload's
    decision instead of re-making it."""
    from services.document_indexing import index_document

    row = _indexer_row(**kw)

    def _table(name):
        m = MagicMock()
        m.select.return_value = (
            [{"course_code": "BIO-101"}] if name == "courses" else [row]
        )
        return m

    with (
        patch("services.document_indexing.table", side_effect=_table),
        patch("services.document_indexing.offering_course_id",
              return_value="course-uuid-1"),
        patch("services.document_indexing.chunk_for_category", return_value=["c1"]),
        patch("services.document_indexing._observe_course_relevance"),
        patch("services.document_indexing.log_event"),
    ):
        index_document("doc-1")


def _indexed_ok():
    from services.rag_service import ChunkIndexResult

    return patch(
        "services.document_indexing.index_document_chunks_detailed",
        return_value=ChunkIndexResult(upserted=1, total=1),
    )


class TestRouteWiring:
    def test_the_classifier_category_reaches_the_chunk_row(self):
        with (
            _indexed_ok() as mock_index,
            patch("services.document_indexing.decide_visibility", return_value="shared"),
        ):
            _run_indexer(category="slides")

        assert mock_index.call_args.kwargs["category"] == "slides"

    def test_shareability_and_confidence_reach_the_decision(self):
        with (
            _indexed_ok(),
            patch("services.document_indexing.decide_visibility",
                  return_value="private") as decide,
        ):
            _run_indexer(shareability="completed_work", confidence=0.42)

        assert decide.call_args.args == ("user-1",)
        kwargs = dict(decide.call_args.kwargs)
        screen = kwargs.pop("screen")
        # The row's provenance (documents.source) reaches the decision too.
        assert kwargs == {"shareability": "completed_work", "confidence": 0.42,
                          "private_course": False, "source": "app"}
        # The share screen always reaches the decision (services/share_screen.py).
        assert screen is not None

    def test_completed_work_is_indexed_private_end_to_end(self):
        """No mock on the decision: the stored row alone must produce a private
        index for a student's own answers, even though this uploader has
        consented to sharing."""
        with (
            _indexed_ok() as mock_index,
            patch("services.chunk_visibility.shares_class_context", return_value=True),
        ):
            _run_indexer(shareability="completed_work", confidence=1.0)

        assert mock_index.call_args.kwargs["visibility"] == "private"

    def test_course_material_from_a_consenting_uploader_is_indexed_shared(self):
        with (
            _indexed_ok() as mock_index,
            patch("services.chunk_visibility.shares_class_context", return_value=True),
        ):
            _run_indexer(shareability="course_material", confidence=0.9)

        assert mock_index.call_args.kwargs["visibility"] == "shared"


# ── The stored decision ─────────────────────────────────────────────────────


def test_the_documents_row_records_its_shareability():
    """Without a stored value, a re-index or backfill has nothing to reproduce
    the decision from, and `decide_visibility(None)` privatises everything —
    exactly the silent corpus loss #628 was."""
    from routes.documents import _persist_document

    inserted: dict = {}

    def _table(name):
        m = MagicMock()
        if name == "documents":
            def _insert(row):
                inserted.update(row)
                return [dict(row)]
            m.insert = _insert
        return m

    result = MagicMock()
    result.classification.category = "assignment"
    result.classification.shareability = "completed_work"
    result.summary.abstract = "abstract"
    result.concepts.concepts = []

    with (
        patch_documents("table", side_effect=_table),
        patch_documents("award_xp_safe"),
        patch("routes.documents.events_service.log_event"),
    ):
        _persist_document(
            user_id="u1", offering_id="off-1", filename="hw4.pdf",
            result=result, request_id=None, course_id="c1", char_count=10,
        )

    assert inserted["shareability"] == "completed_work"


# ── The function-mode seam ──────────────────────────────────────────────────


def test_the_e2e_classifier_handler_supplies_a_shareability():
    """An unsupplied field would make every E2E upload index private — which no
    function-mode assertion would notice, because embedding is disabled below
    the seam and nothing is indexed at all. Keeping the constant honest is the
    only thing that keeps the handler a faithful stand-in."""
    from agents.function_handlers_e2e import E2E_DOC_SHAREABILITY
    from services.chunk_visibility import SHAREABILITY_VALUES

    assert E2E_DOC_SHAREABILITY in SHAREABILITY_VALUES


if __name__ == "__main__":
    pytest.main([__file__])


# ── The not-yet-migrated retry covers one column, and only that one ─────────

#: Columns the insert used to drop when PostgREST said they were absent. Every
#: one is on every environment now (0018, 20260920080526, 20260921063714,
#: 20261114192924), so a missing one is schema drift and has to surface.
_ON_EVERY_ENVIRONMENT = (
    "request_id", "shareability", "index_status", "index_attempts",
    "shareability_confidence", "share_block_reason",
)


def _names(column):
    return Exception(
        "{'code': 'PGRST204', 'message': \"Could not find the "
        f"'{column}' column of 'documents' in the schema cache\"}}"
    )


class TestPersistRetry:
    """`_persist_document` retries the INSERT without `page_count`, so the
    Library redesign's code can run ahead of 20261125062932 (the one migration
    this insert names that is newer than the last production promotion). It
    used to do the same for six older columns; those retries could only hide a
    column the schema had lost, and they are gone."""

    @staticmethod
    def _result():
        result = MagicMock()
        result.classification.category = "lecture_notes"
        result.classification.shareability = "course_material"
        result.summary.abstract = "abstract"
        result.concepts.concepts = []
        return result

    def _persist(self, insert_side_effect):
        from routes.documents import _persist_document

        calls: list[dict] = []

        def _table(name):
            m = MagicMock()
            if name == "documents":
                def _insert(row):
                    calls.append(dict(row))
                    exc = insert_side_effect(len(calls))
                    if exc:
                        raise exc
                    return [dict(row)]
                m.insert = _insert
            return m

        with (
            patch_documents("table", side_effect=_table),
            patch_documents("award_xp_safe"),
            patch("routes.documents.events_service.log_event"),
        ):
            _persist_document(
                user_id="u1", offering_id="off-1", filename="f.pdf",
                result=self._result(), request_id="req-1",
                course_id="c1", char_count=10, page_count=7,
            )
        return calls

    def test_a_missing_page_count_is_retried_without_it_and_nothing_else(self):
        """Only the column the error names is dropped: the replay key and the
        stored sharing decision are in the second insert as they were in the
        first."""
        calls = self._persist(lambda n: _names("page_count") if n == 1 else None)

        assert len(calls) == 2
        assert calls[0]["page_count"] == 7
        assert "page_count" not in calls[1]
        assert {k: v for k, v in calls[0].items() if k != "page_count"} == calls[1]
        assert calls[1]["request_id"] == "req-1"
        assert calls[1]["shareability"] == "course_material"

    @pytest.mark.parametrize("column", _ON_EVERY_ENVIRONMENT)
    def test_a_column_that_is_on_every_environment_is_never_dropped(self, column):
        """A PGRST204 for one of these is the schema having lost a column the
        share decision, the indexing queue or the replay depends on. It is
        raised from the first attempt, not written around."""
        calls: list[dict] = []

        def fail(n):
            calls.append(n)
            return _names(column)

        with pytest.raises(Exception, match=column):
            self._persist(fail)
        assert calls == [1]

    def test_an_unrelated_insert_failure_is_raised_not_retried(self):
        """An FK violation or a transport error must surface as itself."""
        boom = Exception(
            'insert or update on table "documents" violates foreign key '
            'constraint "documents_offering_id_fkey"'
        )

        with pytest.raises(Exception, match="foreign key"):
            self._persist(lambda n: boom)

    def test_a_missing_column_error_naming_no_droppable_column_is_raised(self):
        missing = Exception("PGRST204 could not find the column")

        with pytest.raises(Exception, match="PGRST204"):
            self._persist(lambda n: missing)

    def test_a_second_absent_column_after_page_count_is_raised(self):
        """The retry is for one column. If the insert without `page_count`
        is refused over another column, that is drift: raised, with the
        replay key never dropped on the way."""
        errors = {1: _names("page_count"), 2: _names("request_id")}
        seen: list[int] = []

        def fail(n):
            seen.append(n)
            return errors.get(n)

        with pytest.raises(Exception, match="request_id"):
            self._persist(fail)
        assert seen == [1, 2]

    def test_page_count_named_again_after_being_dropped_is_raised(self):
        """If PostgREST keeps naming a column that is no longer in the row, the
        drop is not what is failing. Raise instead of looping on it."""
        seen: list[int] = []

        def always(n):
            seen.append(n)
            return _names("page_count")

        with pytest.raises(Exception, match="page_count"):
            self._persist(always)
        assert seen == [1, 2]


class TestMissingColumnDetection:
    """`db/connection.py` raises through httpx's `raise_for_status()`, whose
    message is only `Client error '400 Bad Request' for url …` plus an MDN link.
    The PostgREST payload naming the absent column is in the RESPONSE BODY and
    never in the exception string — so the first version of this guard, which
    read `str(exc)`, could never fire."""

    @staticmethod
    def _http_400(body: str):
        import httpx

        req = httpx.Request("POST", "http://localhost:54321/rest/v1/documents")
        resp = httpx.Response(400, request=req, text=body)
        try:
            resp.raise_for_status()
        except httpx.HTTPStatusError as e:
            return e
        raise AssertionError("expected raise_for_status to raise")

    def _absent(self, column):
        return self._http_400(
            '{"code":"PGRST204","message":"Could not find the '
            f"'{column}' column of 'documents' in the schema cache\"}}"
        )

    def test_the_column_is_read_off_the_response_body(self):
        from routes.documents import _missing_column

        assert _missing_column(self._absent("page_count")) == "page_count"

    def test_the_droppable_list_is_page_count_alone(self):
        from routes.documents import _DROPPABLE_COLUMNS

        assert _DROPPABLE_COLUMNS == ("page_count",)

    @pytest.mark.parametrize("column", (*_ON_EVERY_ENVIRONMENT, "offering_id", "extracted_text"))
    def test_a_missing_column_we_do_not_drop_names_nothing(self, column):
        """Anything else absent is a real schema problem and must surface,
        not be retried away."""
        from routes.documents import _missing_column

        assert _missing_column(self._absent(column)) is None

    def test_an_unrelated_failure_names_no_column(self):
        from routes.documents import _missing_column

        exc = self._http_400(
            '{"code":"23503","message":"insert or update on table '
            '\\"documents\\" violates foreign key constraint"}'
        )
        assert _missing_column(exc) is None

    def test_an_exception_with_no_response_falls_back_to_its_text(self):
        from routes.documents import _missing_column

        assert _missing_column(
            Exception("PGRST204 Could not find the 'page_count' column")
        ) == "page_count"
