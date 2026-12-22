"""Math markup in the loop tutor's turn (spec §13 A174). Pure: stdlib only —
no LLM, no I/O, nothing else of learning/ (turn_shape imports it).

The tutor writes LaTeX on every turn: inline `$…$` and display `$$…$$`, the
two delimiters the frontend typesets (remark-math). Three things follow.

`math_spans` finds the CLOSED spans the way the frontend does: a run of
dollars opens unless a backslash escapes it (`\\$` is a currency dollar), the
next run of the same length closes it, and an inline span never crosses a
blank line. A closed span is atomic for the turn's sentence splitter and
streamed prefix (turn_shape) and for the leak cut (services/loop/guard.py):
`mask_math` blanks it out, so punctuation inside math ends no sentence and is
no cut point. `MathSpans.open_at` is the delimiter of a span the text has not
closed yet: a streamed partial is never shown past it.

`repair_escapes` undoes JSON's reading of a LaTeX backslash. The turn is a
JSON object, and a backslash the model wrote ONCE inside a JSON string was
read as a JSON escape: `\\frac` arrives as FORM FEED + "rac", `\\beta` as
BACKSPACE + "eta", `\\text` as TAB + "ext", `\\right` as CR + "ight", `\\neq`
as LF + "eq". (A backslash before any other letter — `\\pi`, `\\alpha`,
`\\sqrt` — is not valid JSON: the parse fails and the turn is retried, as
before A174.) FORM FEED and BACKSPACE are never prose, so they always get
their backslash back. TAB, CR and LF are, so they get it back only inside a
closed math span and only when the letters after them complete a LaTeX
control word (`_CONTROL_WORDS`); a newline in prose stays a newline. One case
is ambiguous even there: a line of a display block may begin with e, u or i,
which reads as `\\ne`, `\\nu`, `\\ni` (`_LINE_START_WORDS`); see `_keeps_lines`.

`dollar_delimiters` makes the turn canonical: a model that writes `\\(…\\)` or
`\\[…\\]` despite the prompt has them rewritten to `$…$` and `$$…$$`, so
everything downstream — the spans above, the leak scan, the saved message, the
stream, the eval gate — only ever meets dollar delimiters.

`definition_commands` finds what a tutor turn never needs and may never hold:
a macro definition (`\\def`, `\\gdef`, `\\newcommand`, …) or a low-level command
(`\\csname`, `\\char`, `\\href`, `\\htmlClass`, …). A definition hides an answer
from the leak detector (`\\def\\a{6x}\\a^2` renders 6x² and reads as nothing)
and, where the frontend shares KaTeX macros across messages, changes how
later turns render. `turn_shape` retries a final turn that holds one and
never streams a partial up to one.

`unrendered_math` names what in a served turn would not typeset as the
tutor's math (the eval gate MathMarkupRenders, tests/evals/loop_tutor.py).
"""

from __future__ import annotations

import re
from typing import NamedTuple

# ── math spans ───────────────────────────────────────────────────────────────

_DOLLARS = re.compile(r"\$+")
#: Two line endings with blanks between; a CRLF is ONE ending (as in tex_spans).
_BLANK_LINE = re.compile(r"(?:\r\n|\r(?!\n)|\n)[ \t]*(?:\r\n|\r(?!\n)|\n)")
#: What a masked span is filled with: a private-use character, so it is no
#: sentence punctuation, no whitespace, no letter and no dollar.
MATH_FILLER = ""


class MathSpans(NamedTuple):
    #: (start, end) of every closed span, delimiters included, in order
    closed: list[tuple[int, int]]
    #: offset of the delimiter that opens a span the text never closes, or None
    open_at: int | None


def _escaped(text: str, at: int) -> bool:
    """True when an odd number of backslashes sits right before `text[at]`."""
    n = 0
    while at - n > 0 and text[at - n - 1] == "\\":
        n += 1
    return n % 2 == 1


