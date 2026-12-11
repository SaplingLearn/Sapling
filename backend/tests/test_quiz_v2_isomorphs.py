"""The spare that replaces a missed item in the retry round
(plan Phase 2 step 17d; spec §8.2, §9.3, §19.4 Q5, §21.1 "Q5 retry
isomorphs").

§21.1 asks for three things: an isomorph has a different question hash and
an unfamiliar surface; a revealed item is never evidence; and a retry answer
is evidence only when the isomorph is gate-verified. All three are here, and
the last two are the reason the picker returns None rather than a bad spare.
"""
from __future__ import annotations


from learning.surface import surface
from services.quiz_v2.isomorphs import Missed, Spare, assign, is_isomorph, pick, spares_wanted


def missed(**kw) -> Missed:
    base = {
        "item_id": "qi-missed",
        "concept_node_id": "n1",
        "type_key": "mc",
        "difficulty": "medium",
        "question_hash": "qh-missed",
        "representation": "verbal",
        "context": "cell division",
    }
    base.update(kw)
    return Missed(**base)


def spare(item_id: str = "qi-spare", **kw) -> Spare:
    base = {
        "concept_node_id": "n1",
        "type_key": "mc",
        "difficulty": "medium",
        "question_hash": f"qh-{item_id}",
        "representation": "numeric",
        "context": "a karyotype",
    }
    base.update(kw)
    return Spare(item_id=item_id, **base)


# ── What counts as an isomorph ──────────────────────────────────────────────


def test_an_isomorph_measures_the_same_thing_at_the_same_height():
    """Same concept, same type, same difficulty — or the retry is a
    different question and its evidence means something else."""
    assert is_isomorph(spare(), missed())
    assert not is_isomorph(spare(concept_node_id="n2"), missed())
    assert not is_isomorph(spare(type_key="short"), missed())
    assert not is_isomorph(spare(difficulty="hard"), missed())


def test_a_spare_sharing_the_missed_items_hash_is_the_missed_item():
    """§21.1: an isomorph has a DIFFERENT question hash. Re-serving the
    revealed item would be a memory test, and under the loop's rules it
    would not be evidence at all."""
    assert not is_isomorph(spare(question_hash="qh-missed"), missed())


# ── Picking the least familiar ──────────────────────────────────────────────


def test_an_unfamiliar_surface_is_preferred():
    """A140: a spare whose representation AND context the student has met is
    the same question in a new hat."""
    familiar = spare("familiar", representation="verbal", context="cell division")
    fresh = spare("fresh", representation="numeric", context="a karyotype")
    assert pick(missed(), [familiar, fresh]).item_id == "fresh"


def test_the_missed_items_own_surface_counts_as_met():
    """They have just seen it, whatever the history says."""
    same_surface = spare("same", representation="verbal", context="cell division")
    other = spare("other", representation="symbolic", context="a pedigree")
    assert pick(missed(), [same_surface, other]).item_id == "other"


def test_surfaces_met_earlier_in_the_session_count_too():
    met = [surface("numeric", "a karyotype")]
    numeric = spare("numeric", representation="numeric", context="a karyotype")
    visual = spare("visual", representation="visual", context="a micrograph")
    assert pick(missed(), [numeric, visual], met_surfaces=met).item_id == "visual"


def test_a_spare_with_no_descriptor_is_still_usable():
    """An item drafted before surfaces existed has none. It is not a reason
    to leave the student without a retry."""
    plain = spare("plain", representation=None, context=None)
    assert pick(missed(), [plain]) is not None


def test_the_pick_is_stable():
    """A retry round built twice serves the same items, so a page refresh
    cannot reshuffle it."""
    pool = [spare("b"), spare("a"), spare("c")]
    assert pick(missed(), pool).item_id == pick(missed(), list(reversed(pool))).item_id


# ── When there is nothing good to serve ─────────────────────────────────────


def test_a_practice_item_is_never_used_as_a_spare():
    """§21.1 and A145: a retry answer is evidence only when the isomorph is
    gate-verified. A round of practice items would be the same waste as
    re-serving the revealed ones."""
    assert pick(missed(), [spare("p", gate_status="practice")]) is None
    assert pick(missed(), [spare("d", gate_status="dropped")]) is None


