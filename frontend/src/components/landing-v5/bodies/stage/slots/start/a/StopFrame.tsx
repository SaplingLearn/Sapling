'use client';

/**
 * The frame under the rule: one ProductFrame (the kit's surface, lazy
 * mount, one picture with a sentence for a reader who cannot see it) whose
 * component follows the picked stop. Each stop's component is its own chunk;
 * all five are fetched once the frame comes near (it mounts then), so a
 * pick never waits on the network.
 *
 * A pick swaps the component in place, a crossfade: the leaving one fades
 * where it is (--dur, 220 ms) and is gone; the arriving one fades in and
 * rises 8 px (--dur-slow, 420 ms, 60 ms later), both on the page's
 * ease-out, so the new day settles slowly while the old one is already out
 * of the way. Both are absolutely
 * placed in the reserved box, so nothing around the frame moves. A pick
 * mid-swap retargets: the panel on its way out is the one that leaves.
 * A pick from the arrow keys, and every swap under reduced motion, is a cut.
 *
 * On a phone each opened stop has a frame of its own (`compact`), in flow,
 * that takes its component's height.
 */
import dynamic from 'next/dynamic';
import { useEffect, useState, type ComponentType } from 'react';
import { ProductFrame } from '../../../../../kit';
import { STOPS, stopSummary } from '@/lib/landing/slots/start-a/stops';
import type { StopKey } from '@/lib/landing/slots/start-a/term';
import { useThreadMastery } from '@/lib/landing/thread';
import { cn } from '@/lib/cn';
import { FULL_BLEED } from '../../../StageChapter';

type View = ComponentType<{ compact: boolean }>;
const none = () => null;

const VIEWS: Record<StopKey, View> = {
  syllabus: dynamic(() => import('./views/CalendarStop').then((m) => m.CalendarStop), { ssr: false, loading: none }),
  map: dynamic(() => import('./views/MapStop').then((m) => m.MapStop), { ssr: false, loading: none }),
  quizzes: dynamic(() => import('./views/HubStop').then((m) => m.HubStop), { ssr: false, loading: none }),
  guide: dynamic(() => import('./views/GuidesStop').then((m) => m.GuidesStop), { ssr: false, loading: none }),
  finals: dynamic(() => import('./views/DecksStop').then((m) => m.DecksStop), { ssr: false, loading: none }),
};

/** The five chunks, fetched together once (the same modules as VIEWS). */
let fetched = false;
function prefetchStops() {
  if (fetched) return;
  fetched = true;
  void Promise.all([
    import('./views/CalendarStop'),
    import('./views/MapStop'),
    import('./views/HubStop'),
    import('./views/GuidesStop'),
    import('./views/DecksStop'),
  ]).catch(() => {
    fetched = false;
  });
}

/** Fetches the five when it mounts: inside a frame, so when one is near. */
function Prefetch() {
  useEffect(prefetchStops, []);
  return null;
}

/** How long the leaving panel stays: its fade, and a frame to spare. */
const LEAVE_MS = 240;

const ARRIVING =
  'opacity-100 [transition:opacity_var(--dur-slow)_var(--ease-out)_60ms,transform_var(--dur-slow)_var(--ease-out)_60ms] starting:translate-y-2 starting:opacity-0';
const LEAVING = 'pointer-events-none opacity-0 [transition:opacity_var(--dur)_var(--ease-out)]';

/** The picked stop's component, and the one it replaced while it fades
 *  (none on a `cut`: a pick from the keyboard). */
function Panels({ active, cut }: { active: StopKey; cut: boolean }) {
  const [shown, setShown] = useState<{ current: StopKey; leaving: StopKey | null }>({ current: active, leaving: null });
  useEffect(prefetchStops, []);
  // A new pick: the panel showing now becomes the one leaving.
  if (shown.current !== active) setShown({ current: active, leaving: cut ? null : shown.current });
  useEffect(() => {
    if (!shown.leaving) return;
    const t = window.setTimeout(() => setShown((s) => ({ ...s, leaving: null })), LEAVE_MS);
    return () => window.clearTimeout(t);
  }, [shown.leaving]);
  const keys = shown.leaving ? [shown.leaving, shown.current] : [shown.current];
  return keys.map((key) => {
    const View = VIEWS[key];
    const leaving = key !== shown.current;
    return (
      <div
        key={key}
        data-term-panel={key}
        data-leaving={leaving || undefined}
        className={cn('absolute inset-0 overflow-hidden motion-reduce:transition-none', leaving ? LEAVING : !cut && ARRIVING)}
      >
        <View compact={false} />
      </div>
    );
  });
}

/** The wide frame: fixed in size, its component swapped in place. */
export function StopFrame({ active, cut = false }: { active: StopKey; cut?: boolean }) {
  const store = useThreadMastery();
  const stop = STOPS.find((s) => s.key === active) ?? STOPS[0];
  return (
    <ProductFrame
      name={stop.frame}
      summary={stopSummary(active, store)}
      role="illustrative"
      touch="scroll-through"
      reserve="h-[clamp(448px,_52svh,_472px)]"
      className="bg-bg-panel"
      testid="landing-term-frame"
    >
      {() => <Panels active={active} cut={cut} />}
    </ProductFrame>
  );
}

/** Minimum heights for a phone's frame, per stop, so the frame is near its
 *  size before its chunk arrives. The graph's is its height. */
const PHONE_RESERVE: Record<StopKey, string> = {
  syllabus: 'min-h-[360px]',
  map: 'h-[min(400px,_100vw)]',
  quizzes: 'min-h-[540px]',
  guide: 'min-h-[360px]',
  finals: 'min-h-[560px]',
};

/** A phone's frame for one opened stop, in flow, edge to edge. */
export function StopFrameCompact({ stop }: { stop: StopKey }) {
  const store = useThreadMastery();
  const meta = STOPS.find((s) => s.key === stop) ?? STOPS[0];
  const View = VIEWS[stop];
  const fixed = stop === 'map';
  return (
    <ProductFrame
      name={meta.frame}
      summary={stopSummary(stop, store, true)}
      role="illustrative"
      touch="scroll-through"
      size={fixed ? 'fixed' : 'grow'}
      reserve={PHONE_RESERVE[stop]}
      className={cn(FULL_BLEED, 'bg-bg-panel shadow-none')}
      testid={`landing-term-frame-${stop}`}
    >
      {() => (
        <>
          <Prefetch />
          <View compact />
        </>
      )}
    </ProductFrame>
  );
}
