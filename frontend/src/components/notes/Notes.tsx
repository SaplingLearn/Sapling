"use client";
/**
 * The Notes page, rebuilt from `designs/Sapling Notes.dc.html`.
 *
 * A document's generated notes, editable in place: a floating toolbar over a
 * 944px column, every insertable block, equations edited without a LaTeX box,
 * and Ask Clov beside it.
 *
 * The editor is an UNCONTROLLED `contentEditable` — React writes its HTML once
 * when the notes load and never again, because re-rendering it would move the
 * caret on every keystroke. Everything that reads it goes through the ref.
 */
import React from "react";
import { useRouter } from "next/navigation";

import { FullHeightScreen } from "../FullHeightScreen";
import { useConfirm } from "@/lib/useConfirm";
import { useUser } from "@/context/UserContext";
import { getCourses, getDocuments, type EnrolledCourse } from "@/lib/api";
import type { Document as Doc } from "@/lib/types";
import { courseLabel, dedupeCourses, titleOf } from "../library/libraryModel";

import { highlightColor } from "@/lib/notes/tokens";
import { exportHTML, exportMarkdown, download, fileBase, printPDF } from "@/lib/notes/export";
import { editedLabel, useDocumentNotes, type DocumentNotesState } from "@/lib/notes/useDocumentNotes";
import { codeBlockAt, codeHistory, notesHtml, notesText } from "@/lib/notes/codeEditors";
import { highlightAllCode } from "@/lib/notes/codeHighlight";
import { useCodeEditors } from "@/lib/notes/useCodeEditors";
import { useClovChat, type ClovMessage } from "@/lib/notes/useClovChat";
import { tidyRows } from "@/lib/notes/columns";
import { normalizeLegacyBlocks } from "@/lib/notes/legacyBlocks";
import { safeNotes } from "@/lib/notes/sanitize";
import { useLatest } from "@/lib/notes/useLatest";
import { restDecks } from "@/lib/notes/decks";
import { useNoteBlocks } from "@/lib/notes/useNoteBlocks";
import { useNoteEditor } from "@/lib/notes/useNoteEditor";
import { drawAllGraphs, graphHTML, trackGraph, useNoteGraphs } from "@/lib/notes/useNoteGraphs";
import { posAt, useNoteMath } from "@/lib/notes/useNoteMath";

import { ChartCard, useChartCard } from "./ChartCard";
import { CodeLangMenu, useCodeLangMenu } from "./CodeLangMenu";
import { usePane } from "../workspace/WorkspaceContext";
import { ClovButton, ClovPanel } from "./ClovPanel";
import { MathPalette } from "./MathPalette";
import { NotesConflict } from "./NotesConflict";
import { NotesLoadError, NotesTitle } from "./NotesDocHead";
import { NotesHeader, type HeaderMenu } from "./NotesHeader";
import { NotesCover } from "./NotesSkeleton";
import { NotesToast, useNotesToast } from "./NotesToast";
import { LinkPopover } from "./LinkPopover";
import { SelectionBubble } from "./SelectionBubble";
import { NotesToolbar, useNarrowBar, type ToolbarMenu } from "./NotesToolbar";
import { CLOV_WIDTH } from "./toolbarModel";
import { BlockTools } from "./BlockTools";
import { TableTools } from "./TableTools";
import { useDeckMaker } from "./useDeckMaker";
import { useBlockTools } from "./useBlockTools";
import { useNotesTab } from "./useNotesTab";
import { useNotesWriting } from "./useNotesWriting";
import { useTableTools } from "./useTableTools";
import { useNoteLists } from "./useNoteLists";
import { useNoteLinks } from "./useNoteLinks";
import { useNotesMenus } from "./useNotesMenus";
import { useNotesSelection } from "./useNotesSelection";

/** The skeleton's beat, matched to the Library's. */
const BOOT_MS = 980;

/** How far the regenerate confirmation sits from the page (or panel) edge. */
const CONFIRM_INSET = 28;
/** Where the collapsed state of Ask Clov is remembered. */
const CLOV_KEY = "sapling:clovClosed";

