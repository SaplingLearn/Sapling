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

import { exportHTML, exportMarkdown, download, fileBase, printPDF } from "@/lib/notes/export";
import { editedLabel, useDocumentNotes } from "@/lib/notes/useDocumentNotes";
import { highlightAllCode } from "@/lib/notes/codeHighlight";
import { useClovChat, type ClovMessage } from "@/lib/notes/useClovChat";
import { syncTableBarState } from "@/lib/notes/tableKeys";
import { useNoteBlocks } from "@/lib/notes/useNoteBlocks";
import { useNoteEditor } from "@/lib/notes/useNoteEditor";
import { useNoteGraphs } from "@/lib/notes/useNoteGraphs";
import { posAt, useNoteMath } from "@/lib/notes/useNoteMath";

import { ClovButton, ClovPanel, CLOV_WIDTH } from "./ClovPanel";
import { MathPalette } from "./MathPalette";
import { NotesLoadError, NotesTitle } from "./NotesDocHead";
import { NotesHeader, type HeaderMenu } from "./NotesHeader";
import { NotesSkeleton } from "./NotesSkeleton";
import { NotesToast, useNotesToast } from "./NotesToast";
import { LinkAnchor, LinkPopover, linkAnchorAt } from "./LinkPopover";
import { SelectionBubble } from "./SelectionBubble";
import { NotesToolbar, type ToolbarMenu } from "./NotesToolbar";
import { useNotesMenus } from "./useNotesMenus";
import { useNotesSelection } from "./useNotesSelection";
import { cn } from "@/lib/cn";

