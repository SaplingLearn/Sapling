/**
 * A tutor reply as something to hear. The reply is markdown with code,
 * maths, diagrams and links; read as written, a speech engine spells out
 * every backtick, asterisk and dollar sign. This keeps the words and says
 * what was left out ("There's a code example on screen.").
 */

/** Spoken in place of a fenced block, by its language. */
function blockNote(lang: string): string {
  const l = lang.trim().toLowerCase();
  if (l === "mermaid") return " There's a diagram on screen. ";
  if (l === "plot" || l === "function-plot") return " There's a graph on screen. ";
  if (l === "math" || l === "latex" || l === "tex") return " There's an equation on screen. ";
  return " There's a code example on screen. ";
}

export function markdownToSpeech(md: string): string {
  let s = md.replace(/\r\n?/g, "\n");
  s = s.replace(/```([^\n`]*)\n[\s\S]*?(```|$)/g, (_m, lang: string) => blockNote(lang));
  s = s.replace(/\$\$[\s\S]*?\$\$/g, " There's an equation on screen. ");
  s = s.replace(/\\\[[\s\S]*?\\\]/g, " There's an equation on screen. ");
  // Inline maths: the formula itself is rarely sayable; keep a short one.
  s = s.replace(/\$([^$\n]{1,40})\$/g, (_m, f: string) => f.replace(/[\\{}^_]/g, " "));
  s = s.replace(/\$[^$\n]+\$/g, "this expression");
  s = s.replace(/!\[[^\]]*\]\([^)]*\)/g, "");
  s = s.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1");
  s = s.replace(/<[^>]+>/g, "");
  s = s.replace(/`([^`]+)`/g, "$1");
  // Tables: keep the cells, as a list.
  s = s.replace(/^\s*\|?\s*:?-{3,}.*$/gm, "");
  s = s.replace(/\|/g, ", ");
  s = s.replace(/^\s{0,3}#{1,6}\s+(.*)$/gm, "$1.");
  s = s.replace(/^\s*>\s?/gm, "");
  s = s.replace(/^\s*(?:[-*+]|\d+[.)])\s+/gm, "");
  s = s.replace(/(\*\*|__|\*|_|~~)(?=\S)([\s\S]*?\S)\1/g, "$2");
  s = s.replace(/^\s*([-*_]\s*){3,}$/gm, "");
  s = s.replace(/[ \t]+/g, " ");
  s = s.replace(/\s*\n\s*\n\s*/g, "\n");
  s = s.replace(/ ?\n ?/g, "\n");
  return s.replace(/( There's [a-z ]+ on screen\. )(\s*\1)+/g, "$1").trim();
}

/** Speech engines stall on long utterances (Chrome stops after ~15 s), so a
 *  reply is spoken as short pieces, split at sentence ends. */
export function speechChunks(text: string, max = 220): string[] {
  const out: string[] = [];
  for (const line of text.split("\n")) {
    const sentences = line.match(/[^.!?]+(?:[.!?]+["')\]]*|$)/g) ?? [];
    let cur = "";
    for (const raw of sentences) {
      const s = raw.trim();
      if (!s) continue;
      if (cur && cur.length + s.length + 1 > max) {
        out.push(cur);
        cur = "";
      }
      if (s.length > max) {
        // One very long sentence: break it between words.
        for (const part of s.match(new RegExp(`.{1,${max}}(?:\\s|$)`, "g")) ?? [s]) out.push(part.trim());
        continue;
      }
      cur = cur ? `${cur} ${s}` : s;
    }
    if (cur) out.push(cur);
  }
  return out.filter(Boolean);
}
