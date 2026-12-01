"""#620 resolver: precedence, fail-closed, caching, rollout stability."""
from unittest.mock import MagicMock, patch

import httpx
import pytest

from services import feature_flags as ff

KEY = "hide_quiz"  # registry: ("off", "on"), client_visible


def _paged(rows):
    """select_with_count as `page_all` calls it: one page, then the end."""
    return lambda *a, **k: ((rows or []) if not k.get("offset") else [], len(rows or []))


def _tables(flags=None, targets=None, roles=None, fail=False):
    """table() factory: feature_flags / feature_flag_targets / user_roles."""
    def factory(name):
        m = MagicMock()
        if fail:
            m.select.side_effect = httpx.ConnectError("db down")
            m.select_with_count.side_effect = httpx.ConnectError("db down")
        elif name == "feature_flags":
            m.select_with_count.side_effect = _paged(flags)
        elif name == "feature_flag_targets":
            m.select_with_count.side_effect = _paged(targets)
        elif name == "user_roles":
            m.select.return_value = roles or []
        else:
            m.select.return_value = []
        return m
    return factory


def _row(default="off", pct=0, rv=None):
    return {"key": KEY, "default_variant": default, "rollout_percent": pct,
            "rollout_variant": rv, "updated_at": None, "updated_by": None}


def test_registry_variants_start_with_off():
    for fd in ff.REGISTRY.values():
        assert fd.variants[0] == "off"


def test_no_row_is_off_default():
    with patch("services.feature_flags.table", side_effect=_tables()):
        r = ff.explain(KEY, "u1")
    assert (r.variant, r.step) == ("off", "default")


def test_default_row():
    with patch("services.feature_flags.table", side_effect=_tables(flags=[_row("on")])):
        assert ff.flag_variant(KEY, "u1") == "on"
        assert ff.flag_on(KEY, "u1") is True


def test_user_rule_beats_role_rollout_default():
    targets = [
        {"flag_key": KEY, "target_type": "user", "target_id": "u1", "variant": "off"},
        {"flag_key": KEY, "target_type": "role", "target_id": "r1", "variant": "on"},
    ]
    roles = [{"role_id": "r1", "roles": {"display_priority": 100}}]
    with patch("services.feature_flags.table",
               side_effect=_tables(flags=[_row("on", 100, "on")], targets=targets, roles=roles)):
        r = ff.explain(KEY, "u1")
    assert (r.variant, r.step) == ("off", "user")


def test_role_priority_then_lowest_id():
    targets = [
        {"flag_key": KEY, "target_type": "role", "target_id": "r-low", "variant": "off"},
        {"flag_key": KEY, "target_type": "role", "target_id": "r-high", "variant": "on"},
    ]
    roles = [{"role_id": "r-low", "roles": {"display_priority": 10}},
             {"role_id": "r-high", "roles": {"display_priority": 80}}]
    with patch("services.feature_flags.table",
               side_effect=_tables(flags=[_row()], targets=targets, roles=roles)):
        assert ff.explain(KEY, "u1").variant == "on"
    ff.clear_feature_flags_cache()
    ff.clear_user_roles_cache()
    tie = [{"role_id": "b", "roles": {"display_priority": 50}},
           {"role_id": "a", "roles": {"display_priority": 50}}]
    t2 = [{"flag_key": KEY, "target_type": "role", "target_id": "a", "variant": "on"},
          {"flag_key": KEY, "target_type": "role", "target_id": "b", "variant": "off"}]
    with patch("services.feature_flags.table",
               side_effect=_tables(flags=[_row()], targets=t2, roles=tie)):
        r = ff.explain(KEY, "u1")
    assert (r.variant, r.step, r.detail) == ("on", "role", "a")


def test_rollout_membership_only_grows():
    users = [f"user_{i}" for i in range(400)]
    at10 = {u for u in users if ff.rollout_bucket(KEY, u) < 10}
    at20 = {u for u in users if ff.rollout_bucket(KEY, u) < 20}
    assert at10 and at10 <= at20 and len(at20) > len(at10)
    assert ff.rollout_bucket(KEY, "user_7") == ff.rollout_bucket(KEY, "user_7")


