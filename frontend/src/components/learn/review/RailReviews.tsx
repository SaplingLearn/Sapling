"use client";
// Study's Review box: the learning loop's Review queue and the retention
// check as one box among the Study tools, drawn as Quiz and Flashcards are
// (owner, 2026-12-10: the two rows it replaces sat apart from the tools).
// Titled with what is due; its two buttons each open their own component in
// the hub's modal (StudyModal), so the hub keeps its layout.
// The Review row's count is the Tutor's (due cards and checks,
// new cards aside), so both places say the same number; the retention row says
// "Ready" when a check is due and still opens when none is (it says so).
import React, { useCallback, useEffect, useState } from "react";
import { getReviewSummary, type EnrolledCourse } from "@/lib/api";
import { useRetentionDue } from "@/context/RetentionDueContext";
import { useUser } from "@/context/UserContext";
import { LEARNING_COPY } from "@/lib/learningCopy";
import { REVIEW_LOOK } from "../../study/hubUi";
import { quickReviewEstimate } from "../../study/hubModel";
import { StudyModal } from "../../study/StudyModal";
import { TileAction, TileBox, TileHeader } from "../../study/tiles/tileParts";
import { RetentionCheck } from "../RetentionCheck";
import { ReviewSlot } from "./ReviewSlot";

// In the modal the queue's and the check's own card frames go (the modal is
// the card), and so does their own scrolling: the modal scrolls, and a scroll
// box here would clip the focus ring of a field at its edge.
const SHEET = "[&_.card]:border-0 [&_.card]:bg-transparent [&_.card]:p-0 [&_.card]:shadow-none [&_.card]:max-h-none [&_.card]:overflow-visible";
export const RAIL_COPY = {
  retention: "Retention check",
  ready: "A check is ready",
  notDue: "None due yet",
  caughtUp: "All caught up",
} as const;

/** The box's title: how many are due ("1 review due"), else that none are. */
export const reviewTitle = (count: number | null) =>
  count && count > 0 ? `${count} ${count === 1 ? "review" : "reviews"} due` : RAIL_COPY.caughtUp;

/** The hairline row's line, like the Quiz box's "Last quiz". */
const ROW = "flex items-center gap-2.5 border-t border-border pt-2.5 text-text";
const noNavigate = () => {};

/** The Review row's count, as the Tutor's sidebar counts it; null unknown. */
function useDueCount(userId: string) {
  const [count, setCount] = useState<number | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!userId) return;
    let live = true;
    getReviewSummary(userId)
      .then((r) => { if (live) setCount(Math.max(0, (r.due?.flashcard ?? 0) + (r.due?.check ?? 0) - (r.new ?? 0))); })
      .catch(() => { if (live) setCount(null); });
    return () => { live = false; };
  }, [userId, tick]);
  return { count, refresh: useCallback(() => setTick((t) => t + 1), []) };
}

export function RailReviews({ courses, retentionCourse, box = true }: {
  courses: EnrolledCourse[];
  /** false: no box, only the two modals, so `?retention-course=` still opens
   *  the check (the hub with a course, owner 2026-12-10: no Review box). */
  box?: boolean;
  /** `?retention-course=` (the Study deep link): opens the check on that course. */
  retentionCourse: string;
}) {
  const { userId } = useUser();
  const { count, refresh } = useDueCount(userId);
  const { courseIds: dueCourses, refresh: refreshRetention } = useRetentionDue();
  // The deep link opens the retention check at once, as it opened the old card.
  const [open, setOpen] = useState<"review" | "retention" | null>(retentionCourse ? "retention" : null);
  const close = () => {
    setOpen(null);
    refresh(); // what was answered leaves the count
    refreshRetention();
  };

  const retentionReady = dueCourses.length > 0;
  const due = (count ?? 0) > 0;
  const headingId = React.useId();
  return (
    <>
      {box && <TileBox labelledBy={headingId} testId="study-reviews">
        <TileHeader look={REVIEW_LOOK} title={LEARNING_COPY.review} headingId={headingId} />
        <p className="h-sans m-0 mt-1 text-xl text-text">{reviewTitle(count)}</p>
        <p className="m-0 text-sm text-text-muted">
          {due
            ? <><span data-testid="study-rail-review-count">{quickReviewEstimate(count ?? 0)}</span> · cards and checks</>
            : "Nothing is due right now"}
        </p>
        <div className={ROW}>
          <span className="min-w-0 flex-1">
            <span className="block text-xs text-text-muted">{RAIL_COPY.retention}</span>
            {retentionReady
              ? <span className="block truncate text-md font-semibold" data-testid="study-rail-retention-ready">{RAIL_COPY.ready}</span>
              : <span className="block truncate text-md font-semibold">{RAIL_COPY.notDue}</span>}
          </span>
        </div>
        <div className="mt-auto flex flex-wrap gap-2 pt-1.5">
          <TileAction primary link={{ label: LEARNING_COPY.review, onClick: () => setOpen("review"), testId: "study-rail-review" }} onNavigate={noNavigate} />
          <TileAction link={{ label: RAIL_COPY.retention, onClick: () => setOpen("retention"), testId: "study-rail-retention" }} onNavigate={noNavigate} />
        </div>
      </TileBox>}
      <StudyModal open={open === "review"} onClose={close} label={LEARNING_COPY.review} width={640} maxHeight={760} top={72} gap={0}>
        <div className={SHEET}><ReviewSlot userId={userId} courses={courses} /></div>
      </StudyModal>
      <StudyModal open={open === "retention"} onClose={close} label={RAIL_COPY.retention} width={640} maxHeight={760} top={72} gap={0}>
        <div className={SHEET}>
          <RetentionCheck key={userId} userId={userId} courses={courses} initialCourseId={retentionCourse || dueCourses[0] || ""} />
        </div>
      </StudyModal>
    </>
  );
}
