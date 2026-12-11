"""Tests for Gradescope sync.

Two layers:
  - Service parsing helpers (`_parse_grade`, `list_student_courses`,
    `list_assignments`) — pure logic over a mocked GSConnection.
  - Route authz + rate limiting — exercises require_self/_user_owns_course
    scoping and the per-user sliding-window limiter, mocking only the
    Supabase `table()` boundary.
"""
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

import pytest
from fastapi.testclient import TestClient

from main import app
from services import gradescope_service as gs
from services import request_limits
from tests.split_patches import patch_gradescope


client = TestClient(app)


# ── _parse_grade ─────────────────────────────────────────────────────────────

class TestParseGrade:
    @pytest.mark.parametrize(
        "raw,expected",
        [
            ("85.0", 85.0),
            ("100", 100.0),
            ("0", 0.0),
            ("  92.5  ", 92.5),
            (90, 90.0),
            (88.5, 88.5),
            (None, None),
            ("", None),
            ("—", None),   # em dash (Gradescope "no grade")
            ("-", None),
            ("/", None),
            ("N/A", None),
            ("abc", None),
            ("--", None),  # non-numeric → ValueError → None
            ("NaN", None),
            ("Infinity", None),
            ("-Infinity", None),
        ],
    )
    def test_parse(self, raw, expected):
        assert gs._parse_grade(raw) == expected


# ── list_student_courses ─────────────────────────────────────────────────────

class TestListStudentCourses:
    def test_reads_new_term_headings_and_inactive_student_courses(self):
        conn = MagicMock()
        conn.session.get.return_value = SimpleNamespace(
            status_code=200,
            url="https://www.gradescope.com/account",
            text="""<div id="account-show">
              <div class="courseList">
                <h2 class="courseList--term">Fall 2026</h2>
                <div class="courseList--coursesForTerm">
                  <a href="/courses/42" class="courseBox">
                    <h3 class="courseBox--shortname">CS 161</h3>
                    <div class="courseBox--name">Intro to CS</div>
                    <div class="courseBox--assignments">5 Assignments</div>
                  </a>
                  <a href="//other.example/courses/99" class="courseBox">
                    <h3 class="courseBox--shortname">External course</h3>
                  </a>
                </div>
                <div class="courseList--inactiveCourses">
                  <h2 class="courseList--term">Spring 2025</h2>
                  <div class="courseList--coursesForTerm">
                    <a href="/courses/43" class="courseBox">
                      <h3 class="courseBox--shortname">CS 100</h3>
                    </a>
                  </div>
                </div>
              </div>
            </div>""",
        )

        current, inactive = gs.list_student_courses(conn)

        assert current == {
            "id": "42", "name": "CS 161", "full_name": "Intro to CS",
            "semester": "Fall", "year": "2026", "num_assignments": "5 Assignments",
        }
        assert (inactive["id"], inactive["semester"], inactive["year"]) == ("43", "Spring", "2025")

    def test_reads_legacy_term_headings_and_drops_staff_courses(self):
        conn = MagicMock()
        conn.session.get.return_value = SimpleNamespace(
            status_code=200,
            url="https://www.gradescope.com/account",
            text="""<div id="account-show">
              <button class="js-createNewCourse">Create Course</button>
              <div class="courseList">
                <div class="courseList--term">Fall 2026</div>
                <a href="/courses/99" class="courseBox">
                  <h3 class="courseBox--shortname">Staff course</h3>
                </a>
              </div>
              <h2 class="pageHeading">Student Courses</h2>
              <div class="courseList">
                <div class="courseList--term">Spring 2025</div>
                <a href="/courses/42" class="courseBox">
                  <h3 class="courseBox--shortname">Student course</h3>
                </a>
              </div>
            </div>""",
        )

        student, = gs.list_student_courses(conn)

        assert (student["id"], student["semester"], student["year"]) == ("42", "Spring", "2025")

    def test_handles_missing_dashboard_markup(self):
        conn = MagicMock()
        conn.session.get.return_value = SimpleNamespace(
            status_code=200, url="https://www.gradescope.com/account", text="<html></html>",
        )
        with pytest.raises(gs.GradescopeFetchError, match="unexpected course list"):
            gs.list_student_courses(conn)

    def test_fetch_error_wrapped(self):
        conn = MagicMock()
        conn.session.get.side_effect = gs.requests.Timeout("network down")
        with pytest.raises(gs.GradescopeFetchError):
            gs.list_student_courses(conn)


# ── list_assignments ─────────────────────────────────────────────────────────

class TestListAssignments:
    def test_reads_the_student_table_without_dropping_the_last_row(self):
        conn = MagicMock()
        conn.session.get.return_value = SimpleNamespace(
            status_code=200,
            url="https://www.gradescope.com/courses/42",
            text="""<table class="table dataTable no-footer">
              <thead><tr role="row"><th>Assignment</th><th>Grade</th></tr></thead>
              <tbody>
                <tr role="row"><th><a href="/courses/42/assignments/101/submissions/123">HW1</a></th>
                  <td><div>0 / 10</div></td><td><div class="submissionTimeChart--dueDate"
                  datetime="2025-12-01T23:59:00"></div></td></tr>
                <tr><th><button class="js-submitAssignment" data-assignment-id="102">HW2</button></th>
                  <td>Not submitted</td></tr>
                <tr role="row"><th><a href="/courses/43/assignments/103/submissions/100">Other</a></th>
                  <td>8 / 10</td></tr>
                <tr role="row"><th><a href="/courses/42/assignments/104/submissions/124">Final</a></th>
                  <td><div>8<span>/</span>10</div></td></tr>
              </tbody>
            </table>""",
        )

        rows = gs.list_assignments(conn, "42")

        conn.session.get.assert_called_once_with("https://www.gradescope.com/courses/42", timeout=20)
        assert [row["id"] for row in rows] == ["101", "102", "104"]
        assert rows[0]["points_earned"] == 0
        assert rows[0]["points_possible"] == 10
        assert rows[0]["due_date"] == "2025-12-01T23:59:00"
        assert rows[0]["gradescope_assignment_path"] == "/courses/42/assignments/101/submissions/123"
        assert rows[1]["points_earned"] is None
        assert "gradescope_assignment_path" not in rows[1]
        assert rows[-1]["points_earned"] == 8

    @pytest.mark.parametrize("html", ["<html></html>", "<table><tr><th>Assignment</th></tr></table>"])
    def test_unrecognized_page_does_not_report_a_successful_empty_sync(self, html):
        conn = MagicMock()
        conn.session.get.return_value = SimpleNamespace(
            status_code=200, url="https://www.gradescope.com/courses/42", text=html,
        )
        with pytest.raises(gs.GradescopeFetchError, match="Couldn't read assignments"):
            gs.list_assignments(conn, "42")

    def test_explicit_empty_state_returns_no_assignments(self):
        conn = MagicMock()
        conn.session.get.return_value = SimpleNamespace(
            status_code=200,
            url="https://www.gradescope.com/courses/42",
            text="<p>You currently have no assignments.</p>",
        )
        assert gs.list_assignments(conn, "42") == []

    def test_fetch_error_wrapped(self):
        conn = MagicMock()
        conn.session.get.side_effect = gs.requests.Timeout("network down")
        with pytest.raises(gs.GradescopeFetchError):
            gs.list_assignments(conn, "42")


