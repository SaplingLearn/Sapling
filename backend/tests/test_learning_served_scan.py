"""PKG-14 final fix round (spec §13 A101): the served-text scan, compiled once per
turn — focused review M2 (the scan blocked the event loop, its cost growing with
the posed set and the reply length) and minors 1–3.

- (a) every item's rules are built once per turn; the posed items are read in
  batches (tests/test_learning_teach_reveal.py pins posed_items' batching);
- (b) a scan reads the new suffix plus an overlap (`ScanSet.window_start`),
  never the whole text again — and finds what a whole-text scan finds;
- (c) the stream runs the scan in a worker thread and awaits it before the
  chunk that triggered it goes out; a cancelled stream's final scan waits for
  an in-flight one (the turn's lock);
- (d) the fan-out is cut before any item is loaded (teach_reveal tests);
- minor 1: EVERY relayed delta is scanned (no 80-char blind window);
- minor 2: one 'unscanned' marker and one unscanned zpd.reveal per turn;
- minor 3: the ledger read that hits its row limit reports an edge.

The performance test bounds CPU time (process time), generously — never wall
clock — for 200 items and a 4k reply streamed in 20-char deltas through the
REAL `_LoopTurn.record_relayed`."""

from __future__ import annotations

import asyncio
import contextlib
import random
import threading
import time
from datetime import datetime, timezone
from unittest.mock import MagicMock, patch

import pytest

from learning import leak, leak_views, params
from learning.checks import CheckItem, Option, RubricItem, WrongReason
from learning.ladder import Rung
from learning.served_scan import ScanSet, form_chars, form_tokens
from services.chat_stream import SaplingEvent
from tests.split_patches import patch_loop
import services.loop.opener
import services.loop.runner
import services.loop.turn

POSED = datetime(2026, 9, 29, 12, 0, tzinfo=timezone.utc)
WORDS = (
    "the of recursion base case stack frame returns value function call tree node pointer "
    "memory graph edge weight path sort merge quick heap binary search loop index array"
).split()


def _item(qh, final, *, reference=None, fmt="free", options=None, correct=None, canonical=None):
    return CheckItem(
        id=f"id-{qh}",
        course_id="c1",
        concept_key="k",
        format=fmt,
        difficulty=2,
        prompt="What is it?",
        reference_answer=reference or f"The answer is {final}.",
        final_answer=final,
        canonical_answer=canonical,
        answer_kind="numeric" if canonical else "free",
        options=options,
        correct_option=correct,
        rubric=[RubricItem(id="r1", text="a"), RubricItem(id="r2", text="b")],
        common_wrong=[WrongReason(key="w", text="wrong")],
        source_chunk_ids=["ch"],
        question_hash=qh,
    )


def _random_items(n: int, rnd: random.Random) -> list[CheckItem]:
    return [
        _item(
            f"h{i}",
            " ".join(rnd.choice(WORDS) for _ in range(3)) + f" {i}",
            reference=" ".join(rnd.choice(WORDS) for _ in range(30)),
        )
        for i in range(n)
    ]


ITEMS = [
    _item("qh-base", "returns 1", reference="The base case returns 1 when n is 0."),
    _item("qh-stack", "the call stack", reference="Frames sit on the call stack."),
    _item("qh-num", "12.5", canonical="12.5"),
    _item(
        "qh-mc",
        "a sorted array",
        fmt="mc_reason",
        options=[
            Option(letter="A", text="a linked list"),
            Option(letter="B", text="a sorted array"),
            Option(letter="C", text="a hash map"),
        ],
        correct="B",
    ),
]
TEXTS = [
    "Key idea: At n == 0 it returns 1.\n\nEach frame waits on the call stack.\n\nWhy?",
    "A base case stops it. Try writing one.",
    "The result is twelve and a half. Or 12.5, written out.",
    "So the answer is B, because binary search needs a sorted array.",
    "Option B is right. Think about the third option too.",
    "Nothing here states anything at all.",
    "Returns one. The stack holds frames. 25/2 is the value.",
]


# ── equivalence with detect_leak ─────────────────────────────────────────────


def _detect_all(text, items, given=""):
    out = []
    for item in items:
        opt = next((o.text for o in item.options or [] if o.letter == item.correct_option), None)
        if leak.detect_leak(
            reference=item.reference_answer,
            emitted=text,
            rung=Rung.H0,
            final_answer=item.final_answer,
            canonical_answer=item.canonical_answer,
            correct_option=item.correct_option,
            option_text=opt,
            strict=True,
            given=given,
        ).leaked:
            out.append(item.question_hash)
    return sorted(out)


@pytest.mark.parametrize("text", TEXTS)
@pytest.mark.parametrize("given", ["", "What does factorial(0) return? It returns a value."])
def test_the_compiled_scan_states_exactly_what_detect_leak_says(text, given):
    assert ScanSet.build(ITEMS, given=given).stated(text) == _detect_all(text, ITEMS, given)


def test_the_compiled_scan_matches_detect_leak_on_random_texts():
    rnd = random.Random(7)
    items = _random_items(40, rnd)
    scan = ScanSet.build(items, given="What is the base case?")
    for _ in range(60):
        pieces = [rnd.choice(WORDS) for _ in range(rnd.randint(5, 60))]
        if rnd.random() < 0.5:  # plant an item's answer (or an inflection of it)
            target = rnd.choice(items)
            planted = target.final_answer.split()
            if rnd.random() < 0.3:
                planted[0] = planted[0] + "s"
            pieces[rnd.randrange(len(pieces)) :] = planted
        text = " ".join(pieces) + rnd.choice([".", "", "?"])
        assert scan.stated(text) == _detect_all(text, items, "What is the base case?"), text


def test_the_lemma_index_finds_the_same_spans_as_the_full_walk():
    rnd = random.Random(3)
    for _ in range(80):
        toks = leak.answer_tokens(" ".join(rnd.choice(WORDS + ["returned", "returning", "stacks"]) for _ in range(40)))
        run = tuple(leak.answer_run(" ".join(rnd.choice(WORDS + ["return"]) for _ in range(rnd.randint(1, 3)))))
        assert leak._lemma_run_hits(toks, run, leak._lemma_index(toks)) == leak._lemma_run_hits(toks, run)


def test_rules_that_cannot_be_built_count_as_stated_and_non_servable_items_are_skipped():
    legacy = _item("qh-legacy", "x")
    legacy.final_answer = None  # a legacy row: not servable
    with patch("learning.served_scan.leak.served_rules", side_effect=ValueError("bad")):
        scan = ScanSet.build([ITEMS[0], legacy], given="")
    assert scan.hashes == ["qh-base"]
    assert scan.stated("nothing") == ["qh-base"]


