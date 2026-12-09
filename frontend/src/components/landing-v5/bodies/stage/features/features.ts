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
    picture: 'A tutor chat about eigenvalues: the reply names the lecture slide it came from and ends with a question.',
    hue: 'var(--c-plum)',
  },
  {
    id: 'quiz',
    name: 'Quizzes',
    title: 'Quizzes that find your weak spots',
    line: 'Every question comes from your course materials, and the difficulty re-tunes after each answer.',
    picture: 'A quiz question on eigenvalues with the right answer picked, and a harder question next.',
    hue: 'var(--c-amber)',
  },
  {
    id: 'flashcards',
    name: 'Flashcards',
    title: 'Cards that know when you’ll forget',
    line: 'Make a deck for a course or bring your own. Each card comes back right before you would forget it.',
    picture: 'A flashcard on eigenvalues with its answer shown, and three ratings that set when it returns.',
    hue: 'var(--c-teal)',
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
    picture: 'A lecture note on eigenvalues with three concepts found in it.',
    hue: 'var(--c-rust)',
  },
  {
    id: 'calendar',
    name: 'Calendar',
    title: 'Paste a syllabus, get a semester',
    line: 'Every problem set, quiz and exam is read from your syllabus and placed on your calendar.',
    picture: 'October’s deadlines for MA 242, read from the syllabus, with Exam 2 on the 20th.',
    hue: 'var(--c-sky)',
  },
  {
    id: 'grades',
    name: 'Grades',
    title: 'Your real grade, always current',
    line: 'The weights come straight from your syllabus, and new Gradescope scores pull themselves in.',
    picture: 'A course grade of 91.2, broken down by the syllabus’s categories and their weights.',
    hue: 'var(--c-rose)',
  },
  {
    id: 'tree',
    name: 'Knowledge tree',
    title: 'See what you know and what’s next',
    line: 'Every concept in your courses is a node on your tree. It changes colour as you learn it, so you always know what to study next.',
    picture: 'A knowledge tree of six linear algebra concepts. After a quiz, Eigenvalues moves from struggling to learning.',
    hue: 'var(--c-brown)',
  },
];

/** The card's face and its picture's well, lightened from its hue. */
export const faceOf = (hue: string) => `color-mix(in oklab, ${hue} 22%, var(--bg-panel))`;
export const wellOf = (hue: string) => `color-mix(in oklab, ${hue} 8%, var(--bg-panel))`;

export const tabId = (id: FeatureId) => `features-tab-${id}`;
export const panelId = (id: FeatureId) => `features-panel-${id}`;
