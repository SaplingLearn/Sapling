"use client";

/**
 * A document's next steps in the Library's details dialog (W8.1): the drafting
 * status line and the Tree / Quiz links from `libraryNext`, with this student's
 * flags. They lived in the old Library's detail panel; the dialog replaced it.
 */

import { conceptIdsFromNotes, libraryNext } from "@/lib/libraryNext";
import type { Document as Doc } from "@/lib/types";
import { useIsNavHidden } from "@/lib/useNavHidden";

import styles from "./LibraryDocNext.module.css";
import { LibraryNextCtas } from "./LibraryNextCtas";

export function LibraryDocNext({ doc }: { doc: Doc }) {
  const isNavHidden = useIsNavHidden();
  const next = libraryNext({
    courseId: doc.course_id,
    conceptIds: conceptIdsFromNotes(doc.concept_notes),
    conceptCount: doc.concept_notes?.length ?? 0,
    checkItemsStatus: doc.check_items_status ?? null,
    treeHidden: false, // the map is the dashboard's graph, never hidden (#950)
    quizHidden: isNavHidden("/quiz"),
  });
  return (
    <div className={styles.next}>
      <LibraryNextCtas next={next} />
    </div>
  );
}