/**
 * Put an empty inline equation at the caret and return it.
 *
 * Not `execCommand("insertHTML")`: with the caret at the end of a heading or
 * paragraph that ends in a space, Chrome drops the fragment AFTER the block,
 * so the equation landed on a line of its own instead of in the sentence
 * being written (owner, 2026-12-21). Inserting into the live Range puts it
 * exactly where the caret is, whatever the block around it.
 */
function insertInlineMath(root: HTMLElement | null): HTMLElement | null {
  if (!root) return null;
  const span = document.createElement("span");
  span.className = "imath";
  span.contentEditable = "false";
  span.setAttribute("data-tex", "");

  const sel = window.getSelection();
  const range = sel && sel.rangeCount ? sel.getRangeAt(0) : null;
  const code = codeBlockAt(range?.startContainer ?? null);
  if (!range || code || !root.contains(range.commonAncestorContainer)) {
    // No caret in the document (the menu was opened before anything was
    // typed), or one in code, which cannot hold it: start a paragraph for it
    // rather than dropping it on the root.
    const p = document.createElement("p");
    p.append(span);
    if (code) code.after(p);
    else root.append(p);
    return span;
  }

  range.deleteContents();
  range.insertNode(span);
  // A zero-width space after it, so there is a text position to type into on
  // the far side of a `contenteditable="false"` span.
  // U+200B, written as a code point: an invisible literal in the source
  // is a character nobody can see to maintain.
  const after = document.createTextNode(String.fromCharCode(0x200b));
  span.after(after);
  const next = document.createRange();
  next.setStart(after, 1);
  next.collapse(true);
  sel?.removeAllRanges();
  sel?.addRange(next);
  return span;
}

/** There are notes on the page, and they are the student's to change. */
const canEdit = (notes: DocumentNotesState) =>
  !notes.final && !notes.loading && !notes.error && notes.exists;

export interface NotesProps {
  documentId: string;
  /** Opened by a Create Notes button: write them, if there are none. */
  create?: boolean;
}

