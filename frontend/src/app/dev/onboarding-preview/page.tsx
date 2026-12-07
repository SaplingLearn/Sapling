import { notFound } from "next/navigation";
import OnboardingPreview from "./OnboardingPreview";

// Dev-only sandbox for onboarding: the real screens (components/onboarding/
// Frame.tsx) on sample answers, with every screen and state one click away.
// No sign-in, no backend, nothing saved. 404s in production builds.
export default function OnboardingPreviewPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return <OnboardingPreview />;
}
