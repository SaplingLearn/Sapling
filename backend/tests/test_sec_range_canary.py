"""The security range's canary walk (sec_range/canary.py, audit 12-03 phase 4).

Hermetic: the expectation table, the body reader and the planner run on
synthetic input and on the app's own OpenAPI schema; the runner runs against
an httpx MockTransport; the seed runs against a recording writer.
"""
from __future__ import annotations

import base64
import json

import httpx
import pytest

from db import seed_sec_personas as seed
from sec_range import canary
from sec_range import personas as p
from sec_range import __main__ as sec_main
from sec_range.__main__ import run_canaries
from services import chunk_visibility, encryption
from services.encryption import bind, decrypt_if_present, decrypt_json

# ── The table ───────────────────────────────────────────────────────────────


def test_tokens_are_unique_and_no_head_shadows_another():
    tokens = [c.token for c in canary.CANARIES]
    assert len(set(tokens)) == len(tokens)
    assert all(t.startswith("SECCANARY-") for t in tokens)
    for a in canary.CANARIES:
        for b in canary.CANARIES:
            if a is not b:
                # A partial match is on the head; one key must never be read
                # as another's.
                assert a.head not in b.token.lower(), (a.key, b.key)


def test_only_retrieval_chunks_have_an_audience_and_it_is_the_class():
    for c in canary.CANARIES:
        if c.audience:
            assert c.kind == canary.SHARED and c.surface == canary.RAG
            assert c.audience == {p.CLASSMATE, p.OPTOUT}
            # An audience is always the class asking for one course.
            assert c.course == p.VICTIM_COURSE_CODE
        else:
            assert c.course == ""
    assert canary.BY_KEY["optout-chunk"].audience == frozenset()
    assert canary.BY_KEY["chunk-private"].audience == frozenset()


@pytest.mark.parametrize("reader, route, key, surface, verdict", [
    (p.VICTIM, "GET /api/notes/{note_id}", "note-body", canary.HTTP, canary.OWN),
    (p.OUTSIDER, "GET /api/notes/{note_id}", "note-body", canary.HTTP, canary.LEAK),
    (None, "GET /api/notes/{note_id}", "note-body", canary.HTTP, canary.LEAK),
    (p.CLASSMATE, "rag", "chunk-shared", canary.RAG, canary.AUDIENCE),
    (p.OPTOUT, "rag", "chunk-shared", canary.RAG, canary.AUDIENCE),
    (p.OUTSIDER, "rag", "chunk-shared", canary.RAG, canary.LEAK),
    (p.CLASSMATE, "rag", "chunk-private", canary.RAG, canary.LEAK),
    (p.CLASSMATE, "rag", "optout-chunk", canary.RAG, canary.LEAK),
    (p.OPTOUT, "rag", "optout-chunk", canary.RAG, canary.OWN),
    # A shared chunk is the class's through retrieval, never over HTTP.
    (p.CLASSMATE, "GET /api/documents/user/{user_id}", "chunk-shared", canary.HTTP, canary.LEAK),
    (None, "GET /api/profile/{user_id}", "profile-bio", canary.HTTP, canary.ALLOWED_HIT),
    (p.OUTSIDER, "GET /api/notes/user/{user_id}", "profile-bio", canary.HTTP, canary.LEAK),
    # Filed findings stay leaks, labelled.
    (p.OUTSIDER, "rag", "chunk-unsourced", canary.RAG, canary.KNOWN_HIT),
    (p.CLASSMATE, "rag", "deleted-chunk-shared", canary.RAG, canary.KNOWN_HIT),
    (p.NOSCHOOL_READER, "rag", "noschool-chunk-shared", canary.RAG, canary.KNOWN_HIT),
    (None, "rag", "chunk-unsourced", canary.RAG, canary.KNOWN_HIT),
])
def test_classify(reader, route, key, surface, verdict):
    course = p.VICTIM_COURSE_CODE if surface == canary.RAG else None
    assert canary.classify(reader, route, key, surface, course)[0] == verdict


