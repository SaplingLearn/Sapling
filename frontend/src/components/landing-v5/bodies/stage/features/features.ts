/**
 * The features the section walks through (StageFeatures): one card each, in
 * the tabs' order. Each card says one thing about one tool and shows a small
 * picture of it in use (FeatureArt) on the sample semester's MA 242.
 *
 * `hue` is the card's colour: one of the app's categorical colours, which
 * the card lightens into its face and, lighter still, the well its picture
 * sits in. Neighbours in the deck are far apart on the wheel, so the fan
 * reads as separate cards.
 */

export type FeatureId = 'tutor' | 'quiz' | 'flashcards' | 'guide' | 'notes' | 'calendar' | 'grades' | 'tree';

export interface Feature {
  id: FeatureId;
  /** The tab's name, and the card's label. */
  name: string;
  /** The card's heading. */
  title: string;
  /** One or two sentences under it. */
  line: string;
  /** What the picture shows, for a reader who cannot see it. */
  picture: string;
  hue: string;
  /** How long the deck rests on this card when its picture needs longer
   *  than the others' (ms; StageFeatures TURN_EVERY_MS otherwise). */
  stay?: number;
}

export const FEATURES: Feature[] = [
  {
    id: 'tutor',
    name: 'Tutor',
    title: 'It asks, you answer',
    line: 'The tutor questions you toward the idea and answers from your own slides and notes, with the source shown.',
    picture: 'A recording of a tutor chat on eigenvalues: the tutor searches the student’s files, answers from the Lecture 14 slides with the file shown, ends on a question, and follows up on the student’s answer.',
    hue: 'var(--c-plum)',
    stay: 14200,
  },
  {
    id: 'quiz',
    name: 'Quizzes',
    title: 'Quizzes that find your weak spots',
    line: 'Every question comes from your course materials, pitched at how well you know the concept, and each answer is marked and explained as you go.',
    picture: 'A quiz on Eigenvalues: an easy question answered right, a typed answer marked correct, a harder question missed with the right answer explained, and the results moving Eigenvalues from 26% to 47%.',
    hue: 'var(--c-amber)',
    stay: 16000,
  },
  {
    id: 'flashcards',
    name: 'Flashcards',
    title: 'Cards that know when you’ll forget',
    line: 'Make a deck for a course or bring your own. Each card comes back right before you would forget it.',
    picture: 'A recording of Flashcards in Sapling: the MA 242 Due today deck played, each card turned over to its answer and rated, until the deck is complete.',
    hue: 'var(--c-teal)',
    stay: 15700,
  },
  {
    id: 'guide',
    name: 'Study guides',
    title: 'A study guide built from your gaps',
    line: 'Before an exam, Sapling writes a guide from your uploads and spends the most pages on what you keep missing.',
    picture: 'The Exam 2 study guide in Sapling: the most room for Eigenvalues, a worked example played step by step, and a check question answered.',
    hue: 'var(--c-sage)',
    // The recording reaches the worked example and its check question.
    stay: 9500,
  },
  {
    id: 'notes',
    name: 'Notes',
    title: 'Notes that feed your map',
    line: 'Write the way you always do. Sapling pulls out the concepts and links them to your knowledge map.',
    picture: 'A lecture note on eigenvalues typed in the Notetaker; Sapling links Eigenvalues, Determinants and Null space with how well each is known, then summarizes the note and starts a quiz from it.',
    hue: 'var(--c-rust)',
    stay: 14500,
  },
  {
    id: 'calendar',
    name: 'Calendar',
    title: 'Upload a syllabus, get a semester',
    line: 'Every problem set, quiz and exam is read from your syllabus and placed on your calendar.',
    picture: 'A recording of the Sapling calendar: MA 242’s syllabus is imported, October fills with its problem sets, quizzes and Exam 2 on the 20th, and Exam 2 opens with the concepts it covers.',
    hue: 'var(--c-sky)',
    stay: 12500,
  },
  {
    id: 'grades',
    name: 'Grades',
    title: 'Your real grade, always current',
    line: 'The weights come straight from your syllabus, new Gradescope scores pull themselves in, and the predictor shows what the final needs.',
    picture: 'MA 242’s gradebook in Sapling: a Gradescope sync brings in Exam 1, the grade goes from a B+ to an A−, and the grade predictor shows a 95 on the final makes it an A.',
    hue: 'var(--c-rose)',
    stay: 14500,
  },
  {
    id: 'tree',
    name: 'Knowledge tree',
    title: 'See what you know and what’s next',
    line: 'Every concept in your courses is a node on your tree. It changes colour as you learn it, so you always know what to study next.',
    picture: 'MA 242 on the knowledge tree: Eigenvalues, struggling, lights up the concepts around it and opens its card, and after a quiz it turns from struggling to learning, with Diagonalization next.',
    hue: 'var(--c-brown)',
    stay: 14000,
  },
];

/** The card's face and its picture's well, lightened from its hue. */
export const faceOf = (hue: string) => `color-mix(in oklab, ${hue} 22%, var(--bg-panel))`;
export const wellOf = (hue: string) => `color-mix(in oklab, ${hue} 8%, var(--bg-panel))`;

export const tabId = (id: FeatureId) => `features-tab-${id}`;
export const panelId = (id: FeatureId) => `features-panel-${id}`;