# ── Route authz + rate limiting ──────────────────────────────────────────────

def _table_factory(rows_by_table):
    """side_effect for routes.gradescope.table returning canned rows."""
    def factory(name):
        m = MagicMock()
        m.select.return_value = rows_by_table.get(name, [])
        rows = rows_by_table.get(name, [])
        m.select_with_count.return_value = (rows, len(rows))
        m.insert.side_effect = lambda d: [d] if isinstance(d, dict) else d
        m.update.side_effect = lambda d, filters=None: [d]
        m.upsert.side_effect = lambda d, **kw: [d] if isinstance(d, dict) else d
        m.delete.return_value = []
        return m
    return factory


@pytest.fixture(autouse=True)
def _clear_rate_state():
    """The limiter keeps process-local state; isolate each test."""
    request_limits._rate_state.clear()
    yield
    request_limits._rate_state.clear()


class TestSyncAuthz:
    def test_sync_unowned_course_returns_404(self):
        # No resolvable enrollment → 404 (IDOR guard). This used to read a
        # `user_courses` row; 0020 renamed that table to `enrollments`, so the
        # guard now resolves through academics.enrollment_id_for (#265).
        # Patched explicitly: enrollment_id_for reads services.academics.table,
        # NOT routes.gradescope.table, so mocking the latter alone would leave
        # this passing by accident via the suite's global stub.
        with (
            patch_gradescope("table", side_effect=_table_factory({})),
            patch_gradescope("enrollment_id_for", return_value=None),
        ):
            r = client.post("/api/gradescope/sync/c1", params={"user_id": "u1"})
        assert r.status_code == 404


class TestLinkIsEnrollmentKeyed:
    """#265: gradescope_course_links keys on enrollment_id (0027). These pin
    the SHAPE the routes send — a mocked DB can't catch column drift (that's
    what the integration lane is for), but it can catch a regression back to
    the abstract course id, which is what broke here."""

    def test_link_writes_enrollment_id_and_never_the_course_id(self):
        writes = {}

        def factory(name):
            m = MagicMock()
            m.select.return_value = []
            m.delete.return_value = []

            def _insert(d):
                writes[name] = d
                return [d]

            m.insert.side_effect = _insert
            return m

        with (
            patch_gradescope("table", side_effect=factory),
            patch_gradescope("enrollment_id_for", return_value="enr-1"),
        ):
            r = client.post(
                "/api/gradescope/link",
                json={
                    "user_id": "u1",
                    "sapling_course_id": "course-1",
                    "gradescope_course_id": "gs-9",
                },
            )

        assert r.status_code == 200
        row = writes["gradescope_course_links"]
        assert row["enrollment_id"] == "enr-1"
        # The columns the pre-redesign code wrote do not exist on the table.
        assert "sapling_course_id" not in row
        assert "user_id" not in row
        # ...but the API still answers in course-id vocabulary.
        assert r.json()["link"]["sapling_course_id"] == "course-1"

    def test_link_404s_when_the_user_has_no_enrollment(self):
        with (
            patch_gradescope("table", side_effect=_table_factory({})),
            patch_gradescope("enrollment_id_for", return_value=None),
        ):
            r = client.post(
                "/api/gradescope/link",
                json={
                    "user_id": "u1",
                    "sapling_course_id": "course-1",
                    "gradescope_course_id": "gs-9",
                },
            )
        assert r.status_code == 404

    def test_list_links_maps_enrollment_rows_back_to_course_ids(self):
        rows = {
            "gradescope_course_links": [
                {
                    "id": "l1",
                    "enrollment_id": "enr-1",
                    "gradescope_course_id": "gs-9",
                    "last_synced_at": None,
                }
            ]
        }
        with (
            patch_gradescope("table", side_effect=_table_factory(rows)),
            patch_gradescope(
                "scoped_user_enrollments",
                return_value=[{"id": "enr-1", "offering_id": "off-1"}],
            ),
            patch_gradescope("offering_course_id", return_value="course-1"),
        ):
            r = client.get("/api/gradescope/links", params={"user_id": "u1"})

        assert r.status_code == 200
        link = r.json()["links"][0]
        assert link["sapling_course_id"] == "course-1"
        assert link["gradescope_course_id"] == "gs-9"


class TestRateLimiting:
    def test_courses_limited_after_10(self):
        # /courses caps at 10/5min. No creds → 404 for the allowed calls,
        # then 429 once the window is full.
        with patch_gradescope("table", side_effect=_table_factory({})):
            statuses = [
                client.get("/api/gradescope/courses", params={"user_id": "u1"}).status_code
                for _ in range(11)
            ]
        assert statuses[:10] == [404] * 10
        assert statuses[10] == 429

    def test_sync_limited_after_10(self):
        with patch_gradescope("table", side_effect=_table_factory({})):
            statuses = [
                client.post("/api/gradescope/sync/c1", params={"user_id": "u1"}).status_code
                for _ in range(11)
            ]
        assert statuses[10] == 429

    def test_bu_sso_limited_after_3(self):
        # Strictest cap (3/10min). Keep this hermetic even when Chromium is
        # installed: the first three calls reach the mocked flow, and the
        # fourth must be rejected before launching a browser or sending Duo.
        body = {"user_id": "u1", "bu_username": "x", "bu_password": "y"}
        with (
            patch_gradescope("table", side_effect=_table_factory({})),
            patch.object(gs, "login_via_bu_sso", side_effect=gs.GradescopeAuthError("Unavailable")) as login,
        ):
            statuses = [
                client.post("/api/gradescope/credentials/bu-sso", json=body).status_code
                for _ in range(4)
            ]
        assert all(s != 429 for s in statuses[:3]), "first 3 calls must not be rate-limited"
        assert statuses[3] == 429
        assert login.call_count == 3

    def test_limit_is_per_user(self):
        # u1 exhausts its window; u2 is unaffected.
        with patch_gradescope("table", side_effect=_table_factory({})):
            for _ in range(11):
                client.get("/api/gradescope/courses", params={"user_id": "u1"})
            other = client.get("/api/gradescope/courses", params={"user_id": "u2"}).status_code
        assert other == 404


