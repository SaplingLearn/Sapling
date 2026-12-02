import React, { Suspense } from "react";
import { ShellFrame } from "@/components/ShellFrame";
import { FirstLoginTour } from "@/components/onboarding/tour/FirstLoginTour";
import { OnboardingGate } from "@/components/OnboardingGate";

export default function ShellLayout({ children }: { children: React.ReactNode }) {
  // A student who hasn't finished onboarding is sent there from every app page.
  return (
    <OnboardingGate>
      <Suspense fallback={<ShellFrame>{children}</ShellFrame>}>
        <FirstLoginTour><ShellFrame>{children}</ShellFrame></FirstLoginTour>
      </Suspense>
    </OnboardingGate>
  );
}