def test_rollout_applies_to_bucket():
    inside = next(u for u in (f"u{i}" for i in range(1000)) if ff.rollout_bucket(KEY, u) < 30)
    outside = next(u for u in (f"u{i}" for i in range(1000)) if ff.rollout_bucket(KEY, u) >= 30)
    with patch("services.feature_flags.table", side_effect=_tables(flags=[_row("off", 30, "on")])):
        assert ff.explain(KEY, inside).step == "rollout"
        assert ff.flag_variant(KEY, inside) == "on"
        assert ff.flag_variant(KEY, outside) == "off"


def test_anonymous_skips_user_role_rollout():
    with patch("services.feature_flags.table", side_effect=_tables(flags=[_row("off", 100, "on")])):
        r = ff.explain(KEY, None)
    assert (r.variant, r.step) == ("off", "default")


def test_invalid_stored_variant_is_off():
    with patch("services.feature_flags.table", side_effect=_tables(flags=[_row("banana")])):
        r = ff.explain(KEY, "u1")
    assert (r.variant, r.step) == ("off", "fail_closed")


def test_unregistered_key_is_off():
    assert ff.flag_variant("no_such_flag", "u1") == "off"
    assert ff.flag_on("no_such_flag", "u1") is False


def test_store_failure_fails_closed_and_is_cached_briefly():
    """#672 review: an unreadable store is remembered for
    STORE_UNREADABLE_TTL_S — every caller fails closed without another
    (hung) read — and read again once the window passes or a write clears."""
    with patch("services.feature_flags.table", side_effect=_tables(fail=True)):
        r = ff.explain(KEY, "u1")
    assert (r.variant, r.step, r.detail) == ("off", "fail_closed", ff.STORE_UNREADABLE)
    reads = {"n": 0}
    good = _tables(flags=[_row("on")])

    def counting(name):
        reads["n"] += 1
        return good(name)

    with patch("services.feature_flags.table", side_effect=counting):
        assert ff.flag_variant(KEY, "u1") == "off"  # inside the window: no read
        assert reads["n"] == 0
        ff._store_down_until = 0.0  # the window passes
        assert ff.flag_variant(KEY, "u1") == "on"
    ff.clear_feature_flags_cache()
    assert ff._store_down_until == 0.0


def test_store_reads_are_bounded():
    seen: list = []

    def factory(name):
        m = MagicMock()

        def swc(*a, **k):
            seen.append(k.get("timeout"))
            return [], 0

        m.select_with_count.side_effect = swc
        return m

    with patch("services.feature_flags.table", side_effect=factory):
        ff.explain(KEY, "u1")
    assert seen and all(t == ff.STORE_TIMEOUT_S for t in seen)


def test_cached_explain_never_reads():
    with patch("services.feature_flags.table", side_effect=AssertionError("I/O")):
        assert ff.cached_explain(KEY, "u1") is None  # cold
    with patch("services.feature_flags.table", side_effect=_tables(flags=[_row("on")])):
        ff.explain(KEY, "u1")  # warms the snapshot
    with patch("services.feature_flags.table", side_effect=AssertionError("I/O")):
        r = ff.cached_explain(KEY, "u1")
    assert (r.variant, r.step) == ("on", "default")


def test_cached_explain_inside_the_unreadable_window_fails_closed():
    with patch("services.feature_flags.table", side_effect=_tables(fail=True)):
        ff.explain(KEY, "u1")
    with patch("services.feature_flags.table", side_effect=AssertionError("I/O")):
        r = ff.cached_explain(KEY, "u1")
    assert (r.step, r.detail) == ("fail_closed", ff.STORE_UNREADABLE)