class TestPastedCookieCleaning:
    """`_clean_pasted_cookie` strips only unambiguous packaging. It must NOT
    touch percent-encoding — deciding encoded-vs-decoded is login_with_cookies'
    job, which tries both against /account.

    Values below are structurally identical to a real Gradescope cookie (base64
    body, '--', 40 hex chars of HMAC) but are dummies.
    """

    _clean = staticmethod(gs._clean_pasted_cookie)

    DECODED = "YWJjZGVm==--3f9fe2c7fc866986103e247fafc5a5d00cba53a8"
    ENCODED = "YWJjZGVm%3D%3D--3f9fe2c7fc866986103e247fafc5a5d00cba53a8"

    def test_percent_encoding_is_preserved_not_guessed_at(self):
        assert self._clean(self.ENCODED) == self.ENCODED

    def test_decoded_value_is_untouched(self):
        assert self._clean(self.DECODED) == self.DECODED

    def test_name_prefix_is_stripped(self):
        assert self._clean(f"_gradescope_session={self.DECODED}") == self.DECODED
        assert self._clean(f"signed_token={self.DECODED}") == self.DECODED

    def test_surrounding_quotes_and_whitespace_are_stripped(self):
        assert self._clean(f'  "{self.DECODED}"  ') == self.DECODED

    def test_empty_and_none_become_none(self):
        assert self._clean(None) is None
        assert self._clean("   ") is None

    def test_base64_special_characters_survive(self):
        val = "YWJj+ZGVm/Zm9v--3f9fe2c7fc866986103e247fafc5a5d00cba53a8"
        assert self._clean(val) == val


class TestCookieLoginTriesBothEncodings:
    """A percent-encoded cookie that fails must be retried decoded before the
    user is told their session is expired."""

    ENCODED = "YWJjZGVm%3D%3D--3f9fe2c7fc866986103e247fafc5a5d00cba53a8"
    DECODED = "YWJjZGVm==--3f9fe2c7fc866986103e247fafc5a5d00cba53a8"

    def _fake_session(self, results, seen):
        """Session double whose /account result depends on the cookie set."""
        def _make():
            s = MagicMock()
            s.headers = {}
            s.cookies = MagicMock()
            store = {}
            s.cookies.set = lambda name, value, **kw: store.__setitem__(name, value)

            def _get(url, **kw):
                value = store.get("_gradescope_session")
                seen.append(value)
                ok = results.get(value, False)
                return SimpleNamespace(
                    status_code=200 if ok else 302,
                    url="https://www.gradescope.com/account" if ok
                        else "https://www.gradescope.com/login",
                    text="<meta name='csrf-token' content='tok'>",
                )

            s.get = _get
            return s
        return _make

    def test_falls_back_to_decoded_form(self):
        seen: list[str] = []
        with patch.object(gs, "_require_gradescopeapi", lambda: None), \
             patch.object(gs, "requests") as req, \
             patch.object(gs, "GSConnection", MagicMock()), \
             patch.object(gs, "Account", MagicMock()):
            req.Session = self._fake_session({self.DECODED: True}, seen)
            req.RequestException = Exception
            gs.login_with_cookies(signed_token=None, gradescope_session=self.ENCODED)
        assert seen == [self.ENCODED, self.DECODED], (
            "must try the pasted form first, then the decoded one"
        )

    def test_falls_back_to_browser_encoding_for_a_decoded_cookie(self):
        decoded = "YWJj+ZGVm/Zm9v==--test"
        encoded = "YWJj%2BZGVm%2FZm9v%3D%3D--test"
        seen: list[str] = []
        with (
            patch.object(gs, "_require_gradescopeapi"),
            patch.object(gs, "requests") as req,
            patch.object(gs, "GSConnection"),
            patch.object(gs, "Account"),
        ):
            req.Session = self._fake_session({encoded: True}, seen)
            req.RequestException = Exception
            gs.login_with_cookies(signed_token=None, gradescope_session=decoded)
        assert seen == [decoded, encoded]

    def test_no_second_attempt_when_first_form_works(self):
        seen: list[str] = []
        with patch.object(gs, "_require_gradescopeapi", lambda: None), \
             patch.object(gs, "requests") as req, \
             patch.object(gs, "GSConnection", MagicMock()), \
             patch.object(gs, "Account", MagicMock()):
            req.Session = self._fake_session({self.ENCODED: True}, seen)
            req.RequestException = Exception
            gs.login_with_cookies(signed_token=None, gradescope_session=self.ENCODED)
        assert seen == [self.ENCODED], "must not retry once a form succeeds"

    def test_both_forms_failing_reports_expired(self):
        seen: list[str] = []
        with patch.object(gs, "_require_gradescopeapi", lambda: None), \
             patch.object(gs, "requests") as req, \
             patch.object(gs, "GSConnection", MagicMock()), \
             patch.object(gs, "Account", MagicMock()):
            req.Session = self._fake_session({}, seen)
            req.RequestException = Exception
            with pytest.raises(gs.GradescopeAuthError, match="expired"):
                gs.login_with_cookies(signed_token=None, gradescope_session=self.ENCODED)
        assert len(seen) == 2, "both encodings must be attempted before giving up"


