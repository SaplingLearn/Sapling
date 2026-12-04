"use client";
/**
 * The notetaker's "Linked concepts" card (the note detail rail of
 * app/(shell)/notetaker/page.tsx): the knowledge-graph concepts a note is
 * linked to, each with its mastery, a way to unlink one and a way to link
 * another. Its own module so the landing page can show it on a sample note.
 */
import { Icon } from "@/components/Icon";
import { sentenceCase } from "@/lib/sentenceCase";

export type Mastery = "mastered" | "learning" | "struggling" | "unexplored";

export type LinkedConcept = {
  id: string;
  name: string;
  course: string;
  mastery: Mastery;
};

export const MASTERY_COLOR: Record<Mastery, string> = {
  mastered: "var(--state-mastery)",
  learning: "var(--state-progress)",
  struggling: "var(--state-struggle)",
  unexplored: "var(--state-neutral)",
};

export function LinkedConceptsCard({
  concepts,
  onUnlink,
  onOpenPicker,
}: {
  concepts: LinkedConcept[];
  onUnlink: (id: string) => void;
  onOpenPicker: () => void;
}) {
  return (
    <div className="card p-(--pad-lg)">
      <div className="label-micro mb-2.5">
        Linked concepts
      </div>
      {concepts.length === 0 ? (
        <div className="text-sm text-text-muted">
          No concepts linked yet. Sapling will surface them as you write.
        </div>
      ) : (
        <div className="flex flex-col gap-1">
          {concepts.map((c) => (
            <div
              key={c.id}
              className="flex items-center gap-2.5 py-2 px-2.5 rounded-sm bg-bg-subtle w-full"
            >
              <span
                className="w-2 h-2 rounded-[50%] shrink-0" style={{ background: MASTERY_COLOR[c.mastery] }}
              />
              <span className="flex-1 text-md text-text">
                {c.name}
              </span>
              <span
                className="mono text-sm text-text-muted"
              >
                {sentenceCase(c.mastery)}
              </span>
              <button
                type="button"
                onClick={() => onUnlink(c.id)}
                title="Unlink concept"
                aria-label={`Unlink ${c.name}`}
                className="bg-transparent border-0 cursor-pointer text-text-muted p-0.5 inline-flex"
              >
                <Icon name="x" size={11} />
              </button>
            </div>
          ))}
        </div>
      )}
      <button
        type="button"
        className="btn btn--ghost btn--sm mt-2.5 w-full justify-center inline-flex"
        onClick={onOpenPicker}
      >
        <Icon name="plus" size={11} /> Link concept
      </button>
    </div>
  );
}
