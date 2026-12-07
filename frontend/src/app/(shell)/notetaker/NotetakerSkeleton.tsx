import React from "react";

import { SkeletonBlock as B } from "@/components/SkeletonBlock";
import {
  editorFrameStyle,
  layoutRowStyle,
  noteDetailRailStyle,
  notesListRailStyle,
} from "@/lib/notes/notetakerLayout";
import styles from "./notetaker.module.css";
import s from "./NotetakerSkeleton.module.css";

/**
 * The notetaker while the notes load (page.tsx) and before the page has
 * mounted (loading.tsx): the editor layout's three columns, in the page's own
 * rails and classes — the notes list (its head with the count, search and
 * course chips, a few note rows, New note), the editor (title, body lines,
 * the save-status foot), and the detail rail's four cards (Linked concepts,
 * Tags, Sapling actions, Note info).
 */
export function NotetakerSkeleton() {
  return (
    <div
      className={styles.screen}
      role="status"
      aria-busy="true"
      aria-label="Loading your notes"
      data-testid="notetaker-skeleton"
    >
      <div style={layoutRowStyle(false)}>
        <div style={notesListRailStyle(false)}>
          <div className={`card ${styles.listCard}`}>
            <div className={styles.listHead}>
              <div className={styles.listTitleRow}>
                <B className={s.label} />
                <B className={s.count} />
              </div>
              <B className={s.search} />
              <div className={styles.chips}>
                {Array.from({ length: 3 }, (_, i) => (
                  <B key={i} className={s.chip} />
                ))}
              </div>
            </div>
            <div className={styles.listScroll}>
              {Array.from({ length: 6 }, (_, i) => (
                <div key={i} className={styles.noteRow}>
                  <B className={s.noteTitle} />
                  <div className={styles.noteMeta}>
                    <B className={s.dot} />
                    <B className={s.noteMeta} />
                  </div>
                </div>
              ))}
            </div>
            <div className={styles.listFoot}>
              <B className={s.button} />
            </div>
          </div>
        </div>

        <div className={styles.editorSlot}>
          <div style={editorFrameStyle(false)}>
            <div className={styles.editor}>
              <div className={styles.editorHead}>
                <B className={s.title} />
                <B className={s.iconBtn} />
              </div>
              <div className={styles.editorBody}>
                {Array.from({ length: 7 }, (_, i) => (
                  <B key={i} className={s.line} />
                ))}
              </div>
              <div className={styles.editorFoot}>
                <B className={s.footLeft} />
                <B className={s.footRight} />
              </div>
            </div>
          </div>
        </div>

        <div style={noteDetailRailStyle(false)}>
          <div className={styles.detail}>
            <div className={`card ${styles.detailCard}`}>
              <B className={`${s.label} ${styles.cardLabel}`} />
              <div className={styles.stack}>
                <B className={s.row} />
                <B className={s.row} />
              </div>
              <B className={s.cardAction} />
            </div>
            <div className={`card ${styles.detailCard}`}>
              <B className={`${s.label} ${styles.cardLabel}`} />
              <div className={s.tags}>
                {Array.from({ length: 3 }, (_, i) => (
                  <B key={i} className={s.chip} />
                ))}
              </div>
            </div>
            <div className={`card ${styles.detailCard}`}>
              <B className={`${s.label} ${styles.cardLabel}`} />
              <div className={`${styles.stack} ${styles.stackLoose}`}>
                {Array.from({ length: 4 }, (_, i) => (
                  <B key={i} className={s.row} />
                ))}
              </div>
            </div>
            <div className={`card ${styles.detailCard}`}>
              <B className={`${s.label} ${styles.cardLabel}`} />
              <div className={styles.stack}>
                {Array.from({ length: 3 }, (_, i) => (
                  <B key={i} className={s.info} />
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
