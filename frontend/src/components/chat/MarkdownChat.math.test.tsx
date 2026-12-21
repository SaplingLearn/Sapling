// @vitest-environment jsdom
/**
 * The math a tutor turn carries, through the real pipeline (MarkdownChat:
 * normalizeMathDelimiters, remark-math, rehype-katex), in both profiles:
 * "rich" (the tutor's own writing) and "inert" (the Learn page's transcript).
 */
import fs from "node:fs";
import path from "node:path";
import React from "react";
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { MarkdownChat } from "./MarkdownChat";

const R = String.raw;
const PROFILES = ["rich", "inert"] as const;

function draw(markdown: string, profile: (typeof PROFILES)[number]) {
  return render(<MarkdownChat profile={profile}>{markdown}</MarkdownChat>).container;
}

/** The TeX source KaTeX keeps beside each formula, in document order. */
function sources(container: HTMLElement): string[] {
  return [...container.querySelectorAll('annotation[encoding="application/x-tex"]')].map((a) => a.textContent ?? "");
}

describe.each(PROFILES)("math a tutor writes (%s)", (profile) => {
  it.each([
    ["a power", R`The square $x^2$ grows.`, "msup"],
    ["a fraction", R`Then $\frac{a+b}{c}$ is the mean.`, "mfrac"],
    ["a root", R`Take $\sqrt{x}$ of it.`, "msqrt"],
  ])("sets %s inline, in its sentence", (_name, markdown, element) => {
    const c = draw(markdown, profile);
    expect(c.querySelectorAll(".katex")).toHaveLength(1);
    expect(c.querySelector(".katex-error")).toBeNull();
    expect(c.querySelector(".katex-display")).toBeNull();
    expect(c.querySelector(`p > .katex math ${element}`)).not.toBeNull();
  });

  it.each([
    ["bmatrix", R`\begin{bmatrix} 1 & 2 \\ 3 & 4 \end{bmatrix}`],
    ["pmatrix", R`\begin{pmatrix} a & b \\ c & d \end{pmatrix}`],
    ["aligned", R`\begin{aligned} 2x + 1 &= 7 \\ x &= 3 \end{aligned}`],
    ["cases", R`f(x) = \begin{cases} x & x \ge 0 \\ -x & x < 0 \end{cases}`],
  ])("sets a %s as display math, however its $$ fences are laid out", (_name, tex) => {
    const lines = tex.replace(/ \\\\ /g, " \\\\\n");
    const layouts = [
      `$$${tex}$$`, // one line
      `$$\n${tex}\n$$`, // each fence on its own line
      `$$${lines}$$`, // several lines, the fences on the math's own lines
      `Here it is:\n$$ ${lines}\n$$\nand the text after it.`,
      `1. A step: $$${tex}$$\n2. The next step.`,
    ];
    for (const markdown of layouts) {
      const c = draw(markdown, profile);
      expect(c.querySelector(".katex-error"), markdown).toBeNull();
      expect(c.querySelectorAll(".katex-display > .katex"), markdown).toHaveLength(1);
      expect(c.querySelector(".katex-display math mtable"), markdown).not.toBeNull();
      expect(sources(c)[0].replace(/\s+/g, " "), markdown).toBe(tex);
    }
  });

  it("keeps the text after a block whose fences share the math's lines", () => {
    // remark-math alone reads `$$\begin{bmatrix}` as a fence with an info
    // string and runs the block to the end of the message.
    const c = draw("So\n\n$$\\begin{bmatrix}\n1 & 2 \\\\\n3 & 4\n\\end{bmatrix}$$\n\nand **that** is it.", profile);
    expect(c.querySelector(".katex-error")).toBeNull();
    expect(c.querySelector("strong")?.textContent).toBe("that");
    expect(c.textContent).toContain("is it.");
  });

  it("reads \\(…\\) as inline math and \\[…\\] as display math", () => {
    const c = draw(R`With \( x^2 \) inline, and on its own: \[ \frac{a+b}{c} \]`, profile);
    expect(c.querySelector(".katex-error")).toBeNull();
    expect(sources(c)).toEqual(["x^2", R`\frac{a+b}{c}`]);
    const [inline, display] = [...c.querySelectorAll(".katex")];
    expect(inline.closest(".katex-display")).toBeNull();
    expect(display.parentElement).toHaveClass("katex-display");
    expect(c.textContent).not.toContain("\\(");
    expect(c.textContent).not.toContain("\\[");
  });

  it("draws a \\[…\\] block over several lines, in the list item that holds it", () => {
    const markdown = "1. Solve:\n   \\[\n   \\begin{aligned}\n   2x &= 6 \\\\\n   x &= 3\n   \\end{aligned}\n   \\]\n2. Check \\(x = 3\\).";
    const c = draw(markdown, profile);
    expect(c.querySelector(".katex-error")).toBeNull();
    const items = c.querySelectorAll("ol > li");
    expect(items).toHaveLength(2);
    expect(items[0].querySelector(".katex-display math mtable")).not.toBeNull();
    expect(items[1].querySelector(".katex")).not.toBeNull();
    expect(items[1].querySelector(".katex-display")).toBeNull();
  });

  it("leaves LaTeX delimiters in code as code", () => {
    const c = draw("Type `\\(x\\)` for inline math:\n\n```latex\n\\[ x^2 \\]\n```", profile);
    expect(c.querySelector(".katex")).toBeNull();
    expect(c.querySelector("p code")?.textContent).toBe(R`\(x\)`);
    expect(c.querySelector("pre code")?.textContent).toContain(R`\[ x^2 \]`);
  });

  it("keeps a matrix row's \\\\[2pt] as the row break it is", () => {
    const c = draw(R`$$\begin{bmatrix} 1 & 2 \\[2pt] 3 & 4 \end{bmatrix}$$`, profile);
    expect(c.querySelector(".katex-error")).toBeNull();
    expect(c.querySelectorAll(".katex-display mtable mtr")).toHaveLength(2);
  });
});

