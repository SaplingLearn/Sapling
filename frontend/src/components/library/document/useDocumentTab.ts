"use client";
import React from "react";

import { usePane } from "@/components/workspace/WorkspaceContext";
import { useLatest } from "@/lib/notes/useLatest";

/** What the document's tab shows and can ask of it. Nothing outside a tab. */
export function useDocumentTab(name: string, readAgain: () => void): void {
  const { workspace, tabId } = usePane();
  const latest = useLatest(readAgain);
  React.useEffect(() => {
    if (workspace && tabId) workspace.report(tabId, { name });
  }, [workspace, tabId, name]);
  React.useEffect(() => {
    if (!workspace || !tabId) return;
    return workspace.handle(tabId, { saved: async () => true, start: () => latest.current() });
  }, [workspace, tabId, latest]);
}
