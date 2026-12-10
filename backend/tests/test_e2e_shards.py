"""`make e2e SHARDS=N` (scripts/e2e-shards.sh), without booting anything.

A sharded run is N ordinary cycles started by one script, and what that script
owns is exactly what cannot be seen from a passing suite: which process holds
which slot's lock, that an interrupt reaches every cycle's teardown, and that
one failed shard fails the run. A real run takes minutes and Docker, so these
tests run the REAL e2e-shards.sh and e2e-cycle.sh in a throwaway copy of the
repo's scripts, with the parts that need a stack replaced by stand-ins:

* scripts/e2e-up.sh / e2e-down.sh write the `booted` marker and one line each
  to an events file, where the real ones start and stop a stack;
* `npm`, `npx` and the venv's `python` record how they were called (and with
  which slot's environment) instead of building, testing and judging.

The slot locks live in a directory of the test's own (E2E_LOCK_DIR), so a run
here never meets a real cycle's. Both lock implementations are held to the
same behaviour, as in test_windows_e2e_portability.py.

The copy step itself (scripts/lib/e2e-relocate-build.mjs) is tested on a
hand-made build directory. Not covered here, because only a real run can:
that the copied build serves, and that N stacks fit on one machine.
"""
import json
import os
import shutil
import signal
import subprocess
import time
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parents[2]
RELOCATE = REPO / "scripts" / "lib" / "e2e-relocate-build.mjs"
SUMMARY = REPO / "scripts" / "lib" / "e2e-shard-summary.mjs"

NODE = shutil.which("node")
BASH = shutil.which("bash")

pytestmark = pytest.mark.skipif(
    BASH is None or NODE is None or shutil.which("setsid") is None,
    reason="needs bash, node and setsid",
)

IMPLS = ["mkdir"] + (["flock"] if shutil.which("flock") else [])

UP_STUB = """#!/usr/bin/env bash
# Stand-in for the real boot: mark the slot booted, then wait for the shared
# frontend build exactly as a shard's real e2e-up.sh does.
[ "${E2E_SLOT_LOCKED:-0}" = "1" ] || { echo "not inside a cycle"; exit 1; }
echo "$E2E_SLOT" >"$E2E_STATE_DIR/booted"
echo "up slot=$E2E_SLOT shard=$E2E_SHARD dir=$(basename "$E2E_STATE_DIR")" >>"$EVENTS"
for _ in $(seq 1 200); do
  [ -f "$E2E_SHARDS_DIR/build.status" ] && break
  sleep 0.05
done
[ "$(cat "$E2E_SHARDS_DIR/build.status" 2>/dev/null)" = "0" ] || exit 1
"""

DOWN_STUB = """#!/usr/bin/env bash
[ "${E2E_SLOT_LOCKED:-0}" = "1" ] || { echo "not inside a cycle"; exit 1; }
echo "down slot=$E2E_SLOT dir=$(basename "$E2E_STATE_DIR")" >>"$EVENTS"
rm -f "$E2E_STATE_DIR/booted"
"""

NPM_STUB = """#!/usr/bin/env bash
# `npm run build:test`, run from frontend/.
mkdir -p .next && echo build >.next/BUILD_ID
echo "build backend=$E2E_BACKEND_URL supabase=$NEXT_PUBLIC_SUPABASE_URL" >>"$EVENTS"
exit "${FAKE_BUILD_RC:-0}"
"""

NPX_STUB = """#!/usr/bin/env bash
# `npx playwright test …` and `npx playwright merge-reports …`.
case "$2" in
  test)
    shard="${E2E_SHARD%%/*}"
    source "$FAKE_REPO/scripts/lib/locks.sh"
    lock=free
    e2e_lock_free "$E2E_LOCK_DIR/sapling-e2e-slot-$E2E_SLOT.lock" || lock=held
    echo "playwright slot=$E2E_SLOT lock=$lock frontend=$E2E_FRONTEND_URL args=$*" >>"$EVENTS"
    mkdir -p "$PLAYWRIGHT_BLOB_OUTPUT_DIR"
    echo blob >"$PLAYWRIGHT_BLOB_OUTPUT_DIR/report-$shard.zip"
    [ -n "${FAKE_PLAYWRIGHT_SLEEP:-}" ] && sleep "$FAKE_PLAYWRIGHT_SLEEP"
    [ "$shard" = "${FAKE_FAILING_SHARD:-}" ] && exit 1
    exit 0
    ;;
  merge-reports)
    echo "merge blobs=$(ls "${@: -1}" | tr '\\n' ' ')" >>"$EVENTS"
    cp "$FAKE_REPORT" "$PLAYWRIGHT_JSON_OUTPUT_FILE"
    ;;
esac
"""

