"use client";
/**
 * "Or study your own way" (design "Direction A", the bar "Tool bar settings
 * v3"): a radio card per tool (Quiz, Flashcards, Study guide, Ask Clov:
 * glyph, tick, title, purpose, then its status line and its own page) and
 * under them ONE bar for the picked tool: its name and More options over
 * what Start will run, two rows of settings as tiles (./ToolBarRows.tsx)
 * and one full-width Start whose label follows the pick. The bar is the same
 * height for every tool, so switching never moves the page, and the whole
 * column fits a laptop screen without scrolling. The hub reaches every tool
 * through `StudyToolSetup` (./setup/types.ts) and nothing else; the status
 * lines are the hub's own, from what it already loaded (./tiles/tilesModel.ts).
 *
 * The cards are one radio group: arrow keys move the pick and the focus (and
 * wrap), Home and End jump, only the picked card is in the tab order. The
 * pick is remembered for the tab (sessionStorage), and falls back to the first
 * tool on offer when the remembered one is hidden. Each tool's own page ("All
 * quizzes", "All sets", "All guides": the only Study way into them) is a small
 * link on its card, beside the status line.
 *
 * The bar is its own component, keyed on the tool, so each tool's `useStart`
 * hook lives in an instance of its own, beside the rows it may fill in. A
 * tile saves the setting at once (./setup/toolSettings.ts). A tool's error is
 * a quiet note under the bar; set before any press, Start waits for it to
 * clear. More options opens the tool's dialog (mounted once the pointer or
 * focus first reaches it, so a press usually finds it ready, and kept while
 * the hub stays on the course) or follows its link.
 */
import React from "react";
import { Button } from "@/components/ui";
import { HandoffLink } from "@/components/ui/HandoffLink";
import { cn } from "@/lib/cn";
import { plural } from "@/lib/plural";
import { quickReviewEstimate } from "./hubModel";
import { PlayGlyph, TickGlyph, ToolBadge } from "./HubIcons";
import type { AnyToolSetup } from "./setup";
import { useToolSettings } from "./setup/toolSettings";
import type { StudyToolId, ToolContext } from "./setup/types";
import type { ToolPage } from "./tiles/tilesModel";
import { ToolBarRows } from "./ToolBarRows";

const PICK_KEY = "sapling.study.tool.picked";

function readPick(): StudyToolId | null {
  try {
    return (window.sessionStorage.getItem(PICK_KEY) as StudyToolId | null) ?? null;
  } catch {
    return null;
  }
}

function writePick(id: StudyToolId): void {
  try {
    window.sessionStorage.setItem(PICK_KEY, id);
  } catch {
    // storage blocked: the pick lasts this page only
  }
}

/** The picked tool: the remembered one while it is on offer, else the first. */
function usePickedTool(tools: AnyToolSetup[]): [AnyToolSetup | null, (id: StudyToolId) => void] {
  const [picked, setPicked] = React.useState<StudyToolId | null>(() => (typeof window === "undefined" ? null : readPick()));
  const pick = React.useCallback((id: StudyToolId) => {
    writePick(id);
    setPicked(id);
  }, []);
  return [tools.find(t => t.id === picked) ?? tools[0] ?? null, pick];
}

/** The key that moves the pick, and by how much; null for any other key. */
function stepFor(key: string, at: number, count: number): number | null {
  const steps: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };
  if (key in steps) return (at + steps[key] + count) % count;
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  return null;
}

const CARD_FOCUS = "has-[>[role=radio]:focus-visible]:outline-2 has-[>[role=radio]:focus-visible]:outline-offset-2 has-[>[role=radio]:focus-visible]:outline-accent";

/** What the review queue has due (learn/review/RailReviews `useReviewQueue`),
 *  and how to open it over the hub. */
export interface ReviewEntry {
  due: number;
  open: () => void;
}

/** The card's link: the tool's own page, or (the Flashcards card, with
 *  reviews due) a button that opens the review queue. */
