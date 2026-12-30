"use client";
/**
 * The Library, rebuilt from `designs/Sapling Library v2.dc.html`.
 *
 * Layout is the design's: a header, a filter row, and one scrolling column of
 * folders then documents, inside the repo's own shell and SideNav. The
 * prototype's right-hand preview panel is gone in v2 — a row's "⋯" dialog
 * holds what it used to, including the two controls the old Library kept
 * there (Type, and Scan to Knowledge Graph).
 *
 * This file is wiring. The parts live beside it: `libraryModel` (the filter →
 * sort pipeline), `rowModel` (what one row shows), `scopeText` (the words a
 * scope puts on screen), `useLibraryData` (reads, writes, undo),
 * `useLibraryUi` (selection, menus, drag, rename), `useLibraryScope` (what the
 * open scope resolves to), `useLibraryActions` (the verbs), `useRowProps` and
 * `useLibraryUpload`.
 */
import React from "react";
import { useRouter } from "next/navigation";

import { FullHeightScreen } from "../FullHeightScreen";
import { useToast } from "../ToastProvider";
import { useFlag } from "@/context/FlagsContext";
import { useUser } from "@/context/UserContext";
import type { Document as Doc } from "@/lib/types";

import { DocMenu } from "./DocMenu";
import { BulkBar, BulkBarReveal, UndoToast } from "./LibraryBits";
import { notesHref } from "@/lib/original/notesAction";
import { LibraryBody } from "./LibraryBody";
import { LibraryHeader } from "./LibraryHeader";
import { LibraryScopeBar } from "./LibraryScopeBar";
import { LibrarySkeleton } from "./LibrarySkeleton";
import { courseLabel, dedupeCourses, documentHref, fromFile, openHref, titleOf, viewOf } from "./libraryModel";
import { scopeLabels, scopeOptions } from "./scopeText";
import { UploadWhereModal } from "./UploadWhereModal";
import { useLibraryActions } from "./useLibraryActions";
import { useLibraryData } from "./useLibraryData";
import { useLibraryKeys } from "./useLibraryKeys";
import { useLibraryScope } from "./useLibraryScope";
import { useLibraryUi } from "./useLibraryUi";
import { useLibraryUpload } from "./useLibraryUpload";
import { filesFromDrop } from "@/lib/upload/folderFiles";
import { usePane } from "../workspace/WorkspaceContext";
import { useRowProps } from "./useRowProps";

