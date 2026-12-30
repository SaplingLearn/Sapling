"use client";

import React, { useEffect, useRef } from "react";

import { FullHeightScreen } from "@/components/FullHeightScreen";
import { usePane } from "@/components/workspace/WorkspaceContext";
import type { DocumentView } from "@/lib/api/documentView";

import { PassageBar } from "./PassageBar";

interface Props {
  bar: React.ReactNode;
  children: React.ReactNode;
  /** What is on it: a passage selected here can be asked about, or noted. */
  view: DocumentView;
  /** Take the reader to these words. */
  onShow?: (quote: string) => void;
  /** Ctrl/Cmd+F opens this page's find; absent, the browser's own opens. */
  onFindShortcut?: () => void;
}

/** The page's frame: the bar, and under it the document. */
export function DocumentScreen({ view, bar, children, onShow, onFindShortcut }: Props) {
  const ref = useRef<HTMLElement>(null);
  const { active } = usePane();

  useEffect(() => {
    if (!onFindShortcut || !active) return;
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return;
      if (event.key.toLowerCase() !== "f") return;
      // Focus in this page, or nowhere (a click on the page's text).
      const target = event.target as Node;
      if (target !== document.body && !ref.current?.contains(target)) return;
      event.preventDefault();
      onFindShortcut();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onFindShortcut, active]);

  return (
    <FullHeightScreen>
      <main
        ref={ref}
        data-sap-surface=""
        className="relative flex-1 min-w-0 min-h-0 overflow-hidden flex flex-col bg-ink-0 text-ink-800 text-base"
      >
        {bar}
        <div className="relative flex-1 min-h-0 flex">
          {children}
        </div>
        <PassageBar view={view} pageRef={ref} onShow={onShow} />
      </main>
    </FullHeightScreen>
  );
}
