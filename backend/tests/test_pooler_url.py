"""Tests for scripts.pooler_url — the pure URI-assembly logic (#508).

The password round trip is the one that matters. `urlparse()` returns the
password STILL percent-encoded, so re-quoting it double-escapes, and the
resulting URI authenticates as the literal escape text rather than the real
password. Supabase generates passwords containing reserved characters, so this
is reached in practice, and it surfaces as "password authentication failed" —
indistinguishable from simply having the wrong secret, which is what makes it
expensive to diagnose.
"""
from urllib.parse import urlparse


def _env(tmp_path, db_url: str):
    p = tmp_path / ".env.test"
    p.write_text(f"SUPABASE_URL=https://ref.supabase.co\nSUPABASE_DB_URL={db_url}\n")
    return str(p)


class TestPasswordEncoding:
    def test_a_password_with_reserved_characters_survives_the_round_trip(self, tmp_path):
        """`p@ss/word` is stored percent-encoded and must come back out the same.

        Before the fix this emitted `p%2540ss%252Fword` — the escapes escaped.
        """
        from scripts.pooler_url import build

        env = _env(tmp_path, "postgresql://postgres:p%40ss%2Fword@db.abcd.supabase.co:5432/postgres")
        uri = build(env, "aws-1-us-west-2")

        assert "p%40ss%2Fword" in uri
        assert "%25" not in uri, "password was double-encoded"
        assert urlparse(uri).password == "p%40ss%2Fword"

    def test_a_plain_password_is_unchanged(self, tmp_path):
        from scripts.pooler_url import build

        env = _env(tmp_path, "postgresql://postgres:simplepw@db.abcd.supabase.co:5432/postgres")

        assert "simplepw" in build(env, "aws-1-us-west-2")


class TestUriShape:
    def test_the_username_carries_the_project_ref(self, tmp_path):
        """The pooler rejects a bare `postgres` user — this is the detail most
        easily missed when assembling the URI by hand."""
        from scripts.pooler_url import build

        env = _env(tmp_path, "postgresql://postgres:pw@db.abcd.supabase.co:5432/postgres")

        assert build(env, "aws-1-us-west-2").startswith("postgresql://postgres.abcd:")

    def test_session_mode_port(self, tmp_path):
        """5432, never 6543 — transaction mode drops the session-level
        behaviour psycopg and DDL rely on."""
        from scripts.pooler_url import build

        env = _env(tmp_path, "postgresql://postgres:pw@db.abcd.supabase.co:5432/postgres")
        uri = build(env, "aws-1-us-west-2")

        assert ":5432/postgres" in uri
        assert "6543" not in uri


class TestPoolerHost:
    def test_an_explicit_cluster_prefix_is_preserved(self):
        """The cluster number is not derivable from the region, so an explicit
        prefix must survive untouched."""
        from scripts.pooler_url import pooler_host

        assert pooler_host("aws-1-us-west-2") == "aws-1-us-west-2.pooler.supabase.com"

    def test_a_bare_region_assumes_cluster_zero(self):
        """Documented as a guess, not a derivation — kept so a bare region is
        still usable, but it is why the dashboard is the real source."""
        from scripts.pooler_url import pooler_host

        assert pooler_host("us-west-2") == "aws-0-us-west-2.pooler.supabase.com"

    def test_a_full_host_passes_through(self):
        from scripts.pooler_url import pooler_host

        host = "aws-1-us-west-2.pooler.supabase.com"
        assert pooler_host(host) == host


class TestMask:
    def test_mask_hides_the_password(self):
        """The default output is meant to be safe to paste into a chat or an
        issue, so the masking has to actually hold."""
        from scripts.pooler_url import mask

        masked = mask("postgresql://postgres.abcd:sup3rs3cret@aws-1-us-west-2.pooler.supabase.com:5432/postgres")

        assert "sup3rs3cret" not in masked
        assert "postgres.abcd" in masked


