'use client';

import { SegmentedControl } from '@/components/ui';
import { LOOKS, type LandingLook } from '@/lib/landing/look';

/**
 * Picks the landing's look while we decide between them (lib/landing/look.ts):
 * the cool green it shipped with, or the app's warm paper. Pinned to the
 * corner, under the feature lab's overlay.
 */
export function LookSwitcher({ look, onChange }: { look: LandingLook; onChange: (l: LandingLook) => void }) {
  return (
    <div
      data-testid="landing-look-switcher"
      className="fixed bottom-4 right-4 z-70 flex items-center gap-3 rounded-md border border-border bg-bg-panel py-2 px-3 shadow-md"
    >
      <span id="landing-look-label" className="font-sans text-sm text-text-muted">Look</span>
      <SegmentedControl
        options={[...LOOKS]}
        value={look}
        onChange={onChange}
        labelledBy="landing-look-label"
        testid="landing-look"
      />
    </div>
  );
}
