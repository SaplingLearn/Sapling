"use client";
/**
 * The Library as a workspace (flag `library_workspace`): one window, or two side
 * by side, each a row of tabs over the page of one of them. It lives in the
 * Library's layout, so moving between tabs never loads a page.
 */
import React from "react";
import dynamic from "next/dynamic";

import { FullHeightScreen } from "../FullHeightScreen";
import { Library } from "../library/Library";
import { NotesLoading } from "../notes/NotesLoading";
import { OriginalSkeleton } from "../original/states";
import { Button } from "../ui/Button";
import Dialog from "../Dialog";
import { cn } from "@/lib/cn";

import { DropPreview } from "./DropPreview";
import { Pane, paneId } from "./Pane";
import { SplitDivider } from "./SplitDivider";
import { TabRow } from "./TabRow";
import { useTabDrag } from "./useTabDrag";
import { useWorkspace } from "./useWorkspace";
import { useWorkspaceKeys } from "./useWorkspaceKeys";
import { ActionsContext, NotesStateContext } from "./WorkspaceContext";
import { onPage, windowOf, type Side, type Tab } from "./workspaceModel";

const loadNotes = () => import("../notes/Notes").then(m => m.Notes);
const loadOriginal = () => import("../original/OriginalView").then(m => m.OriginalView);
const Notes = dynamic(loadNotes, { ssr: false, loading: () => <NotesLoading /> });
const OriginalView = dynamic(loadOriginal, { ssr: false, loading: () => <OriginalSkeleton /> });

/** How long the Library has to itself before the other pages' code is fetched. */
const WARM_MS = 1500;

/** Drawn again only for its own document, never for a change in the row. */
const Page = React.memo(function Page({ tab, create }: { tab: Tab; create: boolean }) {
  if (tab.view === "library") return <Library />;
  return tab.view === "notes"
    ? <Notes documentId={tab.docId} create={create} />
    : <OriginalView documentId={tab.docId} />;
});

function UnsavedDialog({ count, onStay, onClose }: { count: number; onStay: () => void; onClose: () => void }) {
  const stay = React.useRef<HTMLButtonElement>(null);
  return (
    <Dialog
      open
      onClose={onStay}
      size="sm"
      initialFocusRef={stay}
      title={count === 1 ? "These notes are not saved" : `${count} notes are not saved`}
    >
      <p className="mt-0 mb-5 text-base text-ink-600">
        Your last changes could not be saved. If you close now, they are lost.
      </p>
      <div className="flex justify-end gap-2">
        <Button variant="ghost" data-testid="workspace-close-anyway" onClick={onClose}>Close Without Saving</Button>
        <Button ref={stay} data-testid="workspace-keep-open" onClick={onStay}>Keep Open</Button>
      </div>
    </Dialog>
  );
}

export function Workspace({ userId }: { userId: string }) {
  const {
    w, actions, row, phone, canSplit, two, unsaved, notes, takeFocus, writes, panes, describe,
  } = useWorkspace(userId);
  const rootRef = React.useRef<HTMLDivElement>(null);
  /** The rows. Without the width for two windows, all the tabs are in one. */
  const rows = two ? w.windows : [{ tabs: w.tabs, active: w.active }];
  const sideAt = (window: number): Side | null => (two ? (window ? "right" : "left") : null);
  /** The row's own number for a window, as `move` wants it. */
  const into = (window: number) => (two ? window : undefined);
  const onSplit = canSplit ? row.split : null;
  const drag = useTabDrag(rootRef, { onMove: (id, to, window) => row.move(id, to, into(window)), onSplit });

  React.useEffect(() => {
    const timer = setTimeout(() => { void loadNotes(); void loadOriginal(); }, WARM_MS);
    return () => clearTimeout(timer);
  }, []);

  useWorkspaceKeys({
    goAt: index => {
      const tab = rows[two ? w.front : 0].tabs[index];
      if (tab) row.go(tab.id);
    },
    newTab: () => row.newTab(),
    closeFront: () => row.close([w.active]),
  });

  return (
    <ActionsContext.Provider value={actions}>
      <NotesStateContext.Provider value={notes}>
        <FullHeightScreen>
          <div ref={rootRef} className={cn("relative flex-1 min-h-0", two && "bg-sidenav-bg")}>
            {!phone && rows.map((win, at) => (
              <TabRow
                key={at} at={at} side={sideAt(at)} share={w.share} inFront={!two || at === w.front}
                tabs={win.tabs} active={win.active} describe={describe} drag={drag.rowOf(at)}
                windows={{ two, onSplit, onToOther: row.toOther, onMerge: row.merge }}
                onGo={row.go} onClose={row.close} onMove={(id, to) => row.move(id, to, into(at))}
                onReopen={w.closed.length ? row.reopen : null} onNew={() => row.newTab(into(at))}
              />
            ))}
            {panes.map(tab => (
              <Pane
                key={tab.id} id={tab.id} label={describe(tab).name ?? "Document"} under={!phone}
                active={tab.id === w.active} shown={two ? onPage(w, tab.id) : tab.id === w.active}
                side={sideAt(windowOf(w, tab.id))} share={w.share} onFront={row.front} takeFocus={takeFocus}
              >
                <Page tab={tab} create={writes.has(tab.id)} />
              </Pane>
            ))}
            {two && (
              <SplitDivider
                share={w.share} onResize={row.resize} controls={w.windows.map(win => paneId(win.active)).join(" ")}
              />
            )}
            {drag.lift && <DropPreview lift={drag.lift} w={w} describe={describe} />}
          </div>
        </FullHeightScreen>
        {unsaved.length > 0 && (
          <UnsavedDialog count={unsaved.length} onStay={row.keepOpen} onClose={() => row.closeAnyway(unsaved)} />
        )}
      </NotesStateContext.Provider>
    </ActionsContext.Provider>
  );
}
