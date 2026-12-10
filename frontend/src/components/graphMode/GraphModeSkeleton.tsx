/**
 * Graph Mode while its page loads (`app/(shell)/dashboard/graph/loading.tsx`):
 * the screen's own ground over the whole window, the line the screen itself
 * shows while the map is drawn, and the toolbar's place at the bottom. Without
 * it the dashboard's skeleton (the nearest loading.tsx above) would stand in
 * for Graph Mode.
 */
import { SkeletonBlock } from "@/components/SkeletonBlock";

export function GraphModeSkeleton() {
  return (
    <div
      data-testid="graph-mode-skeleton"
      role="status"
      aria-busy="true"
      aria-label="Loading Graph Mode"
      className="fixed left-0 top-0 z-50 grid h-dvh w-dvw place-items-center bg-bg bg-(image:--gm-stage) text-text"
    >
      <p className="text-md text-text-muted">Drawing your map…</p>
      <SkeletonBlock className="absolute bottom-6 left-1/2 h-11 w-80 -translate-x-1/2 rounded-full" />
    </div>
  );
}
