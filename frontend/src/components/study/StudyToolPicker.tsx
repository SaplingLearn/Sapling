"use client";
/**
 * "Or study your own way" (design "Direction A", the bar "Tool bar settings
 * v3"): a one-line radio card per tool (Quiz, Flashcards, Study guide, Ask
 * Clov: glyph, title, tick; the status line is its description) and under
 * them ONE bar for the picked tool: its name, its own page and More options
 * over what Start will run, two rows of settings as tiles (./ToolBarRows.tsx)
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
 * link in the bar's header for the picked tool, beside More options.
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

function ToolCard({ tool, status, checked, onPick, onKeyDown, cardRef }: {
  tool: AnyToolSetup;
  status: string | undefined;
  checked: boolean;
  onPick: () => void;
  onKeyDown: (e: React.KeyboardEvent) => void;
  cardRef: (el: HTMLButtonElement | null) => void;
}) {
  const statusId = React.useId();
  const about = [tool.purpose, status].filter(Boolean).join(" · ");
  return (
    // One line each (glyph, name, tick), so the four cards and the bar fit
    // the column without it scrolling on a laptop screen. The purpose and the
    // status line are the radio's description (heard, and its tooltip); the tool's
    // own page is a link in the bar's header, beside More options.
    <>
      <button ref={cardRef} type="button" role="radio" aria-checked={checked} tabIndex={checked ? 0 : -1}
        aria-describedby={statusId} title={about} data-testid={`study-tool-${tool.id}`}
        onClick={onPick} onKeyDown={onKeyDown}
        className={cn("flex min-w-0 cursor-pointer items-center gap-2.5 rounded-lg border px-2.5 py-1.5 text-left text-text shadow-sm transition-colors duration-(--dur-fast)",
          "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
          checked ? "border-accent bg-sap-50 ring-1 ring-accent ring-inset" : "border-border bg-bg-panel hover:border-border-strong hover:bg-white")}>
        <ToolBadge tool={tool.id} size="sm" />
        <span className="min-w-0 flex-1 truncate font-serif text-lg leading-tight">{tool.title}</span>
        <span aria-hidden="true" className={cn("box-border flex size-5 shrink-0 items-center justify-center rounded-full border-2",
          checked ? "border-accent bg-accent text-white" : "border-border-strong bg-bg-panel text-transparent")}>
          <TickGlyph size={12} />
        </span>
      </button>
      <span id={statusId} hidden>{tool.purpose}{status && <> · <span data-testid={`study-tool-status-${tool.id}`}>{status}</span></>}</span>
    </>
  );
}

/** More options: the tool's dialog, or its link. */
function ChangeControl({ tool, label, ctx, onOpen, onPrepare }: {
  tool: AnyToolSetup;
  label: string;
  ctx: ToolContext;
  onOpen: () => void;
  onPrepare: () => void;
}) {
  const cls = "shrink-0 text-md font-semibold text-accent";
  if (!tool.Dialog && tool.changeHref) {
    return <HandoffLink variant="plain" href={tool.changeHref(ctx)} testId="study-tool-change" className={cls} onNavigate={ctx.onNavigate}>{label}</HandoffLink>;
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
function ToolBar({ tool, ctx, page }: { tool: AnyToolSetup; ctx: ToolContext; page: ToolPage | undefined }) {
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
    <div data-testid="study-tool-bar" className="flex flex-col gap-2 rounded-lg bg-bg-subtle px-3.5 pt-3 pb-3.5">
      {/* The name, the tool's own page and More options, then what Start runs
          across the whole width. Only that line and the error note are
          announced, not every tile. */}
      <div className="flex min-w-0 flex-col gap-0.5">
        <div className="flex min-h-7 items-center gap-2.5">
          <ToolBadge tool={tool.id} size="sm" />
          <span className="min-w-0 flex-1 truncate text-base leading-tight font-semibold">{tool.title}</span>
          {page && (
            <HandoffLink variant="plain" href={page.href} testId={`study-tool-home-${tool.id}`} className="shrink-0 text-md font-semibold text-accent"
              onNavigate={ctx.onNavigate}>
              {page.label}
            </HandoffLink>
          )}
          {page && <span aria-hidden="true" className="text-text-muted">·</span>}
          <ChangeControl tool={tool} label={tool.changeLabel?.(settings, ctx) ?? "More options"} ctx={ctx}
            onOpen={() => { setMounted(true); setOpen(true); }} onPrepare={() => setMounted(true)} />
        </div>
        <span aria-live="polite" className="truncate text-sm text-text-muted" data-testid="study-tool-summary">{tool.summary(settings, ctx)}</span>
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
}

export function StudyToolPicker({ tools, ctx, status, pages }: StudyToolPickerProps) {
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
    <section aria-labelledby={headId} data-testid="study-tools" className="@container/tools flex min-w-0 flex-col gap-3 pt-1 @3xl/main:min-h-full">
      <h2 id={headId} className="m-0 text-md font-semibold text-text-dim">Or study your own way</h2>
      <div role="radiogroup" aria-labelledby={headId} className="grid grid-cols-1 gap-2 @xs/tools:grid-cols-2">
        {tools.map((tool, i) => (
          <ToolCard key={tool.id} tool={tool} status={status[tool.id]} checked={tool.id === picked?.id}
            onPick={() => pick(tool.id)} onKeyDown={onKeyDown(i)} cardRef={el => { cards.current[i] = el; }} />
        ))}
      </div>
      {picked && <ToolBar key={picked.id} tool={picked} ctx={ctx} page={pages[picked.id]} />}
    </section>
  );
}
