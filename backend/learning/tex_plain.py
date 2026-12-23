"""LaTeX read as the plain math a student sees rendered (spec §13 A173). Pure.

The answer-leak detector (learning/leak.py) and the A34 answer tokens
(learning/checks.py) read PLAIN TEXT: "6x^2", "1/2", "2πr". A tutor that
writes rendered math (KaTeX, `$…$`) spells the same answers "$6 \\cdot x^{2}$",
"\\frac{1}{2}", "2\\pi r", and a token rule that reads the source misses them
(#920). `detex` rewrites LaTeX source toward what the student SEES, in the
plain spellings the A34 tokenizer already understands; the detector then
judges the source and this rewrite.

    detex(text) -> Detexed(text, spans)
                                 the rewrite, and per character of it its
                                 (start, end) in the source
    plain(text) -> str           detex(text or "").text
    has_tex(text) -> bool        False guarantees detex(text) is identity
    has_math(text) -> bool       the text opens a math span
    folds(text) -> bool          `fold=True` would change the text as it stands
    read_as_math(text) -> str    a plain text as `math=True` reads it in a span

Stdlib only (its tables are learning/tex_tables.py, its math spans
learning/tex_spans.py), no I/O, one pass. It never raises on any str: an unbalanced
brace, a lone backslash, a half-streamed macro ("\\fra"), control characters
and nesting of any depth are all read as far as the rules below reach.

THE RULES (one lexeme at a time, left to right; they apply wherever the TeX
stands, inside a math span or not, unless a rule names the span):

- math delimiters are dropped: "$", "$$", "\\(", "\\)", "\\[", "\\]". "\\$" is
  a literal dollar.
- MATH SPANS are paired the way remark-math pairs them: a run of dollars
  opens a span that the next run of the SAME length closes ("\\(" … "\\)" and
  "\\[" … "\\]" likewise). A span that never closes is OPEN math to the end of
  the text (a streamed text is cut anywhere). A price "$5 and $6" is a span,
  as it is on screen.
- a control word ("\\" and ASCII letters) swallows the spaces and tabs after
  it, and at most one line break (TeX does): "2\\pi r" is "2πr".
- "\\frac{a}{b}" (and "\\dfrac", "\\tfrac", "\\cfrac") is "a/b". A group that
  is one simple run (letters and digits, a decimal part allowed: "2", "x",
  "2x", "0.5") is written bare, anything else in parentheses:
  "\\frac{x+1}{2}" is "(x+1)/2". An argument without braces is one lexeme
  ("\\frac12" is "1/2"). "\\binom{n}{k}" is "(n choose k)". The infix
  "{a \\over b}" is "a /b". A fraction, a root or a braced script next to a
  digit is set off by a space: the mixed number "2\\tfrac{1}{2}" is "2 1/2",
  never "21/2".
- "^{…}" and "_{…}": bare when simple ("x^{2}" is "x^2"), else "^(…)". An
  empty group is dropped. "^\\circ" / "^{\\circ}" is the degree sign "°" and
  "^\\prime" / "^{\\prime}" a prime "'" (no "^": a plain text writes neither).
- "\\sqrt{x}" is "√x" / "√(…)"; "\\sqrt[3]{x}" is "∛x", "[4]" is "∜x", any
  other index n is "(n)√x".
- operators become the symbol the A34 tokenizer reads: "\\cdot", "\\times",
  "\\ast" → "*" (the tokenizer folds "*" to juxtaposition); "\\div" → "÷";
  "\\pm", "\\le"/"\\leq", "\\ge"/"\\geq", "\\ne"/"\\neq", "\\approx",
  "\\to"/"\\rightarrow", "\\Rightarrow"/"\\implies", "\\infty", "\\sum",
  "\\prod", "\\int", "\\partial" and the other names in `_SYMBOLS` → their
  Unicode symbol; "\\not=" → "≠" (any other "\\not" is dropped).
- "\\pmod{n}" is "(mod n)", "\\bmod" and "\\mod" are "mod", "\\pod{n}" is
  "(n)"; "\\limsup" / "\\liminf" are "lim sup" / "lim inf".
- Greek letters become their Unicode letters ("\\pi" → "π"); the variant
  forms read as the plain letter ("\\varepsilon" and "\\epsilon" are "ε").
- escaped characters are the character: "\\%", "\\{", "\\}", "\\_", "\\&",
  "\\#", "\\$" — and so is any other backslash-symbol pair this list does not
  name ("\\|" is "|"). A backslash at the very end stays a backslash.
- spacing: "\\,", "\\;", "\\:", "\\>", "\\ ", "\\quad", "\\qquad" (and the
  names in `_WIDE_SPACES` / `_THIN_SPACES`) are one space; "\\!" is nothing;
  "\\\\" (a line break, with its "*" and its "[2pt]") is one space; "\\kern",
  "\\mkern", "\\hskip", "\\mskip" and the length after them are one space.
- sizing and style with no visible text are dropped: "\\left", "\\right",
  "\\middle" (and the "." of "\\left." / "\\right.", the null delimiter), the
  "\\big" family, "\\displaystyle", "\\textstyle", "\\limits", "\\nolimits", …
  (`_DROPPED`).
- wrappers are reduced to their contents: "\\text", "\\textbf", "\\textit",
  "\\texttt", "\\mathrm", "\\mathbf", "\\mathit", "\\mathsf", "\\mathtt",
  "\\mathbb", "\\mathcal", "\\operatorname", "\\boxed", "\\underline",
  "\\overline", "\\hat", "\\bar", "\\vec", "\\tilde", … (`_WRAPPERS`): the
  word is dropped, its braces are dropped as any bare brace is. "\\tag{8}"
  shows "(8)".
- "\\begin{…}" and "\\end{…}" are dropped with their name (and the column
  spec of an array); between them "&" is a space. Elsewhere "&" is itself.
- an argument that shows no text is dropped with its macro: "\\phantom{…}",
  "\\color{…}", "\\hspace{…}" (`_HIDDEN_ARG`), the colour of
  "\\textcolor{…}{…}" and "\\colorbox{…}{…}", both colours of "\\fcolorbox"
  (`_COLOURED`) — only when its braces balance; an unclosed one stays.
- in a CLOSED math span an unescaped "%" starts a comment: it and the rest of
  its line (or of the span) are not shown ("$6% note\\nx^2$" renders 6x²).
  Anywhere else "%" is a percent sign.
- the frontend's own KaTeX macros (`KATEX_MACROS`, the twin of
  frontend/src/components/chat/MarkdownChat.tsx; a test pins the two
  together) are read as their expansion renders: "\\R" is "R" (ℝ), "\\eps"
  is "ε", "\\norm{x}" is "‖x‖", "\\dx" is " dx", "\\Var" is " Var".
- an UNKNOWN control word keeps its name as a word, set off by spaces
  ("\\sin x" is " sin x", "\\foo" is " foo "): the rewrite fails toward
  matching and never silently deletes a name it does not know.
- every remaining bare brace is dropped.
- JSON-eaten escapes (defence in depth: the model writes LaTeX inside a JSON
  string, and "\\frac" written with one backslash arrives as FORM FEED +
  "rac"): U+000C or U+0008 followed by letters is read as "\\f…" / "\\b…";
  TAB, CR or LF followed by letters that complete a control word THIS MODULE
  KNOWS ("\\times", "\\rho", "\\right", "\\neq", "\\nu", "\\to", …) is read as
  that control word — one that takes a braced argument ("\\text{", "\\tfrac{")
  only when the brace follows. Function names are not in that list: TAB +
  "an" stays a tab and the word "an", never "\\tan". TAB, CR and LF are no
  TeX signal of their own (`has_tex`): they are read this way only in a text
  that holds another one (a backslash, "$", a brace, U+000C, U+0008), so
  plain multi-line prose is never rewritten.

THREE OPTIONS, all off in `plain` (the leak detector sets them):

- `marks=True` keeps the emphasis the option rule reads around ONE CAPITAL
  letter: "\\boxed{C}", "\\fbox{C}" and a highlight ("\\colorbox{yellow}{C}",
  "\\fcolorbox{…}{…}{C}", "\\textcolor{red}{C}") read "[C]"; bold and text
  emphasis ("\\textbf{C}", "\\mathbf{C}", "\\boldsymbol{C}", "\\bm{C}",
  "\\emph{C}", "\\textit{C}", "\\underline{C}", the old "{\\bf C}") read "_C_"
  — braced or not ("\\textbf C") — as Markdown "**C**" is to the same rule.
- `math=True` reads a math span as MATH (KaTeX sets "$P V = n R T$" exactly
  as "$PV = nRT$"): inside a span, outside the text wrappers (`_TEXTUAL`:
  "\\text{…}", "\\operatorname{…}", …) and outside the macro names kept as
  words ("\\sin"), source whitespace and the thin spaces ("\\,", "\\:",
  "\\;", "\\>", "\\!", "\\kern…") vanish and every letter stands apart (it is
  followed by one space) but an operator name, which KaTeX sets as one word
  ("sin", "log", "mod": `_OPERATORS`, written "\\sin" or "sin"): "$PV=nRT$"
  and "$P V = n R T$" are both "P V =n R T ", and "$10\\,000$" is "10000".
  "\\ ", "\\quad" and the other wide spaces stay a space. Outside math spans
  nothing changes.
- `fold=True` writes the ASCII spellings of math as the symbols, on the
  rewritten text: a whole-word Greek name is its letter ("pi" → "π",
  "2pi" → "2π", "Delta" → "Δ"), ">=" "<=" "!=" "->" "=>" are "≥" "≤" "≠"
  "→" "⇒", "infinity" / "inf" is "∞", "sqrt" is "√". Operator words ("sum",
  "int", "prod", "lim") are NOT symbols: a key "sum" must not match every
  "\\sum". It also writes the Unicode spellings the A34 tokenizer cannot read
  (#920): a vulgar fraction ("½" → "1/2", "2½" → "2 1/2", "¹⁄₂" → "1/2"), the
  fraction and division slashes (U+2044, U+2215 → "/"), a superscript run
  holding a letter ("xᵃ" → "x^a") and a letter with combining accents (its
  composed letter). The fold reads plain text too (`folds`), which `has_tex`
  does not say.

SPANS. Every lexeme is one unit: each character it becomes carries the whole
source span of that lexeme (learning.checks._normalised's convention), so a
cut never lands inside one. An unchanged character spans itself; "π" spans
"\\pi " with the space it swallowed; everything a "\\frac{…}{…}", a "\\sqrt{…}"
or a "^{…}" becomes spans that whole construct, nested ones included. Spans
are monotone (starts and ends never decrease) and lie inside the source.

KNOWN LIMITS (each is a miss or an over-read of the rewrite; the detector
also reads the source):

- without `math=True` letters keep the spacing the source gives them:
  "2\\pi r" is "2πr" and "2\\pi\\,r" is "2π r".
- `math=True` joins digits across a source space or a thin space, as the
  screen does ("$1 2$" is "12"), also after an unbraced script ("$x^2 3$" is
  "x^23", the plain convention for "x^2").
- "\\frac{1}{2x}" is "1/2x": brackets are no A34 token, so precedence is not
  the rewrite's to state.
- nesting deeper than _MAX_DEPTH constructs is kept as written (source text),
  not rewritten — a bound on the stack, never reached by real math.
- "~" is itself (in math read as math, nothing). The pairing reads Markdown
  only as far as learning/tex_spans.py says (paragraphs, not code, tables,
  lists or links).
- "\\not\\in", "\\not\\equiv" drop the "\\not" (only "\\not=" is negated).
- environments are read as their cells in order; a matrix is not laid out.
- definitions are not expanded: the body of a "\\def" / "\\gdef" /
  "\\newcommand" is read where it is written, and a use of the new macro
  reads as its name. Nor is a character written by its code ("\\char").
- a newline before a lone "u", "e", "eq", "ot" in a text that holds TeX is
  read as "\\nu", "\\ne", "\\neq", "\\not".
- `fold` cannot tell "\\inf" (an infimum, kept as the word "inf") from the
  ASCII spelling of ∞, nor "psi" the unit from the letter.
"""