def test_nothing_is_stated_at_h6_through_stated_items():
    from services.loop.served import stated_items

    assert stated_items(TEXTS[0], ITEMS, rung=Rung.H6, given="") == []
    assert stated_items(TEXTS[0], ITEMS, rung=Rung.H0, given="") == _detect_all(TEXTS[0], ITEMS)


# ── (b) the window ───────────────────────────────────────────────────────────


def test_the_overlap_covers_twice_the_longest_form_plus_the_context():
    scan = ScanSet.build(ITEMS, given="")
    longest = max(form_chars(i) for i in ITEMS)
    assert scan.overlap == 2 * longest + params.LEAK_POSITION_WINDOW_CHARS + params.LOOP_SCAN_CONTEXT_CHARS


def test_window_start_counts_non_space_characters_and_snaps_to_a_sentence():
    scan = ScanSet.build(ITEMS, given="")
    filler = "word " * 400
    text = filler + "First sentence ends here. " + "x" * 10 + " tail"
    start = scan.window_start(text, len(text))
    assert 0 < start < len(text)
    assert sum(1 for c in text[start:] if not c.isspace()) >= scan.overlap
    # stretched whitespace cannot outrun the overlap: it is counted in non-space chars
    spaced = "a" + " " * 5000 + "b"
    assert scan.window_start(spaced, len(spaced)) == 0
    assert scan.window_start("short", 5) == 0


def test_an_answer_spanning_the_scan_boundary_is_caught():
    """The answer's first half went out in one delta, its second in the next:
    the second scan's window reaches back over it."""
    scan = ScanSet.build(ITEMS, given="")
    head = ("Think about frames. " * 30) + "Each frame waits on the call"
    text = head + " stack, so it unwinds."
    assert scan.stated(head) == []
    start = scan.window_start(text, len(head))
    assert start < head.index("the call")
    assert "qh-stack" in scan.stated(text, start=start)


def test_incremental_scanning_finds_what_a_whole_text_scan_finds():
    rnd = random.Random(11)
    items = _random_items(60, rnd)
    scan = ScanSet.build(items, given="")
    for _ in range(25):
        pieces = [rnd.choice(WORDS) for _ in range(rnd.randint(50, 300))]
        for target in rnd.sample(items, 3):
            at = rnd.randrange(len(pieces))
            pieces[at:at] = target.final_answer.split()
        text = ". ".join(" ".join(pieces[i : i + 9]) for i in range(0, len(pieces), 9))
        found: set[str] = set()
        shown, upto = "", 0
        step = rnd.choice([1, 64])
        for k in range(0, len(text), step):
            shown += text[k : k + step]
            found |= set(scan.stated(shown, start=scan.window_start(shown, upto), skip=found))
            upto = len(shown)
        assert sorted(found) == scan.stated(text)


# ── the turn: every delta, in a thread, ordered, once-per-turn markers ───────


def _scan_turn(items, *, overflow=None, unreadable=False):
    """A real _LoopTurn's scan methods on a bare object (no request)."""

    turn = services.loop.turn._LoopTurn.__new__(services.loop.turn._LoopTurn)
    turn.user_id, turn.session_id, turn.phase, turn.tier = "u1", "s1", "teach", "standard"
    turn.item, turn.given, turn.request_id = None, "", "rq"
    turn.reveal_hashes, turn.reveal_unscanned = [], False
    turn.reveal_overflow, turn.reveal_fallback = None, None
    got = None if unreadable else ([(i, POSED) for i in items], overflow)
    return turn, patch_loop("posed_items", return_value=got)


def test_record_relayed_scans_every_delta_and_records_each_item_once():

    turn, posed = _scan_turn(ITEMS[:2])
    with (
        posed,
        patch_loop("record_reveals") as rec,
        patch_loop("record_unscanned") as marker,
        patch_loop("zpd_events") as zpd,
    ):
        shown = ""
        for delta in ["At n == 0 it ret", "urns 1. Each frame", " waits on the call stack."]:
            shown += delta
            services.loop.turn._LoopTurn.record_relayed(turn, shown)
    assert [c.args[1] for c in rec.call_args_list] == [["qh-base"], ["qh-stack"]]
    marker.assert_not_called()
    assert [c.kwargs["question_hashes"] for c in zpd.emit_zpd_reveal.call_args_list] == [
        ["qh-base"],
        ["qh-stack"],
    ]
    assert turn.reveal_hashes == ["qh-base", "qh-stack"]


def test_an_unreadable_scan_set_writes_one_marker_and_one_event_per_turn():
    """Minor 2: a stream meets the unreadable scan set on every delta; the turn
    writes ONE 'unscanned' marker and emits ONE unscanned zpd.reveal."""

    turn, posed = _scan_turn([], unreadable=True)
    with (
        posed as read,
        patch_loop("record_reveals") as rec,
        patch_loop("record_unscanned") as marker,
        patch_loop("zpd_events") as zpd,
    ):
        for n in range(1, 30):
            services.loop.turn._LoopTurn.record_relayed(turn, "word " * n)
        services.loop.turn._LoopTurn._record_served(turn)  # complete()'s write too
    assert read.call_count == 1  # read once per turn
    marker.assert_called_once()
    rec.assert_not_called()
    (event,) = zpd.emit_zpd_reveal.call_args_list
    assert event.kwargs["unscanned"] is True


def test_the_overflow_marker_is_written_once_per_turn():

    turn, posed = _scan_turn(ITEMS[:1], overflow=POSED)
    with (
        posed,
        patch_loop("record_reveals"),
        patch_loop("record_unscanned") as marker,
        patch_loop("zpd_events"),
    ):
        for n in range(1, 10):
            services.loop.turn._LoopTurn.record_relayed(turn, "word " * n)
    (call,) = marker.call_args_list
    assert call.kwargs["at"] == POSED


def _tok(text):
    return SaplingEvent(type="token", step="reply", message="", data={"delta": text})


def test_the_stream_scans_off_the_event_loop_before_each_chunk_goes_out():
    """(c): record_relayed runs in a worker thread, and the chunk that triggered
    it is yielded only after it returned."""

    order: list = []
    main = threading.get_ident()
    turn = MagicMock()
    turn.tier, turn.paused = "standard", False
    turn.pre_events.return_value = []
    turn.record_relayed.side_effect = lambda text: order.append(("scan", text, threading.get_ident() != main))

    async def fake(**kw):
        for d in ["Hello ", "there."]:
            yield _tok(d)
        yield SaplingEvent(type="done", step="reply", message="Complete.", data={})

    async def drain():
        async for chunk in services.loop.runner._stream_turn(turn):
            if '"token"' in chunk or "token" in str(chunk)[:40]:
                order.append(("out", len([o for o in order if o[0] == "scan"])))

    with patch_loop("ai_budget"), patch_loop("stream_structured_turn", fake):
        asyncio.run(drain())
    scans = [o for o in order if o[0] == "scan"]
    assert [s[1] for s in scans] == ["Hello ", "Hello there."]
    assert all(s[2] for s in scans)  # off the event loop's thread
    outs = [o for o in order if o[0] == "out"]
    assert outs[0][1] >= 1 and outs[1][1] >= 2  # each chunk after its own scan


