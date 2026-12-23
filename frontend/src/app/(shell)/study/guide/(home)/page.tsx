import { Suspense } from "react";

import { GuidesHome } from "@/components/studyGuide/home/GuidesHome";
import { GuidesHomeSkeleton } from "@/components/studyGuide/home/GuidesHomeSkeleton";

/**
 * The Study guides page. `GuidesHome` reads its entry params (`?course=`,
 * `?saved=1`, `?assignment=`, `?semester=`) off `useSearchParams`, which App
 * Router requires to sit under a Suspense boundary (the convention `/quiz`
 * and `/dashboard` follow). In the (home) route group so its loading.tsx wraps
 * /study/guide alone, not a guide's reader under it.
 */
export default function StudyGuidesPage() {
  return (
    <Suspense fallback={<GuidesHomeSkeleton />}>
      <GuidesHome />
    </Suspense>
  );
}