type CardLink = ToolPage | { label: string; onClick: () => void; testId: string };

/** With reviews due, the Flashcards card says so and opens them (owner,
 *  2026-12-11: the hub's Review box went; this is the queue's way in). */
export function cardsWithReviews(review: ReviewEntry | undefined, status: string | undefined, page: ToolPage | undefined): { status: string | undefined; page: CardLink | undefined } {
  if (!review || review.due <= 0) return { status, page };
  return {
    status: `${plural(review.due, "review")} due · ${quickReviewEstimate(review.due)}`,
    page: { label: "Review now", onClick: review.open, testId: "study-tool-review" },
  };
}

/** "Review now". It goes when the last review due is answered, usually while
 *  it holds the focus (the review modal hands focus back to it on close, then
 *  the count refreshes to 0): on its way out it says so through `onFocusLost`,
 *  so the card can hand the focus on (CLAUDE.md: a control its own action
 *  removes hands focus on). A layout effect's cleanup runs before React
 *  removes the button, so the focus can still be read there. */
function ReviewNow({ label, testId, onClick, onFocusLost }: {
  label: string;
  testId: string;
  onClick: () => void;
  onFocusLost: () => void;
}) {
  const ref = React.useRef<HTMLButtonElement>(null);
  const lost = React.useRef(onFocusLost);
  React.useLayoutEffect(() => { lost.current = onFocusLost; });
  React.useLayoutEffect(() => {
    const node = ref.current;
    return () => {
      if (node && node.ownerDocument.activeElement === node) lost.current();
    };
  }, []);
  return (
    <Button ref={ref} variant="link" data-testid={testId} aria-haspopup="dialog"
      className="ml-auto h-auto shrink-0 p-0 text-sm font-semibold text-accent"
      onClick={e => { e.stopPropagation(); onClick(); }}>
      {label}
    </Button>
  );
}

function ToolCard({ tool, status, page, checked, onPick, onKeyDown, onNavigate, cardRef }: {
  tool: AnyToolSetup;
  status: string | undefined;
  page: CardLink | undefined;
  checked: boolean;
  onPick: () => void;
  onKeyDown: (e: React.KeyboardEvent) => void;
  onNavigate: (href: string) => void;
  cardRef: (el: HTMLButtonElement | null) => void;
}) {
  const statusId = React.useId();
  // Review now went while focused: the focus moves to what took its place
  // (the card's own page, "All sets"), else to the card's radio.
  const slot = React.useRef<HTMLDivElement>(null);
  const radio = React.useRef<HTMLButtonElement | null>(null);
  const handOff = React.useRef(false);
  const linkKind = page ? ("href" in page ? "page" : "review") : "none";
  React.useLayoutEffect(() => {
    if (!handOff.current) return;
    handOff.current = false;
    (slot.current?.querySelector<HTMLElement>("a[href], button") ?? radio.current)?.focus();
  }, [linkKind]);
  return (
    // The card is not the control: it also holds the tool's own page, and a
    // link cannot sit inside a button (axe nested-interactive). The radio is
    // its content (glyph, tick, title, purpose) and the status line and the
    // link sit under it; a press anywhere on the card but the link picks
    // (the radio has no handler of its own: its click, keyboard ones too,
    // bubbles here). Compact type and padding, so the four cards and the bar
    // fit the column without it scrolling on a laptop screen.
    <div onClick={onPick}
      className={cn("flex min-w-0 cursor-pointer flex-col gap-1 rounded-lg border px-3.5 py-2.5 text-text shadow-sm transition-colors duration-(--dur-fast)", CARD_FOCUS,
        checked ? "border-accent bg-sap-50 ring-1 ring-accent ring-inset" : "border-border bg-bg-panel hover:border-border-strong hover:bg-white")}>
      <button ref={el => { radio.current = el; cardRef(el); }} type="button" role="radio" aria-checked={checked} tabIndex={checked ? 0 : -1}
        aria-describedby={status ? statusId : undefined} data-testid={`study-tool-${tool.id}`} onKeyDown={onKeyDown}
        className="flex min-w-0 cursor-pointer flex-col items-stretch gap-1 text-left text-text outline-none">
        {/* The glyph on the title's line, not above it, so the four cards and
            the bar fit a laptop screen at full size. */}
        <span className="flex min-w-0 items-center gap-2.5">
          <ToolBadge tool={tool.id} size="md" />
          <span className="min-w-0 flex-1 truncate font-serif text-lg leading-tight">{tool.title}</span>
          <span aria-hidden="true" className={cn("box-border flex size-5.5 shrink-0 items-center justify-center rounded-full border-2",
            checked ? "border-accent bg-accent text-white" : "border-border-strong bg-bg-panel text-transparent")}>
            <TickGlyph size={13} />
          </span>
        </span>
        <span className="truncate text-md leading-snug" title={tool.purpose}>{tool.purpose}</span>
      </button>
      {(status || page) && (
        // One line: a long status ("75 cards · 4 concepts need cards") is cut
        // short rather than wrapping, or every tile in the grid grows a row.
        // mt-auto: a card the bento makes taller keeps this line at its foot.
        <div ref={slot} className="mt-auto flex items-baseline justify-between gap-3 text-sm">
          {status && <span id={statusId} className="min-w-0 truncate text-text-dim" title={status} data-testid={`study-tool-status-${tool.id}`}>{status}</span>}
          {page && "href" in page && (
            <HandoffLink variant="plain" href={page.href} testId={`study-tool-home-${tool.id}`} className="ml-auto shrink-0 font-semibold"
              onClick={e => e.stopPropagation()} onNavigate={onNavigate}>
              {page.label}
            </HandoffLink>
          )}
          {page && "onClick" in page && (
            <ReviewNow label={page.label} testId={page.testId} onClick={page.onClick}
              onFocusLost={() => { handOff.current = true; }} />
          )}
        </div>
      )}
    </div>
  );
}

