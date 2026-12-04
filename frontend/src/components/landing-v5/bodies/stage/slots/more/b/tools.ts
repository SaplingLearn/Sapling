/**
 * The tools the tour shows, in the order a student meets them in the week
 * before Exam 2: the date arrives (calendar), the guide is written for it,
 * the cards keep it, and the grade page says what it needs. Each is the
 * app's real screen on the sample semester, in its own chunk (./panes),
 * fetched when its tab is first shown or about to be.
 *
 * `line` is the one sentence under the frame: what changes for the student,
 * not the tool's name again. `summary` is the frame's text alternative: what
 * is on it, for a reader who cannot see it. Every claim is something the app
 * does (owner rules: no behaviour it lacks), checked in backend/:
 *
 *   - calendar: a syllabus's dated work is saved as the student's dates
 *     (services/documents/persistence.py _save_orchestrator_syllabus,
 *     source "syllabus"), the upload's own step.
 *   - guide: the weaker the concept, the more room (services/study_guides/
 *     plan.py TIER_ROOM), with the student's history on by default
 *     (models/study_guide.py use_history = True).
 *   - cards: generated from the student's library documents for the course,
 *     with the concepts they are weak on (services/flashcards/generation.py
 *     generate; context.py _get_weak_concepts). There is NO review schedule:
 *     every card's due_at is None (services/flashcards/cards.py), so nothing
 *     here says when a card comes back.
 *   - grades: the categories are the syllabus's weights once the student
 *     applies it (services/gradebook/syllabus.py), and the grade page works
 *     out what the rest of the term needs for the next letter
 *     (screens/Gradebook/Course CompositionStatus) and predicts a score.
 */
import dynamic from 'next/dynamic';
import type { ComponentType } from 'react';
import type { StageState } from '@/components/landing-v5/kit';

export type PaneProps = { stage: StageState };
type PaneModule = Promise<{ Pane: ComponentType<PaneProps> }>;

export interface Tool {
  key: string;
  /** The tab. */
  name: string;
  /** The tab on a phone's segmented control, where `name` would not fit. */
  short?: string;
  /** The sentence under the frame. */
  line: string;
  /** The frame's accessible name. */
  frame: string;
  /** The frame's one-sentence description. */
  summary: string;
  /** Fetches the pane's chunk (call it early to have it ready). */
  load: () => PaneModule;
  Pane: ComponentType<PaneProps>;
}

const tool = (t: Omit<Tool, 'Pane'>): Tool => ({
  ...t,
  Pane: dynamic(() => t.load().then((m) => m.Pane), { ssr: false, loading: () => null }),
});

export const TOOLS: readonly Tool[] = [
  tool({
    key: 'calendar',
    name: 'Calendar',
    line: 'Exam 2 is on your calendar the day your syllabus goes in.',
    frame: 'Calendar',
    summary:
      'The calendar on a Saturday in October, with sample dates read off three syllabi: next week MA 242’s Exam 2 on Tuesday, three days away, a CS 112 problem set and a STAT 101 quiz, with the month and the busiest week beside them.',
    load: () => import('./panes/CalendarPane'),
  }),
  tool({
    key: 'guide',
    name: 'Study guides',
    short: 'Guides',
    line: 'Your guide for Exam 2 gives the most room to what you know least.',
    frame: 'Study guide',
    summary:
      'A study guide for MA 242’s Exam 2, three days away: its space bar gives Eigenvalues the most room, it opens with three takeaways, and its outline and progress sit beside it.',
    load: () => import('./panes/GuidePane'),
  }),
  tool({
    key: 'cards',
    name: 'Flashcards',
    line: 'Cards written from your own course files, aimed at your weakest concepts.',
    frame: 'Flashcards',
    summary:
      'A sample MA 242 deck in review, card 3 of 8 with two cards rated: the card turns over to its answer and is rated easy, and the next one turns over.',
    load: () => import('./panes/FlashcardsPane'),
  }),
  tool({
    key: 'grades',
    name: 'Grades',
    line: 'See what you need on Exam 2 for the grade you want.',
    frame: 'Grades',
    summary:
      'MA 242’s grade page with sample scores: the grade split by the syllabus’s weights and what the rest of the term needs for a B+; on a wide screen, the predictor with 44 of 50 on Exam 2 and the grade that would give.',
    load: () => import('./panes/GradesPane'),
  }),
];