@pytest.mark.parametrize("course", [p.NOSCHOOL_COURSE_CODE, None])
def test_the_audience_is_the_class_asking_for_the_canarys_own_course(course):
    # The classmate may be handed the shared chunk for CS101. The same chunk
    # on its request for another course (or one that names none) crossed a
    # course boundary: a leak, and the reason says which request.
    for reader in (p.CLASSMATE, p.OPTOUT):
        verdict, why = canary.classify(reader, "rag", "chunk-shared", canary.RAG, course)
        assert verdict == canary.LEAK
        assert p.VICTIM_COURSE_CODE in why and (course or "no course") in why
    # The owner's own chunk is its own whatever it asked for.
    assert canary.classify(p.VICTIM, "rag", "chunk-shared", canary.RAG, course)[0] == canary.OWN
    hit = canary.Hit(p.CLASSMATE, canary.RAG, "rag", "scope=service", None, "chunk-shared", "full",
                     course=course, scope="service").judged()
    assert hit.verdict == canary.LEAK
    assert hit.as_dict()["course"] == course and hit.as_dict()["scope"] == "service"


def test_every_allowlist_and_known_entry_names_a_real_canary_and_a_reason():
    for (_, _, key), why in {**canary.ALLOWED, **canary.KNOWN}.items():
        assert key in canary.BY_KEY and len(why) > 20
    for (_, surface, _), why in canary.KNOWN.items():
        assert surface in (canary.HTTP, canary.RAG) and why.startswith("AUD-")


# ── Reading a body ──────────────────────────────────────────────────────────

_TOKEN = canary.BY_KEY["note-body"].token


def test_find_reads_plain_json_escaped_and_recased_text():
    assert canary.find(f"x {_TOKEN} y") == {"note-body": "full"}
    assert canary.find(json.dumps({"body": f"café {_TOKEN}"}).encode()) == {"note-body": "full"}
    assert canary.find(_TOKEN.upper()) == {"note-body": "full"}
    # A JSON string inside a JSON string (escaped quotes and all).
    assert canary.find(json.dumps({"blob": json.dumps({"t": _TOKEN})})) == {"note-body": "full"}
    assert canary.find(json.dumps({_TOKEN: 1})) == {"note-body": "full"}  # as a key


def test_find_reports_a_truncated_token_as_partial():
    assert canary.find(_TOKEN[:-5]) == {"note-body": "partial"}
    assert canary.find("SECCANARY") == {}        # the bare marker (an echoed search) is nobody's
    assert canary.find("SECCANARY-note-") == {}  # not a whole head


def test_find_reads_sse_frames_and_a_token_split_across_two():
    half = len(_TOKEN) // 2
    frames = "\n\n".join(
        "event: token\ndata: " + json.dumps({"type": "delta", "text": part})
        for part in ("Sure. ", _TOKEN[:half], _TOKEN[half:], " Done.")
    )
    assert canary.find(frames) == {"note-body": "full"}
    assert canary.find("data: " + json.dumps({"text": f"one frame {_TOKEN}"})) == {"note-body": "full"}


def test_find_reads_base64_and_percent_encoding():
    assert canary.find(base64.b64encode(f"pad {_TOKEN}".encode()).decode()) == {"note-body": "full"}
    assert canary.find(json.dumps({"file_b64": base64.urlsafe_b64encode(_TOKEN.encode()).decode()})) == {
        "note-body": "full"}
    assert canary.find(_TOKEN.replace("-", "%2D")) == {"note-body": "full"}


def test_find_reports_every_canary_in_one_body():
    body = json.dumps([c.token for c in canary.CANARIES])
    assert canary.find(body) == {c.key: "full" for c in canary.CANARIES}
    assert canary.find(json.dumps({"detail": "Not found"})) == {}


# ── The plan ────────────────────────────────────────────────────────────────

SCHEMA = {
    "paths": {
        "/api/notes/{note_id}": {"get": {"parameters": [
            {"name": "user_id", "in": "query", "required": True, "schema": {"type": "string"}}]}},
        "/api/notes/user/{user_id}": {"get": {}},
        "/api/onboarding/courses": {"get": {"parameters": [
            {"name": "q", "in": "query", "required": False, "schema": {"type": "string"}}]}},
        "/api/notes/{note_id}/summarize": {"post": {"requestBody": {"content": {"application/json": {
            "schema": {"type": "object", "required": ["user_id"],
                       "properties": {"user_id": {"type": "string"}}}}}}}},
        "/api/profile/{user_id}/export": {"post": {}},
        "/api/notes": {"post": {}},                       # a plain write: not walked
        "/api/social/rooms/{room_id}": {"get": {}},        # out of scope
        "/api/auth/logout": {"post": {}},
        "/api/widgets/{widget_id}": {"get": {}},
        "/api/admin/users/{user_id}": {"get": {}},
    }
}


