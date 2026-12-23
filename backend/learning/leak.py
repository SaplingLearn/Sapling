"""Deterministic answer-leak detector (spec §3.4 LEAK_NGRAM, §13 A34). Pure.

Runs BEFORE any LLM judge on every tutor turn below H6 (research "Guardrails":
the supervisor architecture's deterministic solution check). Three rules:

- ngram: any LEAK_NGRAM consecutive tokens of the reference appear
  consecutively in the emitted text (a reference shorter than LEAK_NGRAM
  tokens: its whole token run, as PKG-04's checks.leak_in_prompt compares);
- final_answer: the item's STRUCTURED final answer — check_items.final_answer
  (A34), stated by the check-item generator verbatim from its reference and
  decrypted by the caller — occurs as a run of answer tokens
  (checks.answer_tokens: numbers compared by value, whitespace, '**' as '^',
  unicode superscripts, unicode minus, multiplication signs and surrounding
  punctuation normalised), or, for a numeric item, a number with the value of
  its canonical_answer occurs: its mantissa (a sign and an e-notation exponent
  are not part of it), or its full value written in any notation (a number
  with an exponent right after it: "2.5 × 10^-3" and "2.5e-3" are 0.0025).

- option (owner decision A38, 06 gap; A38 fix round M1): for an mc_reason
  item whose caller passes `correct_option`, the key letter in an option
  context, read on an NFKC-decomposed copy with combining marks and format
  characters dropped and look-alikes folded (learning._confusables, the table
  answer_guard reads; "Ｃ", Cyrillic "С" and "C\u200b" are C):
  A38 fix round 4 replaced every word-list reading with position and
  punctuation (the only lists: the option keywords and the closed class of
  copulas/modals):
  1. keyword context — a capital letter is the pick whatever follows; a
     lowercase one only when no word follows it ("the answer is a.",
     "option a", never "It's a trap" or "Choose a function"):
     after "option", "opt.", "choice", "letter", "correct/right option",
     "pick", "choose", "select", "go with", "it's/it is/it was" (a copula
     and separators may come between), and after "answer", "key",
     "correct", "correct/right one" only with a copula/modal ("the answer
     must be A", "so the answer's C") or a punctuation separator ("answer:
     A", "answer => C") between — so "the answer I gave" and "answer A
     works" are clean; after an arrow that starts its clause or follows a
     list of letters ("A/B/C/D → C", never "x → c" or "f(x) -> c").
  2. otherwise, in default mode, only (a) a capital in brackets, quotes or
     emphasis ("(C)", "[C]", "'C'", "**C**"), (b) a capital list label "C)"
     first on its line or after a sentence's end, or (c) a clause-initial
     letter followed by a clause break (":", ".", ",", ";", a dash, the end)
     or a copula/modal ("C is right", "A seems best", "I would …", "C.").
  Never: a letter followed by "+" or "#" ("C++", "C#"), one of an
  enumeration ("(A, B, C)", "a, b or c"). No article or pronoun reading in
  default mode: rule 1 flags "It's A good idea" and "Answer: A function
  maps…" (accepted false positives: a capital after a keyword is a pick); rule 2 cannot fire on "A student…", "A base case…", "I think…",
  "What would I expect", "Plan A is the best", "vitamin C".

  `strict=True` (the grader hint, where a false positive only drops a hint)
  adds: EVERY standalone key letter, any case, except a capital "A"/"I"
  before a lowercase word or a lowercase "a"/"i" before any word outside a
  keyword context ("A base case…", "Check whether a stopping rule exists.",
  "What would I expect…" are kept); the key's ordinal position
  ("the third one", "second choice", "the 3rd option" for C);
  the correct option's text (`option_text`) as a run of answer tokens; and,
  when the answer is numeric (its canonical_answer, else the value its
  final_answer states), that value written as a number word ("seven", "one
  hundred and five", "one half", "three quarters"), a LaTeX fraction
  ("\\frac{1}{2}"), a percentage ("50%" or "fifty percent" for 0.5; a plain
  0.5 when the final answer is itself a percentage) or an equivalent fraction
  ("5/10"); and a simple inflection of a word answer or of the option text
  ("mitochondria" for "Mitochondrion": a shared stem of at least
  LEAK_STEM_MIN_CHARS characters covering at least LEAK_STEM_MIN_SHARE of the
  longer word — PKG-07 review round 3 / fix round 2). A verbal paraphrase ("linear time" for O(n)) is no token rule's
  to catch: the residual is judge_leak's.

SERVED MODE (`given=`, PKG-07 fix round 2, N1/n2): the loop tutor's served
path passes the text the model was GIVEN this turn. (1) A hit inside a run of
at least LEAK_PROVENANCE_MIN_TOKENS answer tokens copied verbatim from `given`
(the run reaching past the hit) is no leak: it reveals nothing the student
cannot see already ("3x^2" copied from the item holds a "2"). (2) Strict
mode's number-word and standalone-letter rules count only in ANSWER POSITION:
right after an answer/result/equals construction (or an option keyword), a
copula or an "=" / ":" / arrow, or standing alone as a clause ("Two."); a
number word also when it quantifies a word of `given` ("two nonzero terms"
for an item asking how many nonzero terms).
`leak_spans` returns the served-mode hits. Default mode ignores both.

VIEWS (spec §13 A173, #920). The rules above match plain-text tokens, and a
tutor that writes rendered math (KaTeX, "$…$") spells an answer in source the
student never sees: "6x^2" is no token run of "$6 \\cdot x^{2}$", "1/2" none
of "\\frac{1}{2}", "PV = nRT" none of "$P V = n R T$". So EVERY reader —
detect_leak in default, strict and served mode, leak_spans, served_rules /
served_text / served_leaked, confront_text_states_answer — judges up to
three views (learning/leak_views.py reads each), the RAW view's hits first,
then the RENDERED view's, then the MATH view's:

- RAW: the rules built from the reference, final answer and option text as
  written, against the emitted text as written (and `given` as written). This
  is the detector as it was before A173, rule for rule.
- RENDERED: the rules built from the same three as a student sees them
  rendered (learning/tex_plain.py with `marks` and `fold`: "\\frac{1}{2}" is
  "1/2", "x^{2}" is "x^2", "\\cdot" is "*", "\\pi" is "π", wrappers and
  delimiters dropped, a JSON-eaten "\\frac" read as written; an emphasised
  capital — "\\boxed{C}", "\\textbf{C}", "\\mathbf{C}", "{\\bf C}",
  "\\colorbox{yellow}{C}" — keeps its emphasis for rule 2a, as "**C**" does;
  the ASCII spellings of math are its symbols: "pi/2" is "π/2", ">=" is "≥",
  "x -> infinity" is "x → ∞"), against the emitted text and `given` read the
  same way. The fold reads plain text too: a TeX-free text or key with an
  ASCII spelling has a rendered view.
- MATH: the emitted text's math spans read as KaTeX sets them (`math=True`:
  letters apart, source and thin spaces gone — "$P V = n R T$" and
  "$PV=nRT$" are both "P V =n R T", "$10\\,000$" is "10000"), against the
  final answer and option text read the same way — a key with no math span
  as if it stood in one, but only when it LOOKS LIKE MATH (a digit or a math
  symbol, and no letter run past three letters: "PV = nRT", "2xy", "x ≥ 3";
  never "mitochondrion" or "an", so "$a_n$" never states "an") — the
  reference's own spans read as math, and `given` read as math (its spans,
  and the whole of it letters-apart) for provenance. Read only on a text
  that opens a math span. The option-letter rule is not read here: with
  letters apart every letter of a formula would stand alone.

canonical_answer and correct_option are the same in every view. The rendered
views read numbers within bounds (_MAX_VALUE_DIGITS, _MAX_EXPONENT: a longer
number is compared by its spelling only), and read a mixed number "2 1/2"
(KaTeX's "2\\tfrac{1}{2}") as its value. Each view is judged whole and alone
— its own tokens, its own provenance, its own answer position — and a hit of
a rendered view is reported in SOURCE coordinates: every rendered character
carries the span of the source unit it came from (the whole "\\frac{…}{…}"
for any character of a fraction), so the stream stops before the sentence
holding it.

Construct boundaries are token boundaries in the rendered views: adjacent
constructs ("\\frac{1}{2}\\frac{1}{2}") and a construct and the run after it
render apart, as KaTeX sets them. Inside a rendered view, a hit inside a copy
of `given` as rendered is not added (that view's own provenance: a prompt's
"$\\frac{x}{2}$" re-spelled "x/2" adds nothing); it never takes away a hit of
the raw view.

INVARIANTS.

1. EXACT SUPERSET. The raw view is the detector as it was before A173, rule
   for rule (plus the added hits of OTHER PLAIN SPELLINGS below), on the text, `given` and keys as written, and nothing takes a
   raw hit away: every verdict, detector name (the raw view's, by its
   precedence, whenever it fires), `leak_spans` span, `served_leaked` and
   `confront_text_states_answer` verdict the detector made before A173 it
   still makes. The rendered and math views only ADD hits. So source the
   student never sees still states the answer to the raw view, as it always
   did: "\\right" for the key "right", "\\times" for "time", the "2" of
   "\\\\[2pt]", "\\hspace{2em}" or "\\phantom{2}", a comment, a "\\kern" length,
   the "red" of "\\textcolor{red}{…}", and a copy of a LaTeX prompt re-spelled
   in plain text (or the reverse). These are accepted over-matches: a flagged
   turn is replaced by the rung's fixed line, a false pass reveals the
   answer, and three red-team reviews (#920) each found answers a student
   sees in source a rule had called hidden, so no raw hit is dismissed.
2. IDENTITY. When no input — the emitted text, the reference, the final
   answer, the option text, `given` — holds TeX or an ASCII or Unicode spelling
   the fold rewrites (leak_views.differs), no other view is read: verdicts and spans
   are exactly the raw view's. With an ASCII spelling but no TeX, the folded
   view only adds hits.
3. No new exception. A final answer that renders to no answer token switches
   the rendered view off for that item (the math view likewise); numbers are
   read within bounds; a missing or empty final answer is the ValueError it
   always was, raised by the raw view.

KNOWN LIMITS. The rendered views' are tex_plain's (its docstring): macro
definitions ("\\def", "\\gdef", "\\newcommand") are not expanded (the tutor's
validation refuses them); a notation and its reading in words are different
runs ("\\sqrt[3]{8}" never states "cube root of 8"), as in plain text; digits
join across a thin space in math, as on screen ("$1\\,2$" is "12"); a plain
"2 1/2" is read as a mixed number only where a rendered view is read. Two
letters in a math span stand apart ("$2xy$" holds the key "2x") and bold math
is emphasis ("$\\mathbf{A}x = b$" is a pick of A in strict mode): accepted
over-matches. A word key is matched in the math view only where the text sets
it as a word.

OTHER PLAIN SPELLINGS (#920; learning/leak_spellings.py). In every view the
final answer also counts when its words differ only by a word hyphen ("first
order reaction"), its power is said in words ("six x squared"), its compound
unit is written another way ("9.8 m s^-2") or its value is written with
another exponent form ("6.022 x 10^23", a bare "10^3"). Closed rules that only
add hits; that module states each and what it leaves alone. Unicode fractions,
slashes, superscript letters and combining accents are the fold's (tex_plain).

MODULES. The detector is split by rule; every name callers use is importable
from learning.leak: learning/leak_option.py (the option rule, WITHHELD),
learning/leak_answer.py (the final answer, its numbers in other notations,
token runs up to inflection), learning/leak_spellings.py (the final answer in
other plain spellings), learning/leak_served.py (served mode's text
preparation: answer position, provenance, `GivenText`, `ServedText`,
`served_text`), learning/leak_views.py (how each view reads a text and a
key). This module builds the rules per view and judges.

The reference is never parsed for a final answer (A34): extracting one from
free text is an unbounded heuristic, and the generator knows the answer, so
it states it. A missing or empty final_answer is a programmer error
(ValueError): callers hold only items that passed selection
(checks.is_servable).

The n-gram rule's tokens are ASCII alphanumeric runs, lowercased.

There is no stripper. A leaking served turn is never masked in place (spec
§13 A51, fix round 2 N1: the mask's position is itself the signal): the
stream stops before the sentence holding the first `leak_spans` hit, and a
final text that still leaks is replaced by the rung's fixed line
(services/loop/served.py::served_model_text). The in-place masker this module
once had (strip_leak) had no caller after that and was removed (§13 A142).
The detector still reads a literal WITHHELD marker as one masked word, so its
verdict on a text that holds one is what it always was.
"""

