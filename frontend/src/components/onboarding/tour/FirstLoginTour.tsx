"use client";

import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useFlagMap } from "@/context/FlagsContext";
import { useUser } from "@/context/UserContext";
import { getCourses } from "@/lib/api";
import { CALENDAR_ERROR_PARAM } from "@/lib/calendarConnect";
import { emptyTour, parseTour, PRODUCT_TOUR_FLAG, readTour, saveTour, subscribeTour } from "./productTour";
import { buildTourSteps, resumeTourIndex, TOUR_PAGES, type TourStep } from "./tourPages";
import { CalendarTourContext, LibraryDocumentTourContext, TourNavigationContext } from "./tourNavigation";
import { TourIntro } from "./TourIntro";
import { TourPopup } from "./TourPopup";

function useTourCourses(userId: string, active: boolean) {
  const [result, setResult] = useState<{ userId: string; codes: string[] }>();
  useEffect(() => {
    if (!active || !userId) return;
    let current = true;
    void getCourses(userId).then(({ courses }) => {
      const codes = [...new Set(courses.map(course => course.course_code).filter(Boolean))].slice(0, 3);
      if (current) setResult({ userId, codes });
    }).catch(() => {});
    return () => { current = false; };
  }, [active, userId]);
  return result?.userId === userId ? result.codes : [];
}

// Let Calendar show its own connection result before the welcome overlay.
const CALENDAR_NOTICE_MS = 5000;

function useCalendarHandoff(path: string | null, search: URLSearchParams | null) {
  const callback = path === "/calendar"
    && (search?.get("connected") === "true" || Boolean(search?.get(CALENDAR_ERROR_PARAM)));
  const [showNoticeFirst, setShowNoticeFirst] = useState(callback);
  useEffect(() => {
    if (!showNoticeFirst || callback) return;
    const timer = window.setTimeout(() => setShowNoticeFirst(false), CALENDAR_NOTICE_MS);
    return () => window.clearTimeout(timer);
  }, [callback, showNoticeFirst]);
  return path === "/calendar" && (callback || showNoticeFirst);
}

function tourPractice(step: TourStep | undefined, pathname: string | null) {
  const libraryPractice = step?.id === "library-documents" && pathname === step.path;
  const calendarPractice = step?.path === "/calendar" && pathname === step.path;
  return {
    libraryPractice,
    calendarPractice,
    interactive: Boolean(step?.practice && pathname === step.path),
  };
}

function tourPresentation(steps: TourStep[], index: number, codes: string[]) {
  const step = steps[index];
  const destination = step?.kind === "handoff" ? step.destination : null;
  const pageSteps = steps.filter(item => item.path === step?.path && item.kind === "feature");
  const pageIndex = pageSteps.findIndex(item => item.id === step?.id);
  const previous = steps[index - 1];
  const next = steps[index + 1];
  const courseSummary = (step?.id === "library-organize" || step?.id === "calendar-courses") && codes.length
    ? `Your courses include ${new Intl.ListFormat("en").format(codes)}.` : undefined;
  return { destination, pageSteps, pageIndex, previous, next, courseSummary };
}

function useTourRoute({
  active, step, savedStep, savedReturnTo, returnTo, pathname, userId,
}: {
  active: boolean;
  step: TourStep | undefined;
  savedStep: string | undefined;
  savedReturnTo: string | undefined;
  returnTo: string;
  pathname: string | null;
  userId: string;
}) {
  const router = useRouter();
  const stepId = step?.id;
  const stepPath = step?.path;
  useEffect(() => {
    if (!active) return;
    if (!stepId || !stepPath) {
      saveTour(userId, { step: "done" });
      if (pathname !== returnTo) router.replace(returnTo);
      return;
    }
    if (savedStep !== stepId || !savedReturnTo) saveTour(userId, { step: stepId, returnTo });
    if (pathname !== stepPath) router.replace(stepPath);
  }, [active, stepId, stepPath, savedStep, savedReturnTo, pathname, router, userId, returnTo]);
}

function resolveOffer(savedStep: string | undefined, pathname: string | null, calendarHandoff: boolean) {
  const awaitingChoice = savedStep === "start" || savedStep === "intro";
  // Leave Gradebook usable for the Gradescope handoff before offering the tour.
  const locationAllowsIntro = !calendarHandoff
    && (pathname !== "/gradebook" || savedStep === "intro");
  return { awaitingChoice, locationAllowsIntro };
}

function isEligibleForTour(
  account: ReturnType<typeof useUser>,
  { flags, ready }: ReturnType<typeof useFlagMap>,
) {
  return ready && flags[PRODUCT_TOUR_FLAG] === "on" && account.userReady
    && account.isAuthenticated && account.onboardingCompleted === true;
}

export function FirstLoginTour({ children }: { children: ReactNode }) {
  const account = useUser();
  const { userId, userName } = account;
  const flagState = useFlagMap();
  const { flags } = flagState;
  const pathname = usePathname();
  const search = useSearchParams();
  const router = useRouter();
  const calendarHandoff = useCalendarHandoff(pathname, search);
  const raw = useSyncExternalStore(subscribeTour, () => readTour(userId), emptyTour);
  const progress = parseTour(raw);
  const eligible = isEligibleForTour(account, flagState);
  const savedStep = progress?.step;
  const pending = eligible && Boolean(savedStep) && savedStep !== "done";
  const { awaitingChoice, locationAllowsIntro } = resolveOffer(savedStep, pathname, calendarHandoff);
  const steps = buildTourSteps(TOUR_PAGES, flags);
  const active = pending && !awaitingChoice;
  const index = active ? resumeTourIndex(steps, savedStep) : -1;
  const step = steps[index];
  const returnTo = progress?.returnTo ?? pathname ?? "/dashboard";
  const { libraryPractice, calendarPractice, interactive } = tourPractice(step, pathname);
  const intro = pending && awaitingChoice && steps.length > 0 && locationAllowsIntro;
  const courseCodes = useTourCourses(userId, Boolean(step));
  useTourRoute({ active, step, savedStep, savedReturnTo: progress?.returnTo, returnTo, pathname, userId });

  function finish() {
    saveTour(userId, { step: "done" });
    if (step && pathname !== returnTo) router.replace(returnTo);
  }

  function begin() {
    const first = steps[0];
    if (first) saveTour(userId, { step: first.id, returnTo });
  }

  const { destination, pageSteps, pageIndex, previous, next, courseSummary } = tourPresentation(steps, index, courseCodes);

  function advance() {
    if (next) saveTour(userId, { step: next.id, returnTo });
    else finish();
  }

  return (
    <>
      <TourNavigationContext.Provider value={destination}>
        <LibraryDocumentTourContext.Provider value={libraryPractice}>
          <CalendarTourContext.Provider value={calendarPractice}>
            <div data-product-tour-app="" inert={Boolean((step && !interactive) || intro)}>{children}</div>
          </CalendarTourContext.Provider>
        </LibraryDocumentTourContext.Provider>
      </TourNavigationContext.Provider>
      {intro && (
        <TourIntro firstName={userName?.trim().split(/\s+/)[0]}
          replay={savedStep === "intro"}
          onStart={begin} onSkip={finish} />
      )}
      {step && (
        <TourPopup step={step} index={pageIndex} total={pageSteps.length} pageReady={pathname === step.path}
          last={!next} courseSummary={courseSummary} interactive={interactive}
          onBack={previous?.path === step.path ? () => saveTour(userId, { step: previous.id, returnTo }) : undefined}
          onNext={advance} onSkip={finish} />
      )}
    </>
  );
}