from __future__ import annotations

import re
import unicodedata
from bisect import bisect_right
from typing import NamedTuple

from learning.tex_spans import MathSpan, math_spans
# KATEX_MACROS and _MAX_DEPTH are read through tex_plain (tests, the frontend twin)
from learning.tex_tables import (  # noqa: F401
    _AFTER_WORD,
    _APART_UNIT,
    _ARGUMENT,
    _ASCII_NAMES,
    _ASCII_SYMBOLS,
    _BARE_CAPITAL,
    _BINOMIALS,
    _BLANKS,
    _BOLD,
    _BOX,
    _BRACE_OR_ESCAPE,
    _COLOURED,
    _COLUMN_ENVIRONMENTS,
    _COMMENT_END,
    _CONTROL_SYMBOLS,
    _DELIMITER_SIZES,
    _CONSTRUCT_AFTER,
    _CONSTRUCT_BEFORE,
    _DIGIT_LOOKBACK_CHARS,
    _DROPPED,
    _EATEN_KNOWN,
    _EATEN_LETTER,
    _ENVIRONMENT_NAME,
    _FOLD,
    _FRACTIONS,
    _FROM_SCRIPT,
    _HIDDEN_ARG,
    KATEX_MACROS,
    _LENGTH,
    _LENGTHS,
    _LETTERS,
    _LINE_BREAK_OPTION,
    _MACROS,
    _MARKED,
    _MARK_GROUP_MAX_CHARS,
    _MAX_DEPTH,
    _MODULOS,
    _ONE_CAPITAL,
    _OPERATORS,
    _ROOTS,
    _ROOT_INDEX,
    _SCRIPT_MARKS,
    _SIMPLE,
    _SLASHES,
    _SPECIAL,
    _SWITCHES,
    _SYMBOLS,
    _TEX,
    _TEXTUAL,
    _THIN_SPACES,
    _THIN_SYMBOLS,
    _UNBRACED_MARK,
    _UNBRACED_MARKS,
    _VULGAR_FRACTIONS,
    _WIDE_SPACES,
    _WORDS,
    _WRAPPERS,
)

