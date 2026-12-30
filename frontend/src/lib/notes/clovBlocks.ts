/** The blocks Clov can offer, as the ones the Insert menu makes. */
import { BLOCKS, cardParts, esc } from "./blocks";
import type { ChartKind } from "./charts";
import { graphHTML } from "./useNoteGraphs";

export type ClovBlock =
  | { kind: "cards"; cards: { front: string; back: string }[] }
  | { kind: "table"; rows: string[][] }
  | { kind: "chart"; chart: ChartKind; title: string; points: { label: string; value: number }[] }
  | { kind: "question"; question: string; answer: string };

/** All of it is text a model wrote, so all of it is escaped. */
export function clovBlockHTML(block: ClovBlock): string {
  switch (block.kind) {
    case "cards":
      return `<div class="blk" data-blk="card" data-open="0">${
        cardParts(block.cards.map(c => [esc(c.front), esc(c.back)]))}</div><p><br></p>`;
    case "table": {
      const [head, ...rows] = block.rows.map(row => row.map(esc));
      return BLOCKS.table(head, rows);
    }
    case "chart":
      return graphHTML({
        kind: block.chart, title: block.title, final: true, rows: block.points.map(p => [p.label, p.value]),
      });
    case "question":
      return BLOCKS.qa(esc(block.question), esc(block.answer));
  }
}