/** More options: the tool's dialog, or its link. */
function ChangeControl({ tool, label, ctx, settings, onOpen, onPrepare }: {
  tool: AnyToolSetup;
  label: string;
  ctx: ToolContext;
  settings: unknown;
  onOpen: () => void;
  onPrepare: () => void;
}) {
  const cls = "shrink-0 text-md font-semibold text-accent";
  if (!tool.Dialog && tool.changeHref) {
    const href = tool.changeHref(ctx, settings);
    return href ? <HandoffLink variant="plain" href={href} testId="study-tool-change" className={cls} onNavigate={ctx.onNavigate}>{label}</HandoffLink> : null;
  }
  if (!tool.Dialog) return null;
  return (
    <Button variant="link" data-testid="study-tool-change" aria-haspopup="dialog" className={cls}
      onClick={onOpen} onPointerEnter={onPrepare} onFocus={onPrepare}>
      {label}
    </Button>
  );
}

/** The picked tool's bar. Keyed on the tool by its caller. */
function ToolBar({ tool, ctx }: { tool: AnyToolSetup; ctx: ToolContext }) {
  const [settings, save] = useToolSettings(tool, ctx);
  // In the component that renders the rows: a tool's rows can fill in from
  // a read its useStart subscribes to (the quiz's config).
  const run = tool.useStart(settings, ctx);
  // An error set before any press says why Start cannot run yet (no concepts,
  // an empty pick): Start waits. After a press it says what the press found,
  // and Start stays pressable.
  const [pressed, setPressed] = React.useState(false);
  const blocked = !!run.error && !pressed;
  const [mounted, setMounted] = React.useState(false);
  const [open, setOpen] = React.useState(false);
  const Dialog = tool.Dialog;
  const rows = tool.rows(settings, ctx);
  return (
    <div data-testid="study-tool-bar" className="flex shrink-0 flex-col gap-2 rounded-lg bg-bg-subtle px-3.5 pt-3 pb-3.5">
      {/* The glyph beside the name over what Start runs, then More options.
          Only that line and the error note are announced, not every tile. */}
      <div className="flex min-w-0 items-center gap-2.5">
        <ToolBadge tool={tool.id} size="md" />
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-base leading-tight font-semibold">{tool.title}</span>
          <span aria-live="polite" className="truncate text-sm leading-snug text-text-muted" data-testid="study-tool-summary">{tool.summary(settings, ctx)}</span>
        </div>
        <ChangeControl tool={tool} label={tool.changeLabel?.(settings, ctx) ?? "More options"} ctx={ctx} settings={settings}
          onOpen={() => { setMounted(true); setOpen(true); }} onPrepare={() => setMounted(true)} />
      </div>
      <ToolBarRows first={rows.first} second={rows.second} settings={settings} onChange={save} />
      <Button variant="primary" data-testid="study-tool-start" disabled={run.busy || blocked} aria-busy={run.busy || undefined}
        className="h-9.5 w-full justify-center text-base" onClick={() => { setPressed(true); run.start(); }}>
        <PlayGlyph size={15} />{tool.startLabel(settings, ctx)}
      </Button>
      {/* A quiet note, not an alarm (a live region, so it is heard). */}
      <p aria-live="polite" data-testid="study-tool-error" className="m-0 text-sm text-text-dim empty:hidden">{run.error}</p>
      {Dialog && mounted && <Dialog open={open} onClose={() => setOpen(false)} ctx={ctx} settings={settings} onSave={save} />}
    </div>
  );
}

