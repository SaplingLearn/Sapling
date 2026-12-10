"""Opt-in disposable-stack persistence, isolation and cascade checks."""
import pytest

from agents._resilience import SINGLE_ATTEMPT_SETTING
from pydantic_ai.messages import ModelResponse, ToolCallPart
from pydantic_ai.models.function import FunctionModel

from agents.topic_checklist import topic_checklist_agent
from agents.topic_checklist_model import wrap_topic_checklist_model
from services.encryption import bind, decrypt_json
from services.topic_checklist_service import topic_key
from tests.integration.conftest import USER_ACTIVE, _client_for

pytestmark = pytest.mark.integration


def test_checklist_is_encrypted_persistent_and_enrollment_scoped(db_conn, seeded_user):
    # The rich seed gives CS101/MATH fixture checklists (the Study roadmap's
    # columns); this test is about the refresh path creating one, so it starts
    # from none.
    db_conn.execute("DELETE FROM topic_checklists")
    # A topic shows its concept's skill as every screen does (spec §13 A160),
    # which a concept has only once it is graded: give Recursion one graded
    # answer's state at the seed's 0.25 (no evidence date, so no decay).
    db_conn.execute(
        "INSERT INTO learner_state (user_id, node_id, p_known, opps) VALUES (%s, %s, 0.25, 1)",
        (USER_ACTIVE, "rich-node-cs-recursion"),
    )
    settings = []

    def handler(messages, info):
        settings.append(info.model_settings)
        return ModelResponse(parts=[ToolCallPart(info.output_tools[0].name, {"topics": [{
            "name": "Recursion", "description": "Base cases and recursive calls.", "importance": 0.9,
            "source_ids": ["concept:rich-node-cs-recursion"],
        }]})])

    path = f"/api/topic-checklist/{USER_ACTIVE}/courses/rich-course-cs101"
    client = _client_for(USER_ACTIVE)
    with topic_checklist_agent.override(model=wrap_topic_checklist_model(FunctionModel(handler))):
        response = client.post(path + "/refresh", params={"semester": "Spring 2026"})
    assert response.status_code == 200, response.text
    # the budgeted run's single-attempt key (#866 b1-budget review) reaches the
    # function-mode seam; there is no resilience layer there to strip it
    assert settings == [{"max_tokens": 8192, "timeout": 60.0, SINGLE_ATTEMPT_SETTING: True}]
    topic = response.json()["topics"][0]
    # Rich fixtures seed mastery scores, but do not seed study counters/dates.
    # A low score alone must not manufacture a completed study session.
    assert topic["name"] == "Recursion" and topic["status"] == "not_started"
    assert topic["mastery_score"] == 0.25 and topic["checked"] is False
    cache = db_conn.execute("SELECT * FROM topic_checklists").fetchone()
    assert cache["enrollment_id"] == "rich-enr-active-cs101-s26"
    assert "Recursion" not in cache["content"]
    assert decrypt_json(cache["content"], bind=bind(
        "topic_checklists", "content", cache))["topics"][0]["name"] == "Recursion"

    mutation = client.patch(path + f"/topics/{topic_key('Recursion')}", json={"checked": True}, params={"semester": "Spring 2026"})
    assert mutation.status_code == 200 and mutation.json()["topics"][0]["checked"]
    reviewed = mutation.json()["topics"][0]
    assert reviewed["status"] == "needs_review"
    assert "Weak mastery" in reviewed["review_reasons"]
    assert reviewed["mastery_score"] == 0.25
    assert client.get(path, params={"semester": "Spring 2026"}).json()["topics"][0]["checked"]
    mastery = db_conn.execute(
        "SELECT mastery_score, times_studied, last_studied_at FROM graph_nodes WHERE id = %s",
        ("rich-node-cs-recursion",),
    ).fetchone()
    assert float(mastery["mastery_score"]) == 0.25
    assert mastery["times_studied"] == 0 and mastery["last_studied_at"] is None
    assert client.get(path, params={"semester": "Fall 2025"}).json()["topics"] == []
    assert _client_for(seeded_user()).get(path).status_code == 403

    db_conn.execute("DELETE FROM enrollments WHERE id = %s", (cache["enrollment_id"],))
    assert db_conn.execute("SELECT count(*) AS n FROM topic_checklists").fetchone()["n"] == 0
    assert db_conn.execute("SELECT count(*) AS n FROM topic_checklist_progress").fetchone()["n"] == 0
