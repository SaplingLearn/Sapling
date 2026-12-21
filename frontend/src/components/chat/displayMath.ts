/**
 * Display math in the chat's markdown (MarkdownChat.tsx), where remark-math
 * and rehype-katex leave it short.
 */
import { SKIP, visit } from "unist-util-visit";

/**
 * remark plugin: `$$…$$` inside a line is display math, as it is in LaTeX.
 *
 * remark-math draws a `$$` pair as display math only when each fence has a
 * line to itself; inside a line ("so $$x = 1$$ holds", a list item's
 * "$$\begin{bmatrix}…\end{bmatrix}$$") it is inline math, set in text style.
 * This marks that node as display, so rehype-katex sets it as a block
 * (`.katex-display`) wherever it stands. `normalizeMathDelimiters` relies on
 * it: `\[…\]` becomes a `$$` pair on one line.
 */
export function remarkDollarDisplayMath() {
  return (tree: unknown, file: { value?: unknown }) => {
    const source = String(file.value ?? "");
    visit(tree as never, "inlineMath", (node: never) => {
      const math = node as {
        position?: { start?: { offset?: number } };
        data?: { hProperties?: Record<string, unknown> };
      };
      const start = math.position?.start?.offset;
      if (start === undefined || !source.startsWith("$$", start)) return;
      const data = math.data || (math.data = {});
      // rehype-katex reads `math-display` as display mode
      data.hProperties = { ...data.hProperties, className: ["language-math", "math-display"] };
    });
  };
}

function classesOf(node: { properties?: { className?: unknown } }): unknown[] {
  const cls = node.properties?.className;
  return Array.isArray(cls) ? cls : [];
}

/**
 * rehype plugin, after rehype-katex: a display formula can be focused.
 *
 * One wider than the column scrolls sideways inside its own line
 * (MarkdownChat.module.css), and a region that scrolls must be reachable from
 * the keyboard (WCAG 2.1.1; axe scrollable-region-focusable): focused, the
 * arrow keys scroll it. No role and no label: what it holds is KaTeX's MathML,
 * which a screen reader reads as the formula.
 */
export function rehypeFocusableDisplayMath() {
  return (tree: unknown) => {
    visit(tree as never, "element", (node: never) => {
      const el = node as { properties?: Record<string, unknown> & { className?: unknown } };
      const classes = classesOf(el);
      if (classes.includes("katex-display")) {
        el.properties = { ...el.properties, tabIndex: 0 };
        return SKIP;
      }
      // nothing to find inside a formula: KaTeX's own spans are not walked
      return classes.includes("katex") || classes.includes("katex-error") ? SKIP : undefined;
    });
  };
}
