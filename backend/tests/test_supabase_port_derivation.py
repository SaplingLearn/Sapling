"""The local Supabase ports are DERIVED from supabase/config.toml (#594).

They used to be literals in five places as well — scripts/lib/e2e-slot.sh,
scripts/local-up.sh, scripts/local-db-reset.sh, scripts/lib/local-common.sh and
the Makefile — matching config.toml only by coincidence. Renumbering the band
(the documented no-admin workaround on a Windows box whose ephemeral range
swallows TCP 54288-54788) left them pointing at the old ports, which is a
connection refused or, worse, a connection to the WRONG database.

These tests read files and run `scripts/lib/supabase-ports.sh`. No stack, no
network: the point is that the helper agrees with an INDEPENDENT parse of
config.toml (tomllib), and that the slot arithmetic follows a config whose
ports have been moved.
"""
import re
import shutil
import subprocess
import tomllib
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parents[2]
CONFIG = REPO / "supabase" / "config.toml"
HELPER = REPO / "scripts" / "lib" / "supabase-ports.sh"

pytestmark = pytest.mark.skipif(shutil.which("bash") is None, reason="needs bash")


def _config_ports(path: Path = CONFIG) -> dict:
    return tomllib.loads(path.read_text(encoding="utf-8"))


def _helper(*args, config: Path | None = None):
    env = {"PATH": "/usr/bin:/bin:/usr/local/bin"}
    if config is not None:
        env["SUPABASE_CONFIG_TOML"] = str(config)
    return subprocess.run(
        ["bash", str(HELPER), *args],
        capture_output=True, text=True, cwd=REPO, env=env,
    )


class TestLookup:
    @pytest.mark.parametrize("section", ["api", "db", "studio", "analytics"])
    def test_the_helper_agrees_with_an_independent_toml_parse(self, section):
        expected = _config_ports()[section]["port"]

        result = _helper(section)

        assert result.returncode == 0, result.stderr
        assert int(result.stdout.strip()) == expected

    def test_a_named_key_other_than_port(self):
        result = _helper("db", "shadow_port")

        assert int(result.stdout.strip()) == _config_ports()["db"]["shadow_port"]

    def test_a_section_is_matched_exactly_not_by_prefix(self):
        """[db] must never answer with [db.pooler]'s port."""
        ports = _config_ports()

        assert int(_helper("db").stdout) == ports["db"]["port"]
        assert int(_helper("db.pooler").stdout) == ports["db"]["pooler"]["port"]
        assert ports["db"]["port"] != ports["db"]["pooler"]["port"]


class TestFailsLoudly:
    """A guess that is usually right is exactly what this replaces, so every
    lookup that cannot be answered says so and exits non-zero."""

    @pytest.mark.parametrize("args, says", [
        (("nope",), "no `port` key under [nope]"),
        (("db", "no_such_port"), "no `no_such_port` key under [db]"),
        ((), "a section is required"),
    ])
    def test_an_unanswerable_lookup_is_not_a_default(self, args, says):
        result = _helper(*args)

        assert result.returncode != 0
        assert says in result.stderr
        assert result.stdout.strip() == ""

    def test_a_missing_config_is_reported(self, tmp_path):
        result = _helper("db", config=tmp_path / "absent.toml")

        assert result.returncode != 0
        assert "not found or unreadable" in result.stderr

    def test_a_value_that_is_not_a_bare_integer_is_reported(self, tmp_path):
        config = tmp_path / "config.toml"
        config.write_text('[db]\nport = "54322"\n')

        result = _helper("db", config=config)

        assert result.returncode != 0
        assert "not a bare integer" in result.stderr


