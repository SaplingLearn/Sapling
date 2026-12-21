import { describe, expect, it } from "vitest";
import { normalizeMathDelimiters as norm } from "./mathDelimiters";

const R = String.raw;

describe("normalizeMathDelimiters: LaTeX's delimiters become dollar ones", () => {
  it("rewrites \\(…\\) as $…$", () => {
    expect(norm(R`The square \( x^2 \) grows.`)).toBe("The square $x^2$ grows.");
    expect(norm(R`\(a\), then \(\frac{a+b}{c}\).`)).toBe(R`$a$, then $\frac{a+b}{c}$.`);
  });

  it("rewrites \\[…\\] as $$…$$ on one line, where it stands", () => {
    expect(norm(R`So \[ x = 1 \] holds.`)).toBe("So $$x = 1$$ holds.");
    expect(norm("\\[\n\\begin{bmatrix} 1 & 2 \\\\ 3 & 4 \\end{bmatrix}\n\\]")).toBe(
      R`$$\begin{bmatrix} 1 & 2 \\ 3 & 4 \end{bmatrix}$$`,
    );
  });

  it("joins the lines of the math: a line break in TeX math is a space", () => {
    const src = "\\[\n\\begin{aligned}\n  a &= b \\\\\n  c &= d\n\\end{aligned}\n\\]";
    expect(norm(src)).toBe(R`$$\begin{aligned} a &= b \\ c &= d \end{aligned}$$`);
    expect(norm("\\( a +\n b \\)")).toBe("$a + b$");
  });

  it("drops a TeX comment with its line, and keeps an escaped percent", () => {
    expect(norm("\\[\na % the first term\n+ b\n\\]")).toBe("$$a + b$$");
    expect(norm("\\[\n50\\% % half\n\\cdot x\n\\]")).toBe(R`$$50\% \cdot x$$`);
  });

  it("keeps a list item's math in the item (its indent is not part of the math)", () => {
    const src = "1. Compute:\n   \\[\n   x = 1 \\\\\n   y = 2\n   \\]\n2. Then \\[ z = 3 \\] holds.";
    expect(norm(src)).toBe("1. Compute:\n   $$x = 1 \\\\ y = 2$$\n2. Then $$z = 3$$ holds.");
  });

  it("converts a paragraph of a list item that is indented four columns", () => {
    // four spaces after a blank line is code at the top level, but not past a "1. " marker
    expect(norm("1. Step\n\n    \\( x \\) is next")).toBe("1. Step\n\n    $x$ is next");
    expect(norm("- a\n  - b\n\n    \\( x \\)")).toBe("- a\n  - b\n\n    $x$");
  });

  it("keeps two formulas apart when their dollars would touch", () => {
    expect(norm(R`\(a\)\(b\)`)).toBe("$a$ $b$");
    expect(norm(R`$a$\(b\)$c$`)).toBe("$a$ $b$ $c$");
    // an escaped dollar is a currency sign, not a delimiter: nothing to keep apart
    expect(norm(R`costs \$\(p\)`)).toBe(R`costs \$$p$`);
  });

  it("allows an escaped dollar in display math, where $$ only ends at a pair", () => {
    expect(norm(R`\[ \text{cost} = \$5 \]`)).toBe(R`$$\text{cost} = \$5$$`);
  });
});

