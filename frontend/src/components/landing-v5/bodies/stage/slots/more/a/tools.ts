/**
 * The index's tools, in the order its rows read: a name and one line
 * each, every line a fact the app supports. What each pane shows lives in
 * ToolPane; the order follows the stage's week (the guide written after
 * Saturday's quiz first, then the cards on the same concept, what Exam 2
 * can do to the grade, the calendar with Exam 2 on it, and the files it all
 * came from). Grades, the one a visitor can try, is the middle row, open on
 * arrival.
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
  { key: 'grades', name: 'Grades', line: 'Try a score on what’s left and see the grade.' },
  { key: 'calendar', name: 'Calendar', line: 'Exam and due dates, read off your syllabi.' },
  { key: 'library', name: 'Library', line: 'Every file you upload, summarized.' },
];

/** The header focus moves to from header `at` on a key (the accordion
 *  pattern's optional keys: Up / Down step, wrapping; Home / End), or null
 *  for any other key. Focus only: Enter and Space open (the header is a
 *  button), so an arrow never opens a pane the visitor did not ask for. */
export function headerForKey(key: string, at: number): number | null {
  const n = TOOLS.length;
  switch (key) {
    case 'ArrowDown':
      return (at + 1) % n;
    case 'ArrowUp':
      return (at - 1 + n) % n;
    case 'Home':
      return 0;
    case 'End':
      return n - 1;
    default:
      return null;
  }
}
