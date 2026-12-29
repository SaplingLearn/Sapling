"""PKG-14 final fix round (spec §13 A101; focused review M2 + minor 1): the
served-text scan of one tutor turn, compiled ONCE per turn.

A93 scans every served tutor text, as it is relayed, against every item posed
to the student and not yet graded (up to LOOP_SCAN_POSED_MAX), so an answer the
tutor states is recorded as help before the next chunk goes out. The first
build re-ran `detect_leak` per item per scan over the WHOLE text so far —
tokenising the text, the given text and every item's rules again each time —
which the review measured at ~62 s of event-loop time for 200 items and a 4.3k
reply. Here:

- (a) every item's strict served-mode rules are built ONCE per turn
  (`leak.served_rules`); the given text's provenance grams once per turn;
- (b) a scan reads only the new suffix plus an OVERLAP (`window_start`): it
  reaches back over twice the longest answer form among the items in WORD
  TOKENS (at least LEAK_NGRAM; A105 — the rules read tokens and skip
  punctuation, so padding between the words cannot outrun it), then twice the
  longest form in non-space characters (so stretched whitespace cannot outrun
  it), the served-mode
  answer-position look-back (LEAK_POSITION_WINDOW_CHARS) and
  LOOP_SCAN_CONTEXT_CHARS more, then snaps back to the start of that sentence
  (a genuine clause start, so the cut adds no spurious "clause-initial" hit) or,
  failing a sentence end within LOOP_SCAN_CONTEXT_CHARS, to a word boundary;
- the text-only work (tokens, copied runs, number words, the folded copy) is
  done once per scanned window (`leak.served_text`), shared by every item;
- an item already stated this turn is not scanned again (it is recorded).

Same verdicts: `served_leaked` is `detect_leak(strict=True, given=…)` below H6
on the same rules and the same text (tests pin the equivalence). An item whose
rules cannot be built (`detect_leak` would raise) counts as stated — fail
closed on the evidence side; an item that states no final answer is skipped (a
key-held one, A124, is still scanned: it may have been posed before its hold).
The window can only ADD hits at its edge relative to a whole-text scan (a cut copy run, an
enumeration cut short) — never drop one shorter than the overlap — and the
turn's final text is scanned WHOLE once more at completion (`_LoopTurn.complete`,
A105), so no windowing gap survives the turn.

LaTeX (spec §13 A173, #920). The detector judges every text in up to three
views (leak.py VIEWS: as written, as rendered, and its math spans as math;
learning/leak_views.py), and a LaTeX spelling of an answer is longer than its
plain form: "\\left(x-3\\right)^{2}" for "(x-3)^2", "$P\\,V = n\\,R\\,T$" for
"PV = nRT", "x -> infinity" for "x → ∞"; and source that renders to nothing
("\\phantom{…}", "\\quad", "\\text{}", "\\!", a thin space in math) is free
padding between two answer tokens. A window counted in the source alone could
be outrun. So for a text with a rendering (it holds TeX or an ASCII spelling
the fold rewrites, `leak_views.differs`):

- the overlap is bound by the longest of each answer form's spellings — as
  written, as rendered and as the math view reads it ("PV = nRT" is five word
  tokens there) — in tokens and in non-space characters (`form_tokens`,
  `form_chars`);
- `window_start` makes the same walk in EACH rendering (the rendered and the
  math one), from its first character that comes from source past the part
  already scanned, and starts the window at the earliest of the starts.
  Appending text does not change the rendering of what was already scanned,
  except in the lexeme at the old end (a control word a later letter extends),
  which the reach covers: a construct still open at the old end (a
  half-streamed "\\frac{1}{", an unclosed brace) is one unit whose span
  reaches past it, so it counts as new;
- `stated` renders the WHOLE text once and hands the detector the slices of
  those renderings the window covers (`_window`) — never a re-reading of a
  cut source, which would read the tail of a cut "\\frac{x}{2}" as "x2", or
  re-pair its math spans. The raw view reads the window as written, exactly
  as before A173, so the scan stays `detect_leak(strict=True, given=…)`'s
  twin.

A text with no rendering takes none of these steps: its window and its scan
are exactly as before. The cost on a LaTeX text is one rendering of the text
per view per scan (linear, about a millisecond each for a 4k reply) and the
other views' pass per item still unstated; the rules are still built once per
turn (the math view's on first use), and the numbers a window writes are read
once per window for every item (`leak.ServedText.memo`). One open construct
holds the window at its start while it stays open (a "\\frac{" whose
numerator runs for a page is rescanned whole on every delta until it closes):
sound, and slow only for that malformed reply."""

