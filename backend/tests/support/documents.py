"""Shared by the document route and pipeline tests (#927)."""

from __future__ import annotations

import io
from collections import defaultdict

from fastapi.testclient import TestClient

from db.scope import in_service_scope
from main import app
from tests.db_fakes import match_filters
from tests.split_patches import patch_documents


client = TestClient(app)


def _mock_validate_user():
    """Patch _validate_user to always succeed."""
    return patch_documents("_validate_user", return_value=None)


def _doc_text(label: str = "document") -> str:
    """Extraction output long enough to clear `MIN_EXTRACTED_CHARS`.

    The upload routes reject documents whose extracted text is near-empty (a
    rasterized PDF has no text layer, so extraction returns "" with no
    exception to catch). Happy-path fixtures therefore have to supply as much
    text as a real document would - a bare "text" is now indistinguishable
    from a failed extraction.

    `label` is preserved so each fixture still reads as its own document.
    """
    return (
        f"{label}. This sample body gives the upload fixture enough extracted "
        "text to look like a document that was actually read successfully."
    )


def _make_upload(
    filename="notes.pdf",
    content_type="application/pdf",
    content=b"%PDF-1.4 sample content for testing",
    course_id="course-1",
    user_id="u1",
):
    """Helper: build a multipart upload request.

    Targets /upload/sync so the response is a single JSON dict. The
    streaming /upload route is exercised separately in stream-specific
    tests.
    """
    return client.post(
        "/api/documents/upload/sync",
        files={"file": (filename, io.BytesIO(content), content_type)},
        data={"course_id": course_id, "user_id": user_id},
    )


def _make_orchestrator_result(
    *,
    category="lecture_notes",
    is_syllabus=False,
    summary_abstract="A concise overview.",
    concept_names=None,
    syllabus_assignments=None,
    grading_categories=None,
    course_title=None,
    graph_updated=False,
):
    """Build a DocumentProcessingResult with sensible defaults for tests."""
    from agents.classifier import DocumentClassification
    from agents.summary import Summary
    from agents.concept_extraction import Concept, ConceptList
    from agents.syllabus_extraction import (
        SyllabusAssignment, SyllabusAssignments, GradingCategory,
    )
    from agents.document import DocumentProcessingResult

    classification = DocumentClassification(
        category=category, is_syllabus=is_syllabus,
        confidence=0.9, rationale="test",
    )
    summary = Summary(
        headline="Test doc",
        abstract=summary_abstract,
        key_points=["a", "b", "c"],
    )
    concepts = ConceptList(concepts=[
        Concept(name=n, description="d", importance=0.5)
        for n in (concept_names or ["Concept A"])
    ])
    syllabus = None
    if is_syllabus:
        syllabus = SyllabusAssignments(
            course_title=course_title,
            instructor=None,
            assignments=[
                SyllabusAssignment(**a) for a in (syllabus_assignments or [])
            ],
            grading_categories=[
                GradingCategory(**c) for c in (grading_categories or [])
            ],
        )
    return DocumentProcessingResult(
        classification=classification,
        summary=summary,
        concepts=concepts,
        syllabus=syllabus,
        graph_updated=graph_updated,
    )


def _parse_sse_stream(raw: bytes) -> list[dict]:
    """Parse an EventSourceResponse byte stream into a list of {event, data} dicts.

    SSE wire format: blank-line separated blocks; each block has lines like
    `event: <name>` and `data: <json>`. Comments and empty lines are skipped.
    """
    text = raw.decode("utf-8")
    events: list[dict] = []
    cur: dict = {}
    for line in text.splitlines():
        if not line.strip():
            if cur:
                events.append(cur)
                cur = {}
            continue
        if line.startswith(":"):
            continue
        if ":" not in line:
            continue
        field, _, value = line.partition(":")
        cur[field.strip()] = value.lstrip()
    if cur:
        events.append(cur)
    return events


class FakeDB:
    """documents, document_blobs, document_blob_blocks and courses, as the
    originals code uses them. Records whether each call ran as the service."""

    KEYS = {"document_blobs": ("school_scope", "sha256"), "document_blob_blocks": ("sha256",)}

    def __init__(self):
        self.rows: dict[str, list[dict]] = defaultdict(list)
        self.calls: list[tuple[str, str, bool]] = []
        self.fail: set[tuple[str, str]] = set()

    def __call__(self, name):
        return _Handle(self, name)

    def _note(self, name, verb):
        self.calls.append((name, verb, in_service_scope()))
        if (name, verb) in self.fail:
            raise RuntimeError(f"{name}.{verb} failed (test)")


class _Handle:
    def __init__(self, db: FakeDB, name: str):
        self.db, self.name = db, name

    def select(self, columns="*", filters=None, order=None, limit=None, **_):
        self.db._note(self.name, "select")
        hits = [dict(r) for r in self.db.rows[self.name] if match_filters(r, filters)]
        if order:
            col, _, direction = order.partition(".")
            hits.sort(key=lambda r: r.get(col) or "", reverse=direction == "desc")
        return hits[:limit] if limit else hits

    def insert(self, row):
        self.db._note(self.name, "insert")
        self.db.rows[self.name].append(dict(row))
        return [dict(row)]

    def insert_ignore_duplicates(self, row, on_conflict="id"):
        self.db._note(self.name, "insert_ignore_duplicates")
        cols = on_conflict.split(",")
        if any(all(r.get(c) == row.get(c) for c in cols) for r in self.db.rows[self.name]):
            return []
        self.db.rows[self.name].append(dict(row))
        return [dict(row)]

    def update(self, data, filters=None, **_):
        self.db._note(self.name, "update")
        hits = [r for r in self.db.rows[self.name] if match_filters(r, filters)]
        for r in hits:
            r.update(data)
        return [dict(r) for r in hits]

    def delete(self, filters):
        self.db._note(self.name, "delete")
        gone = [r for r in self.db.rows[self.name] if match_filters(r, filters)]
        self.db.rows[self.name] = [r for r in self.db.rows[self.name] if r not in gone]
        return gone


#: offering -> course; course -> school (None = a schoolless course).
OFFERINGS = {"off-a": "course-1", "off-b": "course-2", "off-other": "course-9",
             "off-none": "course-x", "off-none-2": "course-y"}
SCHOOLS = {"course-1": "school-1", "course-2": "school-1", "course-9": "school-2",
           "course-x": None, "course-y": None}


class _FakeSandboxedPdf:
    """A ``services.pdf_sandbox.SandboxedPdf`` stand-in (pdfium renders in a
    child process there): every page renders to a 2x2 white image."""

    def __init__(self, pages):
        self.pages = pages
        self.rendered = []

    def __len__(self):
        return self.pages

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return None

    def render(self, index, scale=2.0):
        from PIL import Image
        self.rendered.append((index, scale))
        return Image.new("RGB", (2, 2), color="white")


def _fake_pdf(pages=2):
    return _FakeSandboxedPdf(pages)
