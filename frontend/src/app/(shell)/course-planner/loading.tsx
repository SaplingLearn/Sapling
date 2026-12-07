import { FullHeightScreen } from "@/components/FullHeightScreen";
import { SkeletonBlock as B } from "@/components/SkeletonBlock";
import { TopBar } from "@/components/TopBar";
import styles from "./loading.module.css";

// The Course Planner's first paint (page.tsx is a static "coming soon"
// screen): its TopBar, and the pill, title and two lines centred where the
// page puts them, rather than the shell's generic skeleton.
export default function Loading() {
  return (
    <FullHeightScreen>
      <TopBar title="Course Planner" />
      <main
        className={styles.body}
        role="status"
        aria-busy="true"
        aria-label="Loading the course planner"
        data-testid="course-planner-skeleton"
      >
        <B className={styles.pill} />
        <B className={styles.title} />
        <div className={styles.copy}>
          <B className={styles.line} />
          <B className={styles.lineEnd} />
        </div>
      </main>
    </FullHeightScreen>
  );
}
