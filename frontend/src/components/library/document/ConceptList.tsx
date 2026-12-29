"use client";
/**
 * The document's key concepts, each with its mark from the tree. One whose
 * name stands in the file is a button to that page; one that does not is
 * plain text saying so.
 */
import { ConceptNode } from "@/components/graph/ConceptNode";
import { Chip } from "@/components/ui";
import type { RerunChanges } from "@/lib/api";
import { cn } from "@/lib/cn";
import type { TextMatch } from "@/lib/pdf/openPdf";
import type { ConceptNote } from "@/lib/types";

import type { ConceptPages } from "./useConceptPages";

type Change = keyof RerunChanges;

const CHANGE: Record<Change, { label: string; variant: "accent" | "neutral" | "info" }> = {
  added: { label: "New", variant: "accent" },
  kept: { label: "Still there", variant: "neutral" },
  not_found: { label: "Not found this time", variant: "info" },
};

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

function changeOf(name: string, changes: RerunChanges | null): Change | null {
  if (!changes) return null;
  return (Object.keys(CHANGE) as Change[]).find(kind => changes[kind].some(n => same(n, name))) ?? null;
}

export interface ConceptListProps {
  concepts: ConceptNote[];
  color: string;
  /** Where the file names each concept, as far as it has been searched. */
  pages: ConceptPages;
  /** What the last reading changed, while its result is on screen. */
  changes: RerunChanges | null;
  picked: string | null;
  onPick: (name: string, match: TextMatch) => void;
}

function Row({ concept, color, match, change, picked, quiet, onPick }: {
  concept: ConceptNote;
  color: string;
  match: TextMatch | null | undefined;
  change: Change | null;
  picked: boolean;
  /** The list already says that the file has no words to find. */
  quiet: boolean;
  onPick: ConceptListProps["onPick"];
}) {
  const head = (
    <>
      {/* A name's mark, not its mastery: every one is drawn at one size. */}
      <ConceptNode size={20} mastery={0.5} tier="mastered" courseColor={color} nodeId={concept.node_id ?? concept.name} />
      <span className="min-w-0 flex-1 font-semibold text-text [overflow-wrap:anywhere]">{concept.name}</span>
      {match && <span className="shrink-0 text-md text-text-dim tabular-nums">Page {match.page}</span>}
    </>
  );
  return (
    <li data-testid="library-document-concept" className="border-b border-border py-1.5 last:border-b-0">
      {match ? (
        <button
          type="button"
          aria-pressed={picked}
          onClick={() => onPick(concept.name, match)}
          className={cn(
            "flex w-full min-h-10 items-center gap-3 rounded-md border-0 px-2 py-1.5 text-left font-sans text-base cursor-pointer",
            picked ? "bg-sap-100" : "bg-transparent hover:bg-bg-soft",
          )}
        >
          {head}
        </button>
      ) : <div className="flex min-h-10 items-center gap-3 px-2 py-1.5 text-base">{head}</div>}
      <div className="flex flex-col items-start gap-1.5 pl-10 pr-2 pb-1.5 text-md leading-normal text-text-dim empty:hidden">
        {concept.description && <p className="m-0">{concept.description}</p>}
        {match === null && !quiet && <p className="m-0 text-text-muted">Its exact name is not in the file.</p>}
        {change && <Chip variant={CHANGE[change].variant} data-change={change}>{CHANGE[change].label}</Chip>}
      </div>
    </li>
  );
}

export function ConceptList({ concepts, color, pages, changes, picked, onPick }: ConceptListProps) {
  const searched = concepts.length > 0 && concepts.every(c => pages.has(c.name));
  const wordless = searched && concepts.every(c => pages.get(c.name) === null);
  return (
    <>
      {wordless && (
        <p className="m-0 mb-2 text-md leading-normal text-text-dim" data-testid="library-document-no-words">
          None of these names were found in the file. If it is a scan, its pages are pictures, so there are no words to search.
        </p>
      )}
      <ul className="m-0 list-none p-0">
        {concepts.map((c, i) => (
          <Row
            key={`${c.name}-${i}`}
            concept={c}
            color={color}
            match={pages.get(c.name)}
            change={changeOf(c.name, changes)}
            picked={picked === c.name}
            quiet={wordless}
            onPick={onPick}
          />
        ))}
      </ul>
    </>
  );
}