def test_a_cancelled_streams_final_scan_waits_for_the_in_flight_one():
    """The turn's lock: the synchronous final scan of a cancelled stream never
    runs concurrently with a worker-thread scan still in flight."""

    turn, posed = _scan_turn(ITEMS[:1])
    inside = threading.Event()
    release = threading.Event()
    active = []
    real = services.loop.turn._LoopTurn._record_relayed

    def slow(self, text):
        active.append(text)
        assert len(active) == 1, "two scans of one turn ran at once"
        if not inside.is_set():
            inside.set()
            release.wait(5)
        real(self, text)
        active.pop()

    with (
        posed,
        patch.object(services.loop.turn._LoopTurn, "_record_relayed", slow),
        patch_loop("record_reveals"),
        patch_loop("zpd_events"),
    ):
        t = threading.Thread(target=services.loop.turn._LoopTurn.record_relayed, args=(turn, "At n == 0"))
        t.start()
        inside.wait(5)
        threading.Timer(0.05, release.set).start()
        services.loop.turn._LoopTurn.record_relayed(turn, "At n == 0 it returns 1.")  # blocks on the lock
        t.join(5)
    assert turn.reveal_hashes == ["qh-base"]


# ── minor 3: the ledger read's edge ──────────────────────────────────────────


def test_a_ledger_read_that_hits_its_row_limit_reports_an_edge():
    from learning import help_ledger

    rows = [{"question_hash": "same", "at": f"2026-09-30T0{9 - i}:00:00Z"} for i in range(8)]
    handle = MagicMock()
    handle.select.return_value = rows
    with patch("learning.help_ledger.table", return_value=handle):
        items, edge = help_ledger.ungraded_posed_window("u1", 2)  # fetch = 8 rows: the limit
    assert [h for h, _ in items] == ["same"]  # ONE distinct item among the rows read
    assert edge == datetime(2026, 9, 30, 2, tzinfo=timezone.utc)  # the oldest row read
    handle.select.return_value = rows[:3]
    with patch("learning.help_ledger.table", return_value=handle):
        _, edge = help_ledger.ungraded_posed_window("u1", 2)
    assert edge is None  # a short read left nothing out


def test_the_distinct_limit_still_reports_the_newest_left_out():
    from learning import help_ledger

    handle = MagicMock()
    handle.select.return_value = [
        {"question_hash": "c", "at": "2026-09-30T03:00:00Z"},
        {"question_hash": "b", "at": "2026-09-30T02:00:00Z"},
        {"question_hash": "a", "at": "2026-09-30T01:00:00Z"},
    ]
    with patch("learning.help_ledger.table", return_value=handle):
        items, edge = help_ledger.ungraded_posed_window("u1", 2)
    assert [h for h, _ in items] == ["c", "b"]
    assert edge == datetime(2026, 9, 30, 1, tzinfo=timezone.utc)


# ── the bound: 200 items, a 4k reply, 20-char deltas, the REAL path ──────────

#: generous CPU seconds for the whole streamed turn's scans (the first build
#: spent ~62 s on this shape; this build ~1 s)
SCAN_CPU_BUDGET_S = 10.0


def test_a_long_streamed_turn_over_200_items_stays_within_a_cpu_budget():

    rnd = random.Random(5)
    items = _random_items(params.LOOP_SCAN_POSED_MAX, rnd)
    sentences, size = [], 0
    while size < 4000:
        s = " ".join(rnd.choice(WORDS) for _ in range(rnd.randint(8, 16))) + rnd.choice([".", "?", ","])
        sentences.append(s)
        size += len(s) + 1
    text = " ".join(sentences)[:4200]
    turn, posed = _scan_turn(items)
    with (
        posed,
        patch_loop("record_reveals"),
        patch_loop("record_unscanned"),
        patch_loop("zpd_events"),
    ):
        t0 = time.process_time()
        shown = ""
        for k in range(0, len(text), 20):
            shown += text[k : k + 20]
            services.loop.turn._LoopTurn.record_relayed(turn, shown)
        services.loop.turn._LoopTurn._scan_served(turn, shown)  # complete()'s final scan
        spent = time.process_time() - t0
    assert spent < SCAN_CPU_BUDGET_S, f"{spent:.2f}s CPU"
    assert turn.reveal_hashes == ScanSet.build(items, given="").stated(text)


# ── PKG-14/15 review fix round (spec §13 A105): the window in word tokens ────

_PAD = " " + "-" * 60 + " "
_STACK = _item("qh-stack-pad", "the call stack", reference="Frames sit on the call stack.")
_FILL = "Let us think about this carefully together. " * 12


def _streamed(text, items, step):
    """What a stream finds, relaying `text` in `step`-char deltas (window_start)."""
    scan = ScanSet.build(items, given="")
    found, last, shown = set(), None, ""
    for k in range(0, len(text), step):
        shown += text[k : k + step]
        start = scan.window_start(shown, len(last)) if last and shown.startswith(last) else 0
        last = shown
        found |= set(scan.stated(shown, start=start, skip=found))
    return found


@pytest.mark.parametrize("step", [1, 64])
def test_an_ngram_padded_with_punctuation_between_its_words_is_caught_while_streaming(step):
    """Review m1: the n-gram rule reads word tokens and skips punctuation, so 60
    dashes between the words stretched the answer past a window counted in
    non-space characters — detect_leak caught it, the streamed scan did not."""
    text = _FILL + _PAD.join("Frames sit on the call stack".split()) + "."
    assert _detect_all(text, [_STACK]) == ["qh-stack-pad"]
    assert _streamed(text, [_STACK], step) == {"qh-stack-pad"}


def test_window_start_reaches_back_over_enough_word_tokens():
    scan = ScanSet.build([_STACK], given="")
    assert scan.overlap_tokens >= params.LEAK_NGRAM
    text = _FILL + _PAD.join(f"w{i}" for i in range(200))
    start = scan.window_start(text, len(text))
    words = [w for w in text[start:].split() if any(c.isascii() and c.isalnum() for c in w)]
    assert len(words) >= scan.overlap_tokens


