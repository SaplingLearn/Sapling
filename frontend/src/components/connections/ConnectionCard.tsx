"use client";
import React from "react";
import { Check, ChevronDown } from "lucide-react";
import { Button, StatusDot, type StatusTone } from "@/components/ui";
import { cn } from "@/lib/cn";

/**
 * One card per connected account on /settings/connections (Claude,
 * Gradescope, Google Calendar): a header that is always shown (name, status
 * dot, an optional meta line, a quick action shown only while collapsed,
 * any actions that always show, and Collapse / Expand), then the body. The
 * body is kept in the DOM with `hidden` while collapsed, so the toggle's
 * `aria-controls` always names it.
 *
 * Ids and testids come from `idBase`: `${idBase}-collapse` (the toggle),
 * `${idBase}-card-body` (the body, also its DOM id) and `${idBase}-name`
 * (the heading). The root's testid is `testid`.
 */
export function ConnectionCard({
  idBase,
  testid,
  name,
  headingLevel = 3,
  status,
  meta,
  quickAction,
  actions,
  open,
  onToggleOpen,
  children,
}: {
  idBase: string;
  testid?: string;
  name: string;
  headingLevel?: 3 | 4;
  /** The state as a dot and a word: ok (green), off (gray), attention (red). */
  status: { label: string; tone: StatusTone };
  /** After the chip: when it last synced, since when it is connected. */
  meta?: React.ReactNode;
  /** Shown in the header only while collapsed (Connect, Sync now). */
  quickAction?: React.ReactNode;
  /** Shown in the header always (Disconnect on the connected Claude card). */
  actions?: React.ReactNode;
  open: boolean;
  onToggleOpen: () => void;
  children: React.ReactNode;
}) {
  const Heading = headingLevel === 3 ? "h3" : "h4";
  const bodyId = `${idBase}-card-body`;
  return (
    <section
      aria-labelledby={`${idBase}-name`}
      data-testid={testid}
      className="bg-bg-panel border border-border rounded-md shadow-sm overflow-hidden"
    >
      <div
        className={cn(
          "flex items-center gap-3 flex-wrap py-3.5 pr-6 pl-8 border-b",
          open ? "border-border" : "border-transparent",
        )}
      >
        <Heading id={`${idBase}-name`} className="m-0 text-base font-semibold text-text">
          {name}
        </Heading>
        <StatusDot tone={status.tone} testid={`${idBase}-status`}>
          {status.label}
        </StatusDot>
        {meta && <span className="text-sm text-text-muted">{meta}</span>}
        <span className="flex-1" />
        {!open && quickAction}
        <Button
          variant="ghost"
          size="sm"
          onClick={onToggleOpen}
          aria-expanded={open}
          aria-controls={bodyId}
          data-testid={`${idBase}-collapse`}
          className="inline-flex items-center gap-1.5"
        >
          {open ? "Collapse" : "Expand"}
          <span className="sr-only"> {name}</span>
          <ChevronDown aria-hidden size={14} strokeWidth={2} className={cn("transition-transform", open && "rotate-180")} />
        </Button>
        {actions}
      </div>
      <div id={bodyId} data-testid={bodyId} hidden={!open}>
        {children}
      </div>
    </section>
  );
}

/** The body's usual content: a short blurb, a check-list of what it does, and an optional side panel. */
export function ConnectionDetails({
  blurb,
  items,
  side,
}: {
  blurb: string;
  items: readonly { title: string; body: string }[];
  side?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap gap-7 pt-5.5 px-8 pb-6">
      <div className="grow shrink basis-80 flex flex-col gap-3.5">
        <p className="m-0 text-base text-text-dim max-w-110">{blurb}</p>
        <ul className="list-none m-0 p-0 flex flex-col gap-2.5">
          {items.map((item) => (
            <li key={item.title} className="flex gap-2.5">
              <Check aria-hidden size={16} strokeWidth={2.2} className="shrink-0 mt-0.5 text-positive" />
              <span>
                <span className="block text-md font-semibold text-text">{item.title}</span>
                <span className="block text-sm text-text-muted">{item.body}</span>
              </span>
            </li>
          ))}
        </ul>
      </div>
      {side && <div className="grow shrink basis-65 max-w-85">{side}</div>}
    </div>
  );
}

/** The inset row at the foot of a card: a note on the left, its actions on the right. */
export function ConnectionFooter({ note, children }: { note: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="bg-bg-inset border-t border-border py-3 px-8 flex items-center gap-3 flex-wrap">
      <div className="flex-1 min-w-55 text-sm text-text-muted">{note}</div>
      {children}
    </div>
  );
}

const OPEN_PREFIX = "sapling.connections.open:";
/** The choice for this visit when storage is blocked or full. */
const memory = new Map<string, boolean>();
const listeners = new Set<() => void>();

function readOpen(key: string): boolean {
  try {
    return window.localStorage.getItem(key) !== "0";
  } catch {
    // Storage blocked: this visit's choice.
    return memory.get(key) ?? true;
  }
}

function subscribe(onChange: () => void): () => void {
  listeners.add(onChange);
  window.addEventListener("storage", onChange);
  return () => {
    listeners.delete(onChange);
    window.removeEventListener("storage", onChange);
  };
}

/**
 * Whether a card is expanded, remembered per student and per `card` key in
 * localStorage. Expanded until the student collapses it. The server render
 * and the first client render are expanded, then the stored choice applies
 * (useSyncExternalStore), so hydration never mismatches.
 */
export function useCardOpen(userId: string, card: string): [boolean, (open: boolean) => void] {
  const key = `${OPEN_PREFIX}${userId}:${card}`;
  const open = React.useSyncExternalStore(subscribe, () => readOpen(key), () => true);
  const set = React.useCallback(
    (next: boolean) => {
      try {
        window.localStorage.setItem(key, next ? "1" : "0");
      } catch {
        // Storage blocked: the choice holds for this visit only.
        memory.set(key, next);
      }
      for (const l of [...listeners]) l();
    },
    [key],
  );
  return [open, set];
}