def test_cached_explain_never_reads_roles_that_expire_mid_check(monkeypatch):
    """#672 final review: the roles entry is resolved ONCE in cached_explain
    and handed to explain(), so expiring between the check and the use
    cannot turn into a blocking read on the event loop."""
    targets = [{"flag_key": KEY, "target_type": "role", "target_id": "r1", "variant": "on"}]
    roles = [{"role_id": "r1", "roles": {"display_priority": 1}}]
    with patch("services.feature_flags.table",
               side_effect=_tables(flags=[_row("off")], targets=targets, roles=roles)):
        assert ff.flag_variant(KEY, "u1") == "on"  # warms snapshot + u1's roles
    # The entry expires right after cached_explain's own check: monotonic
    # jumps past the roles TTL on every read after the first few.
    base = ff.time.monotonic()
    calls = {"n": 0}

    def jumping():
        calls["n"] += 1
        return base if calls["n"] <= 3 else base + ff.roles_ttl_s() + 1

    def no_io(user_id):
        raise AssertionError("explain re-read the roles: blocking I/O on the loop")

    monkeypatch.setattr(ff, "_user_roles", no_io)
    monkeypatch.setattr(ff.time, "monotonic", jumping)
    r = ff.cached_explain(KEY, "u1")
    monkeypatch.undo()
    assert (r.variant, r.step) == ("on", "role")


def test_one_users_roles_read_failure_does_not_mark_the_store_down():
    targets = [{"flag_key": KEY, "target_type": "role", "target_id": "r1", "variant": "on"}]
    good = _tables(flags=[_row("off")], targets=targets)

    def roles_fail(name):
        m = good(name)
        if name == "user_roles":
            m.select.side_effect = httpx.ReadTimeout("slow")
        return m

    with patch("services.feature_flags.table", side_effect=roles_fail):
        r = ff.explain(KEY, "u1")
    assert (r.variant, r.step) == ("off", "fail_closed")
    assert ff._store_down_until == 0.0, "one user's roles read is not an outage"
    with patch("services.feature_flags.table", side_effect=good):
        assert ff.flag_variant(KEY, "u2") == "off"  # resolved normally, not "unreadable"
        assert ff.explain(KEY, "u2").step == "default"


def test_a_data_bug_is_not_labelled_store_unreadable(caplog):
    """#672 final review: a malformed target row (KeyError) is a bug, not an
    outage — logged as itself, failing closed without the unreadable label."""
    bad_targets = [{"flag_key": KEY, "target_type": "user", "variant": "on"}]  # no target_id
    with caplog.at_level("ERROR", logger="sapling.feature_flags"):
        with patch("services.feature_flags.table",
                   side_effect=_tables(flags=[_row("on")], targets=bad_targets)):
            r = ff.explain(KEY, "u1")
    assert (r.variant, r.step) == ("off", "fail_closed")
    assert r.detail != ff.STORE_UNREADABLE and "KeyError" in r.detail
    assert ff._store_down_until == 0.0
    assert any("KeyError" in rec.getMessage() for rec in caplog.records)


def test_the_admin_fresh_read_keeps_the_default_timeout_and_never_marks_down():
    seen: list = []

    def factory(name):
        m = MagicMock()

        def swc(*a, **k):
            seen.append(k.get("timeout"))
            raise httpx.ConnectError("down")

        m.select_with_count.side_effect = swc
        return m

    with patch("services.feature_flags.table", side_effect=factory):
        r = ff.explain(KEY, "u1", fresh=True)
    assert r.detail == ff.STORE_UNREADABLE
    assert seen == [None], "the admin path keeps the connection's normal timeout"
    assert ff._store_down_until == 0.0


def test_a_fresh_read_that_succeeds_clears_the_unreadable_mark():
    with patch("services.feature_flags.table", side_effect=_tables(fail=True)):
        ff.explain(KEY, "u1")
    assert ff._store_down_until > 0
    with patch("services.feature_flags.table", side_effect=_tables(flags=[_row("on")])):
        assert ff.explain(KEY, "u1", fresh=True).variant == "on"
    assert ff._store_down_until == 0.0


def test_cached_explain_cold_roles_is_none():
    targets = [{"flag_key": KEY, "target_type": "role", "target_id": "r1", "variant": "on"}]
    with patch("services.feature_flags.table",
               side_effect=_tables(flags=[_row("off")], targets=targets, roles=[])):
        ff.explain(KEY, "other")  # warms the snapshot only for `other`'s roles
    with patch("services.feature_flags.table", side_effect=AssertionError("I/O")):
        assert ff.cached_explain(KEY, "u1") is None


