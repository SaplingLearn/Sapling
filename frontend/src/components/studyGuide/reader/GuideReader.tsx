"use client";
/**
 * The reader for one study guide (/study/guide/[guideId]): a top bar with the
 * Read / Skim toggle, the guide itself on the page background, and a rail
 * with progress, the outline and the ask box.
 *
 * The guide is the contract in lib/studyGuide/types.ts. This screen loads it
 * (useGuide), follows its generation when it is still being written
 * (useGeneration), and draws it: prose passages and one component per block
 * type (blocks/). What it shows is derived in readerModel.ts.
 */
import React from "react";
import Link from "next/link";

import { useUser } from "@/context/UserContext";
import { Toggle } from "@/components/ui";

import { ReaderLoadingLayout } from "./GuideReaderSkeleton";
import { GuideView } from "./GuideView";
import "./print.css";
import s from "./reader.module.css";
import type { ViewMode } from "./readerModel";
import { MODES, ReaderTopBar } from "./ReaderTopBar";
import { useBarHeight } from "./useBarHeight";
import { useGuide } from "./useGuide";
import { useOpenAtNext } from "./useOpenAtNext";
import { useToolArrival } from "@/lib/toolArrival";

export const OPEN_IN_STUDY = "Open in Study";

/** The embedded reader's own bar: Read / Skim, and the one link out to Study. */
function EmbeddedBar({ mode, onMode, href }: { mode: ViewMode; onMode: (mode: ViewMode) => void; href: string | null }) {
  return (
    <div className={s.embeddedBar}>
      <div role="group" aria-label="View mode">
        <Toggle testid="guide-mode" options={MODES} value={mode} onChange={onMode} />
      </div>
      {href && (
        <Link href={href} className="btn btn--sm" data-testid="guide-reader-open">
          {OPEN_IN_STUDY}
        </Link>
      )}
    </div>
  );
}

export function GuideReader({
  guideId,
  now,
  embedded,
}: {
  guideId: string;
  /** Test seam: a fixed "now" for the exam countdown. */
  now?: Date;
  /**
   * The reader inside another surface (the Tutor's artifacts pane): the same
   * guide, read marks and check answers, without the page's top bar, export or
   * ask box; it lays out by its container's width, and `href` (null where
   * Study is hidden) is the one link out to this guide in Study. `onAsk`
   * (the pane beside a chat): "Ask tutor" asks in that chat, never leaving it.
   */
  embedded?: { href: string | null; onAsk?: (message: string) => void };
}) {
  const { userId } = useUser();
  const [mode, setMode] = React.useState<ViewMode>("read");
  const today = React.useMemo(() => now ?? new Date(), [now]);
  const { guide, error, update, toggleRead, save, sendFeedback } = useGuide(userId, guideId);
  const page = React.useRef<HTMLDivElement>(null);
  useBarHeight(page);
  useOpenAtNext(guide, !embedded);
  // The page carries on the arrival its route skeleton began (lib/toolArrival.ts).
  const arrival = useToolArrival();

  return (
    // `data-guide-reader` is what print.css keys the app shell's print rules
    // on: only where the page IS the reader.
    <div
      ref={page}
      className={embedded ? s.embedded : `${s.page} ${arrival.className}`}
      style={embedded ? undefined : arrival.style}
      {...(embedded ? { "data-testid": "guide-reader-embedded" } : { "data-guide-reader": "" })}
    >
      {embedded ? <EmbeddedBar mode={mode} onMode={setMode} href={embedded.href} /> : <ReaderTopBar mode={mode} onMode={setMode} />}
      {error ? (
        <p className={s.loadError} role="alert" data-testid="guide-load-error">
          {error}
        </p>
      ) : guide ? (
        <GuideView
          userId={userId}
          guide={guide}
          mode={mode}
          today={today}
          update={update}
          onToggleRead={toggleRead}
          onSave={save}
          onFeedback={sendFeedback}
          embedded={!!embedded}
          onAsk={embedded?.onAsk}
        />
      ) : (
        <ReaderLoadingLayout />
      )}
    </div>
  );
}
