"use client";
import { cn } from "@/lib/cn";
import { sentenceCase } from "@/lib/sentenceCase";
import type { MaterialOption } from "@/lib/studyGuide/types";

import { FIELD_NOTE, Field, TEXT_ACTION } from "./Field";
import { GuideGlyph } from "./GuideGlyphs";
import { MAX_MATERIALS, atCap } from "./newGuideModel";

export interface MaterialTilesProps {
  materials: MaterialOption[];
  /** The selected material ids. */
  selected: string[];
  /** The chosen scope's suggested material ids (a "Suggested" tag). */
  suggested: string[];
  onToggle: (id: string) => void;
  onSuggested: () => void;
  onAll: () => void;
  onNone: () => void;
  onUpload: () => void;
}

/** "Lecture notes", "Slides": a material's category as words. */
const categoryText = (category: string) => sentenceCase(category.replace(/_/g, " "));

/**
 * The class's materials as a checklist (each row a checkbox), the quick picks
 * and the count above it, and a last row that adds one. Past the cap a row
 * can be turned off but not on.
 */
export function MaterialTiles({ materials, selected, suggested, onToggle, onSuggested, onAll, onNone, onUpload }: MaterialTilesProps) {
  const full = atCap(selected);
  const tagged = new Set(suggested);
  const aside = (
    <span className="flex flex-wrap items-center gap-x-1">
      <span className={FIELD_NOTE} data-testid="guide-new-materials-count">
        {materials.length ? `${selected.length} of ${materials.length} selected` : "This class has none yet. Add one to make a guide."}
      </span>
      {materials.length > 0 && (
        <>
          <button type="button" className={TEXT_ACTION} data-testid="guide-new-materials-suggested" onClick={onSuggested}>Suggested</button>
          <button type="button" className={TEXT_ACTION} data-testid="guide-new-materials-all" onClick={onAll}>All</button>
          <button type="button" className={TEXT_ACTION} data-testid="guide-new-materials-none" onClick={onNone}>None</button>
        </>
      )}
    </span>
  );
  return (
    <Field label="Materials" aside={aside}>
      {materials.length > 0 && (
        <ul className="m-0 flex max-h-72 list-none flex-col gap-1 overflow-y-auto overscroll-contain p-0">
          {materials.map(material => {
            const on = selected.includes(material.id);
            const blocked = full && !on;
            return (
              <li key={material.id}>
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={on}
                  aria-disabled={blocked || undefined}
                  data-testid={`guide-new-material-${material.id}`}
                  onClick={() => onToggle(material.id)}
                  className={cn(
                    "box-border flex min-h-9.5 w-full cursor-pointer items-center gap-2.5 rounded-md border-0 bg-ink-50 px-2.5 py-1 text-left font-sans text-md text-text hover:bg-ink-100",
                    blocked && "cursor-not-allowed text-ink-400 hover:bg-ink-50",
                  )}
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      "box-border flex size-4.5 shrink-0 items-center justify-center rounded-xs border border-border-strong bg-bg-panel text-transparent",
                      on && "border-accent bg-accent text-text-on-fill",
                    )}
                  >
                    <GuideGlyph name="check" size={12} strokeWidth={3} />
                  </span>
                  <span className="min-w-0 flex-1 truncate">{material.file_name}</span>
                  {tagged.has(material.id) && (
                    <span className="inline-flex h-4.5 shrink-0 items-center rounded-full bg-sap-100 px-1.75 text-xs font-semibold text-sap-700">Suggested</span>
                  )}
                  <span className={cn("w-20 shrink-0 truncate text-right text-sm", blocked ? "text-ink-400" : "text-ink-500")}>
                    {categoryText(material.category)}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <button
        type="button"
        data-testid="guide-new-upload"
        onClick={onUpload}
        className="flex h-10 w-full cursor-pointer items-center gap-2 rounded-md border border-dashed border-border-strong bg-transparent px-3 font-sans text-md font-semibold text-brand-forest hover:bg-sap-50"
      >
        <GuideGlyph name="plus" size={14} strokeWidth={2} /> Add from Library or upload
      </button>
      {full && (
        <p className={cn(FIELD_NOTE, "m-0")} role="status" data-testid="guide-new-materials-cap">
          A guide uses up to {MAX_MATERIALS} materials. Turn one off to add another.
        </p>
      )}
    </Field>
  );
}
