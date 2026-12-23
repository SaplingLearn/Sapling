"use client";
// The artifacts pane (Chat.dc.html `.x-panel`): it docks beside the
// conversation with a straight edge and pushes it over, or goes full screen.
// The list is a gallery of what the session and the course hold, as many
// columns as the pane's width fits (its tiles keep their size: a wider pane
// adds a column); an artifact opens in place, with Copy where there is text
// to take, Delete on what the Tutor stored (a lesson, or its reference to a
// deck, practice set or guide: the course's shelf holds sixty), and in a
// session the "Ask Clov" footer. Artifacts are made by asking in the chat.
import React, { useState } from "react";
import { cn } from "@/lib/cn";
import { TUTOR_NAME } from "@/lib/tutorName";
import { useFlag } from "@/context/FlagsContext";
import { useToast } from "@/components/ToastProvider";
import { humanizeError } from "@/lib/errorMessage";
import { useConfirm } from "@/lib/useConfirm";
import { Button, EmptyState } from "@/components/ui";
import { Icon } from "@/components/Icon";
import { isSessionArtifact, KIND, sortArtifacts, storedIdOf, type Artifact, type ArtifactKind } from "./model";
import { ArtifactView, type ArtifactLinks } from "./ArtifactView";
import { ArtifactTile } from "./ArtifactTile";
import { LESSON_COPY } from "./lessonCopy";
import { PANEL_W as PANE_W } from "../../tutor/panelWidth";
import { SECTION_LABEL } from "../../tutor/sectionLabel";
import { PaneSwap } from "./PaneSwap";
import { useStudyNavShown } from "../../../useRetentionNav";
import type { PlanContext } from "./PlanView";

/** The pane's element id: the resize handle's aria-controls. */
export const PANE_ID = "tutor-artifact-pane";

export { ArtifactTile };

export const PANE_COPY = {
  heading: "Artifacts",
  empty: "Nothing here yet",
  back: "All artifacts",
  session: "This session",
  course: "From your course",
  copy: "Copy",
  copied: "Copied",
  ask: `Ask ${TUTOR_NAME}`,
};

/** The empty gallery's line: the kinds the pane can hold for this course, each
 *  only while its home is shown (`hide_study`: flashcards and study guides,
 *  which the pane then never reads; `hide_notetaker`: notes). */
export function emptyBodyOf(shown: { study: boolean; notetaker: boolean }): string {
  const kinds = ["The plan", shown.study && "flashcards", shown.notetaker && "notes", shown.study && "study guides"]
    .filter((k): k is string => !!k);
  const last = kinds[kinds.length - 1];
  const list = kinds.length > 1 ? `${kinds.slice(0, -1).join(", ")} and ${last}` : last;
  return `${list} for this course ${kinds.length > 1 ? "show" : "shows"} up here.`;
}

/** What the footer offers to ask about an open artifact, per kind (Chat.dc.html). */
const ASK: Partial<Record<ArtifactKind, string[]>> = {
  notes: ["Turn these notes into flashcards"],
  flashcards: ["Give me a practice set"],
  practice: ["Make flashcards"],
  example: ["Give me practice problems"],
  trace: ["Give me practice problems"],
  diagram: ["Make flashcards"],
  sheet: ["Make flashcards"],
  mistakes: ["Practice these", "Make a cheat sheet"],
  summary: ["Make flashcards from today", "Give me a practice set"],
};

/** The text Copy takes, for the kinds that have some. */
export function copyText(a: Artifact): string | null {
  switch (a.kind) {
    case "notes": return [a.title, a.summary, a.body].filter(Boolean).join("\n\n");
    case "example": return [a.problem, ...a.steps.map((s, i) => `${i + 1}. ${s.title}\n${s.math}\n${s.why}`)].join("\n\n");
    case "summary": return a.rows.map((r) => r.name).join("\n");
    case "sheet": return [a.title, ...a.takeaways.map((t, i) => `${i + 1}. ${t}`), ...a.traps.map((t) => `Watch out: ${t.title}. ${t.fix}`)].join("\n");
    default: return null;
  }
}

const ICON_BTN = "grid size-7.5 flex-none place-items-center rounded-sm text-text-dim hover:bg-bg-soft hover:text-text";
/** Delete, armed: the same button, saying what the second press does. */
const ARMED_BTN = "inline-flex h-7.5 flex-none items-center gap-1 rounded-sm px-2 text-sm font-medium text-err hover:bg-bg-soft";