describe("normalizeMathDelimiters: a multi-line $$ block that shares a line with its math", () => {
  it("puts a matrix whose fences hug it on one line", () => {
    const src = "$$\\begin{bmatrix}\n1 & 2 \\\\\n3 & 4\n\\end{bmatrix}$$";
    expect(norm(src)).toBe(R`$$\begin{bmatrix} 1 & 2 \\ 3 & 4 \end{bmatrix}$$`);
  });

  it("does the same when only one fence hugs, or the block starts inside a line", () => {
    expect(norm("$$ x = 1\n+ 2 $$")).toBe("$$x = 1 + 2$$");
    expect(norm("$$\\begin{aligned}\na &= b\n\\end{aligned}\n$$")).toBe(R`$$\begin{aligned} a &= b \end{aligned}$$`);
    expect(norm("We get $$\nx = 1\n$$ and more.")).toBe("We get $$x = 1$$ and more.");
  });

  it("leaves a block whose fences stand alone on their lines to remark-math", () => {
    for (const src of [
      "$$\nx = 1\n$$",
      "Before\n$$\n\\frac{1}{2}\n$$\nafter",
      "- item\n  $$\n  x\n  $$",
      "$$\na\n\nb\n$$", // a blank line inside: still one block to remark-math
    ]) {
      expect(norm(src)).toBe(src);
    }
  });

  it("reads past such a block and goes on after it", () => {
    expect(norm("$$\na\n\nb\n$$\nThen \\(c\\) and $$d$$.")).toBe("$$\na\n\nb\n$$\nThen $c$ and $$d$$.");
  });

  it("leaves $$…$$ on one line, and single dollars, as written", () => {
    for (const src of [
      "$$x = 1$$",
      "So $$x = 1$$ holds, and $y$ too.",
      "It costs $5 today.",
      "Between $5 and $10 total.",
      "$$$ is slang, and $$ alone is not math",
    ]) {
      expect(norm(src)).toBe(src);
    }
  });
});

describe("normalizeMathDelimiters: what it must not touch", () => {
  it("fenced code, with backticks or tildes, closed or not", () => {
    for (const src of [
      "```\n\\( x \\) and \\[ y \\]\n```",
      "```tex\n\\[\nx\n\\]\n```\n",
      "~~~\n\\( x \\)\n~~~",
      "````md\n```\n\\( x \\)\n```\n````",
      "```\n\\( x \\) with no closing fence",
      "- item\n  ```\n  \\( x \\)\n  ```",
      "> ```\n> \\( x \\)\n> ```",
      "```\n$$a\nb$$\n```",
    ]) {
      expect(norm(src)).toBe(src);
    }
  });

  it("goes on after a fence closes", () => {
    expect(norm("```\n\\(a\\)\n```\n\\(b\\)")).toBe("```\n\\(a\\)\n```\n$b$");
  });

  it("indented code", () => {
    for (const src of [
      "    \\( x \\)",
      "Text\n\n    \\( x \\)\n    \\[ y \\]\n\nmore",
      "Text\n\n\t\\( x \\)",
      "    first\n\n    \\( second chunk of the same block \\)",
    ]) {
      expect(norm(src)).toBe(src);
    }
    // not code: an indented line that continues a paragraph
    expect(norm("Text\n    \\( x \\)")).toBe("Text\n    $x$");
  });

  it("inline code spans", () => {
    for (const src of [
      "Write `\\(` to open and `\\)` to close.",
      "The span ``a ` \\( x \\)`` is code.",
      "A span over\n`two \\( lines\nof \\) code` here.",
      "`$$a\nb$$`",
    ]) {
      expect(norm(src)).toBe(src);
    }
    // an opener that never closes is not a span
    expect(norm("a ` stray tick, then \\(x\\)")).toBe("a ` stray tick, then $x$");
    expect(norm("an escaped \\` tick, then \\(x\\), and `code`")).toBe("an escaped \\` tick, then $x$, and `code`");
  });

  it("a backslash that is itself escaped: \\\\( and \\\\[", () => {
    for (const src of [
      R`A row ends with \\[2pt] in a matrix.`,
      R`$$\begin{bmatrix} 1 & 2 \\[2pt] 3 & 4 \end{bmatrix}$$`,
      R`The regex \\(a|b\\) and \\[a-z\\] in prose.`,
      R`$a \\( b \\)$`,
    ]) {
      expect(norm(src)).toBe(src);
    }
    // three backslashes: an escaped one, then a real opener
    expect(norm(R`\\\(x\)`)).toBe(R`\\$x$`);
  });

  it("an escaped backslash inside the math is not a closer", () => {
    expect(norm(R`\[ a \\ b \\] c \]`)).toBe(R`$$a \\ b \\] c$$`);
    expect(norm("\\[\n\\begin{bmatrix} 1 \\\\[2pt] 2 \\end{bmatrix}\n\\]")).toBe(R`$$\begin{bmatrix} 1 \\[2pt] 2 \end{bmatrix}$$`);
  });

  it("an opener with no closer, and a closer with no opener", () => {
    for (const src of [
      R`An opener \( with no end`,
      R`An opener \[ with no end`,
      R`A stray \) and a stray \] alone`,
      "An opener \\( whose closer\n\nis in another paragraph \\)",
      R`Mismatched \( x \]`,
      R`Empty \(\) and \[ \]`,
      "$$ with no closing pair\nin this paragraph",
    ]) {
      expect(norm(src)).toBe(src);
    }
  });

  it("an opener whose math would hold another opener: only the inner pair is math", () => {
    expect(norm(R`\( a \( b \) c \)`)).toBe(R`\( a $b$ c \)`);
    expect(norm(R`\[ a \( b \) c \]`)).toBe(R`\[ a $b$ c \]`);
  });

  it("an opener whose math would hold a dollar or a backtick", () => {
    for (const src of [
      R`\( a $ b \)`,
      R`\( \text{costs \$5} \)`,
      "\\( is the opener, `x` is code, \\) the closer",
    ]) {
      expect(norm(src)).toBe(src);
    }
  });

  it("math over several lines of a block quote (each line carries its >)", () => {
    const src = "> \\[\n> x = 1\n> \\]";
    expect(norm(src)).toBe(src);
    expect(norm("> $$a\n> b$$")).toBe("> $$a\n> b$$");
    // on one line there is nothing to join
    expect(norm(R`> So \( x \) and \[ y^2 \].`)).toBe("> So $x$ and $$y^2$$.");
  });

  it("text with none of it is returned as it is", () => {
    const src = "Plain **markdown** with a [link](https://example.com) and $x$.";
    expect(norm(src)).toBe(src);
    expect(norm("")).toBe("");
  });
});

