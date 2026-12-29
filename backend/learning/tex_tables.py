"""The tables learning/tex_plain.py reads (spec §13 A173): the control words
and what each renders as, the frontend's KaTeX macros, the patterns the
scanner matches and the ASCII spellings `fold` rewrites. Data only — the rules
that read them, and the docstring that states them, are tex_plain's. Pure,
stdlib only."""

from __future__ import annotations

import re

# How many constructs with arguments (\frac, \sqrt, ^{…}, …) may nest before
# the inner source is kept as written: a bound on the recursion, not a rule of
# the rewrite (real math nests three or four deep).
_MAX_DEPTH = 16
# The longest braced argument `marks` reads as one emphasised letter's group.
_MARK_GROUP_MAX_CHARS = 48
# How far before a fraction a digit is looked for (the mixed-number rule).
_DIGIT_LOOKBACK_CHARS = 16

_GREEK = {
    "alpha": "α", "beta": "β", "gamma": "γ", "delta": "δ", "epsilon": "ε", "varepsilon": "ε",
    "zeta": "ζ", "eta": "η", "theta": "θ", "vartheta": "θ", "iota": "ι", "kappa": "κ",
    "varkappa": "κ", "lambda": "λ", "mu": "μ", "nu": "ν", "xi": "ξ", "omicron": "ο", "pi": "π",
    "varpi": "π", "rho": "ρ", "varrho": "ρ", "sigma": "σ", "varsigma": "ς", "tau": "τ",
    "upsilon": "υ", "phi": "φ", "varphi": "φ", "chi": "χ", "psi": "ψ", "omega": "ω",
    "Gamma": "Γ", "Delta": "Δ", "Theta": "Θ", "Lambda": "Λ", "Xi": "Ξ", "Pi": "Π",
    "Sigma": "Σ", "Upsilon": "Υ", "Phi": "Φ", "Psi": "Ψ", "Omega": "Ω",
}  # fmt: skip
_SYMBOLS = {
    "cdot": "*", "times": "*", "ast": "*", "div": "÷", "over": "/", "pm": "±", "mp": "∓",
    "le": "≤", "leq": "≤", "leqslant": "≤", "ge": "≥", "geq": "≥", "geqslant": "≥",
    "ne": "≠", "neq": "≠", "approx": "≈", "lt": "<", "gt": ">",
    "to": "→", "rightarrow": "→", "longrightarrow": "→", "leftarrow": "←", "gets": "←",
    "Rightarrow": "⇒", "implies": "⇒", "Longrightarrow": "⇒",
    "Leftrightarrow": "⇔", "iff": "⇔", "leftrightarrow": "↔", "mapsto": "↦",
    "infty": "∞", "sum": "∑", "prod": "∏", "int": "∫", "partial": "∂", "nabla": "∇",
    "equiv": "≡", "sim": "∼", "propto": "∝", "in": "∈", "notin": "∉",
    "subset": "⊂", "subseteq": "⊆", "supset": "⊃", "supseteq": "⊇", "cup": "∪", "cap": "∩",
    "emptyset": "∅", "varnothing": "∅", "forall": "∀", "exists": "∃",
    "neg": "¬", "lnot": "¬", "land": "∧", "wedge": "∧", "lor": "∨", "vee": "∨",
    "angle": "∠", "circ": "∘", "degree": "°", "prime": "′", "bullet": "•",
    "ell": "ℓ", "hbar": "ℏ", "perp": "⊥", "parallel": "∥", "oplus": "⊕", "otimes": "⊗",
    "triangle": "△", "therefore": "∴", "because": "∵", "colon": ":",
    "ldots": "...", "cdots": "...", "dots": "...", "vdots": "...", "ddots": "...",
    "langle": "⟨", "rangle": "⟩", "lfloor": "⌊", "rfloor": "⌋", "lceil": "⌈", "rceil": "⌉",
    "vert": "|", "lvert": "|", "rvert": "|", "mid": "|", "Vert": "‖", "lVert": "‖", "rVert": "‖",
    "lbrace": "{", "rbrace": "}", "lbrack": "[", "rbrack": "]", "backslash": "\\",
    "bmod": " mod ", "mod": " mod ", "limsup": " lim sup ", "liminf": " lim inf ",
    "lparen": "(", "rparen": ")", "surd": "√",
}  # fmt: skip
#: the operator names KaTeX sets upright as ONE word ("\sin x", "\log n",
#: "\bmod"): the math reading (`math=True`) keeps such a name whole, written
#: "\sin" or as a run of letters in a span, and so does a key read as math
#: (tex_plain.read_as_math, learning/leak_views.math_key); every other letter
#: stands apart
_OPERATORS = frozenset(
    {"sin", "cos", "tan", "sec", "csc", "cot", "arcsin", "arccos", "arctan", "sinh", "cosh",
     "tanh", "coth", "log", "ln", "lg", "exp", "lim", "max", "min", "sup", "inf", "det", "dim",
     "ker", "deg", "gcd", "arg", "hom", "mod"}
)  # fmt: skip
#: what `math=True` sets as a unit: a run of letters (one word if an operator
#: name, else letters apart) or one other non-space character
_APART_UNIT = re.compile(r"[^\W\d_]+|\S")
_WIDE_SPACES = (
    "quad", "qquad", "enspace", "enskip", "space", "nobreakspace", "newline", "par",
    "operatorname",
)  # fmt: skip
#: spaces `math=True` reads as no space at all
_THIN_SPACES = ("thinspace", "medspace", "thickspace")
_DROPPED = (
    "big", "Big", "bigg", "Bigg", "bigl", "bigr", "Bigl", "Bigr", "biggl", "biggr", "Biggl",
    "Biggr", "bigm", "Bigm", "biggm", "Biggm",
    "displaystyle", "textstyle", "scriptstyle", "scriptscriptstyle", "limits", "nolimits",
    "nonumber", "notag", "hline", "centering", "noindent", "allowbreak", "nobreak", "strut",
    "mathstrut", "negthinspace", "negmedspace", "negthickspace", "tiny", "small", "normalsize",
    "large", "Large", "LARGE", "huge", "Huge", "rm", "sf", "tt", "cal", "unboldmath",
)  # fmt: skip
_WRAPPERS = (
    "text", "textbf", "textit", "texttt", "textrm", "textsf", "textnormal", "textup", "emph",
    "mathrm", "mathbf", "mathit", "mathsf", "mathtt", "mathbb", "mathcal", "mathfrak", "mathscr",
    "mathnormal", "boldsymbol", "bm", "pmb", "boxed", "fbox", "mbox", "hbox",
    "underline", "overline", "hat", "widehat", "bar", "vec", "tilde", "widetilde", "dot", "ddot",
    "check", "breve", "acute", "grave", "overrightarrow", "overleftarrow", "underbrace",
    "overbrace", "cancel", "bcancel", "xcancel", "sout", "mathop", "mathrel", "mathbin",
    "mathord", "mathopen", "mathclose", "mathpunct", "mathinner", "smash", "stackrel", "overset",
    "underset", "substack",
)  # fmt: skip
#: control word → what it is rewritten to (a word in no table keeps its name)
_WORDS: dict[str, str] = {
    **_GREEK,
    **_SYMBOLS,
    **dict.fromkeys(_WIDE_SPACES, " "),
    **dict.fromkeys(_THIN_SPACES, " "),
    **dict.fromkeys(_DROPPED, ""),
    **dict.fromkeys(_WRAPPERS, ""),
}
_FRACTIONS = ("frac", "dfrac", "tfrac", "cfrac", "genfrac")
_BINOMIALS = ("binom", "dbinom", "tbinom")
_DELIMITER_SIZES = ("left", "right", "middle")
# ("\label" and "\vspace" are not here: the frontend's KaTeX does not support
# them and shows them with their argument)
_HIDDEN_ARG = ("phantom", "hphantom", "vphantom", "color", "hspace")
#: a macro whose first argument(s) name a colour: how many, and whether what
#: it colours is set as text
_COLOURED = {"textcolor": (1, False), "colorbox": (1, True), "fcolorbox": (2, True)}
_LENGTHS = ("kern", "mkern", "hskip", "mskip")
_MODULOS = {"pmod": " (mod {})", "pod": " ({})"}
#: the old font switches: "{\bf C}" is a bold C
_SWITCHES = ("bf", "bfseries", "em", "it", "itshape", "boldmath")
_COLUMN_ENVIRONMENTS = frozenset({"array", "tabular", "subarray", "alignat", "alignedat"})
#: wrappers whose argument is set as TEXT (words, spaces kept), not as math
_TEXTUAL = frozenset(
    {"text", "textbf", "textit", "texttt", "textrm", "textsf", "textnormal", "textup", "emph",
     "mbox", "hbox", "fbox", "operatorname", "tag"}
)  # fmt: skip
# `marks`: the emphasis wrappers and what one capital inside them reads as
_BOX, _BOLD = ("[", "]"), ("_", "_")
_MARKED = {
    **dict.fromkeys(("boxed", "fbox"), _BOX),
    **dict.fromkeys(
        ("textbf", "emph", "textit", "underline", "mathbf", "boldsymbol", "bm", "pmb"), _BOLD
    ),
}
_CONTROL_SYMBOLS = {" ": " ", "!": "", "(": "", ")": "", "[": "", "]": ""}
_THIN_SYMBOLS = frozenset(",;:>")
_ROOTS = {"": "√", "2": "√", "3": "∛", "4": "∜"}
# A superscript that is a mark, not a power: written without its "^".
_SCRIPT_MARKS = {"∘": "°", "°": "°", "′": "'", "′′": "''", "′′′": "'''"}
_UNBRACED_MARKS = {"circ": "°", "degree": "°", "prime": "'"}

