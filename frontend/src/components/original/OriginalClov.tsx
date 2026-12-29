"use client";
/** Ask Clov beside an original. The server reads the document itself. */
import React from "react";

import { ClovButton, ClovPanel } from "@/components/notes/ClovPanel";
import { useClovOpen } from "@/components/notes/useClovOpen";
import { useUser } from "@/context/UserContext";
import type { DocumentView } from "@/lib/api/documentView";
import { useClovChat } from "@/lib/notes/useClovChat";

export function OriginalClov({ view }: { view: DocumentView }) {
  const { userId } = useUser();
  const { open, setOpen, toggle } = useClovOpen("original");
  const chat = useClovChat({
    documentId: view.document_id, userId, about: "original", openPanel: () => setOpen(true),
  });
  return (
    <>
      <ClovButton open={open} onToggle={toggle} top="top-3" />
      <ClovPanel about="original" open={open} onToggle={toggle} docTitle={view.file_name} chat={chat} />
    </>
  );
}
