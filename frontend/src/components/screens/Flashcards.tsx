"use client";
/**
 * Flashcards: pick what to study from the list, then review it with ratings
 * and a 3D flip.
 *
 * The page has three states.
 *
 *   LIST (the default): a Study list page (the Study sidebar beside the
 *   page's header; docs/design/study-redesign/list-pages-spec.md). The cards
 *   due now in a green block, a week of reviews as a chart, and the course's
 *   sets as rows to practice, mix or open. "Make cards" opens the "What do you
 *   want to practice?" prompt in a dialog.
 *
 *   BUILD: the course's concept map (the Study hub's roadmap columns) and a
 *   tray with the options a review starts with. A step entered on purpose:
 *   from "Sort it", a set's Edit, "Merge into one" or "Build a set by hand".
 *   Saving returns to the list; so does "All sets", letting an unsaved
 *   selection go.
 *
 *   REVIEW: the flip card for whatever was chosen (components/flashcards/
 *   review). Its way back goes to where it was started from: the list, or the
 *   builder with the selection as it was.
 *
 * The builder and the review keep the page's own frame (a header with what is
 * being built or reviewed, and the way back); the list sits in the Study
 * shell. The list's pieces live in components/flashcards/home; their rules are
 * pure functions in home/listModel.ts, home/decksModel.ts and
 * home/flashcardsModel.ts. The page's state (which course, what is loaded,
 * which state is open) is home/useFlashcardsPage.ts, over home/pageModel.ts.
 *
 * Deep links:
 *   /flashcards?course=<id>                       the list, on that course
 *   /flashcards?course=<id>&concepts=A|B&start=1  straight into the review of
 *     those concepts (the Study hub's "Flashcards" / "Make Flashcards"). A
 *     concept with no cards gets them generated on arrival. `start` leaves the
 *     URL once acted on, so a reload or a Back never starts a second time.
 *   /flashcards?course=<id>&concepts=A|B          the builder, on those concepts
 *   `return=<path>` (lib/returnTarget.ts): opened from the Tutor, the header
 *     offers the way back there.
 *   `review=1` / `build=1`: a reload inside a review or the builder comes
 *     back to it (review/reviewSession.ts, home/buildSession.ts).
 *
 * The course is the URL's `?course=` (the Study sidebar's course picker
 * rewrites it), scoped to the active term.
 */
import React from "react";
import { motion } from "framer-motion";

import { BackLink } from "../BackLink";
import { ReturnBackLink } from "../ReturnBackLink";
import { AIDisclaimerChip } from "../chat/AIDisclaimerChip";
import { Icon } from "../Icon";
import { Button } from "../ui/Button";
import { StudyListShell, useListShell, type ListShell } from "../study/shell";
import fc from "./Flashcards.module.css";
import { useMotionPresets } from "@/lib/motion";
import { useUser } from "@/context/UserContext";
import { useIsMobile } from "@/lib/useIsMobile";
import { useToolArrival } from "@/lib/toolArrival";
import { useLatestRequest } from "@/lib/useLatestRequest";
import { getDocuments, type EnrolledCourse } from "@/lib/api";
import { plural } from "@/lib/plural";
import { FlashcardImportModal } from "../flashcards/FlashcardImportModal";
import { FlashcardsList, FlashcardsListSkeleton } from "../flashcards/home/FlashcardsList";
import type { Place } from "../flashcards/home/pageModel";
import { SetBuilder } from "../flashcards/home/SetBuilder";
import { useFlashcardsPage, useTermCourses, type FlashcardsPageState } from "../flashcards/home/useFlashcardsPage";
import type { StartProgress } from "../flashcards/home/useStart";
import { Review } from "../flashcards/review/Review";
import rv from "../flashcards/review/review.module.css";
import { ReviewSkeleton } from "../flashcards/review/ReviewSkeleton";
import { studyHref } from "@/lib/toolHrefs";
import { useIsNavHidden } from "@/lib/useNavHidden";

export function Flashcards({
  now,
  random = Math.random,
}: {
  /** Test seam: a fixed "now" for due dates, exam countdowns and the week. */
  now?: Date;
  /** Test seam: the shuffle's random source. */
  random?: () => number;
}) {
  const term = useTermCourses();
  const shell = useListShell({ today: now });
  const page = useFlashcardsPage({ ...term, now, random });
  const onList = page.view.kind === "home" || page.view.kind === "loading" || page.view.kind === "failed";

  return (
    <>
      {onList
        ? <ListPage shell={shell} page={page} courses={term.courses} />
        : <ActivityPage page={page} />}
      {page.crisisDialog}
    </>
  );
}