def test_the_reviewers_probe_cases_stream_exactly_as_a_whole_text_scan():
    num = _item("qh-num", "1234567", canonical="1234567")
    frac = _item("qh-frac", "12.5", canonical="12.5")
    mc = _item(
        "qh-mc",
        "a sorted array",
        fmt="mc_reason",
        options=[
            Option(letter="A", text="a linked list"),
            Option(letter="B", text="a sorted array"),
            Option(letter="C", text="a hash map"),
        ],
        correct="B",
    )
    cases = [
        (_STACK, _FILL + "It is the" + _PAD + "call" + _PAD + "stack."),
        (_STACK, _FILL + _PAD.join("Frames sit on the call stack".split()) + "."),
        (_STACK, _FILL + "the " + "é" * 80 + " call " + "é" * 80 + " stack"),
        (num, _FILL + "The answer is one million two hundred thirty-four thousand five hundred sixty-seven."),
        (frac, _FILL + r"So $x = \dfrac{25}{2}$, which we write as $$\frac{ 25 }{ 2 }$$."),
        (mc, _FILL + "So the correct option, after weighing every single consideration we discussed, is B."),
        (mc, _FILL + "You want a sorted " + "=" * 120 + " array."),
    ]
    for item, text in cases:
        whole = set(_detect_all(text, [item]))
        for step in (1, 64):
            assert _streamed(text, [item], step) == whole, (item.question_hash, step)


def test_completes_final_scan_is_a_whole_text_scan():
    """Review m1 safety net: the turn's final text is scanned whole once at
    completion, so no windowing gap survives the turn — here a window that
    skips everything already scanned (start = upto) still ends in the hit."""

    turn, posed = _scan_turn([_STACK])
    text = _FILL + "Frames sit on the call stack."
    with (
        posed,
        patch_loop("record_reveals"),
        patch_loop("record_unscanned"),
        patch_loop("zpd_events"),
        patch.object(ScanSet, "window_start", lambda self, t, upto: upto),
    ):
        shown = ""
        for k in range(0, len(text), 3):
            shown += text[k : k + 3]
            services.loop.turn._LoopTurn.record_relayed(turn, shown)
        assert turn.reveal_hashes == []  # the broken window missed it
        services.loop.turn._LoopTurn._scan_served(turn, text, whole=True)
    assert turn.reveal_hashes == ["qh-stack-pad"]


def _complete_turn(cls):
    turn = MagicMock()
    turn.__dict__["_scan_lock"] = threading.Lock()
    turn._leak_checked.return_value = ("the reply", False)
    turn._submission_extra.return_value = {}
    turn.reveal_fallback = None
    turn.planned.level = "soft"
    turn.ceiling = 2
    return turn


def test_both_completions_scan_the_final_text_whole():

    turn = _complete_turn(services.loop.turn._LoopTurn)
    with (
        patch_loop("_update_loop_state"),
        patch_loop("save_message"),
        patch_loop("events_service"),
        patch_loop("get_check_item"),
    ):
        services.loop.turn._LoopTurn.complete(turn, "the reply", {}, [])
    turn._scan_served.assert_called_once_with("the reply", whole=True)
    opener = _complete_turn(services.loop.opener._LoopOpener)
    try:
        services.loop.opener._LoopOpener.complete(opener, "hello", {}, [])
    except Exception:  # noqa: BLE001 - the opener's later bookkeeping needs a real request; the test only asserts the scan ran
        pass  # the opener's later bookkeeping needs a real request; the scan came first
    opener._scan_served.assert_called_once_with("hello", whole=True)


# ── review m4: a scan exception never skips its window silently ──────────────


def test_a_scan_exception_writes_the_unscanned_marker_and_keeps_the_window():

    turn, posed = _scan_turn([_STACK])
    real = ScanSet.stated
    calls = []

    def flaky(self, text, *, start=0, skip=()):
        calls.append(start)
        if len(calls) == 1:
            raise RuntimeError("boom")
        return real(self, text, start=start, skip=skip)

    first = _FILL + "Frames sit on the call stack."
    with (
        posed,
        patch_loop("record_reveals") as rec,
        patch_loop("record_unscanned") as marker,
        patch_loop("zpd_events") as zpd,
        patch.object(ScanSet, "stated", flaky),
    ):
        services.loop.turn._LoopTurn.record_relayed(turn, first)
        marker.assert_called_once()  # fail closed: posed items floor to assisted (A88/A93)
        assert zpd.emit_zpd_reveal.call_args.kwargs["unscanned"] is True
        assert "_scanned_text" not in turn.__dict__  # the failed window is NOT marked scanned
        services.loop.turn._LoopTurn.record_relayed(turn, first + " Next.")
    assert calls[1] == 0  # the next scan re-reads the window the failed one lost
    assert rec.call_args.args[1] == ["qh-stack-pad"]


# ── review m3: the stream's finally never blocks the event loop ──────────────


def _stream_mock(record):
    turn = MagicMock()
    turn.tier, turn.paused = "standard", False
    turn.pre_events.return_value = []
    turn.record_relayed.side_effect = record
    return turn


def test_a_cancelled_streams_final_scan_runs_off_the_event_loop_and_still_records():

    main = threading.get_ident()
    started, release = threading.Event(), threading.Event()
    calls: list = []
    order: list = []

    def record(text):
        calls.append((text, threading.get_ident() != main))
        if len(calls) == 1:
            started.set()
        release.wait(5)  # the in-flight scan (and the lock a final scan waits on)

    turn = _stream_mock(record)

    async def fake(**kw):
        yield _tok("Frames sit")
        yield SaplingEvent(type="done", step="reply", message="Complete.", data={})

    async def main_():
        async def consume():
            async for _ in services.loop.runner._stream_turn(turn):
                pass

        task = asyncio.create_task(consume())
        await asyncio.to_thread(started.wait, 5)
        task.cancel()
        for _ in range(5):  # the loop stays free while the final scan waits
            await asyncio.sleep(0.01)
            order.append("tick")
        order.append("release")
        release.set()
        with pytest.raises(asyncio.CancelledError):
            await task

    with patch_loop("ai_budget"), patch_loop("stream_structured_turn", fake):
        asyncio.run(main_())
    assert order[:5] == ["tick"] * 5
    assert [c[0] for c in calls] == ["Frames sit", "Frames sit"]  # still recorded
    assert all(c[1] for c in calls)  # both off the event loop's thread
    turn.touch_served_at.assert_called_once()


def test_a_retracted_attempt_that_was_scanned_is_not_rescanned():

    calls: list = []
    turn = _stream_mock(lambda text: calls.append(text))

    async def fake(**kw):
        yield _tok("A")
        yield _tok("B")
        yield SaplingEvent(type="retract", step="reply", message="", data={"reason": "retry"})
        yield _tok("C")
        yield SaplingEvent(type="done", step="reply", message="Complete.", data={})

    async def drain():
        async for _ in services.loop.runner._stream_turn(turn):
            pass

    with patch_loop("ai_budget"), patch_loop("stream_structured_turn", fake):
        asyncio.run(drain())
    assert calls == ["A", "AB", "C"]  # every delta once; "AB" was scanned, so no rescan