#: The frontend's KaTeX macros, name → expansion: the twin of `KATEX_MACROS` in
#: frontend/src/components/chat/MarkdownChat.tsx
#: (tests/test_learning_tex_plain.py pins the two together). Each is read as
#: its expansion renders, "#1" as the macro's argument.
KATEX_MACROS: dict[str, str] = {
    "\\R": "\\mathbb{R}",
    "\\Z": "\\mathbb{Z}",
    "\\N": "\\mathbb{N}",
    "\\Q": "\\mathbb{Q}",
    "\\C": "\\mathbb{C}",
    "\\F": "\\mathbb{F}",
    "\\E": "\\mathbb{E}",
    "\\Pr": "\\mathbb{P}",
    "\\norm": "\\left\\lVert #1 \\right\\rVert",
    "\\abs": "\\left\\lvert #1 \\right\\rvert",
    "\\set": "\\left\\{ #1 \\right\\}",
    "\\inner": "\\left\\langle #1 \\right\\rangle",
    "\\Var": "\\operatorname{Var}",
    "\\Cov": "\\operatorname{Cov}",
    "\\Tr": "\\operatorname{Tr}",
    "\\rank": "\\operatorname{rank}",
    "\\diag": "\\operatorname{diag}",
    "\\eps": "\\varepsilon",
    "\\dx": "\\,dx",
    "\\dy": "\\,dy",
    "\\dt": "\\,dt",
}
_ARGUMENT = "#1"
_MACROS = {name[1:]: expansion for name, expansion in KATEX_MACROS.items()}

