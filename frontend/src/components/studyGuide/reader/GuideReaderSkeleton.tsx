"use client";
import { SkeletonBlock as B } from "@/components/SkeletonBlock";
import { useToolArrival } from "@/lib/toolArrival";

import k from "./GuideReaderSkeleton.module.css";
import rail from "./rail/rail.module.css";
import s from "./reader.module.css";
import { ReaderTopBar } from "./ReaderTopBar";

const noop = () => {};

/**
 * The article before a guide (or its outline) is there to show, in the
 * header's own frame (reader.module.css .header): the title and its menu,
 * the deck, the chips, the space panel, then the first lines of the guide.
 * It also stands in the real layout beside the real rail while a new guide's
 * outline is being written (GuideView's Article).
 */
export function ArticleSkeleton() {
  return (
    <div className={s.article} aria-hidden="true">
      <div className={s.header}>
        <div className={s.titleRow}>
          <div className={k.title}>
            <B className={k.titleLine} />
            <B className={`${k.titleLine} ${k.titleShort}`} />
          </div>
          <B className={k.menu} />
        </div>
        <div className={k.deck}>
          <B className={k.deckLine} />
          <B className={`${k.deckLine} ${k.deckShort}`} />
        </div>
        <div className={s.chips}>
          <B className={k.chip} />
          <B className={k.chip} />
          <B className={k.chip} />
          <B className={k.chipNote} />
        </div>
        <div className={s.space}>
          <div className={s.spaceHead}>
            <B className={k.spaceTitle} />
            <B className={k.spaceNote} />
          </div>
          <B className={k.spaceBar} />
          <div className={k.spaceLegend}>
            <B className={k.spaceLegendItem} />
            <B className={k.spaceLegendItem} />
            <B className={k.spaceLegendItem} />
          </div>
        </div>
      </div>
      <div className={k.lines}>
        <B className={k.label} />
        {Array.from({ length: 3 }, (_, i) => (
          <B key={i} className={k.takeaway} />
        ))}
      </div>
      <B className={k.block} />
    </div>
  );
}

/** The rail beside it: progress, the outline, the ask box, the note (Rail). */
function RailSkeleton() {
  return (
    <div className={`${rail.rail} ${k.rail}`} aria-hidden="true">
      <div className={rail.progress}>
        <B className={k.ring} />
        <div className={rail.progressText}>
          {/* "0 of n sections read" and the guide's scope: each wraps in
              the rail's column. */}
          <div className={k.progressLines}>
            <B className={k.progressTitle} />
            <B className={`${k.progressTitle} ${k.progressShort}`} />
          </div>
          <div className={k.progressLines}>
            <B className={k.progressScope} />
            <B className={`${k.progressScope} ${k.progressShort}`} />
          </div>
        </div>
      </div>
      <div className={rail.outline}>
        <B className={k.outlineLabel} />
        <div>
          {Array.from({ length: 5 }, (_, i) => (
            <div key={i} className={k.outlineRow}>
              <B className={k.outlineMark} />
              <div className={k.outlineText}>
                <B className={k.outlineTitle} />
                <B className={k.outlineStatus} />
              </div>
            </div>
          ))}
        </div>
      </div>
      <div className={rail.ask}>
        <B className={k.askLabel} />
        <div className={rail.askRow}>
          <B className={k.askInput} />
          <B className={k.askSend} />
        </div>
      </div>
      <div className={k.note}>
        <B className={k.noteLine} />
        <B className={`${k.noteLine} ${k.noteShort}`} />
      </div>
    </div>
  );
}

/** The reader's body while the guide loads: the article and the rail, in
 *  the reader's own two-column layout. */
export function ReaderLoadingLayout() {
  return (
    <div className={s.shell} role="status" aria-busy="true" aria-label="Loading the study guide" data-testid="guide-reader-skeleton">
      <div className={s.layout}>
        <ArticleSkeleton />
        <RailSkeleton />
      </div>
    </div>
  );
}

/** The whole reader page before its screen has loaded (the route's
 *  loading.tsx): the real top bar over the loading layout. */
export function GuideReaderSkeleton() {
  // The Study hub's hand-off arrives here first (lib/toolArrival.ts).
  const arrival = useToolArrival();
  return (
    <div className={`${s.page} ${arrival.className}`} style={arrival.style}>
      <ReaderTopBar mode="read" onMode={noop} />
      <ReaderLoadingLayout />
    </div>
  );
}
