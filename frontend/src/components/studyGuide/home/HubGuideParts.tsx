"use client";
/**
 * The pieces of Study guide options over the Study hub (HubGuideModal.tsx,
 * design "More options" 4c): the banner for a guide the hub's pick already
 * has, the materials as one checklist, and the quiz-history switch. Each is
 * handed what it shows; the dialog owns the choices (useNewGuide).
 */
import { Skeleton } from "@/components/Skeleton";
import { Button } from "@/components/ui";
import { CheckBox } from "@/components/ui/Menu";
import { Switch } from "@/components/ui/Switch";
import { cn } from "@/lib/cn";
import { sentenceCase } from "@/lib/sentenceCase";
import type { GuideCard, MaterialOption } from "@/lib/studyGuide/types";

import { newLecturesText } from "../shared/labels";
import { FIELD_NOTE, Field, TEXT_ACTION } from "./Field";
import { GuideGlyph } from "./GuideGlyphs";
import { readingSpot } from "./guideMatch";
import { statusText } from "./guidesModel";
import { MAX_MATERIALS, atCap } from "./newGuideModel";

export const HISTORY_LABEL = "Use my quiz history and mastery";

// ── the guide the pick already has ───────────────────────────────────────────

/** "Section 2 of 3", "Every section read"; "" while it has no sections. */
function spotLine(guide: GuideCard): string {
  const spot = readingSpot(guide);
  if (spot.total === 0) return "";
  return spot.next === null ? "Every section read" : `Section ${spot.next + 1} of ${spot.total}`;
}

/** Where the guide stands: its progress or state, and the lectures added since. */
export function existingLine(guide: GuideCard): string {
  const lectures = newLecturesText(guide.new_materials);
  return [statusText(guide.status) || spotLine(guide), lectures && `${lectures} since it was made`]
    .filter(Boolean)
    .join(" · ");
}

/**
 * "Midterm 1 already has a guide": the hub's pick has one, so Continue
 * reading opens it in the reader (where an unfinished one carries on writing
 * and new lectures offer Update). Generate still makes another.
 */
export function HubExistingBanner({ guide, name, onContinue }: { guide: GuideCard; name: string; onContinue: (guideId: string) => void }) {
  const line = existingLine(guide);
  return (
    <div role="status" data-testid="guide-new-existing" className="flex items-center gap-3 rounded-md bg-info-soft px-3.5 py-3 text-text">
      <span aria-hidden="true" className="flex text-info"><GuideGlyph name="guide" size={18} /></span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-md font-semibold">{name} already has a guide</span>
        {line && <span className="text-sm text-text-dim">{line}</span>}
      </span>
      <Button size="sm" className="shrink-0" data-testid="guide-new-existing-continue" onClick={() => onContinue(guide.id)}>
        Continue reading
      </Button>
    </div>
  );
}

// ── the materials ────────────────────────────────────────────────────────────

/** "Lecture notes", "Slides": a material's category as words. */
const categoryText = (category: string) => sentenceCase(category.replace(/_/g, " "));

export interface HubMaterialsProps {
  materials: MaterialOption[];
  /** The selected material ids. */
  selected: string[];
  /** The pick's suggested material ids (a "Suggested" tag). */
  suggested: string[];
  onToggle: (id: string) => void;
  onSuggested: () => void;
  onAll: () => void;
  onNone: () => void;
  onUpload: () => void;
}

function QuickPicks({ materials, selected, onSuggested, onAll, onNone }: Pick<HubMaterialsProps, "materials" | "selected" | "onSuggested" | "onAll" | "onNone">) {
  return (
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
}

function MaterialRow({ material, on, blocked, tagged, onToggle }: { material: MaterialOption; on: boolean; blocked: boolean; tagged: boolean; onToggle: (id: string) => void }) {
  return (
    <li>
      <button
        type="button"
        role="checkbox"
        aria-checked={on}
        aria-disabled={blocked || undefined}
        data-testid={`guide-new-material-${material.id}`}
        onClick={() => onToggle(material.id)}
        className={cn(
          "box-border flex min-h-10 w-full cursor-pointer items-center gap-2.5 rounded-none border-0 bg-transparent px-3 py-1 text-left font-sans text-md text-text hover:bg-bg-subtle focus-visible:-outline-offset-2",
          blocked && "cursor-not-allowed text-text-muted hover:bg-transparent",
        )}
      >
        <CheckBox checked={on} />
        <span className="min-w-0 flex-1 truncate">{material.file_name}</span>
        {tagged && (
          <span className="inline-flex h-4.5 shrink-0 items-center rounded-full bg-sap-100 px-1.75 text-xs font-semibold text-sap-700">Suggested</span>
        )}
        <span className="w-20 shrink-0 truncate text-right text-sm text-text-muted">{categoryText(material.category)}</span>
      </button>
    </li>
  );
}

/**
 * The class's materials as one checklist that scrolls inside itself, the
 * count and quick picks above it, and Add from Library or upload under it.
 * Past the cap a row can be turned off but not on.
 */
export function HubMaterials({ materials, selected, suggested, onToggle, onUpload, ...picks }: HubMaterialsProps) {
  const full = atCap(selected);
  const tagged = new Set(suggested);
  return (
    <Field label="Materials" aside={<QuickPicks materials={materials} selected={selected} {...picks} />}>
      {materials.length > 0 && (
        <ul
          aria-label="Materials"
          className="m-0 flex max-h-53 list-none flex-col divide-y divide-border overflow-y-auto overscroll-contain rounded-md border border-border p-0"
        >
          {materials.map(material => {
            const on = selected.includes(material.id);
            return (
              <MaterialRow key={material.id} material={material} on={on} blocked={full && !on} tagged={tagged.has(material.id)} onToggle={onToggle} />
            );
          })}
        </ul>
      )}
      <button
        type="button"
        data-testid="guide-new-upload"
        onClick={onUpload}
        className="flex h-9 w-full cursor-pointer items-center gap-2 rounded-md border border-dashed border-border-strong bg-transparent px-3 font-sans text-md font-semibold text-brand-forest hover:bg-sap-50"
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

/** The materials' place while the class's options are read. */
export function HubMaterialsLoading() {
  return (
    <Field label="Materials">
      <div className="flex flex-col gap-1" aria-hidden="true">
        {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} height={38} radius="var(--r-md)" />)}
      </div>
    </Field>
  );
}

/** Something stands in the materials' way: a plain line, and Try again when there is one. */
export function HubMaterialsProblem({ text, onRetry, retryTestId }: { text: string; onRetry?: () => void; retryTestId?: string }) {
  return (
    <Field label="Materials">
      <p className={cn(FIELD_NOTE, "m-0")} role="alert">
        {text}{" "}
        {onRetry && <button type="button" className={TEXT_ACTION} data-testid={retryTestId} onClick={onRetry}>Try again</button>}
      </p>
    </Field>
  );
}

// ── quiz history ─────────────────────────────────────────────────────────────

export function HistoryRow({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) {
  return (
    <div className="flex min-h-10 items-center justify-between gap-3">
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="text-md text-text">{HISTORY_LABEL}</span>
        <span className={FIELD_NOTE}>More room for what you are weakest on, and your own quiz mistakes</span>
      </span>
      <Switch checked={on} onChange={onChange} label={HISTORY_LABEL} testid="guide-new-history" />
    </div>
  );
}