_STACKED_SLASH = re.compile(rf"[/{_SLASHES}]")


class Detexed(NamedTuple):
    text: str  # the plain-math rewrite of the source
    spans: list[tuple[int, int]]  # per character of `text`, its (start, end) in the SOURCE


def has_tex(text: str | None) -> bool:
    """A cheap test: False guarantees `detex(text)` is identity (with `marks`
    or `math` set, too). True says only that the text holds a character the
    rewrite reads (a backslash, "$", a brace, U+000C, U+0008) — the rewrite
    may still change nothing."""
    return bool(text) and _TEX.search(text) is not None


def has_math(text: str | None) -> bool:
    """Whether the text opens a math span ("$", "\\(", "\\["): False
    guarantees `math=True` changes nothing."""
    return bool(text) and ("$" in text or "\\(" in text or "\\[" in text)


def folds(text: str | None) -> bool:
    """Whether `fold=True` would change `text` AS IT STANDS (it holds an ASCII
    or Unicode spelling of math the fold rewrites). A text that holds TeX is folded after it is
    rewritten: ask `has_tex` as well."""
    return bool(text) and _FOLD.search(text) is not None


def _brace_pairs(src: str) -> dict[int, int]:
    """Each group-opening "{" → its closing "}" (escaped braces are no group;
    an unclosed "{" and an unopened "}" are in no pair)."""
    pairs: dict[int, int] = {}
    stack: list[int] = []
    for m in _BRACE_OR_ESCAPE.finditer(src):
        ch = m.group()
        if ch == "{":
            stack.append(m.start())
        elif ch == "}" and stack:
            pairs[stack.pop()] = m.start()
    return pairs


