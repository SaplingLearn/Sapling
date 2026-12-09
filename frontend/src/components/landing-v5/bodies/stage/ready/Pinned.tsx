'use client';

/**
 * The section pinned: one sticky screen while the page scrolls 1.3
 * screens (a phone: 1.15), the words in the Stage's column and one frame
 * beside them (a phone: the words over the frame). In the frame:
 *
 *   map      MA 242's map, over the frame (MapLayer)
 *   page     the Exam 2 guide in the app's own reader, played as a
 *            recording (GuideRecording), over the frame
 *   puppets  four shapes, one per concept of the Exam 2 guide, each with a
 *            copy of its node's outline, that carry the node into its
 *            segment of the guide's space bar; and the four names, copies
 *            of the map's own labels, that ride with them to the bar's key
 *
 * All three sit in one camera layer that keeps what the morph shows centred
 * in the frame (scene.ts `cameraAt`). Every frame is painted from the
 * scroll alone (useScene → painter), so the page scrolled back plays it
 * backwards, and nothing re-renders as it plays.
 *
 * Wide (a laptop's "after" layout, `wide`): no column. The words are a
 * header across the page's measure (the statement on the left, the
 * sentence on the right, the label slot a row of two steps
 * under the statement), and the stage under it runs the same width on the
 * frame's paper, no border: the map over all of it, centred; the page a
 * column down its middle.
 *
 * The recording is its own chunk, fetched with the map (three screens
 * early). On the frame's top edge Sapling's squirrel reads (Reader).
 */
import dynamic from 'next/dynamic';
import { useEffect, useMemo, useRef, useState } from 'react';
import { WRAP } from '@/components/landing-v5/kit';
import { THREAD_COURSE_ID, useThreadMastery } from '@/lib/landing/thread';
import { cn } from '@/lib/cn';
import { masteredOf, useStageGuide } from './GuideLayer';
import { MapLayer } from './MapLayer';
import { Reader } from './Reader';
import { createPainter, type ManyParts, type OnePart } from './painter';
import { useNear } from './useNear';
import { useScene } from './useScene';
import { Label, Statement, Steps, TITLE_ID } from './Words';

/** The Stage's grid (bodies/stage/PinnedLoop STAGE_GRID, copied): words
 *  4.5fr | frame 7.5fr, from 1280 px 4fr | 8fr. */
const GRID = 'grid-cols-[minmax(0,_4.5fr)_minmax(0,_7.5fr)] gap-x-14 xl:grid-cols-[minmax(0,_4fr)_minmax(0,_8fr)] xl:gap-x-12';
/** The frame: the Stage frame's surface. */
const FRAME = 'relative isolate min-h-0 overflow-clip rounded-xl border border-border bg-bg-panel';

const GuideRecording = dynamic(() => import('./GuideRecording').then((m) => m.GuideRecording), { ssr: false });

/** Where each piece sits in the frame, by form: the map over the frame
 *  (so it is drawn as large as the frame allows), the page over all of it,
 *  scaled down as a recording of a screen is (`zoom`). */
const PLACE = {
  pin: { map: 'inset-x-0 top-[2%] h-[74%]', page: 'inset-0', zoom: '[zoom:0.78]' },
  phone: { map: 'inset-x-9 top-[20%] h-[56%] max-[360px]:inset-x-12', page: 'inset-0', zoom: '[zoom:0.6]' },
};

/** Wide: the stage, on the frame's paper with no border; the map over all
 *  of it; the page a column down its middle, a page's width. */
const WIDE_STAGE = 'relative isolate min-h-0 flex-1 overflow-clip rounded-xl bg-bg-panel';
const WIDE_PLACE = { map: 'inset-0', page: 'inset-y-0 inset-x-[max(0px,_calc(50%_-_470px))]', zoom: '[zoom:0.84]' };

/** A name's halo (the map's, for its links) thins to nothing as it lands
 *  (the painter's --halo). */