PYTHON_STUB = """#!/usr/bin/env bash
# `python -m e2e_oracles --log <the shard's backend log>`, run from backend/.
echo "oracles slot=$E2E_SLOT db=$SUPABASE_DB_URL log=$4" >>"$EVENTS"
exit "${FAKE_ORACLE_RC:-0}"
"""

REPORT = {
    "suites": [
        {
            "title": "e2e/quiz.spec.ts",
            "file": "e2e/quiz.spec.ts",
            "specs": [
                {"title": "generates", "file": "e2e/quiz.spec.ts", "line": 12,
                 "tests": [{"status": "expected"}]},
            ],
            "suites": [
                {
                    "title": "review",
                    "file": "e2e/quiz.spec.ts",
                    "specs": [
                        {"title": "shows the answer", "file": "e2e/quiz.spec.ts", "line": 40,
                         "tests": [{"status": "unexpected"}]},
                        {"title": "is skipped", "file": "e2e/quiz.spec.ts", "line": 55,
                         "tests": [{"status": "skipped"}]},
                    ],
                },
            ],
        },
    ],
}


def _executable(path: Path, body: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(body)
    path.chmod(0o755)


class FakeRepo:
    """A copy of the lane's scripts around stand-ins for the stack."""

    def __init__(self, root: Path, impl: str, slots: int = 3):
        self.root = root / "repo"
        self.events = root / "events.log"
        self.locks = root / "locks"
        self.impl = impl
        self.slots = slots
        (self.root / "scripts").mkdir(parents=True)
        for name in ("e2e-shards.sh", "e2e-cycle.sh"):
            shutil.copy(REPO / "scripts" / name, self.root / "scripts" / name)
        shutil.copytree(REPO / "scripts" / "lib", self.root / "scripts" / "lib")
        (self.root / "supabase").mkdir()
        shutil.copy(REPO / "supabase" / "config.toml", self.root / "supabase" / "config.toml")
        (self.root / "frontend" / "node_modules").mkdir(parents=True)
        _executable(self.root / "scripts" / "e2e-up.sh", UP_STUB)
        _executable(self.root / "scripts" / "e2e-down.sh", DOWN_STUB)
        _executable(self.root / "backend" / "venv" / "bin" / "python", PYTHON_STUB)
        # `ss` answers "nothing is listening": the slots' real ports may be in
        # use by a real run on this machine, and that is not what is under test.
        _executable(root / "bin" / "ss", "#!/usr/bin/env bash\nexit 0\n")
        _executable(root / "bin" / "npm", NPM_STUB)
        _executable(root / "bin" / "npx", NPX_STUB)
        self.report = root / "report.json"
        self.report.write_text(json.dumps(REPORT))
        self.bin = root / "bin"
        self.events.write_text("")

    def env(self, **extra: str) -> dict:
        return {
            "PATH": f"{self.bin}:{Path(NODE).parent}:/usr/bin:/bin:/usr/local/bin",
            "HOME": str(self.root),
            "E2E_LOCK_DIR": str(self.locks),
            "E2E_LOCK_IMPL": self.impl,
            "E2E_SLOTS_MAX": str(self.slots),
            "EVENTS": str(self.events),
            "FAKE_REPO": str(self.root),
            "FAKE_REPORT": str(self.report),
            **extra,
        }

    def run(self, *args: str, script: str = "e2e-shards.sh", **extra: str):
        return subprocess.run(
            [BASH, str(self.root / "scripts" / script), *args],
            capture_output=True, text=True, cwd=self.root, env=self.env(**extra), timeout=120,
        )

    def start(self, *args: str, **extra: str) -> subprocess.Popen:
        return subprocess.Popen(
            [BASH, str(self.root / "scripts" / "e2e-shards.sh"), *args],
            stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True,
            cwd=self.root, env=self.env(**extra), start_new_session=True,
        )

    def lines(self, prefix: str) -> list[str]:
        return [line for line in self.events.read_text().splitlines() if line.startswith(prefix)]

    def wait_for_lines(self, prefix: str, count: int, seconds: float = 30) -> None:
        deadline = time.monotonic() + seconds
        while len(self.lines(prefix)) < count:
            assert time.monotonic() < deadline, self.events.read_text()
            time.sleep(0.05)

    def lock_free(self, path: Path) -> bool:
        probe = f'source "{self.root}/scripts/lib/locks.sh"; e2e_lock_free "{path}"'
        return subprocess.run([BASH, "-c", probe], env=self.env()).returncode == 0

    def slot_lock(self, slot: int) -> Path:
        return self.locks / f"sapling-e2e-slot-{slot}.lock"

    def every_lock_is_free(self) -> bool:
        locks = [self.slot_lock(n) for n in range(1, self.slots + 1)]
        locks.append(self.root / ".e2e" / "cycle.lock")
        return all(self.lock_free(lock) for lock in locks)

    def hold(self, lock: Path) -> subprocess.Popen:
        """Another run holding a lock, until the returned process is killed."""
        lock.parent.mkdir(parents=True, exist_ok=True)
        body = (
            f'source "{self.root}/scripts/lib/locks.sh"; exec 9>"{lock}"; '
            f'e2e_lock_take 9 "{lock}" || exit 1; echo held; sleep 300'
        )
        holder = subprocess.Popen([BASH, "-c", body], stdout=subprocess.PIPE, text=True, env=self.env())
        assert holder.stdout.readline().strip() == "held"
        return holder


@pytest.fixture(params=IMPLS)
def repo(request, tmp_path):
    return FakeRepo(tmp_path, request.param)


class TestASharedRun:
    def test_every_shard_runs_its_share_in_a_slot_of_its_own(self, repo):
        result = repo.run("2")

        assert result.returncode == 0, result.stdout + result.stderr
        ups = sorted(repo.lines("up "))
        assert ups == ["up slot=1 shard=1/2 dir=shard-1", "up slot=2 shard=2/2 dir=shard-2"]
        tests = sorted(repo.lines("playwright "))
        assert "frontend=http://localhost:3101" in tests[0] and "--shard=1/2" in tests[0]
        assert "frontend=http://localhost:3102" in tests[1] and "--shard=2/2" in tests[1]
        # The oracles judge each slot's own database and read its own log.
        oracles = sorted(repo.lines("oracles "))
        assert ":54422/" in oracles[0] and oracles[0].endswith("shard-1/backend.log")
        assert ":54522/" in oracles[1] and oracles[1].endswith("shard-2/backend.log")
        assert sorted(repo.lines("down ")) == ["down slot=1 dir=shard-1", "down slot=2 dir=shard-2"]

    def test_the_frontend_is_built_once_with_origins_no_slot_uses(self, repo):
        repo.run("3")

        assert repo.lines("build ") == [
            "build backend=http://localhost:5199 supabase=http://127.0.0.1:64221",
        ]

    def test_a_cycle_holds_its_slot_while_its_tests_run_and_frees_it_after(self, repo):
        result = repo.run("2")

        assert result.returncode == 0, result.stdout + result.stderr
        assert all("lock=held" in line for line in repo.lines("playwright "))
        assert repo.every_lock_is_free()

    def test_the_shards_reports_are_merged_and_summarised(self, repo):
        result = repo.run("2")

        assert repo.lines("merge ") == ["merge blobs=report-1.zip report-2.zip "]
        assert "Playwright: 1 passed, 1 failed, 0 flaky, 1 skipped" in result.stdout
        assert "✗ e2e/quiz.spec.ts:40 › review › shows the answer" in result.stdout
        assert "Wall clock:" in result.stdout

    def test_playwright_arguments_reach_every_shard(self, repo):
        repo.run("2", "--", "e2e/quiz.spec.ts")

        assert all(line.endswith("e2e/quiz.spec.ts") for line in repo.lines("playwright "))
        assert len(repo.lines("playwright ")) == 2


class TestFailures:
    def test_one_failing_shard_fails_the_run_and_the_others_still_finish(self, repo):
        result = repo.run("2", FAKE_FAILING_SHARD="2")

        assert result.returncode == 1
        assert "shard 1/2  slot 1  passed" in result.stdout
        assert "shard 2/2  slot 2  FAILED — Playwright exit 1" in result.stdout
        assert len(repo.lines("oracles ")) == 2
        assert len(repo.lines("down ")) == 2

    def test_an_oracle_finding_fails_the_run(self, repo):
        result = repo.run("1", FAKE_ORACLE_RC="1")

        assert result.returncode == 1
        assert "FAILED — oracles exit 1" in result.stdout

    def test_a_failed_build_starts_no_tests_and_tears_every_slot_down(self, repo):
        result = repo.run("2", FAKE_BUILD_RC="1")

        assert result.returncode == 3
        assert "frontend build failed" in result.stdout
        assert repo.lines("playwright ") == []
        assert len(repo.lines("down ")) == 2
        assert repo.every_lock_is_free()


class TestSlots:
    def test_fewer_free_slots_means_fewer_shards_not_a_wait(self, repo):
        holder = repo.hold(repo.slot_lock(1))
        try:
            result = repo.run("3")
        finally:
            holder.kill()
            holder.wait()

        assert result.returncode == 0, result.stdout + result.stderr
        assert "only 2 of the 3 slots asked for are free" in result.stdout
        assert sorted(repo.lines("up ")) == [
            "up slot=2 shard=1/2 dir=shard-1",
            "up slot=3 shard=2/2 dir=shard-2",
        ]

    def test_more_shards_than_slots_is_refused(self, repo):
        result = repo.run("4")

        assert result.returncode == 2
        assert "SHARDS must be 1..3" in result.stdout
        assert repo.lines("up ") == []

    def test_one_run_per_checkout(self, repo):
        (repo.root / ".e2e").mkdir()
        holder = repo.hold(repo.root / ".e2e" / "cycle.lock")
        try:
            result = repo.run("2")
        finally:
            holder.kill()
            holder.wait()

        assert result.returncode == 3
        assert "already running in this checkout" in result.stdout
        assert repo.lines("up ") == []

    def test_a_cycle_refuses_an_inherited_lock_nobody_handed_it(self, repo):
        result = repo.run("--slot", "1", "--", "true", script="e2e-cycle.sh",
                          E2E_SLOT_LOCK_INHERITED="1")

        assert result.returncode == 2
        assert repo.lines("up ") == []


class TestInterruptAndRecovery:
    def test_an_interrupt_tears_every_slot_down_and_frees_every_lock(self, repo):
        run = repo.start("2", FAKE_PLAYWRIGHT_SLEEP="120")
        try:
            repo.wait_for_lines("playwright ", 2)
            started = time.monotonic()
            os.kill(run.pid, signal.SIGTERM)
            output, _ = run.communicate(timeout=60)
        finally:
            if run.poll() is None:
                os.killpg(run.pid, signal.SIGKILL)

        assert run.returncode == 130, output
        assert time.monotonic() - started < 30, "the shards were waited out, not stopped"
        assert sorted(repo.lines("down ")) == ["down slot=1 dir=shard-1", "down slot=2 dir=shard-2"]
        assert repo.every_lock_is_free()
        assert not list((repo.root / ".e2e" / "shards").glob("shard-*/booted"))

    def test_the_next_run_stops_a_stack_a_killed_run_left(self, repo):
        left = repo.root / ".e2e" / "shards" / "shard-1"
        left.mkdir(parents=True)
        (left / "booted").write_text("3\n")

        result = repo.run("1")

        assert result.returncode == 0, result.stdout + result.stderr
        assert repo.lines("down ")[0] == "down slot=3 dir=shard-1"
        assert "stopping the stack it left in slot 3" in result.stdout

    def test_make_e2e_down_stops_a_stack_a_killed_run_left(self, repo):
        left = repo.root / ".e2e" / "shards" / "shard-2"
        left.mkdir(parents=True)
        (left / "booted").write_text("2\n")

        result = repo.run("--stop", script="e2e-cycle.sh")

        assert result.returncode == 0, result.stdout + result.stderr
        assert repo.lines("down ") == ["down slot=2 dir=shard-2"]
        assert repo.every_lock_is_free()


def _relocate(*args: str):
    return subprocess.run([NODE, str(RELOCATE), *args], capture_output=True, text=True)


def _build(root: Path) -> Path:
    build = root / ".next"
    (build / "server").mkdir(parents=True)
    (build / "cache").mkdir()
    (build / "BUILD_ID").write_text("build")
    (build / "routes-manifest.json").write_text(
        '{"destination":"http://localhost:5199/api/:path*","csp":"ws://127.0.0.1:64221"}'
    )
    (build / "server" / "chunk.js").write_bytes(
        b'\x00\x01fetch("http://127.0.0.1:64221/rest")\xff'
    )
    (build / "cache" / "big").write_text("http://localhost:5199")
    return build


SWAPS = ("localhost:5199=localhost:5102", "127.0.0.1:64221=127.0.0.1:54521")


class TestRelocateBuild:
    def test_the_copy_names_the_slots_origins_and_the_build_keeps_its_own(self, tmp_path):
        build = _build(tmp_path)
        copy = tmp_path / ".next-e2e-2"

        result = _relocate(str(build), str(copy), *SWAPS)

        assert result.returncode == 0, result.stderr
        assert (copy / "routes-manifest.json").read_text() == (
            '{"destination":"http://localhost:5102/api/:path*","csp":"ws://127.0.0.1:54521"}'
        )
        # Bytes around a swapped origin are untouched: nothing was decoded.
        assert (copy / "server" / "chunk.js").read_bytes() == (
            b'\x00\x01fetch("http://127.0.0.1:54521/rest")\xff'
        )
        assert "5199" in (build / "routes-manifest.json").read_text()
        assert not (copy / "cache").exists()

    def test_an_earlier_copy_is_replaced_not_merged(self, tmp_path):
        build = _build(tmp_path)
        copy = tmp_path / ".next-e2e-2"
        (copy / "server").mkdir(parents=True)
        (copy / "server" / "stale.js").write_text("old")

        assert _relocate(str(build), str(copy), *SWAPS).returncode == 0
        assert not (copy / "server" / "stale.js").exists()

    def test_a_build_without_the_placeholder_is_refused(self, tmp_path):
        build = _build(tmp_path)
        (build / "routes-manifest.json").write_text('{"csp":"ws://127.0.0.1:64221"}')

        result = _relocate(str(build), str(tmp_path / ".next-e2e-1"), *SWAPS)

        assert result.returncode == 1
        assert "never mentions localhost:5199" in result.stderr

    def test_a_placeholder_in_a_spelling_it_cannot_swap_is_refused(self, tmp_path):
        build = _build(tmp_path)
        (build / "server" / "pattern.js").write_text(r"/^http:\/\/127\.0\.0\.1:64221/")

        result = _relocate(str(build), str(tmp_path / ".next-e2e-1"), *SWAPS)

        assert result.returncode == 1
        assert "server/pattern.js" in result.stderr

    def test_a_swap_that_would_move_bytes_is_refused(self, tmp_path):
        build = _build(tmp_path)

        result = _relocate(str(build), str(tmp_path / ".next-e2e-1"), "localhost:5199=localhost:51020")

        assert result.returncode == 1
        assert "differ in length" in result.stderr

    def test_it_only_ever_replaces_a_directory_named_as_a_copy(self, tmp_path):
        build = _build(tmp_path)
        precious = tmp_path / "src"
        precious.mkdir()
        (precious / "keep.ts").write_text("keep")

        result = _relocate(str(build), str(precious), *SWAPS)

        assert result.returncode == 1
        assert (precious / "keep.ts").read_text() == "keep"
