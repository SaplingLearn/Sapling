import React from "react";

import { FullHeightScreen } from "../FullHeightScreen";
import { SkeletonBlock as B } from "../SkeletonBlock";
import { TopBar } from "../TopBar";
import styles from "./Tree.module.css";
import s from "./TreeSkeleton.module.css";

/**
 * The knowledge graph's area while the concepts load (Tree.tsx): faint
 * course groups where the graph will draw (a larger course node with its
 * concepts loosely around it, never a ring), the course key top-left, and
 * the Fullscreen button with the zoom stack under it top-right — the
 * controls the loaded graph puts in the same corners.
 */
export function TreeGraphSkeleton() {
  return (
    <div className={s.graph} role="status" aria-busy="true" aria-label="Loading your knowledge tree" data-testid="tree-graph-skeleton">
      {Array.from({ length: 12 }, (_, i) => (
        <B key={i} className={s.node} />
      ))}
      <div className={s.key}>
        {Array.from({ length: 3 }, (_, i) => (
          <div key={i} className={s.keyRow}>
            <B className={s.dot} />
            <B className={s.keyCode} />
          </div>
        ))}
      </div>
      <B className={s.fullscreen} />
      <B className={s.zoom} />
    </div>
  );
}

/**
 * The Tree before its page has mounted (the route's loading.tsx): the same
 * TopBar, the toolbar with its search field and the five mastery pills as
 * placeholders, and the graph's skeleton in the graph row.
 */
export function TreeLoading() {
  return (
    <FullHeightScreen className={styles.root}>
      <TopBar
        title="Your Knowledge Tree"
        subtitle="The living map of what you've learned, organized by course."
      />
      <div className={styles.toolbar}>
        <div className={styles.search}>
          <B className={s.search} />
        </div>
        <div className={`${styles.pillsSlot} ${s.pills}`}>
          {Array.from({ length: 5 }, (_, i) => (
            <B key={i} className={s.pill} />
          ))}
        </div>
      </div>
      <div className={styles.graphRow}>
        <div className={styles.graphArea}>
          <TreeGraphSkeleton />
        </div>
      </div>
    </FullHeightScreen>
  );
}
