/**
 * The picture on each feature card (StageFeatures): one small sheet of the
 * tool, drawn with the page's tokens on the sample semester's MA 242, the
 * week before Exam 2. Drawn, not the app's own components (eight live
 * screens in one deck would be eight chunks for cards the visitor may never
 * bring forward), but for the study guide, which is the app's own reader on
 * the Exam 2 guide: the page had that recording already (ready/).
 *
 * Each sheet shows its tool in use (owner, 2026-12-09): when its card comes
 * to the front the picture plays once (art.module.css), the tutor answering
 * a question, a quiz option being picked, a flashcard rated, a score
 * pulling in. The markup is the picture's last frame; a piece's class says
 * how it arrives and `at(ms)` when, after the card has landed. Behind the
 * front card, off screen or under reduced motion, a sheet is that last
 * frame, still.
 *
 * Every sheet is decoration to a screen reader; its card's well carries one
 * sentence saying what it shows (features.ts `picture`).
 */
import { Check, FileText } from 'lucide-react';
import dynamic from 'next/dynamic';
import { useCallback, useEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { useStageGuide } from '../ready/GuideLayer';
import fx from './art.module.css';
import type { FeatureId } from './features';

const SHEET = 'flex w-full max-w-[344px] flex-col rounded-lg border border-moss-100 bg-bg-panel p-4 text-left shadow-md';
const HEAD = 'flex items-center justify-between gap-3 text-xs text-moss-500';
const NAME = 'font-semibold text-moss-700';
const RULE = 'border-t border-moss-100';
const FOOT = `mt-3 flex items-center justify-between gap-3 pt-2.5 text-xs text-moss-500 ${RULE}`;
const SERIF = 'm-0 font-serif text-base font-semibold leading-[1.3] text-moss-900';

const TONE = {
  struggle: 'bg-state-struggle',
  progress: 'bg-state-progress',
  mastery: 'bg-state-mastery',
  none: 'bg-moss-200',
} as const;
type Tone = keyof typeof TONE;

/** When a piece starts, in ms after its card has landed (`for`: how long a
 *  fade or a passing piece takes; `from`: where a bar grows from, 0..1). */
const at = (ms: number, more: { for?: number; from?: number } = {}) =>
  ({
    '--at': ms,
    ...(more.for !== undefined && { '--for': `${more.for}ms` }),
    ...(more.from !== undefined && { '--from': more.from }),
  }) as CSSProperties;

function Dot({ tone, className }: { tone: Tone; className?: string }) {
  return <span className={cn('size-2 shrink-0 rounded-full', TONE[tone], className)} />;
}

/** A value replaced as the picture plays: `was` until `when`, then `now`
 *  (the last frame). Both sit in one cell, so nothing shifts. */
function Swap({ was, now, when, className }: { was: ReactNode; now: ReactNode; when: number; className?: string }) {
  return (
    <span className={cn('inline-grid [&>*]:[grid-area:1/1]', className)}>
      <span className={cn(fx.leaving, 'inline-flex items-center')} style={at(when)}>
        {was}
      </span>
      <span className={cn(fx.fade, 'inline-flex items-center')} style={at(when + 140)}>
        {now}
      </span>
    </span>
  );
}

/** Six of MA 242's concepts, as the tree draws them: [id, name, x, y, tone]. */
const TREE: [string, string, number, number, Tone][] = [
  ['vectors', 'Vectors', 34, 34, 'mastery'],
  ['matrices', 'Matrices', 116, 34, 'mastery'],
  ['determinants', 'Determinants', 204, 34, 'progress'],
  ['eigenvalues', 'Eigenvalues', 270, 86, 'progress'],
  ['eigenvectors', 'Eigenvectors', 172, 112, 'none'],
  ['diagonalization', 'Diagonalization', 70, 112, 'none'],
];
const BRANCHES: [string, string][] = [
  ['vectors', 'matrices'],
  ['matrices', 'determinants'],
  ['determinants', 'eigenvalues'],
  ['matrices', 'eigenvalues'],
  ['eigenvalues', 'eigenvectors'],
  ['eigenvectors', 'diagonalization'],
];
const FILL: Record<Tone, string> = {
  struggle: 'var(--state-struggle)',
  progress: 'var(--state-progress)',
  mastery: 'var(--state-mastery)',
  none: 'var(--moss-200)',
};
/** The tree grows a concept every 280 ms, each branch just before its far end. */
const GROWS = 280;
/** When the quiz on Eigenvalues lands and the concept changes colour. */
const MOVED = 2300;

/** The tree grows out from what is known, then a quiz moves Eigenvalues
 *  from struggling to learning. */
function Tree() {
  const order = new Map(TREE.map(([id], i) => [id, i]));
  const place = new Map(TREE.map(([id, , x, y]) => [id, { x, y }]));
  return (
    <div className={SHEET}>
      <div className={HEAD}>
        <span className={NAME}>Knowledge tree</span>
        <span>MA 242 · Linear Algebra</span>
      </div>
      <svg viewBox="0 0 312 140" className="mt-3 block w-full" fill="none">
        {BRANCHES.map(([from, to]) => {
          const a = place.get(from)!;
          const b = place.get(to)!;
          const when = Math.max(order.get(from)!, order.get(to)! - 1) * GROWS + 160;
          return <line key={`${from}-${to}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} pathLength={1} stroke="var(--moss-200)" strokeWidth={1.5} className={fx.draw} style={at(when)} />;
        })}
        {TREE.map(([id, name, x, y, tone], i) => {
          const moved = id === 'eigenvalues';
          return (
            <g key={id} className={fx.node} style={at(i * GROWS)}>
              {moved && <circle cx={x} cy={y} r={9} stroke="var(--state-progress)" strokeWidth={2} className={fx.ring} style={at(MOVED)} />}
              <circle cx={x} cy={y} r={moved ? 9 : 7} fill={FILL[tone]} className={moved ? fx.weak : undefined} style={moved ? at(MOVED) : undefined} />
              {/* The top row's names sit over their dots, clear of the branches below. */}
              <text x={x} y={y < 60 ? y - 14 : y + 22} textAnchor="middle" fontSize={10} fontWeight={moved ? 600 : 400} fill={moved ? 'var(--moss-900)' : 'var(--moss-700)'}>
                {name}
              </text>
            </g>
          );
        })}
      </svg>
      <div className={FOOT}>
        <span className="inline-flex items-center gap-1.5">
          <Swap when={MOVED} was={<Dot tone="struggle" />} now={<Dot tone="progress" />} className="items-center" />
          Eigenvalues
        </span>
        <span className={cn(fx.rise, 'font-semibold text-moss-700')} style={at(MOVED + 200)}>
          Struggling to learning
        </span>
      </div>
    </div>
  );
}

/** The student asks, the tutor types, answers from the slides with a
 *  question of its own, and the student answers it. */
function Tutor() {
  const mine = 'm-0 max-w-[84%] self-end rounded-lg rounded-br-xs bg-brand-forest px-3 py-2 text-sm leading-[1.45] text-leaf-50';
  const theirs = 'rounded-lg rounded-bl-xs border border-moss-100 bg-moss-25';
  return (
    <div className={cn(SHEET, 'gap-2.5')}>
      <div className={HEAD}>
        <span className={NAME}>Tutor</span>
        <span>MA 242 · Eigenvalues</span>
      </div>
      <p className={cn(fx.rise, mine)} style={at(0)}>
        Why can an eigenvalue be negative?
      </p>
      <div className="relative flex max-w-[92%] flex-col items-start gap-1.5">
        <span className={cn(fx.passing, theirs, 'absolute left-0 top-0 inline-flex gap-1 px-3 py-3')} style={at(450, { for: 950 })}>
          <i className="size-1.5 rounded-full bg-moss-400" />
          <i className="size-1.5 rounded-full bg-moss-400" />
          <i className="size-1.5 rounded-full bg-moss-400" />
        </span>
        <p className={cn(fx.rise, theirs, 'm-0 px-3 py-2 text-sm leading-[1.45] text-moss-900')} style={at(1400)}>
          A negative λ flips v while it scales it. Take λ = −2 and v = (1, 0). Where does Av point?
        </p>
        <span className={cn(fx.pop, 'inline-flex items-center gap-1.5 rounded-full border border-moss-100 px-2 py-0.5 text-xs text-moss-500')} style={at(1900)}>
          <FileText size={12} strokeWidth={2} />
          Lecture 7 slides, p. 4
        </span>
      </div>
      <p className={cn(fx.rise, mine)} style={at(3000)}>
        Backwards, and twice as long
      </p>
    </div>
  );
}

/** The right option is picked, the count goes up, the next question is harder. */
function Quiz() {
  const option = 'flex items-center gap-2.5 rounded-md border px-3 py-2 text-sm leading-[1.35]';
  return (
    <div className={SHEET}>
      <div className={HEAD}>
        <span>Question 2 of 3</span>
        <span className="inline-flex items-center gap-1.5">
          <Dot tone="struggle" />
          <span className={NAME}>Eigenvalues</span>
        </span>
      </div>
      <p className={cn(SERIF, 'mt-3')}>If Av = λv, what does λ tell you about what A does to v?</p>
      <div className="mt-3 flex flex-col gap-1.5">
        <span className={cn(option, 'border-moss-100 text-moss-700')}>
          <b className="font-normal text-moss-400">A</b>The angle A turns v through
        </span>
        <span className={cn(fx.press, fx.plain, option, 'border-state-mastery bg-leaf-50 font-semibold text-moss-900')} style={at(1100)}>
          <b className="font-normal text-moss-500">B</b>The factor A scales v by
          <Check size={14} strokeWidth={2.6} className={cn(fx.pop, 'ml-auto shrink-0 text-state-mastery')} style={at(1300)} />
        </span>
        <span className={cn(option, 'border-moss-100 text-moss-700')}>
          <b className="font-normal text-moss-400">C</b>The length of v
        </span>
      </div>
      <div className={FOOT}>
        <Swap when={1400} was="1 right so far" now="2 right so far" />
        <span className={cn(fx.rise, 'font-semibold text-moss-700')} style={at(2000)}>
          Next question: harder
        </span>
      </div>
    </div>
  );
}

/** The answer turns up, the card is rated Good, the deck moves on. */
function Flashcards() {
  const rating = 'flex flex-1 flex-col items-center gap-0.5 rounded-md border py-1.5';
  const ratings: [string, string, Tone][] = [
    ['Again', '10 min', 'struggle'],
    ['Good', '1 day', 'progress'],
    ['Easy', '4 days', 'mastery'],
  ];
  return (
    <div className={SHEET}>
      <div className={HEAD}>
        <span>Card 7 of 12</span>
        <span>MA 242 · Eigenvalues</span>
      </div>
      <span className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-moss-75">
        <span className={cn(fx.grow, 'block h-full w-[58%] rounded-full bg-brand-forest')} style={at(2300, { from: 0.86 })} />
      </span>
      <div className="mt-3 rounded-md border border-moss-100 bg-moss-25 p-3.5">
        <p className={SERIF}>What equation gives the eigenvalues of A?</p>
        <p className={cn(fx.rise, 'mb-0 mt-3 pt-3 font-serif text-base leading-[1.3] text-brand-forest', RULE)} style={at(900)}>
          det(A − λI) = 0
        </p>
      </div>
      <div className="mt-3 flex gap-2">
        {ratings.map(([name, when, tone]) => {
          const picked = name === 'Good';
          return (
            <span
              key={name}
              className={cn(rating, picked ? [fx.press, fx.plain, 'border-leaf-500 bg-leaf-50'] : 'border-moss-100')}
              style={picked ? at(2000) : undefined}
            >
              <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-moss-900">
                <Dot tone={tone} />
                {name}
              </span>
              <span className="text-xs text-moss-500">{when}</span>
            </span>
          );
        })}
      </div>
    </div>
  );
}

/** The guide's window on its card, and the reader's scale in it. */
const GUIDE_WINDOW = 'h-[clamp(300px,_27vw,_372px)] px-4';
const GUIDE_SCALE = '[zoom:0.5]';

const GuideRecording = dynamic(() => import('../ready/GuideRecording').then((m) => m.GuideRecording), {
  ssr: false,
  loading: () => <div className={GUIDE_WINDOW} />,
});

/** The Exam 2 study guide itself, in the app's own reader (owner,
 *  2026-12-09: the card shows the actual study guide): the recording the
 *  page already has of it (ready/GuideRecording), which scrolls to the
 *  weakest section, plays its worked example and answers its check. It
 *  plays while its card is at the front and waits at the guide's top
 *  otherwise (the recording's own `data-rec` switch). */
function Guide({ playing }: { playing: boolean }) {
  const guide = useStageGuide();
  // The recording's window, once its chunk is in; told as it arrives and
  // whenever the card comes to the front or leaves it.
  const pane = useRef<HTMLDivElement | null>(null);
  const wanted = useRef(playing);
  const tell = () => {
    if (pane.current) pane.current.dataset.rec = wanted.current ? 'on' : 'off';
  };
  const hand = useCallback((el: HTMLDivElement | null) => {
    pane.current = el;
    tell();
  }, []);
  useEffect(() => {
    wanted.current = playing;
    tell();
  }, [playing]);
  return (
    <div className="w-full max-w-[420px] overflow-hidden rounded-lg border border-moss-100 bg-bg-panel text-left shadow-md">
      <GuideRecording guide={guide} rootRef={hand} className={GUIDE_WINDOW} scale={GUIDE_SCALE} />
    </div>
  );
}

/** The note as it is typed: [words, is a concept Sapling finds]. */
const NOTE: [string, boolean][] = [
  ['λ scales v, it never turns it. Solve ', false],
  ['det(A − λI) = 0', true],
  [' for λ, then take the ', false],
  ['null space', true],
  [' of A − λI for the vectors that go with it.', false],
];
/** A word every 45 ms. */
const WORD_MS = 45;
const TYPED = (() => {
  let said = 0;
  let found = 0;
  return NOTE.map(([text, concept]) => ({
    /** Which concept this is, in the order they are found; null for plain words. */
    concept: concept ? found++ : null,
    parts: text.split(/(\s+)/).filter(Boolean).map((part) => ({ part, at: /\S/.test(part) ? 200 + said++ * WORD_MS : null })),
  }));
})();
/** The note is down once its last word is. */
const WRITTEN = 200 + TYPED.flatMap((t) => t.parts).filter((p) => p.at !== null).length * WORD_MS;

/** The note is typed, saved, and its concepts are found and marked. */
function Notes() {
  const found: [string, Tone][] = [
    ['Eigenvalues', 'struggle'],
    ['Determinant', 'progress'],
    ['Null space', 'none'],
  ];
  const mark = 'font-semibold text-brand-forest underline decoration-leaf-500 decoration-2 underline-offset-4';
  const words = (parts: (typeof TYPED)[number]['parts']) =>
    parts.map(({ part, at: when }, i) =>
      when === null ? (
        part
      ) : (
        <span key={i} className={fx.fade} style={at(when, { for: 120 })}>
          {part}
        </span>
      ),
    );
  return (
    <div className={SHEET}>
      <div className={HEAD}>
        <span className={NAME}>Notes</span>
        <span className={fx.fade} style={at(WRITTEN + 100)}>
          Saved
        </span>
      </div>
      <p className={cn(SERIF, 'mt-3')}>Lecture 7 · Eigenvalues</p>
      <p className="m-0 mt-2 font-serif text-sm leading-[1.7] text-moss-700">
        {TYPED.map(({ concept, parts }, i) =>
          concept !== null ? (
            <span key={i} className={cn(fx.unmarked, mark)} style={at(WRITTEN + 300 + concept * 220)}>
              {words(parts)}
            </span>
          ) : (
            <span key={i}>{words(parts)}</span>
          ),
        )}
      </p>
      <div className={cn('mt-3 flex flex-col gap-2 pt-3', RULE)}>
        <span className={cn(fx.fade, 'text-xs text-moss-500')} style={at(WRITTEN + 700)}>
          Concepts found
        </span>
        <span className="flex flex-wrap gap-1.5">
          {found.map(([name, tone], i) => (
            <span
              key={name}
              className={cn(fx.pop, 'inline-flex items-center gap-1.5 rounded-full border border-moss-100 bg-moss-25 px-2.5 py-1 text-xs font-semibold text-moss-700')}
              style={at(WRITTEN + 800 + i * 160)}
            >
              <Dot tone={tone} />
              {name}
            </span>
          ))}
        </span>
      </div>
    </div>
  );
}

/** The syllabus is read, its dates land on the month, the exam stands out. */
function Calendar() {
  const days: [string, string, string, string, boolean][] = [
    ['Tue', '13', 'Problem set 5', 'bg-c-sage', false],
    ['Thu', '15', 'Quiz 4', 'bg-c-amber', false],
    ['Tue', '20', 'Exam 2', 'bg-state-struggle', true],
    ['Fri', '23', 'Problem set 6', 'bg-c-sage', false],
  ];
  return (
    <div className={SHEET}>
      <div className={HEAD}>
        <span className={NAME}>October</span>
        <span>MA 242</span>
      </div>
      <ul className="m-0 mt-3 flex list-none flex-col gap-1.5 p-0">
        {days.map(([day, date, what, bar, exam], i) => (
          <li key={date} className={fx.rise} style={at(500 + i * 260)}>
            <span
              className={cn('flex items-center gap-3 rounded-md border px-3 py-2', exam ? [fx.press, fx.plain, 'border-moss-200 bg-moss-25'] : 'border-moss-100')}
              style={exam ? at(1900) : undefined}
            >
              <span className="flex w-8 shrink-0 flex-col items-center leading-none">
                <span className="text-2xs text-moss-500">{day}</span>
                <span className="mt-1 font-serif text-base font-semibold text-moss-900">{date}</span>
              </span>
              <span className={cn('h-7 w-1 shrink-0 rounded-full', bar)} />
              <span className={cn('text-sm text-moss-900', exam && 'font-semibold')}>{what}</span>
            </span>
          </li>
        ))}
      </ul>
      <div className={FOOT}>
        <span className={cn(fx.pop, 'inline-flex origin-left items-center gap-1.5')} style={at(0)}>
          <FileText size={12} strokeWidth={2} />
          Read from ma242_syllabus.pdf
        </span>
      </div>
    </div>
  );
}

/** A new midterm score pulls in from Gradescope and the grade follows it. */
function Grades() {
  const rows: [string, string, ReactNode, string, number][] = [
    ['Problem sets', '40%', '94', 'w-[94%]', 0],
    ['Midterms', '35%', <Swap key="midterms" when={1700} was="84" now="88" />, 'w-[88%]', 160],
    ['Final', '25%', '', 'w-0', 0],
  ];
  return (
    <div className={SHEET}>
      <div className="flex items-end justify-between gap-3">
        <span className="flex items-baseline gap-2">
          <Swap when={1900} was="89.3" now="91.2" className="font-serif text-[2.5rem] font-semibold leading-none text-moss-900" />
          <span className="rounded-sm border border-leaf-500 bg-leaf-50 px-2 py-0.5 text-sm font-semibold text-brand-forest">
            <Swap when={1900} was="B+" now="A−" />
          </span>
        </span>
        <span className="text-xs text-moss-500">MA 242</span>
      </div>
      <div className="mt-4 flex flex-col gap-2.5">
        {rows.map(([name, weight, score, fill, when]) => (
          <span key={name} className="flex items-center gap-2.5 text-xs">
            <span className="w-[11ch] shrink-0 text-sm text-moss-900">{name}</span>
            <span className="w-7 shrink-0 text-moss-500">{weight}</span>
            <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-moss-75">
              <span className={cn(fx.grow, 'block h-full rounded-full bg-brand-forest', fill)} style={at(200 + when)} />
            </span>
            <span className={cn('w-5 shrink-0 text-right text-sm font-semibold', score ? 'text-moss-900' : 'text-moss-300')}>{score || '–'}</span>
          </span>
        ))}
      </div>
      <div className={FOOT}>
        <span>Weights from your syllabus</span>
        <span className={cn(fx.pop, 'origin-right font-semibold text-moss-700')} style={at(1400)}>
          Gradescope synced
        </span>
      </div>
    </div>
  );
}

const ART: Record<FeatureId, (props: { playing: boolean }) => ReactNode> = {
  tutor: Tutor,
  quiz: Quiz,
  flashcards: Flashcards,
  guide: Guide,
  notes: Notes,
  calendar: Calendar,
  grades: Grades,
  tree: Tree,
};

/** The feature's picture. `playing`: its card is at the front of a deck
 *  that is on screen (the CSS pictures read that off the card itself; the
 *  study guide's recording is told). */
export function FeatureArt({ id, playing }: { id: FeatureId; playing: boolean }) {
  const Art = ART[id];
  return <Art playing={playing} />;
}
