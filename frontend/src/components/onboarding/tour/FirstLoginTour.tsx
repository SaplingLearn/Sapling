"use client";

import { useEffect, useSyncExternalStore, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useFlagMap } from "@/context/FlagsContext";
import { useUser } from "@/context/UserContext";
import { emptyTour, parseTour, readTour, saveTour, subscribeTour } from "./productTour";
import { buildTourSteps, resumeTourIndex, TOUR_PAGES } from "./tourPages";
import { TourNavigationContext } from "./tourNavigation";
import { TourPopup } from "./TourPopup";

export function FirstLoginTour({ children }: { children: ReactNode }) {
  const { userId, userReady, isAuthenticated, onboardingCompleted } = useUser();
  const { flags, ready } = useFlagMap();
  const pathname = usePathname();
  const router = useRouter();
  const raw = useSyncExternalStore(subscribeTour, () => readTour(userId), emptyTour);
  const progress = parseTour(raw);
  const eligible = userReady && isAuthenticated && onboardingCompleted === true;
  const steps = buildTourSteps(TOUR_PAGES, flags);
  const pending = eligible && progress !== null && progress.step !== "done";
  const index = resumeTourIndex(steps, progress?.step);
  const step = pending && ready ? steps[index] : undefined;
  const returnTo = progress?.returnTo ?? (pathname === "/gradebook" ? "/gradebook" : "/dashboard");

  const stepId = step?.id;
  const stepPath = step?.path;

  useEffect(() => {
    if (!pending || !ready) return;
    if (!stepId || !stepPath) {
      saveTour(userId, { step: "done" });
      if (pathname !== returnTo) router.replace(returnTo);
      return;
    }
    if (progress?.step !== stepId || !progress.returnTo) {
      saveTour(userId, { step: stepId, returnTo });
    }
    if (pathname !== stepPath) router.replace(stepPath);
  }, [pending, ready, stepId, stepPath, progress?.step, progress?.returnTo, pathname, router, userId, returnTo]);

  function finish() {
    saveTour(userId, { step: "done" });
    if (pathname !== returnTo) router.replace(returnTo);
  }

  const destination = step?.kind === "handoff" ? step.destination : null;
  const pageSteps = steps.filter(item => item.path === step?.path && item.kind === "feature");
  const pageIndex = pageSteps.findIndex(item => item.id === step?.id);
  const previous = steps[index - 1];
  const next = steps[index + 1];

  function advance() {
    if (next) saveTour(userId, { step: next.id, returnTo });
    else finish();
  }

  return (
    <>
      <TourNavigationContext.Provider value={destination}>
        <div data-product-tour-app="" inert={Boolean(step)}>{children}</div>
      </TourNavigationContext.Provider>
      {step && (
        <TourPopup step={step} index={pageIndex} total={pageSteps.length} pageReady={pathname === step.path}
          last={!next}
          onBack={previous?.path === step.path ? () => saveTour(userId, { step: previous.id, returnTo }) : undefined}
          onNext={advance}
          onSkip={finish} />
      )}
    </>
  );
}
