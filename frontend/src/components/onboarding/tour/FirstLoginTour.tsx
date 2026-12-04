"use client";

import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useFlagMap } from "@/context/FlagsContext";
import { useUser } from "@/context/UserContext";
import { CALENDAR_ERROR_PARAM } from "@/lib/calendarConnect";
import { emptyTour, parseTour, PRODUCT_TOUR_FLAG, readTour, saveTour, subscribeTour } from "./productTour";
import { buildTourSteps, resumeTourIndex, TOUR_PAGES, type TourStep } from "./tourPages";
import { ActiveTourPathContext, LibraryDocumentTourContext, TourNavigationContext } from "./tourNavigation";
import { TourIntro } from "./TourIntro";
import { TourPopup } from "./TourPopup";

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

function isPracticeStep(step: TourStep | undefined, pathname: string | null) {
  return Boolean(step?.practice && pathname === step.path);
}

function activeTourPath(step: TourStep | undefined, intro: boolean, pathname: string | null) {
  return step?.path ?? (intro ? pathname : null);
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
  const interactive = isPracticeStep(step, pathname);
  const intro = pending && awaitingChoice && steps.length > 0 && locationAllowsIntro;
  useTourRoute({ active, step, savedStep, savedReturnTo: progress?.returnTo, returnTo, pathname, userId });

  function finish() {
    saveTour(userId, { step: "done" });
    if (step && pathname !== returnTo) router.replace(returnTo);
  }

  function begin() {
    const first = steps[0];
    if (first) saveTour(userId, { step: first.id, returnTo });
  }

  const destination = step?.kind === "handoff" ? step.destination : null;
  const previous = steps[index - 1];
  const next = steps[index + 1];

  function advance() {
    if (next) saveTour(userId, { step: next.id, returnTo });
    else finish();
  }

  return (
    <>
      <TourNavigationContext.Provider value={destination}>
        <LibraryDocumentTourContext.Provider value={interactive && pathname === "/library"}>
          <ActiveTourPathContext.Provider value={activeTourPath(step, intro, pathname)}>
            <div data-product-tour-app="" inert={Boolean((step && !interactive) || intro)}>{children}</div>
          </ActiveTourPathContext.Provider>
        </LibraryDocumentTourContext.Provider>
      </TourNavigationContext.Provider>
      {intro && (
        <TourIntro firstName={userName?.trim().split(/\s+/)[0]}
          replay={savedStep === "intro"}
          onStart={begin} onSkip={finish} />
      )}
      {step && (
        <TourPopup step={step} index={index} total={steps.length} pageReady={pathname === step.path}
          last={!next} interactive={interactive}
          onBack={previous?.path === step.path ? () => saveTour(userId, { step: previous.id, returnTo }) : undefined}
          onNext={advance} onSkip={finish} />
      )}
    </>
  );
}
