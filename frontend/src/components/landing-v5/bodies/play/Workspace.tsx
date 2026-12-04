'use client';

/**
 * The 'play' body's one rich moment: one operable workspace on the sample
 * semester, in one ProductFrame. Picking a concept (a chip, or a click on
 * the graph) frames its course on the graph and shows its panel: the replay
 * of its recorded tutor session, or its quiz, whose answers move the node on
 * the graph beside it. Desktop: the graph left, the panel right, a band of
 * controls over both. Below lg: chips, toggle, then for the tutor the panel
 * with the graph under it, and for the quiz a short graph lane above the
 * question (an order switch on the tab) that sticks to the top of the
 * screen while the visitor answers, so the node an answer moves is in view
 * with the answers and the button.
 *
 * The DOM order is the reading order of the wide layout, column by column:
 * chips, graph, toggle, panel; the grid places them, and below lg `order`
 * does.
 *
 * Every concept's panes are mounted from the start, stacked in one grid
 * cell with only the chosen one shown, so on a wide window the panel holds
 * the tallest pane's height from arrival (nothing below moves on a first
 * pick) and each concept keeps its replay and its quiz where they were.
 * Below lg only the pane shown takes room. The shown pane fades
 * in (180 ms, opacity only); the one it replaces goes at once, so two rich
 * views never overlap.
 *
 * Focus goes where the visitor is sent: "Answer its quiz" to the question,
 * "Back to …" (which removes its own pane) to the chosen concept's chip.
 */
import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react';
import { DEFAULT_CONCEPT, PLAY_CONCEPTS, nodeOf, playConcept, type PlayConcept } from '@/lib/landing/bodies/play/concepts';
import { cn } from '@/lib/cn';
import { ProductFrame, type StageState } from '../../kit';
import { ConceptChips, PaneBar, chipId, type PaneTab } from './Bars';
import { OtherPane } from './OtherPane';
import { PlayGraph, type GraphFocus } from './PlayGraph';
import { QuizPane, stemIdFor } from './QuizPane';
import { TutorPane } from './TutorPane';

const PANEL_ID = 'landing-play-panel';

function Pane({ shown, children }: { shown: boolean; children: ReactNode }) {
  return (
    <div
      aria-hidden={!shown || undefined}
      inert={!shown || undefined}
      className={cn(
        'flex min-w-0 flex-col',
        shown ? 'visible opacity-100 [transition:opacity_180ms_var(--ease-out)]' : 'invisible opacity-0',
        // Below lg only the pane shown takes room: the panel is as tall as
        // what it shows (a phone's quiz is far shorter than its replay).
        !shown && 'max-lg:hidden',
      )}
    >
      {children}
    </div>
  );
}

/** Focus for the element with this id after the next commit (the pane it
 *  is in is shown and no longer inert by then). */
function useFocusAfter() {
  const next = useRef<string | null>(null);
  useEffect(() => {
    if (!next.current) return;
    document.getElementById(next.current)?.focus();
    next.current = null;
  });
  return (id: string) => {
    next.current = id;
  };
}

function WorkspaceStage({ stage }: { stage: StageState }) {
  const [selected, setSelected] = useState(DEFAULT_CONCEPT.id);
  const [lastRecorded, setLastRecorded] = useState(DEFAULT_CONCEPT.id);
  const [tab, setTab] = useState<PaneTab>('tutor');
  const [focus, setFocus] = useState<GraphFocus>({ courseId: DEFAULT_CONCEPT.courseId, seq: 0 });
  const focusAfter = useFocusAfter();
  const recorded = playConcept(selected);
  const back = playConcept(lastRecorded) ?? DEFAULT_CONCEPT;

  const pick = (id: string) => {
    setSelected(id);
    if (playConcept(id)) setLastRecorded(id);
    setFocus((f) => ({ courseId: nodeOf(id).course_id, seq: f.seq + 1 }));
  };
  const toQuiz = (c: PlayConcept) => {
    setTab('quiz');
    focusAfter(stemIdFor(c));
  };
  const goBack = () => {
    pick(back.id);
    focusAfter(chipId(back));
  };

  // Below lg, a quiz brings the graph up above the question.
  const quizUp = Boolean(recorded) && tab === 'quiz';

  return (
    <div className="grid flex-1 max-lg:content-start lg:grid-cols-[minmax(0,13fr)_minmax(0,11fr)] lg:grid-rows-[auto_1fr]">
      <ConceptChips selected={selected} onPick={pick} controls={PANEL_ID} className="max-lg:order-1 lg:col-start-1 lg:row-start-1" />
      <PlayGraph
        stage={stage}
        selected={selected}
        focus={focus}
        onPick={pick}
        compact={quizUp}
        className={cn(
          'lg:col-start-1 lg:row-start-2',
          // Above the quiz it holds the top of the screen while the visitor
          // reads down to the answers and the button (the frame clips rather
          // than hides its overflow, so it can).
          quizUp
            ? 'max-lg:sticky max-lg:top-0 max-lg:z-10 max-lg:order-3 max-lg:border-b max-lg:border-border max-lg:bg-bg'
            : 'max-lg:order-5 max-lg:border-t max-lg:border-border',
        )}
      />
      <PaneBar recorded={recorded?.name ?? null} tab={tab} onTab={setTab} controls={PANEL_ID} className="max-lg:order-2 lg:col-start-2 lg:row-start-1" />
      <div
        id={PANEL_ID}
        className="pointer-events-auto grid min-w-0 [&>*]:[grid-area:1/1] max-lg:order-4 lg:col-start-2 lg:row-start-2 lg:border-l lg:border-border"
      >
        {PLAY_CONCEPTS.map((c) => (
          <Fragment key={c.id}>
            <Pane shown={selected === c.id && tab === 'tutor'}>
              <TutorPane concept={c} stage={stage} shown={selected === c.id && tab === 'tutor'} onQuiz={() => toQuiz(c)} />
            </Pane>
            <Pane shown={selected === c.id && tab === 'quiz'}>
              <QuizPane concept={c} stage={stage} />
            </Pane>
          </Fragment>
        ))}
        {!recorded && (
          <Pane shown>
            <OtherPane id={selected} back={{ name: back.name, go: goBack }} />
          </Pane>
        )}
      </div>
    </div>
  );
}

export function Workspace() {
  return (
    <ProductFrame
      name="Sample semester"
      summary={`A workspace on a sample semester: the knowledge graph, and for the chosen concept (${DEFAULT_CONCEPT.name} at first) a replay of a recorded tutor session and a three-question quiz whose answers move the concept on the graph. ${PLAY_CONCEPTS.length} concepts have a recorded session.`}
      role="operable"
      touch="scroll-through"
      size="grow"
      className="overflow-clip"
      // Wide: about the frame's real height, which every pick keeps. Below
      // lg the frame is as tall as what it shows, so the floor is the
      // shortest of it (a quiz, about 1090 px on a phone): never a blank band
      // under the quiz. The frame mounts a screen early, so its growth to the
      // replay's height on arrival moves nothing in view.
      reserve="min-h-[clamp(620px,_80svh,_760px)] max-sm:min-h-[calc(1200px_-_30vw)] sm:max-lg:min-h-[1040px]"
      testid="landing-play-workspace"
    >
      {(stage) => <WorkspaceStage stage={stage} />}
    </ProductFrame>
  );
}