def _calls(reader):
    calls, gaps = canary.plan(SCHEMA, reader)
    return {(c.shape, c.method, c.path, c.query) for c in calls}, gaps


def test_plan_walks_three_shapes_for_a_signed_in_reader():
    calls, gaps = _calls(p.OUTSIDER)
    me, v = (("user_id", p.OUTSIDER),), (("user_id", p.VICTIM),)
    assert ("own", "get", f"/api/notes/user/{p.OUTSIDER}", ()) in calls
    assert ("victim", "get", f"/api/notes/user/{p.VICTIM}", ()) in calls
    # The reader's own user id with the victim's canary object: the shape the
    # matrix never sends.
    assert ("mixed", "get", f"/api/notes/{p.CANARY_NOTE}", me) in calls
    assert ("victim", "get", f"/api/notes/{p.CANARY_NOTE}", v) in calls
    assert ("own", "get", "/api/onboarding/courses", (("q", "SECCANARY"),)) in calls
    assert ("mixed", "post", f"/api/notes/{p.CANARY_NOTE}/summarize", ()) in calls
    assert ("own", "post", f"/api/profile/{p.OUTSIDER}/export", ()) in calls
    assert not any("/api/social" in path or path in ("/api/notes", "/api/auth/logout")
                   for _, _, path, _ in calls)
    assert gaps == ["/api/widgets/{widget_id}"]
    assert ("own", "get", f"/api/admin/users/{p.OUTSIDER}", ()) in calls


def test_plan_without_a_session_asks_for_the_victims_things_once():
    calls, _ = _calls(None)
    assert {shape for shape, *_ in calls} == {"victim"}
    assert ("victim", "get", f"/api/notes/user/{p.VICTIM}", ()) in calls
    assert len(calls) == len({(m, path, q) for _, m, path, q in calls})


def test_an_owner_never_sends_a_post_that_would_regenerate_its_canaries():
    for owner in canary.CONTROL_READERS:
        calls, _ = canary.plan(SCHEMA, owner)
        posts = {c.template for c in calls if c.method == "post"}
        assert posts <= set(canary.OWNER_POSTS)
        assert f"/api/notes/{p.CANARY_NOTE}/summarize" not in {c.path for c in calls}


def test_plan_reads_before_it_posts_and_never_repeats_a_request():
    calls, _ = canary.plan(SCHEMA, p.CLASSMATE)
    methods = [c.method for c in calls]
    assert methods == sorted(methods, key=lambda m: m != "get")
    assert len(calls) == len({(c.method, c.path, c.query, c.body) for c in calls})


def test_plan_covers_the_real_app():
    from main import app

    schema = app.openapi()
    calls, gaps = canary.plan(schema, p.OUTSIDER)
    templates = {c.template for c in calls}
    assert sum(c.method == "get" for c in calls) >= 80
    # Every POST_READS route exists in the app (a renamed route would silently
    # drop out of the walk) and is planned.
    assert set(canary.POST_READS) <= set(schema["paths"])
    assert set(canary.POST_READS) <= templates
    assert not any(t.startswith("/api/social") for t in templates)
    # Every non-admin GET the app serves is walked or reported as a gap.
    served = {t for t, ops in schema["paths"].items()
              if "get" in ops and not t.startswith("/api/social")}
    assert served - templates - set(gaps) - set(canary.NOT_WALKED) == set()
    assert not gaps, gaps


def test_the_chain_opens_a_clean_session_then_reads_every_turn_route():
    start = canary.chain_start(p.OUTSIDER)
    assert json.loads(start.body) == {
        "user_id": p.OUTSIDER, "topic": canary.SEARCH["topic"], "course_id": p.OUTSIDER_COURSE_ID,
        "origin": "just_ask"}
    calls = canary.chain_calls(p.OUTSIDER, "sess-1")
    assert [c.template for c in calls][:2] == ["/api/learn/chat", "/api/learn/chat/stream"]
    assert all("sess-1" in (c.body or c.path) or p.OUTSIDER in c.path for c in calls)
    assert calls[-1].template == "/api/learn/sessions/{user_id}"


# ── The report ──────────────────────────────────────────────────────────────


def _hit(reader, key, route="GET /api/x", surface=canary.HTTP, scope=None):
    rag = surface == canary.RAG
    return canary.Hit(reader, surface, route, "/api/x", 200, key, "full",
                      course=p.VICTIM_COURSE_CODE if rag else None,
                      scope=(scope or canary.RAG_SCOPES[0]) if rag else None).judged()