describe.each(PROFILES)("brackets Markdown escapes in prose (%s)", (profile) => {
  // MarkdownChat also draws study guides, quiz answers and flashcards, where
  // `\[` and `\(` are escaped brackets far more often than math.
  it.each([
    [R`Read arr\[i\] and then arr\[i + 1\].`, "Read arr[i] and then arr[i + 1]."],
    [R`Call f\(x\) on the cell x\[0\]\[1\].`, "Call f(x) on the cell x[0][1]."],
    [R`As shown \[1\], and in \[2, 3\] and \[S1-S3\].`, "As shown [1], and in [2, 3] and [S1-S3]."],
  ])("draws %s as Markdown always has: no math", (markdown, text) => {
    const c = draw(markdown, profile);
    expect(c.querySelector(".katex")).toBeNull();
    expect(c.querySelector(".katex-error")).toBeNull();
    expect(c.textContent).toBe(text);
  });

  it("still sets a lone variable in \\(…\\) as math, beside an escaped index", () => {
    const c = draw(R`With \(x\) the index, arr\[i\] is read.`, profile);
    expect(sources(c)).toEqual(["x"]);
    expect(c.textContent).toContain("arr[i] is read.");
  });
});

describe.each(PROFILES)("dollar signs that are money (%s)", (profile) => {
  it("shows \\$5 as a literal $5, not math", () => {
    const c = draw(R`It costs \$5 today.`, profile);
    expect(c.querySelector(".katex")).toBeNull();
    expect(c.textContent).toBe("It costs $5 today.");
  });

  it("shows two escaped amounts in one sentence as written", () => {
    const c = draw(R`A ticket is \$5 and a pass is \$10, so $x = 2$ tickets cost as much.`, profile);
    expect(c.textContent).toContain("A ticket is $5 and a pass is $10, so ");
    expect(sources(c)).toEqual(["x = 2"]);
  });

  it("leaves one unescaped $ in finished text as the character it is", () => {
    const c = draw("It costs $5 today.", profile);
    expect(c.querySelector(".katex")).toBeNull();
    expect(c.textContent).toBe("It costs $5 today.");
  });

  // PINNED, NOT WANTED: remark-math's `singleDollarTextMath` is on (its
  // default, and what lets `$x^2$` work), so two unescaped amounts in one
  // paragraph pair up and the words between them are set as math. The tutor's
  // prompt has it write `\$`; this test is here so nobody is surprised, and so
  // a change of that behaviour is a decision. Do not "fix" it by asserting text.
  it("pairs two unescaped amounts into math (known behaviour)", () => {
    const c = draw("Between $5 and $10 total.", profile);
    expect(sources(c)).toEqual(["5 and "]);
    expect(c.querySelector("p")?.firstChild?.textContent).toBe("Between ");
    expect(c.querySelector("p")?.lastChild?.textContent).toBe("10 total.");
  });
});