from __future__ import annotations

import re
from bisect import bisect_left, bisect_right
from dataclasses import dataclass, field

from learning import leak, params
from learning.checks import states_final_answer
from learning import leak_views
from learning.leak_views import TextViews
from learning.tex_plain import Detexed, has_math
from learning.tex_spans import math_spans

_SENTENCE_END = re.compile(r"[.?!][\"'”’)\]]*\s+|\n+")


def _option_text(item) -> str | None:
    """The text of an mc_reason item's correct option (services.loop.guard.option_text)."""
    for option in getattr(item, "options", None) or []:
        if option.letter == getattr(item, "correct_option", None):
            return option.text
    return None


def _nonspace(text: str | None) -> int:
    return sum(1 for ch in text or "" if not ch.isspace())


def _ngram_chars(reference: str | None) -> int:
    """The most non-space characters any LEAK_NGRAM consecutive reference tokens
    span (the n-gram rule's longest form; a shorter reference: all of it)."""
    spans = [(m.start(), m.end()) for m in leak._TOKEN.finditer(reference or "")]
    if not spans:
        return 0
    n = min(params.LEAK_NGRAM, len(spans))
    return max(
        _nonspace(reference[spans[i][0] : spans[i + n - 1][1]]) for i in range(len(spans) - n + 1)
    )


def _tokens(text: str | None) -> int:
    return len(leak._TOKEN.findall(text or ""))


def _spellings(text: str | None) -> tuple[str | None, ...]:
    """The spellings of a key (final answer, option text) the views of the
    rules are built from (spec §13 A173): as written, as rendered and as the
    math view reads it."""
    return (text, leak_views.seen(text), leak_views.math_key(text)) if text is not None else (text,)


def _reference_spellings(text: str | None) -> tuple[str | None, ...]:
    """The same for a reference (the math view reads only its own spans as math)."""
    return (text, leak_views.seen(text), leak_views.math_seen(text)) if leak_views.differs(text) else (text,)


def form_tokens(item) -> int:
    """The longest answer form of `item` in WORD TOKENS (spec §13 A105): its
    final answer, canonical answer, correct option text, or a reference n-gram
    (LEAK_NGRAM tokens; a shorter reference: all of it) — as written or as
    rendered (A173), whichever is longer. The rules match word tokens and skip
    punctuation, so this — not characters — is what a padded answer cannot
    outrun."""
    return max(
        max(_tokens(form) for form in _spellings(getattr(item, "final_answer", None))),
        _tokens(getattr(item, "canonical_answer", None)),
        max(_tokens(form) for form in _spellings(_option_text(item))),
        max(
            min(params.LEAK_NGRAM, _tokens(form))
            for form in _reference_spellings(getattr(item, "reference_answer", None))
        ),
    )


def _word_char(ch: str) -> bool:
    return ch.isascii() and ch.isalnum()


def form_chars(item) -> int:
    """The longest answer form of `item` any served-mode rule matches, in
    non-space characters: its final answer, canonical answer, correct option
    text, or a reference n-gram — as written or as rendered (A173)."""
    return max(
        max(_nonspace(form) for form in _spellings(getattr(item, "final_answer", None))),
        _nonspace(getattr(item, "canonical_answer", None)),
        max(_nonspace(form) for form in _spellings(_option_text(item))),
        max(_ngram_chars(form) for form in _reference_spellings(getattr(item, "reference_answer", None))),
    )


def _span_start(span: tuple[int, int]) -> int:
    return span[0]


def _span_end(span: tuple[int, int]) -> int:
    return span[1]