/** What Delete says for an artifact. A lesson or a chat's practice set is
 *  deleted; a deck or a study guide is Study's, so only the Tutor's reference
 *  goes (`kept`: where it still is). */
export function deleteCopyOf(a: Artifact): { label: string; confirm: string; kept: string | null; failed: string } {
  const where = a.kind === "flashcards" ? "The deck is still in Flashcards." : a.kind === "guide" ? "The guide is still in Study guides." : null;
  return where
    ? { label: "Remove from the Tutor", confirm: "Confirm remove", kept: `Removed from the Tutor. ${where}`, failed: "Couldn't remove that. Try again." }
    : { label: "Delete", confirm: "Confirm delete", kept: null, failed: "Couldn't delete that. Try again." };
}

/** Delete in the head of an open artifact: the first press arms it, the
 *  second deletes (the app's `useConfirm`). The pane goes back to the list at
 *  once; a failure puts the artifact back (the hook's) and says so. */
function DeleteButton({ a, storedId, onDelete, onDone }: {
  a: Artifact; storedId: string; onDelete: (storedId: string) => Promise<void>; onDone: () => void;
}) {
  const toast = useToast();
  const copy = deleteCopyOf(a);
  const del = useConfirm(() => {
    onDone();
    onDelete(storedId).then(
      () => { if (copy.kept) toast.success(copy.kept); },
      (err: unknown) => { toast.error(humanizeError(err, copy.failed)); },
    );
  });
  return (
    <button type="button" className={del.armed ? ARMED_BTN : ICON_BTN} onClick={del.trigger}
      aria-label={del.armed ? copy.confirm : copy.label} title={copy.label} data-testid="artifact-pane-delete" data-armed={del.armed ? "true" : undefined}>
      <Icon name="trash" size={14} />{del.armed && copy.confirm}
    </button>
  );
}

function CopyButton({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <Button size="sm" data-testid="artifact-pane-copy"
      onClick={() => { void navigator.clipboard?.writeText(text).then(() => setDone(true), () => {}); }}>
      {done ? PANE_COPY.copied : PANE_COPY.copy}
    </Button>
  );
}

/** The pane's head: All artifacts (or the list's label, if any), the title,
 *  Copy, full screen, close. An untitled head (Today's plan, whose view is its
 *  own title) keeps only the controls. */
function PaneHead({ pad, label, title, line, copy, copyKey, viewing, canDock, wide, setWide, onBack, onClose, closeTestId, del }: {
  pad: string; label: string | null; title: string; line: string | null; copy: string | null; copyKey: string; viewing: boolean; canDock: boolean;
  wide: boolean; setWide: (wide: boolean) => void; onBack: () => void; onClose: () => void; closeTestId: string;
  /** The open artifact's Delete, when it is a stored row and the page can delete. */
  del: React.ReactNode;
}) {
  return (
      <div className={cn("flex flex-none items-start gap-1.5 border-b border-border pt-4 pb-3.5", pad)}>
        <div className="min-w-0 flex-1">
          {viewing ? (
            <button type="button" className="inline-flex items-center gap-1 font-sans text-md text-text-muted hover:text-text" onClick={onBack} data-testid="artifact-pane-back">
              <Icon name="chev-left" size={12} /> {PANE_COPY.back}
            </button>
          ) : label ? <span className="label-micro">{label}</span> : null}
          {title && <h2 className="h-serif mt-1.5 text-xl leading-[1.2]">{title}</h2>}
          {line && <span className="mt-0.5 block text-sm text-text-muted">{line}</span>}
        </div>
        {copy && <CopyButton key={copyKey} text={copy} />}
        {del}
        {viewing && canDock && (
          <button type="button" className={ICON_BTN} onClick={() => setWide(!wide)}
            aria-label={wide ? "Exit full screen" : "Full screen"} title={wide ? "Exit full screen" : "Full screen"} data-testid="artifact-pane-wide">
            <Icon name="expand" size={14} />
          </button>
        )}
        <button type="button" className={ICON_BTN} onClick={onClose} aria-label="Close artifacts" title="Close" data-testid={closeTestId}>
          <Icon name="close" size={16} />
        </button>
      </div>
  );
}

