'use client';

/**
 * "How it starts", variant b: three panels that stack as the page scrolls
 * (after Fourmula's 01–04, SOTD 2026: steps as panels, not a row of boxes),
 * from a first upload to a first map, each with its real piece on the
 * sample course's files:
 *
 *   1  Upload your syllabus and notes.  the upload modal's drop area and
 *      list (DocumentUploadModal), inline: three files dropped, queued.
 *   2  Sapling reads them.               the same rows uploading: the
 *      backend's own progress lines, then done, summary and concepts.
 *   3  Your map appears.                 the knowledge graph of MA 242,
 *      every concept unexplored, drawn hub first, concept by concept.
 *
 * The motion is the explanation: each piece plays its one change once, the
 * first time its frame is half in view, in order (useSequence). Reduced
 * motion: the three finished states. Phone: the three in flow. Under the
 * stack, one line says it is a sped-up replay of sample files.
 */
import { LandingSection, ProductFrame, type StageState } from '../../../../kit';
import { START_COURSE, START_FILES } from '@/lib/landing/slots/start-b/upload';
import type { SlotProps } from '../types';
import { MapPiece } from './b/MapPiece';
import { Panel } from './b/Panel';
import type { PieceProps } from './b/piece';
import { ReadPiece } from './b/ReadPiece';
import { STEPS, STEP_MS } from './b/timeline';
import { UploadPiece } from './b/UploadPiece';
import { useSequence } from './b/useSequence';

const NAMES = START_FILES.map((f) => f.name).join(', ');

const FRAMES = [
  {
    name: 'File upload',
    summary: `Sapling’s upload area with three files dropped on it and queued for ${START_COURSE.course_code}: ${NAMES}.`,
    Piece: UploadPiece,
    /** Below a wide window, about its finished height (measured: 559 px at
     *  390, 567 at 640 to 1023), so the page barely grows when it mounts. */
    reserve: 'max-lg:min-h-[540px]',
  },
  {
    name: 'Files being read',
    summary: `The three files uploading together, each going from processing to done with a short summary and the concepts Sapling found, such as Vectors, Matrices and Eigenvalues.`,
    Piece: ReadPiece,
    /** As above (about 760 px at 390, 594 to 648 from 640 to 1023). */
    reserve: 'max-lg:min-h-[580px] max-sm:min-h-[740px]',
  },
  {
    name: 'Knowledge graph',
    summary: `The map of ${START_COURSE.course_code}: its seven concepts around the course, from Vectors to Diagonalization, all unexplored.`,
    Piece: MapPiece,
    /** A phone gives the map a box of its own; a wide window, the panel's. */
    reserve: 'max-lg:h-[min(460px,_104vw)]',
  },
] as const;

/** The frame fills the panel's right column on a wide window; on a phone it
 *  takes its piece's height. Its surface is the panel's. */
const FRAME = 'rounded-lg border-0 bg-transparent shadow-none';

export function Variant(_props: SlotProps) {
  const { phases, startedAt, see } = useSequence();
  return (
    <LandingSection
      id="how-it-starts"
      label="How it starts"
      statement="From your first upload to your map."
      layout="text"
      pieceClassName="flex flex-col gap-5"
      testid="landing-start-b"
    >
      <ol className="m-0 list-none p-0 lg:pb-[10svh]">
        {STEPS.map((step, i) => {
          const { name, summary, Piece, reserve } = FRAMES[i];
          const props = (stage: StageState): PieceProps => ({ stage, phase: phases[i], startedAt: startedAt[i], onSee: () => see(i) });
          return (
            <Panel key={step.key} index={i} words={step.words} phase={phases[i]} ms={STEP_MS[step.key]}>
              <ProductFrame name={name} summary={summary} role="illustrative" touch="scroll-through" size="grow" reserve={reserve} className={FRAME}>
                {(stage) => <Piece {...props(stage)} />}
              </ProductFrame>
            </Panel>
          );
        })}
      </ol>
      {/* On a wide window, up into the deck's resting room, under its foot. */}
      <p className="m-0 text-sm text-moss-700 lg:-mt-[calc(10svh_-_8px)]">A sped-up replay of one upload, on sample files.</p>
    </LandingSection>
  );
}
