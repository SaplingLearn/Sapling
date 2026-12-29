"""learning/tex_plain.py (spec §13 A173, issue #920): LaTeX read as the plain
math a student sees rendered — the rewrite the answer-leak detector judges
beside the source.

Pinned here: every rule of the module docstring, the contract of `Detexed`
(spans per character, monotone, inside the source, one span per rewritten
unit), identity when `has_tex` is False, and that no str makes it raise or
run long (unbalanced braces, a lone backslash, a half-streamed macro, control
characters, deep nesting, huge inputs).
"""

from __future__ import annotations

import ast
import random
import re
import time
from pathlib import Path

import pytest

from learning import tex_plain, tex_spans, tex_tables
from learning.checks import answer_run
from learning.tex_plain import Detexed, detex, has_tex, plain


@pytest.mark.parametrize(
    "source, expected",
    [
        # math delimiters are dropped; \$ is a literal dollar
        (r"$x$", "x"),
        (r"$$x$$", "x"),
        (r"\(x\)", "x"),
        (r"\[x\]", "x"),
        (r"It costs \$5.", "It costs $5."),
        # a control word swallows the whitespace after it
        (r"2\pi r", "2πr"),
        ("2\\pi\n r", "2πr"),
        (r"$2\pi r$", "2πr"),
        # fractions: a simple group bare, anything else in parentheses
        (r"\frac{1}{2}", "1/2"),
        (r"\dfrac{1}{2}", "1/2"),
        (r"\tfrac{1}{2}", "1/2"),
        (r"\cfrac{1}{2}", "1/2"),
        (r"\frac{x+1}{2}", "(x+1)/2"),
        (r"\frac{0.5}{2x}", "0.5/2x"),
        (r"\frac12", "1/2"),
        (r"\frac ab", "a/b"),
        (r"\frac{\pi}{2}", "π/2"),
        (r"\frac\pi2", "π/2"),
        (r"\frac{\frac{1}{2}}{\sqrt{3}}", "(1/2)/(√3)"),
        (r"\frac {1} {2}", "1/2"),
        (r"\binom{n}{k}", "(n choose k)"),
        (r"{1 \over 2}", "1 /2"),
        (r"{n \choose k}", "n  choose k"),
        # scripts: bare when simple, else ^(…)
        (r"x^{2}", "x^2"),
        (r"x^2", "x^2"),
        (r"x^{n-1}", "x^(n-1)"),
        (r"10^{-3}", "10^(-3)"),
        (r"a_{1}", "a_1"),
        (r"a_{n+1}", "a_(n+1)"),
        (r"e^{-x^{2}}", "e^(-x^2)"),
        (r"x^{}", "x"),
        (r"90^\circ", "90°"),
        (r"90^{\circ}", "90°"),
        (r"f^{\prime}(x)", "f'(x)"),
        (r"f^\prime(x)", "f'(x)"),
        # roots
        (r"\sqrt{2}", "√2"),
        (r"\sqrt 2", "√2"),
        (r"\sqrt{x+1}", "√(x+1)"),
        (r"\sqrt[3]{x}", "∛x"),
        (r"\sqrt[4]{x+1}", "∜(x+1)"),
        (r"\sqrt[n]{x}", "(n)√x"),
        # operators → the symbols the A34 tokenizer has
        (r"6 \cdot x", "6 *x"),
        (r"6 \times x", "6 *x"),
        (r"6 \ast x", "6 *x"),
        (r"6 \div 2", "6 ÷2"),
        (r"\pm 2", "±2"),
        (r"x \le 2, x \leq 2, x \ge 2, x \geq 2", "x ≤2, x ≤2, x ≥2, x ≥2"),
        (r"x \ne 2, x \neq 2, x \approx 2", "x ≠2, x ≠2, x ≈2"),
        (r"x \to 0, x \rightarrow 0", "x →0, x →0"),
        (r"p \Rightarrow q, p \implies q", "p ⇒q, p ⇒q"),
        (r"\infty, \sum, \prod, \int, \partial", "∞, ∑, ∏, ∫, ∂"),
        (r"x \not= 3", "x ≠ 3"),
        (r"x \not\in S", "x ∈S"),
        # Greek letters, variants as the plain letter
        (r"\alpha\beta\gamma \Delta \Omega", "αβγΔΩ"),
        (r"\epsilon \varepsilon \phi \varphi", "εεφφ"),
        # escaped characters are the character
        (r"50\%, \{a\}, a\_b, R\&D, \#1", "50%, {a}, a_b, R&D, #1"),
        (r"\|x\|", "|x|"),
        # spacing
        (r"a\,b\;c\:d\ e\quad f\qquad g", "a b c d e f g"),
        (r"a\!b", "ab"),
        (r"a \\ b", "a   b"),
        # sizing / style with no visible text
        (r"\left(x-3\right)^2", "(x-3)^2"),
        (r"\big(x\big)", "(x)"),
        (r"\Bigl[ x \Bigr]", "[ x ]"),
        (r"\displaystyle x", "x"),
        (r"\textstyle x", "x"),
        (r"\sum\limits_{i} x \nolimits", "∑_i  x "),
        (r"\left. y \right|_{0}", " y |_0"),
        (r"\left\{ x \right\}", "{ x }"),
        # wrappers reduced to their contents
        (r"\text{m/s}", "m/s"),
        (r"\textbf{bold} \textit{it} \texttt{tt}", "bold it tt"),
        (r"\mathrm{m} \mathbf{v} \mathit{x} \mathsf{s} \mathtt{t}", "m v x s t"),
        (r"\mathbb{R} \mathcal{L}", "R L"),
        (r"\operatorname{lcm}(a,b)", " lcm(a,b)"),
        (r"\boxed{42}", "42"),
        (r"\underline{x} \overline{AB}", "x AB"),
        (r"\hat{x} \bar{x} \vec{v} \tilde{x}", "x x v x"),
        (r"\vec v", "v"),
        (r"9.8\,\mathrm{m/s^2}", "9.8 m/s^2"),
        (r"9.8\,\text{m/s}^2", "9.8 m/s^2"),
        # environments
        (r"\begin{aligned} a &= b \\ c &= d \end{aligned}", "  a  = b   c  = d  "),
        (r"\begin{array}{cc} 1 & 2 \end{array}", "  1   2  "),
        ("Q&A", "Q&A"),
        (r"R&D \alpha", "R&D α"),
        # arguments that show no text
        (r"a\phantom{xyz}b", "a b"),
        (r"\textcolor{red}{x}", " x"),
        (r"\label{eq:1} x", " label eq:1 x"),  # KaTeX shows "\label" and its argument
        (r"\phantom{unclosed", " unclosed"),
        # an unknown control word keeps its name as a word
        (r"\sin x", " sin x"),
        (r"x\foo y", "x foo y"),
        (r"2\cos\theta", "2 cos θ"),
        # remaining bare braces are dropped
        (r"{a}{b}", "ab"),
        (r"{\bf x}", "x"),
    ],
)
def test_the_rewrite_rules(source, expected):
    assert plain(source) == expected
    assert has_tex(source) or source == expected