from __future__ import annotations

from fractions import Fraction
from typing import Literal, NamedTuple

from learning import leak_views as lv
from learning import params
from learning.checks import AnswerToken, answer_run, answer_tokens  # noqa: F401  (re-exported)
from learning.ladder import Rung
from learning.leak_answer import (  # noqa: F401  (re-exported: _TOKEN, _lemma_* for the tests)
    _MAX_EXPONENT,
    _TOKEN,
    _answer,
    _Answer,
    _answer_hits,
    _lemma_index,
    _lemma_run_hits,
    _mixed_hits,
    _Numeric,
    _numeric,
    _numeric_hits,
    _number_word_hits,
)
from learning.leak_option import WITHHELD, _option_hits, _option_rule, _OptionRule  # noqa: F401
from learning.leak_served import (  # noqa: F401  (re-exported: the served-mode API)
    GivenText,
    ServedText,
    _answer_position,
    _inside_copy,
    _quantifies_given,
    given_text,
    served_text,
    spaced_runs,
)
from learning.leak_spellings import SpacedKey, SpelledKey, spaced_hits, spaced_key, spelled_hits, spelled_key

Detector = Literal["none", "ngram", "final_answer", "option"]


class LeakVerdict(NamedTuple):
    leaked: bool
    detector: Detector