export interface StudyToolPickerProps {
  /** The tools on offer, in order (./setup `shownStudyTools`). */
  tools: AnyToolSetup[];
  ctx: ToolContext;
  /** Each card's status line, by tool. */
  status: Partial<Record<StudyToolId, string>>;
  /** Each tool's own page ("All quizzes"), by tool. */
  pages: Partial<Record<StudyToolId, ToolPage>>;
  /** The review queue: with reviews due the Flashcards card opens it. */
  review?: ReviewEntry;
}

export function StudyToolPicker({ tools, ctx, status, pages, review }: StudyToolPickerProps) {
  const headId = React.useId();
  const [picked, pick] = usePickedTool(tools);
  const cards = React.useRef<(HTMLButtonElement | null)[]>([]);
  const onKeyDown = (at: number) => (e: React.KeyboardEvent) => {
    const to = stepFor(e.key, at, tools.length);
    if (to === null) return;
    e.preventDefault();
    pick(tools[to].id);
    cards.current[to]?.focus();
  };
  return (
    // data-testid: the Study tour points at it (components/tour/tours.ts).
    // The cards keep their own height (the rows matched to each other), the
    // bar right under them.
    // pt-1: its heading on the concept column's (ConceptList's pt-1).
    <section aria-labelledby={headId} data-testid="study-tools" className="@container/tools flex min-w-0 flex-col gap-2.5 pt-1 @3xl/main:min-h-full">
      <h2 id={headId} className="m-0 text-md font-semibold text-text-dim">Or study your own way</h2>
      {/* A bento: the cards' rows share what the bar leaves (each at least its
          content), so the bar ends level with the concept column's foot. */}
      <div role="radiogroup" aria-labelledby={headId} className="grid auto-rows-fr grid-cols-1 gap-2.5 @xs/tools:grid-cols-2 @3xl/main:flex-1">
        {tools.map((tool, i) => {
          const card = tool.id === "cards" ? cardsWithReviews(review, status.cards, pages.cards) : { status: status[tool.id], page: pages[tool.id] };
          return (
            <ToolCard key={tool.id} tool={tool} status={card.status} page={card.page} checked={tool.id === picked?.id}
              onPick={() => pick(tool.id)} onKeyDown={onKeyDown(i)} onNavigate={ctx.onNavigate} cardRef={el => { cards.current[i] = el; }} />
          );
        })}
      </div>
      {picked && <ToolBar key={picked.id} tool={picked} ctx={ctx} />}
    </section>
  );
}