describe("normalizeMathDelimiters: a bracket Markdown escapes in prose is not math", () => {
  it("leaves an opener that follows a letter, a digit, ] or )", () => {
    for (const src of [
      R`Read arr\[i\] and then arr\[i + 1\].`,
      R`Call f\(x\) with f\(x + 1\).`,
      R`The cell x\[0\]\[1\] of the grid.`,
      R`m\[i\]\[j\] = m\[j\]\[i\]`,
      R`In 2024\[a\] and v2\(beta\).`,
      R`(see above)\[x = 1\] and [link]\(x + 1\)`,
      R`naïve\[i\] and été\(x\) and 变量\[i\]`, // letters of any script
    ]) {
      expect(norm(src)).toBe(src);
    }
  });

  it("still reads an opener at the start of a line, after a space or after other punctuation", () => {
    expect(norm(R`\(x\) starts the line.`)).toBe("$x$ starts the line.");
    expect(norm("Two lines:\n\\(x\\) starts the second.")).toBe("Two lines:\n$x$ starts the second.");
    expect(norm(R`A lone variable \(x\) in a sentence.`)).toBe("A lone variable $x$ in a sentence.");
    expect(norm(R`In brackets (\(x\)), after a dash—\(y\)—a colon:\(z\), a comma,\(w\).`)).toBe(
      "In brackets ($x$), after a dash—$y$—a colon:$z$, a comma,$w$.",
    );
    expect(norm(R`**\(x\)** and |\(y\)| and "\(z\)"`)).toBe('**$x$** and |$y$| and "$z$"');
    expect(norm(R`So:\[ x = 1 \]`)).toBe("So:$$x = 1$$");
  });

  it("reads a formula that follows one it has just written, though that one ends in )", () => {
    expect(norm(R`\(a\)\(b\)\[c + d\]`)).toBe("$a$ $b$ $$c + d$$");
    // nothing was written before this one: its ) is a closing bracket
    expect(norm(R`f\(a\)\(b\)`)).toBe(R`f\(a\)\(b\)`);
  });

  it("leaves a \\[…\\] whose body is a reference: runs of letters and digits, a list or a range of them", () => {
    for (const src of [
      R`As shown \[1\], and again \[12\].`,
      R`Sources \[1, 2\] and \[1,2;3\] and \[1-3\] and \[2–5\].`,
      R`From \[S1\], \[S1, S3\] and \[S1-S3\].`,
      R`Option \[a\], quoted \[sic\], choices \[a, b\].`,
      R`\[1\] A numbered reference at the start of a line.`,
      R`A single token \[ x \], \[ 42 \] or \[2x\] is not enough to be math.`,
      R`Trailing \[1,\] and \[1-\] too.`,
    ]) {
      expect(norm(src)).toBe(src);
    }
  });

  it("reads a \\[…\\] with an operator, a command, a script or two tokens as math", () => {
    expect(norm(R`\[ x = 1 \]`)).toBe("$$x = 1$$");
    expect(norm(R`\[ a - b \] and \[a-b\] and \[n-1\] and \[-1\]`)).toBe("$$a - b$$ and $$a-b$$ and $$n-1$$ and $$-1$$");
    expect(norm(R`\[ x^2 \] and \[ a_1 \] and \[ \pi \] and \[ a/b \] and \[ |x| \] and \[ a < b \]`)).toBe(
      R`$$x^2$$ and $$a_1$$ and $$\pi$$ and $$a/b$$ and $$|x|$$ and $$a < b$$`,
    );
    expect(norm(R`\[ 2 x \] and \[ a + b \] and \[ 1 - 3 \]`)).toBe("$$2 x$$ and $$a + b$$ and $$1 - 3$$");
    // over several lines it is a display block, whatever it holds
    expect(norm("The answer:\n\\[\n42\n\\]")).toBe("The answer:\n$$42$$");
  });

  it("has no such test for \\(…\\): a lone variable or number is inline math", () => {
    expect(norm(R`Let \(x\) be \(2\) or \(n\), with \(a, b\) given.`)).toBe("Let $x$ be $2$ or $n$, with $a, b$ given.");
  });
});