class TestAuthenticationValidation:
    @pytest.mark.parametrize("status", [429, 500, 503])
    def test_cookie_outage_is_retryable_not_an_expired_session(self, status):
        session = MagicMock()
        session.get.return_value = SimpleNamespace(
            status_code=status, url="https://www.gradescope.com/account", text="unavailable",
        )
        with patch.object(gs, "_new_session", return_value=session):
            with pytest.raises(gs.GradescopeFetchError, match="temporarily unavailable"):
                gs.login_with_cookies(None, "encoded%3D")
        session.get.assert_called_once()
        session.close.assert_called_once()

    @pytest.mark.parametrize("step", ["login", "account"])
    def test_password_outage_is_retryable_and_closes_the_session(self, step):
        session = MagicMock()
        session.get.side_effect = [
            SimpleNamespace(text='<form action="/login"><input name="authenticity_token" value="csrf"></form>', raise_for_status=lambda: None),
            SimpleNamespace(status_code=503, url="https://www.gradescope.com/account"),
        ]
        session.post.return_value = SimpleNamespace(
            status_code=503 if step == "login" else 200,
            history=[SimpleNamespace(status_code=302)],
            url="https://www.gradescope.com/", text="",
        )
        with patch.object(gs, "_new_session", return_value=session):
            with pytest.raises(gs.GradescopeFetchError, match="temporarily unavailable"):
                gs.login("student@example.edu", "test-password")
        session.close.assert_called_once()

    def test_missing_login_form_is_a_scraper_failure_and_closes_session(self):
        session = MagicMock()
        session.get.return_value = SimpleNamespace(text="<html>Changed page</html>", raise_for_status=lambda: None)
        with patch.object(gs, "_new_session", return_value=session):
            with pytest.raises(gs.GradescopeFetchError, match="markup may have changed"):
                gs.login("student@example.edu", "test-password")
        session.close.assert_called_once()
        session.post.assert_not_called()

    def test_cookie_network_failure_is_not_reported_as_invalid_credentials(self):
        session = MagicMock()
        session.get.side_effect = gs.requests.ConnectionError("connection refused")
        with patch.object(gs, "_new_session", return_value=session):
            with pytest.raises(gs.GradescopeFetchError, match="Couldn't reach Gradescope"):
                gs.login_with_cookies(None, "encoded%3D")
        session.get.assert_called_once()
        session.close.assert_called_once()

    def test_credential_network_failure_returns_502_without_saving(self):
        saved = MagicMock()
        with (
            patch_gradescope("table", return_value=saved),
            patch.object(gs, "login", side_effect=gs.GradescopeFetchError("Couldn't reach Gradescope")),
        ):
            response = client.post("/api/gradescope/credentials", json={
                "user_id": "u1", "email": "student@example.edu", "password": "test-password",
            })
        assert response.status_code == 502
        saved.upsert.assert_not_called()

    def test_password_login_requires_and_accepts_a_verified_account(self):
        session = MagicMock()
        session.get.side_effect = [
            SimpleNamespace(text='<form action="/login"><input name="authenticity_token" value="csrf"></form>', raise_for_status=lambda: None),
            SimpleNamespace(status_code=200, url="https://www.gradescope.com/account"),
        ]
        session.post.return_value = SimpleNamespace(
            status_code=200, history=[SimpleNamespace(status_code=302)],
            url="https://www.gradescope.com/account", text='<meta name="csrf-token" content="token">',
        )
        with patch.object(gs, "_new_session", return_value=session):
            connection = gs.login("student@example.edu", "test-password")
        assert connection.logged_in is True
        assert connection.session is session
        assert session.headers.update.call_args.args[0] == {"X-CSRF-Token": "token"}

    def test_password_login_landing_on_account_is_not_verified_twice(self):
        session = MagicMock()
        session.get.side_effect = [
            SimpleNamespace(text='<form action="/login"><input name="authenticity_token" value="csrf"></form>', raise_for_status=lambda: None),
        ]
        session.post.return_value = SimpleNamespace(
            status_code=200, history=[SimpleNamespace(status_code=302)],
            url="https://www.gradescope.com/account", text="",
        )
        with patch.object(gs, "_new_session", return_value=session):
            gs.login("student@example.edu", "test-password")
        assert session.get.call_count == 1, "the POST already landed on /account"

    @pytest.mark.parametrize("url", [
        "https://gradescope.com.evil.example/account",
        "https://shib.bu.edu/?next=gradescope.com/account",
        "http://www.gradescope.com/account",
        "https://www.gradescope.com/login",
    ])
    def test_rejects_non_account_redirects(self, url):
        assert not gs._is_gradescope_url(url, account=True)

    @pytest.mark.parametrize("url", [
        "https://www.gradescope.com/",
        "https://www.gradescope.com",
        "https://gradescope.com/",
    ])
    def test_the_gradescope_root_counts_as_landed_off_login(self, url):
        # A successful password POST or SAML callback can land on the root;
        # /account verification (not this check) is what proves the login.
        assert gs._is_gradescope_url(url)

    def test_the_login_page_is_not_landed_off_login(self):
        assert not gs._is_gradescope_url("https://www.gradescope.com/login")
        assert not gs._is_gradescope_url("https://www.gradescope.com/login/")

    def test_password_login_that_lands_on_the_root_is_accepted(self):
        session = MagicMock()
        session.get.side_effect = [
            SimpleNamespace(text='<form action="/login"><input name="authenticity_token" value="csrf"></form>', raise_for_status=lambda: None),
            SimpleNamespace(status_code=200, url="https://www.gradescope.com/account"),
        ]
        session.post.return_value = SimpleNamespace(
            status_code=200, history=[SimpleNamespace(status_code=302)],
            url="https://www.gradescope.com/", text="",
        )
        with patch.object(gs, "_new_session", return_value=session):
            connection = gs.login("student@example.edu", "test-password")
        assert connection.logged_in is True

    def test_password_redirect_to_error_page_is_not_a_login(self):
        session = MagicMock()
        session.get.side_effect = [
            SimpleNamespace(text='<form action="/login"><input name="authenticity_token" value="csrf"></form>', raise_for_status=lambda: None),
            SimpleNamespace(status_code=200, url="https://www.gradescope.com/login"),
        ]
        session.post.return_value = SimpleNamespace(
            status_code=200, history=[SimpleNamespace(status_code=302)],
            url="https://www.gradescope.com/", text="",
        )
        with patch.object(gs, "_new_session", return_value=session):
            with pytest.raises(gs.GradescopeAuthError, match="authenticated session"):
                gs.login("student@example.edu", "test-password")
        assert session.post.call_args.kwargs["data"]["session[password]"] == "test-password"
        assert "params" not in session.post.call_args.kwargs
        session.close.assert_called_once()

    def test_upstream_requests_have_a_default_timeout(self):
        session = gs._new_session()
        try:
            with patch.object(session, "send", return_value=SimpleNamespace()) as send:
                session.get("https://www.gradescope.com/account")
            assert send.call_args.kwargs["timeout"] == 20
        finally:
            session.close()