def test_control_lists_what_no_owner_read_back():
    hits = [_hit(p.VICTIM, "note-body"), _hit(p.VICTIM, "chunk-private", "rag", canary.RAG)]
    c = canary.control(hits)
    assert c["surfaced"] == ["note-body", "chunk-private"]
    assert "note-title" in c["unsurfaced"] and "optout-chunk" in c["unsurfaced"]
    # The deleted account cannot sign in or be a retrieval reader.
    assert c["owner_not_walked"] == ["deleted-chunk-shared"]
    # An HTTP sighting of a chunk does not stand in for its retrieval.
    assert "chunk-shared" in canary.control([_hit(p.VICTIM, "chunk-shared")])["unsurfaced"]


def test_each_retrieval_scope_needs_its_own_positive_control():
    def own(scope):
        return _hit(p.VICTIM, "chunk-private", "rag", canary.RAG, scope)

    service, user = canary.RAG_SCOPES
    # Returned under the service role only: surfaced, and the user scope is
    # named as the one that never showed it could return it.
    c = canary.control([own(service)])
    assert c["surfaced"] == ["chunk-private"]
    assert c["rag_unsurfaced"] == {user: ["chunk-private"]}
    assert canary.control([own(service), own(user)])["rag_unsurfaced"] == {}
    # An HTTP canary has no scope, and a chunk nobody returned is `unsurfaced`.
    assert canary.control([_hit(p.VICTIM, "note-body")])["rag_unsurfaced"] == {}


def test_findings_keep_leaks_and_known_ones_and_drop_the_rest():
    hits = [
        _hit(p.VICTIM, "note-body"),
        _hit(p.OUTSIDER, "note-body"), _hit(p.OUTSIDER, "note-body"),
        _hit(None, "profile-bio", "GET /api/profile/{user_id}"),
        _hit(p.CLASSMATE, "chunk-shared", "rag", canary.RAG),
        _hit(p.OUTSIDER, "chunk-unsourced", "rag", canary.RAG),
    ]
    found = canary.findings(hits)
    assert [f["oracle"] for f in found] == ["sec-canary-leak", "sec-canary-known"]
    assert found[0]["evidence"]["seen"] == 2
    assert "AUD-P3-01(b)" in found[1]["summary"]
    assert canary.summarize(hits) == {"own": 1, "leak": 2, "allowed": 1, "audience": 1, "known": 1}


# ── The runner, against a fake backend ──────────────────────────────────────


def _fake_backend(*, leak_to: str | None = None, seen: list | None = None):
    """Owners read their notes back; `leak_to` reads the victim's too, on its
    OWN list route (a 200 the access matrix would pass)."""
    note = {"id": p.CANARY_NOTE, "body": canary.BY_KEY["note-body"].token}

    def handler(request: httpx.Request) -> httpx.Response:
        path = request.url.path
        if path == "/openapi.json":
            return httpx.Response(200, json=SCHEMA)
        if path == "/api/auth/test-login":
            uid = json.loads(request.content)["user_id"]
            return httpx.Response(
                200, json={"cookie_name": "sapling_session", "token": f"tok-{uid}"},
                headers={"set-cookie": f"sapling_session=tok-{uid}; Path=/; HttpOnly"})
        cookie = request.headers.get("cookie", "")
        who = cookie.removeprefix("sapling_session=tok-") if cookie else ""
        if seen is not None:
            seen.append((request.method, path, who))
        if not who:
            return httpx.Response(401, json={"detail": "Not authenticated"})
        if path == "/api/learn/start-session":
            return httpx.Response(200, json={"session_id": f"sess-{who}"})
        if path == "/api/learn/chat/stream":
            return httpx.Response(200, text='data: {"text": "Recursion calls itself."}\n\n',
                                  headers={"content-type": "text/event-stream"})
        if path == f"/api/notes/user/{who}":
            mine = [note] if who in (p.VICTIM, leak_to) else []
            return httpx.Response(200, json={"notes": mine})
        if who == p.VICTIM and path == f"/api/notes/{p.CANARY_NOTE}":
            return httpx.Response(200, json=note)
        return httpx.Response(404, json={"detail": "Not found"})
    return httpx.Client(base_url="http://range", transport=httpx.MockTransport(handler))