describe("normalizeMathDelimiters: code, comments, links and dollars it must not cross", () => {
  it("never closes math inside a fence: an opener whose closer lies in or past one stays", () => {
    for (const src of [
      "Prose \\(unclosed\n~~~\ncode \\) here\n~~~",
      "Prose \\[unclosed\n```\ncode \\] here\n```",
      "Prose $$unclosed\n~~~\ncode $$ here\n~~~",
      "- item \\(x\n  ~~~\n  \\)\n  ~~~",
      "> a \\(x\n> ```\n> \\)\n> ```",
      "A `span\n~~~\n` \\(x\\)\n~~~",
    ]) {
      expect(norm(src)).toBe(src);
    }
    // the fence ends the paragraph: what follows it is read again
    expect(norm("a \\(x\n~~~\nb\n~~~\n\\(y\\)")).toBe("a \\(x\n~~~\nb\n~~~\n$y$");
    // math over several lines of one paragraph is still joined
    expect(norm("\\[\nx = 1\n+ 2\n\\]")).toBe("$$x = 1 + 2$$");
  });

  it("a fence after a list marker or a block quote mark is code", () => {
    for (const src of [
      "- ~~~\n  \\(x\\)\n  ~~~",
      "* ```\n  \\[ y \\]\n  ```",
      "1. ~~~\n   \\(x\\)\n   ~~~",
      "3) ```tex\n   \\(x\\)\n   ```",
      "> - ~~~\n>   \\(x\\)\n>   ~~~",
      "- > ~~~\n  > \\(x\\)\n  > ~~~",
      "- - ~~~\n    \\(x\\)\n    ~~~",
    ]) {
      expect(norm(src)).toBe(src);
    }
    expect(norm("- ~~~\n  \\(x\\)\n  ~~~\n- \\(y\\)")).toBe("- ~~~\n  \\(x\\)\n  ~~~\n- $y$");
    // a thematic break is not three list items: code under it is still code
    expect(norm("* * *\n\n    \\(x\\)")).toBe("* * *\n\n    \\(x\\)");
  });

  it("a closer in a TeX comment does not close: KaTeX reads % as a comment, as TeX does", () => {
    expect(norm("\\[\nx = 1 % hidden \\]\n+ 2\n\\]")).toBe("$$x = 1 + 2$$");
    // `5%` is 5 to KaTeX: the closer is in the comment, so the source is kept
    // and Markdown shows "(5%)", not a formula that drops the percent
    expect(norm(R`Half is \(50%\), or \(50\%\).`)).toBe(R`Half is \(50%\), or $50\%$.`);
    expect(norm("\\(5 %\n\\)")).toBe("$5$");
  });

  it("leaves a $$ that remark-math closes inside a TeX comment where remark-math closes it", () => {
    const src = "So $$a % b $$ c\n+ d$$";
    expect(norm(src)).toBe(src);
  });

  it("reads a whole character before an opener and in a reference: letters outside the BMP too", () => {
    for (const src of [R`𝑓\(x\) and 𝑓\(x + 1\)`, R`𝐱\[i\]`, R`see \[𝑥\] and \[𝑥, 𝑦\]`, R`𝟙\(a\)`]) {
      expect(norm(src)).toBe(src);
    }
    expect(norm(R`😀\(x\) and \[𝑥 + 𝑦\]`)).toBe(R`😀$x$ and $$𝑥 + 𝑦$$`);
  });

  it("leaves link destinations, titles, autolinks, bare URLs and HTML tags as written", () => {
    for (const src of [
      R`[open](https://example.com/\(foo\))`,
      R`![plot](https://example.com/f\(x\).png)`,
      R`[a](https://x/\(a\) "title \(b\)")`,
      R`[a](<https://x/\(a\)>)`,
      R`<https://example.com/\(foo\)>`,
      R`See https://en.wikipedia.org/wiki/Function_\(mathematics\) for more.`,
      R`See www.example.com/\(a\) too.`,
      R`<a href="\(x\)">t</a>`,
      R`[ref]: https://example.com/\(a\) "t \(b\)"`,
    ]) {
      expect(norm(src)).toBe(src);
    }
    // the label is text, and so is what follows the link
    expect(norm(R`[\(x\)](https://x/\(a\)) and \(y\)`)).toBe(R`[$x$](https://x/\(a\)) and $y$`);
    expect(norm(R`<https://x> \(y\)`)).toBe("<https://x> $y$");
    // a footnote is prose, and a line that is not a definition is too
    expect(norm(R`[^1]: See \(x\).`)).toBe("[^1]: See $x$.");
    expect(norm(R`[a]: b \(x\) more`)).toBe("[a]: b $x$ more");
    expect(norm(R`a < b and \(x\) > c`)).toBe("a < b and $x$ > c");
  });

  it("never writes a dollar that pairs with an unpaired one before it", () => {
    for (const src of [
      R`$\(x\)`,
      R`\\$\(x\)`,
      R`It costs $5, so \(x\) is the price.`,
      R`$$ a and then \[ y + 1 \]`,
      R`$a \(b\) c$`,
    ]) {
      expect(norm(src)).toBe(src);
    }
    // a pair closed before the opener is no danger
    expect(norm(R`$a$\(b\)`)).toBe("$a$ $b$");
    expect(norm(R`$a\\$\(b\)`)).toBe(R`$a\\$ $b$`);
    expect(norm(R`$a\$\(b\)`)).toBe(R`$a\$ $b$`);
    // an escaped dollar is not a delimiter at all
    expect(norm(R`costs \$5, so \(x\)`)).toBe(R`costs \$5, so $x$`);
    // a new list item is a new paragraph
    expect(norm("- costs $5\n- \\(x\\)")).toBe("- costs $5\n- $x$");
    // the closing $$ never touches a \$ at the end of the math
    expect(norm(R`\[ x = \$ \]`)).toBe(R`$$x = \$ $$`);
  });
});