_LETTERS = re.compile(r"[A-Za-z]+")
_AFTER_WORD = re.compile(r"[ \t]*(?:\r?\n[ \t]*)?")
_BLANKS = re.compile(r"[ \t]*")
_SIMPLE = re.compile(r"[^\W_]+(?:\.[0-9]+)?|\.[0-9]+")
_ROOT_INDEX = re.compile(r"\[\s{0,4}([^\]\[{}\\$\s]{1,8})\s{0,4}\]")
_ENVIRONMENT_NAME = re.compile(r"[ \t]*\{\s{0,4}([A-Za-z]{0,24})\*?\s{0,4}\}?")
_UNBRACED_MARK = re.compile(r"\\(circ|degree|prime)(?![A-Za-z])")
_BRACE_OR_ESCAPE = re.compile(r"\\[\s\S]|[{}]")
_MATH_DELIMITER = re.compile(r"\\[\s\S]|\$+")
_ONE_CAPITAL = re.compile(r"[A-Z]")
_BARE_CAPITAL = re.compile(r"[ \t]*([A-Z])(?![A-Za-z0-9])")
_NUMBER = r"(?:[0-9]+\.?[0-9]*|\.[0-9]+)"
# the "*" and the "[2pt]" a line break may carry
_LINE_BREAK_OPTION = re.compile(rf"\*?(?:\[[ \t]*[-+]?{_NUMBER}[ \t]*[a-z]{{2}}[ \t]*\])?")
# the length after "\kern" and its kin: "2pt", "-3mu", " 1em"
_LENGTH = re.compile(rf"(?:[ \t]*[-+]?[ \t]*{_NUMBER}[ \t]*(?:[a-z]{{2}})?)?")
# A construct (a fraction, a root, a binomial, a braced script) is set off by a
# space from a letter, a digit or another construct beside it (thin spaces and
# a math delimiter between), so the rendering never glues two of them into one
# token: "\frac{1}{2}\frac{1}{2}" is "1/2 1/2", "x^{3}\frac12" is "x^3 1/2".
_CONSTRUCT_BEFORE = re.compile(r"[A-Za-z0-9}\])](?:\s|\\[,!:;> ]|\$)*\Z")
_CONSTRUCT_AFTER = re.compile(r"(?:\s|\\[,!:;> ]|\$)*[A-Za-z0-9\\{]")
_COMMENT_END = re.compile(r"\n[ \t]*")
# Every character a rule reads; a run of anything else is copied as it stands.
_SPECIAL = re.compile(r"[\\${}^_&%~\x08\x0c\t\r\n]")