def math_spans(text: str) -> MathSpans:
    """The math spans of `text` (see the module docstring for the rules).

    A delimiter that opens a span with no closer yet is reported as `open_at`
    and ends the scan: everything after it may still become math. An inline
    `$` whose paragraph ends (a blank line) before any closer is a literal
    dollar and opens nothing."""
    closed: list[tuple[int, int]] = []
    runs = [(m.start(), m.end()) for m in _DOLLARS.finditer(text or "")]
    i = 0
    while i < len(runs):
        start, end = runs[i]
        if _escaped(text, start):
            start += 1  # "\$": a literal dollar; the rest of the run may open
        size = end - start
        if size == 0:
            i += 1
            continue
        closer = next(
            (k for k in range(i + 1, len(runs)) if runs[k][1] - runs[k][0] == size), None
        )
        stop = runs[closer][0] if closer is not None else len(text)
        if size == 1 and _BLANK_LINE.search(text, end, stop):
            i += 1  # the paragraph ended first: a literal dollar
            continue
        if closer is None:
            return MathSpans(closed, start)
        closed.append((start, runs[closer][1]))
        i = closer + 1
    return MathSpans(closed, None)


def mask_math(text: str, spans: MathSpans | None = None) -> str:
    """`text` with every closed math span replaced by MATH_FILLER, offsets
    unchanged: what a sentence splitter or a cut-point search reads."""
    spans = spans or math_spans(text)
    if not spans.closed:
        return text
    out, at = [], 0
    for start, end in spans.closed:
        out.append(text[at:start])
        out.append(MATH_FILLER * (end - start))
        at = end
    out.append(text[at:])
    return "".join(out)


# ── JSON-eaten LaTeX backslashes ─────────────────────────────────────────────

#: Never prose: a FORM FEED or BACKSPACE in a turn is a `\f…` / `\b…` command.
_NEVER_PROSE = str.maketrans({"\x0c": "\\f", "\x08": "\\b"})
#: The JSON escapes that are also prose, and the letter each one ate.
_EATEN_LETTER = {"\t": "t", "\r": "r", "\n": "n"}
_EATEN = re.compile(r"([\t\r\n])([A-Za-z]+)")
_ANY_EATEN = re.compile(r"[\x08\x0c\t\r\n]")
#: A LaTeX command or row break that survived the JSON parse: its writer
#: doubled the backslash.
_KEPT_BACKSLASH = re.compile(r"\\[A-Za-z\\]")

#: The LaTeX control words (KaTeX's) that begin with t, r or n — the three
#: letters whose JSON escape is also a character of prose.
_CONTROL_WORDS = frozenset(
    # t
    "tag tan tanh tau tbinom text textbf textcolor textit textnormal textrm textsf "
    "textstyle texttt tfrac therefore theta thetasym thickapprox thicksim thinspace "
    "tilde times tiny to top triangle triangledown triangleleft trianglelefteq "
    "triangleq triangleright trianglerighteq tt twoheadleftarrow twoheadrightarrow "
    # r
    "rangle rbrace rbrack rceil real reals restriction rfloor rgroup rho rhd right "
    "rightarrow rightarrowtail rightharpoondown rightharpoonup rightleftarrows "
    "rightleftharpoons rightrightarrows rightsquigarrow rightthreetimes rlap rm "
    "rmoustache rtimes rule rvert "
    # n
    "nabla natural ncong ne nearrow neg negthickspace negthinspace neq newline "
    "nexists ngeq ngeqslant ngtr ni nleftarrow nleftrightarrow nleq nleqslant nless "
    "nmid nobreak nolimits nonumber normalsize not notag notin nparallel nprec "
    "npreceq nrightarrow nshortmid nshortparallel nsim nsubseteq nsucc nsucceq "
    "nsupseteq ntriangleleft ntrianglelefteq ntriangleright ntrianglerighteq nu "
    "nvdash nwarrow".split()
)
#: Control words that are also "a newline, then a one-letter variable": a line
#: of a display block may begin with e, u or i.
_LINE_START_WORDS = frozenset({"ne", "nu", "ni"})