describe.each(PROFILES)("text that only looks like LaTeX math (%s)", (profile) => {
  it("keeps an amount's $ a currency sign: a formula after it stays as written", () => {
    const c = draw(R`It costs $5, so \(x\) is the price.`, profile);
    expect(c.querySelector(".katex")).toBeNull();
    expect(c.textContent).toBe("It costs $5, so (x) is the price.");
  });

  it("shows \\(5%\\) as (5%), where KaTeX would drop the percent as a TeX comment", () => {
    const c = draw(R`Half is \(50%\), or \(50\%\).`, profile);
    expect(sources(c)).toEqual([R`50\%`]);
    expect(c.textContent).toContain("Half is (50%), or ");
  });

  it("keeps a fenced block after a list marker as code", () => {
    const c = draw("- ~~~\n  \\(x\\)\n  ~~~", profile);
    expect(c.querySelector(".katex")).toBeNull();
    expect(c.querySelector("li pre code")?.textContent).toBe("\\(x\\)\n");
  });
});

describe("a link whose destination holds an escaped parenthesis", () => {
  it("links where Markdown says, with its label set as math", () => {
    const c = draw(R`[\(f\)](https://example.com/wiki/F_\(m\))`, "rich");
    expect(c.querySelector("a")?.getAttribute("href")).toBe("https://example.com/wiki/F_(m)");
    expect(sources(c)).toEqual(["f"]);
  });
});

describe.each(PROFILES)("a formula KaTeX cannot set (%s)", (profile) => {
  it("shows its source as text in the error token, and the rest of the message as usual", () => {
    const c = draw(R`Before $\frac{1}{$ and after, with $x^2$ still set.`, profile);
    const error = c.querySelector<HTMLElement>(".katex-error");
    expect(error?.textContent).toBe(R`\frac{1}{`);
    expect(error?.getAttribute("style")).toContain("var(--err)");
    expect(error?.getAttribute("title")).toContain("KaTeX parse error");
    expect(c.textContent).toContain("Before ");
    expect(c.textContent).toContain(" and after, with ");
    expect(sources(c)).toEqual(["x^2"]);
  });

  it("shows a broken display block the same way", () => {
    const c = draw("Before\n\n$$\n\\begin{bmatrix} 1 & 2\n$$\n\nAfter", profile);
    const error = c.querySelector<HTMLElement>(".katex-error");
    expect(error?.textContent).toBe(R`\begin{bmatrix} 1 & 2`);
    expect(error?.getAttribute("style")).toContain("var(--err)");
    expect(c.textContent).toContain("Before");
    expect(c.textContent).toContain("After");
  });

  it("shows an unknown command in place, in the same token, and sets the rest", () => {
    const c = draw(R`$\notacommand{x} + \frac{1}{2}$`, profile);
    expect(c.querySelector(".katex-error")).toBeNull();
    expect(c.querySelector(".katex mfrac")).not.toBeNull();
    const shown = [...c.querySelectorAll<HTMLElement>(".katex-html [style]")].find((el) => el.textContent === R`\notacommand`);
    expect(shown?.getAttribute("style")).toContain("var(--err)");
  });

  it("never throws, whatever the formula", () => {
    const broken = [
      R`$\frac{1}{$`, R`$x^$`, R`$}$`, "$" + "{$", R`$\left($`, R`$\end{aligned}$`, R`$\begin{bmatrix} 1 & 2$`, R`$#$`,
      R`$\def\x{\x}\x$`, R`$\sqrt[$`, R`$a \\ b &$`, R`$\text{$`, "$\\unicode{x}$", R`$\href{javascript:alert(1)}{x}$`,
      "$$\n\\begin{cases} 1\n$$", "$$\n\\\\\n$$", R`\( \frac{ \)`, R`\[ \begin{bmatrix} \]`, "$" + "{".repeat(300) + "$",
      "$" + R`\frac{1}{`.repeat(200) + "$",
    ];
    for (const markdown of broken) {
      const c = draw(`Before. ${markdown}\n\nAfter.`, profile);
      expect(c.textContent, markdown).toContain("Before.");
      expect(c.textContent, markdown).toContain("After.");
    }
  });
});

describe("a message with no text", () => {
  it.each(PROFILES)("draws nothing and does not throw (%s)", (profile) => {
    for (const missing of [null, undefined, ""]) {
      const { container } = render(<MarkdownChat profile={profile}>{missing as unknown as string}</MarkdownChat>);
      expect(container.textContent).toBe("");
    }
  });
});

