/** Design tokens as values, for the places `var()` cannot reach. */

function read(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

/**
 * The highlighter's colour. `execCommand("hiliteColor")` takes a colour, not
 * a `var()`; the keyword stands in where no stylesheet is loaded.
 */
export function highlightColor(): string {
  return read("--highlight") || "yellow";
}

/** A `:root` rule giving every token `html` uses the value it has right now. */
export function tokenValues(html: string): string {
  const names = new Set([...html.matchAll(/var\((--[\w-]+)/g)].map(m => m[1]));
  const rules = [...names].map(n => [n, read(n)]).filter(([, v]) => v).map(([n, v]) => `${n}:${v}`);
  return rules.length ? `:root{${rules.join(";")}}` : "";
}
