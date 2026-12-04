'use client';

/**
 * Chapter 1, Map: on the spine like the two chapters after it. The copy
 * column holds the statement and the live sentence, riding beside the map
 * as it scrolls (Chapter); from the spine's line hangs the real graph, run off the window's
 * right edge wide (LOOP_BLEED), cropped to MA 242 alone (the kit's course
 * fit: its seven concepts, nothing cut at an edge; the course buttons still
 * switch to the other two), and under it the one line that says the
 * semester is a sample.
 *
 * The act's skip link focuses the section itself (tabindex -1): no ring
 * round a whole chapter; the view moving to it is the cue.
 */
import { cn } from '@/lib/cn';
import { useThreadMastery } from '@/lib/landing/thread';
import { ENTER, GraphFrame, SENTENCE } from '../../kit';
import { Chapter } from './Chapter';
import { CHAPTERS, FULL_BLEED, LOOP_BLEED, MAP_SENTENCE_ROOM, SCOPE_LINE, mapSentence } from './copy';
import { HALO_ON_PAPER, HUB_DOWN } from './graphClasses';

/** The map's box: tall enough that MA 242, framed to fill a 7fr lane, is
 *  drawn at the graph's legible size; a phone keeps the kit's fit. The
 *  graph's zoom buttons are left out: the course fills the lane, so they
 *  sat on its top-right label, and a seven-concept course needs no zoom
 *  (the course buttons and the key stay). The key wraps three and two on a
 *  phone, never four and one. On a phone the frame runs the screen's width,
 *  so its lane keeps the page's gutter plus the graph's own label bleed
 *  (12 px): no label comes nearer the screen's edge than the copy does.
 *  The course hub is toned back and every name haloed in the frame's paper
 *  (graphClasses), so the ringed weak spot is the mark the eye lands on. */
const MAP = cn(
  HUB_DOWN,
  HALO_ON_PAPER,
  'h-[clamp(540px,_70svh,_640px)] max-sm:h-[min(620px,_140vw)] [&_[data-testid=graph-zoom-controls]]:hidden',
  'max-sm:[&_[data-landing-graph-lane]]:mx-[calc(max(4.2vw,_22px)_+_12px)]',
  "max-sm:[&_button[aria-label='Mastery_colors']>span]:grid max-sm:[&_button[aria-label='Mastery_colors']>span]:grid-cols-[repeat(3,_auto)] max-sm:[&_button[aria-label='Mastery_colors']>span]:justify-start",
);

/**
 * The sentence, in a room held by its longest form: the quiz can change it
 * while the reader is further down, and the page must not move. The room is
 * a pseudo-element (the longest form, unseen and out of the accessibility
 * tree), so it is never text on the page.
 */
function LiveSentence() {
  const mastery = useThreadMastery();
  return (
    <p
      data-room={MAP_SENTENCE_ROOM}
      data-testid="thread-map-sentence"
      className={cn(
        SENTENCE,
        ENTER.sentence,
        'grid max-w-[34ch] [&>span]:[grid-area:1/1]',
        'before:invisible before:content-[attr(data-room)] before:[grid-area:1/1]',
      )}
    >
      <span>{mapSentence(mastery)}</span>
    </p>
  );
}

export function MapChapter() {
  return (
    <Chapter {...CHAPTERS.map} sentence={<LiveSentence />} testid="thread-map">
      <div className="flex flex-col gap-4">
        <GraphFrame fit="course" reserve={MAP} className={cn(FULL_BLEED, LOOP_BLEED)} />
        {/* The frame's caption, a step under the chapters' sentences. */}
        <p className="m-0 text-base leading-[1.5] text-moss-700 text-pretty" data-testid="thread-scope">
          {SCOPE_LINE}
        </p>
      </div>
    </Chapter>
  );
}