/** The pane's title, and the kind's line where the title doesn't carry it (a
 *  course file), or that a lesson is not from the course's material. Today's plan has none in the head: its view opens on its own
 *  "Today's plan" (board 2 has one title), so `name` (the scroll region's) is
 *  the only place the pane says it. */
function headOf(open: Artifact | null): { title: string; name: string; line: string | null } {
  if (!open) return { title: PANE_COPY.heading, name: PANE_COPY.heading, line: null };
  const line = open.kind === "material" ? KIND.material.line : "general" in open && open.general ? LESSON_COPY.general : null;
  return { title: open.kind === "plan" ? "" : open.title, name: open.title, line };
}

/** The gallery's grid: as many columns of at least a tile's width as fit
 *  (two at the pane's default width), so widening the pane adds a column
 *  rather than stretching the tiles. */
export const GRID = "grid grid-cols-[repeat(auto-fill,minmax(--spacing(36),1fr))] gap-2.5";

/** The list: the gallery. A session's gallery is two groups, its own (the
 *  plan, the map, what was made in it) and the course's, so "this session"
 *  never labels the student's whole library. */
function PaneList({ list, canDock, sessionId, failed, emptyBody, setOpenId }: {
  list: Artifact[]; canDock: boolean; sessionId: string | null; failed: string[]; emptyBody: string; setOpenId: (id: string | null) => void;
}) {
  const tile = (a: Artifact) => <ArtifactTile key={a.id} a={a} onOpen={() => setOpenId(a.id)} />;
  const mine = canDock ? list.filter((a) => isSessionArtifact(a, sessionId)) : [];
  const rest = canDock ? list.filter((a) => !isSessionArtifact(a, sessionId)) : list;
  const group = (id: "session" | "course", items: Artifact[]) => items.length > 0 && (
    <section aria-labelledby={`artifact-group-${id}`} className="flex flex-col gap-2" data-testid={`artifact-group-${id}`}>
      <h3 id={`artifact-group-${id}`} className={SECTION_LABEL}>{PANE_COPY[id]}</h3>
      <div className={GRID}>{items.map(tile)}</div>
    </section>
  );
  return (
    <>
      {list.length === 0 ? <EmptyState title={PANE_COPY.empty} body={emptyBody} /> : canDock ? (
        <div className="flex flex-col gap-4" data-testid="artifact-list">{group("session", mine)}{group("course", rest)}</div>
      ) : (
        <div className={GRID} data-testid="artifact-list">{rest.map(tile)}</div>
      )}
      {failed.length > 0 && <span role="status" className="text-md text-text-muted">Couldn&apos;t load your {failed.join(", ")}.</span>}
    </>
  );
}

/** "Ask Clov": what the open artifact suggests asking next, sent as the student's message. */
function AskFooter({ pad, asks, onAsk }: { pad: string; asks: string[]; onAsk: (text: string) => void }) {
  return (
    <div className={cn("flex flex-none flex-wrap items-center gap-2 border-t border-border bg-bg-panel pt-3 pb-5", pad)} data-testid="artifact-pane-ask">
      <span className="text-md font-semibold whitespace-nowrap text-text-dim">{PANE_COPY.ask}</span>
      {asks.map((t, k) => <Button key={t} size="sm" onClick={() => onAsk(t)} data-testid={`artifact-ask-${k}`}>{t}</Button>)}
    </div>
  );
}

/** The pane's frame: its own window beside the page (detached, framed like the
 *  page panel on the nav's colour), or a card inside the page; full screen
 *  either way when `wide`. */
/** The open artifact's Delete, when it is a stored row and this pane may delete. */
function deleteOf(open: Artifact | null, onDelete: ((storedId: string) => Promise<void>) | undefined, onDone: () => void): React.ReactNode {
  const storedId = open && onDelete ? storedIdOf(open) : null;
  if (!open || !onDelete || !storedId) return null;
  return <DeleteButton key={open.id} a={open} storedId={storedId} onDelete={onDelete} onDone={onDone} />;
}

function paneFrame(detached: boolean, wide: boolean): string {
  if (detached) return cn("flex min-h-0 flex-col my-2 mr-2 overflow-hidden rounded-md bg-bg", wide ? "min-w-0 flex-1" : "flex-none");
  return cn("flex min-h-0 flex-col bg-bg-subtle", wide ? "h-full w-full flex-1" : "my-2 mr-2 flex-none overflow-hidden rounded-[--spacing(3.5)] border border-border shadow-sm");
}

