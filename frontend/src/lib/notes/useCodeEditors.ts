"use client";
/** The page's side of `codeEditors.ts`: open them, lock them, close them. */
import React from "react";

import { closeCodeEditors, lockCodeEditors, openCodeEditors } from "./codeEditors";
import { useLatest } from "./useLatest";

/** Returns the refresh to run whenever blocks may have come or gone. */
export function useCodeEditors(input: {
  rootRef: React.RefObject<HTMLElement | null>;
  onChange: () => void;
  readOnly: boolean;
}): () => void {
  const { rootRef, readOnly } = input;
  const latest = useLatest(input);

  React.useEffect(() => { lockCodeEditors(readOnly); }, [readOnly]);
  React.useEffect(() => closeCodeEditors, []);

  return React.useCallback(
    () => openCodeEditors(rootRef.current, () => latest.current),
    [rootRef, latest],
  );
}
