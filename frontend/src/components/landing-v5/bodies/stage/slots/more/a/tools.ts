/**
 * The index's tools, in the order the list reads them: a name and one line
 * each, every line a fact the app supports. What each pane shows lives in
 * ToolPane; the order follows the stage's week (the guide written after
 * Saturday's quiz first, then the cards on the same concept, the calendar
 * with Exam 2 on it, what Exam 2 does to the grade, and the files it all
 * came from).
 *
 * Each line is checked in the backend:
 *   guides     services/study_guides (a guide is for an exam, an assignment
 *              or the whole course; models/study_guide.py)
 *   cards      services/flashcards/generation.py generate (grounded on the
 *              course's library documents) and importing.py generate_flashcards
 *              ("LOW MASTERY on these concepts — prioritize them"). The app
 *              has no review scheduler (cards.py: due_at is always None), so
 *              no line may say cards come back on a schedule.
 *   calendar   agents/syllabus_extraction.py (dated work read off a syllabus)
 *   grades     the gradebook's predictor (components/Gradebook/
 *              GradePredictorPanel): scores on ungraded work, never saved
 *   library    services/documents/stream.py (every upload is classified,
 *              then summarized and its concepts read)
 */

export type ToolKey = 'guide' | 'cards' | 'calendar' | 'grades' | 'library';

export interface Tool {
  key: ToolKey;
  name: string;
  line: string;
}

export const TOOLS: readonly Tool[] = [
  { key: 'guide', name: 'Study guides', line: 'For an exam, an assignment or the whole course.' },
  { key: 'cards', name: 'Flashcards', line: 'Written from your course files, your weak spots prioritized.' },
  { key: 'calendar', name: 'Calendar', line: 'Exam and due dates, read off your syllabi.' },
  { key: 'grades', name: 'Grades', line: 'Try a score on what’s left and see the grade.' },
  { key: 'library', name: 'Library', line: 'Every file you upload, summarized.' },
];

/** The index's next tool from `at` by `by` (wrapping), for the arrow keys. */
export const stepTool = (at: number, by: number) => (at + by + TOOLS.length) % TOOLS.length;

/** A tool from a keyboard key on the (horizontal) tab row, or null for any
 *  other key: the up and down arrows stay the page's. */
export function toolForKey(key: string, at: number): number | null {
  switch (key) {
    case 'ArrowRight':
      return stepTool(at, 1);
    case 'ArrowLeft':
      return stepTool(at, -1);
    case 'Home':
      return 0;
    case 'End':
      return TOOLS.length - 1;
    default:
      return null;
  }
}