class TestSyncPersistence:
    def _sync(self, incoming, *, fail_insert=False, links=None, existing_rows=None, semester="Fall 2025", current_enrollments=()):
        tables = {name: MagicMock() for name in (
            "assignments", "gradebook_categories", "gradescope_course_links", "gradescope_credentials",
        )}
        tables["assignments"].select.return_value = existing_rows if existing_rows is not None else [{"id": "saved", "gradescope_assignment_id": "existing"}]
        tables["gradebook_categories"].select.return_value = [{"id": "cat", "name": "Homework"}]
        for name in ("assignments", "gradebook_categories"):
            rows = tables[name].select.return_value
            tables[name].select_with_count.return_value = (rows, len(rows))
            if len(rows) > 1000:
                tables[name].select_with_count.side_effect = [
                    (rows[offset:offset + 1000], len(rows)) for offset in range(0, len(rows), 1000)
                ]
        tables["gradescope_course_links"].select.return_value = links if links is not None else [
            {"id": "link", "enrollment_id": "fall-enrollment", "gradescope_course_id": "gs-course"},
        ]
        if fail_insert:
            tables["assignments"].insert.side_effect = RuntimeError("write failed")
        with (
            patch_gradescope("table", side_effect=lambda name: tables[name]),
            patch_gradescope("_all_enrollments_for", return_value=["fall-enrollment"]),
            patch_gradescope("_load_creds", return_value=MagicMock()),
            patch_gradescope("_establish_connection"),
            patch.object(gs, "list_assignments", return_value=incoming),
            patch_gradescope("current_term", return_value={"id": "current-term"}),
            patch_gradescope("scoped_user_enrollments", return_value=[
                {"id": eid, "offering_id": f"{eid}-offering"} for eid in current_enrollments
            ]),
        ):
            params = {"user_id": "u1"}
            if semester is not None:
                params["semester"] = semester
            response = client.post("/api/gradescope/sync/c1", params=params)
        return response, tables

    def test_import_encrypts_scores_and_preserves_existing_missing_scores(self):
        from services.encryption import bind, decrypt

        response, tables = self._sync([
            {"id": "new", "name": "Homework 1", "points_earned": 0, "points_possible": 10},
            {"id": "existing", "name": "Exam", "points_earned": None, "points_possible": None},
            {"id": "", "name": "Unavailable assignment"},
        ])
        assert response.status_code == 200
        assert response.json() == {"inserted": 1, "updated": 1, "skipped": 1, "failed": 0}
        inserted = tables["assignments"].insert.call_args.args[0]
        assert inserted["enrollment_id"] == "fall-enrollment"
        assert inserted["category_id"] == "cat"
        assert float(decrypt(inserted["points_earned"],
                             bind=bind("assignments", "points_earned", inserted))) == 0
        assert float(decrypt(inserted["points_possible"],
                             bind=bind("assignments", "points_possible", inserted))) == 10
        updated = tables["assignments"].update.call_args.args[0]
        assert "points_earned" not in updated and "points_possible" not in updated
        assert "category_id" not in updated

    def test_total_write_failure_is_not_reported_as_success(self):
        response, tables = self._sync([{"id": "new"}], fail_insert=True)
        assert response.status_code == 502
        tables["gradescope_course_links"].update.assert_not_called()
        # The failed attempt IS recorded (#770), but never as a completed sync.
        assert "last_synced_at" not in tables["gradescope_credentials"].update.call_args.args[0]

    def test_duplicate_scraped_id_is_skipped_not_written_twice(self):
        response, tables = self._sync([
            {"id": "new", "name": "Homework", "points_earned": 9},
            {"id": "new", "name": "Homework (copy)", "points_earned": 1},
            {"id": "existing", "name": "Exam"},
            {"id": "existing", "name": "Exam (copy)"},
        ])
        assert response.json() == {"inserted": 1, "updated": 1, "skipped": 2, "failed": 0}
        tables["assignments"].insert.assert_called_once()
        assert tables["assignments"].insert.call_args.args[0]["title"] == "Homework"
        tables["assignments"].update.assert_called_once()
        assert tables["assignments"].update.call_args.args[0]["title"] == "Exam"

    def test_existing_assignments_beyond_the_postgrest_cap_are_updated(self):
        existing = [{"id": f"saved-{i}", "gradescope_assignment_id": f"gs-{i}"} for i in range(1001)]
        response, tables = self._sync([{"id": "gs-1000", "name": "Homework"}], existing_rows=existing)
        assert response.json()["updated"] == 1
        tables["assignments"].insert.assert_not_called()
        assert tables["assignments"].update.call_args.kwargs["filters"] == {"id": "eq.saved-1000"}

    def test_partial_failure_does_not_advance_success_timestamp(self):
        response, tables = self._sync([{"id": "new"}, {"id": "existing"}], fail_insert=True)
        assert response.status_code == 200
        assert response.json()["failed"] == 1
        assert response.json()["updated"] == 1
        tables["gradescope_course_links"].update.assert_not_called()

    def test_ambiguous_links_are_rejected_before_fetching_grades(self):
        response, tables = self._sync([], links=[
            {"id": "one", "enrollment_id": "fall", "gradescope_course_id": "gs-one"},
            {"id": "two", "enrollment_id": "spring", "gradescope_course_id": "gs-two"},
        ])
        assert response.status_code == 409
        tables["assignments"].insert.assert_not_called()


    def test_unscoped_sync_prefers_the_current_terms_link(self):
        # A retake leaves a link on each term's enrollment; a caller without a
        # semester means "now", not "ambiguous".
        response, tables = self._sync([{"id": "new"}], semester=None, current_enrollments=["spring"], links=[
            {"id": "one", "enrollment_id": "fall", "gradescope_course_id": "gs-one"},
            {"id": "two", "enrollment_id": "spring", "gradescope_course_id": "gs-two"},
        ])
        assert response.status_code == 200
        assert tables["assignments"].insert.call_args.args[0]["enrollment_id"] == "spring"
        assert tables["gradescope_course_links"].update.call_args.kwargs["filters"] == {"id": "eq.two"}

    def test_unscoped_sync_with_no_current_term_link_stays_ambiguous(self):
        response, tables = self._sync([], semester=None, current_enrollments=["summer"], links=[
            {"id": "one", "enrollment_id": "fall", "gradescope_course_id": "gs-one"},
            {"id": "two", "enrollment_id": "spring", "gradescope_course_id": "gs-two"},
        ])
        assert response.status_code == 409
        tables["assignments"].insert.assert_not_called()


