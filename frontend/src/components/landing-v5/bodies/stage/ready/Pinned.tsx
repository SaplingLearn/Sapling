'use client';

/**
 * The section pinned: one sticky screen while the page scrolls 0.95
 * screens (a phone: 0.82), the words in the Stage's column and one frame
 * beside them (a phone: the words over the frame). In the frame:
 *
 *   map      MA 242's map, in the top of the frame (MapLayer)
 *   panel    low in the frame: the guide's real bar, its caption under it;
 *            once the bar is real it rises to the middle of the frame (the
 *            assembly), where the section ends
 *   puppets  four shapes, one per concept of the Exam 2 guide, each with a
 *            copy of its node's outline, that carry the node into its
 *            segment of the bar; and the four names, copies of the map's
 *            own labels, that ride with them and stay under the bar
 *
 * Every frame is painted from the scroll alone (useScene → painter), so the
 * page scrolled back plays it backwards, and nothing re-renders as it plays.
 *
 * Wide (a laptop's "after" layout, `wide`): no column. The words are a
 * header across the page's measure (the statement and the exam's chip on
 * the left, the sentence on the right, the label slot a row of two steps
 * under the statement), and the stage under it runs the same width on the
 * frame's paper, no border: the map over all of it, centred; the bar the
 * stage's width, under the map, then in the middle of the stage.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { WRAP } from '@/components/landing-v5/kit';
import { tierLabel, tierText } from '@/components/studyGuide/shared/tiers';
import { THREAD_COURSE_ID, useThreadMastery } from '@/lib/landing/thread';
import { cn } from '@/lib/cn';
import { GuidePanel, masteredOf, useStageGuide } from './GuideLayer';
import { MapLayer } from './MapLayer';
import { createPainter, type ManyParts, type OnePart } from './painter';
import { useNear } from './useNear';
import { useScene } from './useScene';
import { ExamChip, Label, Sentence, Statement, Steps, TITLE_ID } from './Words';

/** The Stage's grid (bodies/stage/PinnedLoop STAGE_GRID, copied): words
 *  4.5fr | frame 7.5fr, from 1280 px 4fr | 8fr. */
const GRID = 'grid-cols-[minmax(0,_4.5fr)_minmax(0,_7.5fr)] gap-x-14 xl:grid-cols-[minmax(0,_4fr)_minmax(0,_8fr)] xl:gap-x-12';
/** The frame: the Stage frame's surface. */
const FRAME = 'relative isolate min-h-0 overflow-clip rounded-xl border border-border bg-bg-panel';

/** Where each piece sits in the frame, by form: the map over all of the
 *  frame above the bar (so it is drawn as large as the frame allows), the
 *  bar laid out low, under the four nodes (its top at 63%, a phone's at
 *  58%); the painter lifts it to the middle once it is real. */
const PLACE = {
  pin: { map: 'inset-x-0 top-[2%] h-[74%]', panel: 'inset-x-10 top-[63%]' },
  phone: { map: 'inset-x-9 top-[2%] h-[56%] max-[360px]:inset-x-12', panel: 'inset-x-3 top-[58%]' },
};

/** Wide: the stage, on the frame's paper with no border; the map over all
 *  of it; the bar laid out under the map, its top at 67% (under the four
 *  nodes at every height the pin allows), inset about as the split's. */
const WIDE_STAGE = 'relative isolate min-h-0 flex-1 overflow-clip rounded-xl bg-bg-panel';
const WIDE_PLACE = { map: 'inset-0', panel: 'inset-x-[clamp(32px,_3.4vw,_48px)] top-[67%]' };

/** The section's parts, as refs, and one painter over them. */
function useParts(phone: boolean, wide: boolean) {
  const guide = useStageGuide();
  const store = useThreadMastery();
  const sections = guide.content.sections;
  // The guide's order and its mastered section, not its object, decide the
  // painter.
  const key = sections.map((s) => s.concept ?? s.title).join('|');
  const solo = masteredOf(guide).index;
  const painter = useMemo(() => createPainter(key.split('|').map((c) => `${THREAD_COURSE_ID}:${c}`), solo, phone, wide), [key, solo, phone, wide]);
  // A quiz the visitor took re-shares the bar: read its segments again.
  useEffect(() => painter.reset(), [painter, store]);
  const one = (k: OnePart) => (el: HTMLElement | null) => painter.attach(k, el);
  const at = (k: ManyParts, i: number) => (el: Element | null) => painter.attachAt(k, i, el);
  const tiers = sections.map((s) => ({ label: tierLabel(s.tier), color: tierText(s.tier) }));
  return { painter, one, at, tiers };
}

