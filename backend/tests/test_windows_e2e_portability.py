"""The E2E lane's Windows + Git Bash portability seams (#532).

Git Bash is missing tools the lane took for granted, and nothing here can be
run on Windows from CI — so what CAN be checked on Linux is checked here:

* the `flock`-less lock fallback (scripts/lib/locks.sh) is exercised for real,
  by forcing `E2E_LOCK_IMPL=mkdir` on a machine that has flock. Both
  implementations are held to the SAME contract, so the fallback cannot drift
  into a lock that does not lock (blocker 6 was exactly that: `flock -n` is
  exit 127 on Git Bash, which every call site read as "the lock is free");
* the shims in scripts/lib/local-common.sh take their Windows branch when
  `cygpath` is on PATH (a stub here) and are no-ops without it (blockers 2, 3).
  The package.json scripts' own cmd.exe safety is held by
  frontend/scripts/with_env.test.ts;
* teardown (scripts/e2e-down.sh) stops a server recorded by its Windows pid,
  with `taskkill` and `netstat` stubbed (blocker 5);
* ratchets: no lane script calls `flock` outside locks.sh, and nothing on the
  lane hardcodes the POSIX-only `venv/bin/python` again.

What these tests do NOT cover, because only a Windows box can: whether npm
actually accepts the script-shell we hand it, whether `taskkill /T` reaches
next-server, and whether `supabase db reset` fails there at all.
"""
import re
import shutil
import subprocess
import textwrap
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parents[2]
LOCKS = REPO / "scripts" / "lib" / "locks.sh"
COMMON = REPO / "scripts" / "lib" / "local-common.sh"

BASH = shutil.which("bash") or "bash"

pytestmark = pytest.mark.skipif(shutil.which("bash") is None, reason="needs bash")

IMPLS = ["mkdir"] + (["flock"] if shutil.which("flock") else [])


def _bash(snippet: str, env: dict | None = None, path: str | None = None):
    """Run a bash snippet with a deliberately minimal environment. bash is
    spawned by absolute path, so $PATH can be emptied to simulate a shell
    missing a tool."""
    full = {"PATH": path or "/usr/bin:/bin:/usr/local/bin", **(env or {})}
    return subprocess.run(
        [BASH, "-c", textwrap.dedent(snippet)],
        capture_output=True, text=True, cwd=REPO, env=full,
    )


