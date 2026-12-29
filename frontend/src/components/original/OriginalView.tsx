"use client";
/**
 * `/library/[docId]`: the file a student uploaded, before and beside the notes
 * made from it. Behind the `library_workspace` flag; with it off, and for a
 * page that was written in Sapling, this is only a way to the notes.
 */
import React, { useEffect } from "react";
import { useRouter } from "next/navigation";

import { usePane } from "@/components/workspace/WorkspaceContext";
import { useFlagMap } from "@/context/FlagsContext";
import { notesHref } from "@/lib/original/notesAction";
import type { DocumentView } from "@/lib/api/documentView";

import { ImageDocument } from "./ImageDocument";
import { PdfDocument } from "./PdfDocument";
import { TextDocument } from "./TextDocument";
import { LoadError, OriginalSkeleton } from "./states";
import { useDocumentView } from "./useDocumentView";

function Document({ view }: { view: DocumentView }) {
  if (view.kind === "text") return <TextDocument view={view} />;
  if (view.media_type?.startsWith("image/")) return <ImageDocument view={view} />;
  return <PdfDocument view={view} />;
}

export function OriginalView({ documentId }: { documentId: string }) {
  const router = useRouter();
  const { flags, ready } = useFlagMap();
  const on = flags.library_workspace === "on";
  const { view, error, retry } = useDocumentView(documentId, ready && on);
  const toNotes = ready && (!on || view?.kind === "notes");
  const { workspace, tabId } = usePane();

  useEffect(() => {
    if (!toNotes) return;
    if (workspace && tabId) workspace.showInstead(tabId, documentId, "notes");
    else router.replace(notesHref(documentId));
  }, [toNotes, router, documentId, workspace, tabId]);

  const name = view?.file_name;
  useEffect(() => {
    if (workspace && tabId && name) workspace.report(tabId, { name });
  }, [workspace, tabId, name]);

  if (error) return <LoadError error={error} onRetry={retry} />;
  if (!view || toNotes) return <OriginalSkeleton />;
  return <Document key={view.document_id} view={view} />;
}