@pytest.mark.parametrize(
    "source, expected",
    [
        ("\x0crac{1}{2}", "1/2"),  # \f eaten: FORM FEED + "rac"
        ("\x0corall x", "∀x"),
        ("\x08eta", "β"),  # \b eaten: BACKSPACE + "eta"
        ("\x08oxed{4}", "4"),
        ("\x08ar{x}", "x"),
        ("\x0coo", " foo "),  # an unknown word keeps its name, the eaten letter restored
    ],
)
def test_json_eaten_form_feed_and_backspace_are_read_anywhere(source, expected):
    """U+000C and U+0008 are no prose character: each is a TeX signal of its own."""
    assert has_tex(source)
    assert plain(source) == expected


_EATEN_WHITESPACE = [
    ("3 \times 4", "3 *4"),  # \t eaten: TAB + "imes"
    ("5 \text{m}", "5 m"),
    ("x \to 0", "x →0"),
    ("\theta", "θ"),
    ("\tau", "τ"),
    ("\tfrac{1}{2}", "1/2"),
    ("\rho", "ρ"),  # \r eaten: CR + "ho"
    ("\right)", ")"),
    ("\rightarrow", "→"),
    ("x \neq 2", "x ≠2"),  # \n eaten: LF + "eq"
    ("\nu", "ν"),
    ("x \ne 2", "x ≠2"),
    ("\nabla f", "∇f"),
]


