"use client";
/**
 * What can be done with a passage selected in an original: ask Clov about it,
 * or put it in the document's notes. It also tells Clov of the page.
 */
import React from "react";

import { useClovDesk, useClovPage } from "@/components/clov/clovDesk";
import { SelectionBubble } from "@/components/notes/SelectionBubble";
import { useNotesSelection } from "@/components/notes/useNotesSelection";
import { useToast } from "@/components/ToastProvider";
import { usePane } from "@/components/workspace/WorkspaceContext";
import { useUser } from "@/context/UserContext";
import type { Pages } from "@/components/library/document/useOriginalPages";
import { useLatest } from "@/lib/notes/useLatest";
import type { TextMatch } from "@/lib/pdf/openPdf";

import { addPassage, withPage } from "./addPassage";
import { useShowWords } from "./useShowWords";

/** The page of the PDF a selection starts on. */
function pageNow(): number | null {
  const node = window.getSelection()?.anchorNode;
  const el = node instanceof Element ? node : node?.parentElement;
  return Number(el?.closest("[data-page-slot]")?.getAttribute("data-page-slot")) || null;
}

export function PassageBar({ docId, name, pages: file, pageRef, onFound }: {
  docId: string;
  name: string;
  pageRef: React.RefObject<HTMLElement | null>;
  pages: Pages;
  /** Where words that Clov names are. */
  onFound: (match: TextMatch) => void;
}) {
  const { workspace } = usePane();
  const { userId } = useUser();
  const { pages } = useClovDesk();
  const toast = useToast();
  const ask = useClovPage({ id: `original:${docId}`, docId, view: "original", name, show: useShowWords(file, onFound, pageRef) });

  const add = async (passage: string) => {
    const text = withPage(passage, pageNow());
    const open = pages.get(`notes:${docId}`);
    // The notes say themselves where it went.
    if (open?.insert) { open.insert({ role: "ai", text }); return; }
    if (open) { toast.info("These notes cannot be changed now."); return; }
    try {
      const said = await addPassage(docId, userId, text);
      if (said === "final") { toast.info("These notes are finalized. Open them and press Edit first."); return; }
      workspace?.reportNotes(docId, said);
      toast.success("Added to your notes");
    } catch (err) {
      console.error("add passage failed", err);
      toast.error("This could not be added to your notes. Try again in a moment.");
    }
  };

  // `viewerRef`: only what is in the document itself, not the bar over it.
  const viewerRef = React.useRef<HTMLElement | null>(null);
  const selection = useNotesSelection({
    editorRef: viewerRef, sectionRef: pageRef, enabled: true,
    onAsk: quote => ask({ quote: withPage(quote, null) }),
    onExplain: quote => ask({ quote: withPage(quote, null), message: "Explain this in simpler terms." }),
    onAdd: passage => { void add(passage); },
  });
  const latest = useLatest(selection);

  React.useEffect(() => {
    const page = pageRef.current;
    if (!page) return;
    const show = (e: Event) => {
      viewerRef.current = page.querySelector<HTMLElement>('[data-testid="library-document-pages"], [data-original-text]');
      // A press on the bar itself is not a new selection.
      if (!(e.target instanceof Element && e.target.closest('[data-testid="notes-selection-bubble"]'))) latest.current.show();
    };
    const hide = () => latest.current.hide();
    page.addEventListener("pointerup", show);
    page.addEventListener("keyup", show);
    page.addEventListener("scroll", hide, { capture: true, passive: true });
    return () => {
      page.removeEventListener("pointerup", show);
      page.removeEventListener("keyup", show);
      page.removeEventListener("scroll", hide, { capture: true });
    };
  }, [pageRef, latest]);

  return selection.bubble && (
    <SelectionBubble {...selection.bubble} onAsk={selection.ask} onExplain={selection.explain} onAdd={selection.add} />
  );
}