class TestAlreadyPooledUrl:
    """#660: `.env.production` stores a POOLER URI, not the direct host.

    The old builder took the ref off the host, so `aws-0-us-west-2.pooler…`
    became user `postgres.aws-0-us-west-2` and the connection died with
    "Tenant or user not found" — the very message the module documents as
    meaning "wrong prefix", while the prefix was right.
    """

    POOLED = ("postgresql://postgres.prodref:pw"
              "@aws-0-us-west-2.pooler.supabase.com:5432/postgres")

    def test_a_session_mode_pooler_uri_comes_back_unchanged(self, tmp_path):
        from scripts.pooler_url import build

        assert build(_env(tmp_path, self.POOLED)) == self.POOLED

    def test_the_ref_comes_from_the_username_not_the_cluster_host(self, tmp_path):
        from scripts.pooler_url import build

        uri = build(_env(tmp_path, self.POOLED))

        assert urlparse(uri).username == "postgres.prodref"
        assert "postgres.aws-0-us-west-2" not in uri

    def test_a_matching_prefix_argument_is_accepted(self, tmp_path):
        """The two-argument call site (db.migrate's documented invocation)
        keeps working when the argument agrees with the stored host."""
        from scripts.pooler_url import build

        assert build(_env(tmp_path, self.POOLED), "aws-0-us-west-2") == self.POOLED

    def test_a_conflicting_prefix_argument_is_an_error(self, tmp_path):
        """Silently preferring either side would emit a URI for a cluster the
        project is not on, which fails as tenant-not-found all over again."""
        import pytest

        from scripts.pooler_url import build

        with pytest.raises(SystemExit, match="already a pooler URL"):
            build(_env(tmp_path, self.POOLED), "aws-1-us-west-2")

    def test_transaction_mode_port_is_corrected_loudly(self, tmp_path, capsys):
        """6543 is transaction mode: it connects and then breaks DDL, so it
        must never be passed through silently."""
        from scripts.pooler_url import build

        uri = build(_env(tmp_path, self.POOLED.replace(":5432/", ":6543/")))

        assert uri.endswith(":5432/postgres")
        assert "6543" not in uri
        assert "transaction mode" in capsys.readouterr().err

    def test_a_pooler_url_without_the_ref_in_the_user_is_refused(self, tmp_path):
        """A bare `postgres` user on a pooler host carries no ref anywhere —
        there is nothing to derive, so say so instead of guessing the cluster."""
        import pytest

        from scripts.pooler_url import build

        env = _env(tmp_path, "postgresql://postgres:pw@aws-0-us-west-2.pooler.supabase.com:5432/postgres")
        with pytest.raises(SystemExit, match="postgres.<ref>"):
            build(env)

    def test_the_password_round_trip_still_applies(self, tmp_path):
        from scripts.pooler_url import build

        env = _env(tmp_path, "postgresql://postgres.prodref:p%40ss"
                             "@aws-0-us-west-2.pooler.supabase.com:5432/postgres")
        uri = build(env)

        assert urlparse(uri).password == "p%40ss"
        assert "%25" not in uri


class TestDirectUrl:
    """The staging shape: the builder is what makes the IPv6-only host reachable."""

    def test_a_direct_url_without_a_prefix_is_refused(self, tmp_path):
        import pytest

        from scripts.pooler_url import build

        env = _env(tmp_path, "postgresql://postgres:pw@db.abcd.supabase.co:5432/postgres")
        with pytest.raises(SystemExit, match="prefix is required"):
            build(env)

    def test_an_unrecognised_host_is_refused_rather_than_guessed(self, tmp_path):
        """The old code's `host.split('.')[0]` fallback turned any host into a
        plausible-looking ref. Nothing guesses now."""
        import pytest

        from scripts.pooler_url import build

        env = _env(tmp_path, "postgresql://postgres:pw@my-postgres.example.com:5432/postgres")
        with pytest.raises(SystemExit, match="cannot find the project ref"):
            build(env, "aws-1-us-west-2")
