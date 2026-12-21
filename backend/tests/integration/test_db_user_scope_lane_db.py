"""The integration lane really runs as the student (#115, Trov #199).

Every request a test drives through the app (quiz, uploads, study days,
gradescope links, …) runs as the student, under the RLS policies and grants
(db/scope.py: one mode, no flag). That is only worth the lane's minutes while
the local PostgREST accepts the minted token and the keys reach the app. This
module pins both, so a broken key or a stray service-role path cannot turn the
lane into a silent service-role run:

* the local signing + anon keys are configured, and a signed-in request's
  reads carry the student's token;
* the retired flag's env override changes nothing;
* the local PostgREST accepts that token (a 200, not the 503 a rejected token
  maps to) and the answer is the student's own rows.
"""
from __future__ import annotations

import pytest

from tests.integration.conftest import USER_ACTIVE, USER_SECOND

pytestmark = pytest.mark.integration


@pytest.fixture
def scoped_calls(monkeypatch):
    """Every subject a PostgREST call was user-scoped for, in call order."""
    from db import scope as db_scope
    from db import user_jwt

    user_jwt.clear_token_cache()
    seen: list[str] = []
    real = db_scope._user_headers

    def spy(subject: str) -> dict:
        seen.append(subject)
        return real(subject)

    monkeypatch.setattr(db_scope, "_user_headers", spy)
    yield seen
    user_jwt.clear_token_cache()


@pytest.mark.parametrize("retired_override", [None, "off"])
def test_the_lane_runs_as_the_student(authed_client, scoped_calls, monkeypatch, retired_override):
    from db import user_jwt

    assert not user_jwt.config_problems(), (
        f"the student's token needs the local signing + anon keys: {user_jwt.config_problems()}"
    )
    if retired_override is None:
        monkeypatch.delenv("SAPLING_FLAG_DB_USER_SCOPE", raising=False)
    else:
        monkeypatch.setenv("SAPLING_FLAG_DB_USER_SCOPE", retired_override)

    r = authed_client.get("/api/auth/me")
    assert r.status_code == 200, r.text
    assert r.json()["user_id"] == USER_ACTIVE
    assert scoped_calls and set(scoped_calls) == {USER_ACTIVE}, (
        "GET /api/auth/me must read as the student"
    )


def test_a_scoped_read_returns_only_the_callers_rows(authed_client, other_user_client,
                                                     db_conn, scoped_calls):
    """GET /api/notes/user/{id} for each of two seeded students: the token is
    accepted (200) and each sees exactly the notes Postgres says are theirs."""
    for client, uid in ((authed_client, USER_ACTIVE), (other_user_client, USER_SECOND)):
        expected = {
            row["id"] for row in db_conn.execute(
                "SELECT id FROM notes WHERE user_id = %(u)s", {"u": uid},
            ).fetchall()
        }
        assert expected, f"precondition: the rich seed gives {uid} notes"
        r = client.get(f"/api/notes/user/{uid}")
        assert r.status_code == 200, f"{uid}: {r.status_code} {r.text[:200]}"
        body = r.json()
        notes = body.get("notes", body) if isinstance(body, dict) else body
        got = {n["id"] for n in notes}
        assert got == expected, f"{uid}: got {sorted(got)} expected {sorted(expected)}"
    assert set(scoped_calls) == {USER_ACTIVE, USER_SECOND}