@pytest.mark.parametrize("source, expected", _EATEN_WHITESPACE)
def test_json_eaten_whitespace_escapes_are_read_in_a_text_that_holds_tex(source, expected):
    """TAB, CR and LF are read as an eaten escape only where the text holds
    another TeX signal: inside "$…$" they are."""
    assert has_tex(f"${source}$")
    assert plain(f"${source}$") == expected


@pytest.mark.parametrize("source, expected", _EATEN_WHITESPACE)
def test_json_eaten_whitespace_alone_is_no_tex(source, expected):
    """…and a text with no other TeX signal is plain prose: "3<TAB>imes 4" is
    left as it is (TAB, CR and LF are no TeX signal of their own). A brace is
    one: "<TAB>ext{m}" is read wherever it stands."""
    if "{" in source:
        assert has_tex(source) and plain(source) == expected
    else:
        assert not has_tex(source) and plain(source) == source


def test_a_newline_before_a_lone_tail_is_read_as_the_control_word():
    """The known limit of the JSON rule, pinned: an eaten escape and a line
    that starts with the same letters are one string."""
    assert plain("so $x$\nu = 3") == "so xν= 3"
    assert plain("then $x$\ne = 2.718") == "then x≠= 2.718"
    assert plain("so\nu = 3") == "so\nu = 3"  # no other TeX signal: prose


@pytest.mark.parametrize(
    "source, expected",
    [
        (r"\boxed{C}", "[C]"),
        (r"\fbox{C}", "[C]"),
        (r"\textbf{C}", "_C_"),
        (r"\emph{C}", "_C_"),
        (r"\textit{C}", "_C_"),
        (r"\underline{C}", "_C_"),
        (r"\boxed{ C }", "[C]"),
        (r"\boxed{\text{C}}", "[C]"),
        (r"\boxed{\textbf{C}}", "_C_"),
        (r"\textbf{Carbon}", "Carbon"),
        (r"\boxed{42}", "42"),
        (r"\mathbf{A}", "_A_"),  # bold math is emphasis too (an accepted over-read: a matrix)
        (r"\boldsymbol{A}", "_A_"),
        (r"\bm{C}", "_C_"),
        (r"{\bf C}", "_C_"),
        (r"\colorbox{yellow}{C}", "[C]"),
        (r"\fcolorbox{red}{yellow}{C}", "[C]"),
        (r"\textcolor{red}{C}", "[C]"),
        (r"\boxed C", "[C]"),
        (r"\textbf{C", "C"),  # unclosed: the bare wrapper
        (r"\textbf C", "_C_"),
        (r"\mathbf{AB}", "AB"),
    ],
)
def test_marks_keep_one_emphasised_letter(source, expected):
    assert detex(source, marks=True).text == expected
    assert "_" not in plain(source) and "[" not in plain(source)


@pytest.mark.parametrize(
    "source, expected",
    [
        ("\\", "\\"),  # a lone backslash
        ("a\\", "a\\"),
        (r"\fra", " fra "),  # a half-streamed macro
        (r"\frac", "/"),
        (r"\frac{1}", "1/"),
        (r"\frac{1}{", "1/"),
        (r"\frac{1}{2", "1/2"),
        (r"\frac{1", "1/"),
        (r"\sqrt", "√"),
        (r"\sqrt[3", "√([) 3"),
        (r"x^{", "x"),
        (r"x^{2", "x^2"),
        (r"\begin", " "),
        (r"\begin{ali", " "),
        (r"\text{abc", "abc"),
        ("{{{", ""),
        ("}}}", ""),
        ("}{", ""),
        ("$", ""),
        (r"\frac{1}{2}}", "1/2"),
        (r"\frac}", "/"),
        (r"$\frac$", "/"),
        ("\x00\x01\x1f", "\x00\x01\x1f"),
        ("\x0c", "\x0c"),
        ("\x08 x", "\x08 x"),
    ],
)
def test_malformed_tex_is_read_as_far_as_it_goes(source, expected):
    assert plain(source) == expected