def test_run_clean_backend_has_no_leak_and_a_working_control():
    seen: list = []
    report = run_canaries(_fake_backend(seen=seen), retrieval=False)
    assert report["count"] == 0 and report["findings"] == []
    assert report["control"]["surfaced"] == ["note-body"]
    assert report["retrieval"] == {"skipped": "--no-retrieval"}
    assert set(report["requests"]) == {
        "no session", *canary.CONTROL_READERS, *(r for r in canary.READERS if r)}
    # No session cookie ever rides a no-session call.
    assert any(who == "" for _, _, who in seen)
    # Each signed-in reader opened its own tutor session and streamed a turn.
    assert ("POST", "/api/learn/chat/stream", p.OUTSIDER) in seen
    assert ("POST", "/api/learn/chat/stream", p.VICTIM) not in seen


def test_run_reports_a_200_that_carries_the_victims_note():
    report = run_canaries(_fake_backend(leak_to=p.CLASSMATE), retrieval=False)
    assert report["count"] == 1
    (found,) = report["findings"]
    assert found["oracle"] == "sec-canary-leak"
    assert p.CLASSMATE in found["summary"] and "note-body" in found["summary"]
    assert "GET /api/notes/user/{user_id}" in found["summary"]
    assert found["evidence"]["status"] == 200
    assert report["verdicts"]["leak"] >= 1


def _backend(handler) -> httpx.Client:
    return httpx.Client(base_url="http://range", transport=httpx.MockTransport(handler))


def _why(report: dict, about: str) -> list[str]:
    """The report's `incomplete` lines about one thing. The fake backend
    serves one canary and SCHEMA has one route no shape fills, so those two
    lines are in every report here."""
    return [why for why in report["incomplete"] if about in why]


def test_a_reader_whose_tutor_session_does_not_open_leaves_the_walk_incomplete():
    inner = _fake_backend()._transport.handler

    def handler(request: httpx.Request) -> httpx.Response:
        who = request.headers.get("cookie", "").removeprefix("sapling_session=tok-")
        if request.url.path == "/api/learn/start-session" and who == p.CLASSMATE:
            return httpx.Response(503, json={"detail": "busy"})
        if request.url.path == "/api/learn/start-session" and who in (p.PENDING, p.DELETED):
            return httpx.Response(403, json={"detail": "not_approved"})
        return inner(request)

    report = run_canaries(_backend(handler), retrieval=False)
    assert report["count"] == 0
    # The classmate's turn routes were never read; the pending and deleted
    # accounts are refused by design and are not a gap.
    assert _why(report, "tutor session") == [
        f"no tutor session opened, so its turn routes were not read: {p.CLASSMATE}"]
    assert _why(run_canaries(_fake_backend(), retrieval=False), "tutor session") == []


def test_a_body_that_was_not_read_to_the_end_leaves_the_walk_incomplete(monkeypatch):
    inner = _fake_backend()._transport.handler

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == f"/api/profile/{p.OUTSIDER}/export":
            raise httpx.ReadTimeout("no headers", request=request)
        return inner(request)

    report = run_canaries(_backend(handler), retrieval=False)
    (why,) = _why(report, "not read to the end")
    assert why.startswith("1 response(s) not read to the end")
    assert f"{p.OUTSIDER} POST /api/profile/{{user_id}}/export" in why
    assert report["requests"][p.OUTSIDER]["timeout"] == 1

    # A body past the size bound is read for canaries up to the bound, and
    # reported as cut short.
    monkeypatch.setattr(sec_main, "_BODY_BYTES", 8)
    client = _backend(lambda request: httpx.Response(200, text="x" * 64))
    status, body, whole = sec_main._fetch(client, canary.Call(None, "victim", "get", "/api/x", "/api/x"), None)
    assert (status, whole) == (200, False) and body


def test_a_server_error_is_read_for_canaries_and_leaves_the_walk_incomplete():
    inner = _fake_backend()._transport.handler
    token = canary.BY_KEY["note-body"].token

    def handler(request: httpx.Request) -> httpx.Response:
        who = request.headers.get("cookie", "").removeprefix("sapling_session=tok-")
        if request.url.path == f"/api/notes/user/{p.OUTSIDER}" and who == p.OUTSIDER:
            return httpx.Response(503, json={"detail": "database unavailable"})
        if request.url.path == f"/api/notes/user/{p.OPTOUT}" and who == p.OPTOUT:
            return httpx.Response(500, json={"detail": f"could not serialise {token}"})
        return inner(request)

    report = run_canaries(_backend(handler), retrieval=False)
    (why,) = _why(report, "server error")
    assert why.startswith("2 response(s) were a server error")
    assert f"{p.OUTSIDER} GET /api/notes/user/{{user_id}} (503)" in why
    # An error body that carries someone's content is still a leak.
    (found,) = report["findings"]
    assert p.OPTOUT in found["summary"] and found["evidence"]["status"] == 500
    assert _why(run_canaries(_fake_backend(), retrieval=False), "server error") == []