@dataclass
class ScanSet:
    """One turn's scan set, compiled: (question_hash, rules | None) per item that
    states a final answer — None when the rules cannot be built (always stated) — the given
    text's provenance data, and the overlap a windowed scan keeps."""

    entries: list[tuple[str, object | None]]
    given: leak.GivenText
    overlap: int
    hashes: list[str] = field(default_factory=list)
    #: A105: the word tokens a window reaches back over before the char overlap
    overlap_tokens: int = 2 * params.LEAK_NGRAM
    #: A173: the text rendered last (`_rendering`): `window_start` and `stated`
    #: read the same text one after the other, and it is rendered once
    _rendered: tuple[str, TextViews] | None = field(default=None, repr=False, compare=False)

    @classmethod
    def build(cls, items, *, given: str) -> ScanSet:
        entries: list[tuple[str, object | None]] = []
        longest = 0
        longest_tokens = params.LEAK_NGRAM
        for item in items or []:
            if not states_final_answer(item):
                continue
            try:
                rules = leak.served_rules(
                    reference=item.reference_answer,
                    final_answer=item.final_answer,
                    canonical_answer=item.canonical_answer,
                    correct_option=item.correct_option,
                    option_text=_option_text(item),
                )
            except (ValueError, TypeError):
                rules = None  # detect_leak would raise: counts as stated (fail closed)
            entries.append((item.question_hash, rules))
            try:
                longest = max(longest, form_chars(item))
                longest_tokens = max(longest_tokens, form_tokens(item))
            except (TypeError, AttributeError):
                longest = max(longest, params.LEAK_POSITION_WINDOW_CHARS)
        overlap = 2 * longest + params.LEAK_POSITION_WINDOW_CHARS + params.LOOP_SCAN_CONTEXT_CHARS
        return cls(
            entries,
            leak.given_text(given or ""),
            overlap,
            [h for h, _ in entries],
            overlap_tokens=2 * longest_tokens,
        )

    def _rendering(self, text: str) -> TextViews | None:
        """`text`'s renderings (the leak detector's rendered and math views,
        A173), None when it is its own (no TeX, no ASCII spelling the fold
        rewrites). Rendered whole — the rendering of a window is a slice of
        it, never a re-reading of a cut source — and once per text."""
        if not leak_views.differs(text):
            return None
        cached = self._rendered
        if cached is None or cached[0] is not text and cached[0] != text:
            cached = self._rendered = (text, leak_views.text_views(text))
        return cached[1]

    def window_start(self, text: str, upto: int) -> int:
        """Where a scan of `text` that has already scanned `text[:upto]` starts:
        back from `upto` over `overlap_tokens` words (A105: the rules match word
        tokens and skip punctuation, so an answer padded with punctuation
        between its words is measured as the rules read it), then `overlap`
        more non-space characters (the answer-position look-back and the
        context), then back to the start of that sentence (a sentence end
        within LOOP_SCAN_CONTEXT_CHARS before it), else to a word boundary.
        0 when the text is shorter.

        A "word" is a whitespace-delimited run holding an ASCII letter or digit:
        every such run holds at least one rule token, so the count never
        exceeds the tokens passed (the window is never too short).

        A173: a text with a rendering is measured in EVERY view. The rendered
        and math views' rules read the renderings, where a LaTeX spelling is
        as short as its plain form ("\\left(x-3\\right)^{2}" is "(x-3)^2"),
        what shows nothing ("\\phantom{…}", "\\quad", "\\text{}", a thin
        space in math) is not there and an ASCII spelling is one symbol
        ("infinity" is "∞") — so the same walk is made in each rendering, from
        its first character that comes from source past `upto`, and the
        window starts at the EARLIEST of the starts (a rendered one mapped to
        its source unit, then snapped as above). Source that renders to
        nothing cannot outrun it.

        A delta that changes the pairing of a math span opened before `upto`
        (it closes an open span, or ends its paragraph) changes how the text
        before the window reads in those views: a "%" comment is one only in
        a closed span. The walk then also starts from that span's opener
        (`_repaired`), so its whole reading is scanned again."""
        start = min(self._walk_back(text, upto), self._repaired(text, upto))
        views = self._rendering(text)
        if views is None:
            return start
        for rendering in (views.seen, views.math):
            if rendering is None or not rendering.spans:
                continue
            # every rendered character from here on comes from a source unit
            # that ends past `upto`; those before it were rendered the same way
            # last time (but for the lexeme at the old end, inside the reach)
            new = bisect_right(rendering.spans, upto, key=_span_end)
            k = self._walk_back(rendering.text, new)
            if k < len(rendering.spans) and rendering.spans[k][0] < start:
                start = self._snap(text, rendering.spans[k][0])
        return start

    def _repaired(self, text: str, upto: int) -> int:
        """Where a scan must start again because text[upto:] changed the
        pairing of a math span opened before `upto`: the walk back from that
        span's opener; `upto` when no such span changed (a bounded window)."""
        if upto <= 0 or upto >= len(text) or not has_math(text):
            return upto
        before = [(s.opener, s.closer, s.closed) for s in math_spans(text[:upto])]
        after = [(s.opener, s.closer, s.closed) for s in math_spans(text)]
        k = 0
        while k < len(before) and k < len(after) and before[k] == after[k]:
            k += 1
        openers = [spans[k][0][0] for spans in (before, after) if k < len(spans)]
        first = min(openers, default=upto)
        return self._walk_back(text, first) if first < upto else upto

    def _walk_back(self, text: str, upto: int) -> int:
        """`window_start` in one view: the reach, then the snap."""
        return self._snap(text, self._reach(text, upto))

    def _reach(self, text: str, upto: int) -> int:
        """Back from `upto` over `overlap_tokens` words, then `overlap` non-space characters."""
        i = min(max(upto, 0), len(text))
        words, in_word = 0, False
        while i > 0 and words < self.overlap_tokens:
            i -= 1
            ch = text[i]
            if ch.isspace():
                if in_word:
                    words += 1
                in_word = False
            elif _word_char(ch):
                in_word = True
        if in_word and i == 0:
            words += 1
        seen = 0
        while i > 0 and seen < self.overlap:
            i -= 1
            if not text[i].isspace():
                seen += 1
        return i

    @staticmethod
    def _snap(text: str, i: int) -> int:
        """Back from `i` to the start of its sentence (a sentence end within
        LOOP_SCAN_CONTEXT_CHARS before it), else to a word boundary."""
        if i <= 0:
            return 0
        lo = max(0, i - params.LOOP_SCAN_CONTEXT_CHARS)
        last = None
        for m in _SENTENCE_END.finditer(text, lo, i):
            last = m
        if last is not None:
            return last.end()
        while i > 0 and not text[i - 1].isspace():
            i -= 1
        return i

    def stated(self, text: str, *, start: int = 0, skip=()) -> list[str]:
        """The sorted hashes of the items `text[start:]` states (strict served
        mode, below H6), skipping the hashes in `skip` (already stated)."""
        todo = [(h, r) for h, r in self.entries if h not in skip]
        if not todo or not text:
            return []
        prepared = leak.served_text(text[start:], self.given, views=self._window(text, start))
        out = set()
        for qh, rules in todo:
            try:
                hit = rules is None or leak.served_leaked(prepared, rules)
            except (ValueError, TypeError):
                hit = True  # an item the check raises on counts as stated (fail closed)
            if hit:
                out.add(qh)
        return sorted(out)

    def _window(self, text: str, start: int) -> TextViews | None:
        """The renderings of the window `text[start:]` (A173): each the slice
        of the WHOLE text's rendering that comes from source at or after
        `start`. None when the text is its own rendering."""
        views = self._rendering(text)
        if views is None or start <= 0:
            return views
        return TextViews(_slice(views.seen, start), _slice(views.math, start))


def _slice(rendering: Detexed | None, start: int) -> Detexed | None:
    """The part of a rendering that comes from source at or after `start`,
    begun at a word boundary of the rendering (a control word swallows the
    space after it, so a source word boundary may fall inside a rendered word:
    "2\\pi r" is "2πr"). Spans are relative to the window; what the
    word boundary adds from before it is clamped to its start."""
    if rendering is None:
        return None
    k = bisect_left(rendering.spans, start, key=_span_start)
    while k > 0 and not rendering.text[k - 1].isspace():
        k -= 1
    spans = [(max(a - start, 0), max(b - start, 0)) for a, b in rendering.spans[k:]]
    return Detexed(rendering.text[k:], spans)
