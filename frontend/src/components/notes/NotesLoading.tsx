import React from "react";

import { FullHeightScreen } from "../FullHeightScreen";
import { NotesSkeleton } from "./NotesSkeleton";

/**
 * The Notes page before it has mounted (the route's loading.tsx): the page's
 * frame, with the skeleton it opens on over it. Clov is drawn closed because
 * that is the page's own default.
 */
export function NotesLoading() {
  return (
    <FullHeightScreen>
      <div
        data-sap-surface=""
        className="relative flex-1 min-w-0 min-h-0 overflow-hidden bg-ink-0"
        role="status"
        aria-busy="true"
        aria-label="Loading your notes"
      >
        <NotesSkeleton clovOpen={false} hold />
      </div>
    </FullHeightScreen>
  );
}
