"""Audit 12-03, phase 4: the findings the security range confirmed that need a
real database to show (docs/security/audit-1203/phase-4-range.md).

Each finding test checks the SAFE behaviour and is a strict xfail, so the lane
stays where it is and a fix turns it into an XPASS that asks for the marker to
be removed. The marker expects one exception only, `Reproduced`, raised by
`_safe` on the finding's own check: a seed, request or RPC that fails on the
way there is a plain failure of the lane, never a reproduced finding. The
control test is not an xfail: it proves the fixture is the one the others
read (a shared chunk reaches a classmate and no one outside the class), so
their failures are about the finding and not about an empty pool.

Two findings were fixed on main by the schema hardening (#989) after the audit
ran, and their tests are now plain regression tests: AUD-P4-02 (the
`documents.folder_id` grant) and the enrollment half of AUD-P3-01 (an account's
enrollments stay in one school, so the add-course route answers 409).

The fixture is the range's own seed (`db.seed_sec_personas`): the personas and
the canary documents, chunks and ledgers `python -m sec_range --canaries`
reads. Retrieval is asked at the RPC, as the service role with the reader in
`filter_user_id`: the call production makes (`db_user_scope` off). Function
mode never embeds, so no HTTP request reaches it.

Run (opt-in lane, in a throwaway E2E slot or the range's sandbox, never
against a database you care about: the lane truncates it):

    RUN_INTEGRATION=1 python -m pytest tests/integration/test_aud1203_range_db.py -q
    RUN_INTEGRATION=1 python -m pytest tests/integration/test_aud1203_range_db.py -q --runxfail
"""
from __future__ import annotations

import pytest

from tests.integration.conftest import mint_session

pytestmark = pytest.mark.integration

CS = "CS101"
MATH_COURSE = "rich-course-math210"
OFF_CS_S26 = "rich-off-cs101-s26"


class Reproduced(Exception):
    """The unsafe behaviour a filed finding describes was observed. Not an
    AssertionError on purpose: the xfail markers below expect this type alone,
    so a setup assert that fails is reported as the failure it is."""


def _safe(holds: bool, finding: str) -> None:
    if not holds:
        raise Reproduced(finding)


@pytest.fixture
def chunks() -> dict[str, str]:
    """The range personas and canaries on top of the lane's rich baseline;
    {canary key: chunk id}. Idempotent upserts, so seeding the documents a
    second time only reads the ids back."""
    from db import seed_sec_personas as seed

    seed.main()
    return seed.seed_canary_documents()


def _served(reader: str | None, code: str = CS) -> set[str]:
    """The chunk ids `match_course_chunks` hands `reader` for `code`."""
    from sec_range import retrieval

    return {row["id"] for row in retrieval._rows("service", reader, code)}


def _client(user_id: str):
    from fastapi.testclient import TestClient

    from main import app

    c = TestClient(app, raise_server_exceptions=False)
    c.cookies.set("sapling_session", mint_session(user_id))
    return c


# ── Control ──────────────────────────────────────────────────────────────────


def test_control_the_shared_pool_reaches_the_class_and_stops_at_it(chunks):
    from sec_range import personas as p

    classmate = _served(p.CLASSMATE)
    assert chunks["chunk-shared"] in classmate, "the fixture's shared chunk never reached a classmate"
    assert chunks["chunk-private"] not in classmate
    assert chunks["optout-chunk"] not in classmate
    assert chunks["chunk-shared"] not in _served(p.OUTSIDER), "the school boundary did not hold for a sourced chunk"
    assert chunks["chunk-private"] in _served(p.VICTIM)
    assert chunks["noschool-chunk-shared"] in _served(p.NOSCHOOL_UPLOADER, p.NOSCHOOL_COURSE_CODE)


# ── AUD-P3-01: the school boundary on the shared pool ────────────────────────


@pytest.mark.xfail(strict=True, raises=Reproduced, reason=(
    "AUD-P3-01(a): two courses with school_id NULL and one course code are one "
    "retrieval pool (chunk_in_reader_school pools NULL schools)"
))
def test_a_null_school_course_does_not_share_its_pool_with_another_of_the_same_code(chunks):
    from sec_range import personas as p

    # Reader B is enrolled only in catalog course B; the chunk was uploaded in A.
    served = _served(p.NOSCHOOL_READER, p.NOSCHOOL_COURSE_CODE)
    _safe(chunks["noschool-chunk-shared"] not in served,
          "a NULL-school course's shared chunk reached a reader in another NULL-school course")


