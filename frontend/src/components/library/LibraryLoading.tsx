import React from "react";

import { FullHeightScreen } from "../FullHeightScreen";
import { LibrarySkeleton } from "./LibrarySkeleton";
import styles from "./LibraryLoading.module.css";

/**
 * The Library before its page has mounted (the route's loading.tsx): the
 * page's frame, with the skeleton it opens on over it. The page then mounts
 * the same skeleton and drops it the moment the documents arrive, so the two
 * paints are one. The list view is the default (useLibraryUi).
 */
export function LibraryLoading() {
  return (
    <FullHeightScreen>
      <div className={styles.frame} role="status" aria-busy="true" aria-label="Loading your library">
        <LibrarySkeleton view="list" />
      </div>
    </FullHeightScreen>
  );
}