def tokens(text: str) -> list[str]:
    return [t.lower() for t in _TOKEN.findall(text)]


class _Rules(NamedTuple):
    """Everything ONE VIEW of a detect_leak / leak_spans call checks, built once per call."""

    grams: set[tuple[str, ...]]
    n: int
    answer: _Answer
    option: _OptionRule | None
    strict: bool
    option_run: tuple[str, ...]  # strict: the correct option's text as answer tokens
    numeric: _Numeric | None  # strict: the numeric answer's value
    # The rendered views (A173): numbers are read within bounds, and a mixed
    # number "2 1/2" states this value (None: the raw view, or no number).
    mixed: Fraction | None = None
    bounded: bool = False
    # The answer (and, strict, the option's text) in another plain spelling (#920)
    spelled: SpelledKey | None = None
    option_spaced: SpacedKey | None = None


def _view_rules(
    reference: str,
    final_answer: str,
    canonical_answer: str | None,
    correct_option: str | None,
    strict: bool,
    option_text: str | None,
    *,
    rendered: bool = False,
) -> _Rules:
    answer = _answer(final_answer, canonical_answer)
    option = _option_rule(correct_option)
    n, grams = _reference_grams(reference)
    option_run = answer_run(option_text) if strict and option_text else ()
    numeric = _numeric(final_answer, answer, bounded=rendered) if strict else None
    rules = _Rules(
        grams,
        n,
        answer,
        option,
        strict,
        option_run,
        numeric,
        spelled=spelled_key(final_answer, answer.magnitude),
        option_spaced=spaced_key(option_text) if option_run else None,
    )
    if not rendered:
        return rules
    return rules._replace(mixed=_mixed_target(answer, numeric), bounded=True)