export function Library() {
  const router = useRouter();
  const toast = useToast();
  const { userId, userReady } = useUser();
  const data = useLibraryData(userId, userReady);
  const ui = useLibraryUi();

  const searchRef = React.useRef<HTMLInputElement>(null);
  const fileRef = React.useRef<HTMLInputElement>(null);
  const sectionRef = React.useRef<HTMLDivElement>(null);

  const courses = React.useMemo(() => dedupeCourses(data.courses), [data.courses]);
  const courseById = React.useMemo(
    () => new Map(courses.map(c => [c.course_id, c])), [courses],
  );

  const scope = useLibraryScope(
    ui, data.documents, data.trash, data.folders, courses, courseById,
  );

  // Opening a document goes to its page, in a tab when there are tabs. A row
  // in the Trash opens nothing: Restore is its only action.
  const workspace = useFlag("library_workspace") === "on";
  const { workspace: tabs, active } = usePane();
  const openDoc = React.useCallback((doc: Doc) => {
    if (scope.isTrash) return;
    if (tabs) tabs.open(doc.id, viewOf(doc)); else router.push(openHref(doc));
  }, [scope.isTrash, router, tabs]);
  /** To its notes. A document without any has them written there. */
  const openNotes = React.useCallback((doc: Doc) => {
    const write = workspace && !doc.has_notes && fromFile(doc);
    if (tabs) tabs.open(doc.id, "notes", { write });
    else router.push(`${notesHref(doc.id)}${write ? "?create=1" : ""}`);
  }, [router, workspace, tabs]);
  const readAgain = React.useCallback((doc: Doc) => {
    if (tabs) tabs.open(doc.id, "original", { again: true }); else router.push(documentHref(doc.id, { again: true }));
  }, [router, tabs]);

  // Checking rows takes over from the single current row: it clears, so it
  // does not come back when the checks are cleared.
  const anyChecked = scope.checkedIds.length > 0;
  const { setSelected, setSelectedFolder } = ui;
  React.useEffect(() => {
    if (!anyChecked) return;
    setSelected(null);
    setSelectedFolder(null);
  }, [anyChecked, setSelected, setSelectedFolder]);

  const act = useLibraryActions({
    data, ui, userId, toast, courseById,
    folders: data.folders,
    scopeCourseId: scope.scopeCourseId,
    openFolder: scope.openFolder,
  });

  const { rowProps, folderProps } = useRowProps({
    ui, act,
    documents: data.documents,
    folders: data.folders,
    courseById,
    checkedIds: scope.checkedIds,
    q: scope.q,
    showCourse: scope.showCourse,
    isTrash: scope.isTrash,
    sectionRef,
    openDoc,
    openNotes,
    workspace,
  });

  const notifySyllabus = React.useCallback(
    () => toast.info("Syllabus processed — new assignments will appear on the calendar."),
    [toast],
  );
  const notifySkipped = React.useCallback((m: string) => toast.info(m), [toast]);
  const upload = useLibraryUpload({
    userId, data, courses, notifySkipped,
    scopeCourseId: scope.scopeCourseId,
    openFolderId: scope.openFolder?.id ?? null,
    goTo: ui.setLoc,
    select: ui.setSelected,
    notifySyllabus,
  });

  useLibraryKeys({
    ids: React.useMemo(() => scope.rows.map(d => d.id), [scope.rows]),
    searchRef,
    setSelected: ui.setSelected,
    enabled: active,
  });

  const labels = scopeLabels({
    loc: ui.loc, query: ui.query, type: ui.type,
    course: scope.scopeCourse, folderName: scope.openFolder?.name,
  });
  const options = React.useMemo(() => scopeOptions({
    documents: data.documents, courses, loc: ui.loc,
    scopeCourseId: scope.scopeCourseId, go: ui.setLoc,
  }), [data.documents, courses, ui.loc, scope.scopeCourseId, ui.setLoc]);

  // The Trash chip's own drag-over state. The row being dragged already named
  // itself in `ui.dragIds`, so the drop only has to act on it.
  const [trashOver, setTrashOver] = React.useState(false);
  const onTrashDragOver = React.useCallback((e: React.DragEvent) => {
    // Files are the page's own drop target (a new upload), never the Trash.
    if (e.dataTransfer.types.includes("Files")) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    setTrashOver(true);
  }, []);
  // No useCallback: the React Compiler memoizes this itself, and could not
  // preserve a hand-written one here (it reads `ui.dragIds.current`, whose
  // identity it cannot follow through the deps array).
  const { trashDocs } = act;
  const onTrashDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setTrashOver(false);
    const ids = ui.dragIds.current;
    if (ids?.length) trashDocs(ids);
  };

  // Not "empty" before the first read settles: the list is still on its way.
  // A signed-out visitor has no read to wait for.
  const ready = !data.loading || (userReady && !userId);
  const empty = ready && scope.rows.length + scope.folderItems.length === 0;
  const menuDoc = ui.docMenu
    ? scope.source.find(d => d.id === ui.docMenu!.docId)
    : undefined;

  return (
    <FullHeightScreen>
      <main
        // Scopes the design's custom scrollbar and its reduced-motion override
        // to this screen; see library-notes.css.
        data-sap-surface=""
        onDragOver={e => { if (e.dataTransfer.types.includes("Files")) e.preventDefault(); }}
        onDrop={e => {
          if (!e.dataTransfer.types.includes("Files")) return;
          e.preventDefault();
          // A dropped folder is opened up into its files (lib/upload/folderFiles).
          void filesFromDrop(e.dataTransfer).then(drop => {
            if (drop.files.length || drop.unreadable || drop.truncated) upload.pickFiles(drop.files, drop);
          });
        }}
        onScroll={() => { if (ui.docMenu) ui.closeAllMenus(); }}
        className="relative flex-1 min-w-0 grid grid-cols-[minmax(0,_1fr)] grid-rows-[auto_auto] [align-content:start] overflow-y-auto overflow-x-hidden pt-0 pr-16 pb-0 pl-14 half:px-6 box-border bg-ink-0 text-ink-800 text-[15px] leading-[1.45] [-webkit-font-smoothing:antialiased]"
      >
        {/* Only until the first documents arrive: a revisit has them cached. */}
        {data.loading && <LibrarySkeleton view={ui.view} />}

        {/**
          * The title, search, scope and view toggle, as one block that
          * SCROLLS with the page and then stays. It is not pinned from the
          * start: the row travels up with the documents, and once it reaches
          * the top it holds there so the search and the buttons stay usable
          * however far down the list you are.
          *
          * The scope bar moved in here from the documents section so the two
          * stick together, and its `border-bottom` is the block's own bottom
          * edge — the divider IS where this section ends.
          *
          * The page keeps the horizontal padding; the 36px top is this
          * block's, so the air above the title comes WITH it when it sticks
          * and the background covers the rows passing underneath.
          */}
        <div className="[grid-column:1] [grid-row:1] sticky top-0 z-25 bg-ink-0 pt-9">
          <LibraryHeader
            query={ui.query}
            onQuery={ui.setQuery}
            searchRef={searchRef}
            fileRef={fileRef}
            onFiles={upload.pickFiles}
            onNewDocument={act.newDocument}
            onNewFolder={act.newFolder}
            sort={ui.sortKey}
            onSort={ui.setSortKey}
            type={ui.type}
            onType={ui.setType}
            typeCounts={scope.typeCounts}
            scopedCount={scope.scoped.length}
            menu={ui.headerMenu}
            onMenu={ui.openHeaderMenu}
            menuClosing={ui.closing}
            canUpload={courses.length > 0}
            canNewDocument={scope.scopeCourseId !== null}
          />
            <LibraryScopeBar
              isTrash={scope.isTrash}
              title={labels.title}
              dotColor={scope.scopeCourse?.color ?? null}
              showDot={scope.kind !== "all" && !scope.isTrash}
              courseMenuOpen={ui.courseMenu}
              onCourseMenu={ui.openCourseMenu}
              menuClosing={ui.closing}
              scopeOptions={options}
              isFolder={scope.kind === "f"}
              folderRenaming={ui.edit?.kind === "folder" && ui.edit.id === scope.openFolder?.id}
              folderDraft={ui.edit ? ui.edit.draft : ""}
              onFolderDraft={ui.setDraft}
              onFolderRenameStart={() => {
                const f = scope.openFolder;
                if (f) ui.startEdit(f.id, "folder", f.name);
              }}
              onFolderRenameCommit={act.commitEdit}
              onFolderRenameCancel={ui.cancelEdit}
              onFolderDelete={act.deleteOpenFolder}
              onTrash={() => ui.setLoc("trash")}
              trashDragOver={trashOver}
              onTrashDragOver={onTrashDragOver}
              onTrashDragLeave={() => setTrashOver(false)}
              onTrashDrop={onTrashDrop}
              trashHasItems={scope.isTrash && data.trash.length > 0}
              emptyConfirm={ui.emptyConfirm}
              onEmptyTrash={() => {
                if (!ui.emptyConfirm) { ui.setEmptyConfirm(true); return; }
                act.purgeDocs(data.trash.map(d => d.id));
              }}
              scoped={scope.searchScoped}
              scopeName={labels.name}
              onSearchAll={() => ui.setLoc("all")}
              courseScanLabel={scope.scopeCourse ? courseLabel(scope.scopeCourse) : null}
              courseScanning={act.courseScanning}
              onCourseScan={() => {
                const id = scope.scopeCourseId;
                if (id) act.runCourseScan(id);
              }}
              view={ui.view}
              onView={ui.setView}
            />
        </div>


        <section
          ref={sectionRef}
          aria-label="Documents"
          className="[grid-column:1] [grid-row:2] relative flex flex-col min-w-0"
        >

          {/* Mounted through its exit: it animates in and out, and the list
              below glides with it (see BulkBarReveal). */}
          <BulkBarReveal open={scope.checkedIds.length > 0}>
            <BulkBar
              count={scope.checkedIds.length}
              isTrash={scope.isTrash}
              menuOpen={ui.bulkMenu}
              menuClosing={ui.closing}
              onMenu={ui.openBulkMenu}
              courses={courses}
              folders={data.folders}
              onMoveCourse={id => {
                ui.closeAllMenus();
                act.moveToCourse(scope.checkedIds, id);
              }}
              onMoveFolder={id => {
                ui.closeAllMenus();
                act.moveToFolder(scope.checkedIds, id);
              }}
              onRestore={() => act.restoreDocs(scope.checkedIds)}
              onDelete={() => {
                if (!scope.isTrash) { act.trashDocs(scope.checkedIds); return; }
                if (!ui.bulkConfirm) { ui.setBulkConfirm(true); return; }
                act.purgeDocs(scope.checkedIds);
              }}
              deleteConfirm={ui.bulkConfirm}
              onClear={() => { ui.closeAllMenus(); ui.clearChecked(); setSelected(null); }}
            />
          </BulkBarReveal>

          <LibraryBody
            view={ui.view}
            columns={scope.columns}
            showCourse={scope.showCourse}
            documents={scope.rows}
            folders={scope.folderItems}
            rowProps={rowProps}
            folderProps={folderProps}
            allChecked={scope.allChecked}
            onToggleAll={() => ui.setChecked(
              scope.allChecked ? {} : Object.fromEntries(scope.rows.map(d => [d.id, true])),
            )}
            loadError={data.loadError}
            hasDocuments={data.documents.length > 0}
            onRetry={data.retry}
            empty={empty}
            emptyTitle={labels.emptyTitle}
            emptyBody={labels.emptyBody}
            hasQuery={ui.query.length > 0}
            scoped={scope.searchScoped}
            onClearSearch={() => ui.setQuery("")}
            onSearchAll={() => ui.setLoc("all")}
          />

          {data.toast && (
            <UndoToast
              message={data.toast.msg}
              onUndo={data.toast.undo ? () => { void data.toast!.undo!(); } : undefined}
            />
          )}

          {ui.docMenu && menuDoc && (
            <DocMenu
              doc={menuDoc}
              position={ui.docMenu.position}
              closing={ui.closing}
              courses={courses}
              folders={data.folders}
              sub={ui.docMenu.sub}
              onSub={ui.setDocMenuSub}
              onClose={ui.closeAllMenus}
              onOpen={() => { ui.closeAllMenus(); openDoc(menuDoc); }}
              onRename={() => {
                ui.closeAllMenus();
                ui.startEdit(menuDoc.id, "doc", titleOf(menuDoc));
              }}
              onNotes={() => { ui.closeAllMenus(); openNotes(menuDoc); }}
              onReadAgain={() => { ui.closeAllMenus(); readAgain(menuDoc); }}
              workspace={workspace}
              onMoveCourse={id => { ui.closeAllMenus(); act.moveToCourse([menuDoc.id], id); }}
              onMoveFolder={id => { ui.closeAllMenus(); act.moveToFolder([menuDoc.id], id); }}
              onType={c => { ui.closeAllMenus(); void data.setCategory(menuDoc.id, c); }}
              onScan={() => act.runScan(menuDoc.id)}
              scanState={act.scans[menuDoc.id] ?? "idle"}
              onTrash={() => act.trashDocs([menuDoc.id])}
            />
          )}
        </section>

        {upload.dialog && (
          <UploadWhereModal
            userId={userId}
            rows={upload.queue.rows}
            courses={courses}
            folders={data.folders}
            courseId={upload.dialog.courseId}
            onCourseId={upload.setCourseId}
            folderId={upload.dialog.folderId}
            onFolderId={upload.setFolderId}
            suggested={upload.dialog.suggested}
            started={upload.dialog.started}
            busy={upload.queue.busy}
            finished={upload.queue.finished}
            onConfirm={upload.confirm}
            onRetry={upload.retryRow}
            onCancelRow={upload.queue.cancel}
            onClose={upload.close}
            closing={upload.closing}
          />
        )}
      </main>
    </FullHeightScreen>
  );
}
