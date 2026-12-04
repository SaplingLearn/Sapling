'use client';

/**
 * "How it starts", variant b: the first five minutes, in three steps side
 * by side (after Amie's "1 Download · 2 Start recording · 3 Save hours" and
 * Fourmula's numbered steps, SOTD 2026), each with its real piece on the
 * sample syllabus:
 *
 *   1  Drop in your syllabus.  the upload modal's body (DocumentUploadModal):
 *      drop area, the file's row landing queued, the footer.
 *   2  Sapling reads it.       that row through the lines the modal shows
 *      while the backend's pipeline runs, to done with category, summary and
 *      concepts.
 *   3  Your map appears.       the knowledge graph of MA 242: the hub, its
 *      seven concepts and their spokes, every concept unexplored.
 *
 * The motion is the explanation: the steps play once, in order, when their
 * frames are half in view (useSequence), under five seconds in all; Replay
 * runs them again. Reduced motion: the three finished states, no Replay.
 * Wide: three columns; narrower: a step per row; phone: stacked.
 */
import { useCallback, useMemo } from 'react';
import { LandingSection, ProductFrame, type StageState } from '../../../../kit';
import { START_CONCEPT_COUNT, START_COURSE, START_FILE } from '@/lib/landing/slots/start-b/upload';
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
    summary: `Sapling’s upload window with ${START_FILE.name} dropped on it and queued for ${START_COURSE.course_code}.`,
    Piece: UploadPiece,
  },
  {
    name: 'File being read',
    summary: `The syllabus uploading, from processing to done, filed as a syllabus with a short summary and the concepts Sapling found, such as Vectors, Matrices and Eigenvalues.`,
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
const RESERVE = ['min-h-[340px]', 'min-h-[320px]', 'h-[min(380px,_96vw)] sm:h-[400px] xl:h-auto'] as const;
const FRAME = 'xl:min-h-[400px] xl:flex-1';

export function Variant(_props: SlotProps) {
  const { phases, startedAt, run, see, replay, reduced } = useSequence();
  const seers = useMemo(() => STEPS.map((_, i) => () => see(i)), [see]);
  const props = useCallback(
    (i: number, stage: StageState): PieceProps => ({ stage, phase: phases[i], startedAt: startedAt[i], run, onSee: seers[i] }),
    [phases, startedAt, run, seers],
  );
  return (
    <LandingSection id="how-it-starts" label="How it starts" statement="From your syllabus to your map." layout="text" pieceClassName="flex flex-col gap-6" testid="landing-start-b">
      <ol className="m-0 grid list-none gap-14 p-0 sm:gap-12 xl:grid-cols-3 xl:gap-6">
        {STEPS.map((step, i) => {
          const { name, summary, Piece } = FRAMES[i];
          return (
            <Step key={step.key} index={i} words={step.words} phase={phases[i]} ms={STEP_MS[step.key]}>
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
          <button type="button" onClick={replay} className="btn btn--ghost btn--sm -my-1 text-moss-900">
            Replay
          </button>
        )}
      </div>
    </LandingSection>
  );
}
