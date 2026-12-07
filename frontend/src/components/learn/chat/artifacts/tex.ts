// LaTeX in a lesson's math. The artifact writer sets a worked example's
// `math` in LaTeX without `$` ("5_{10} = 00000101_2", "a \rightarrow b",
// "x \,\&\, y"). The pane typesets it with the app's KaTeX (TexMath.tsx); a
// miniature, too small for typeset math, reads it as plain text.

/** Marks of code, looked for once TeX's own escapes (`\;`, `\{`) are gone. */
const CODE = /[;"'`]|==|!=|:=|\breturn\b/;
/** A TeX command (`\rightarrow`, `\,`, `\&`), a braced script (`_{10}`, `^{n}`),
 *  or a number's base written as a subscript (`101_2`, `x_1`). */
const TEX = /\\(?:[A-Za-z]+|[,;:!&%#{}|_ ])|[_^]\{|(?:^|[^\w])(?:\d+|[A-Za-z])_\d+\b/;

/** The math is LaTeX: it has TeX in it and no marks of code. */
export function isTex(text: string): boolean {
  if (!text || !TEX.test(text)) return false;
  return !CODE.test(text.replace(/\\./g, ""));
}

/** Words written into the math ("219 unsigned, and 256 - 219"): KaTeX would
 *  set them as a product of italic letters, so a run of them is set as text. */
const WORDS = /(?<![\\A-Za-z0-9{])([A-Za-z]{2,}(?:[\s,;:.]+[A-Za-z]{2,})*[,;:.]?)/g;

/** `tex` with its words as `\text{…}`, unless it already sets its own text. */
export function wordsAsText(tex: string): string {
  if (/\\(?:text|mathrm|operatorname|textbf|textit|texttt|mbox)\b/.test(tex)) return tex;
  return tex.replace(WORDS, (w: string) => `\\text{ ${w} }`);
}

/** The commands a plain line can say as one character. */
const SYMBOL: Record<string, string> = {
  rightarrow: "→", to: "→", longrightarrow: "→", leftarrow: "←", gets: "←", longleftarrow: "←",
  Rightarrow: "⇒", implies: "⇒", Leftarrow: "⇐", leftrightarrow: "↔", Leftrightarrow: "⇔", iff: "⇔", mapsto: "↦",
  oplus: "⊕", otimes: "⊗", land: "∧", wedge: "∧", lor: "∨", vee: "∨", neg: "¬", lnot: "¬",
  times: "×", cdot: "·", div: "÷", pm: "±", mp: "∓", ast: "*",
  le: "≤", leq: "≤", ge: "≥", geq: "≥", ne: "≠", neq: "≠", approx: "≈", equiv: "≡", sim: "~",
  ll: "≪", gg: "≫", mid: "|", vert: "|", lvert: "|", rvert: "|", Vert: "‖",
  infty: "∞", sum: "Σ", prod: "Π", sqrt: "√", in: "∈", notin: "∉", subseteq: "⊆", cup: "∪", cap: "∩", emptyset: "∅",
  ldots: "…", dots: "…", cdots: "⋯", lfloor: "⌊", rfloor: "⌋", lceil: "⌈", rceil: "⌉",
  alpha: "α", beta: "β", gamma: "γ", delta: "δ", epsilon: "ε", varepsilon: "ε", theta: "θ", lambda: "λ", mu: "μ", pi: "π", sigma: "σ",
  Theta: "Θ", Omega: "Ω", Delta: "Δ", Sigma: "Σ",
  quad: " ", qquad: " ", left: "", right: "", big: "", Big: "", displaystyle: "",
};
/** Commands whose braced argument is the text itself (`\text{carry}` → carry). */
const WRAPS = /\\(?:text|textbf|textit|texttt|mathrm|mathbf|mathit|mathtt|operatorname|boxed|overline|underline|hat|bar|vec)\s*\{([^{}]*)\}/g;

/** LaTeX as a plain line: symbols for the commands, spacing as spaces, a
 *  subscript dropped (`5_{10}` → 5), a power kept as `^`, braces gone. */
export function texToText(text: string): string {
  return text
    .replace(WRAPS, "$1")
    .replace(/\\frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, "($1)/($2)")
    .replace(/_\{[^{}]*\}|_[A-Za-z0-9]/g, "")
    .replace(/\^\{([^{}]*)\}/g, (_m, p: string) => (p.length > 1 ? `^(${p})` : `^${p}`))
    .replace(/\\([A-Za-z]+)/g, (_m, name: string) => SYMBOL[name] ?? name)
    .replace(/\\[,;:! ]/g, " ")
    .replace(/\\([&%#{}|_$])/g, "$1")
    .replace(/[{}]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Prose that carries a stray command ("then \rightarrow add one"): the
 *  commands as their symbols, everything else untouched. */
export function texSymbols(text: string): string {
  if (!/\\[A-Za-z,;&]/.test(text)) return text;
  return text
    .replace(/\\([A-Za-z]+)/g, (m, name: string) => SYMBOL[name] ?? m)
    .replace(/\\[,;: ]/g, " ")
    .replace(/\\&/g, "&");
}
