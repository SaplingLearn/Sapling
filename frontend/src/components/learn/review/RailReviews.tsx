"use client";
// Study's rail entries for the learning loop's Review queue and the retention
// check: two compact rows in Quick Reviews' place and style (owner,
// 2026-12-01: one review row, titled with what is due), each opening its
// own component in the hub's modal (StudyModal), so the hub keeps its layout.
// The Review row's count is the Tutor's (due cards and checks,
// new cards aside), so both places say the same number; the retention row says
// "Ready" when a check is due and still opens when none is (it says so).
import React, { useCallback, useEffect, useState } from "react";
import { getReviewSummary, type EnrolledCourse } from "@/lib/api";
import { useRetentionDue } from "@/context/RetentionDueContext";
import { useUser } from "@/context/UserContext";
import { LEARNING_COPY } from "@/lib/learningCopy";
import { Icon } from "../../Icon";
import { CardsIcon } from "../../study/hubUi";
import { quickReviewEstimate } from "../../study/hubModel";
import { StudyModal } from "../../study/StudyModal";
import q from "../../study/QuickReviews.module.css";
import { RetentionCheck } from "../RetentionCheck";
import { ReviewSlot } from "./ReviewSlot";
import { cn } from "@/lib/cn";
import { Chip } from "@/components/ui";

// In the modal the queue's and the check's own card frames go (the modal is
// the card), and so does their own scrolling: the modal scrolls, and a scroll
// box here would clip the focus ring of a field at its edge.
const SHEET = "[&_.card]:border-0 [&_.card]:bg-transparent [&_.card]:p-0 [&_.card]:shadow-none [&_.card]:max-h-none [&_.card]:overflow-visible";
// The retention row reads quieter than Review: the panel's ground, not the
// info wash.
const QUIET = "border border-border bg-bg-panel";

export const RAIL_COPY = {
  retention: "Retention check",
  ready: "Ready",
} as const;

/** The row's title: how many are due ("1 review due"), else just Review. */
export const reviewTitle = (count: number | null) =>
  count && count > 0 ? `${count} ${count === 1 ? "review" : "reviews"} due` : LEARNING_COPY.review;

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

export function RailReviews({ courses, retentionCourse }: {
  courses: EnrolledCourse[];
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
  return (
    <div className="flex flex-col gap-3" data-testid="study-reviews">
      <button type="button" className={q.row} onClick={() => setOpen("review")} aria-haspopup="dialog" data-testid="study-rail-review">
        <span aria-hidden="true" className={q.glyph}><CardsIcon size={21} /></span>
        <span className={q.title}>{reviewTitle(count)}</span>
        {(count ?? 0) > 0 && (
          <Chip className={q.estimate} data-testid="study-rail-review-count">
            {quickReviewEstimate(count ?? 0)}<Icon name="chev" size={12} />
          </Chip>
        )}
      </button>
      <button type="button" className={cn(q.row, QUIET)} onClick={() => setOpen("retention")} aria-haspopup="dialog" data-testid="study-rail-retention">
        <span aria-hidden="true" className={cn(q.glyph, "text-text")}><Icon name="cal" size={18} /></span>
        <span className={cn(q.title, "text-text")}>{RAIL_COPY.retention}</span>
        {retentionReady && (
          <Chip className={cn(q.estimate, "bg-brand-forest")} data-testid="study-rail-retention-ready">
            {RAIL_COPY.ready}<Icon name="chev" size={12} />
          </Chip>
        )}
      </button>
      <StudyModal open={open === "review"} onClose={close} label={LEARNING_COPY.review} width={640} maxHeight={760} top={72} gap={0}>
        <div className={SHEET}><ReviewSlot userId={userId} courses={courses} /></div>
      </StudyModal>
      <StudyModal open={open === "retention"} onClose={close} label={RAIL_COPY.retention} width={640} maxHeight={760} top={72} gap={0}>
        <div className={SHEET}>
          <RetentionCheck key={userId} userId={userId} courses={courses} initialCourseId={retentionCourse || dueCourses[0] || ""} />
        </div>
      </StudyModal>
    </div>
  );
}