def _check(source: str) -> Detexed:
    """The contract of one rewrite: a span per character, monotone, inside the
    source, non-empty; identity when has_tex is False."""
    out = detex(source)
    assert isinstance(out, Detexed)
    assert len(out.spans) == len(out.text)
    prev = (0, 0)
    for start, end in out.spans:
        assert 0 <= start < end <= len(source)
        assert start >= prev[0] and end >= prev[1]
        prev = (start, end)
    if not has_tex(source):
        assert out.text == source
        assert out.spans == [(i, i + 1) for i in range(len(source))]
    assert plain(source) == out.text
    marked = detex(source, marks=True)
    assert len(marked.spans) == len(marked.text)
    return out


def test_spans_follow_checks_normalised_convention():
    """An unchanged character spans itself; every character a rewritten unit
    becomes spans the whole unit, so a cut never lands inside one."""
    out = detex(r"a\frac{1}{2}b")
    assert out.text == "a 1/2 b"  # a construct is set off from a letter beside it
    assert out.spans == [(0, 1), *[(1, 12)] * 5, (12, 13)]
    out = detex(r"2\pi r")
    assert out.text == "2πr" and out.spans == [(0, 1), (1, 5), (5, 6)]  # "\pi " with its space
    out = detex(r"x^{n-1}")
    assert out.text == "x^(n-1)" and set(out.spans[1:]) == {(1, 7)}
    out = detex(r"\frac{\sqrt{2}}{2}")  # a nested construct spans the outer one
    assert set(out.spans) == {(0, 18)}
    out = detex(r"\text{ab}")  # a wrapper's contents span themselves
    assert out.text == "ab" and out.spans == [(6, 7), (7, 8)]
    out = detex("$x$")
    assert out.text == "x" and out.spans == [(1, 2)]


def test_plain_text_is_returned_as_it_is():
    for source in ("", "The derivative of 3x^2 is 6x.", "a_b ^ c & d ~ 50% (x) [y] 1/2", "2πr ≤ 6 × 10⁻³"):
        assert not has_tex(source)
        assert _check(source).text == source
    assert plain(None) == "" and plain("") == "" and not has_tex(None) and not has_tex("")
    assert detex("") == Detexed("", [])


_FRAGMENTS = [
    "\\", "$", "$$", "{", "}", "^", "_", "&", "%", "~", "#", " ", "\n", "\t", "\r", "\x0c", "\x08",
    "\\frac", "\\dfrac", "\\sqrt", "[3]", "\\text", "\\textbf", "\\boxed", "\\begin", "\\end",
    "{aligned}", "{array}", "\\left", "\\right", ".", "(", ")", "\\pi", "\\cdot", "\\times",
    "\\not", "=", "\\,", "\\!", "\\\\", "\\{", "\\}", "\\$", "\\phantom", "\\color", "\\foo",
    "\\fra", "\\circ", "\\prime", "x", "y", "2", "0.5", "10", "imes", "ho", "eq", "u", "rac",
    "eta", "the answer", "is", "é", "π", "²", "𝑥", "​", "\x00", "퟿",
]  # fmt: skip


def test_seeded_fuzz_never_raises_and_keeps_the_contract():
    rng = random.Random(920)
    for _ in range(4000):
        source = "".join(rng.choice(_FRAGMENTS) for _ in range(rng.randint(0, 24)))
        _check(source)


def test_seeded_fuzz_of_raw_characters():
    rng = random.Random(173)
    alphabet = "\\${}^_&[]()%~ \n\t\r\x0c\x08abfnrtux012.,=/+-|*"
    for _ in range(4000):
        _check("".join(rng.choice(alphabet) for _ in range(rng.randint(0, 40))))


def test_a_lone_surrogate_and_every_control_character_are_read():
    for code in [*range(0, 0x20), 0x7F, 0x85, 0x2028, 0xD800, 0xDFFF, 0xFFFF, 0x10FFFF]:
        ch = chr(code)
        for source in (ch, f"\\{ch}", f"\\frac{ch}{ch}", f"x^{{{ch}}}", f"{ch}rac{{1}}{{2}}"):
            _check(source)