// ── the list ─────────────────────────────────────────────────────────────────

function ListPage({ shell, page, courses }: { shell: ListShell; page: FlashcardsPageState; courses: EnrolledCourse[] }) {
  const { view, courseId, model } = page;
  // The sidebar's course picker moves the page (and drops a `concepts=` meant
  // for the course that was left).
  const framed = React.useMemo<ListShell>(
    () => ({ ...shell, sidebar: shell.sidebar && { ...shell.sidebar, onPickCourse: page.pick } }),
    [shell, page.pick],
  );
  const meta = view.kind === "home" && page.courseLabel
    ? `${page.courseLabel} · ${plural(model.courseCards.length, "card")}`
    : page.courseLabel || null;
  return (
    <StudyListShell
      shell={framed}
      title="Flashcards"
      meta={meta}
      testId="flashcards-list"
      actions={(
        <>
          <AIDisclaimerChip />
          <ImportAction courses={courses} courseId={courseId} importTopic={page.importTopic} onImported={page.reloadCards} />
          {/* Opened from the Tutor (`?return=`): the way back there. */}
          <ReturnBackLink />
        </>
      )}
    >
      {view.kind === "failed" && <LoadFailed onRetry={page.retry} />}
      {view.kind === "loading" && <FlashcardsListSkeleton />}
      {view.kind === "home" && (
        <FlashcardsList
          // A course's list is its own: what was ticked on one is not carried
          // to the next, and a sort in flight for it is dropped.
          key={courseId}
          courseLabel={page.courseLabel}
          courseId={courseId}
          concepts={page.map.concepts}
          outline={page.map.outline}
          model={model}
          exams={page.exams}
          today={page.today}
          sets={page.sets}
          dispatch={page.dispatch}
          progress={page.progress}
          running={page.running}
          notice={page.notice}
          onPlay={page.playFromHome}
          onPlayDue={page.playDue}
          onBuild={page.openBuild}
        />
      )}
    </StudyListShell>
  );
}

/** Import, in the list's header: the dialog opens on the page's course. */
function ImportAction({ courses, courseId, importTopic, onImported }: {
  courses: EnrolledCourse[];
  courseId: string;
  importTopic: string;
  onImported: () => void;
}) {
  const { userId } = useUser();
  const [open, setOpen] = React.useState(false);
  const library = useLibraryDocuments(userId, open);
  return (
    <>
      <Button size="sm" onClick={() => setOpen(true)} disabled={!userId} data-testid="flashcards-import">
        <Icon name="upload" size={13} /> Import
      </Button>
      <FlashcardImportModal
        open={open}
        onClose={() => setOpen(false)}
        courses={courses}
        defaultCourseId={courseId || courses[0]?.course_id}
        defaultTopic={importTopic}
        documents={library.documents}
        documentsLoading={library.loading}
        onImported={onImported}
      />
    </>
  );
}

type LibraryDocument = { id: string; file_name: string; category?: string };

/**
 * The student's library documents, for the Import dialog's "From library".
 * Read when the dialog is first opened, not with the page: the list carries
 * every document's summary and notes, and most visits never import. One read
 * per student; a failed one is tried again the next time the dialog opens.
 */
function useLibraryDocuments(userId: string, wanted: boolean) {
  const [loaded, setLoaded] = React.useState<{ userId: string; documents: LibraryDocument[] } | null>(null);
  /** The student a read is in flight (or done) for. */
  const asked = React.useRef("");
  const req = useLatestRequest();

  React.useEffect(() => {
    if (!wanted || !userId || asked.current === userId) return;
    asked.current = userId;
    // Not cancelled when the dialog closes: the answer is kept for the next open.
    const run = req.begin();
    getDocuments(userId)
      .then(r => { if (run.isCurrent()) setLoaded({ userId, documents: r.documents || [] }); })
      .catch(() => {
        if (!run.isCurrent()) return;
        asked.current = "";
        setLoaded({ userId, documents: [] });
      });
  }, [wanted, userId, req]);

  const mine = loaded?.userId === userId ? loaded : null;
  return { documents: mine?.documents ?? NO_DOCUMENTS, loading: mine === null };
}

const NO_DOCUMENTS: LibraryDocument[] = [];

// ── the builder and the review ──────────────────────────────────────────────