class TestSemesterScoping:
    def test_selected_semester_filters_enrollments(self):
        from routes.gradescope import _all_enrollments_for

        with (
            patch_gradescope("scoped_user_enrollments", return_value=[
                {"id": "fall-enrollment", "offering_id": "fall"},
            ]) as scoped,
            patch_gradescope("term_id_for_label", return_value="fall-term"),
        ):
            assert _all_enrollments_for("u1", "c1", "Fall 2025") == ["fall-enrollment"]
        scoped.assert_called_once_with("u1", course_id="c1", term_id="fall-term")

    def test_invalid_semester_never_falls_back_to_current_term(self):
        from routes.gradescope import _all_enrollments_for

        with (
            patch_gradescope("scoped_user_enrollments", return_value=[
                {"id": "spring-enrollment", "offering_id": "spring"},
            ]) as scoped,
            patch_gradescope("term_id_for_label", return_value=None),
        ):
            assert _all_enrollments_for("u1", "c1", "Missing term") == []
        scoped.assert_not_called()

    def test_links_for_an_unknown_semester_are_empty_not_every_term(self):
        with (
            patch_gradescope("scoped_user_enrollments") as scoped,
            patch_gradescope("term_id_for_label", return_value=None),
        ):
            r = client.get("/api/gradescope/links", params={"user_id": "u1", "semester": "Missing term"})
        assert r.json() == {"links": []}
        scoped.assert_not_called()

    def test_linking_a_term_preserves_other_terms_links(self):
        writes = MagicMock()
        writes.insert.side_effect = lambda payload: [{"id": "link", **payload}]
        with (
            patch_gradescope("table", return_value=writes),
            patch_gradescope("_all_enrollments_for", return_value=["fall-enrollment"]),
        ):
            response = client.post("/api/gradescope/link", json={
                "user_id": "u1", "sapling_course_id": "c1", "gradescope_course_id": "gs-fall", "semester": "Fall 2025",
            })
        assert response.status_code == 200
        assert writes.insert.call_args.args[0]["enrollment_id"] == "fall-enrollment"
        assert writes.delete.call_args.kwargs["filters"]["enrollment_id"] == "in.(fall-enrollment)"


class TestRemoveLink:
    def _remove(self, *, enrollments, deleted, semester="Fall 2025"):
        links = MagicMock()
        links.delete.return_value = deleted
        with (
            patch_gradescope("table", return_value=links),
            patch_gradescope("_all_enrollments_for", return_value=enrollments),
        ):
            params = {"user_id": "u1"}
            if semester is not None:
                params["semester"] = semester
            response = client.delete("/api/gradescope/link/c1", params=params)
        return response, links

    def test_unresolvable_semester_is_not_reported_as_removed(self):
        response, links = self._remove(enrollments=[], deleted=[])
        assert response.status_code == 404
        links.delete.assert_not_called()

    def test_a_delete_that_matched_no_link_is_not_reported_as_removed(self):
        response, _ = self._remove(enrollments=["fall-enrollment"], deleted=[])
        assert response.status_code == 404

    def test_removing_an_existing_link_succeeds(self):
        response, links = self._remove(
            enrollments=["fall-enrollment"], deleted=[{"id": "link"}], semester=None,
        )
        assert response.status_code == 200
        assert links.delete.call_args.kwargs["filters"] == {"enrollment_id": "in.(fall-enrollment)"}


class TestBuSsoCredentials:
    def test_validated_sso_stores_only_encrypted_cookies(self):
        from services.encryption import bind, decrypt
        import json

        saved = MagicMock()
        cookies = {"_gradescope_session": "session-cookie", "signed_token": "remember-cookie"}
        with (
            patch_gradescope("table", return_value=saved),
            patch.object(gs, "login_via_bu_sso", return_value=cookies) as login,
            patch.object(gs, "login_with_cookies") as verify,
        ):
            response = client.post("/api/gradescope/credentials/bu-sso", json={
                "user_id": "u1", "bu_username": "student", "bu_password": "private-password",
            })
        assert response.status_code == 200
        login.assert_called_once_with("student", "private-password", 120)
        verify.assert_called_once_with("remember-cookie", "session-cookie")
        payload = saved.upsert.call_args.args[0]
        assert payload["auth_mode"] == "cookies"
        assert payload["password_encrypted"] is None and payload["email_encrypted"] is None
        assert "private-password" not in str(payload)
        assert json.loads(decrypt(
            payload["cookies_encrypted"],
            bind=bind("gradescope_credentials", "cookies_encrypted", "u1"))) == {**cookies, "via": "bu_sso"}

    def test_unusable_sso_cookie_is_never_saved(self):
        saved = MagicMock()
        with (
            patch_gradescope("table", return_value=saved),
            patch.object(gs, "login_via_bu_sso", return_value={"_gradescope_session": "invalid"}),
            patch.object(gs, "login_with_cookies", side_effect=gs.GradescopeAuthError("Session expired")),
        ):
            response = client.post("/api/gradescope/credentials/bu-sso", json={
                "user_id": "u1", "bu_username": "student", "bu_password": "private-password",
            })
        # Typed, never 401: a 401 means Sapling's own session is gone (#770).
        assert response.status_code == 422
        assert response.json()["error"]["code"] == "gradescope_auth_failed"
        saved.upsert.assert_not_called()

    def test_unexpected_sso_exception_does_not_expose_internals(self):
        with patch.object(gs, "login_via_bu_sso", side_effect=RuntimeError("private diagnostic")):
            response = client.post("/api/gradescope/credentials/bu-sso", json={
                "user_id": "u1", "bu_username": "student", "bu_password": "private-password",
            })
        assert response.status_code == 500
        assert "private diagnostic" not in response.text


def test_bu_browser_flow_harvests_only_gradescope_cookies_and_closes_browser():
    browser = MagicMock()
    context = browser.new_context.return_value
    page = context.new_page.return_value
    page.url = "https://shib.bu.edu/idp/profile/SAML2/Redirect/SSO"
    context.cookies.return_value = [
        {"name": "_gradescope_session", "value": "session", "domain": ".gradescope.com"},
        {"name": "signed_token", "value": "token", "domain": "www.gradescope.com"},
        {"name": "unrelated", "value": "ignore", "domain": "shib.bu.edu"},
        {"name": "_gradescope_session", "value": "wrong", "domain": "gradescope.com.evil.example"},
    ]
    playwright = MagicMock()
    playwright.return_value.__enter__.return_value.chromium.launch.return_value = browser

    def first_visible(_page, selectors, _timeout):
        field = MagicMock()
        if selectors is gs._SHIB_SUBMIT_SELECTORS:
            field.click.side_effect = lambda: setattr(page, "url", "https://www.gradescope.com/account")
        return field

    with (
        patch.object(gs, "PLAYWRIGHT_AVAILABLE", True),
        # create=True keeps these hermetic in an env without the optional
        # playwright wheel (the module then never binds these names).
        patch.object(gs, "sync_playwright", playwright, create=True),
        patch.object(gs, "PlaywrightTimeoutError", TimeoutError, create=True),
        patch.object(gs, "_first_visible", side_effect=first_visible),
    ):
        result = gs.login_via_bu_sso("student", "private-password")
    assert result == {"_gradescope_session": "session", "signed_token": "token"}
    browser.close.assert_called_once()