const NAME_HALO = '[&_text]:[stroke-width:calc(6px*var(--halo,1))]';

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
  // A quiz the visitor took re-shares the page: read its sections again.
  useEffect(() => painter.reset(), [painter, store]);
  const one = (k: OnePart) => (el: HTMLElement | null) => painter.attach(k, el);
  const at = (k: ManyParts, i: number) => (el: Element | null) => painter.attachAt(k, i, el);
  return { painter, one, at, guide, count: sections.length };
}

export function Pinned({ phone, wide: asked = false }: { phone: boolean; wide?: boolean }) {
  const wide = asked && !phone;
  const sectionRef = useRef<HTMLElement>(null);
  const outer = useRef<HTMLDivElement>(null);
  const approaching = useNear(sectionRef, '300% 0px');
  const [mapOn, setMapOn] = useState(false);
  if (approaching && !mapOn) setMapOn(true);
  const { painter, one, at, guide, count } = useParts(phone, wide);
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
    <div ref={one('frame')} className={wide ? WIDE_STAGE : cn(FRAME, phone ? 'flex-1' : 'h-full')} data-testid="exam-ready-frame">
      <div ref={one('camera')} className="absolute inset-0 will-change-transform">
        <MapLayer laneRef={one('lane')} on={mapOn} phone={phone} wide={wide} className={cn('absolute', place.map)} />
        {mapOn && <GuideRecording guide={guide} rootRef={one('page')} scale={place.zoom} className={cn('absolute opacity-0', place.page)} />}
        <div aria-hidden className="pointer-events-none absolute inset-0">
          {Array.from({ length: count }, (_, i) => (
            <div key={`p${i}`} ref={at('puppets', i)} className="absolute left-0 top-0 size-0 opacity-0 will-change-transform">
              <div ref={at('bodies', i)} className="absolute inset-0" />
              <svg ref={at('outlines', i)} className="absolute left-0 top-0 size-px overflow-visible" />
            </div>
          ))}
          {Array.from({ length: count }, (_, i) => (
            <div key={`n${i}`} ref={at('names', i)} className={cn('absolute left-0 top-0 opacity-0 will-change-transform', NAME_HALO)}>
              <svg ref={at('nameArt', i)} className="absolute left-0 top-0 size-px overflow-visible" />
            </div>
          ))}
        </div>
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
      <div ref={outer} className={cn('relative', phone ? 'h-[215svh]' : 'h-[230svh]')}>
        {wide ? (
          <div className="sticky top-0 flex h-svh flex-col pb-[clamp(40px,_6svh,_64px)] pt-[clamp(96px,_11svh,_112px)]">
            <div className={cn(WRAP, 'my-auto flex h-full max-h-[880px] min-h-0 flex-col')}>
              <div className="flex flex-col">
                <Statement />
                <Steps className="mt-[clamp(14px,_2.2svh,_22px)]" part={(i) => at('labels', i)} dot={(i) => at('dots', i)} link={(i) => at('links', i)} />
              </div>
              <div className="relative mt-[clamp(18px,_3svh,_30px)] flex min-h-0 flex-1 flex-col">
                <Reader />
                {frame}
              </div>
            </div>
          </div>
        ) : phone ? (
          // The site's bar stays on the screen: the words start under it.
          <div className="sticky top-0 flex h-svh flex-col px-4 pb-5 pt-[84px] [@media(max-height:720px)]:pb-4 [@media(max-height:720px)]:pt-[76px]">
            <Statement />
            <div className="relative mt-4 flex min-h-0 flex-1 flex-col [@media(max-height:720px)]:mt-3">
              <Reader small />
              {frame}
            </div>
          </div>
        ) : (
          <div className="sticky top-0 flex h-svh flex-col pb-[clamp(72px,_11svh,_112px)] pt-[clamp(100px,_11svh,_112px)]">
            <div className={cn(WRAP, 'my-auto grid h-full max-h-[820px] min-h-0', GRID)}>
              <div className="flex min-h-0 flex-col pb-8 pt-[clamp(20px,_4.1svh,_40px)]">
                <Statement />
                <Label className="mt-7" part={(i) => at('labels', i)} />
              </div>
              <div className="relative min-h-0">
                <Reader />
                {frame}
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
