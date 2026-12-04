'use client';

/**
 * The 'play' body below the hero (bodies/registry.ts: Play). The visitor
 * drives: one operable workspace where choosing a concept drives the tutor
 * replay and the quiz, and answers move the graph.
 *
 * DESIGN PLAN
 *
 * Idea. The product is the section (Struggly's playable task, Brilliant's
 * widget). After the act's last line, "See what you know.", the page hands
 * the visitor the semester it just drew: "Then grow it." Everything rich on
 * the page is the app's own components on the sample semester; the marketing
 * words stay at one label, one statement, one sentence per section.
 *
 * Sections, in order (about 5.6 screens at 1440x900, 4.1 under reduced
 * motion, where the act is one still frame; the weight is the workspace,
 * not more sections):
 *   1. Constellation (kit): the one pin; skip link lands on the workspace.
 *   2. Workspace: label "Your turn", D3 "Then grow it.", one instruction
 *      sentence, then the frame (text layout: copy left, frame the full
 *      measure under it, so the statement starts on the graph's edge). A
 *      full section's top air, so the act's "See what you know." and this
 *      statement read as two beats, not one crowded screen.
 *   3. PlayIndex (D2, the kit's items): study guides, flashcards, notes, on
 *      one row of three under a hairline, in a coda's tighter air, so it
 *      never repeats the answers' hairline rows right under it.
 *   4. Answers (kit): cheating, wrong answers, ChatGPT, files.
 *   5. Ending (kit, D1): the page's largest words and the one button.
 *
 * The workspace (lg and up; 13fr | 11fr):
 *
 *   ┌──────────────────────────────────────────┬────────────────────────────┐
 *   │ (● Eigenvalues MA 242) (● AVL rotations)  │ ( Tutor | Quiz )           │  band
 *   │ (● Sampling STAT 101)                     │                            │
 *   ├──────────────────────────────────────────┼────────────────────────────┤
 *   │                                          │ Eigenvalues  MA 242        │
 *   │     KnowledgeGraph, mastery colours,     │   Recorded Socratic session│
 *   │     hubs brown, eased into the chosen    │   Show all [Answer its quiz]│
 *   │     concept's course; it ringed          │ ChatPanel replay           │
 *   │                                          │   or the quiz question:    │
 *   │                                          │   AnswerOption x4, verdict,│
 *   │ ● Mastered ● Learning ● … ● Course       │   ProgressDots, Submit     │
 *   │ Recorded sessions for 3 of 22 concepts.  │ [composer: "A recorded     │
 *   │ The rest need your own materials.        │  session, replayed"]       │
 *   └──────────────────────────────────────────┴────────────────────────────┘
 *
 *   "Answer its quiz" is in the replay's header from arrival (beside "Show
 *   all", then "Replay"): the quiz tab, focus on the question; nothing
 *   switches on its own. The chip band and the toggle's band share a row
 *   and grow together if the chips wrap; the course codes show only while
 *   the chip band has room for them (a container query).
 *
 *   Below lg it stacks: chips, toggle, then for the tutor the panel with
 *   the graph (320 px, 400 from sm) under it, and for the quiz a short
 *   graph lane (200 px) above the question that sticks to the top of the
 *   screen while the visitor answers, so the node an answer moves is in
 *   view. A lane too small for a course frames the course and slides with
 *   the zoom as one move; nothing is sliced at its edge. Chips, toggle and
 *   buttons are 44 px on touch; the graph's zoom buttons hide there.
 *
 * Three concepts have a recorded session, one per course and one per tutor
 * mode (Eigenvalues Socratic, AVL rotations Teach-back, Sampling
 * Expository), each with its own question bank on the fixture quiz model.
 * Any other concept can be clicked on the graph and says plainly that its
 * sessions need the student's own materials.
 *
 * Type. Kit steps only: LABEL, D3 for the workspace's statement (it sits
 * above a frame), D2 for the index, D1 for the ending. Inside the frame the
 * app's own type (h-serif titles, the quiz's stem at the app's scale, a
 * step smaller to fit the panel's measure).
 *
 * Motion (one lead at a time):
 *   - copy group: the kit entrance, once;
 *   - frame half in view: the graph eases from the whole semester into MA
 *     242 (the explanatory motion); the replay's next line follows after its
 *     own 1.1 s pause, so the two never start together. A recorded turn
 *     arrives whole (the app's message fade), never streamed word by word;
 *   - a pick: the graph eases to that course and the ring moves (on a
 *     narrow lane the canvas slides with that zoom, as one move); the new
 *     pane fades in over 180 ms, the old one goes at once;
 *   - an answer: the verdict and the concept mark's growth (the app's), and
 *     the node's colour on the graph and the chip's dot, together, over
 *     420 ms; every mark of a concept is in its tier's colour (TierMark);
 *   - reduced motion: graph opens framed, replays finished, fades only.
 *
 * Accessibility. The frame is operable (a named group with a summary). The
 * chips are a radio group, the toggle the app's pressed-state buttons, both
 * pointing at the panel; the panes not shown are inert and hidden; the
 * replay's log is not live; the quiz is a radiogroup with roving focus and
 * a live verdict that names the change in words. A control that takes the
 * visitor elsewhere, or removes itself, hands focus on.
 */
import { Answers, Constellation, Ending, LandingSection, type BodyProps } from '../../kit';
import { PlayIndex } from './PlayIndex';
import { Workspace } from './Workspace';

export function Body({ onBeta, ctaLabel }: BodyProps) {
  return (
    <>
      {/* Kit workaround: from md up the act's md:h-[270vh] outranks its own
          motion-reduce:h-auto, which left about 1.7 blank screens under
          reduced motion. */}
      <div className="contents motion-reduce:[&>section]:h-auto">
        <Constellation skipTo="play" />
      </div>
      <LandingSection
        id="play"
        label="Your turn"
        statement="Then grow it."
        sentence="Pick a concept, replay its tutor session, then answer its quiz and watch the graph move."
        layout="text"
        testid="landing-play"
      >
        <Workspace />
      </LandingSection>
      <PlayIndex />
      <Answers />
      <Ending onBeta={onBeta} ctaLabel={ctaLabel} />
    </>
  );
}