describe("the error token on the chat's surfaces", () => {
  function luminance(hex: string) {
    const [r, g, b] = [1, 3, 5].map((i) => {
      const c = parseInt(hex.slice(i, i + 2), 16) / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }
  const contrast = (a: string, b: string) => {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  };
  const tokens = fs.readFileSync(path.resolve(__dirname, "../../styles/tokens.css"), "utf8");
  /** A token's hex, following one `var(--…)` step (`--bg: var(--ink-0)`). */
  function token(name: string): string {
    const value = new RegExp(`^\\s*--${name}:\\s*([^;]+);`, "m").exec(tokens)?.[1].trim() ?? "";
    const ref = /^var\(--([\w-]+)\)$/.exec(value);
    return ref ? token(ref[1]) : value;
  }

  // the page, a panel, and the "Key idea" block (bg-sap-50) a turn can open with
  it.each(["bg", "bg-panel", "bg-subtle", "sap-50"])("--err is AA as body text on --%s", (surface) => {
    expect(token("err")).toMatch(/^#[0-9a-f]{6}$/i);
    expect(contrast(token("err"), token(surface))).toBeGreaterThanOrEqual(4.5);
  });
});

describe.each(PROFILES)("wide display math (%s)", (profile) => {
  const WIDE = R`$$\begin{bmatrix} a_{11} & a_{12} & a_{13} & a_{14} & a_{15} & a_{16} & a_{17} & a_{18} & a_{19} & a_{1,10} & a_{1,11} & a_{1,12} \end{bmatrix}$$`;

  it("is a block of its own that the keyboard can reach, so it can scroll sideways", () => {
    const c = draw(`A wide one:\n\n${WIDE}\n\nand $x$ inline.`, profile);
    const display = c.querySelector<HTMLElement>(".katex-display");
    expect(display?.getAttribute("tabindex")).toBe("0");
    // inline math takes no tab stop and no box of its own: it wraps with its sentence
    const inline = [...c.querySelectorAll<HTMLElement>(".katex")].find((el) => !el.closest(".katex-display"));
    expect(inline?.parentElement?.tagName).toBe("P");
    expect(c.querySelectorAll("[tabindex]")).toHaveLength(1);
  });

  it("scrolls inside the message's own box (MarkdownChat.module.css)", () => {
    const c = draw(WIDE, profile);
    // jsdom lays nothing out: the rule is read from the stylesheet, scoped to the message's root
    const root = c.firstElementChild as HTMLElement;
    expect(root.className).toMatch(/root/);
    expect(root.querySelector(".katex-display")).not.toBeNull();
    const css = fs.readFileSync(path.resolve(__dirname, "MarkdownChat.module.css"), "utf8");
    const rule = /\.root :global\(\.katex-display\) \{([^}]*)\}/.exec(css)?.[1] ?? "";
    expect(rule).toMatch(/overflow-x:\s*auto/);
    expect(rule).toMatch(/max-width:\s*100%/);
    // no rule of ours boxes inline math
    expect(css).not.toMatch(/:global\(\.katex\)\s*\{/);
  });
});

describe.each(PROFILES)("math for a screen reader (%s)", (profile) => {
  it("keeps KaTeX's MathML beside the drawn formula, with its TeX source", () => {
    const c = draw(R`Inline $\frac{a+b}{c}$, from \(x^2\), and display: \[ \begin{bmatrix} 1 & 2 \\ 3 & 4 \end{bmatrix} \]`, profile);
    const formulas = [...c.querySelectorAll(".katex")];
    expect(formulas).toHaveLength(3);
    for (const formula of formulas) {
      const math = formula.querySelector(":scope > .katex-mathml > math");
      expect(math?.namespaceURI).toBe("http://www.w3.org/1998/Math/MathML");
      expect(math?.querySelector('annotation[encoding="application/x-tex"]')).not.toBeNull();
      // the drawn copy is the hidden one, never the MathML
      expect(formula.querySelector(":scope > .katex-html")?.getAttribute("aria-hidden")).toBe("true");
      expect(math?.closest("[aria-hidden]")).toBeNull();
      expect(math?.closest("[role]")).toBeNull();
    }
    expect(c.querySelector('.katex-display math[display="block"]')).not.toBeNull();
    expect(sources(c)).toEqual([R`\frac{a+b}{c}`, "x^2", R`\begin{bmatrix} 1 & 2 \\ 3 & 4 \end{bmatrix}`]);
  });
});