@pytest.mark.parametrize(
    "source",
    [
        "{" * 50_000,
        "}" * 50_000,
        "{" * 25_000 + "}" * 25_000,
        "\\frac{" * 20_000,
        "\\frac{" * 20_000 + "}" * 20_000,
        "\\frac" * 20_000,
        "\\sqrt[" * 20_000,
        "^{" * 30_000,
        "\\textbf{" * 15_000 + "C" + "}" * 15_000,
        "\\begin{" * 20_000,
        "\\" * 100_001,
        "$" * 100_000,
        "\\phantom{" * 20_000,
        "\x0c" * 50_000 + "rac",
        "$" + "\n" * 50_000 + "u",
        "x^{2}+\\frac{1}{2} " * 10_000,
        "word " * 40_000 + "\\pi",
    ],
)
def test_huge_and_deeply_nested_inputs_neither_raise_nor_run_long(source):
    """Linear time and a bounded stack: ~100k characters of the worst shapes
    finish well inside a bound that a quadratic pass would miss by orders of
    magnitude (a quadratic pass over 100k characters takes minutes)."""
    started = time.perf_counter()
    out = detex(source)
    marked = detex(source, marks=True)
    assert has_tex(source)
    assert time.perf_counter() - started < 5.0
    assert len(out.spans) == len(out.text) and len(marked.spans) == len(marked.text)


def test_the_time_is_linear_in_the_input():
    """Doubling the input at most doubles the work, with room for noise (a
    quadratic pass would quadruple it)."""
    unit = "so $x^{2}+\\frac{1}{2}\\sqrt{3}$ and \\textbf{C} {{ \\foo } "

    def best(n: int) -> float:
        source = unit * n
        times = []
        for _ in range(3):
            started = time.perf_counter()
            detex(source, marks=True)
            times.append(time.perf_counter() - started)
        return min(times)

    small, large = best(2_000), best(8_000)
    assert large < small * 8, (small, large)


def test_nesting_past_the_depth_bound_is_kept_as_written():
    depth = tex_plain._MAX_DEPTH
    source = "\\frac{" * (depth + 3) + "1}{2}" + "}{2}" * (depth + 2)
    out = _check(source)
    assert "\\frac{1}{2}" in out.text  # the innermost source, not rewritten
    assert out.text.count("/") >= depth  # every level up to the bound is


@pytest.mark.parametrize(
    "latex, plain_spelling",
    [
        (r"$6 \cdot x^{2}$", "6x^2"),
        (r"$6 \times x^2$", "6x^2"),
        (r"$9.8\,\mathrm{m/s^2}$", "9.8 m/s^2"),
        (r"$\left(x-3\right)^{2}$", "(x-3)^2"),
        (r"$\frac{1}{2}$", "1/2"),
        (r"$\frac{1}{2}x^2$", "1/2 x^2"),
        (r"${1 \over 2}$", "1/2"),
        (r"$2\pi r$", "2πr"),
        (r"$\sqrt{2}$", "√2"),
        (r"$2.5 \times 10^{-3}$", "2.5 × 10^-3"),
        (r"$x \leq 3$", "x ≤ 3"),
        (r"$x \neq 3$", "x ≠ 3"),
        (r"$\Delta H = -92\ \text{kJ}$", "ΔH = -92 kJ"),
        (r"$50\%$", "50%"),
        (r"$O(n \log n)$", "O(n log n)"),
        (r"$\mathrm{H_2O}$", "H_2O"),
        (r"$a_{n} = 2^{n}$", "a_n = 2^n"),
    ],
)
def test_a_latex_spelling_has_the_a34_tokens_of_its_plain_spelling(latex, plain_spelling):
    """What the module is for: the rewrite reads as the plain answer does to
    the A34 tokenizer (learning.checks.answer_tokens)."""
    assert answer_run(plain(latex)) == answer_run(plain_spelling)


@pytest.mark.parametrize(
    "source, expected",
    [
        (r"$\sin x$", "sin x "),
        ("$sin x$", "sin x "),  # a run spelling an operator name is one word too
        (r"$\log xy$", "log x y "),
        ("$xsin$", "x s i n "),  # a longer run is letters apart
    ],
)
def test_math_keeps_an_operator_name_one_word(source, expected):
    assert detex(source, math=True).text.split() == expected.split()


def test_read_as_math_keeps_operator_names_whole():
    assert tex_plain.read_as_math("sin xy + z") == "sin x y +z "
    assert tex_plain.read_as_math("PV = nRT") == "P V =n R T "