/** The builder, a review, or a review on its way: the page's own frame. */
function ActivityPage({ page }: { page: FlashcardsPageState }) {
  const isMobile = useIsMobile();
  // `tool-enter`: the Study tools' arrival (components.css). Handed off from
  // the Study hub, it carries on the arrival its skeleton began, or takes
  // nothing once that has played (lib/toolArrival.ts).
  const arrival = useToolArrival("tool-enter");
  return (
    <div className={`${arrival.className} ${fc.page}`} style={arrival.style}>
      <PageHeader isMobile={isMobile} courseId={page.courseId} place={page.place} onBack={page.back} />
      <ActivityBody page={page} />
    </div>
  );
}

function ActivityBody({ page }: { page: FlashcardsPageState }) {
  const { view, courseId, model, exams, sets, draft, dispatch, progress, running, notice } = page;
  const studyHidden = useIsNavHidden()("/study");
  switch (view.kind) {
    case "review":
      return (
        <Review
          deck={view.review.deck}
          accent={page.accent}
          fromHome={view.review.from === "home"}
          onRated={page.markReviewed}
          onDeleted={page.removeFromDeck}
          onAllSets={page.leaveReview}
          initial={page.session.initial}
          onProgress={page.session.onProgress}
          studyHref={studyHidden ? null : studyHref(courseId || null)}
        />
      );
    case "build":
      return (
        <SetBuilder
          // A course's builder is its own.
          key={courseId}
          courseId={courseId}
          hasConcepts={page.map.concepts.length > 0}
          model={model}
          exams={exams}
          sets={sets}
          draft={draft}
          dispatch={dispatch}
          progress={progress}
          running={running}
          notice={notice}
          note={view.build.note}
          onStart={() => { void page.startSelection(); }}
          onSaved={page.closeBuild}
        />
      );
    default:
      return <Arriving progress={progress} />;
  }
}

/**
 * The frame's header: the title, what is being reviewed or built, and the way
 * back. It goes up one level: a review or the builder to the list; a review
 * still on its way (a `start=1` link) to Study, or wherever `?return=` says.
 */
export function PageHeader({ isMobile, courseId, place, onBack }: {
  isMobile: boolean;
  courseId: string;
  /** null while a review is on its way. */
  place: Place | null;
  onBack: () => void;
}) {
  return (
    <header className={fc.head}>
      <h1 className={`h-serif ${fc.title} ${isMobile ? fc.titleMobile : ""}`}>Flashcards</h1>
      {place && <span className={fc.deckName} data-testid="flashcards-deck-name">{place.label}</span>}
      <div className={fc.actions}>
        <AIDisclaimerChip />
        {place
          ? <BackLink label={place.back} ariaLabel={place.backLabel} onClick={onBack} />
          : <ReturnBackLink href={studyHref(courseId || null)} label="Study" />}
      </div>
    </header>
  );
}

// ── between the URL and the review ───────────────────────────────────────────

/** Arrived with `start=1`: the deck is loading, or its cards are being made. */
function Arriving({ progress }: { progress: StartProgress | null }) {
  const m = useMotionPresets();
  if (!progress) return <ReviewSkeleton />;
  return (
    <div className={rv.stage}>
      {/* Replaces the skeleton once the deck is known to be in the making. */}
      <motion.div className={rv.message} role="status" variants={{ hidden: m.fade.initial, shown: m.fade.animate }} initial="hidden" animate="shown" transition={m.fade.transition}>
        <div className={`h-serif ${fc.messageTitle}`}>Making cards for {progress.name}…</div>
        <div className={fc.messageBody}>
          {progress.of > 1 ? `${progress.at} of ${progress.of}. ` : ""}From your course material. Review starts as soon as they&apos;re ready.
        </div>
      </motion.div>
    </div>
  );
}

/** The card list could not be read. Offering the sets now would call every
 *  concept "no cards yet" and generate over a deck that is really there. */
function LoadFailed({ onRetry }: { onRetry: () => void }) {
  const m = useMotionPresets();
  return (
    <div className={rv.stage}>
      <motion.div className={rv.message} role="alert" variants={m.list.item} initial="hidden" animate="shown">
        <div className={`h-sans ${fc.messageTitle} text-xl`}>Couldn&apos;t load your flashcards</div>
        <div className={fc.messageBody}>Check your connection and try again.</div>
        <button type="button" className={`btn btn--primary ${fc.messageAction}`} onClick={onRetry}>Try again</button>
      </motion.div>
    </div>
  );
}