def test_snapshot_is_cached_until_cleared():
    calls = {"n": 0}
    base = _tables(flags=[_row("on")])

    def counting(name):
        if name == "feature_flags":
            calls["n"] += 1
        return base(name)

    with patch("services.feature_flags.table", side_effect=counting):
        ff.flag_variant(KEY, "u1")
        ff.flag_variant(KEY, "u2")
        assert calls["n"] == 1
        ff.clear_feature_flags_cache()
        ff.flag_variant(KEY, "u1")
        assert calls["n"] == 2


def test_env_override(monkeypatch):
    monkeypatch.setenv("SAPLING_FLAG_HIDE_QUIZ", "on")
    with patch("services.feature_flags.table", side_effect=_tables(fail=True)):
        r = ff.explain(KEY, "u1")
    assert (r.variant, r.step) == ("on", "env_override")
    monkeypatch.setenv("SAPLING_FLAG_HIDE_QUIZ", "banana")
    with patch("services.feature_flags.table", side_effect=_tables(flags=[_row("off")])):
        assert ff.flag_variant(KEY, "u1") == "off"


def test_resolved_client_flags_only_client_visible(monkeypatch):
    monkeypatch.setitem(ff.REGISTRY, "server_only",
                        ff.FlagDef("server_only", ("off", "on"), "test", False))
    with patch("services.feature_flags.table", side_effect=_tables()):
        out = ff.resolved_client_flags("u1")
    visible = {k for k, fd in ff.REGISTRY.items() if fd.client_visible}
    assert set(out) == visible
    assert "server_only" not in out


def test_resolved_client_flags_reads_the_store_once_even_when_it_is_down(monkeypatch):
    """One outage = one store read for the whole map, not one per flag; every
    flag fails closed, and an env override still wins."""
    monkeypatch.delenv("SAPLING_FLAG_LEARNING_LOOP", raising=False)  # the suite's (conftest)
    monkeypatch.setenv("SAPLING_FLAG_HIDE_LIBRARY", "on")
    factory = _tables(fail=True)
    calls = []
    with patch("services.feature_flags.table",
               side_effect=lambda name: calls.append(name) or factory(name)):
        out = ff.resolved_client_flags("u1")
    # One read: the cold load's version read finds the store down (#117) and
    # fails closed without reading the config too.
    assert calls == ["feature_flags_version"]
    assert out["hide_library"] == "on"
    assert {v for k, v in out.items() if k != "hide_library"} == {"off"}


def test_resolved_client_flags_matches_per_flag_resolution():
    rows = [_row("on"), {**_row("off", 100, "on"), "key": "hide_library"}]
    with patch("services.feature_flags.table", side_effect=_tables(flags=rows)):
        out = ff.resolved_client_flags("u1")
        assert out == {k: ff.flag_variant(k, "u1") for k in out}
    assert out["hide_quiz"] == "on" and out["hide_library"] == "on"


def test_require_flag_404_when_off():
    from fastapi import HTTPException
    dep = ff.require_flag(KEY)
    req = MagicMock()
    with patch("services.feature_flags.table", side_effect=_tables()), \
         patch("services.auth_guard.get_session_user_id", return_value="u1"):
        with pytest.raises(HTTPException) as e:
            dep(req)
    assert e.value.status_code == 404


# ── Final-review fixes (#620) ───────────────────────────────────────────────


def test_config_reads_page_in_a_stable_order():
    """Offset paging over an unordered select can skip or repeat rows at a
    page boundary; both tables page through `page_all` with a total order."""
    handles: dict[str, MagicMock] = {}
    base = _tables(flags=[_row("on")])

    def factory(name):
        handles[name] = base(name)
        return handles[name]

    with patch("services.feature_flags.table", side_effect=factory):
        ff.read_config()
    assert handles["feature_flags"].select_with_count.call_args.kwargs["order"] == "key"
    assert (handles["feature_flag_targets"].select_with_count.call_args.kwargs["order"]
            == "flag_key,target_type,target_id")