def _group(text: str) -> str:
    """An argument as it is written after "/", "√", "^" or "_": bare when it
    is one simple run, else in parentheses."""
    text = text.strip()
    return text if not text or _SIMPLE.fullmatch(text) else f"({text})"


def _apart_units(text: str, lo: int = 0, hi: int | None = None) -> list[tuple[int, int, str]]:
    """`math=True`: text[lo:hi], characters no rule reads, as math sets them —
    no whitespace, an operator name (`_OPERATORS`) one word, every other
    letter apart; each unit is (its source start, its end, what it becomes),
    a letter or a name followed by one space."""
    units = []
    for m in _APART_UNIT.finditer(text, lo, len(text) if hi is None else hi):
        unit = m.group()
        if unit in _OPERATORS:
            units.append((m.start(), m.end(), unit + " "))
            continue
        units += [(m.start() + k, m.start() + k + 1, ch + " " if ch.isalpha() else ch) for k, ch in enumerate(unit)]
    return units


def _apart(text: str) -> str:
    """`_apart_units`, as text."""
    return "".join(piece for _, _, piece in _apart_units(text))


class _Scan:
    """One rewrite of one source. Every lexeme reader returns (what the lexeme
    becomes, where the next one starts), the end always past its start."""

    __slots__ = ("src", "pairs", "environments", "marks", "apart", "math", "starts", "text_until",
                 "expanding")  # fmt: skip

    def __init__(self, src: str, marks: bool, apart: bool, math=None):
        self.src = src
        self.pairs = _brace_pairs(src)
        self.environments = 0  # how many \begin are open: "&" is a cell break
        self.marks = marks
        self.apart = apart  # `math=True`: letters apart, no source whitespace, in math
        self.math = math_spans(src) if math is None else math
        self.starts = [span.start for span in self.math]
        self.text_until = 0  # the end of the text wrapper being read, if any
        self.expanding = math is not None  # the expansion of a frontend macro: it uses none

    # ── where the scan stands ────────────────────────────────────────────────

    def span_at(self, i: int) -> MathSpan | None:
        """The math span position `i` lies in, if any."""
        k = bisect_right(self.starts, i) - 1
        return self.math[k] if k >= 0 and i < self.math[k].end else None

    def as_math(self, i: int) -> bool:
        """`math=True`, and position `i` is set as math: in a span, outside a text wrapper."""
        return self.apart and i >= self.text_until and self.span_at(i) is not None

    def thin(self, i: int) -> str:
        """A thin space at `i`: nothing where math is read as math, else one space."""
        return "" if self.as_math(i) else " "

    # ── the pass ─────────────────────────────────────────────────────────────

    def convert(self, lo: int, hi: int, depth: int, spans: list[tuple[int, int]] | None) -> str:
        """src[lo:hi] rewritten; `spans` (the top level's) gets each character's source span."""
        src = self.src
        out: list[str] = []
        i = lo
        while i < hi:
            m = _SPECIAL.search(src, i, hi)
            j = m.start() if m else hi
            if j > i:  # a run no rule reads
                self.run(i, j, out, spans)
                i = j
                continue
            piece, end = self.lexeme(i, hi, depth)
            if piece:
                out.append(piece)
                if spans is not None:
                    spans.extend([(i, end)] * len(piece))
            i = end
        return "".join(out)

    def run(self, i: int, j: int, out: list[str], spans: list[tuple[int, int]] | None) -> None:
        """src[i:j], a run no rule reads: itself, character by character — set
        as math where `math=True` reads math."""
        if not self.as_math(i):
            out.append(self.src[i:j])
            if spans is not None:
                spans.extend((k, k + 1) for k in range(i, j))
            return
        for a, b, piece in _apart_units(self.src, i, j):
            out.append(piece)
            if spans is not None:
                spans.extend([(a, b)] * len(piece))

    def lexeme(self, i: int, hi: int, depth: int) -> tuple[str, int]:
        ch = self.src[i]
        reader = _READERS.get(ch)
        if reader is None:
            return (_apart(ch) if self.as_math(i) else ch), i + 1
        piece, end = reader(self, i, hi, depth)
        if piece and piece[-1].isalpha() and self.as_math(i):
            piece += " "  # a letter stands apart from what follows it
        return piece, end

    # ── one-character lexemes ────────────────────────────────────────────────

    def _dropped(self, i: int, hi: int, depth: int) -> tuple[str, int]:
        """A brace or a dollar: it shows nothing."""
        return "", i + 1

    def _tilde(self, i: int, hi: int, depth: int) -> tuple[str, int]:
        """"~" is a tie: in math read as math, a thin space (KaTeX sets
        "1~000" as 1000 reads); anywhere else itself."""
        return ("" if self.as_math(i) else "~"), i + 1

    def _cell(self, i: int, hi: int, depth: int) -> tuple[str, int]:
        return (" " if self.environments else "&"), i + 1

    def _percent(self, i: int, hi: int, depth: int) -> tuple[str, int]:
        """In a CLOSED math span "%" starts a comment, to the end of its line
        or of the span; anywhere else it is itself."""
        span = self.span_at(i)
        if span is None or not span.closed:
            return "%", i + 1
        limit = min(span.end, hi)
        m = _COMMENT_END.search(self.src, i, limit)
        end = max(m.end() if m else limit, i + 1)
        return "", end

    def _script(self, i: int, hi: int, depth: int) -> tuple[str, int]:
        src = self.src
        ch = src[i]
        if ch == "^":
            m = _UNBRACED_MARK.match(src, i + 1, hi)
            if m:
                return _UNBRACED_MARKS[m.group(1)], m.end()
        if i + 1 >= hi or src[i + 1] != "{":
            return ch, i + 1
        body, end = self.arg(i + 1, hi, depth)
        body = body.strip()
        if ch == "^" and body in _SCRIPT_MARKS:
            return _SCRIPT_MARKS[body], end
        return (ch + _group(body) + self._space_after(end, hi) if body else ""), end

    # ── control sequences ────────────────────────────────────────────────────

    def _control(self, i: int, hi: int, depth: int) -> tuple[str, int]:
        src = self.src
        m = _LETTERS.match(src, i + 1, hi)
        if m:
            return self.word(m.group(), i, m.end(), hi, depth)
        if i + 1 >= hi:
            return "\\", i + 1  # a lone backslash at the end stays
        ch = src[i + 1]
        if ch == "\\":  # a line break, with its "*" and "[2pt]"
            return " ", _LINE_BREAK_OPTION.match(src, i + 2, hi).end()
        if ch in _THIN_SYMBOLS or ch == " ":  # KaTeX sets "1\\ 000" as 1000 reads
            return self.thin(i), i + 2
        return _CONTROL_SYMBOLS.get(ch, ch), i + 2

    def _eaten(self, i: int, hi: int, depth: int) -> tuple[str, int]:
        """A control character that may be a JSON-eaten escape (module docstring)."""
        src = self.src
        ch = src[i]
        known = _EATEN_KNOWN.get(ch)
        m = (_LETTERS if known is None else known).match(src, i + 1, hi)
        if not m:
            return ("" if ch.isspace() and self.as_math(i) else ch), i + 1
        return self.word(_EATEN_LETTER[ch] + m.group(), i, m.end(), hi, depth)

    def word(self, name: str, start: int, end: int, hi: int, depth: int) -> tuple[str, int]:
        """The control word `name`, spelled src[start:end]."""
        end = _AFTER_WORD.match(self.src, end, hi).end()
        if name in _TEXTUAL:
            self._text_scope(end, hi)
        if name in _MACROS and not self.expanding:
            return self._macro(name, start, end, hi, depth)
        reader = _WORD_READERS.get(name)
        if reader is not None:
            return reader(self, name, start, end, hi, depth)
        piece = _WORDS.get(name)
        if piece is None:
            return f" {name} ", end  # unknown: its name stays readable
        return (self.thin(start) if name in _THIN_SPACES else piece), end

    def _text_scope(self, i: int, hi: int) -> None:
        """The braced argument at `i` is set as text: `math=True` leaves it as written."""
        close = self.pairs.get(i) if i < hi and self.src[i] == "{" else None
        if close is not None:
            self.text_until = max(self.text_until, close)

    def arg(self, i: int, hi: int, depth: int) -> tuple[str, int]:
        """The argument at `i`, rewritten: a braced group (an unclosed one
        reaches `hi`), else one lexeme; "" when nothing is there to take."""
        src = self.src
        i = _BLANKS.match(src, i, hi).end()
        if i >= hi or src[i] in "}$":
            return "", i
        deep = depth >= _MAX_DEPTH
        if src[i] != "{":
            return (src[i], i + 1) if deep else self.lexeme(i, hi, depth + 1)
        close = min(self.pairs.get(i, hi), hi)
        inner = src[i + 1 : close] if deep else self.convert(i + 1, close, depth + 1, None)
        return inner, min(close + 1, hi)

    def _skip_group(self, i: int, hi: int) -> int:
        """Past the balanced braced group at `i` (blanks before it allowed),
        which shows no text; `i` when there is none."""
        start = _BLANKS.match(self.src, i, hi).end()
        close = self.pairs.get(start) if start < hi and self.src[start] == "{" else None
        if close is None or close >= hi:
            return i
        return close + 1

    def _space_before(self, i: int) -> str:
        """A space when a letter, a digit or a construct stands right before
        the construct at `i` (thin spaces between): "2\\tfrac12" is the mixed
        number "2 1/2", "\\frac12\\frac12" two fractions."""
        before = self.src[max(0, i - _DIGIT_LOOKBACK_CHARS) : i]
        return " " if _CONSTRUCT_BEFORE.search(before) else ""

    def _space_after(self, end: int, hi: int) -> str:
        """A space when a letter, a digit or another construct follows."""
        return " " if _CONSTRUCT_AFTER.match(self.src, end, hi) else ""

    def _fraction(self, name: str, start: int, end: int, hi: int, depth: int) -> tuple[str, int]:
        if name == "genfrac":  # its delimiters, rule thickness and style show no text
            for _ in range(4):
                end = self._skip_group(end, hi)
        top, end = self.arg(end, hi, depth)
        bottom, end = self.arg(end, hi, depth)
        before, after = self._space_before(start), self._space_after(end, hi)
        return f"{before}{_group(top)}/{_group(bottom)}{after}", end

    def _binomial(self, name: str, start: int, end: int, hi: int, depth: int) -> tuple[str, int]:
        top, end = self.arg(end, hi, depth)
        bottom, end = self.arg(end, hi, depth)
        before, after = self._space_before(start), self._space_after(end, hi)
        return f"{before}({top.strip()} choose {bottom.strip()}){after}", end

    def _root(self, name: str, start: int, end: int, hi: int, depth: int) -> tuple[str, int]:
        index = ""
        m = _ROOT_INDEX.match(self.src, end, hi)
        if m:
            index, end = m.group(1), m.end()
        body, end = self.arg(end, hi, depth)
        piece = _ROOTS.get(index, f"({index})√") + _group(body)
        return self._space_before(start) + piece + self._space_after(end, hi), end

    def _environment(self, name: str, start: int, end: int, hi: int, depth: int) -> tuple[str, int]:
        m = _ENVIRONMENT_NAME.match(self.src, end, hi)
        environment = ""
        if m:
            environment, end = m.group(1), m.end()
        if name == "begin":
            self.environments += 1
            if environment in _COLUMN_ENVIRONMENTS:
                end = self._skip_group(end, hi)
        else:
            self.environments = max(0, self.environments - 1)
        return " ", end

    def _hidden(self, name: str, start: int, end: int, hi: int, depth: int) -> tuple[str, int]:
        if end < hi and self.src[end] == "*":  # "\hspace*{…}"
            end += 1
        return " ", self._skip_group(end, hi)

    def _coloured(self, name: str, start: int, end: int, hi: int, depth: int) -> tuple[str, int]:
        """A colour macro: its colour(s) show nothing; with `marks`, one
        capital it colours is a highlighted letter."""
        colours, textual = _COLOURED[name]
        for _ in range(colours):
            end = self._skip_group(end, hi)
        if textual:
            self._text_scope(_BLANKS.match(self.src, end, hi).end(), hi)
        return self._marked(_BOX, end, hi, depth) or (" ", end)

    def _length(self, name: str, start: int, end: int, hi: int, depth: int) -> tuple[str, int]:
        return self.thin(start), _LENGTH.match(self.src, end, hi).end()

    def _modulo(self, name: str, start: int, end: int, hi: int, depth: int) -> tuple[str, int]:
        body, end = self.arg(end, hi, depth)
        return _MODULOS[name].format(body.strip()), end

    def _tag(self, name: str, start: int, end: int, hi: int, depth: int) -> tuple[str, int]:
        body, end = self.arg(end, hi, depth)
        return f" ({body.strip()})", end

    def _delimiter_size(self, name: str, start: int, end: int, hi: int, depth: int) -> tuple[str, int]:
        if end < hi and self.src[end] == ".":  # "\left." / "\right.": the null delimiter
            end += 1
        return "", end

    def _negation(self, name: str, start: int, end: int, hi: int, depth: int) -> tuple[str, int]:
        if end < hi and self.src[end] == "=":
            return "≠", end + 1
        return "", end

    def _marked(self, marks: tuple[str, str], end: int, hi: int, depth: int) -> tuple[str, int] | None:
        """`marks`: the ONE capital the emphasis at `end` holds, written in
        that emphasis — the bare letter, or a braced group holding it (any
        other short group: its contents). None when `marks` is off or no such
        argument follows."""
        if not self.marks:
            return None
        src = self.src
        bare = _BARE_CAPITAL.match(src, end, hi)
        if bare:
            return f"{marks[0]}{bare.group(1)}{marks[1]}", bare.end()
        close = self.pairs.get(end) if end < hi and src[end] == "{" else None
        if close is None or close >= hi or close - end > _MARK_GROUP_MAX_CHARS:
            return None
        inner, after = self.arg(end, hi, depth)
        letter = inner.strip()
        if not _ONE_CAPITAL.fullmatch(letter):
            return inner, after
        return f"{marks[0]}{letter}{marks[1]}", after

    def _emphasis(self, name: str, start: int, end: int, hi: int, depth: int) -> tuple[str, int]:
        """An emphasis wrapper: with `marks`, one capital in it keeps its
        emphasis; any other use is the bare wrapper (dropped, contents kept)."""
        return self._marked(_MARKED[name], end, hi, depth) or ("", end)

    def _switch(self, name: str, start: int, end: int, hi: int, depth: int) -> tuple[str, int]:
        """An old font switch ("{\\bf C}"): with `marks`, the one capital
        after it is emphasised; else the switch is dropped."""
        bare = _BARE_CAPITAL.match(self.src, end, hi) if self.marks else None
        if not bare:
            return "", end
        return f"{_BOLD[0]}{bare.group(1)}{_BOLD[1]}", bare.end()

    def _macro(self, name: str, start: int, end: int, hi: int, depth: int) -> tuple[str, int]:
        """A frontend KaTeX macro, read as its expansion renders."""
        head, argument, tail = _MACROS[name].partition(_ARGUMENT)
        apart = self.as_math(start)
        piece = _expansion(head, apart)
        if argument:
            body, end = self.arg(end, hi, depth)
            piece += body + _expansion(tail, apart)
        return piece, end