class TestLockContract:
    """Both implementations, one contract.

    $LOCKS_PATH, $LOCK and $E2E_LOCK_IMPL are in the environment, so the child
    shells each snippet starts inherit them and expand them themselves — the
    single-quoted `bash -c '…'` bodies below are deliberately NOT expanded by
    the parent.
    """

    def _run(self, impl: str, body: str, lock: Path):
        return _bash(
            f'source "{LOCKS}"\n' + textwrap.dedent(body),
            env={"E2E_LOCK_IMPL": impl, "LOCK": str(lock), "LOCKS_PATH": str(LOCKS)},
        )

    @pytest.mark.parametrize("impl", IMPLS)
    def test_an_unheld_lock_is_free_and_can_be_taken(self, impl, tmp_path):
        lock = tmp_path / "slot.lock"

        result = self._run(impl, '''
            e2e_lock_free "$LOCK" || { echo "NOT FREE"; exit 1; }
            exec 9>"$LOCK"
            e2e_lock_take 9 "$LOCK" || { echo "NOT TAKEN"; exit 1; }
            echo OK
        ''', lock)

        assert result.returncode == 0, result.stderr
        assert "OK" in result.stdout

    @pytest.mark.parametrize("impl", IMPLS)
    def test_a_second_process_can_neither_take_it_nor_see_it_free(self, impl, tmp_path):
        """The regression: on Git Bash `flock -n` exited 127, so a second
        cycle read "command not found" as "nobody holds this slot"."""
        lock = tmp_path / "slot.lock"

        result = self._run(impl, '''
            exec 9>"$LOCK"
            e2e_lock_take 9 "$LOCK" || exit 1
            # A separate process, as a competing cycle would be.
            bash -c '
              source "$LOCKS_PATH"
              exec 8>"$LOCK"
              if e2e_lock_take 8 "$LOCK"; then echo "TOOK IT TWICE"; exit 0; fi
              e2e_lock_free "$LOCK" && { echo "REPORTED FREE"; exit 0; }
              echo CONTENDED
            ' 9>&-
        ''', lock).stdout
        assert "CONTENDED" in result, result

    @pytest.mark.parametrize("impl", IMPLS)
    def test_dropping_it_hands_it_to_the_next_taker(self, impl, tmp_path):
        lock = tmp_path / "slot.lock"

        result = self._run(impl, '''
            exec 9>"$LOCK"
            e2e_lock_take 9 "$LOCK" || exit 1
            e2e_lock_drop 9 "$LOCK"
            e2e_lock_free "$LOCK" || { echo "STILL HELD"; exit 1; }
            bash -c '
              source "$LOCKS_PATH"
              exec 8>"$LOCK"
              e2e_lock_take 8 "$LOCK" && echo RETAKEN
            ' 9>&-
        ''', lock).stdout
        assert "RETAKEN" in result

    @pytest.mark.parametrize("impl", IMPLS)
    def test_a_holder_that_dies_without_releasing_frees_the_lock(self, impl, tmp_path):
        """flock gets this from the kernel — the lock lives on an open file
        description. The mkdir fallback has to detect the dead pid itself, and
        scripts/e2e-cycle.sh depends on it: a hold killed outright (SIGKILL,
        OOM) must free its slot for the next cycle."""
        lock = tmp_path / "slot.lock"

        result = self._run(impl, '''
            # A holder that is SIGKILLed, so no trap and no release can run.
            bash -c '
              source "$LOCKS_PATH"
              exec 9>"$LOCK"
              e2e_lock_take 9 "$LOCK" || exit 1
              kill -KILL $$
            ' 9>&-
            e2e_lock_free "$LOCK" || { echo "STILL HELD BY A DEAD PID"; exit 1; }
            exec 9>"$LOCK"
            e2e_lock_take 9 "$LOCK" && echo STOLEN
        ''', lock).stdout
        assert "STOLEN" in result

    @pytest.mark.parametrize("impl", IMPLS)
    def test_a_lock_survives_a_child_that_exits(self, impl, tmp_path):
        """Children must not release the lock their parent holds — the lane
        runs e2e-up.sh, Playwright and the oracles as children of the cycle
        that owns the slot."""
        lock = tmp_path / "slot.lock"

        result = self._run(impl, '''
            exec 9>"$LOCK"
            e2e_lock_take 9 "$LOCK" || exit 1
            # A child that tries to give the lock back. It must not succeed:
            # the mkdir fallback refuses to release a lock it does not own.
            bash -c '
              source "$LOCKS_PATH"
              e2e_lock_drop 8 "$LOCK" || true
            ' 9>&-
            e2e_lock_free "$LOCK" && { echo "A CHILD RELEASED IT"; exit 1; }
            echo HELD
        ''', lock).stdout
        assert "HELD" in result

    def test_the_fallback_is_chosen_exactly_when_flock_is_missing(self, tmp_path):
        with_flock = _bash(f'source "{LOCKS}"; echo "$E2E_LOCK_IMPL"')
        empty = tmp_path / "nothing"
        empty.mkdir()
        without = _bash(f'source "{LOCKS}"; echo "$E2E_LOCK_IMPL"', path=str(empty))

        if shutil.which("flock"):
            assert with_flock.stdout.strip() == "flock"
        assert without.stdout.strip() == "mkdir"