def test_config_read_pages_past_max_rows():
    rows = [{"flag_key": KEY, "target_type": "user", "target_id": f"u{i}", "variant": "on"}
            for i in range(1500)]

    def factory(name):
        m = MagicMock()
        if name == "feature_flag_targets":
            m.select_with_count.side_effect = lambda *a, **k: (
                rows[k["offset"]:k["offset"] + k["limit"]], len(rows))
        else:
            m.select_with_count.side_effect = _paged([])
        return m

    with patch("services.feature_flags.table", side_effect=factory):
        snap = ff.read_config()
    assert len(snap.targets[KEY]) == 1500


def test_snapshot_ttl_zero_always_reads_fresh(monkeypatch):
    monkeypatch.setenv("FEATURE_FLAGS_SNAPSHOT_TTL_S", "0")
    calls = {"n": 0}
    base = _tables(flags=[_row("on")])

    def counting(name):
        if name == "feature_flags":
            calls["n"] += 1
        return base(name)

    with patch("services.feature_flags.table", side_effect=counting):
        ff.flag_variant(KEY, "u1")
        ff.flag_variant(KEY, "u1")
    assert calls["n"] == 2


def test_snapshot_ttl_is_read_at_call_time(monkeypatch):
    """The E2E stack exports 0; a bad value falls back to the 30 s default."""
    monkeypatch.setenv("FEATURE_FLAGS_SNAPSHOT_TTL_S", "banana")
    assert ff.snapshot_ttl_s() == 30.0
    monkeypatch.setenv("FEATURE_FLAGS_SNAPSHOT_TTL_S", "-5")
    assert ff.snapshot_ttl_s() == 30.0
    monkeypatch.setenv("FEATURE_FLAGS_SNAPSHOT_TTL_S", "0")
    assert ff.snapshot_ttl_s() == 0.0
    monkeypatch.delenv("FEATURE_FLAGS_SNAPSHOT_TTL_S")
    assert ff.snapshot_ttl_s() == 30.0
    assert ff.roles_ttl_s() == 60.0


def test_roles_ttl_zero_always_reads_fresh(monkeypatch):
    monkeypatch.setenv("FEATURE_FLAGS_ROLES_TTL_S", "0")
    targets = [{"flag_key": KEY, "target_type": "role", "target_id": "r1", "variant": "on"}]
    calls = {"n": 0}
    base = _tables(flags=[_row()], targets=targets,
                   roles=[{"role_id": "r1", "roles": {"display_priority": 1}}])

    def counting(name):
        if name == "user_roles":
            calls["n"] += 1
        return base(name)

    with patch("services.feature_flags.table", side_effect=counting):
        assert ff.flag_variant(KEY, "u1") == "on"
        assert ff.flag_variant(KEY, "u1") == "on"
    assert calls["n"] == 2


def test_roles_are_cached_by_default():
    targets = [{"flag_key": KEY, "target_type": "role", "target_id": "r1", "variant": "on"}]
    calls = {"n": 0}
    base = _tables(flags=[_row()], targets=targets,
                   roles=[{"role_id": "r1", "roles": {"display_priority": 1}}])

    def counting(name):
        if name == "user_roles":
            calls["n"] += 1
        return base(name)

    with patch("services.feature_flags.table", side_effect=counting):
        ff.flag_variant(KEY, "u1")
        ff.flag_variant(KEY, "u1")
    assert calls["n"] == 1


def test_clear_during_an_in_flight_read_is_not_overwritten():
    """An admin write that clears the cache WHILE a read is in flight must
    win: the read began before the write, so its (stale) fill is dropped."""
    calls = {"n": 0}
    stale, fresh = _tables(flags=[_row("off")]), _tables(flags=[_row("on")])

    def factory(name):
        if name == "feature_flags":
            calls["n"] += 1
            if calls["n"] == 1:
                ff.clear_feature_flags_cache()  # the write lands mid-read
                return stale(name)
            return fresh(name)
        return (stale if calls["n"] == 1 else fresh)(name)

    with patch("services.feature_flags.table", side_effect=factory):
        assert ff.flag_variant(KEY, "u1") == "off"  # that read's own answer stands
        assert ff.flag_variant(KEY, "u1") == "on"   # ...but it was never cached
    assert calls["n"] == 2