_EXPANSIONS: dict[tuple[str, bool], str] = {}


def _expansion(source: str, apart: bool) -> str:
    """A piece of a frontend macro's expansion, rewritten as math (no macro of
    the table is read inside it). Cached: the table is small and fixed."""
    key = (source, apart)
    if key not in _EXPANSIONS:
        scan = _Scan(source, False, apart, math=[MathSpan(0, len(source), True, (0, 0), None)])
        _EXPANSIONS[key] = scan.convert(0, len(source), 0, None)
    return _EXPANSIONS[key]


_READERS = {
    "\\": _Scan._control,
    "$": _Scan._dropped,
    "{": _Scan._dropped,
    "}": _Scan._dropped,
    "^": _Scan._script,
    "_": _Scan._script,
    "&": _Scan._cell,
    "~": _Scan._tilde,
    "%": _Scan._percent,
    **dict.fromkeys(_EATEN_LETTER, _Scan._eaten),
}
_WORD_READERS = {
    **dict.fromkeys(_FRACTIONS, _Scan._fraction),
    **dict.fromkeys(_BINOMIALS, _Scan._binomial),
    "sqrt": _Scan._root,
    "begin": _Scan._environment,
    "end": _Scan._environment,
    **dict.fromkeys(_HIDDEN_ARG, _Scan._hidden),
    **dict.fromkeys(_COLOURED, _Scan._coloured),
    **dict.fromkeys(_LENGTHS, _Scan._length),
    **dict.fromkeys(_MODULOS, _Scan._modulo),
    "tag": _Scan._tag,
    **dict.fromkeys(_DELIMITER_SIZES, _Scan._delimiter_size),
    "not": _Scan._negation,
    **dict.fromkeys(_MARKED, _Scan._emphasis),
    **dict.fromkeys(_SWITCHES, _Scan._switch),
}


