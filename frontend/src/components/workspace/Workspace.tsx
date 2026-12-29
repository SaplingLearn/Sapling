"use client";
/**
 * The Library as a workspace (flag `library_workspace`): a row of tabs over
 * the page of the one in front. It lives in the Library's layout, so moving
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

import { Pane } from "./Pane";
import { TabRow } from "./TabRow";
import { TabSearch } from "./TabSearch";
import { useWorkspace } from "./useWorkspace";
import { useWorkspaceKeys } from "./useWorkspaceKeys";
import { ActionsContext, NotesStateContext } from "./WorkspaceContext";
import { LIBRARY, type Tab } from "./workspaceModel";

const loadNotes = () => import("../notes/Notes").then(m => m.Notes);
const loadOriginal = () => import("../original/OriginalView").then(m => m.OriginalView);
const Notes = dynamic(loadNotes, { ssr: false, loading: () => <NotesLoading /> });
const OriginalView = dynamic(loadOriginal, { ssr: false, loading: () => <OriginalSkeleton /> });

/** How long the Library has to itself before the other pages' code is fetched. */
const WARM_MS = 1500;

/** Drawn again only for its own document, never for a change in the row. */
const Page = React.memo(function Page({ tab, create }: { tab: Tab; create: boolean }) {
  return tab.view === "notes"
    ? <Notes documentId={tab.docId} create={create} />
    : <OriginalView documentId={tab.docId} />;
});
const Home = React.memo(Library);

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
  const { w, actions, row, phone, unsaved, notes, takeFocus, documents, writes, panes, describe } = useWorkspace(userId);
  const [searching, setSearching] = React.useState(false);

  React.useEffect(() => {
    const timer = setTimeout(() => { void loadNotes(); void loadOriginal(); }, WARM_MS);
    return () => clearTimeout(timer);
  }, []);

  useWorkspaceKeys({
    goAt: index => {
      const id = index === 0 ? LIBRARY : w.tabs[index - 1]?.id;
      if (id) row.go(id);
    },
    search: () => setSearching(true),
    closeFront: () => { if (w.active !== LIBRARY) row.close([w.active]); },
  });

  // The Library is drawn once it has been in front, and then stays.
  const [homeSeen, setHomeSeen] = React.useState(w.active === LIBRARY);
  if (!homeSeen && w.active === LIBRARY) setHomeSeen(true);

  return (
    <ActionsContext.Provider value={actions}>
      <NotesStateContext.Provider value={notes}>
        <FullHeightScreen>
          {!phone && (
            <TabRow
              w={w} describe={describe} onGo={row.go} onClose={row.close} onMove={row.move}
              onReopen={row.reopen} onSearch={() => setSearching(true)}
            />
          )}
          <div className="relative flex-1 min-h-0">
            {homeSeen && (
              <Pane id={LIBRARY} label="Library" active={w.active === LIBRARY} takeFocus={takeFocus}>
                <Home />
              </Pane>
            )}
            {panes.map(tab => (
              <Pane key={tab.id} id={tab.id} label={describe(tab).name ?? "Document"} active={tab.id === w.active} takeFocus={takeFocus}>
                <Page tab={tab} create={writes.has(tab.id)} />
              </Pane>
            ))}
          </div>
        </FullHeightScreen>
        {searching && (
          <TabSearch
            userId={userId} documents={documents} open={w.tabs}
            onOpen={actions.open} onClose={() => setSearching(false)}
          />
        )}
        {unsaved.length > 0 && (
          <UnsavedDialog count={unsaved.length} onStay={row.keepOpen} onClose={() => row.closeAnyway(unsaved)} />
        )}
      </NotesStateContext.Provider>
    </ActionsContext.Provider>
  );
}