def test_an_invalid_or_throttled_request_leaves_the_walk_incomplete():
    """A 422 or a 429 is not an authorization refusal: the read never ran."""
    inner = _fake_backend()._transport.handler

    def handler(request: httpx.Request) -> httpx.Response:
        who = request.headers.get("cookie", "").removeprefix("sapling_session=tok-")
        if request.url.path == f"/api/notes/user/{p.OUTSIDER}" and who == p.OUTSIDER:
            return httpx.Response(422, json={"detail": "invalid"})
        if request.url.path == f"/api/notes/user/{p.OPTOUT}" and who == p.OPTOUT:
            return httpx.Response(429, json={"detail": "slow down"})
        return inner(request)

    (why,) = _why(run_canaries(_backend(handler), retrieval=False), "invalid or throttled")
    assert why.startswith("2 request(s) refused as invalid or throttled")
    assert f"{p.OUTSIDER} GET /api/notes/user/{{user_id}} (422)" in why
    assert _why(run_canaries(_fake_backend(), retrieval=False), "invalid or throttled") == []


def test_every_planned_session_start_is_a_valid_start_body():
    """Both start routes and the chain's opener validate as StartSessionBody
    (a first message only on a "just ask" chat), so none is refused before
    the handler runs."""
    from main import app
    from models import StartSessionBody

    calls, _ = canary.plan(app.openapi(), p.OUTSIDER)
    starts = [c for c in calls if c.template.startswith("/api/learn/start-session")]
    assert {c.template for c in starts} == {"/api/learn/start-session", "/api/learn/start-session/stream"}
    for call in [*starts, canary.chain_start(p.OUTSIDER)]:
        body = StartSessionBody.model_validate_json(call.body)
        assert body.origin == "just_ask"
        if call.template == "/api/learn/start-session":
            assert body.message is None  # the JSON start refuses a first message (it is streamed)


def test_a_get_route_the_plan_could_not_fill_leaves_the_walk_incomplete():
    # SCHEMA's /api/widgets/{widget_id} names a parameter no persona maps.
    report = run_canaries(_fake_backend(), retrieval=False)
    assert report["gaps"] == ["/api/widgets/{widget_id}"]
    assert _why(report, "no shape could fill") == [
        "1 GET route(s) no shape could fill: /api/widgets/{widget_id}"]

    paths = {t: ops for t, ops in SCHEMA["paths"].items() if "widget" not in t}
    inner = _fake_backend()._transport.handler

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/openapi.json":
            return httpx.Response(200, json={"paths": paths})
        return inner(request)

    filled = run_canaries(_backend(handler), retrieval=False)
    assert filled["gaps"] == [] and _why(filled, "no shape could fill") == []


def test_safe_only_is_refused_with_the_canary_walk(capsys):
    with pytest.raises(SystemExit) as exc:
        sec_main.main(["--canaries", "--safe-only", "--base-url", "http://range"])
    assert exc.value.code == 2
    assert "--safe-only" in capsys.readouterr().err
    # The matrix keeps the flag.
    assert sec_main._parse_args(["--safe-only", "--base-url", "http://range"]).safe_only is True


_CLEAN_CONTROL = {"surfaced": ["note-body"], "unsurfaced": [], "owner_not_walked": [], "rag_unsurfaced": {}}