def _fold_piece(text: str, m: re.Match[str]) -> str:
    """What one spelling `_FOLD` found in `text` is written as."""
    found, kind = m.group(), m.lastgroup
    if kind is None:
        return _ASCII_SYMBOLS.get(found) or _ASCII_NAMES[found]
    before, after = text[max(0, m.start() - 1) : m.start()], text[m.end() : m.end() + 1]
    if kind == "slash":
        return "/"
    if kind == "script":
        return "^" + found.translate(_FROM_SCRIPT)
    if kind == "accented":
        return unicodedata.normalize("NFC", found)
    if kind == "vulgar":
        fraction = _VULGAR_FRACTIONS[found]
    else:  # "stacked": "¹⁄₂", or an exponent when it stands on a base ("x¹⁄₂")
        top, bottom = _STACKED_SLASH.split(found)
        fraction = f"{top.translate(_FROM_SCRIPT)}/{bottom.translate(_FROM_SCRIPT)}"
        if before.isalpha() or before in (")", "]"):
            return "^" + fraction
    # set off from a digit or another fraction, as "\\tfrac" is: "2½" is "2 1/2"
    return (" " if before.isnumeric() else "") + fraction + (" " if after.isdigit() and fraction[-1] != "/" else "")


def _folded(seen: Detexed) -> Detexed:
    """`fold`: the ASCII and Unicode spellings of math in `seen.text` written
    as the tokenizer reads them, each carrying the span of the whole spelling."""
    text, spans = seen.text, seen.spans
    out: list[str] = []
    new_spans: list[tuple[int, int]] = []
    last = 0
    for m in _FOLD.finditer(text):
        a, b = m.span()
        out.append(text[last:a])
        new_spans.extend(spans[last:a])
        symbol = _fold_piece(text, m)
        out.append(symbol)
        new_spans.extend([(spans[a][0], spans[b - 1][1])] * len(symbol))
        last = b
    if not last:
        return seen
    out.append(text[last:])
    new_spans.extend(spans[last:])
    return seen._replace(text="".join(out), spans=new_spans)


