"use client";
/**
 * The Library as a workspace (flag `library_workspace`): one window, or up
 * to four in two columns, each a row of tabs over the page of one of them. It
 * lives in the Library's layout, so moving between tabs never loads a page.
 */
import React from "react";
import dynamic from "next/dynamic";

import { Clov } from "../clov/Clov";
import { ClovDesk } from "../clov/clovDesk";
import type { ClovTab } from "../clov/useClovSources";
import { FullHeightScreen } from "../FullHeightScreen";
import { Library } from "../library/Library";
import { NotesLoading } from "../notes/NotesLoading";
import { DocumentSkeleton } from "../library/document/DocumentSkeleton";
import { Button } from "../ui/Button";
import Dialog from "../Dialog";

import { DropPreview } from "./DropPreview";
import { columns, inColumn, nameOf, placeOf, WHOLE } from "./layout";
import { Pane, paneId } from "./Pane";
import { SplitDivider } from "./SplitDivider";
import { TabRow } from "./TabRow";
import { useTabDrag } from "./useTabDrag";
import { useWorkspace } from "./useWorkspace";
import { useWorkspaceKeys } from "./useWorkspaceKeys";
import { ActionsContext, NotesStateContext } from "./WorkspaceContext";
import { onPage, windowOf, type Edge, type Tab, type Window } from "./workspaceModel";

const loadNotes = () => import("../notes/Notes").then(m => m.Notes);
const loadOriginal = () => import("../library/document/DocumentScreen").then(m => m.DocumentScreen);
const Notes = dynamic(loadNotes, { ssr: false, loading: () => <NotesLoading /> });
const Original = dynamic(loadOriginal, { ssr: false, loading: () => <DocumentSkeleton /> });

const EDGES: Edge[] = ["left", "right", "top", "bottom"];

/** How long the Library has to itself before the other pages' code is fetched. */
const WARM_MS = 1500;

/** Drawn again only for its own document, never for a change in the row. */
const Page = React.memo(function Page({ tab, start }: { tab: Tab; start: boolean }) {
  if (tab.view === "library") return <Library />;
  return tab.view === "notes"
    ? <Notes documentId={tab.docId} create={start} />
    : <Original docId={tab.docId} again={start} />;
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
    w, actions, row, phone, canSplit, many, unsaved, notes, takeFocus, starts, panes, describe,
  } = useWorkspace(userId);
  const rootRef = React.useRef<HTMLDivElement>(null);
  /** The rows. Without the room for windows, all the tabs are in one. */
  const rows: Pick<Window, "id" | "tabs" | "active">[] = many ? w.windows : [{ id: 0, tabs: w.tabs, active: w.active }];
  const nameAt = (at: number) => (many ? nameOf(w, at) : "");
  const placeAt = (at: number) => (many ? placeOf(w, at) : WHOLE);
  const two = many && columns(w) > 1;
  /** The row's own number for a window, as `move` wants it. */
  const into = (window: number) => (many ? window : undefined);
  const drag = useTabDrag(rootRef, {
    onMove: (id, to, window) => row.move(id, to, into(window)), onSplit: row.split, canSplit,
  });
  const pagesOf = (windows: Window[]) => windows.map(win => paneId(win.active)).join(" ");

  React.useEffect(() => {
    const timer = setTimeout(() => { void loadNotes(); void loadOriginal(); }, WARM_MS);
    return () => clearTimeout(timer);
  }, []);

  useWorkspaceKeys({
    goAt: index => {
      const tab = rows[many ? w.front : 0].tabs[index];
      if (tab) row.go(tab.id);
    },
    newTab: () => row.newTab(),
    closeFront: () => row.close([w.active]),
  });

  /** For Clov: every open document, and the pages in sight, the one in front first. */
  const documents = w.tabs.flatMap((tab): ClovTab[] => (
    tab.view === "library" ? [] : [{ id: tab.id, docId: tab.docId, view: tab.view, name: describe(tab).name ?? "Document" }]
  ));
  const inSight = [w.active, ...(many ? w.windows.map(win => win.active) : [])];

  return (
    <ActionsContext.Provider value={actions}>
      <ClovDesk>
      <NotesStateContext.Provider value={notes}>
        <FullHeightScreen>
          <div ref={rootRef} className="relative flex-1 min-h-0">
            {!phone && rows.map((win, at) => (
              <TabRow
                key={win.id} at={at} name={nameAt(at)} place={placeAt(at)} inFront={!many || at === w.front}
                tabs={win.tabs} active={win.active} describe={describe} drag={drag.rowOf(at)}
                windows={{
                  edges: canSplit ? EDGES.filter(edge => canSplit(win.active, edge, at)) : [], onSplit: row.split,
                  others: rows.map((_, i) => ({ at: i, name: nameAt(i) })).filter(other => other.at !== at),
                  onTo: (id, to) => row.move(id, Infinity, to), onMerge: row.merge,
                }}
                onGo={row.go} onClose={row.close} onMove={(id, to) => row.move(id, to, into(at))}
                onReopen={w.closed.length ? row.reopen : null} onNew={() => row.newTab(into(at))}
              />
            ))}
            {panes.map(tab => (
              <Pane
                key={tab.id} id={tab.id} label={describe(tab).name ?? "Document"} under={!phone} half={two}
                active={tab.id === w.active} shown={many ? onPage(w, tab.id) : tab.id === w.active}
                place={placeAt(windowOf(w, tab.id))} onFront={row.front} takeFocus={takeFocus}
              >
                <Page tab={tab} start={starts.has(tab.id)} />
              </Pane>
            ))}
            {two && (
              <SplitDivider
                axis="x" share={w.share} onResize={row.resize} label="Resize the left and right windows"
                controls={pagesOf(w.windows)}
              />
            )}
            {many && [0, 1].filter(col => inColumn(w, col).length > 1).map(col => {
              const { left, right } = placeOf(w, w.windows.findIndex(win => win.col === col));
              return (
                <SplitDivider
                  key={col} axis="y" share={w.rows[col]} onResize={share => row.resizeRows(col, share)} within={{ left, right }}
                  label={`Resize the top and bottom windows${two ? (col ? " on the right" : " on the left") : ""}`}
                  controls={pagesOf(inColumn(w, col))}
                />
              );
            })}
            <Clov tabs={documents} screen={[...new Set(inSight)]} />
            {drag.lift && <DropPreview lift={drag.lift} w={w} describe={describe} />}
          </div>
        </FullHeightScreen>
        {unsaved.length > 0 && (
          <UnsavedDialog count={unsaved.length} onStay={row.keepOpen} onClose={() => row.closeAnyway(unsaved)} />
        )}
      </NotesStateContext.Provider>
      </ClovDesk>
    </ActionsContext.Provider>
  );
}