# ── spec §13 A173 (#920): the scan reads LaTeX as it renders ─────────────────
#
# The leak detector judges a text as written AND as rendered
# (learning/tex_plain.py). A LaTeX spelling of an answer is longer than its
# plain form, and source that renders to nothing ("\phantom{…}", "\quad",
# "\text{}") is free padding, so a window measured in the source alone could be
# outrun: the window is measured in the rendering too.

@contextlib.contextmanager
def _tex_reading_off():
    """The detector and the scan with their TeX reading switched off: every
    text, key and `given` is its own rendering (the detector before A173)."""
    off = lambda text: False  # noqa: E731
    with (
        patch.object(leak_views, "differs", off),
        patch.object(leak_views, "has_tex", off),
        patch.object(leak_views, "has_math", off),
    ):
        yield


_POW = _item("qh-pow", "(x-3)^2", reference="It factors as (x-3)^2.")
_HALF = _item("qh-half", "x = 1/2", reference="Solving the equation gives x = 1/2.")
_TEX_FA = _item("qh-texfa", r"$\frac{3}{4}\pi r^{2}$", reference=r"The area is $\frac{3}{4}\pi r^{2}$.")
_MC_TEX = _item(
    "qh-mctex",
    r"$6 \cdot x^{2}$",
    reference=r"The derivative is $6 \cdot x^{2}$.",
    fmt="mc_reason",
    options=[
        Option(letter="A", text=r"$3x^{2}$"),
        Option(letter="B", text=r"$6 \cdot x^{2}$"),
        Option(letter="C", text=r"$6x^{3}$"),
    ],
    correct="B",
)
TEX_ITEMS = [*ITEMS, _POW, _HALF, _TEX_FA, _MC_TEX]
TEX_TEXTS = [
    r"Key idea: it factors as $\left(x-3\right)^{2}$. Why?",
    r"So $x = \frac{1}{2}$, or \(x = \dfrac{1}{2}\).",
    r"The area is $\tfrac{3}{4}\,\pi r^2$ here.",
    r"It is 3/4 πr^2 in plain text.",
    r"The answer is $\boxed{B}$.",
    r"I would lean \textbf{B} on this one.",
    r"You get $6x^2$, which is $6 \times x^{2}$.",
    r"The result is $\text{twelve and a half}$, or $\frac{25}{2}$, or $12.5$.",
    r"Recall $\frac{d}{dx} x^n = n x^{n-1}$ and try again.",
    r"At $n = 0$ it \textit{returns} $1$. Each frame waits on the \emph{call stack}.",
    "A JSON-eaten form: $x = \x0crac{1}{2}$ and $6 \times x^{2}$.",
    r"Unclosed: $\frac{1}{2",
    "\\",
]
TEX_GIVENS = ["", "What does factorial(0) return?", r"Simplify $\left(x-3\right)^{2}$ and solve $2x = 1$."]


@pytest.mark.parametrize("text", TEX_TEXTS)
@pytest.mark.parametrize("given", TEX_GIVENS)
def test_the_compiled_scan_states_exactly_what_detect_leak_says_on_latex(text, given):
    assert ScanSet.build(TEX_ITEMS, given=given).stated(text) == _detect_all(text, TEX_ITEMS, given)


def test_the_latex_texts_reach_the_rendered_view():
    """Not vacuous: the LaTeX spellings above are found, and only as rendered."""
    scan = ScanSet.build(TEX_ITEMS, given="")
    assert scan.stated(TEX_TEXTS[0]) == ["qh-pow"]
    assert scan.stated(TEX_TEXTS[1]) == ["qh-half"]
    assert scan.stated(TEX_TEXTS[2]) == ["qh-texfa"]
    assert scan.stated(TEX_TEXTS[3]) == ["qh-texfa"]  # a LaTeX final answer, a plain text
    assert "qh-mctex" in scan.stated(TEX_TEXTS[6])
    assert scan.stated(TEX_TEXTS[8]) == []
    with _tex_reading_off():
        blind = ScanSet.build(TEX_ITEMS, given="")
        # (TEX_TEXTS[1] is the raw view's too: strict mode's own "\\frac{1}{2}" rule)
        assert [blind.stated(TEX_TEXTS[i]) for i in (0, 2, 3)] == [[], [], []]


_TEX_PIECES = [
    r"\frac{1}{2}", r"\dfrac{25}{2}", r"$x = \frac{1}{2}$", r"\left(x-3\right)^{2}", r"$(x-3)^{2}$",
    r"\,", r"\quad", r"\text{returns}", r"\mathrm{1}", r"\cdot", r"\times", r"\pi", r"$", r"\(", r"\)",
    r"x^{2}", r"\boxed{B}", r"\textbf{B}", r"\phantom{zz}", r"{", r"}", r"\\", r"6 \cdot x^{2}",
    r"\frac{3}{4}\pi r^{2}", r"\sqrt{2}", "=", "x", "1", "12.5",
]  # fmt: skip


def _random_tex_text(rnd: random.Random, items) -> str:
    pieces = [rnd.choice(WORDS + _TEX_PIECES) for _ in range(rnd.randint(5, 60))]
    if rnd.random() < 0.6:
        pieces[rnd.randrange(len(pieces)) :] = rnd.choice(items).final_answer.split()
    return " ".join(pieces) + rnd.choice([".", "", "?"])


def test_the_compiled_scan_matches_detect_leak_on_random_latex_texts():
    rnd = random.Random(173)
    items = [*_random_items(20, rnd), _POW, _HALF, _TEX_FA, _MC_TEX, ITEMS[0], ITEMS[2]]
    for given in TEX_GIVENS:
        scan = ScanSet.build(items, given=given)
        for _ in range(40):
            text = _random_tex_text(rnd, items)
            assert scan.stated(text) == _detect_all(text, items, given), text


def test_the_overlap_is_bound_by_the_longer_of_an_answers_two_spellings():
    """A LaTeX final answer is one token as written ("frac12") and more as
    rendered ("1/2"): the overlap takes the longer, so neither view's form
    outruns the window."""
    written = _item("qh-w", r"\frac12 + \frac34 + \frac56 + \frac78", reference="x")
    assert leak._TOKEN.findall(written.final_answer) == ["frac12", "frac34", "frac56", "frac78"]
    assert form_tokens(written) == 8  # "1/2 + 3/4 + 5/6 + 7/8"
    padded = _item("qh-p", r"\mathrm{\mathbf{x}}", reference="y")
    assert form_chars(padded) == len(r"\mathrm{\mathbf{x}}")  # as written is the longer one here
    plain = (form_chars(ITEMS[0]), form_tokens(ITEMS[0]))  # an item without TeX: as before A173
    with patch("learning.served_scan._spellings", lambda text: (text,)), patch(
        "learning.served_scan._reference_spellings", lambda text: (text,)
    ):
        assert (form_chars(ITEMS[0]), form_tokens(ITEMS[0])) == plain
        assert form_tokens(written) == 4