class TestSlotArithmetic:
    """slot N = config.toml's band + 100·N (+ E2E_SUPABASE_PORT_SHIFT)."""

    def _resolve(self, slot: str, config: Path, **extra) -> dict:
        script = (
            f'source "{REPO}/scripts/lib/e2e-slot.sh"\n'
            f'resolve_e2e_slot "{REPO}" >/dev/null || exit 1\n'
            'echo "$SUPABASE_API_PORT $SUPABASE_DB_PORT $LOCAL_DB_URL"\n'
        )
        env = {
            "PATH": "/usr/bin:/bin:/usr/local/bin",
            "SUPABASE_CONFIG_TOML": str(config),
            "E2E_SLOT": slot,
            **extra,
        }
        result = subprocess.run(
            ["bash", "-c", script], capture_output=True, text=True, cwd=REPO, env=env,
        )
        assert result.returncode == 0, result.stderr
        api, db, url = result.stdout.split()
        return {"api": int(api), "db": int(db), "url": url}

    def _shifted_config(self, tmp_path: Path, by: int) -> Path:
        """config.toml with every bare `port`/`shadow_port` moved by `by`."""
        text = re.sub(
            r"(?m)^((?:shadow_)?port\s*=\s*)(\d+)$",
            lambda m: f"{m.group(1)}{int(m.group(2)) + by}",
            CONFIG.read_text(encoding="utf-8"),
        )
        out = tmp_path / "config.toml"
        out.write_text(text)
        assert _config_ports(out)["db"]["port"] == _config_ports()["db"]["port"] + by
        return out

    def test_a_slot_follows_the_configs_band(self, tmp_path):
        """The regression this guards: a renumbered config.toml used to leave
        the slot's shell variables on the old 54321/54322."""
        moved = self._shifted_config(tmp_path, 1000)
        base = _config_ports(moved)

        ports = self._resolve("2", moved)

        assert ports["api"] == base["api"]["port"] + 200
        assert ports["db"] == base["db"]["port"] + 200
        assert ports["url"] == f"postgresql://postgres:postgres@127.0.0.1:{ports['db']}/postgres"

    def test_the_unshifted_band_is_the_configs_own(self, tmp_path):
        base = _config_ports()

        ports = self._resolve("1", CONFIG)

        assert (ports["api"], ports["db"]) == (base["api"]["port"] + 100,
                                               base["db"]["port"] + 100)

    def test_the_machine_wide_shift_still_applies_on_top(self, tmp_path):
        base = _config_ports()

        ports = self._resolve("1", CONFIG, E2E_SUPABASE_PORT_SHIFT="1000")

        assert ports["db"] == base["db"]["port"] + 1100

    def test_slot_0_is_refused_even_under_ci(self):
        """Slot 0 (the classic :3000/:5000/:54321 stack) belongs to the human
        dev app; since the GitHub E2E lane went (5616c4d95) nothing may boot
        there, CI included."""
        script = (
            f'source "{REPO}/scripts/lib/e2e-slot.sh"\n'
            f'resolve_e2e_slot "{REPO}" && echo "RESOLVED"\n'
        )
        result = subprocess.run(
            ["bash", "-c", script], capture_output=True, text=True, cwd=REPO,
            env={"PATH": "/usr/bin:/bin:/usr/local/bin", "E2E_SLOT": "0", "CI": "true"},
        )

        assert "RESOLVED" not in result.stdout
        assert "E2E_SLOT=0" in result.stdout


class TestDriftGuard:
    def test_a_derived_port_that_disagrees_with_the_config_refuses_to_boot(self, tmp_path):
        """`supabase_assert_port` is what makes the derivation honest: a port
        that was computed rather than read is still checked against the config
        the stack boots from. The generated config goes to a temporary
        workdir, never the checkout's .e2e/ (a live slot may own it)."""
        script = (
            f'source "{REPO}/scripts/lib/e2e-slot.sh"\n'
            f'E2E_SLOT=1 resolve_e2e_slot "{REPO}" >/dev/null || exit 1\n'
            f'SUPABASE_WORKDIR="{tmp_path}"\n'
            'SUPABASE_DB_PORT=54999\n'
            f'write_e2e_slot_supabase_config "{REPO}" && echo "NO GUARD"\n'
        )
        result = subprocess.run(
            ["bash", "-c", script], capture_output=True, text=True, cwd=REPO,
            env={"PATH": "/usr/bin:/bin:/usr/local/bin"},
        )

        assert "NO GUARD" not in result.stdout
        assert "Supabase port drift" in result.stderr


class TestNoLiteralsLeft:
    """The de-duplication itself, ratcheted: the shell/Makefile layer reads the
    ports and does not restate them.

    Prose may still cite a number — comments, and the `echo`/`printf` lines
    that explain to a human which stack owns :54321. Those cannot send anyone
    to the wrong database; an assignment, a URL or a `--port` can.
    """

    OWNED = [
        "scripts/lib/e2e-slot.sh",
        "scripts/lib/local-common.sh",
        "scripts/local-up.sh",
        "scripts/local-db-reset.sh",
        "scripts/e2e-up.sh",
        "scripts/e2e-down.sh",
        "scripts/e2e-cycle.sh",
        "Makefile",
    ]

    @pytest.mark.parametrize("name", OWNED)
    def test_no_executable_line_hardcodes_a_supabase_port(self, name):
        offenders = []
        for number, line in enumerate((REPO / name).read_text(encoding="utf-8").splitlines(), 1):
            code = line.split("#", 1)[0]
            if re.match(r"\s*(echo|printf)\b", code):
                continue
            if re.search(r"\b5432[0-9]\b", code):
                offenders.append(f"{name}:{number}: {line.strip()}")

        assert not offenders, (
            "read the port from supabase/config.toml via scripts/lib/supabase-ports.sh "
            "instead:\n" + "\n".join(offenders)
        )