export function ArtifactPane({ artifacts, label = null, openId, setOpenId, wide, setWide, canDock = true, onClose, closeTestId = "artifact-pane-close", sessionId = null, links, map, word, onStartMaterial, onAsk, sessionPlan, failed = [], width = PANE_W, detached = false, onDelete }: {
  artifacts: Artifact[];
  /** Over the list: the course's code on the course page and the home (a
   *  session's pane has none: its top bar already says "‹ CS 112"). */
  label?: string | null;
  openId: string | null;
  setOpenId: (id: string | null) => void;
  wide: boolean;
  setWide: (wide: boolean) => void;
  /** False where there is nothing to dock beside (the course page): always full screen, one ungrouped gallery. */
  canDock?: boolean;
  onClose: () => void;
  /** The session's pane closes as the panel's Hide (`tutor-panel-hide`), so focus hands back the same way. */
  closeTestId?: string;
  /** The session on screen: the gallery's "This session" group. */
  sessionId?: string | null;
  links: ArtifactLinks;
  map?: React.ReactNode;
  word: (score: number | null) => string;
  onStartMaterial?: (title: string) => void;
  /** A session's "Ask Clov": send this as the student's message. */
  onAsk?: (text: string) => void;
  /** The plan the session belongs to (`useSessionPlan`): Today's plan's goal strip. */
  sessionPlan?: PlanContext | null;
  failed?: string[];
  /** Docked: its width in px, the student's (PanelResizer); the session's default otherwise. */
  width?: number;
  /** Its own window beside the page (ShellAside), on the nav's colour: framed like the page panel. */
  detached?: boolean;
  /** Delete a stored row (`useCourseArtifacts().remove`): an open lesson or
   *  reference offers Delete in the head. Absent: nothing is deletable here. */
  onDelete?: (storedId: string) => Promise<void>;
}) {
  const emptyBody = emptyBodyOf({ study: useStudyNavShown(), notetaker: useFlag("hide_notetaker") !== "on" });
  const list = sortArtifacts(artifacts);
  const open = list.find((a) => a.id === openId) ?? null;
  const viewing = !!open;
  const { title, name, line } = headOf(open);
  const copy = open ? copyText(open) : null;
  const asks = open && onAsk ? ASK[open.kind] ?? [] : [];
  const del = deleteOf(open, onDelete, () => setOpenId(null));
  const pad = wide ? "px-[max(var(--tutor-gutter,var(--sp-16)),calc((100%-var(--spacing)*205)/2))]" : "px-6";
  return (
    <aside id={PANE_ID} aria-label={PANE_COPY.heading} data-testid="artifact-pane" data-wide={wide ? "true" : "false"}
      style={wide ? undefined : { width }}
      // Docked, the pane is its own panel beside the conversation (owner,
      // 2026-12-01): a card with its own edge, across the resize gap.
      className={paneFrame(detached, wide)}>
      <PaneHead pad={pad} label={label} title={title} line={line} copy={copy} copyKey={open?.id ?? ""} viewing={viewing} canDock={canDock}
        wide={wide} setWide={setWide} onBack={() => setOpenId(null)} onClose={onClose} closeTestId={closeTestId} del={del} />
      {/* A scrolling region a keyboard can reach and a screen reader can name (WCAG 2.1.1; axe scrollable-region-focusable). */}
      <div tabIndex={0} role="region" aria-label={name || PANE_COPY.heading} data-testid="artifact-pane-body"
        className={cn("min-h-0 flex-1 overflow-y-auto pt-2.5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent", wide ? "pb-6" : "pb-4", pad)}>
        <PaneSwap openId={openId} className="flex flex-col gap-3.5">
          {open ? (
            <ArtifactView a={open} links={links} map={map} word={word} onStartMaterial={onStartMaterial}
              onOpen={setOpenId} sessionPlan={sessionPlan} onAsk={onAsk} />
          ) : (
            <PaneList list={list} canDock={canDock} sessionId={sessionId} failed={failed} emptyBody={emptyBody} setOpenId={setOpenId} />
          )}
        </PaneSwap>
      </div>
      {asks.length > 0 && <AskFooter pad={pad} asks={asks} onAsk={(t) => onAsk?.(t)} />}
    </aside>
  );
}