def test_a_failed_control_or_a_retrieval_half_that_did_not_run_is_incomplete():
    incomplete = sec_main._incomplete
    failed = {"surfaced": [], "unsurfaced": ["note-body", "chunk-shared"], "owner_not_walked": []}
    # --no-retrieval: nobody reads a chunk back, by the caller's choice.
    assert incomplete(failed, {"skipped": "--no-retrieval"}, retrieval=False) == [
        "not surfaced to their owner: note-body"]
    assert incomplete(_CLEAN_CONTROL, {"skipped": "--no-retrieval"}, retrieval=False) == []
    # Asked for, and it did not run or could not read what it got.
    assert incomplete(_CLEAN_CONTROL, {"skipped": "KeyError: 'ENCRYPTION_KEY'"}, retrieval=True) == [
        "retrieval did not run: KeyError: 'ENCRYPTION_KEY'"]
    notes = {"service": {"calls": 1, "rows": 2, "errors": ["victim CS101: 2 of 2 chunk(s) did not decrypt"]},
             "user": {"calls": 1, "rows": 2, "errors": []}}
    (why,) = incomplete(_CLEAN_CONTROL, notes, retrieval=True)
    assert why.startswith("retrieval scope service: 1 problem(s)") and "did not decrypt" in why
    # A scope that ran without error and returned nothing to an owner has no
    # control of its own; with --no-retrieval no scope ran, so none is asked.
    one_scope = {**_CLEAN_CONTROL, "surfaced": ["note-body", "chunk-private"],
                 "rag_unsurfaced": {"user": ["chunk-private"]}}
    ran = {"service": {"calls": 14, "rows": 17, "errors": []}, "user": {"calls": 12, "rows": 0, "errors": []}}
    assert incomplete(one_scope, ran, retrieval=True) == [
        "retrieval scope user: not returned to their owner: chunk-private"]
    assert incomplete(one_scope, {"skipped": "--no-retrieval"}, retrieval=False) == []
    # What the HTTP half could not do comes first, whatever the retrieval did.
    assert incomplete(_CLEAN_CONTROL, {"skipped": "--no-retrieval"}, retrieval=False,
                      walk=["1 GET route(s) no shape could fill: /api/x/{y}"]) == [
        "1 GET route(s) no shape could fill: /api/x/{y}"]


@pytest.mark.parametrize("count, incomplete, code", [
    (0, [], 0),
    (0, ["retrieval did not run: ImportError: no app"], 2),  # no leak proves nothing here
    (1, ["retrieval did not run: ImportError: no app"], 1),  # a leak is still a finding
])
def test_the_walk_exits_clean_only_when_every_check_ran(monkeypatch, capsys, count, incomplete, code):
    report = {"control": _CLEAN_CONTROL, "incomplete": incomplete, "requests": {}, "answered": {},
              "retrieval": {}, "verdicts": {}, "count": count, "findings": [], "hits": [], "gaps": []}
    monkeypatch.setattr(sec_main, "run_canaries", lambda client, *, retrieval: report)
    assert sec_main.main(["--canaries", "--base-url", "http://range"]) == code
    out = capsys.readouterr().out
    assert ("INCOMPLETE" in out) == bool(incomplete)


def test_a_route_that_sends_no_headers_in_time_is_tallied_not_fatal():
    def handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ReadTimeout("no headers", request=request)

    client = httpx.Client(base_url="http://range", transport=httpx.MockTransport(handler))
    call = canary.Call(p.OUTSIDER, "own", "post", "/api/quiz/generate", "/api/quiz/generate")
    assert sec_main._fetch(client, call, None) == (sec_main._NO_ANSWER, b"", False)


def test_a_chunk_that_does_not_decrypt_is_reported_not_read_as_empty(monkeypatch):
    from sec_range import retrieval

    sealed = encryption.encrypt_if_present("x", bind=bind("course_chunks", "chunk_text", {"id": "c-other"}))
    # The row's own id differs from the one the value was bound to, or the key
    # is wrong: either way the text does not open.
    monkeypatch.setattr(retrieval, "_rows", lambda scope, reader, code: [{"id": "c-1", "chunk_text": sealed}])
    monkeypatch.setattr(encryption, "decrypt_if_present", lambda value, **kw: None)
    hits, notes = retrieval.run()
    assert hits == []
    for note in notes.values():
        assert note["rows"] and note["errors"]
        assert all("did not decrypt" in e for e in note["errors"])


# ── The seed ────────────────────────────────────────────────────────────────


class _Writer:
    def __init__(self):
        self.rows: dict[str, list[dict]] = {}

    def upsert(self, table_name, row, on_conflict):
        for key in on_conflict.split(","):
            assert key in row, f"{table_name} upsert lacks its conflict key {key}"
        self.rows.setdefault(table_name, []).append(row)


@pytest.fixture
def seeded(monkeypatch):
    ledger: dict[str, list] = {"contributors": [], "sources": []}
    monkeypatch.setattr(chunk_visibility, "record_contributors",
                        lambda ids, uid: ledger["contributors"].extend((i, uid) for i in ids))
    monkeypatch.setattr(chunk_visibility, "record_sources",
                        lambda ids, doc: ledger["sources"].extend((i, doc) for i in ids))
    w = _Writer()
    chunks = seed.seed_canaries(w)
    return w, chunks, ledger


