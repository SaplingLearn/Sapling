"use client";
// The artifacts pane (`tutor_chat`): it docks beside the conversation with a
// straight edge and pushes it over, or goes full screen. It lists what the
// session and the course already hold (each kind only when there is one) and
// opens one in place. "Make something" (MakeSomething.tsx) adds to what exists.
// A made lesson artifact and a saved reply can be deleted from here.
import React, { useState } from "react";
import { cn } from "@/lib/cn";
import { rateFlashcard } from "@/lib/api";
import { EmptyState } from "@/components/ui";
import { Icon } from "../../../Icon";
import { Glyph } from "./Block";
import { KIND, artifactMeta, artifactPreview, sortArtifacts, type Artifact } from "./model";
import { ArtifactView, type ArtifactLinks } from "./ArtifactView";
import { MakeSomething } from "./MakeSomething";

export const PANE_COPY = {
  heading: "Artifacts",
  empty: "Nothing here yet",
  emptyBody: "The plan, flashcards, notes and study guides for this course show up here. Make one below.",
  delete: "Delete",
  confirmDelete: "Delete it?",
  deleteFailed: "Couldn't delete that. Try again.",
};

/** A made lesson artifact or a saved reply: the student's own, so theirs to delete. */
export const deletable = (a: Artifact) => a.kind === "saved" || ("storedId" in a && !!a.storedId);

/** Delete in two clicks: the first asks, the second deletes. */
function DeleteButton({ onDelete }: { onDelete: () => Promise<void> }) {
  const [asking, setAsking] = useState(false);
  const [state, setState] = useState<"idle" | "busy" | "failed">("idle");
  return (
    <>
      <span role="status" className="sr-only">{state === "failed" ? PANE_COPY.deleteFailed : ""}</span>
      <button type="button" data-testid="artifact-pane-delete" aria-disabled={state === "busy"}
        className={cn("h-[30px] rounded-sm px-2 text-md font-medium hover:bg-bg-soft", asking ? "text-err" : "text-text-dim hover:text-text")}
        onClick={() => {
          if (state === "busy") return;
          if (!asking) { setAsking(true); return; }
          setState("busy");
          onDelete().catch(() => { setState("failed"); setAsking(false); });
        }}>
        {asking ? PANE_COPY.confirmDelete : PANE_COPY.delete}
      </button>
    </>
  );
}

export function ArtifactTile({ a, onOpen }: { a: Artifact; onOpen: () => void }) {
  return (
    <button type="button" onClick={onOpen} data-testid={`artifact-row-${a.id}`}
      className="flex flex-col gap-1 rounded-lg border border-border bg-bg-panel p-2 pb-3 text-left font-sans transition-colors hover:border-accent">
      <span className="line-clamp-4 h-[88px] overflow-hidden rounded-md border border-border bg-bg-subtle px-3 py-2.5 text-xs leading-[1.45] text-text-dim">{artifactPreview(a)}</span>
      <span className="px-1 text-base font-semibold">{a.title}</span>
      <span className="px-1 text-sm text-text-muted">{KIND[a.kind].label} · {artifactMeta(a)}</span>
    </button>
  );
}