export function Notes({ documentId, create = false }: NotesProps) {
  const router = useRouter();
  const toast = useNotesToast();
  const { userId, userReady } = useUser();
  const { workspace, active } = usePane();

  const editorRef = React.useRef<HTMLDivElement>(null);
  const titleRef = React.useRef<HTMLDivElement>(null);
  const scrollRef = React.useRef<HTMLDivElement>(null);
  const sectionRef = React.useRef<HTMLElement>(null);
  const linkBoxRef = React.useRef<HTMLDivElement>(null);

  const [booted, setBooted] = React.useState(false);
  React.useEffect(() => {
    const t = setTimeout(() => setBooted(true), BOOT_MS);
    return () => clearTimeout(t);
  }, []);

  const [clovOpen, setClovOpen] = React.useState(true);
  const narrowBar = useNarrowBar(clovOpen);
  React.useEffect(() => {
    // Again on each return to this tab: another may have opened or closed it.
    if (!active) return;
    try { setClovOpen(localStorage.getItem(CLOV_KEY) !== "1"); } catch { /* private mode */ }
  }, [active]);
  const toggleClov = React.useCallback(() => {
    setClovOpen(open => {
      try { localStorage.setItem(CLOV_KEY, open ? "1" : "0"); } catch { /* private mode */ }
      return !open;
    });
  }, []);

  const menus = useNotesMenus<ToolbarMenu, HeaderMenu>();
  const { closing: menuClosing, close: closeMenus } = menus;

  // ── the document this page is about ─────────────────────────────────────
  const [doc, setDoc] = React.useState<Doc | null>(null);
  const [courses, setCourses] = React.useState<EnrolledCourse[]>([]);
  React.useEffect(() => {
    if (!userReady || !userId) return;
    let live = true;
    void Promise.all([getDocuments(userId), getCourses(userId)])
      .then(([d, c]) => {
        if (!live) return;
        setDoc(d.documents.find((x: Doc) => x.id === documentId) ?? null);
        setCourses(dedupeCourses(c.courses || []));
      })
      .catch(err => console.error("notes document load failed", err));
    return () => { live = false; };
  }, [documentId, userId, userReady]);

  const course = doc?.course_id
    ? courses.find(c => c.course_id === doc.course_id)
    : undefined;

  // ── notes: load, autosave, regenerate ───────────────────────────────────
  const readNotes = React.useCallback(() => (editorRef.current ? notesHtml(editorRef.current) : null), []);
  const writeNotes = React.useCallback((html: string) => {
    const ed = editorRef.current;
    if (!ed) return;
    ed.replaceChildren(safeNotes(html));
    normalizeLegacyBlocks(ed);
  }, []);

  const notes = useDocumentNotes({
    documentId, userId, ready: userReady && !!userId, read: readNotes, write: writeNotes,
  });

  // ── Clov writes the notes (Library workspace) ───────────────────────────
  const writing = useNotesWriting({
    documentId, userId, create, notes, editorRef, flash: toast.flash,
  });

  // The page opened but the opening draft could not be written (the model was
  // unavailable). Said once, because an empty editor otherwise reads as notes
  // that went missing rather than a draft that never arrived.
  const draftFailed = notes.draftFailed;
  const toldDraftFailed = React.useRef(false);
  React.useEffect(() => {
    if (!draftFailed || toldDraftFailed.current) return;
    toldDraftFailed.current = true;
    toast.flash(
      "Couldn't write the opening notes just now — this page is yours to "
      + "write in, or press Regenerate to try again.",
    );
  }, [draftFailed, toast]);

  // The title is contentEditable too, so it is written rather than bound.
  React.useEffect(() => {
    const el = titleRef.current;
    if (el && document.activeElement !== el && el.textContent !== notes.title) {
      el.textContent = notes.title;
    }
  }, [notes.title]);

  // ── the editor's parts ──────────────────────────────────────────────────
  /** Read-only: finalized, not there yet, or about to change under the student. */
  const locked = notes.final || writing.locked;
  const math = useNoteMath({
    rootRef: editorRef, onChange: notes.touch, readOnly: locked,
  });
  const openCode = useCodeEditors({
    rootRef: editorRef, onChange: notes.touch, readOnly: locked,
  });

  // On what stays the same between renders: a redraw drops the focus a chart's
  // part has, so it must not come with every one of them.
  const { refresh: renderEquations } = math;
  const afterInsert = React.useCallback(() => {
    renderEquations();
    if (editorRef.current) drawAllGraphs(editorRef.current);
    // Notes that arrive from a save hold their code as plain text; colour it
    // once it is in the DOM, the same beat equations and graphs render on.
    highlightAllCode(editorRef.current);
    openCode();
  }, [renderEquations, openCode]);

  const editor = useNoteEditor({
    editorRef, onChange: notes.touch, afterInsert, readOnly: locked,
  });
  const codeLang = useCodeLangMenu({ boxRef: linkBoxRef, readOnly: locked, onChange: notes.touch });

  // Render the loaded markup once it is in the DOM, and each section Clov adds.
  React.useEffect(() => {
    if (!notes.loading && !notes.error) afterInsert();
  }, [notes.loading, notes.error, writing.sections, afterInsert]);

  // ── Ask Clov ────────────────────────────────────────────────────────────
  const [copied, setCopied] = React.useState<number | null>(null);
  const clov = useClovChat({
    documentId,
    userId,
    readNotes: () => (editorRef.current ? notesText(editorRef.current) : ""),
    openPanel: () => setClovOpen(true),
  });

  /** Where a "Replace Selection" reply should go. */
  const rewriteRange = React.useRef<Range | null>(null);

  const { locked: beingWritten } = writing;
  const insertReply = React.useCallback((m: ClovMessage) => {
    const ed = editorRef.current;
    if (!ed || beingWritten) return;

    if (m.forRewrite && rewriteRange.current) {
      ed.focus();
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(rewriteRange.current);
      document.execCommand("insertText", false, m.text);
      rewriteRange.current = null;
      notes.touch();
      toast.flash("Replaced the selected text");
      return;
    }

    // A reply goes in as a quote, below whatever block the caret was in, so
    // it is visibly Clov's words until the student edits them.
    const quote = document.createElement("blockquote");
    quote.textContent = m.text;
    let anchor = editor.lastRange.current && ed.contains(editor.lastRange.current.startContainer)
      ? (editor.lastRange.current.startContainer as Node | null)
      : null;
    while (anchor && anchor.parentNode !== ed) anchor = anchor.parentNode;
    if (anchor) (anchor as HTMLElement).after(quote);
    else ed.appendChild(quote);

    const sc = scrollRef.current;
    if (sc) sc.scrollTop = Math.max(0, quote.offsetTop - 160);
    notes.touch();
    toast.flash(anchor ? "Added below your cursor" : "Added to the end of your notes");
  }, [editor.lastRange, notes, toast, beingWritten]);

  // ── the selection bubble ────────────────────────────────────────────────
  const selection = useNotesSelection({
    editorRef,
    sectionRef,
    enabled: !locked,
    onAsk: text => { clov.setQuote(text); setClovOpen(true); },
    onExplain: text => clov.ask("Explain this in simpler terms.", text),
    onImprove: (text, range) => {
      rewriteRange.current = range;
      clov.ask("Improve the wording of this passage. Rewrite it.", text, true);
    },
    onHighlight: range => {
      const ed = editorRef.current;
      if (!ed) return;
      ed.focus();
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(range);
      document.execCommand("hiliteColor", false, highlightColor());
      sel?.collapseToEnd();
      notes.touch();
    },
  });

  // ── links ───────────────────────────────────────────────────────────────
  const links = useNoteLinks({
    editorRef, boxRef: linkBoxRef, editor, readOnly: locked, onOpen: selection.hide,
  });

  const tables = useTableTools({
    editorRef, boxRef: linkBoxRef, readOnly: locked, onChange: notes.touch, onSelect: selection.hide,
  });
  const runList = useNoteLists({
    editorRef, editor, readOnly: locked, refresh: afterInsert, record: tables.record,
  });
  const { record } = tables;
  const history = { page: () => readNotes() ?? "", record };
  const blockTools = useBlockTools({ editorRef, boxRef: linkBoxRef, scrollRef, readOnly: locked, ...history });
  const decks = useDeckMaker({
    editorRef, userId, readOnly: locked, flash: toast.flash, refresh: afterInsert, ...history,
  });
  const blocks = useNoteBlocks({
    onChange: notes.touch, refresh: afterInsert, onCodeLang: codeLang.toggle, onMakeCards: decks.make, ...history,
  });
  const trackChart = React.useCallback(
    (block: HTMLElement) => trackGraph(block, () => readNotes() ?? "", record), [readNotes, record],
  );
  const chart = useChartCard({ readOnly: locked, onChange: notes.touch, track: trackChart });
  useNoteGraphs({
    rootRef: editorRef, readOnly: locked, onChange: notes.touch, track: trackChart, onPart: chart.show,
  });
  /** The toolbar's Undo and Redo take back what was done in code or to a table too. */
  const { history: tableHistory } = tables;
  const { exec: runCommand, lastRange } = editor;
  const exec = React.useCallback((cmd: string, value?: string) => {
    const back = cmd === "undo";
    if ((back || cmd === "redo")
      && (codeHistory(lastRange.current?.startContainer ?? null, back) || tableHistory(back))) return;
    if (!runList(cmd)) runCommand(cmd, value);
  }, [tableHistory, runList, runCommand, lastRange]);

  // The header row used to measure itself here — the header's width against
  // a table of hardcoded bar widths — and pick one of four sizes from it,
  // the last of which moved the toolbar out of the row onto an absolutely
  // positioned line of its own. That line landed on the document title
  // (owner, 2026-12-13), and the measurement had to be fenced about with
  // delayed re-reads because it ran while Clov's 380ms slide was still
  // moving the very things it was measuring.
  //
  // None of it is needed. The row is one line because each cell can give:
  // the breadcrumb truncates, the toolbar hands its lower-priority tools to
  // an overflow menu when Clov is open, and the actions are a fixed-width
  // pair. `clovOpen` is the only input, and it is state we already have.

  // ── header actions ──────────────────────────────────────────────────────
  const docTitle = notes.title || (doc ? titleOf(doc) : "Notes");
  const courseName = course ? courseLabel(course) : "No Course";
  const metaLine = `${courseName} · ${editedLabel(notes.editedAt, "today")}`;

  const share = React.useCallback(() => {
    const url = window.location.href;
    void (async () => {
      if (navigator.share) {
        try { await navigator.share({ title: docTitle, url }); return; } catch { return; }
      }
      try {
        await navigator.clipboard.writeText(url);
        toast.flash("Link copied");
      } catch {
        toast.flash("Couldn't copy the link");
      }
    })();
  }, [docTitle, toast]);

  const { print, downloads } = React.useMemo(() => {
    const html = () => {
      const ed = editorRef.current;
      return ed ? exportHTML(ed, docTitle, metaLine) : "";
    };
    const base = fileBase(docTitle);
    const print = () => printPDF(html(), base);
    const downloads = [
      { label: "Web page", ext: ".html", run: () => download(`${base}.html`, html(), "text/html") },
      {
        label: "Markdown",
        ext: ".md",
        run: () => {
          const ed = editorRef.current;
          if (ed) download(`${base}.md`, exportMarkdown(ed, docTitle), "text/markdown");
        },
      },
      { label: "PDF", ext: ".pdf", run: print },
    ];
    return { print, downloads };
  }, [docTitle, metaLine]);

  const toggleFinal = React.useCallback(() => {
    const next = !notes.final;
    const ed = editorRef.current;
    if (next && ed) {
      // Finalizing settles every block into its read-only shape, so what is
      // saved is what a reader will see.
      ed.querySelectorAll(".blk.gx").forEach(b => b.setAttribute("data-final", "1"));
      restDecks(ed);
      math.close();
    }
    notes.setFinal(next);
    closeMenus();
    toast.flash(next ? "Finalized. Now read-only." : "Editing turned back on");
  }, [notes, math, closeMenus, toast]);

  const restore = async () => {
    const problem = await notes.restore();
    if (!problem) afterInsert();
    toast.flash(problem ?? "Your earlier notes are back. The other version is kept too.");
  };
  // The Undo outlives the render it was made in.
  const restoreRef = useLatest(restore);

  // Regenerate puts a draft over the student's work, so it asks first — the
  // repo's two-step confirm, which the design's own copy calls for — and
  // offers it straight back.
  const regenerate = useConfirm(async () => {
    const problem = await notes.regenerate();
    if (problem) {
      toast.flash(problem);
      return;
    }
    afterInsert();
    toast.flash("New notes written. Your earlier notes are kept.",
      () => { void restoreRef.current(); });
  });

  const chooseVersion = (keep: "newer" | "mine") => {
    void notes.resolve(keep).then(problem => {
      if (problem) { toast.flash(problem); return; }
      if (keep === "newer") afterInsert();
      toast.flash(keep === "newer"
        ? "These are the newer notes. Your version is kept too."
        : "Your version is saved. The other one is kept too.");
    });
  };

  useNotesTab({
    documentId, notes, writing: writing.active, write: writing.write, name: docTitle, scrollRef,
    onLeave: () => { closeMenus(); selection.hide(); },
  });

  const back = React.useCallback(() => {
    if (workspace) { workspace.toLibrary(); return; }
    void notes.flush().finally(() => router.push("/library"));
  }, [notes, router, workspace]);

  return (
    <FullHeightScreen>
      <main
        // Scopes the design's scrollbar and reduced-motion rule to this page.
        data-sap-surface=""
        // `min-h-0` is load-bearing: FullHeightScreen is a COLUMN flex
        // container, so this element's main axis is vertical and its default
        // `min-height: auto` refuses to shrink below its content. Without it
        // the page grew to its content height (~2500px in an 810px shell),
        // pushing Clov's composer far below the fold instead of letting the
        // editor column scroll inside a fixed-height page. `overflow-hidden`
        // keeps anything else from reintroducing a whole-page scroll.
        className="relative flex-1 min-w-0 min-h-0 overflow-hidden flex flex-col bg-ink-0 text-ink-800 text-base leading-[1.45] [-webkit-font-smoothing:antialiased]"
      >
        <NotesCover clovOpen={clovOpen} loading={notes.loading} booted={booted} />

        {regenerate.armed && (
          <div role="alert" data-testid="notes-regenerate-confirm" className="absolute top-18 z-13 w-75 py-3 px-3.5 bg-bg-panel border border-border-strong rounded-md [box-shadow:var(--shadow-lg)] text-base text-ink-600 [transition:right_var(--dur-slow)_var(--ease)]" style={{ right: clovOpen ? CLOV_WIDTH + CONFIRM_INSET : CONFIRM_INSET }}>
            Regenerating writes a new draft in place of these notes. They are
            kept, and you can go back to them from this menu.
            Click Regenerate again to confirm.
          </div>
        )}

        <div className="flex-1 min-h-0 flex">
          <section
            ref={sectionRef}
            aria-label="Notes"
            className="relative flex-1 min-w-0 flex flex-col"
          >
            <NotesHeader
              saveState={notes.saveState}
              narrow={narrowBar}
              final={notes.final}
              onBack={back}
              onOriginal={writing.openOriginal}
              bare={writing.bare}
              onShare={share}
              onToggleFinal={toggleFinal}
              onRegenerate={notes.canRegenerate ? regenerate.trigger : undefined}
              regenerating={notes.regenerating}
              onRestore={notes.hasEarlier ? () => { void restore(); } : undefined}
              replacing={notes.replacing}
              menu={menus.header}
              onMenu={menus.openHeader}
              downloads={downloads}
              onPrint={print}
              tools={writing.status ?? (canEdit(notes) && (
                <div inert={notes.replacing} className="min-w-0">
                  <NotesToolbar
                    formats={editor.formats}
                    canApplyStyle={editor.canApplyStyle}
                    narrow={narrowBar}
                    menu={menus.toolbar}
                    onMenu={menus.openToolbar}
                    menuClosing={menuClosing}
                    exec={exec}
                    insertLink={() => links.open()}
                    insertEquation={() => {
                      editor.restore();
                      const el = insertInlineMath(editorRef.current);
                      if (el) math.open(el);
                      notes.touch();
                    }}
                    insertBlock={editor.insertHTML}
                    insertGraph={kind => editor.insertHTML(graphHTML({ kind }))}
                    setBlockStyle={editor.formatBlock}
                  />
                </div>
              ))}
            />

            {notes.conflict && <NotesConflict busy={notes.replacing} onChoose={chooseVersion} />}

            <div
              ref={scrollRef}
              data-edscroll=""
              onScroll={selection.hide}
              // The bar's row is above this scroller, outside it, and centres
              // on the full column. `stable both-edges` keeps the page's
              // centre under it whether or not a scrollbar is showing.
              className="flex-1 min-h-0 overflow-y-auto [scrollbar-gutter:stable_both-edges]"
            >
              <div className="[animation:sapSlideUp_var(--dur-slow)_var(--ease)_var(--notes-arrive)_both] max-w-260 my-0 mx-auto px-12 pt-9 pb-24">
                {notes.error ? (
                  <NotesLoadError onRetry={notes.retry} />
                ) : (
                  <>
                    <NotesTitle
                      titleRef={titleRef}
                      editorRef={editorRef}
                      final={notes.final}
                      locked={locked}
                      onTitle={notes.setTitle}
                      courseName={courseName}
                      courseColor={course?.color || "var(--ink-400)"}
                      editedAt={notes.editedAt}
                      unwritten={writing.absent}
                    />

                    {writing.offer}

                    <div ref={linkBoxRef} hidden={writing.absent} className="relative"
                      onMouseMove={e => { tables.onMouseMove(e); blockTools.onMouseMove(e); }}
                      onMouseLeave={() => { tables.onMouseLeave(); blockTools.onMouseLeave(); }}
                    >
                    <div
                      ref={editorRef}
                      data-notes=""
                      data-testid="notes-editor"
                      contentEditable={!locked}
                      // Finished notes are still read, and scrolled, by keyboard.
                      tabIndex={0}
                      aria-busy={writing.busy}
                      suppressContentEditableWarning
                      spellCheck={false}
                      onInput={e => { tidyRows(e.currentTarget); blocks.onInput(e); }}
                      onClick={e => {
                        if (notes.replacing) return;
                        // A click on an equation opens it at the glyph that
                        // was hit; anything else is a block action.
                        const target = e.target as HTMLElement;
                        const eq = target.closest?.(".math, .imath") as HTMLElement | null;
                        if (eq && !locked) {
                          e.preventDefault();
                          e.stopPropagation();
                          // A box inside the equation carries where it came
                          // from in the source, so clicking one puts the
                          // caret in it and leaves the symbols alone. A click
                          // on the equation itself offers them.
                          math.open(eq, posAt(eq, e.clientX, e.clientY));
                          return;
                        }
                        if (links.onClick(e)) return;
                        blocks.onClick(e);
                      }}
                      onPaste={links.onPaste}
                      onMouseDown={e => { links.onMouseDown(e); tables.onMouseDown(e); }}
                      onContextMenu={tables.onContextMenu}
                      onCopy={tables.onCopy}
                      onCut={tables.onCopy}
                      onMouseOver={links.onMouseOver}
                      onMouseOut={links.onMouseOut}
                      onMouseUp={selection.show}
                      onKeyUp={selection.show}
                      onKeyDown={e => {
                        // An open equation is a span of source text in the
                        // line. Enter finishes it (and Escape with it), or
                        // the document's own Enter would split the LaTeX.
                        if (math.active && (e.key === "Enter" || e.key === "Escape")) {
                          e.preventDefault();
                          e.stopPropagation();
                          math.close();
                          return;
                        }
                        if (tables.onKeyDown(e) || blockTools.onKeyDown(e)) return;
                        // Enter/Backspace exiting an empty checklist item, and
                        // Tab/Shift+Tab nesting one, are new behaviour the
                        // browser doesn't do on its own (checklistKeys.ts).
                        blocks.onKeyDown(e);
                        // The Link tool has advertised Ctrl+K in its tooltip
                        // all along without anything bound to it.
                        if (e.key === "k" && (e.ctrlKey || e.metaKey)) {
                          e.preventDefault();
                          links.open();
                        }
                      }}
                      aria-label="Notes editor"
                      // An empty page is still somewhere to click. Not when
                      // something follows the notes.
                      className={writing.after ? undefined : "min-h-150"}
                    />
                    <TableTools tools={tables} editorRef={editorRef} />
                    <BlockTools tools={blockTools} editorRef={editorRef} />
                    <CodeLangMenu menu={codeLang} />
                    <ChartCard card={chart} />
                    {decks.dialog}
                    <LinkPopover
                      links={links}
                      readOnly={notes.final}
                      onCopied={ok => toast.flash(ok ? "Link copied" : "Couldn't copy the link")}
                    />
                    {writing.after}
                    </div>
                  </>
                )}
              </div>
            </div>

            {/* The palette is placed from a live measurement of the slot it
                is editing, so it only exists while one is open. */}
            <MathPalette
              open={math.paletteOpen && !!math.active}
              left={math.palettePos.left}
              top={math.palettePos.top}
              onInsert={math.insert}
              onDone={math.close}
              preview={math.preview}
            />

            {selection.bubble && (
              <SelectionBubble
                x={selection.bubble.x}
                y={selection.bubble.y}
                onAsk={selection.ask}
                onExplain={selection.explain}
                onImprove={selection.improve}
                onHighlight={selection.highlight}
                inCode={selection.bubble.inCode}
              />
            )}
          </section>

          <ClovButton open={clovOpen} onToggle={toggleClov} />

          <ClovPanel
            open={clovOpen}
            onToggle={toggleClov}
            docTitle={docTitle}
            messages={clov.messages}
            busy={clov.busy}
            input={clov.input}
            onInput={clov.setInput}
            quote={clov.quote}
            onClearQuote={() => clov.setQuote(null)}
            onSend={clov.send}
            onAsk={text => clov.ask(text)}
            onClear={clov.clear}
            onInsert={insertReply}
            copied={copied}
            onCopy={(i, text) => {
              void navigator.clipboard?.writeText(text);
              setCopied(i);
              setTimeout(() => setCopied(null), 1500);
            }}
          />
        </div>
        {toast.message && <NotesToast message={toast.message} onUndo={toast.undo} />}
      </main>
    </FullHeightScreen>
  );
}