def test_the_module_is_pure_stdlib():
    """No I/O and nothing of the app: tex_plain imports `bisect`, `typing` and
    its own tables (learning/tex_tables.py), which import `re` alone
    (learning.params would be allowed; it is not needed)."""
    allowed = {
        tex_plain: {"__future__", "bisect", "re", "typing", "unicodedata", "learning.tex_spans", "learning.tex_tables"},
        tex_tables: {"__future__", "re"},
        tex_spans: {"__future__", "bisect", "re", "typing"},
    }
    for module, expected in allowed.items():
        tree = ast.parse(Path(module.__file__).read_text())
        imported = set()
        for node in ast.walk(tree):
            if isinstance(node, ast.Import):
                imported |= {a.name for a in node.names}
            elif isinstance(node, ast.ImportFrom):
                imported.add(node.module)
        assert imported == expected, module.__name__
        calls = {getattr(n.func, "id", None) for n in ast.walk(tree) if isinstance(n, ast.Call)}
        assert not calls & {"open", "print", "eval", "exec", "__import__"}


# ── round 2: the rules the detector's math and folded views read ─────────────


@pytest.mark.parametrize(
    "source, expected",
    [
        (r"$x \equiv 3 \pmod{5}$", "x ≡3  (mod 5)"),
        (r"$x \equiv 3 \bmod 5$", "x ≡3  mod 5"),
        (r"$a \mod b$", "a  mod b"),
        (r"$\pod{5}$", " (5)"),
        (r"$\limsup x$", " lim sup x"),
        (r"$2\tfrac{1}{2}$", "2 1/2"),  # a mixed number: the whole part stands apart
        (r"$2\,\tfrac{1}{2}$", "2  1/2"),
        (r"$\tfrac{1}{2}3$", "1/2 3"),
        (r"$6\>x$", "6 x"),
        (r"$6\kern2mu x$", "6  x"),
        (r"$6\mkern-3mu x$", "6  x"),
        (r"$6\hskip2pt x$", "6  x"),
        (r"$6\mskip 1.5mu x$", "6  x"),
        (r"$a \\[2pt] b$", "a   b"),  # a line break with its option
        (r"$a \\* b$", "a   b"),
        (r"$x = 3 \tag{8}$", "x = 3  (8)"),
        (r"$\colorbox{yellow}{x}$", " x"),
        (r"$\fcolorbox{red}{yellow}{x}$", " x"),
        ("$6% note\nx^2$", "6x^2"),  # a comment in a closed span
        ("$6% note$", "6"),
        ("$6% note", "6% note"),  # an open span: "%" is a percent sign (a stream may be cut there)
        ("6% of it", "6% of it"),
        (r"$\R$", "R"),  # the frontend's macros, as they render
        (r"$\eps$", "ε"),
        (r"$\norm{x}$", "‖x ‖"),
        (r"$\abs{x}$", "|x |"),
        (r"$\set{1, 2}$", "{ 1, 2 }"),
        (r"$f(x)\dx$", "f(x) dx"),
        (r"$\Var X$", " VarX"),
    ],
)
def test_the_round_2_rewrite_rules(source, expected):
    assert plain(source) == expected


@pytest.mark.parametrize(
    "source, expected",
    [
        (r"$PV=nRT$", "P V =n R T "),
        (r"$P V = n R T$", "P V =n R T "),
        (r"$F = m a$", "F =m a "),
        (r"$2 x y$", "2x y "),
        (r"$2xy$", "2x y "),
        (r"$\frac{1}{2} m v^{2}$", "1/2 m v ^2"),
        (r"$10\,000$", "10000"),
        (r"$10\!000$", "10000"),
        (r"$2\pi\,r$", "2π r "),
        (r"$2\pi r$", "2π r "),
        (r"$6\kern2mu x^2$", "6x ^2"),
        (r"$\sin x$", " sin x "),  # a kept macro name stays a word
        (r"$\text{is an}$ x", "is an x"),  # a text wrapper is text; outside spans nothing changes
        (r"$x\ y$", "x y "),  # a control space is thin in math ("1\ 000" is 1000)
        (r"$1\ 000 + 1~000$", "1000+1000"),
        (r"$x\quad y$", "x  y "),
        ("no math here, PV = nRT", "no math here, PV = nRT"),
        (r"So $a_n$ and $i s$.", "So a _n  and i s ."),
    ],
)
def test_math_mode_reads_a_span_as_math(source, expected):
    """KaTeX sets "$P V = n R T$" exactly as "$PV=nRT$": source whitespace and
    thin spaces vanish in a span and every letter stands apart."""
    out = detex(source, math=True)
    assert out.text == expected
    assert len(out.spans) == len(out.text)