def _mixed_target(answer: _Answer, numeric: _Numeric | None) -> Fraction | None:
    """The value a mixed number must have to state the answer (the rendered
    views): the strict numeric value, else the canonical magnitude."""
    if numeric is not None:
        return numeric.value
    magnitude = answer.magnitude
    if magnitude is None or (magnitude and abs(magnitude.adjusted()) > _MAX_EXPONENT):
        return None
    return Fraction(magnitude)


# ── the views (spec §13 A173; module docstring, VIEWS) ──────────────────────


def _seen(text: str) -> str:
    """`text` as the student sees it rendered (learning.leak_views.seen)."""
    return lv.seen(text)


class _ItemRules:
    """One item's rules for every view, built once per call (or per turn)."""

    __slots__ = ("raw", "tex", "plain", "_inputs", "_math")

    def __init__(self, raw: _Rules, tex: _Rules | None, plain: bool, inputs: tuple) -> None:
        self.raw = raw  # built from the reference, final answer and option text as written
        # Built from the same three as rendered; None when the rendered final
        # answer has no answer token (that view then finds nothing — never a
        # new ValueError).
        self.tex = tex
        # None of the three holds TeX or an ASCII spelling the fold rewrites:
        # `tex` reads them as `raw` does (with the rendered views' number
        # bounds), so on a text that is its own rendering it is not read.
        self.plain = plain
        self._inputs = inputs
        self._math: _Rules | None | bool = False  # built on first use

    @property
    def math(self) -> _Rules | None:
        """The math view's rules (built on first use; None when its final
        answer reads to no token). No option-letter rule: letters stand apart
        in a math span, so every letter of a formula would be a standalone one."""
        if self._math is False:
            reference, final_answer, canonical_answer, strict, option = self._inputs
            try:
                self._math = _view_rules(
                    lv.math_seen(reference),
                    lv.math_key(final_answer),
                    canonical_answer,
                    None,
                    strict,
                    lv.math_key(option) if option else None,
                    rendered=True,
                )
            except ValueError:
                self._math = None
        return self._math  # type: ignore[return-value]