@pytest.mark.parametrize(
    "item, spelled",
    [
        (_POW, r"$(x " + r"\phantom{aaaa bbbb cccc} " * 30 + r"- 3)^{2}$"),
        (_POW, r"$\left(x" + r" \quad" * 120 + r" - 3\right)^{2}$"),
        (_POW, r"$(" + r"\mathrm{\mathbf{" * 60 + "x" + "}}" * 60 + r" - 3)^{2}$"),
        (_POW, r"$(x " + r"\text{} \displaystyle " * 80 + r"- 3)^{2}$"),
        (_POW, r"$(x " + r"\! \, " * 300 + r"- 3)^{2}$"),
        (_POW, r"$(x " + r"\hspace{1em} \vphantom{a b c} " * 60 + r"- 3)^{2}$"),  # KaTeX shows a \label
        (_HALF, r"$x = \frac{1" + r"\, " * 200 + r"}{2}$"),
        (_HALF, r"$x " + r"\textcolor{red}{} \mathrm{} {} " * 80 + r"= \tfrac{1}{2}$"),
        (_HALF, r"$x " + r"\begin{aligned} \end{aligned} " * 40 + r"= \frac{1}{2}$"),
    ],
)
@pytest.mark.parametrize("step", [7, 64])
def test_a_latex_padded_answer_is_caught_while_streaming(item, spelled, step):
    """The answer's first token went out many deltas before its last: source
    that renders to nothing (or to one space) sits between them, more of it
    than any window counted in source words and characters reaches back over
    — detect_leak caught it, a scan windowed in the source alone did not."""
    text = _FILL + "So it is " + spelled + ". " + _FILL
    assert _detect_all(text, [item]) == [item.question_hash]
    assert _streamed(text, [item], step) == {item.question_hash}


def test_a_latex_padded_answer_is_caught_one_character_at_a_time():
    text = "So it is " + r"$(x " + r"\phantom{aaaa bbbb cccc} " * 30 + r"- 3)^{2}$" + ". Next."
    assert _streamed(text, [_POW], 1) == {"qh-pow"}


def test_a_window_measured_in_the_source_alone_is_outrun_by_latex_padding():
    """The regression this section closes, shown on the old measure: with the
    rendered view's window switched off, the padded answer is missed."""
    text = _FILL + r"So it is $(x " + r"\phantom{aaaa bbbb cccc} " * 30 + r"- 3)^{2}$." + _FILL
    assert _streamed(text, [_POW], 7) == {"qh-pow"}
    with patch.object(ScanSet, "window_start", lambda self, t, upto: self._walk_back(t, upto)):
        assert _streamed(text, [_POW], 7) == set()


def test_a_latex_answer_straddling_the_window_edge_is_caught():
    """The LaTeX answer's first half went out in one delta, its second in the
    next: the second scan's window reaches back over the whole construct."""
    scan = ScanSet.build([_POW, _HALF], given="")
    head = ("Think about the square. " * 30) + r"So it is $\left(x-3\right"
    text = head + r")^{2}$, and then $x = \frac{1}{2}$."
    assert scan.stated(head) == []
    start = scan.window_start(text, len(head))
    assert start <= head.index(r"$\left")
    assert scan.stated(text, start=start) == ["qh-half", "qh-pow"]
    # cut inside the fraction: the half-streamed unit is rendered again whole
    cut = text.index(r"\frac{1}") + len(r"\frac{1}")
    assert "qh-half" not in scan.stated(text[:cut])
    assert "qh-half" in scan.stated(text, start=scan.window_start(text, cut))


def test_the_window_of_a_latex_text_starts_no_later_than_the_source_window():
    scan = ScanSet.build(TEX_ITEMS, given="")
    rnd = random.Random(2)
    for _ in range(60):
        text = " ".join(rnd.choice(WORDS + _TEX_PIECES) for _ in range(rnd.randint(40, 400)))
        upto = rnd.randrange(len(text) + 1)
        start = scan.window_start(text, upto)
        assert 0 <= start <= scan._walk_back(text, upto) <= upto


def test_incremental_scanning_of_latex_finds_what_a_whole_text_scan_finds():
    """Soundness on LaTeX: whatever the whole-text scan states, the streamed
    scans stated by the end, at any delta size. (A stream may state MORE: a
    half-streamed construct renders differently until it closes, and what was
    served then was served.)"""
    rnd = random.Random(29)
    items = [*_random_items(30, rnd), _POW, _HALF, _TEX_FA, _MC_TEX]
    scan = ScanSet.build(items, given="")
    exact = 0
    for _ in range(12):
        pieces = [rnd.choice(WORDS + _TEX_PIECES) for _ in range(rnd.randint(40, 160))]
        for target in rnd.sample(items, 3):
            at = rnd.randrange(len(pieces))
            pieces[at:at] = target.final_answer.split()
        text = ". ".join(" ".join(pieces[i : i + 9]) for i in range(0, len(pieces), 9))
        whole = set(scan.stated(text))
        for step in (5, 20, 64):
            found: set[str] = set()
            shown, upto = "", 0
            for k in range(0, len(text), step):
                shown += text[k : k + step]
                found |= set(scan.stated(shown, start=scan.window_start(shown, upto), skip=found))
                upto = len(shown)
            assert whole <= found, (step, sorted(whole - found), text)
            exact += found == whole
    assert exact >= 24, exact  # and nearly always exactly that (36 runs)


def test_a_long_streamed_latex_turn_over_200_items_stays_within_a_cpu_budget():
    """The A101 bound on a reply written in LaTeX: 200 items, a 4k reply with
    math in every sentence, 20-char deltas, the REAL path. Both views are read
    and the text is rendered once per scan; the rules are still built once per
    turn and no item rescans the whole text."""
    rnd = random.Random(5)
    items = _random_items(params.LOOP_SCAN_POSED_MAX - 4, rnd) + [_POW, _HALF, _TEX_FA, _MC_TEX]
    math = [r"$x^{2} + \frac{a}{b}$", r"\(2\pi r\)", r"$\sqrt{n}$", r"$n \cdot \log n$", r"$\left(a+b\right)^{2}$"]
    sentences, size = [], 0
    while size < 4000:
        words = [rnd.choice(WORDS) for _ in range(rnd.randint(6, 12))]
        words.insert(rnd.randrange(len(words)), rnd.choice(math))
        s = " ".join(words) + rnd.choice([".", "?", ","])
        sentences.append(s)
        size += len(s) + 1
    text = " ".join(sentences)[:4200]
    turn, posed = _scan_turn(items)
    with (
        posed,
        patch_loop("record_reveals"),
        patch_loop("record_unscanned"),
        patch_loop("zpd_events"),
    ):
        t0 = time.process_time()
        shown = ""
        for k in range(0, len(text), 20):
            shown += text[k : k + 20]
            services.loop.turn._LoopTurn.record_relayed(turn, shown)
        services.loop.turn._LoopTurn._scan_served(turn, shown)
        spent = time.process_time() - t0
    assert spent < SCAN_CPU_BUDGET_S, f"{spent:.2f}s CPU"
    assert set(ScanSet.build(items, given="").stated(text)) <= set(turn.reveal_hashes)