def test_store_outage_warns_again_after_a_recovery(caplog):
    with caplog.at_level("WARNING", logger="sapling.feature_flags"):
        with patch("services.feature_flags.table", side_effect=_tables(fail=True)):
            ff.flag_variant(KEY, "u1")
            ff.flag_variant(KEY, "u1")  # same outage: warned once
        ff._store_down_until = 0.0  # the unreadable window passes
        with patch("services.feature_flags.table", side_effect=_tables(flags=[_row()])):
            ff.flag_variant(KEY, "u1")  # recovered
        ff.clear_feature_flags_cache()
        with patch("services.feature_flags.table", side_effect=_tables(fail=True)):
            ff.flag_variant(KEY, "u1")  # a later outage is news again
    unreadable = [r for r in caplog.records if "unreadable" in r.getMessage()]
    assert len(unreadable) == 2



def test_nav_flags_match_the_frontend_nav_list():
    """The hide_* flags and frontend/src/lib/navFeatures.ts name the same set:
    a flag the nav never reads is a dead /admin switch, and a nav flag the
    registry lacks resolves to "off" forever (unregistered → fail-closed)."""
    import re
    from pathlib import Path

    nav = Path(__file__).resolve().parents[2] / "frontend/src/lib/navFeatures.ts"
    frontend = set(re.findall(r'flag: "(hide_[a-z_]+)"', nav.read_text(encoding="utf-8")))
    backend = {k for k in ff.REGISTRY if k.startswith("hide_")}
    assert frontend == backend == {f"hide_{slug}" for slug, _ in ff.NAV_FEATURES}
    assert all(ff.REGISTRY[k].client_visible and ff.REGISTRY[k].variants == ("off", "on")
               for k in backend)


def test_decision_router_resolves_like_any_flag(monkeypatch):
    """No special case: the env override is the generic one, and the stored
    config is read the same way as every other flag's."""
    monkeypatch.setenv("SAPLING_FLAG_DECISION_ROUTER", "jev_shadow")
    r = ff.explain("decision_router", "u1")
    assert (r.variant, r.step) == ("jev_shadow", "env_override")
    monkeypatch.delenv("SAPLING_FLAG_DECISION_ROUTER")
    row = {**_row("jev"), "key": "decision_router"}
    with patch("services.feature_flags.table", side_effect=_tables(flags=[row])):
        r = ff.explain("decision_router", "u1")
    assert (r.variant, r.step) == ("jev", "default")


def test_decision_router_is_server_only_and_off_first():
    fd = ff.REGISTRY["decision_router"]
    assert fd.variants == ("off", "jev", "jev_shadow") and not fd.client_visible


def test_upload_prereq_edges_is_server_only_off_first_and_off_unconfigured(monkeypatch):
    """Spec §13 A118: the upload prerequisite-edge write. Server-only — the
    write happens inside the upload routes — and, like every flag, "off" until
    an admin configures it (no migration seeds a row)."""
    monkeypatch.delenv("SAPLING_FLAG_UPLOAD_PREREQ_EDGES", raising=False)
    fd = ff.REGISTRY["upload_prereq_edges"]
    assert fd.variants == ("off", "on") and not fd.client_visible
    with patch("services.feature_flags.table", side_effect=_tables()):
        assert ff.flag_on("upload_prereq_edges", "u1") is False


# ── #117: cross-replica invalidation through feature_flags_version ─────────