class TestGitBashShims:
    """The two shims in local-common.sh, with `cygpath` stubbed."""

    def _stub_cygpath(self, tmp_path: Path) -> str:
        """A cygpath that answers like Git Bash's for `-m`."""
        bindir = tmp_path / "bin"
        bindir.mkdir()
        (bindir / "cygpath").write_text(
            '#!/bin/sh\n'
            '# -m: a Windows path with forward slashes.\n'
            'printf "C:/git-bash%s\\n" "$2"\n'
        )
        (bindir / "cygpath").chmod(0o755)
        return f"{bindir}:/usr/bin:/bin"

    def _source(self, snippet: str, path: str | None = None, env: dict | None = None,
                repo_root: Path | None = None):
        return _bash(
            f'REPO_ROOT="{repo_root or REPO}"\nsource "{COMMON}"\n' + snippet,
            env=env, path=path,
        )

    def test_native_path_is_a_no_op_without_cygpath(self):
        result = self._source('native_path /home/me/backend/venv/bin/python')

        assert result.stdout.strip() == "/home/me/backend/venv/bin/python"

    def test_native_path_translates_an_msys_path_where_cygpath_exists(self, tmp_path):
        """node and npm are native Windows programs: handed /c/… they fail
        with a bare ENOENT, which is what blocker 3 looked like."""
        result = self._source('native_path /c/dev/sapling/backend/venv/Scripts/python.exe',
                              path=self._stub_cygpath(tmp_path))

        assert result.stdout.strip() == "C:/git-bash/c/dev/sapling/backend/venv/Scripts/python.exe"

    def test_the_npm_script_shell_is_left_alone_off_windows(self):
        result = self._source('set_npm_script_shell; echo "[${npm_config_script_shell:-unset}]"')

        assert "[unset]" in result.stdout

    def test_the_npm_script_shell_points_at_bash_on_git_bash(self, tmp_path):
        """npm would otherwise run package.json's scripts through cmd.exe
        (blocker 2)."""
        result = self._source('set_npm_script_shell; echo "[$npm_config_script_shell]"',
                              path=self._stub_cygpath(tmp_path))

        assert re.search(r"\[C:/git-bash\S*bash(\.exe)?\]", result.stdout), result.stdout

    def test_an_explicit_npm_script_shell_always_wins(self, tmp_path):
        result = self._source('set_npm_script_shell; echo "[$npm_config_script_shell]"',
                              path=self._stub_cygpath(tmp_path),
                              env={"npm_config_script_shell": "/bin/dash"})

        assert "[/bin/dash]" in result.stdout

    def test_the_seed_interpreter_follows_venv_py_in_native_form(self, tmp_path):
        result = self._source('export_e2e_seed_python; echo "[$E2E_SEED_PYTHON]"',
                              path=self._stub_cygpath(tmp_path),
                              env={"VENV_PY": "/c/dev/sapling/backend/venv/Scripts/python.exe"})

        assert "[C:/git-bash/c/dev/sapling/backend/venv/Scripts/python.exe]" in result.stdout

    def test_an_explicit_seed_interpreter_always_wins(self):
        result = self._source('export_e2e_seed_python; echo "[$E2E_SEED_PYTHON]"',
                              env={"VENV_PY": "/repo/backend/venv/bin/python",
                                   "E2E_SEED_PYTHON": "/usr/bin/python3"})

        assert "[/usr/bin/python3]" in result.stdout

    def test_no_venv_means_no_knob_rather_than_an_empty_one(self, tmp_path):
        """An empty E2E_SEED_PYTHON would make the harness spawn "" and the
        oracles run nothing; e2e-up.sh reports the missing venv instead."""
        result = self._source('export_e2e_seed_python; echo "[${E2E_SEED_PYTHON:-unset}]"',
                              repo_root=tmp_path)

        assert "[unset]" in result.stdout


