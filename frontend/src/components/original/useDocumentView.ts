"use client";

import { useCallback, useEffect, useState } from "react";

import { getDocumentView, type DocumentView } from "@/lib/api/documentView";

interface Loaded {
  key: string;
  view?: DocumentView;
  error?: unknown;
}

export function useDocumentView(documentId: string, enabled: boolean) {
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const key = `${documentId}#${attempt}`;

  useEffect(() => {
    if (!enabled) return;
    let live = true;
    getDocumentView(documentId).then(
      (view) => { if (live) setLoaded({ key, view }); },
      (error: unknown) => { if (live) setLoaded({ key, error }); },
    );
    return () => { live = false; };
  }, [documentId, enabled, key]);

  const current = loaded?.key === key ? loaded : null;
  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return { view: current?.view, error: current?.error, retry };
}