def detex(text: str, *, marks: bool = False, math: bool = False, fold: bool = False) -> Detexed:
    """`text` read as the plain math it renders as (module docstring), with
    the source span of every character.
    Identity when `has_tex(text)` is False (and, with `fold`, `folds(text)`
    too). Never raises on a str. `marks`, `math`, `fold`: the leak detector's
    three options (module docstring, THREE OPTIONS)."""
    text = text or ""
    if has_tex(text):
        spans: list[tuple[int, int]] = []
        scan = _Scan(text, marks, math)
        seen = Detexed(scan.convert(0, len(text), 0, spans), spans)
    else:
        seen = Detexed(text, [(i, i + 1) for i in range(len(text))])
    return _folded(seen) if fold else seen


def read_as_math(text: str | None) -> str:
    """A plain text read as `math=True` reads a run inside a math span: no
    whitespace, every letter followed by one space but an operator name kept
    one word ("PV = nRT" is "P V =n R T ", "sin xy" is "sin x y "): the
    one list, `_OPERATORS`, for a span's text and a key alike. The leak
    detector reads a key that looks like math this way
    (learning/leak_views.py); it holds no TeX to rewrite."""
    return _apart(text or "")


def plain(text: str | None) -> str:
    """`detex(text or "").text`."""
    return detex(text or "").text