@pytest.mark.parametrize("url", [
    "https://shib.bu.edu.evil.example/login",
    "https://evil.example/shib.bu.edu/login",
    "http://shib.bu.edu/login",
])
def test_bu_browser_never_fills_credentials_on_an_untrusted_redirect(url):
    browser = MagicMock()
    page = browser.new_context.return_value.new_page.return_value
    page.url = url
    playwright = MagicMock()
    playwright.return_value.__enter__.return_value.chromium.launch.return_value = browser
    with (
        patch.object(gs, "PLAYWRIGHT_AVAILABLE", True),
        # create=True keeps these hermetic in an env without the optional
        # playwright wheel (the module then never binds these names).
        patch.object(gs, "sync_playwright", playwright, create=True),
        patch.object(gs, "PlaywrightTimeoutError", TimeoutError, create=True),
        patch.object(gs, "_first_visible", return_value=MagicMock()) as find,
    ):
        with pytest.raises(gs.GradescopeAuthError, match="secure WebLogin"):
            gs.login_via_bu_sso("student", "private-password")
    assert find.call_count == 2  # school button and picker only, never credential fields
    browser.close.assert_called_once()


# ── #770: connection state + typed Gradescope auth errors ─────────────────────
#
# 401 is reserved for "the Sapling session is invalid" — the frontend's global
# handling owns it. A Gradescope credential failure is a different state with a
# different remedy (reconnect Gradescope), so it travels as a typed non-401:
#   422 gradescope_auth_failed      the credentials the user just SUBMITTED
#   409 gradescope_reauth_required  the STORED credentials stopped working
#   404 gradescope_not_connected    nothing stored (e.g. after a disconnect)


def _creds(**overrides):
    from routes.gradescope import StoredCreds
    base = {"auth_mode": "cookies", "gradescope_session": "s", "updated_at": "2026-11-01T00:00:00+00:00"}
    return StoredCreds(**{**base, **overrides})


def _code(response):
    return response.json()["error"]["code"]


def _linked_sync_tables():
    tables = {n: MagicMock() for n in ("gradescope_course_links", "gradescope_credentials", "assignments")}
    tables["gradescope_course_links"].select.return_value = [
        {"id": "link", "enrollment_id": "e1", "gradescope_course_id": "gs1"},
    ]
    return tables


class TestTypedGradescopeAuthErrors:
    def test_rejected_submitted_password_is_422_not_401(self):
        saved = MagicMock()
        with (
            patch_gradescope("table", return_value=saved),
            patch.object(gs, "login", side_effect=gs.GradescopeAuthError("Invalid email or password")),
        ):
            r = client.post("/api/gradescope/credentials", json={
                "user_id": "u1", "email": "student@example.edu", "password": "wrong",
            })
        assert r.status_code == 422
        assert _code(r) == "gradescope_auth_failed"
        # The legacy detail and the coded message both stay human-readable.
        assert r.json()["detail"] == "Invalid email or password"
        assert r.json()["error"]["message"] == "Invalid email or password"
        saved.upsert.assert_not_called()

    def test_rejected_submitted_cookies_is_422(self):
        saved = MagicMock()
        with (
            patch_gradescope("table", return_value=saved),
            patch.object(gs, "login_with_cookies", side_effect=gs.GradescopeAuthError("Session expired")),
        ):
            r = client.post("/api/gradescope/credentials", json={
                "user_id": "u1", "auth_mode": "cookies", "gradescope_session": "stale",
            })
        assert r.status_code == 422
        assert _code(r) == "gradescope_auth_failed"
        saved.upsert.assert_not_called()

    def test_sync_with_rejected_stored_creds_is_409_and_marks_needs_reauth(self):
        tables = _linked_sync_tables()
        with (
            patch_gradescope("table", side_effect=lambda n: tables[n]),
            patch_gradescope("_all_enrollments_for", return_value=["e1"]),
            patch_gradescope("_load_creds", return_value=_creds()),
            patch_gradescope("_establish_connection", side_effect=gs.GradescopeAuthError("Session expired")),
        ):
            r = client.post("/api/gradescope/sync/c1", params={"user_id": "u1", "semester": "Fall 2025"})
        assert r.status_code == 409
        assert _code(r) == "gradescope_reauth_required"
        update = tables["gradescope_credentials"].update
        update.assert_called_once()
        written = update.call_args.args[0]
        assert written["needs_reauth"] is True
        assert written["last_sync_error"] == "auth_failed"
        assert written["last_attempt_at"]
        assert "last_synced_at" not in written
        # Guarded on the credential version that failed: a re-save that landed
        # mid-sync must not be flagged stale by this older attempt.
        assert update.call_args.kwargs["filters"] == {
            "user_id": "eq.u1", "updated_at": "eq.2026-11-01T00:00:00+00:00",
        }
        tables["assignments"].insert.assert_not_called()

    def test_course_listing_with_rejected_stored_creds_is_409_and_marks_needs_reauth(self):
        creds_table = MagicMock()
        with (
            patch_gradescope("table", return_value=creds_table),
            patch_gradescope("_load_creds", return_value=_creds()),
            patch_gradescope("_establish_connection", side_effect=gs.GradescopeAuthError("Session expired")),
        ):
            r = client.get("/api/gradescope/courses", params={"user_id": "u1"})
        assert r.status_code == 409
        assert _code(r) == "gradescope_reauth_required"
        assert creds_table.update.call_args.args[0] == {"needs_reauth": True}

    @pytest.mark.parametrize("was_stale", [True, False])
    def test_successful_course_listing_clears_needs_reauth(self, was_stale):
        creds_table = MagicMock()
        with (
            patch_gradescope("table", return_value=creds_table),
            patch_gradescope("_load_creds", return_value=_creds(needs_reauth=was_stale)),
            patch_gradescope("_establish_connection"),
            patch.object(gs, "list_student_courses", return_value=[]),
        ):
            r = client.get("/api/gradescope/courses", params={"user_id": "u1"})
        assert r.status_code == 200
        if was_stale:
            assert creds_table.update.call_args.args[0] == {"needs_reauth": False}
        else:
            creds_table.update.assert_not_called()  # no write churn when nothing changed

    def test_upstream_outage_during_sync_records_fetch_failed_without_reauth(self):
        tables = _linked_sync_tables()
        with (
            patch_gradescope("table", side_effect=lambda n: tables[n]),
            patch_gradescope("_all_enrollments_for", return_value=["e1"]),
            patch_gradescope("_load_creds", return_value=_creds()),
            patch_gradescope("_establish_connection", side_effect=gs.GradescopeFetchError("down")),
        ):
            r = client.post("/api/gradescope/sync/c1", params={"user_id": "u1", "semester": "Fall 2025"})
        assert r.status_code == 502
        written = tables["gradescope_credentials"].update.call_args.args[0]
        assert written["last_sync_error"] == "fetch_failed"
        assert "needs_reauth" not in written, "an outage says nothing about the credentials"

    def test_sync_without_stored_creds_is_typed_not_connected(self):
        tables = _linked_sync_tables()
        with (
            patch_gradescope("table", side_effect=lambda n: tables[n]),
            patch_gradescope("_all_enrollments_for", return_value=["e1"]),
            patch_gradescope("_load_creds", return_value=None),
        ):
            r = client.post("/api/gradescope/sync/c1", params={"user_id": "u1", "semester": "Fall 2025"})
        assert r.status_code == 404
        assert _code(r) == "gradescope_not_connected"

    def test_a_status_write_failure_never_masks_the_sync_answer(self):
        tables = _linked_sync_tables()
        tables["gradescope_credentials"].update.side_effect = RuntimeError("db down")
        with (
            patch_gradescope("table", side_effect=lambda n: tables[n]),
            patch_gradescope("_all_enrollments_for", return_value=["e1"]),
            patch_gradescope("_load_creds", return_value=_creds()),
            patch_gradescope("_establish_connection", side_effect=gs.GradescopeAuthError("expired")),
        ):
            r = client.post("/api/gradescope/sync/c1", params={"user_id": "u1", "semester": "Fall 2025"})
        assert r.status_code == 409
        assert _code(r) == "gradescope_reauth_required"