export function ArtifactPane({ artifacts, label, openId, setOpenId, wide, setWide, canDock = true, onClose, closeTestId = "artifact-pane-close", userId, courseId, sessionId = null, topics, links, map, word, onConcept, onStartMaterial, onMade, onDelete, failed = [] }: {
  artifacts: Artifact[];
  /** Over the list: "This session", or the course's code. */
  label: string;
  openId: string | null;
  setOpenId: (id: string | null) => void;
  wide: boolean;
  setWide: (wide: boolean) => void;
  /** False where there is nothing to dock beside (the course page): always full screen. */
  canDock?: boolean;
  onClose: () => void;
  /** The session's pane closes as the panel's Hide (`tutor-panel-hide`), so focus hands back the same way. */
  closeTestId?: string;
  userId: string;
  courseId: string | null;
  /** The session a made artifact is made from, when there is one. */
  sessionId?: string | null;
  topics: string[];
  links: ArtifactLinks;
  map?: React.ReactNode;
  word: (score: number | null) => string;
  onConcept?: (id: string) => void;
  onStartMaterial?: (title: string) => void;
  /** Something was made: re-read, and open `openId` when given. */
  onMade: (note: string, openId?: string) => void;
  /** Delete a made lesson artifact or a saved reply (`deletable`). */
  onDelete?: (a: Artifact) => Promise<void>;
  failed?: string[];
}) {
  const list = sortArtifacts(artifacts);
  const open = list.find((a) => a.id === openId) ?? null;
  const title = open ? open.title : PANE_COPY.heading;
  return (
    <aside aria-label={PANE_COPY.heading} data-testid="artifact-pane" data-wide={wide ? "true" : "false"}
      className={cn("flex min-h-0 flex-col border-border bg-bg-subtle", wide ? "h-full w-full flex-1" : "w-[440px] flex-none border-l" /* ARTIFACT_PANE_W */)}>
      <div className={cn("flex min-h-[119px] flex-none items-start gap-1.5 border-b border-border pt-[22px] pb-4", wide ? "px-[max(32px,calc((100%-820px)/2))]" : "px-[18px]")}>
        <div className="min-w-0 flex-1">
          {open ? (
            <button type="button" className="inline-flex items-center gap-1 text-md text-text-muted hover:text-text" onClick={() => setOpenId(null)} data-testid="artifact-pane-back">
              <Glyph d="m15 6-6 6 6 6" size={12} /> All artifacts
            </button>
          ) : <span className="label-micro">{label}</span>}
          <h2 className="mt-1.5 font-display text-[19px] leading-tight font-medium">{title}</h2>
          {open && <span className="mt-0.5 block text-md text-text-muted">{KIND[open.kind].line}</span>}
        </div>
        {open && onDelete && deletable(open) && (
          <DeleteButton key={open.id} onDelete={() => onDelete(open).then(() => setOpenId(null))} />
        )}
        {open && canDock && (
          <button type="button" className="grid size-[30px] place-items-center rounded-sm text-text-dim hover:bg-bg-soft hover:text-text" onClick={() => setWide(!wide)}
            aria-label={wide ? "Exit full screen" : "Full screen"} title={wide ? "Exit full screen" : "Full screen"} data-testid="artifact-pane-wide">
            <Glyph d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" size={14} />
          </button>
        )}
        <button type="button" className="grid size-[30px] place-items-center rounded-sm text-text-dim hover:bg-bg-soft hover:text-text" onClick={onClose}
          aria-label="Close artifacts" title="Close" data-testid={closeTestId}>
          <Icon name="x" size={16} />
        </button>
      </div>
      <div className={cn("min-h-0 flex-1 overflow-y-auto pt-2.5 pb-6", wide ? "px-[max(32px,calc((100%-820px)/2))]" : "px-[18px]")}>
        <div className="flex flex-col gap-3.5">
          {open ? (
            <ArtifactView a={open} links={links} map={map} word={word} onConcept={onConcept} onStartMaterial={onStartMaterial}
              onRate={(id, n) => rateFlashcard(userId, id, n)} />
          ) : (
            <>
              <MakeSomething userId={userId} courseId={courseId} sessionId={sessionId} topics={topics} links={links} onMade={onMade} />
              {list.length > 0 ? (
                <div className={cn("grid gap-2.5", wide ? "grid-cols-3" : "grid-cols-2")} data-testid="artifact-list">
                  {list.map((a) => <ArtifactTile key={a.id} a={a} onOpen={() => setOpenId(a.id)} />)}
                </div>
              ) : <EmptyState title={PANE_COPY.empty} body={PANE_COPY.emptyBody} />}
              {failed.length > 0 && <span role="status" className="text-md text-text-muted">Couldn&apos;t load your {failed.join(", ")}.</span>}
            </>
          )}
        </div>
      </div>
    </aside>
  );
}