def _eaten_word(m: re.Match) -> str | None:
    """The control word an escape and the letters after it spell, or None."""
    word = _EATEN_LETTER[m.group(1)] + m.group(2)
    return word if word in _CONTROL_WORDS else None


def _keeps_lines(span: str) -> bool:
    """Whether a span's newline before e, u or i is a real line break (so
    `_LINE_START_WORDS` are left alone in it). No when anything else in the
    span was eaten: its writer did not double. Otherwise yes when a backslash
    survived in it (its writer did double) or when it is laid out over lines
    (a newline that starts no control word). A one-line span with neither —
    `$$E = h<LF>u$$`, `$h<LF>u$` — was `\\nu`. (A span the model opened with
    `\\(` or `\\[` never gets here undecided: `dollar_delimiters`.)"""
    lines = False
    for m in _ANY_EATEN.finditer(span):
        if m.group() in "\x08\x0c":
            return False
        word = _EATEN.match(span, m.start())
        spelled = _eaten_word(word) if word else None
        if spelled is None:
            lines = lines or m.group() == "\n"
        elif spelled not in _LINE_START_WORDS:
            return False
    return lines or bool(_KEPT_BACKSLASH.search(span))


def _repair_span(span: str) -> str:
    keeps_lines = _keeps_lines(span)

    def fix(m: re.Match) -> str:
        word = _eaten_word(m)
        if word is None or (keeps_lines and word in _LINE_START_WORDS):
            return m.group(0)
        return "\\" + word

    return _EATEN.sub(fix, span)


def repair_escapes(text: str) -> str:
    """`text` (one field of a parsed turn) with the LaTeX backslashes JSON ate
    put back (module docstring). Idempotent, and stable under streaming: a
    FORM FEED or BACKSPACE is rewritten on sight, anything else only inside a
    span that has closed."""
    if not text or not _ANY_EATEN.search(text):
        return text
    out, at = [], 0
    for start, end in math_spans(text).closed:
        out.append(text[at:start])
        out.append(_repair_span(text[start:end]))
        at = end
    out.append(text[at:])
    return "".join(out).translate(_NEVER_PROSE)


# ── one spelling of the delimiters ───────────────────────────────────────────

#: An escaped backslash (consumed first, so the "\\" of a row break "\\[2pt]"
#: and of "\\(" opens nothing), or a `\(` `\)` `\[` `\]` delimiter.
_PAIR_OR_PAREN = re.compile(r"\\\\|\\[()\[\]]")
_AS_DOLLARS = {"\\(": "$", "\\)": "$", "\\[": "$$", "\\]": "$$"}


#: A newline before a one-letter variable e, u or i.
_LINE_START = re.compile(r"\n(?=[eui](?![A-Za-z]))")


def _settle_lines(content: str) -> str:
    """The content of a span its writer opened with `\\(` or `\\[`. That
    delimiter is itself a doubled backslash (once, it is not valid JSON), so a
    newline before e, u or i is a line break, not an eaten `\\nu`. It becomes a
    space, which typesets the same and says so once the delimiters are gone.
    Not when something else in the span was eaten: that writer doubled some."""
    for m in _ANY_EATEN.finditer(content):
        word = _EATEN.match(content, m.start())
        spelled = _eaten_word(word) if word else None
        if m.group() in "\x08\x0c" or (spelled and spelled not in _LINE_START_WORDS):
            return content
    return _LINE_START.sub(" ", content)


