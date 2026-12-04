'use client';

/**
 * "How it starts", variant b: the first five minutes, in three steps side
 * by side (after Amie's "1 Download · 2 Start recording · 3 Save hours" and
 * Fourmula's numbered steps, SOTD 2026), each with its real piece on the
 * sample syllabus:
 *
 *   1  Drop in your syllabus.  the upload modal's drop area and list
 *      (DocumentUploadModal): the file dragged in, then its row landing.
 *   2  Sapling reads it.       that row through four of the lines the modal
 *      shows while the backend's pipeline runs, to done with category,
 *      summary and concepts, over the modal's footer.
 *   3  Your map appears.       the knowledge graph of MA 242: the hub, its
 *      seven concepts and their spokes, every concept unexplored.
 *
 * The motion is the explanation: the steps play once, in order, when their
 * frames are half in view (useSequence), about 5.6 s in all; one button
 * skips to the end while they play (WCAG 2.2.2) and then replays them, and
 * coming back after leaving the section replays them too.
 * Reduced motion: the three finished states, no Replay. Wide: three
 * columns on one track, the map's the widest (b/Step); narrower: a step per
 * row; phone: stacked.
 */
import { useCallback, useMemo, useRef } from 'react';
import { LandingSection, ProductFrame, type StageState } from '../../../../kit';
import { START_CONCEPT_COUNT, START_COURSE, START_FILE } from '@/lib/landing/slots/start-b/upload';
import { cn } from '@/lib/cn';
import type { SlotProps } from '../types';
import { MapPiece } from './b/MapPiece';
import type { PieceProps } from './b/piece';
import { ReadPiece } from './b/ReadPiece';
import { Step } from './b/Step';
import { STEPS, STEP_MS } from './b/timeline';
import { UploadPiece } from './b/UploadPiece';
import { useSequence } from './b/useSequence';

const FRAMES = [
  {
    name: 'File upload',
    summary: `Sapling’s upload drop area with the syllabus, ${START_FILE.name}, dragged onto it and queued for ${START_COURSE.course_code}.`,
    Piece: UploadPiece,
  },
  {
    name: 'File being read',
    summary: `The syllabus uploading, from processing to done, filed as a syllabus with a short summary and the concepts Sapling found, such as Vectors, Matrices and Eigenvalues; the window's footer then offers Done.`,
    Piece: ReadPiece,
  },
  {
    name: 'Knowledge graph',
    summary: `The new map of ${START_COURSE.course_code}: its ${START_CONCEPT_COUNT} concepts around the course, all unexplored.`,
    Piece: MapPiece,
  },
] as const;

/** Every frame's floor: its piece's finished height on a phone, and one
 *  height for the three side by side (the tallest piece's, plus room for
 *  the map). */
const RESERVE = ['min-h-[400px] sm:min-h-[330px]', 'min-h-[400px] sm:min-h-[330px]', 'h-[min(400px,_102vw)] sm:h-[420px] xl:h-auto'] as const;
const FRAME = 'xl:min-h-[420px] xl:flex-1';
/** Wide: the map's column the widest. */
const COLUMNS = 'xl:grid-cols-[minmax(0,_0.9fr)_minmax(0,_1.2fr)_minmax(0,_1.3fr)]';

/** Rewinds the run once every frame is far (the reader has left), so a
 *  reader who comes back sees it play again. */
function useRewindWhenAway(rewind: () => void) {
  const far = useRef(STEPS.map(() => false));
  return useMemo(
    () =>
      STEPS.map((_, i) => (stage: StageState) => {
        far.current[i] = stage === 'far';
        if (far.current.every(Boolean)) rewind();
      }),
    [rewind],
  );
}

export function Variant(_props: SlotProps) {
  const { phases, startedAt, run, see, replay, rewind, skip, reduced } = useSequence();
  const playing = phases.includes('play');
  const seers = useMemo(() => STEPS.map((_, i) => () => see(i)), [see]);
  const stagers = useRewindWhenAway(rewind);
  const props = useCallback(
    (i: number, stage: StageState): PieceProps => ({ stage, phase: phases[i], startedAt: startedAt[i], run, onSee: seers[i], onStage: stagers[i] }),
    [phases, startedAt, run, seers, stagers],
  );
  return (
    <LandingSection id="how-it-starts" label="How it starts" statement="From your syllabus to your map." layout="text" pieceClassName="flex flex-col gap-6" testid="landing-start-b">
      {/* role: Safari drops a list-none list's semantics. */}
      <ol role="list" className={cn('m-0 grid list-none gap-14 p-0 sm:gap-12 xl:gap-6', COLUMNS)}>
        {STEPS.map((step, i) => {
          const { name, summary, Piece } = FRAMES[i];
          return (
            <Step key={step.key} index={i} last={i === STEPS.length - 1} words={step.words} phase={phases[i]} ms={STEP_MS[step.key]}>
              <ProductFrame name={name} summary={summary} role="illustrative" touch="scroll-through" size="grow" reserve={RESERVE[i]} className={FRAME}>
                {(stage) => <Piece {...props(i, stage)} />}
              </ProductFrame>
            </Step>
          );
        })}
      </ol>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <p className="m-0 text-sm text-moss-700">{reduced ? 'Each step as it ends, on a sample syllabus.' : 'A sped-up replay on a sample syllabus.'}</p>
        {!reduced && (
          // One button, so focus stays put: it stops a run (WCAG 2.2.2), then
          // offers it again.
          <button type="button" onClick={playing ? skip : replay} className="btn btn--ghost btn--sm -my-1 text-moss-900">
            {playing ? 'Skip to the end' : 'Replay'}
          </button>
        )}
      </div>
    </LandingSection>
  );
}
