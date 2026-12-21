"""The E2E live view's server (scripts/e2e-live/server.mjs), without a stack.

The server only reads what a run writes, so a test writes those files by hand
— a cycle's run log, the reporter's events, a backend log with a traceback, a
failure screenshot — and reads the page's Server-Sent Events snapshot back.
What it pins: a failure arrives with where it happened and its screenshot, a
backend error is tagged with the test that was running, the last run's backend
log is not reported again, the run's end and exit code come through, and the
file endpoint serves a run's media and nothing else.
"""
import json
import shutil
import subprocess
import time
import urllib.parse
import urllib.request
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parents[2]
SERVER = REPO / "scripts" / "e2e-live" / "server.mjs"
NODE = shutil.which("node")

pytestmark = pytest.mark.skipif(NODE is None, reason="needs node")


def _snapshot(url: str) -> dict:
    with urllib.request.urlopen(f"{url}events", timeout=5) as response:
        for raw in response:
            line = raw.decode()
            if line.startswith("data: "):
                return json.loads(line[6:])
    raise AssertionError("no snapshot")


def _status(url: str) -> int:
    try:
        with urllib.request.urlopen(url, timeout=5) as response:
            return response.status
    except urllib.error.HTTPError as error:
        return error.code


def _until(predicate, timeout: float = 5.0):
    deadline = time.monotonic() + timeout
    while True:
        value = predicate()
        if value or time.monotonic() > deadline:
            return value
        time.sleep(0.2)


@pytest.fixture
def run(tmp_path):
    root = tmp_path / "checkout"
    state = root / ".e2e"
    live = state / "live"
    live.mkdir(parents=True)
    # The last cycle's backend log: never this run's errors.
    (state / "backend.log").write_text("2026-12-20 10:00:00,000 [ERROR] old: from the last run\n")
    watched = subprocess.Popen(["sleep", "120"])
    server = subprocess.Popen(
        [NODE, str(SERVER), "--mode", "single", "--dir", str(state), "--pid", str(watched.pid),
         "--root", str(root), "--pidfile", str(state / "live-server.pid")],
        stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True,
    )
    line = server.stdout.readline()
    assert line.startswith("URL "), line
    try:
        yield {"url": line.split()[1], "root": root, "state": state, "live": live,
               "watched": watched, "server": server}
    finally:
        server.terminate()
        watched.kill()
        server.wait(timeout=5)


def test_a_run_as_the_page_sees_it(run):
    state, live, url = run["state"], run["live"], run["url"]
    assert (state / "live-server.pid").read_text().strip() == str(run["server"].pid)

    shot = run["root"] / "frontend" / "test-results" / "quiz-answers" / "test-failed-1.png"
    shot.parent.mkdir(parents=True)
    shot.write_bytes(b"\x89PNG fake")
    (live / "run.log").write_text("▶ E2E cycle in slot 4 (http://localhost:3104)\n  [NOTICE] relation exists\n")
    events = [
        {"t": 1, "type": "begin", "total": 2},
        {"t": 2, "type": "testBegin", "id": "a", "title": "quiz › answers", "file": "e2e/quiz.spec.ts", "line": 12},
    ]
    (live / "events.jsonl").write_text("".join(json.dumps(e) + "\n" for e in events))
    _until(lambda: _snapshot(url)["units"]["1"]["current"])
    # e2e-up rewrites the backend log; then the backend fails mid-test.
    (state / "backend.log").write_text(
        "INFO:     127.0.0.1:1 - \"GET /api/x HTTP/1.1\" 200 OK\n"
        "2026-12-21 13:00:00,000 [ERROR] routes.quiz: generation failed\n"
        "Traceback (most recent call last):\n"
        "ValueError: boom\n"
        "2026-12-21 13:00:01,000 [INFO] other: fine\n"
    )
    end = {"t": 3, "type": "testEnd", "id": "a", "title": "quiz › answers", "file": "e2e/quiz.spec.ts", "line": 12,
           "status": "failed", "ok": False, "duration": 1200,
           "errors": [{"message": "Error: expected 3", "file": "e2e/quiz.spec.ts", "line": 20, "snippet": "> 20 | expect(x)"}],
           "attachments": [{"name": "screenshot", "path": str(shot), "contentType": "image/png"}]}
    with (live / "events.jsonl").open("a") as f:
        f.write(json.dumps(end) + "\n")

    snap = _until(lambda: (s := _snapshot(url))["failures"] and s["backend"] and s)
    unit = snap["units"]["1"]
    assert (unit["slot"], unit["done"], unit["failed"], unit["total"]) == (4, 1, 1, 2)
    [failure] = snap["failures"]
    assert (failure["file"], failure["line"], failure["errors"][0]["line"]) == ("e2e/quiz.spec.ts", 12, 20)
    [backend] = snap["backend"]
    assert backend["test"] == "e2e/quiz.spec.ts:12 › quiz › answers"
    assert backend["lines"] == [
        "2026-12-21 13:00:00,000 [ERROR] routes.quiz: generation failed",
        "Traceback (most recent call last):",
        "ValueError: boom",
    ]
    feed = [item["text"] for item in snap["feed"]]
    assert not any("NOTICE" in text or "old: from the last run" in text for text in feed)
    assert any(text.startswith("✘ e2e/quiz.spec.ts:12") for text in feed)

    assert _status(url.rstrip("/") + failure["screenshots"][0]["url"]) == 200
    for outside in (run["root"] / "backend" / ".env", state / "live" / "events.jsonl", Path("/etc/passwd")):
        outside.parent.mkdir(parents=True, exist_ok=True)
        outside.exists() or outside.write_text("secret")
        assert _status(f"{url}file?p={urllib.parse.quote(str(outside))}") == 404

    (live / "exit").write_text("1\n")
    run["watched"].kill()
    ended = _until(lambda: (s := _snapshot(url))["endedAt"] and s)
    assert ended["exit"] == 1