def _versioned(version_box, flags_box):
    """table() factory whose version row and flag rows a test can move, as
    another replica's admin write (and the trigger) would."""
    reads = {"version": 0, "config": 0}

    def factory(name):
        m = MagicMock()
        if name == "feature_flags_version":
            def sel(*a, **k):
                reads["version"] += 1
                return [{"version": version_box[0]}]
            m.select.side_effect = sel
        elif name == "feature_flags":
            def swc(*a, **k):
                if not k.get("offset"):
                    reads["config"] += 1
                rows = flags_box[0]
                return (rows if not k.get("offset") else [], len(rows))
            m.select_with_count.side_effect = swc
        elif name == "feature_flag_targets":
            m.select_with_count.side_effect = _paged([])
        else:
            m.select.return_value = []
        return m
    return factory, reads


def test_another_replicas_write_is_seen_within_the_version_interval(monkeypatch):
    clock = [1000.0]
    monkeypatch.setattr(ff.time, "monotonic", lambda: clock[0])
    version, flags = [3], [[_row("off")]]
    factory, reads = _versioned(version, flags)
    with patch("services.feature_flags.table", side_effect=factory):
        assert ff.flag_variant(KEY, "u1") == "off"
        assert reads == {"version": 1, "config": 1}

        # Another replica writes: its trigger bumps the version. This process
        # never called clear_feature_flags_cache().
        flags[0], version[0] = [_row("on")], 4
        clock[0] += ff.DEFAULT_VERSION_CHECK_S - 1
        assert ff.flag_variant(KEY, "u1") == "off"  # inside the interval: snapshot
        assert reads["version"] == 1

        clock[0] += 2  # past the interval, well inside the 30 s snapshot TTL
        assert ff.flag_variant(KEY, "u1") == "on"
        # One version read for the check; the reload it triggered files the
        # new snapshot under that version instead of reading the row again.
        assert reads == {"version": 2, "config": 2}
        assert ff._version == 4


def test_an_unchanged_version_keeps_the_snapshot(monkeypatch):
    clock = [1000.0]
    monkeypatch.setattr(ff.time, "monotonic", lambda: clock[0])
    factory, reads = _versioned([7], [[_row("on")]])
    with patch("services.feature_flags.table", side_effect=factory):
        ff.flag_variant(KEY, "u1")
        for _ in range(3):
            clock[0] += ff.DEFAULT_VERSION_CHECK_S + 0.1
            assert ff.flag_variant(KEY, "u1") == "on"
    assert reads["config"] == 1  # three version checks, no reload
    assert reads["version"] == 4


def test_no_version_row_means_ttl_only_and_no_checks(monkeypatch):
    clock = [1000.0]
    monkeypatch.setattr(ff.time, "monotonic", lambda: clock[0])
    with patch("services.feature_flags.table", side_effect=_tables(flags=[_row("on")])):
        ff.flag_variant(KEY, "u1")
        clock[0] += ff.DEFAULT_VERSION_CHECK_S + 1
        assert ff.cached_explain(KEY, "u1").variant == "on"  # nothing due
    assert ff._version is None


def test_cached_explain_defers_a_due_version_check_off_the_loop(monkeypatch):
    clock = [1000.0]
    monkeypatch.setattr(ff.time, "monotonic", lambda: clock[0])
    factory, _reads = _versioned([1], [[_row("on")]])
    with patch("services.feature_flags.table", side_effect=factory):
        ff.flag_variant(KEY, "u1")
    with patch("services.feature_flags.table", side_effect=AssertionError("I/O")):
        assert ff.cached_explain(KEY, "u1").variant == "on"
        clock[0] += ff.DEFAULT_VERSION_CHECK_S + 0.1
        assert ff.cached_explain(KEY, "u1") is None  # needs a read: caller hops