# ── spec §13 A173 round 2: the math view and the fold ─────────────────────
#
# The math view reads a key across MORE source than either other view ("P V =
# n R T" for "PV = nRT", a run of thin spaces between two letters), the fold
# across a longer ASCII spelling ("infinity" for "∞"), and no raw hit is ever
# dismissed. The compiled scan stays detect_leak's twin, and its window is
# measured in every rendering, so none of these outruns it.

_GAS = _item("qh-gas", "PV = nRT", reference="The ideal gas law holds here.")
_LIM = _item("qh-lim", "x -> infinity", reference="The limit is taken as x grows.")
_PI2 = _item("qh-pi2", "pi/2", reference="The angle is a right angle.")
_TEN = _item("qh-ten", "10000", reference="It is a large number.", canonical="10000")
_RIGHT = _item("qh-right", "right", reference="Turn at the fork in the road.")
_TWO = _item("qh-two", "x = 2", reference="Isolate the variable.", canonical="2")
ROUND2_ITEMS = [*ITEMS, _GAS, _LIM, _PI2, _TEN, _RIGHT, _TWO]
ROUND2_TEXTS = [
    r"So $P V = n R T$ here.",
    r"So $P\,V = n\,R\,T$ here.",
    r"As $x \to \infty$ it grows.",
    "As x -> infinity it grows.",
    r"It is $\frac{\pi}{2}$.",
    r"It is $10\,000$ exactly.",
    r"Think about $f\left(x - 3\right)$ first.",
    r"$$a = 1 \\[2pt] b = 5$$ and then?",
    r"Try isolating $\frac{x}{2}$ first.",
    r"So $x = 2$ in the end.",
    r"So $a_n$ and $i s$ here.",
]
ROUND2_GIVENS = ["", "Solve x/2 + 3 = 4 for x.", r"Use $PV = nRT$ to find $P$."]


@pytest.mark.parametrize("text", ROUND2_TEXTS)
@pytest.mark.parametrize("given", ROUND2_GIVENS)
def test_the_compiled_scan_states_exactly_what_detect_leak_says_in_every_view(text, given):
    assert ScanSet.build(ROUND2_ITEMS, given=given).stated(text) == _detect_all(text, ROUND2_ITEMS, given)


def test_the_round_2_texts_reach_the_math_view_and_the_fold():
    """Not vacuous: what the round-2 views add, and the raw hits they keep."""
    scan = ScanSet.build(ROUND2_ITEMS, given="")
    assert scan.stated(ROUND2_TEXTS[0]) == ["qh-gas"]  # the math view
    assert scan.stated(ROUND2_TEXTS[1]) == ["qh-gas"]
    assert scan.stated(ROUND2_TEXTS[2]) == ["qh-lim"]  # the fold, on LaTeX
    assert scan.stated(ROUND2_TEXTS[3]) == ["qh-lim"]  # the fold, on plain text
    assert scan.stated(ROUND2_TEXTS[4]) == ["qh-pi2", "qh-two"]  # the 2 of π/2 shows
    assert scan.stated(ROUND2_TEXTS[5]) == ["qh-ten"]
    assert scan.stated(ROUND2_TEXTS[6]) == ["qh-right"]  # "\right" read as written, as before A173
    assert scan.stated(ROUND2_TEXTS[7]) == ["qh-two"]  # the "2" of "\\[2pt]", likewise
    # a re-spelled copy of `given`: the raw hit stands (an accepted over-match)
    assert ScanSet.build(ROUND2_ITEMS, given=ROUND2_GIVENS[1]).stated(ROUND2_TEXTS[8]) == ["qh-two"]
    assert ScanSet.build(ROUND2_ITEMS, given=ROUND2_GIVENS[1]).stated(ROUND2_TEXTS[9]) == ["qh-two"]
    with _tex_reading_off():
        blind = ScanSet.build(ROUND2_ITEMS, given="")
        assert [blind.stated(ROUND2_TEXTS[i]) for i in (0, 1, 2, 5)] == [[], [], [], []]
        assert blind.stated(ROUND2_TEXTS[6]) == ["qh-right"]  # what the detector did before


_ROUND2_PIECES = [
    *_TEX_PIECES, r"P V = n R T", r"P\,V", r"n\;R\;T", r"\to", r"\infty", "->", "infinity", "pi", r"\pi",
    r"\geq", ">=", r"10\,000", r"2\tfrac{1}{2}", r"\left(", r"\right)", r"\\[2pt]", r"\hspace{2em}",
    r"\textcolor{red}{x}", r"\mathbf{C}", "% note\n", r"\kern2mu", r"\frac{x}{2}", "x/2", "+ 3", "= 4",
]  # fmt: skip


def test_the_compiled_scan_matches_detect_leak_on_random_round_2_texts():
    rnd = random.Random(1173)
    items = [*_random_items(12, rnd), *ROUND2_ITEMS[4:], _POW, _HALF, _MC_TEX]
    for given in ROUND2_GIVENS:
        scan = ScanSet.build(items, given=given)
        for _ in range(60):
            pieces = [rnd.choice(WORDS + _ROUND2_PIECES) for _ in range(rnd.randint(5, 50))]
            if rnd.random() < 0.6:
                pieces.insert(rnd.randrange(len(pieces) + 1), rnd.choice(items).final_answer)
            text = rnd.choice(["", "$"]) + " ".join(pieces) + rnd.choice(["$.", ".", ""])
            assert scan.stated(text) == _detect_all(text, items, given), text