def _rules(
    reference: str,
    final_answer: str,
    canonical_answer: str | None,
    correct_option: str | None,
    strict: bool,
    option_text: str | None,
) -> _ItemRules:
    raw = _view_rules(reference, final_answer, canonical_answer, correct_option, strict, option_text)
    option = option_text if strict and option_text else None  # read in strict mode only
    inputs = (reference, final_answer, canonical_answer, strict, option)
    if not (lv.differs(reference) or lv.differs(final_answer) or lv.differs(option)):
        tex = raw._replace(mixed=_mixed_target(raw.answer, raw.numeric), bounded=True)
        return _ItemRules(raw, tex, True, inputs)
    try:
        tex = _view_rules(
            _seen(reference),
            _seen(final_answer),
            canonical_answer,
            correct_option,
            strict,
            _seen(option) if option else None,
            rendered=True,
        )
    except ValueError:
        tex = None
    return _ItemRules(raw, tex, False, inputs)


def _spaced_hits(
    text: str, toks: list[AnswerToken], rules: _Rules, memo: dict
) -> list[tuple[int, int, Detector]]:
    """The final answer's and the option text's word-hyphen variants (leak_spellings)."""
    keys = [("final_answer", rules.spelled.spaced if rules.spelled else None), ("option", rules.option_spaced)]
    return [
        (a, b, detector)
        for detector, key in keys
        if key is not None
        for a, b in spaced_hits(text, toks, key, strict=rules.strict, memo=memo)
    ]


def _spaced_words(toks: list[AnswerToken], hit: tuple[int, int, Detector]) -> int:
    """How many words a word-hyphen hit spans. Two ("read only" for "read-only")
    turn up by chance, and a served hit is recorded as help on the item, so
    served mode keeps those in answer position only."""
    return sum(1 for t in toks if hit[0] <= t.start < hit[1] and t.value != "-")


def _final_hits(text: str, toks: list[AnswerToken], rules: _Rules) -> list[tuple[int, int]]:
    hits = _answer_hits(toks, rules.answer) + _mixed_hits(text, toks, rules.mixed)
    if rules.spelled is not None:
        hits += spelled_hits(text, toks, rules.spelled)
    if rules.strict:
        hits += _numeric_hits(text, toks, rules.numeric, bounded=rules.bounded)
        hits += _lemma_run_hits(toks, rules.answer.run)
    return hits