/** A small deterministic generator (mulberry32), so a failure can be replayed. */
function rng(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const PIECES = [
  "\\(", "\\)", "\\[", "\\]", "\\\\", "\\", "$", "$$", "$$$", "\\$", "`", "``", "```", "~~~",
  "\n", "\n\n", "    ", "  ", " ", "> ", "- ", "1. ", "%", "x", "a = b", "\\frac{1}{2}", "&", "\t",
  "1", "S1", ", ", "-", "arr", "(", ")", "]", ":",
  // fences after list markers and quotes, links, autolinks, HTML, URLs, comments, astral letters
  "- ~~~", "1. ```", "> - ", "- > ", "* * *", "[a](", "](", "](<", "\"", "[r]: ", "[^1]: ", "[", "<",
  "<https://", "<a ", ">", "https://x/", "www.", "\\%", "𝑓", "𝑥", "😀",
];

describe("normalizeMathDelimiters: properties", () => {
  it("is idempotent", () => {
    for (const src of [
      R`\( x \) and \[ y \]`,
      R`\(a\)\(b\)`,
      R`\( a \( b \) c \)`,
      R`$\(x\)$`,
      R`$\[x\]`,
      R`\(a\)\[1\]\[x + y\]`,
      R`arr\[i\]\(a\)\[b + c\]`,
      "$$\\begin{bmatrix}\n1 & 2\n\\end{bmatrix}$$",
      "1. \\[\n   x\n   \\]\n\n    \\( y \\)",
      R`$\(x\)`,
      R`$a$\(b\)\[x = \$\]$c$`,
      "- ~~~\n  \\(x\\)\n  ~~~\n\\(y\\)",
      R`[\(x\)](https://x/\(a\)) 𝑓\(x\) \[𝑥\] <https://x/\(a\)> \(5%\)`,
    ]) {
      const once = norm(src);
      expect(norm(once)).toBe(once);
    }
  });

  it("is idempotent on 4000 random mixes of delimiters, code marks and line breaks", () => {
    const next = rng(20261215);
    for (let n = 0; n < 4000; n++) {
      let src = "";
      const length = 1 + Math.floor(next() * 24);
      for (let k = 0; k < length; k++) src += PIECES[Math.floor(next() * PIECES.length)];
      const once = norm(src);
      expect(norm(once), JSON.stringify(src)).toBe(once);
    }
  });

  it("reads a long hostile input in linear time", () => {
    const n = 40_000;
    const hostile = [
      "\\( ".repeat(n), // openers that never close
      "\\[ x ".repeat(n),
      "\\( " + "a".repeat(4 * n), // one opener, a long run with no closer
      "\\(" + " \\\\".repeat(2 * n), // escaped backslashes all the way
      "$$ a\n".repeat(n), // dollar pairs that each close on the next line
      "$$ " + "a ".repeat(2 * n),
      // (the leading formula takes these two past the "nothing to do" exit)
      "\\(x\\) " + Array.from({ length: 600 }, (_, k) => "`".repeat(k + 1)).join(" "), // a ladder of unclosed code spans
      "\\(x\\) " + "` a ".repeat(n), // code spans, each closed by the next tick
      ("\\( x" + " ".repeat(40) + "\n").repeat(n / 4), // many lines, each looked ahead for a blank one
      "\\( a $ ".repeat(n),
      "- ".repeat(2 * n) + "\\( x \\)",
      "a\\[".repeat(n) + "i\\]", // openers after a letter: none can open math
      " \\[1\\]".repeat(n), // references, each read and left
      "\\[" + "a".repeat(4 * n) + "\\]", // one long body that is not math
      "\\[" + "1, ".repeat(n) + "x = 1\\]", // a long list that turns out to be math
      // (#1095 review) paths that read ahead for something other than a closer
      "\\(x\\) " + "](<a ".repeat(n), // link destinations in <…> that never close
      "\\(x\\) " + '[a](x "t '.repeat(n), // link titles that never close
      "\\(x\\) " + "<a ".repeat(n), // tags that never close
      "\\(x\\) " + "](".repeat(n), // destinations inside destinations
      "\\(x\\) " + "https://x/\\( ".repeat(n), // bare URLs
      "\\(x\\)\n" + ("[" + "a".repeat(60) + "\n").repeat(n / 15), // labels that are never definitions
      "\\(x\\) " + "$ ".repeat(2 * n), // dollar math the source closes, each read past
      "\\(x\\) " + "$$$ ".repeat(n), // dollar runs nothing closes
      "$ " + "\\( x \\) ".repeat(n), // openers after an unpaired dollar
      "\\[ a % \\]\n".repeat(n), // closers in TeX comments
      ("\\( a\n" + "- ".repeat(50) + "b\n").repeat(n / 50), // list markers checked for a fence at each line
      ("- ~~~\n  \\(x\\)\n  ~~~\n").repeat(n / 4), // fences after list markers
      "𝑓\\(".repeat(n) + "x\\)", // astral letters before openers
      "\\[" + "𝑥, ".repeat(n) + "\\]", // an astral reference list
    ];
    for (const src of hostile) {
      const started = performance.now();
      const out = norm(src);
      const took = performance.now() - started;
      expect(out.length).toBeGreaterThan(0);
      // Linear work on these is a few milliseconds; a quadratic scan of the
      // same input is tens of seconds. The bound only has to tell those apart.
      expect(took, `${src.slice(0, 12)}… (${src.length} chars)`).toBeLessThan(1500);
    }
  });
});