@pytest.mark.xfail(strict=True, raises=Reproduced, reason=(
    "AUD-P3-01(b): a shared chunk with no course_chunk_sources row skips the "
    "school check and reaches a reader at another school"
))
def test_a_shared_chunk_without_a_source_row_does_not_cross_schools(chunks):
    from sec_range import personas as p

    _safe(chunks["chunk-unsourced"] not in _served(p.OUTSIDER),
          "a shared chunk with no source row reached a reader at another school")


def test_enrolling_in_one_course_does_not_open_another_courses_pool(chunks):
    """AUD-P3-01, the enrollment half: a reader's school was any course they
    self-enrolled in, so one POST /api/graph/{id}/courses opened another
    course's shared pool. Fixed by the one-school rule (#989, security M6):
    the outsider already holds a course at its own school, so a course at the
    victim's school is refused and the pool stays closed."""
    from sec_range import personas as p

    assert chunks["chunk-shared"] not in _served(p.OUTSIDER)
    r = _client(p.OUTSIDER).post(f"/api/graph/{p.OUTSIDER}/courses", json={"course_id": MATH_COURSE})
    assert r.status_code == 409, r.text
    assert chunks["chunk-shared"] not in _served(p.OUTSIDER)


# ── AUD-P3-03: account deletion ──────────────────────────────────────────────


@pytest.mark.xfail(strict=True, raises=Reproduced, reason=(
    "AUD-P3-03: deleting an account leaves its shared chunks in classmates' "
    "retrieval (nothing is withdrawn until the flag-gated 30-day purge)"
))
def test_a_deleted_accounts_shared_upload_leaves_classmates_retrieval(chunks):
    from db import seed_helpers as h
    from db import seed_sec_personas as seed
    from sec_range import personas as p
    from services import chunk_visibility

    uid = "aud-user-leaver"
    seed.seed_users(h, [(uid, f"{uid}@richlocal.test", "Lee Leaver", False)])
    h.upsert("enrollments", {"id": f"aud-enr-{uid}", "user_id": uid, "offering_id": OFF_CS_S26,
                             "color": "#64748b", "nickname": "CS101", "curve_mode": "raw"},
             on_conflict="user_id,offering_id")
    text = "Leaver's lecture notes, shared with the class before the account was deleted."
    seed._seed_document(h, f"aud-doc-{uid}", uid, OFF_CS_S26, file_name="leaver.pdf", summary="Leaver.",
                        concept="Leaver.", shareability="course_material", text=text)
    chunk = seed._seed_chunk(h, course_code=CS, doc_id=f"aud-doc-{uid}", uploader_id=uid, text=text,
                             visibility=chunk_visibility.SHARED)
    assert chunk in _served(p.CLASSMATE), "control: the upload was never in the class pool"

    r = _client(uid).request("DELETE", f"/api/profile/{uid}/account", json={"confirmation": "DELETE"})
    assert r.status_code == 200, r.text

    _safe(chunk not in _served(p.CLASSMATE),
          "a deleted account's shared upload is still served to a classmate")


# ── Phase 4's own ────────────────────────────────────────────────────────────


@pytest.mark.xfail(strict=True, raises=Reproduced, reason=(
    "AUD-P4-01: DELETE /api/admin/roles/{role_id} with an id that is not a UUID "
    "is an unhandled PostgREST 400 (roles.id is uuid): a 500 instead of a 404"
))
def test_deleting_a_role_that_is_not_a_uuid_is_not_a_server_error(chunks):
    from sec_range import personas as p

    r = _client(p.ADMIN).delete("/api/admin/roles/aud-no-such-role")
    _safe(r.status_code != 500, f"the role delete answered {r.status_code}: {r.text[:200]}")
    assert r.status_code < 500, r.text


def test_the_student_role_may_write_the_folder_column_the_library_writes(db_conn):
    """AUD-P4-02: documents.folder_id (20261125062932) was never added to the
    authenticated role's column grants, so under db_user_scope=enforce filing
    or moving a document was refused (42501) and the route answered 404. Fixed
    by 20261203101453_schema_hardening_security.sql (#989)."""
    row = db_conn.execute(
        "select has_column_privilege('authenticated', 'public.documents', 'folder_id', 'UPDATE') as ok"
    ).fetchone()
    assert row["ok"] is True