@pytest.mark.parametrize(
    "source, expected",
    [
        ("pi/2", "π/2"),
        ("2pi", "2π"),
        ("Delta H", "Δ H"),
        ("x >= 3, x <= 3, x != 3", "x ≥ 3, x ≤ 3, x ≠ 3"),
        ("x -> infinity", "x → ∞"),
        ("p => q", "p ⇒ q"),
        ("sup is inf", "sup is ∞"),  # the known limit: an infimum reads as ∞
        ("sqrt(2)", "√(2)"),
        ("sum and int and prod and lim", "sum and int and prod and lim"),  # operator words stay
        ("spinach, pine, alphabet, betamax", "spinach, pine, alphabet, betamax"),  # whole words only
        (r"$\frac{pi}{2}$", "π/2"),
    ],
)
def test_fold_writes_the_ascii_spellings_of_math_as_symbols(source, expected):
    out = detex(source, fold=True)
    assert out.text == expected
    assert tex_plain.folds(source) is (out.text != detex(source).text)


def test_fold_spans_cover_the_whole_ascii_spelling():
    out = detex("x -> infinity", fold=True)
    assert out.text == "x → ∞"
    assert out.spans[2] == (2, 4) and out.spans[4] == (5, 13)


@pytest.mark.parametrize("options", [dict(), dict(marks=True), dict(math=True), dict(fold=True), dict(marks=True, math=True, fold=True)])
def test_every_option_keeps_the_contract_on_fuzzed_input(options):
    rng = random.Random(2026)
    extra = ["pi", ">=", "infinity", "\\pmod", "\\tfrac", "\\kern", "2mu", "\\tag", "\\colorbox", "{y}", "% c\n", "\\eps", "PV", " "]
    for _ in range(2000):
        source = "".join(rng.choice(_FRAGMENTS + extra) for _ in range(rng.randint(0, 24)))
        out = detex(source, **options)
        assert len(out.spans) == len(out.text)
        prev = (0, 0)
        for start, end in out.spans:
            assert 0 <= start < end <= len(source) and start >= prev[0] and end >= prev[1], (source, options)
            prev = (start, end)
        if not has_tex(source) and not (options.get("fold") and tex_plain.folds(source)):
            assert out.text == source
        if not tex_plain.has_math(source):
            assert out == detex(source, marks=options.get("marks", False), fold=options.get("fold", False))


@pytest.mark.parametrize("source", ["$" + "1" * 100_000 + "$", "$" + "a " * 50_000, "pi " * 30_000, "$" + "% c\n" * 25_000 + "$", "$" + "\\kern" * 20_000, "$" + "2\\tfrac{1}{2}" * 8_000])
def test_every_option_is_linear_on_huge_inputs(source):
    started = time.perf_counter()
    out = detex(source, marks=True, math=True, fold=True)
    assert time.perf_counter() - started < 5.0
    assert len(out.spans) == len(out.text)


_MARKDOWN_CHAT = Path(__file__).resolve().parents[2] / "frontend" / "src" / "components" / "chat" / "MarkdownChat.tsx"


def test_katex_macros_are_the_frontends():
    """tex_plain.KATEX_MACROS is the twin of MarkdownChat.tsx's KATEX_MACROS:
    a macro the chat renders and the detector reads as an unknown word would
    let a key through (or keep a false hit)."""
    src = _MARKDOWN_CHAT.read_text(encoding="utf-8")
    block = re.search(r"const KATEX_MACROS[^=]*=\s*Object\.freeze\(\{\n(.*?)\n\}\);", src, re.S)
    assert block, "MarkdownChat.tsx no longer declares KATEX_MACROS in its fixed shape"
    lines = [line for line in block.group(1).splitlines() if line.strip()]
    pairs = [re.fullmatch(r'\s*"((?:[^"\\]|\\.)*)":\s*"((?:[^"\\]|\\.)*)",?', line) for line in lines]
    assert all(pairs), [line for line, m in zip(lines, pairs, strict=True) if not m]
    frontend = {ast.literal_eval(f'"{m.group(1)}"'): ast.literal_eval(f'"{m.group(2)}"') for m in pairs}
    assert frontend == tex_plain.KATEX_MACROS