class TestTeardown:
    """scripts/e2e-down.sh, as Git Bash would run it: no process group to
    signal, and a frontend.pid that holds a WINDOWS pid (the port's owner),
    which bash's own `kill` cannot see."""

    # Past Linux's pid ceiling (2^22), so `kill -0` fails here as it does there.
    WINPID = "99999999"

    def _down(self, tmp_path: Path, listening: str):
        bindir, state = tmp_path / "bin", tmp_path / "state"
        bindir.mkdir()
        state.mkdir()
        (state / "frontend.pid").write_text(self.WINPID + "\n")
        # Native Windows programs end their lines in CRLF.
        (bindir / "netstat").write_text(
            "#!/bin/sh\n"
            f"printf '  TCP    0.0.0.0:3102    0.0.0.0:0    LISTENING    {listening}\\r\\n'\n"
        )
        (bindir / "taskkill").write_text(f'#!/bin/sh\necho "$*" >>"{tmp_path}/killed"\n')
        for stub in bindir.iterdir():
            stub.chmod(0o755)
        result = _bash(
            "scripts/e2e-down.sh --apps-only",
            path=f"{bindir}:/usr/bin:/bin",
            env={"E2E_SLOT_LOCKED": "1", "E2E_SLOT": "2", "E2E_STATE_DIR": str(state),
                 "E2E_LOCK_DIR": str(tmp_path)},
        )
        assert result.returncode == 0, result.stderr
        assert not (state / "frontend.pid").exists()
        killed = tmp_path / "killed"
        return killed.read_text() if killed.exists() else ""

    def test_a_server_recorded_by_its_windows_pid_is_stopped(self, tmp_path):
        assert f"//PID {self.WINPID}\n" in self._down(tmp_path, listening=self.WINPID)

    def test_a_stale_pid_that_no_longer_owns_the_port_is_left_alone(self, tmp_path):
        assert self._down(tmp_path, listening="4242") == ""


# The scripts the local E2E lane is made of.
LANE = [
    "scripts/e2e-cycle.sh",
    "scripts/e2e-shards.sh",
    "scripts/e2e-up.sh",
    "scripts/e2e-down.sh",
    "scripts/lib/e2e-slot.sh",
    "scripts/lib/local-common.sh",
    "scripts/lib/locks.sh",
]
# local-common.sh IS the interpreter resolver: it names both venv layouts by
# definition. locks.sh names no interpreter at all.
RESOLVERS = {"scripts/lib/local-common.sh"}
NO_FLOCK = [n for n in LANE if n != "scripts/lib/locks.sh"]
VENV_LAYOUT = [n for n in LANE if n not in RESOLVERS] + [
    "frontend/e2e/support/db.ts",
    "frontend/e2e/support/decrypt.ts",
]


class TestRatchets:

    def _code_lines(self, name: str):
        for number, line in enumerate(
            (REPO / name).read_text(encoding="utf-8").splitlines(), 1
        ):
            code = line.split("#", 1)[0]
            if re.match(r"\s*(echo|printf)\b", code.strip()):
                continue
            yield number, line, code

    @pytest.mark.parametrize("name", NO_FLOCK)
    def test_no_lane_script_calls_flock_directly(self, name):
        """scripts/lib/locks.sh is the one place either lock is taken, so the
        `flock`-less fallback cannot be bypassed by a new call site."""
        offenders = [
            f"{name}:{number}: {line.strip()}"
            for number, line, code in self._code_lines(name)
            if re.search(r"\bflock\b", code)
        ]

        assert not offenders, (
            "take locks through scripts/lib/locks.sh (e2e_lock_take / _drop / _free) — "
            "Git Bash has no flock:\n" + "\n".join(offenders)
        )

    @pytest.mark.parametrize("name", VENV_LAYOUT)
    def test_nothing_on_the_lane_assumes_the_posix_venv_layout(self, name):
        """A Windows venv's interpreter is venv/Scripts/python.exe. The lane
        resolves it once ($VENV_PY / venvPython) — a literal venv/bin/python
        is how blocker 3 killed all 42 specs.

        A `venv/bin/python` inside a `$E2E_SEED_PYTHON:-…` default is fine:
        that branch is only reached off Windows.
        """
        offenders = []
        for number, line, code in self._code_lines(name):
            if "venv/bin/python" not in code:
                continue
            if "E2E_SEED_PYTHON" in code or 'path.join(backendDir, "venv", "bin"' in code:
                continue
            offenders.append(f"{name}:{number}: {line.strip()}")

        assert not offenders, (
            "resolve the interpreter instead ($VENV_PY in scripts/lib/local-common.sh, "
            "venvPython() in the harness):\n" + "\n".join(offenders)
        )


def test_the_locks_helper_is_sourced_by_the_slot_library():
    """Everything that reaches a lock does so through scripts/lib/e2e-slot.sh,
    so sourcing locks.sh there is what makes the fallback universal."""
    assert "locks.sh" in (REPO / "scripts" / "lib" / "e2e-slot.sh").read_text()