def _option_text_hits(
    toks: list[AnswerToken], rules: _Rules, index: dict[str, list[int]] | None = None
) -> list[tuple[int, int]]:
    # option_run is set in strict mode only, so its inflections count too
    return _lemma_run_hits(toks, rules.option_run, index)


def _ngrams(seq: list[str], n: int) -> set[tuple[str, ...]]:
    return {tuple(seq[i : i + n]) for i in range(len(seq) - n + 1)} if n > 0 else set()


def _reference_grams(reference: str) -> tuple[int, set[tuple[str, ...]]]:
    """(n, the reference's n-grams) with n = LEAK_NGRAM; a shorter reference is
    one gram, its whole token run (else a short reference could never leak)."""
    ref = tokens(reference)
    n = min(params.LEAK_NGRAM, len(ref))
    return n, _ngrams(ref, n)


def confront_text_states_answer(
    text: str,
    *,
    final_answer: str,
    canonical_answer: str | None = None,
    correct_option: str | None = None,
    option_text: str | None = None,
) -> bool:
    """PKG-10 fix round 4 (spec §13 A77): whether an item-drafted wrong-reason
    text states the answer — the ONE decision behind both the drafting lint
    (checks._wrong_text_answer_reasons refuses such a draft) and the
    confrontation line (routes' _LoopTurn._confront_line withholds it while the
    answer is unreleased), so what is stored is exactly what can be served.

    detect_leak's strict final-answer and option rules with no reference and no
    provenance of any kind: the answer anywhere, number words, fractions and
    other notations included, and the correct option's letter / text — fail
    closed. Round 4's "the <value the prompt shows>" exemption was removed in
    round 5 (R5-1): the same shape primes the answer ("Treats the 2 as the
    final value."), so such a reason is re-drafted. The reference's n-grams are not read:
    a wrong reason shares the concept's vocabulary with the reference ("the
    derivative of the inner function") without stating the answer, and the
    tutor reply the line primes is leak-checked on its own."""
    rules = _rules("", final_answer, canonical_answer, correct_option, True, option_text)
    if _states_hits(text, rules.raw):
        return True
    return any(_states_hits(*view) for view in _other_views(text, lv.views_of(text), rules))


def _states_hits(text: str, rules: _Rules) -> list[tuple[int, int, Detector]]:
    """One view of `confront_text_states_answer`: the strict option and final-answer rules' hits."""
    toks = answer_tokens(text)
    option = _option_hits(text, rules.option, strict=True) + _option_text_hits(toks, rules)
    return [(a, b, "option") for a, b in option] + [
        (a, b, "final_answer") for a, b in _final_hits(text, toks, rules)
    ] + _spaced_hits(text, toks, rules, {})


def _rendered_view(st: ServedText, rules: _ItemRules) -> tuple[ServedText, _Rules] | None:
    """The rendered view of a served check: (the prepared text as rendered,
    that view's rules). None when it is the raw view over again (the text,
    `given` and the rules' inputs are their own renderings) or finds nothing
    (`rules.tex`)."""
    if rules.tex is None:
        return None
    if st.tex is not None:
        return st.tex, rules.tex
    return None if rules.plain else (st, rules.tex)


def _mapped(hits: list[tuple[int, int, Detector]], view: ServedText) -> list[tuple[int, int, Detector]]:
    """A rendered view's hits, their spans mapped back to the SOURCE."""
    origin = view.origin
    if origin is None:
        return hits
    return [(origin[a][0], origin[b - 1][1], d) for a, b, d in hits if b > a]


def _rendered_hits(st: ServedText, rules: _ItemRules) -> list[tuple[int, int, Detector]]:
    """The rendered view's served-mode hits, their spans in the SOURCE."""
    view = _rendered_view(st, rules)
    return [] if view is None else _mapped(_view_hits(*view), view[0])


def _math_hits(st: ServedText, rules: _ItemRules) -> list[tuple[int, int, Detector]]:
    """The math view's served-mode hits, their spans in the SOURCE."""
    if st.math is None or rules.math is None:
        return []
    return _mapped(_view_hits(st.math, rules.math), st.math)


