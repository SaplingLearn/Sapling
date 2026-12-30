"use client";
import React from "react";

import { getDocumentText } from "@/lib/api";

/** `none`: nothing was read from the file, or it could not be loaded. */
export type DocumentText = { status: "off" | "loading" | "none" } | { status: "ready"; text: string };

const LOADING: DocumentText = { status: "loading" };

/** What Sapling read from a document, fetched only while it is wanted. */
export function useDocumentText(docId: string, wanted: boolean): DocumentText {
  const [got, setGot] = React.useState<{ docId: string; text: DocumentText } | null>(null);
  React.useEffect(() => {
    if (!wanted) return;
    let live = true;
    getDocumentText(docId).then(
      ({ text }) => { if (live) setGot({ docId, text: text.trim() ? { status: "ready", text: text.trim() } : { status: "none" } }); },
      err => {
        console.error("could not load the document's text", err);
        if (live) setGot({ docId, text: { status: "none" } });
      },
    );
    return () => { live = false; };
  }, [docId, wanted]);
  if (!wanted) return { status: "off" };
  return got?.docId === docId ? got.text : LOADING;
}
