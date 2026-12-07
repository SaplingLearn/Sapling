import { Suspense } from "react";
import { Social } from "@/components/screens/Social";
import { SocialLoading } from "@/components/screens/SocialSkeleton";

export default function SocialPage() {
  return (
    <Suspense fallback={<SocialLoading />}>
      <Social />
    </Suspense>
  );
}
