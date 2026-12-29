/**
 * The set dialog's right side, the twin of the New study guide dialog's
 * planned outline (studyGuide/home/PlannedOutline.tsx): what the set will hold
 * for the choices as they stand, how many cards and how long, its concepts by
 * level, and each ticked concept with the cards it brings.
 */
import { plural } from "@/lib/plural";
import { stLabel, type Status } from "../../study/studyModel";
import { FIELD_LABEL, FIELD_NOTE } from "../../studyGuide/home/Field";
import { SpaceBar } from "../../studyGuide/shared/SpaceBar";
import { TierLabel } from "../../studyGuide/shared/TierMarks";
import { TIER } from "../../studyGuide/shared/tiers";
import { overSetLimit, selectionLine, type Draft, type MapItem } from "./flashcardsModel";
import { bringsText, plannedCards } from "./newSetModel";

const NOTE = `${FIELD_NOTE} m-0 leading-normal`;
/** How many concepts are named before "and 12 more". */
const SHOWN = 8;
const LEVELS: Status[] = ["new", "review", "progress", "mastered"];

export interface SetPreviewProps {
  /** The ticked concepts, in the map's order. */
  items: MapItem[];
  /** `cards` already honours "Only what's due". */
  summary: { concepts: number; cards: number; missing: string[] };
  /** "Only what's due" counts only while due dates are tracked. */
  draft: Pick<Draft, "selected" | "onlyDue" | "perConcept">;
  loading: boolean;
}

export function SetPreview({ items, summary, draft, loading }: SetPreviewProps) {
  return (
    <section className="flex min-w-0 flex-col gap-3.5 rounded-lg bg-bg-inset p-4.5" aria-label="What this set holds" aria-busy={loading} data-testid="flashcards-set-preview">
      <span className={FIELD_LABEL}>What this set holds</span>
      {loading ? <p className={NOTE}>Loading this class&apos;s concepts…</p> : <Body items={items} summary={summary} draft={draft} />}
    </section>
  );
}

function Body({ items, summary, draft }: Omit<SetPreviewProps, "loading">) {
  const planned = plannedCards(summary, draft);
  const line = selectionLine(summary, draft.onlyDue, overSetLimit(draft.selected));
  if (!summary.concepts) {
    return (
      <>
        <p className="m-0 font-serif text-2xl leading-tight text-text" data-testid="flashcards-selection">Nothing ticked yet</p>
        <p className={NOTE} data-testid="flashcards-selection-note">{line}</p>
      </>
    );
  }
  const levels = LEVELS
    .map(status => ({ status, count: items.filter(item => item.status === status).length }))
    .filter(level => level.count > 0);
  return (
    <div className="flex flex-col gap-3.5">
      <p className="m-0 font-serif text-2xl leading-tight text-text">
        <span data-testid="flashcards-selection">{plural(summary.concepts, "concept")} · {plural(summary.cards, "card")}</span>
        {planned.total > 0 && <span className="text-text-dim"> · about {planned.minutes} min</span>}
      </p>
      {levels.length > 0 && (
        <SpaceBar
          label={`Concepts by level: ${levels.map(level => `${level.count} ${stLabel(level.status, true)}`).join(", ")}`}
          bars={levels.map(level => ({ title: level.status, tier: TIER[level.status], weight: level.count }))}
        />
      )}
      <ol className="m-0 flex list-none flex-col gap-3 p-0">
        {items.slice(0, SHOWN).map((item, i) => (
          <li key={item.id} className="flex items-start gap-2.5">
            <span aria-hidden="true" className="flex size-5.5 shrink-0 items-center justify-center rounded-full border border-border-strong bg-bg-panel text-sm font-semibold text-text">
              {i + 1}
            </span>
            <span className="flex min-w-0 flex-1 flex-col gap-0.75">
              <span className="text-md font-semibold leading-snug text-text [overflow-wrap:anywhere]">{item.name}</span>
              <span className="flex flex-wrap items-center gap-x-2 text-sm text-ink-500">
                {item.status && <TierLabel tier={TIER[item.status]} />}
                <span>{bringsText(item, draft)}</span>
              </span>
            </span>
          </li>
        ))}
      </ol>
      {items.length > SHOWN && <p className={NOTE}>and {plural(items.length - SHOWN, "more concept")}</p>}
      {line && <p className={NOTE} data-testid="flashcards-selection-note">{line}</p>}
    </div>
  );
}