def _raw_hits(st: ServedText, rules: _ItemRules) -> list[tuple[int, int, Detector]]:
    """The raw view's served-mode hits: the detector before A173's."""
    return _view_hits(st, rules.raw)


def _served_hits_on(st: ServedText, rules: _ItemRules) -> list[tuple[int, int, Detector]]:
    """`_served_hits` on a prepared text: every view's hits (the raw view's
    first), every span in the source text."""
    return _raw_hits(st, rules) + _rendered_hits(st, rules) + _math_hits(st, rules)


def _view_hits(st: ServedText, rules: _Rules) -> list[tuple[int, int, Detector]]:
    """One view's hits on its prepared text: every rule's hits in served mode,
    labelled with their detector: copies of `given` dropped, strict number words
    and standalone letters kept only in answer position."""
    text = st.text
    hits: list[tuple[int, int, Detector]] = []
    n = rules.n
    words = st.words
    if rules.grams and n > 0:
        if n not in st.ngram_sets:
            st.ngram_sets[n] = _ngrams(words, n)
        if not rules.grams.isdisjoint(st.ngram_sets[n]):  # the spans only on a hit
            hits += [
                (st.ascii_spans[i][0], st.ascii_spans[i + n - 1][1], "ngram")
                for i in range(len(words) - n + 1)
                if tuple(words[i : i + n]) in rules.grams
            ]
    toks = st.toks
    final = _answer_hits(toks, rules.answer) + _mixed_hits(text, toks, rules.mixed, st.memo)
    if rules.spelled is not None:
        final += spelled_hits(text, toks, rules.spelled, st.memo)
    if rules.strict:
        final += _numeric_hits(
            text, toks, rules.numeric, words=False, bounded=rules.bounded, memo=st.memo
        )
        final += _lemma_run_hits(toks, rules.answer.run, st.lemma_index)
        final += [
            (a, b)
            for a, b in _number_word_hits(text, rules.numeric, st.number_words)
            if _answer_position(text, a, b) or _quantifies_given(text, b, st.given_words)
        ]
    hits += [(a, b, "final_answer") for a, b in final]
    option = _option_hits(
        text, rules.option, strict=rules.strict, gate=_answer_position, folded=st.folded
    )
    option += _option_text_hits(toks, rules, st.lemma_index)
    hits += [(a, b, "option") for a, b in option]
    hits = [h for h in hits if not _inside_copy((h[0], h[1]), st.runs)]
    respelled = _spaced_hits(text, toks, rules, st.memo)
    if respelled:
        runs = spaced_runs(st)
        hits += [
            h
            for h in respelled
            if not _inside_copy((h[0], h[1]), runs)
            and (_spaced_words(toks, h) > 2 or _answer_position(text, h[0], h[1]))
        ]
    return hits


def _served_hits(text: str, rules: _ItemRules, given: str) -> list[tuple[int, int, Detector]]:
    """Every rule's hits in served mode (`_served_hits_on` of the prepared text)."""
    return _served_hits_on(served_text(text, given), rules)


def served_rules(
    *,
    reference: str,
    final_answer: str,
    canonical_answer: str | None = None,
    correct_option: str | None = None,
    option_text: str | None = None,
) -> _ItemRules:
    """The strict served-mode rules of one item, built once (PKG-14, spec §13
    A101) — the rules `detect_leak(strict=True, given=…)` builds per call, for
    every view.
    ValueError exactly where detect_leak raises (no final answer, a bad
    correct_option)."""
    return _rules(reference, final_answer, canonical_answer, correct_option, True, option_text)


def served_leaked(st: ServedText, rules: _ItemRules) -> bool:
    """`detect_leak(..., strict=True, given=…).leaked` below H6, on a prepared
    text and prebuilt rules: the same hits, so the same verdict (a view is
    read only when the ones before it find nothing)."""
    return bool(_raw_hits(st, rules) or _rendered_hits(st, rules) or _math_hits(st, rules))


