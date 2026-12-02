'use client';

/**
 * The knowledge graph, live: the app's own graph component
 * (components/graph/KnowledgeGraph, the one the dashboard's stage mounts),
 * on the stage's own surface, drawing a sample semester. Concepts can be
 * dragged, hovered and zoomed exactly as in the app; the key under it is the
 * stage's key, and pressing it swaps mastery colours for course colours.
 *
 * Two things differ from the app, both because this is a page that scrolls:
 * the wheel scrolls the page instead of zooming the graph (the zoom buttons
 * still zoom), and on a touch screen the graph is looked at, not dragged, so
 * a finger on it still scrolls.
 */
import dynamic from 'next/dynamic';
import { useRef, useState } from 'react';
import { useGraphSize } from '@/components/graph/useGraphSize';
import { FadeIn } from '@/components/landing/anim';
import { MASTERY_PALETTE, TIER_LABEL, TIER_OPACITY, type GraphColorMode, type MasteryTier } from '@/lib/graph/nodeStyle';
import { SAMPLE_CONCEPT_COUNT, SAMPLE_COURSE_COUNT, SAMPLE_GRAPH } from '@/lib/landing/sampleCourse';
import { cn } from '@/lib/cn';
import { useNearby } from './motion';
import { Copy, SECTION_Y, WRAP } from './parts';

// d3-force and the renderer are a chunk of their own: fetched when the
// reader nears the section, never for the hero.
const KnowledgeGraph = dynamic(
  () => import('@/components/graph/KnowledgeGraph').then((m) => m.KnowledgeGraph),
  { ssr: false, loading: () => null },
);

const TIERS: MasteryTier[] = ['mastered', 'learning', 'struggling', 'unexplored'];
/** Room round the graph's box, inside the stage: the graph draws into it, so
 *  no concept is cut at an edge the eye cannot see. The bottom is the key's. */
const BLEED = { top: 28, right: 28, bottom: 92, left: 28 };

export function GraphMoment() {
  const stageRef = useRef<HTMLDivElement>(null);
  const near = useNearby(stageRef);
  const [laneRef, size] = useGraphSize<HTMLDivElement>({ w: 1100, h: 460 });
  const [colorMode, setColorMode] = useState<GraphColorMode>('mastery');
  const mastery = colorMode === 'mastery';

  return (
    <section id="graph" className={cn('relative z-1', SECTION_Y)}>
      <div className={WRAP}>
        <Copy centered label="Knowledge graph" lead="Now the" accent="real one.">
          The app&rsquo;s own graph, on that same semester. Drag a concept. Press the key.
        </Copy>

        <FadeIn delay={120} className="mt-[clamp(32px,_5vh,_56px)]">
          <div
            ref={stageRef}
            data-testid="landing-graph-stage"
            className="relative h-[clamp(400px,_58svh,_640px)] overflow-hidden rounded-xl border border-border shadow-sm [background:var(--surface-stage)]"
          >
            <div
              ref={laneRef}
              // The wheel belongs to the page here; the graph's own handler
              // would zoom on every scroll past it.
              onWheelCapture={(e) => e.stopPropagation()}
              // On a narrow stage the key wraps to a second line, so the
              // graph's box ends higher to stay clear of it.
              className="absolute inset-x-7 bottom-34 top-7 sm:bottom-23 [@media(pointer:coarse)]:pointer-events-none"
            >
              {near && size && (
                <KnowledgeGraph
                  legible
                  bare
                  nodes={SAMPLE_GRAPH.nodes}
                  edges={SAMPLE_GRAPH.edges}
                  width={size.w}
                  height={size.h}
                  colorMode={colorMode}
                  bleed={BLEED}
                />
              )}
            </div>

            {/* The stage's own label and key (dashboard/DashboardStage). The
                key is the switch: pressed, each tier wears its mastery
                colour; at rest, a tier is how solid a course-coloured node is. */}
            <div className="pointer-events-none absolute bottom-6 left-7 flex flex-col gap-2.5">
              <p className="h-serif m-0 text-[20px] leading-[1.2] text-text">
                {SAMPLE_CONCEPT_COUNT} concepts across {SAMPLE_COURSE_COUNT} courses
              </p>
              <button
                type="button"
                data-testid="landing-graph-key"
                aria-pressed={mastery}
                aria-label="Mastery colors"
                title={mastery ? 'Back to course colors' : 'Color nodes by mastery'}
                onClick={() => setColorMode(mastery ? 'course' : 'mastery')}
                className="pointer-events-auto -ml-2 flex cursor-pointer items-center self-start rounded-md border border-transparent bg-transparent px-2 py-1 text-sm font-medium text-text-dim hover:border-border hover:bg-bg-panel focus-visible:border-border focus-visible:bg-bg-panel motion-safe:[transition:background-color_var(--dur-fast)_var(--ease),border-color_var(--dur-fast)_var(--ease)]"
              >
                <span className="flex flex-wrap gap-x-4 gap-y-1">
                  {TIERS.map((t) => (
                    <span key={t} className="flex items-center gap-1.5">
                      <span
                        aria-hidden="true"
                        className="h-[9px] w-[9px] rounded-full bg-text motion-safe:[transition:background-color_var(--dur)_var(--ease),opacity_var(--dur)_var(--ease)]"
                        style={mastery ? { background: MASTERY_PALETTE[t] } : { opacity: TIER_OPACITY[t] }}
                      />
                      {TIER_LABEL[t]}
                    </span>
                  ))}
                </span>
              </button>
            </div>
          </div>
        </FadeIn>
      </div>
    </section>
  );
}