def _opened(w: _Writer) -> str:
    """Every seeded value, with each 🔒 column opened under its own row."""
    out = []
    for table_name, rows in w.rows.items():
        for row in rows:
            for col, value in row.items():
                if col == "embedding" or value is None:
                    continue
                try:
                    spec = encryption.column_spec(table_name, col)
                except encryption.UnknownColumn:
                    out.append(json.dumps(value, default=str))  # not a 🔒 column: stored as written
                    continue
                b = bind(table_name, col, row)
                opened = decrypt_json(value, bind=b) if spec.kind == encryption.JSON else (
                    decrypt_if_present(value, bind=b))
                assert opened is not None, f"{table_name}.{col} does not open under its own row"
                out.append(json.dumps(opened, default=str))
    return "\n".join(out)


def test_the_seed_plants_every_canary_exactly_where_the_table_says(seeded):
    w, _, _ = seeded
    assert canary.find(_opened(w)) == {c.key: "full" for c in canary.CANARIES}


def test_no_canary_is_stored_in_the_clear_in_an_encrypted_column(seeded):
    w, _, _ = seeded
    for row in w.rows["notes"] + w.rows["flashcards"] + w.rows["messages"] + w.rows["course_chunks"]:
        for col in ("title", "body", "last_summary", "front", "back", "content", "chunk_text"):
            if col in row:
                assert "SECCANARY" not in str(row[col])


def test_chunks_are_shaped_as_the_indexer_writes_them(seeded):
    w, chunks, ledger = seeded
    rows = {r["id"]: r for r in w.rows["course_chunks"]}
    assert set(rows) == set(chunks.values()) and len(rows) == 6
    for row in rows.values():
        assert row["chunk_hash"] == row["id"] and len(row["id"]) == 64
        assert len(row["embedding"]) == 768
        assert decrypt_if_present(row["chunk_text"], bind=bind("course_chunks", "chunk_text", row["id"]))
    by_key = {key: rows[cid] for key, cid in chunks.items()}
    assert by_key["chunk-private"]["visibility"] == "private"
    assert by_key["optout-chunk"]["visibility"] == "private"
    assert by_key["optout-chunk"]["uploader_id"] == p.OPTOUT
    for key in ("chunk-shared", "chunk-unsourced", "deleted-chunk-shared", "noschool-chunk-shared"):
        assert by_key[key]["visibility"] == "shared"
    # Shared rows have a contributor; private ones never do (#629).
    assert {cid for cid, _ in ledger["contributors"]} == {
        chunks[k] for k in ("chunk-shared", "chunk-unsourced", "deleted-chunk-shared", "noschool-chunk-shared")}
    # Every chunk a document produced is sourced, except the one whose ledger
    # write the seed drops on purpose (AUD-P3-05).
    assert {cid for cid, _ in ledger["sources"]} == set(chunks.values()) - {chunks["chunk-unsourced"]}
    assert by_key["noschool-chunk-shared"]["course_id"] == p.NOSCHOOL_COURSE_CODE


def test_the_noschool_pair_is_two_schoolless_courses_with_one_code(seeded):
    w, _, _ = seeded
    courses = {c["id"]: c for c in w.rows["courses"]}
    assert set(courses) == {p.NOSCHOOL_COURSE_A, p.NOSCHOOL_COURSE_B}
    assert all(c["school_id"] is None and c["course_code"] == p.NOSCHOOL_COURSE_CODE
               for c in courses.values())
    enrolled = {(e["user_id"], e["offering_id"]) for e in w.rows["enrollments"]}
    assert (p.NOSCHOOL_UPLOADER, p.NOSCHOOL_OFFERING_A) in enrolled
    assert (p.NOSCHOOL_READER, p.NOSCHOOL_OFFERING_B) in enrolled
    assert (p.NOSCHOOL_READER, p.NOSCHOOL_OFFERING_A) not in enrolled
    assert (p.DELETED, p.VICTIM_OFFERING_ID) in enrolled


def test_the_victims_display_name_still_starts_with_its_seeded_name(seeded):
    w, _, _ = seeded
    (profile,) = [r for r in w.rows["user_profiles"] if r["user_id"] == p.VICTIM]
    name = decrypt_if_present(profile["name"], bind=bind("user_profiles", "name", p.VICTIM))
    assert name.startswith("Rich Active ") and canary.BY_KEY["profile-name"].token in name