def test_no_suitable_spare_returns_none_rather_than_a_bad_one():
    """The retry picker then leaves that miss to the review queue (§9.3),
    which is better than serving a question that cannot be evidence."""
    assert pick(missed(), []) is None
    assert pick(missed(), [spare(type_key="short")]) is None


def test_a_spare_already_given_to_another_miss_is_not_reused():
    """One spare cannot answer two questions."""
    only = spare("only")
    assert pick(missed(), [only], used_ids={"only"}) is None


# ── Shared scenarios (§4.0) ─────────────────────────────────────────────────


def test_a_group_members_isomorph_uses_a_new_scenario():
    """A spare from the same group shares the stem the student just read, so
    "a different surface" would be a different question about an identical
    setup — the thing isomorphs exist to avoid."""
    grouped = missed(group_id="g1")
    same_scenario = spare("same", group_id="g1", representation="visual", context="new")
    new_scenario = spare("new", group_id="g2", representation="verbal",
                         context="cell division")
    assert pick(grouped, [same_scenario, new_scenario]).item_id == "new"
    assert pick(grouped, [same_scenario]) is None


def test_a_standalone_item_is_not_subject_to_the_scenario_rule():
    assert pick(missed(group_id=None), [spare("s", group_id="g1")]) is not None


# ── Assigning a whole round ─────────────────────────────────────────────────


def test_each_miss_gets_its_own_spare():
    misses = [missed(item_id="m1", question_hash="qh1"),
              missed(item_id="m2", question_hash="qh2")]
    chosen = assign(misses, [spare("s1"), spare("s2")])
    assert set(chosen) == {"m1", "m2"}
    assert len({s.item_id for s in chosen.values()}) == 2


def test_the_earlier_miss_wins_a_contested_spare():
    """The retry picker hands them over in "most worth retrying first"
    order, so when two misses want one spare the one that would teach more
    gets it."""
    misses = [missed(item_id="first", question_hash="qh1"),
              missed(item_id="second", question_hash="qh2")]
    chosen = assign(misses, [spare("only")])
    assert set(chosen) == {"first"}


def test_a_miss_with_no_spare_is_simply_absent():
    misses = [missed(item_id="m1", question_hash="qh1"),
              missed(item_id="m2", question_hash="qh2", type_key="sketch")]
    chosen = assign(misses, [spare("s1")])
    assert set(chosen) == {"m1"}


def test_assigning_nothing_is_fine():
    assert assign([], [spare()]) == {}
    assert assign([missed()], []) == {}


# ── What the writer is asked for ────────────────────────────────────────────


def test_one_spare_shape_is_wanted_per_distinct_slot():
    """Any item can be the one missed, so every shape needs a pool — and two
    slots of the same shape can share one."""
    planned = [("n1", "mc", "medium"), ("n1", "mc", "medium"), ("n2", "short", "hard")]
    assert spares_wanted(planned) == [("n1", "mc", "medium"), ("n2", "short", "hard")]


def test_the_spare_shapes_keep_the_plans_order():
    planned = [("n2", "short", "hard"), ("n1", "mc", "medium")]
    assert spares_wanted(planned) == planned


# ── End to end with the retry picker ────────────────────────────────────────


def test_a_miss_with_no_isomorph_is_left_to_the_review_queue():
    """The two modules meet here: the picker asks "can this be retried",
    and the answer is whether a spare exists."""
    from services.quiz_v2 import retry

    chosen = assign([missed(item_id="m1")], [])
    plan = retry.plan_retry([
        retry.Missed(item_id="m1", concept_node_id="n1", type_key="mc",
                     wager="certain", has_isomorph="m1" in chosen),
    ])
    assert plan.retry == []
    assert [m.item_id for m in plan.to_review_queue] == ["m1"]


def test_the_picker_is_pure():
    import ast
    import pathlib

    source = (pathlib.Path(__file__).resolve().parents[1] / "services" / "quiz_v2"
              / "isomorphs.py").read_text(encoding="utf-8")
    modules = {
        node.module for node in ast.walk(ast.parse(source))
        if isinstance(node, ast.ImportFrom) and node.module
    }
    assert not any(m.startswith(("db.", "agents")) for m in modules)