def dollar_delimiters(text: str) -> str:
    """`text` with `\\(…\\)` rewritten to `$…$` and `\\[…\\]` to `$$…$$` (a
    one-line `$$…$$` is display math to the frontend). One left-to-right pass,
    linear, never raises, idempotent. A `\\\\` pair is consumed first and left
    alone. Where a rewritten delimiter would touch another dollar (`\\)\\(`,
    `$x$\\(y\\)`) a space keeps the two runs apart, so they stay two spans.

    Stable under streaming: a delimiter is rewritten the moment both its
    characters are there, and what it opens is not shown until it closes."""
    if not text or "\\" not in text:
        return text
    out: list[str] = []
    at = 0
    last = ""  # the last character written so far
    opened = False  # inside a span opened with "\\(" or "\\["
    for m in _PAIR_OR_PAREN.finditer(text):
        dollars = _AS_DOLLARS.get(m.group())
        if dollars is None:
            continue  # an escaped backslash
        before = text[at : m.start()]
        opens = m.group()[1] in "(["
        if opened and not opens:
            before = _settle_lines(before)
        opened = opens
        last = before[-1:] or last
        if opens and last == "$":
            dollars = " " + dollars
        elif not opens and text[m.end() : m.end() + 1] == "$":
            dollars += " "
        out += (before, dollars)
        last = dollars[-1]
        at = m.end()
    out.append(text[at:])
    return "".join(out)


# ── definitions and low-level commands ───────────────────────────────────────

#: Control words a tutor turn may not hold (module docstring). Matched as the
#: WHOLE control word: `\left` is not `\let`, `\definecolor` is not `\def`.
DEFINITION_COMMANDS = frozenset(
    "def gdef edef xdef let futurelet global newcommand renewcommand providecommand "
    "char unicode catcode csname expandafter href url includegraphics "
    "htmlClass htmlId htmlStyle htmlData".split()
)
#: An escaped backslash (consumed first: the "\\" of a row break before the
#: word "def" starts no command), or a control word.
_PAIR_OR_WORD = re.compile(r"\\\\|\\([A-Za-z]+)")


def definition_commands(text: str) -> list[tuple[int, str]]:
    """(offset, name) of every DEFINITION_COMMANDS control word in `text`, in
    order. Linear, never raises."""
    if not text or "\\" not in text:
        return []
    return [
        (m.start(), m.group(1))
        for m in _PAIR_OR_WORD.finditer(text)
        if m.group(1) in DEFINITION_COMMANDS
    ]


# ── what would not typeset ───────────────────────────────────────────────────

_CONTROL_WORD = re.compile(r"\\[A-Za-z]+")
_CONTROL_CHAR = re.compile(r"[\x00-\x09\x0b-\x1f]")
#: A dollar amount written without its backslash: a literal "$5", which the
#: frontend shows as it is when nothing closes it.
_AMOUNT = re.compile(r"\$\d[\d,]*(?:\.\d+)?(?![\w^{}\\*+=]|/(?![A-Za-z]{2}))")


def _unclosed(text: str) -> bool:
    """Whether `text` opens a math span it never closes (a price does not)."""
    at = math_spans(text).open_at
    return at is not None and not _AMOUNT.match(text, at)


def unrendered_math(text: str) -> list[str]:
    """Named reasons a served turn's math is not the tutor's canonical markup
    ([] = it is): `delimiter` (a `\\(` `\\)` `\\[` `\\]` that `dollar_delimiters`
    should have rewritten: a served turn holds dollar delimiters only),
    `control_char` (a JSON-eaten backslash nobody repaired),
    `macro_outside_math` (a LaTeX command outside any closed `$` span),
    `unclosed` (a `$` or `$$` with no closer that is not a price) and
    `command` (a definition or low-level command, `definition_commands`)."""
    text = text or ""
    problems = []
    if dollar_delimiters(text) != text:
        problems.append("delimiter")
    if _CONTROL_CHAR.search(text):
        problems.append("control_char")
    if _CONTROL_WORD.search(mask_math(text)):
        problems.append("macro_outside_math")
    if _unclosed(text):
        problems.append("unclosed")
    if definition_commands(text):
        problems.append("command")
    return problems