def leak_spans(
    *,
    emitted: str,
    reference: str,
    final_answer: str,
    given: str,
    canonical_answer: str | None = None,
    correct_option: str | None = None,
    strict: bool = False,
    option_text: str | None = None,
) -> list[tuple[int, int]]:
    """Served mode: the sorted spans of `emitted` that state the item's answer
    — every rule's hits, minus copies of `given` and (strict) number words and
    standalone letters outside answer position."""
    rules = _rules(reference, final_answer, canonical_answer, correct_option, strict, option_text)
    return sorted({(a, b) for a, b, _ in _served_hits(emitted, rules, given)})


def detect_leak(
    *,
    reference: str,
    emitted: str,
    rung: Rung,
    final_answer: str,
    canonical_answer: str | None = None,
    correct_option: str | None = None,
    strict: bool = False,
    option_text: str | None = None,
    given: str | None = None,
) -> LeakVerdict:
    """Every parameter is keyword-only (A38 fix round, m6): detect_leak and
    leak_spans name `reference` and `emitted` in opposite orders, so a
    positional call could swap them silently. `reference` is the item's
    decrypted reference answer. `rung` is the rung the text is served at; at
    H6 the reference is the content (under gates.h6_allowed), so nothing is a
    leak. `final_answer` is the item's decrypted check_items.final_answer and
    `canonical_answer` its decrypted numeric canonical_answer (None for a free
    item). `correct_option` is an mc_reason item's key letter (None otherwise:
    the option rule is off). `strict` is the grader hint's mode (see the
    module docstring): any standalone key letter, `option_text` (the correct
    option's text; ignored unless strict) and a numeric answer's other
    notations leak too. `given` switches on served mode (the module docstring:
    provenance and answer position). ValueError on a missing or empty
    final_answer, or a correct_option that is not one letter, at every rung."""
    rules = _rules(reference, final_answer, canonical_answer, correct_option, strict, option_text)
    if Rung(rung) >= Rung.H6:
        return LeakVerdict(False, "none")
    if given is not None:  # served mode (module docstring)
        st = served_text(emitted, given)
        return (
            _first_detector(_raw_hits(st, rules))
            or _first_detector(_rendered_hits(st, rules))
            or _first_detector(_math_hits(st, rules))
            or _CLEAN
        )
    verdict = _view_verdict(emitted, rules.raw)
    if verdict.leaked:
        return verdict
    for view in _other_views(emitted, lv.views_of(emitted), rules):
        verdict = _view_verdict(*view)
        if verdict.leaked:
            return verdict
    return _CLEAN


_CLEAN = LeakVerdict(False, "none")


def _other_views(text: str, views: lv.TextViews, rules: _ItemRules):
    """Outside served mode: (text, rules) of the rendered view, then of the
    math view — each only where it can find what the views before it cannot.
    A generator: the math view's rules are built only when it is reached."""
    if rules.tex is not None:
        if views.seen is not None:
            yield views.seen.text, rules.tex
        elif not rules.plain:
            yield text, rules.tex
    if views.math is not None and rules.math is not None:
        yield views.math.text, rules.math


def _first_detector(hits: list[tuple[int, int, Detector]]) -> LeakVerdict | None:
    """The verdict of one view's hits, by the rules' precedence; None for no hit."""
    found = {d for _, _, d in hits}
    for detector in ("ngram", "final_answer", "option"):
        if detector in found:
            return LeakVerdict(True, detector)
    return None


def _view_verdict(emitted: str, rules: _Rules) -> LeakVerdict:
    """One view of a check outside served mode, the rules in their precedence."""
    if rules.grams & _ngrams(tokens(emitted), rules.n):
        return LeakVerdict(True, "ngram")
    toks = answer_tokens(emitted)
    respelled = _spaced_hits(emitted, toks, rules, {})
    if _final_hits(emitted, toks, rules) or any(d == "final_answer" for _, _, d in respelled):
        return LeakVerdict(True, "final_answer")
    if _option_hits(emitted, rules.option, strict=rules.strict) or _option_text_hits(toks, rules) or respelled:
        return LeakVerdict(True, "option")
    return LeakVerdict(False, "none")