class TestConnectionStatus:
    def _status(self, rows):
        with patch_gradescope("table", side_effect=_table_factory({"gradescope_credentials": rows})):
            return client.get("/api/gradescope/status", params={"user_id": "u1"}).json()

    def test_no_credentials_is_disconnected(self):
        body = self._status([])
        assert body["state"] == "disconnected"
        assert body["connected"] is False and body["has_credentials"] is False
        assert body["needs_reauth"] is False

    def test_rejected_credentials_are_not_reported_as_connected(self):
        body = self._status([{
            "auth_mode": "cookies", "needs_reauth": True, "last_sync_error": "auth_failed",
            "last_attempt_at": "2026-11-02T00:00:00+00:00", "last_synced_at": None, "updated_at": "x",
        }])
        assert body["state"] == "needs_reauth"
        assert body["connected"] is False
        assert body["has_credentials"] is True
        assert body["last_sync_error"] == "auth_failed"
        assert body["last_attempt_at"] == "2026-11-02T00:00:00+00:00"

    def test_working_credentials_are_connected(self):
        body = self._status([{"auth_mode": "password", "needs_reauth": False, "last_synced_at": "t"}])
        assert body["state"] == "connected"
        assert body["connected"] is True
        assert body["last_synced_at"] == "t"


class TestSyncOutcomeIsRecorded:
    """Drives the TestSyncPersistence harness; only the outcome writes are new."""

    _sync = TestSyncPersistence._sync

    def test_success_clears_reauth_and_error_and_stamps_both_times(self):
        response, tables = self._sync([{"id": "new", "name": "HW"}])
        assert response.status_code == 200
        written = tables["gradescope_credentials"].update.call_args.args[0]
        assert written["needs_reauth"] is False
        assert written["last_sync_error"] is None
        assert written["last_synced_at"] == written["last_attempt_at"]

    def test_partial_write_is_recorded_without_advancing_last_synced_at(self):
        response, tables = self._sync([{"id": "new"}, {"id": "existing"}], fail_insert=True)
        assert response.status_code == 200
        written = tables["gradescope_credentials"].update.call_args.args[0]
        assert written["last_sync_error"] == "partial_write"
        assert written["needs_reauth"] is False, "the login worked"
        assert "last_synced_at" not in written

    def test_total_write_failure_is_recorded(self):
        response, tables = self._sync([{"id": "new"}], fail_insert=True)
        assert response.status_code == 502
        written = tables["gradescope_credentials"].update.call_args.args[0]
        assert written["last_sync_error"] == "write_failed"
        assert "last_synced_at" not in written


class TestCredentialLifecycle:
    def test_a_fresh_save_clears_the_stale_markers(self):
        saved = MagicMock()
        with (
            patch_gradescope("table", return_value=saved),
            patch.object(gs, "login_with_cookies"),
        ):
            r = client.post("/api/gradescope/credentials", json={
                "user_id": "u1", "auth_mode": "cookies", "gradescope_session": "fresh",
            })
        assert r.status_code == 200
        payload = saved.upsert.call_args.args[0]
        assert payload["needs_reauth"] is False
        assert payload["last_sync_error"] is None

    def test_bu_sso_save_clears_the_stale_markers(self):
        saved = MagicMock()
        with (
            patch_gradescope("table", return_value=saved),
            patch.object(gs, "login_via_bu_sso", return_value={"_gradescope_session": "s"}),
            patch.object(gs, "login_with_cookies"),
        ):
            r = client.post("/api/gradescope/credentials/bu-sso", json={
                "user_id": "u1", "bu_username": "student", "bu_password": "pw",
            })
        assert r.status_code == 200
        payload = saved.upsert.call_args.args[0]
        assert payload["needs_reauth"] is False
        assert payload["last_sync_error"] is None

    def test_disconnect_keeps_course_links(self):
        # Decided default (#770): links survive a disconnect so reconnecting
        # restores them; /status reports 'disconnected' and sync answers the
        # typed gradescope_not_connected until credentials are saved again.
        tables = {n: MagicMock() for n in ("gradescope_credentials", "gradescope_course_links")}
        with patch_gradescope("table", side_effect=lambda n: tables[n]):
            r = client.delete("/api/gradescope/credentials", params={"user_id": "u1"})
        assert r.status_code == 200
        tables["gradescope_credentials"].delete.assert_called_once()
        tables["gradescope_course_links"].delete.assert_not_called()
