"use client";
/**
 * The Library as a workspace (flag `library_workspace`): a row of tabs over
 * the page of the one in front, or of two side by side. It lives in the Library's layout, so moving
 * between tabs never loads a page.
 */
import React from "react";
import dynamic from "next/dynamic";

import { FullHeightScreen } from "../FullHeightScreen";
import { Library } from "../library/Library";
import { NotesLoading } from "../notes/NotesLoading";
import { OriginalSkeleton } from "../original/states";
import { Button } from "../ui/Button";
import Dialog from "../Dialog";

import { Pane, paneId } from "./Pane";
import { SplitDivider } from "./SplitDivider";
import { TabRow } from "./TabRow";
import { useWorkspace } from "./useWorkspace";
import { useWorkspaceKeys } from "./useWorkspaceKeys";
import { ActionsContext, NotesStateContext } from "./WorkspaceContext";
import { pairOf, sideOf, type Tab } from "./workspaceModel";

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
    w, actions, row, phone, canSplit, beside, unsaved, notes, takeFocus, writes, panes, describe,
  } = useWorkspace(userId);
  const pageRef = React.useRef<HTMLDivElement>(null);
  const share = pairOf(w, w.active)?.share ?? 0.5;

  React.useEffect(() => {
    const timer = setTimeout(() => { void loadNotes(); void loadOriginal(); }, WARM_MS);
    return () => clearTimeout(timer);
  }, []);

  useWorkspaceKeys({
    goAt: index => {
      const tab = w.tabs[index];
      if (tab) row.go(tab.id);
    },
    newTab: row.newTab,
    closeFront: () => row.close([w.active]),
  });

  return (
    <ActionsContext.Provider value={actions}>
      <NotesStateContext.Provider value={notes}>
        <FullHeightScreen>
          {!phone && (
            <TabRow
              w={w} describe={describe} onGo={row.go} onClose={row.close} onMove={row.move}
              onReopen={row.reopen} onNew={row.newTab}
              pageRef={pageRef} canSplit={canSplit} onPutBeside={row.putBeside} onSeparate={row.separate}
            />
          )}
          <div ref={pageRef} className="relative flex-1 min-h-0">
            {panes.map(tab => (
              <Pane
                key={tab.id} id={tab.id} label={describe(tab).name ?? "Document"} active={tab.id === w.active}
                side={beside && (tab.id === w.active || tab.id === beside.id) ? sideOf(w, tab.id) : null}
                share={share} onFront={row.front} takeFocus={takeFocus}
              >
                <Page tab={tab} create={writes.has(tab.id)} />
              </Pane>
            ))}
            {beside && (
              <SplitDivider
                share={share} onResize={row.resize} controls={`${paneId(w.active)} ${paneId(beside.id)}`}
              />
            )}
          </div>
        </FullHeightScreen>
        {unsaved.length > 0 && (
          <UnsavedDialog count={unsaved.length} onStay={row.keepOpen} onClose={() => row.closeAnyway(unsaved)} />
        )}
      </NotesStateContext.Provider>
    </ActionsContext.Provider>
  );
}