/** The skeleton's beat, matched to the Library's. */
const BOOT_MS = 980;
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
  if (!range || !root.contains(range.commonAncestorContainer)) {
    // No caret in the document (the menu was opened before anything was
    // typed): start a paragraph for it rather than dropping it on the root.
    const p = document.createElement("p");
    p.append(span);
    root.append(p);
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

/**
 * Strip the old Edit-mode gate out of a document being loaded.
 *
 * A document saved before 2026-12-22 carries `data-edit` on the table's
 * block and `contenteditable="false"` on the `<table>` itself, plus the Edit
 * and Done buttons that gate used. CSS cannot undo an attribute: a document
 * read back under that markup would stay permanently uneditable without
 * this, which is the opposite of what "no edit mode" means. The current
 * builder (`BLOCKS.table()`) never emits any of it, so this only has
 * anything to do on an old document, and only has to run once, on load.
 */
function normalizeLegacyTables(root: HTMLElement): void {
  root.querySelectorAll<HTMLElement>('.blk[data-blk="table"]').forEach(blk => {
    blk.removeAttribute("data-edit");
    blk.querySelector("table")?.removeAttribute("contenteditable");
    blk.querySelector(".tbl-edit")?.remove();
    blk.querySelector(".tbl-done")?.remove();
    syncTableBarState(blk);
  });
}

export function Notes({ documentId }: { documentId: string }) {
  const router = useRouter();
  const toast = useNotesToast();
  const { userId, userReady } = useUser();

  const editorRef = React.useRef<HTMLDivElement>(null);
  const titleRef = React.useRef<HTMLDivElement>(null);
  const scrollRef = React.useRef<HTMLDivElement>(null);
  const sectionRef = React.useRef<HTMLElement>(null);
  const leftRef = React.useRef<HTMLDivElement>(null);
  const barRef = React.useRef<HTMLDivElement>(null);
  const rightRef = React.useRef<HTMLDivElement>(null);

  const [booted, setBooted] = React.useState(false);
  React.useEffect(() => {
    const t = setTimeout(() => setBooted(true), BOOT_MS);
    return () => clearTimeout(t);
  }, []);

  const [clovOpen, setClovOpen] = React.useState(true);
  React.useEffect(() => {
    try { setClovOpen(localStorage.getItem(CLOV_KEY) !== "1"); } catch { /* private mode */ }
  }, []);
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
  const readNotes = React.useCallback(() => editorRef.current?.innerHTML ?? "", []);
  const writeNotes = React.useCallback((html: string) => {
    const ed = editorRef.current;
    if (!ed) return;
    ed.innerHTML = html;
    normalizeLegacyTables(ed);
  }, []);

  const notes = useDocumentNotes({
    documentId, userId, ready: userReady && !!userId, read: readNotes, write: writeNotes,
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
  const graphs = useNoteGraphs({ rootRef: editorRef, onChange: notes.touch });
  const math = useNoteMath({
    rootRef: editorRef, onChange: notes.touch, readOnly: notes.final,
  });

  const afterInsert = React.useCallback(() => {
    math.refresh();
    graphs.refresh();
    // Notes that arrive from a save hold their code as plain text; colour it
    // once it is in the DOM, the same beat equations and graphs render on.
    highlightAllCode(editorRef.current);
    // A table just inserted or just read back from a save needs its
    // delete-row/delete-column buttons set from its actual row/column count,
    // not only after a student presses one (see `tableKeys.ts`).
    editorRef.current?.querySelectorAll<HTMLElement>('.blk[data-blk="table"]')
      .forEach(syncTableBarState);
  }, [math, graphs]);

  const editor = useNoteEditor({
    editorRef, onChange: notes.touch, afterInsert, readOnly: notes.final,
  });
  const blocks = useNoteBlocks({ editorRef, onChange: notes.touch, refresh: afterInsert });

  // Render the loaded markup once it is in the DOM.
  React.useEffect(() => {
    if (!notes.loading && !notes.error) afterInsert();
  }, [notes.loading, notes.error, afterInsert]);

  // ── Ask Clov ────────────────────────────────────────────────────────────
  const [copied, setCopied] = React.useState<number | null>(null);
  const clov = useClovChat({
    documentId,
    userId,
    readNotes: () => editorRef.current?.innerText ?? "",
    openPanel: () => setClovOpen(true),
  });

  /** Where a "Replace Selection" reply should go. */
  const rewriteRange = React.useRef<Range | null>(null);

  const insertReply = React.useCallback((m: ClovMessage) => {
    const ed = editorRef.current;
    if (!ed) return;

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
  }, [editor.lastRange, notes, toast]);

  // ── the link widget ─────────────────────────────────────────────────────
  // Opened from the toolbar's Link button (and Ctrl+K). The range is already
  // captured by the editor hook, so this only has to decide where the panel
  // sits and whether it is editing a link that is already there.
  const [link, setLink] = React.useState<LinkAnchor | null>(null);

  const openLink = () => setLink(linkAnchorAt(sectionRef.current));

  // ── the selection bubble ────────────────────────────────────────────────
  const selection = useNotesSelection({
    editorRef,
    sectionRef,
    enabled: !notes.final,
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
      document.execCommand("hiliteColor", false, "#F6E7B0");
      sel?.collapseToEnd();
      notes.touch();
    },
  });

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

  const downloads = React.useMemo(() => {
    const html = () => {
      const ed = editorRef.current;
      return ed ? exportHTML(ed, docTitle, metaLine) : "";
    };
    const base = fileBase(docTitle);
    return [
      { label: "Web page", ext: ".html", run: () => download(`${base}.html`, html(), "text/html") },
      {
        label: "Markdown",
        ext: ".md",
        run: () => {
          const ed = editorRef.current;
          if (ed) download(`${base}.md`, exportMarkdown(ed, docTitle), "text/markdown");
        },
      },
      { label: "PDF", ext: ".pdf", run: () => printPDF(html(), base) },
    ];
  }, [docTitle, metaLine]);

  const toggleFinal = React.useCallback(() => {
    const next = !notes.final;
    const ed = editorRef.current;
    if (next && ed) {
      // Finalizing settles every block into its read-only shape, so what is
      // saved is what a reader will see.
      ed.querySelectorAll(".blk.gx").forEach(b => b.setAttribute("data-final", "1"));
      math.close();
    }
    notes.setFinal(next);
    closeMenus();
    toast.flash(next ? "Finalized. Now read-only." : "Editing turned back on");
  }, [notes, math, closeMenus, toast]);

  // Regenerate throws the student's edits away, so it asks first — the
  // repo's two-step confirm, which the design's own copy calls for.
  const regenerate = useConfirm(async () => {
    const ok = await notes.regenerate();
    if (ok) {
      afterInsert();
      toast.flash(`Notes regenerated from ${doc ? titleOf(doc) : "the document"}`);
    } else {
      toast.flash("Couldn't regenerate these notes.");
    }
  });

  const back = React.useCallback(() => {
    void notes.flush().finally(() => router.push("/library"));
  }, [notes, router]);

  const editable = !notes.final && !notes.loading && !notes.error;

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
        className="relative flex-1 min-w-0 min-h-0 overflow-hidden flex flex-col bg-ink-0 text-ink-800 text-[15px] leading-[1.45] [-webkit-font-smoothing:antialiased]"
      >
        {!booted && <NotesSkeleton clovOpen={clovOpen} />}

        <NotesHeader
          courseLabel={courseName}
          courseColor={course?.color || "#8A8372"}
          docTitle={docTitle}
          saveState={notes.saveState}
          clovOpen={clovOpen}
          final={notes.final}
          onBack={back}
          onShare={share}
          onToggleFinal={toggleFinal}
          onRegenerate={regenerate.trigger}
          regenerating={notes.regenerating}
          menu={menus.header}
          onMenu={menus.openHeader}
          downloads={downloads}
          leftRef={leftRef}
          rightRef={rightRef}
        />

        {regenerate.armed && (
          <div role="alert" data-testid="notes-regenerate-confirm" className="absolute top-18 z-13 w-75 py-3 px-3.5 bg-bg-panel border border-[rgba(42,39,31,0.14)] rounded-[12px] [box-shadow:0_14px_36px_rgba(25,37,11,0.16)] text-base text-ink-600 [transition:right_380ms_cubic-bezier(0.3,_0.7,_0.2,_1)]" style={{ right: clovOpen ? CLOV_WIDTH + 28 : 28 }}>
            Regenerating replaces everything you have written here.
            Click Regenerate again to confirm.
          </div>
        )}

        

        <div className="flex-1 min-h-0 flex">
          <section
            ref={sectionRef}
            aria-label="Notes"
            className="relative flex-1 min-w-0 flex flex-col"
          >
            {editable && (
              /* The bar's own row, in normal flow above the scroller, so the
                 document starts below it and it can never land on the title.
                 It spans the text column, which is what gives it room for
                 every tool whether or not Clov's panel is open. */
              <div className="shrink-0 pt-19 px-12 pb-3">
                <div className="max-w-260 my-0 mx-auto flex justify-center">
                  <NotesToolbar
                    formats={editor.formats}
                    canApplyStyle={editor.canApplyStyle}
                    clovOpen={clovOpen}
                    barRef={barRef}
                  menu={menus.toolbar}
                  onMenu={menus.openToolbar}
                  menuClosing={menuClosing}
                  exec={editor.exec}
                  insertHTML={editor.insertHTML}
                  insertCode={editor.insertCode}
                  insertLink={openLink}
                  insertEquation={() => {
                    editor.restore();
                    const el = insertInlineMath(editorRef.current);
                    if (el) math.open(el);
                    notes.touch();
                  }}
                  insertBlock={editor.insertHTML}
                  insertGraph={kind => editor.insertHTML(graphs.html(kind))}
                  setBlockStyle={editor.formatBlock}
                  />
                </div>
              </div>
            )}

            <div
              ref={scrollRef}
              data-edscroll=""
              onScroll={selection.hide}
              // The toolbar's row sits above this scroller, outside it, so it
              // centres on the full column width. This scroller's own
              // scrollbar eats into ITS width from the right only, which
              // used to pull the centred text a few px left of the toolbar
              // the moment a document grew past one screen. `stable
              // both-edges` reserves the same gutter on the left too,
              // whether or not a scrollbar is actually showing, so the
              // content's centre always matches the toolbar's and never
              // jumps when a short document grows into a long one.
              className="flex-1 min-h-0 overflow-y-auto [scrollbar-gutter:stable_both-edges]"
            >
              {/* With the bar's row above it the header is already cleared;
                  finalized there is no bar, so the document clears it. */}
              <div className={cn(
                "[animation:sapSlideUp_420ms_cubic-bezier(0.2,_0.7,_0.2,_1)_880ms_both] max-w-260 my-0 mx-auto px-12 pb-24 [transition:padding-top_380ms_cubic-bezier(0.3,_0.7,_0.2,_1)]",
                editable ? "pt-6" : "pt-28",
              )}>
                {notes.error ? (
                  <NotesLoadError onRetry={notes.retry} />
                ) : (
                  <>
                    <NotesTitle
                      titleRef={titleRef}
                      editorRef={editorRef}
                      final={notes.final}
                      onTitle={notes.setTitle}
                      courseName={courseName}
                      courseColor={course?.color || "#8A8372"}
                      editedAt={notes.editedAt}
                    />

                    <div
                      ref={editorRef}
                      data-notes=""
                      data-testid="notes-editor"
                      contentEditable={!notes.final}
                      suppressContentEditableWarning
                      spellCheck={false}
                      onInput={blocks.onInput}
                      onClick={e => {
                        // A click on an equation opens it at the glyph that
                        // was hit; anything else is a block action.
                        const target = e.target as HTMLElement;
                        const eq = target.closest?.(".math, .imath") as HTMLElement | null;
                        if (eq && !notes.final) {
                          e.preventDefault();
                          e.stopPropagation();
                          // A box inside the equation carries where it came
                          // from in the source, so clicking one puts the
                          // caret in it and leaves the symbols alone. A click
                          // on the equation itself offers them.
                          math.open(eq, posAt(eq, e.clientX, e.clientY));
                          return;
                        }
                        blocks.onClick(e);
                      }}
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
                        // Enter/Backspace exiting an empty checklist item, and
                        // Tab/Shift+Tab nesting one, are new behaviour the
                        // browser doesn't do on its own (checklistKeys.ts).
                        blocks.onKeyDown(e);
                        // Tab inside a code block indents rather than leaving it.
                        const node = window.getSelection()?.anchorNode;
                        const el = node?.parentElement;
                        if (e.key === "Tab" && el?.closest(".code-ed")) {
                          e.preventDefault();
                          document.execCommand("insertText", false, "  ");
                        }
                        // The Link tool has advertised Ctrl+K in its tooltip
                        // all along without anything bound to it.
                        if (e.key === "k" && (e.ctrlKey || e.metaKey)) {
                          e.preventDefault();
                          openLink();
                        }
                      }}
                      aria-label="Notes editor"
                      className="min-h-150"
                    />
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

            <LinkPopover
                anchor={link}
                onApply={url => { editor.applyLink(url); setLink(null); notes.touch(); }}
                onRemove={() => { editor.removeLink(); setLink(null); notes.touch(); }}
                onCancel={() => setLink(null)}
            />
            {selection.bubble && (
              <SelectionBubble
                x={selection.bubble.x}
                y={selection.bubble.y}
                onAsk={selection.ask}
                onExplain={selection.explain}
                onImprove={selection.improve}
                onHighlight={selection.highlight}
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
        {toast.message && <NotesToast message={toast.message} />}
      </main>
    </FullHeightScreen>
  );
}