# JSON-eaten escapes: the letter each control character was, and the tails that
# complete a control word this module knows after TAB / CR / LF.
_EATEN_LETTER = {"\x0c": "f", "\x08": "b", "\t": "t", "\r": "r", "\n": "n"}
_BRACED_WORDS = frozenset(
    {*_WRAPPERS, *_FRACTIONS, *_BINOMIALS, *_HIDDEN_ARG, *_COLOURED, *_MODULOS,
     *(name for name, expansion in _MACROS.items() if _ARGUMENT in expansion),
     "sqrt", "begin", "end", "operatorname", "tag"}
)  # fmt: skip
_KNOWN_WORDS = frozenset(
    {*_WORDS, *_BRACED_WORDS, *_DELIMITER_SIZES, *_LENGTHS, *_SWITCHES, *_MACROS, "not"}
)


def _eaten_tails(letter: str) -> str:
    """The regex of what may follow the control character that was `letter`
    for the two to read as a known control word."""

    def tails(names) -> str:
        found = sorted(
            (n[1:] for n in names if n[0] == letter and len(n) > 1), key=len, reverse=True
        )
        return "|".join(found) if found else "(?!)"

    bare = tails(_KNOWN_WORDS - _BRACED_WORDS)
    braced = tails(_BRACED_WORDS)
    return rf"(?:(?:{bare})(?![A-Za-z])|(?:{braced})(?=[ \t]*\{{))"


_EATEN_KNOWN = {ch: re.compile(_eaten_tails(_EATEN_LETTER[ch])) for ch in "\t\r\n"}
_TEX = re.compile(r"[\\${}\x08\x0c]")

