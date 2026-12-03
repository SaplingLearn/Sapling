"use client";

import { useFlagMap } from "@/context/FlagsContext";
import { useUser } from "@/context/UserContext";
import { Button } from "@/components/ui/Button";
import { PRODUCT_TOUR_FLAG, saveTour } from "./productTour";
import { buildTourSteps, TOUR_PAGES } from "./tourPages";

export function TourReplaySetting() {
  const { flags, ready } = useFlagMap();
  const { userId, onboardingCompleted } = useUser();
  if (!ready || !userId || !onboardingCompleted || flags[PRODUCT_TOUR_FLAG] !== "on"
    || !buildTourSteps(TOUR_PAGES, flags).length) return null;

  return (
    <div className="mx-auto flex max-w-160 flex-wrap items-center justify-between gap-3 border-b border-border py-4">
      <div>
        <div className="text-md font-medium">Product tour</div>
        <p className="mt-0.5 text-sm text-text-dim">Revisit the guided walkthrough.</p>
      </div>
      <Button data-testid="product-tour-replay" onClick={() => saveTour(userId, { step: "intro" })}>
        Replay tour
      </Button>
    </div>
  );
}
