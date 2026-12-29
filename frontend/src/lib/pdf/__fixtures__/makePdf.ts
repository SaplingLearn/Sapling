/**
 * A small real PDF, written by hand, for tests and stories: text where it is
 * told to be, in Helvetica (a font every reader has, so nothing is embedded).
 */

export interface PdfLine { text: string; x: number; y: number; size?: number }

export interface PdfPageSpec {
  /** Points; y runs up from the bottom, as PDF counts it. */
  width?: number;
  height?: number;
  lines: PdfLine[];
  /** Raw drawing operators, painted under the text. */
  under?: string;
}

const escape = (text: string) => text.replace(/[\\()]/g, c => `\\${c}`);

/** `locked` marks the file as needing a password no reader has been given. */
export function makePdf(pages: PdfPageSpec[], { locked = false } = {}): ArrayBuffer {
  const objects: string[] = [];
  const add = (body: string) => objects.push(body);
  const pageRef = (i: number) => 4 + i * 2;

  add("<< /Type /Catalog /Pages 2 0 R >>");
  add(`<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${pageRef(i)} 0 R`).join(" ")}] >>`);
  add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
  pages.forEach(({ width = 612, height = 792, lines, under = "" }, i) => {
    const text = lines.map(l => `BT /F1 ${l.size ?? 12} Tf ${l.x} ${l.y} Td (${escape(l.text)}) Tj ET`);
    const content = [under, "0 g", ...text].join("\n");
    add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Contents ${pageRef(i) + 1} 0 R /Resources << /Font << /F1 3 0 R >> >> >>`);
    add(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
  });

  const key = "00".repeat(32);
  const lock = locked
    ? ` /ID [<00> <00>] /Encrypt << /Filter /Standard /V 1 /R 2 /P -4 /O <${key}> /U <${key}> >>`
    : "";

  let out = "%PDF-1.4\n";
  const offsets = objects.map((body, i) => {
    const at = out.length;
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return at;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  out += offsets.map(o => `${String(o).padStart(10, "0")} 00000 n \n`).join("");
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R${lock} >>\nstartxref\n${xref}\n%%EOF\n`;
  return Uint8Array.from(out, c => c.charCodeAt(0) & 0xff).buffer;
}

/** Six pages of lecture notes that name the concepts the stories grow. */
export const NOTES_CONCEPTS = ["Graph traversal", "Spanning trees", "Shortest paths", "Topological order", "Amortized cost"];

const filler = (from: number) => Array.from({ length: 13 }, (_, i) => ({
  text: "Each vertex is visited once and each edge is looked at twice, so the work is linear.", x: 72, y: from - i * 22,
}));

export function notesPdf(): ArrayBuffer {
  const page = (title: string, sentence: string): PdfPageSpec => ({
    lines: [
      { text: title, x: 72, y: 700, size: 26 },
      { text: sentence, x: 72, y: 660 },
      ...filler(630),
      { text: "CS 131, lecture notes", x: 72, y: 48, size: 9 },
    ],
  });
  return makePdf([
    page("Lecture 9: Graphs", "Vertices, edges, and what can be reached from where."),
    page("Graph traversal", "Breadth first and depth first search, and what each is for."),
    page("Trees inside graphs", "Prim and Kruskal both build spanning trees one edge at a time."),
    page("Distances", "Dijkstra finds shortest paths when no edge is negative."),
    page("Orderings", "A schedule exists when the graph has a topological order."),
    page("Summary", "Bring one question about today's proofs to section."),
  ]);
}
