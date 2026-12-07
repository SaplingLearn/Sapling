"""A quiz attempt route checks the session BEFORE it reads the attempt.

Found by the security range (`make sec`, docs/security/sec-range.md): with no
session, `GET /api/quiz/attempts/{id}` and `POST …/abandon` read the row
first. Under `db_user_scope=enforce` that subjectless read was refused as a
500, and with the scope off the answer told a stranger whether an attempt id
exists (404 for an unknown id, 401 for a real one). Now no session is a 401
and the table is never touched.

The lane stubs the auth guards (conftest `_stub_auth_guards`), so the real
ones are restored here.
"""
from unittest.mock import MagicMock

import pytest
from fastapi.testclient import TestClient

from main import app
from services import auth_guard
from tests.split_patches import patch_quiz

pytestmark = pytest.mark.usefixtures("no_sync_db_on_loop")

client = TestClient(app)


@pytest.mark.parametrize("method,path", [
    ("GET", "/api/quiz/attempts/qa-1"),
    ("POST", "/api/quiz/attempts/qa-1/abandon"),
])
def test_no_session_is_a_401_before_any_read(monkeypatch, method, path):
    monkeypatch.setattr(auth_guard, "_decode_session", auth_guard._real_decode_session)
    tbl = MagicMock(side_effect=AssertionError("the attempt was read before the session was checked"))
    with (
        patch_quiz("table", tbl),
        patch_quiz("get_session_user_id", auth_guard._real_get_session_user_id),
    ):
        r = client.request(method, path)

    assert r.status_code == 401
    tbl.assert_not_called()