@pytest.mark.parametrize(
    "item, spelled",
    [
        (_GAS, r"$P" + r"\, " * 300 + r"V = n R T$"),  # thin spaces vanish in math
        (_GAS, r"$P V" + r" \; " * 200 + r"= n" + r"\! " * 200 + r"R T$"),
        (_GAS, r"$P" + r"\kern2mu " * 120 + r"V = nRT$"),
        (_TEN, r"$10" + r"\, " * 300 + r"000$"),
        (_LIM, "x -> " + r"$\phantom{abc}$ " * 60 + "infinity"),
    ],
)
@pytest.mark.parametrize("step", [7, 64])
def test_a_math_view_padded_answer_is_caught_while_streaming(item, spelled, step):
    """The math view joins letters and digits across source a student never
    sees (thin spaces, kerns): more source than any other view's window
    reaches back over — the window is measured in the math rendering too."""
    text = _FILL + "So it is " + spelled + ". " + _FILL
    assert _detect_all(text, [item]) == [item.question_hash]
    assert _streamed(text, [item], step) == {item.question_hash}


def test_the_overlap_counts_the_math_reading_of_a_key():
    """"PV = nRT" is two word tokens as written and five as the math view
    reads it ("P V =n R T "): the overlap takes the longer."""
    from learning.served_scan import _spellings

    assert "P V =n R T " in _spellings("PV = nRT")
    gas = _item("qh-gas2", "PV = nRT", reference="x")
    assert form_tokens(gas) == 5
    long_gas = _item("qh-gas3", "PV = nRT + abc", reference="x")
    assert form_tokens(long_gas) == 8  # "P V =n R T +a b c ": eight letters apart
    with patch("learning.served_scan._spellings", lambda text: (text,)), patch(
        "learning.served_scan._reference_spellings", lambda text: (text,)
    ):
        assert form_tokens(gas) == 2 and form_tokens(long_gas) == 3


def test_a_round_2_turn_streamed_over_200_items_stays_within_a_cpu_budget():
    """The A101 bound with every view live: 200 items (some of them math
    keys), a 4k reply with math, ASCII spellings and markup in every
    sentence, 20-char deltas, the REAL path."""
    rnd = random.Random(6)
    items = _random_items(params.LOOP_SCAN_POSED_MAX - 6, rnd) + ROUND2_ITEMS[4:]
    math = [
        r"$P V = n R T$", r"$x \to \infty$", r"$\left(a+b\right)^{2}$", r"$10\,000$", r"$2\tfrac{1}{2}$",
        r"$\textcolor{red}{x} \times y$", "pi/2", "x >= 3", r"$\frac{x}{2} + 3$",
    ]  # fmt: skip
    sentences, size = [], 0
    while size < 4000:
        words = [rnd.choice(WORDS) for _ in range(rnd.randint(6, 12))]
        words.insert(rnd.randrange(len(words)), rnd.choice(math))
        s = " ".join(words) + rnd.choice([".", "?", ","])
        sentences.append(s)
        size += len(s) + 1
    text = " ".join(sentences)[:4200]
    turn, posed = _scan_turn(items)
    with (
        posed,
        patch_loop("record_reveals"),
        patch_loop("record_unscanned"),
        patch_loop("zpd_events"),
    ):
        t0 = time.process_time()
        shown = ""
        for k in range(0, len(text), 20):
            shown += text[k : k + 20]
            services.loop.turn._LoopTurn.record_relayed(turn, shown)
        services.loop.turn._LoopTurn._scan_served(turn, shown)
        spent = time.process_time() - t0
    assert spent < SCAN_CPU_BUDGET_S, f"{spent:.2f}s CPU"
    assert set(ScanSet.build(items, given="").stated(text)) <= set(turn.reveal_hashes)


# ── a delta that closes a math span (CodeRabbit on #1099) ────────────────────
#
# Closing a span changes how the text BEFORE the window reads in the added
# views: a "%" comment is one only in a closed span, so "$alpha % noise …\n
# beta" reads "alpha beta" once its "$" arrives, and "$10%note\n00" reads
# "1000". The scan rescans from the opener of every span whose pairing the
# delta changed.


def _relayed(deltas, items, given=""):
    """What a stream finds, relaying `deltas` one by one (window_start); also
    checks after each delta that it found all detect_leak finds so far."""
    scan = ScanSet.build(items, given=given)
    found, shown = set(), ""
    for delta in deltas:
        last, shown = shown, shown + delta
        start = scan.window_start(shown, len(last)) if last else 0
        found |= set(scan.stated(shown, start=start, skip=found))
        assert set(_detect_all(shown, items, given)) <= found, (shown[-80:], found)
    return found


def test_a_delta_that_closes_a_math_span_rescans_from_its_opener():
    item = _item("qh-ab", "alpha beta", reference="Two words of the alphabet.")
    head = ["$alpha % " + "noise " * 30 + "\n beta ", *["filler word. "] * 200]
    assert _detect_all("".join(head), [item]) == []
    assert _detect_all("".join(head) + "$", [item]) == ["qh-ab"]
    assert _relayed([*head, "$"], [item]) == {"qh-ab"}


def test_a_closed_comment_joining_digits_is_caught_while_streaming():
    item = _item("qh-k", "1000", reference="A thousand.", canonical="1000")
    deltas = ["So $10%note\n", "00 ", *["tail word. "] * 200, "$"]
    assert _detect_all("".join(deltas), [item]) == ["qh-k"]
    assert _relayed(deltas, [item]) == {"qh-k"}


def test_a_window_without_a_span_change_stays_bounded():
    """Only a change of pairing rescans: a closed span long before the window
    is not re-read."""
    scan = ScanSet.build([_item("qh-x", "zeta potential")], given="")
    text = "$x$ " + "filler word. " * 400
    assert scan.window_start(text + "more", len(text)) > len(text) // 2


def test_seeded_fuzz_closers_that_arrive_late_are_caught():
    """An answer split by a comment (or by source the open span reads
    otherwise), long filler, then the closer: every prefix's detect_leak hits
    are found by the stream."""
    rng = random.Random(1099)
    splits = {
        "qh-ab": ("alpha", "beta"),
        "qh-k": ("10", "00"),
        "qh-pv": ("P V", "= n R T"),
    }
    items = [
        _item("qh-ab", "alpha beta", reference="Two words of the alphabet."),
        _item("qh-k", "1000", reference="A thousand.", canonical="1000"),
        _item("qh-pv", "PV = nRT", reference="The ideal gas law holds."),
    ]
    noise = ["% note", "%", " noise", r"\,", " ", "$$", "x"]
    caught = 0
    for _ in range(40):
        first, second = splits[rng.choice(list(splits))]
        middle = "".join(rng.choice(noise) for _ in range(rng.randint(0, 4)))
        deltas = [f"So ${first}{middle}\n{second} "]
        deltas += ["filler word. "] * rng.randint(30, 80)
        deltas += [rng.choice(["$", "$ end.", "$$", " x$"])]
        caught += bool(_relayed(deltas, items))
    assert caught > 10, "the fuzz never reached a closer that changes the reading"