export function Pinned({ phone, wide: asked = false }: { phone: boolean; wide?: boolean }) {
  const wide = asked && !phone;
  const sectionRef = useRef<HTMLElement>(null);
  const outer = useRef<HTMLDivElement>(null);
  const approaching = useNear(sectionRef, '300% 0px');
  const [mapOn, setMapOn] = useState(false);
  if (approaching && !mapOn) setMapOn(true);
  const { painter, one, at, tiers } = useParts(phone, wide);
  useScene(outer, (p) => painter.paint(p), true);

  // The geometry is read off the scroll path: on an idle frame once the map
  // has mounted and settled (it mounts three screens early).
  useEffect(() => {
    if (!mapOn) return;
    let idle = 0;
    const timer = window.setTimeout(() => {
      idle = typeof requestIdleCallback === 'function' ? requestIdleCallback(() => painter.prepare()) : 0;
    }, 2000);
    return () => {
      window.clearTimeout(timer);
      if (idle && typeof cancelIdleCallback === 'function') cancelIdleCallback(idle);
    };
  }, [mapOn, painter]);

  // A frame of a new size: its geometry is read again.
  useEffect(() => {
    const frame = painter.frame();
    if (!frame || typeof ResizeObserver === 'undefined') return;
    let first = true;
    const ro = new ResizeObserver(() => {
      if (first) first = false;
      else painter.reset();
    });
    ro.observe(frame);
    return () => ro.disconnect();
  }, [painter]);

  const place = wide ? WIDE_PLACE : PLACE[phone ? 'phone' : 'pin'];
  const frame = (
    <div ref={one('frame')} className={wide ? WIDE_STAGE : cn(FRAME, phone ? 'mt-4 flex-1 [@media(max-height:720px)]:mt-3' : 'h-full')} data-testid="exam-ready-frame">
      <MapLayer laneRef={one('lane')} on={mapOn} phone={phone} wide={wide} className={cn('absolute', place.map)} />
      <div ref={one('assembly')} className={cn('absolute will-change-transform', place.panel)} data-md-assembly>
        <GuidePanel mode={phone ? 'phone' : 'pin'} wide={wide} panelRef={one('panel')} />
      </div>
      <div aria-hidden className="pointer-events-none absolute inset-0">
        {tiers.map((_, i) => (
          <div key={`p${i}`} ref={at('puppets', i)} className="absolute left-0 top-0 size-0 opacity-0 will-change-transform">
            <div ref={at('bodies', i)} className="absolute inset-0" />
            <svg ref={at('outlines', i)} className="absolute left-0 top-0 size-px overflow-visible" />
          </div>
        ))}
        {tiers.map((t, i) => (
          <div key={`n${i}`} ref={at('names', i)} className="absolute left-0 top-0 opacity-0 will-change-transform">
            <svg ref={at('nameArt', i)} className="absolute left-0 top-0 size-px overflow-visible" />
            <span
              ref={at('tiers', i)}
              className="absolute left-0 top-full mt-0.5 whitespace-nowrap font-sans text-[15px] font-semibold leading-[18px] opacity-0"
              style={{ color: t.color }}
            >
              {t.label}
            </span>
          </div>
        ))}
      </div>
    </div>
  );

  return (
    <section
      ref={sectionRef}
      aria-labelledby={TITLE_ID}
      id="exam-ready" data-testid="landing-exam-ready"
      className={phone ? 'py-[clamp(36px,_6vh,_72px)]' : 'py-[clamp(48px,_8.5vh,_100px)]'}
    >
      <div ref={outer} className={cn('relative', phone ? 'h-[182svh]' : 'h-[195svh]')}>
        {wide ? (
          <div className="sticky top-0 flex h-svh flex-col pb-[clamp(40px,_6svh,_64px)] pt-[clamp(96px,_11svh,_112px)]">
            <div className={cn(WRAP, 'my-auto flex h-full max-h-[880px] min-h-0 flex-col')}>
              <div className="grid grid-cols-[minmax(0,_1fr)_auto] items-end gap-x-12">
                <div className="flex min-w-0 items-center gap-x-5">
                  <Statement className="whitespace-nowrap" />
                  <ExamChip />
                </div>
                <Sentence className="pb-0.5" />
                <Steps className="col-span-2 mt-[clamp(14px,_2.2svh,_22px)]" part={(i) => at('labels', i)} dot={(i) => at('dots', i)} link={(i) => at('links', i)} />
              </div>
              <div className="mt-[clamp(18px,_3svh,_30px)] flex min-h-0 flex-1 flex-col">{frame}</div>
            </div>
          </div>
        ) : phone ? (
          // The site's bar comes back on a scroll up: the words start under it.
          <div className="sticky top-0 flex h-svh flex-col px-4 pb-5 pt-[84px] [@media(max-height:720px)]:pb-4 [@media(max-height:720px)]:pt-[76px]">
            <Statement />
            <ExamChip className="mt-3" />
            <Sentence className="mt-3" />
            {frame}
          </div>
        ) : (
          <div className="sticky top-0 flex h-svh flex-col pb-[clamp(72px,_11svh,_112px)] pt-[clamp(100px,_11svh,_112px)]">
            <div className={cn(WRAP, 'my-auto grid h-full max-h-[820px] min-h-0', GRID)}>
              <div className="flex min-h-0 flex-col pb-8 pt-[clamp(20px,_4.1svh,_40px)]">
                <Statement className="max-w-[13ch]" />
                <ExamChip className="mt-4" />
                <Label className="mt-7" part={(i) => at('labels', i)} />
                <Sentence className="mt-auto" />
              </div>
              {frame}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
