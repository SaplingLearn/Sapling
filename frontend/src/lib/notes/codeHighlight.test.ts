// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

import { BLOCKS } from "./blocks";
import { CODE_LANGS, codeHtml, highlightAllCode, highlightCode, normaliseLang } from "./codeHighlight";

describe("normaliseLang", () => {
  it("keeps a language the dropdown offers", () => {
    expect(normaliseLang("python")).toBe("python");
  });

  it("falls back to auto-detect for anything else", () => {
    // Notes saved before the dropdown existed carry no language at all, and a
    // hand-edited document could carry any string; neither may throw.
    expect(normaliseLang(undefined)).toBe("auto");
    expect(normaliseLang("")).toBe("auto");
    expect(normaliseLang("brainfuck")).toBe("auto");
  });
});

describe("codeHtml", () => {
  it("colours a keyword in the language asked for", () => {
    expect(codeHtml("def f():\n  return 1\n", "python")).toContain("hljs-keyword");
  });

  it("escapes, and does not colour, plain text", () => {
    const html = codeHtml("a < b && c", "plaintext");
    expect(html).toBe("a &lt; b &amp;&amp; c");
    expect(html).not.toContain("hljs-");
  });

  it("guesses when the language is auto", () => {
    expect(codeHtml("public class A { }", "auto")).toContain("hljs-");
  });

  it("never loses the code to an unknown grammar", () => {
    // `normaliseLang` should have caught this already; the try/catch is the
    // second line of defence, and this pins that it returns the source.
    expect(codeHtml("x = 1", "no-such-language")).toContain("x");
  });
});

describe("the code block", () => {
  it("defaults to auto-detect and offers every language once", () => {
    const html = BLOCKS.code();
    expect(html).toContain('data-lang="auto"');
    for (const l of CODE_LANGS) expect(html).toContain(`value="${l.id}"`);
    expect(html.match(/<option/g)).toHaveLength(CODE_LANGS.length);
  });

  it("marks the chosen language with the selected ATTRIBUTE", () => {
    // Only the attribute survives the block being saved as innerHTML and read
    // back, so a reload must not lose the language.
    const html = BLOCKS.code("java");
    expect(html).toContain('<option value="java" selected>');
    expect(html).toContain('data-lang="java"');
  });
});

describe("highlightCode", () => {
  const blockWith = (code: string, lang: string) => {
    const host = document.createElement("div");
    host.innerHTML = BLOCKS.code(lang);
    const pre = host.querySelector(".code-ed") as HTMLElement;
    (pre.querySelector("code") as HTMLElement).textContent = code;
    return { host, pre };
  };

  it("colours the block from its data-lang", () => {
    const { pre } = blockWith("def f(): pass", "python");
    highlightCode(pre);
    expect(pre.innerHTML).toContain("hljs-keyword");
  });

  it("is idempotent — re-running does not nest spans", () => {
    // It runs on every keystroke, so a second pass has to throw the first
    // pass's markup away rather than colour its tags.
    const { pre } = blockWith("def f(): pass", "python");
    highlightCode(pre);
    const once = pre.innerHTML;
    highlightCode(pre);
    expect(pre.innerHTML).toBe(once);
  });

  it("keeps the source text exactly", () => {
    const code = "if (a < b) { return '<x>'; }";
    const { pre } = blockWith(code, "javascript");
    highlightCode(pre);
    expect(pre.querySelector("code")?.textContent).toBe(code);
  });
});

describe("notes saved before the dropdown existed", () => {
  it("gain a language bar on load, keeping their code", () => {
    // The shape every code block had before this feature: no bar, no
    // data-lang. It must come back usable, not frozen in its old form.
    const root = document.createElement("div");
    root.innerHTML = '<div class="blk code" data-blk="code">'
      + '<pre class="code-ed"><code>def f(): pass</code></pre></div>';

    highlightAllCode(root);

    const blk = root.querySelector(".blk") as HTMLElement;
    expect(blk.querySelector("select.code-lang")).not.toBeNull();
    expect(blk.querySelector(".code-copy")).not.toBeNull();
    expect(blk.dataset.lang).toBe("auto");
    expect(root.querySelector(".code-ed code")?.textContent).toBe("def f(): pass");
    expect(root.querySelector(".code-ed")?.innerHTML).toContain("hljs-");
  });

  it("are upgraded once, not on every refresh", () => {
    const root = document.createElement("div");
    root.innerHTML = '<div class="blk code" data-blk="code">'
      + '<pre class="code-ed"><code>x = 1</code></pre></div>';
    highlightAllCode(root);
    highlightAllCode(root);
    expect(root.querySelectorAll(".code-bar")).toHaveLength(1);
  });
});