# `fold`: the ASCII spellings of math, written as the symbols. A Greek name is
# its letter only as a whole word in the macro's own spelling ("pi", "Delta");
# a digit may stand next to it ("2pi"), a letter may not.
_ASCII_SYMBOLS = {
    ">=": "≥", "<=": "≤", "!=": "≠", "->": "→", "=>": "⇒",
    "infinity": "∞", "Infinity": "∞", "inf": "∞", "sqrt": "√",
}  # fmt: skip
_ASCII_NAMES = {
    **{name: letter for name, letter in _GREEK.items() if not name.startswith("var")},
    **{name: symbol for name, symbol in _ASCII_SYMBOLS.items() if name.isalpha()},
}
# The Unicode spellings of math the A34 tokenizer cannot read (#920).
#: one character that is a whole fraction ("⅟" is a numerator with its slash)
_VULGAR_FRACTIONS = {
    "½": "1/2", "⅓": "1/3", "⅔": "2/3", "¼": "1/4", "¾": "3/4", "⅕": "1/5", "⅖": "2/5",
    "⅗": "3/5", "⅘": "4/5", "⅙": "1/6", "⅚": "5/6", "⅐": "1/7", "⅛": "1/8", "⅜": "3/8",
    "⅝": "5/8", "⅞": "7/8", "⅑": "1/9", "⅒": "1/10", "↉": "0/3", "⅟": "1/",
}  # fmt: skip
_SLASHES = "\u2044\u2215"  # FRACTION SLASH, DIVISION SLASH
_SUPERSCRIPT_DIGITS = "⁰¹²³⁴⁵⁶⁷⁸⁹"
_SUBSCRIPT_DIGITS = "₀₁₂₃₄₅₆₇₈₉"
#: superscript letters (the tokenizer reads only "ⁿ" and "ⁱ" as an exponent) → their letters
_SUPERSCRIPT_LETTERS = dict(
    zip(
        "ᵃᵇᶜᵈᵉᶠᵍʰʲᵏˡᵐᵒᵖʳˢᵗᵘᵛʷˣʸᶻᴬᴮᴰᴱᴳᴴᴵᴶᴷᴸᴹᴺᴼᴾᴿᵀᵁⱽᵂᵅᵝᵞᵟᵋᶿᵠᵡ",
        "abcdefghjklmoprstuvwxyzABDEGHIJKLMNOPRTUVWαβγδεθφχ",
        strict=True,
    )
)
_FROM_SCRIPT = str.maketrans(
    {
        **_SUPERSCRIPT_LETTERS,
        **dict(zip(_SUPERSCRIPT_DIGITS + _SUBSCRIPT_DIGITS + "⁺⁻⁼⁽⁾ⁿⁱ", "01234567890123456789+-=()ni", strict=True)),
    }
)
_LETTERS_UP = "".join(_SUPERSCRIPT_LETTERS)
_OTHERS_UP = _SUPERSCRIPT_DIGITS + "⁺⁻⁼⁽⁾ⁿⁱ"
# Every run below starts where no run of the same characters precedes it, so a
# long run is read once, never from each of its characters.
_FOLD = re.compile(
    r"(?<![^\W\d_])(?<!lim )(?:"
    + "|".join(sorted(_ASCII_NAMES, key=len, reverse=True))
    + r")(?![^\W\d_])|>=|<=|!=|->|=>"
    + rf"|(?P<vulgar>[{''.join(_VULGAR_FRACTIONS)}])"
    + rf"|(?<![{_OTHERS_UP}{_LETTERS_UP}])(?P<stacked>[{_SUPERSCRIPT_DIGITS}]+[/{_SLASHES}][{_SUBSCRIPT_DIGITS}]+)"
    + rf"|(?P<slash>[{_SLASHES}])"
    + rf"|(?<![{_OTHERS_UP}{_LETTERS_UP}])(?P<script>[{_OTHERS_UP}]*[{_LETTERS_UP}][{_OTHERS_UP}{_LETTERS_UP}]*)"
    + r"|(?P<accented>[^\W\d_][\u0300-\u036f]+)"
)