def test_a_failed_version_read_serves_the_warm_snapshot_and_marks_the_store_down(monkeypatch):
    """The warm snapshot still answers, but an unreachable store is marked
    unreadable: no further blocking version read inside the window."""
    clock = [1000.0]
    monkeypatch.setattr(ff.time, "monotonic", lambda: clock[0])
    factory, _reads = _versioned([1], [[_row("on")]])
    with patch("services.feature_flags.table", side_effect=factory):
        ff.flag_variant(KEY, "u1")

    version_reads = {"n": 0}

    def broken(name):
        if name == "feature_flags_version":
            version_reads["n"] += 1
            raise httpx.ConnectError("down")
        return factory(name)
    clock[0] += ff.DEFAULT_VERSION_CHECK_S + 0.1
    with patch("services.feature_flags.table", side_effect=broken):
        r = ff.explain(KEY, "u1")
        assert (r.variant, r.step) == ("on", "default")
        assert ff.store_unreadable()
        assert version_reads["n"] == 1

        clock[0] += ff.DEFAULT_VERSION_CHECK_S + 0.1  # due again, but inside the window
        assert ff.cached_explain(KEY, "u1").variant == "on"  # nothing due: no hop
        assert ff.flag_variant(KEY, "u1") == "on"
        assert version_reads["n"] == 1


def test_a_missing_version_table_is_not_an_outage(monkeypatch):
    """A 404 (the migration not applied yet) is an answer: TTL-only
    behaviour, never the unreadable window."""
    req = httpx.Request("GET", "http://x/rest/v1/feature_flags_version")
    base = _tables(flags=[_row("on")])

    def factory(name):
        if name == "feature_flags_version":
            m = MagicMock()
            m.select.side_effect = httpx.HTTPStatusError(
                "404", request=req, response=httpx.Response(404, request=req))
            return m
        return base(name)
    with patch("services.feature_flags.table", side_effect=factory):
        assert ff.flag_variant(KEY, "u1") == "on"
    assert not ff.store_unreadable() and ff._version is None


def test_a_cold_load_whose_version_read_finds_the_store_down_fails_closed_at_once():
    reads = {"config": 0}
    base = _tables(flags=[_row("on")])

    def factory(name):
        if name == "feature_flags_version":
            m = MagicMock()
            m.select.side_effect = httpx.ConnectTimeout("down")
            return m
        if name == "feature_flags":
            reads["config"] += 1
        return base(name)
    with patch("services.feature_flags.table", side_effect=factory):
        r = ff.explain(KEY, "u1")
    assert (r.variant, r.step, r.detail) == ("off", "fail_closed", ff.STORE_UNREADABLE)
    assert reads["config"] == 0  # no second blocking read in the same outage
    assert ff.store_unreadable()


def test_a_ttl_reload_with_a_known_version_is_one_round_trip(monkeypatch):
    clock = [1000.0]
    monkeypatch.setattr(ff.time, "monotonic", lambda: clock[0])
    monkeypatch.setenv(ff.VERSION_CHECK_ENV, "1000")  # no checks in between
    factory, reads = _versioned([5], [[_row("on")]])
    with patch("services.feature_flags.table", side_effect=factory):
        ff.flag_variant(KEY, "u1")
        assert reads == {"version": 1, "config": 1}  # the first load learns it
        clock[0] += ff.DEFAULT_SNAPSHOT_TTL_S + 1
        ff.flag_variant(KEY, "u1")
    assert reads == {"version": 1, "config": 2}
    assert ff._version == 5


def test_a_zero_snapshot_ttl_never_reads_the_version(monkeypatch):
    monkeypatch.setenv(ff.SNAPSHOT_TTL_ENV, "0")
    factory, reads = _versioned([1], [[_row("on")]])
    with patch("services.feature_flags.table", side_effect=factory):
        ff.flag_variant(KEY, "u1")
        ff.flag_variant(KEY, "u1")
    assert reads == {"version": 0, "config": 2}


def test_the_version_check_can_be_turned_off(monkeypatch):
    clock = [1000.0]
    monkeypatch.setattr(ff.time, "monotonic", lambda: clock[0])
    monkeypatch.setenv(ff.VERSION_CHECK_ENV, "0")
    version, flags = [1], [[_row("off")]]
    factory, reads = _versioned(version, flags)
    with patch("services.feature_flags.table", side_effect=factory):
        ff.flag_variant(KEY, "u1")
        version[0], flags[0] = 2, [_row("on")]
        clock[0] += 10
        assert ff.flag_variant(KEY, "u1") == "off"  # TTL (30 s) still governs
    assert reads["version"] == 0  # never read at all
