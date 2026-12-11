/**
 * Editorial content for the v4 landing page — gallery cards, FAQ, journal.
 *
 * Ported verbatim from `Sapling Landing v4.dc.html`. Copy is treated as
 * fixed: the gallery `num` values continue the numbering the acts start,
 * and each card's `kind` selects both its bespoke miniature animation and
 * the feature-lab panel it expands into.
 */

import {
  dateLabel,
  readTime,
  type ArticleArt,
  type JournalArticle,
} from './journalArticles';

/** Character set the hero text scrambles through before it settles. */
export const SCRAMBLE = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!<>-_\\/[]{}=+*^?#_';

/** Gallery card kind → the feature-lab panel it opens. */
export const LAB_KIND = {
  quiz: 'quiz',
  flashcards: 'cards',
  notetaker: 'notes',
  guide: 'guide',
  rooms: 'rooms',
  gradebook: 'grades',
  calendar: 'calendar',
  tutor: 'tutor',
} as const;

export type GalleryKind = keyof typeof LAB_KIND;
export type LabKind = (typeof LAB_KIND)[GalleryKind];

export interface GalleryCard {
  kind: GalleryKind;
  /** Two-digit index shown on the card. Continues from the acts. */
  num: string;
  kicker: string;
  title: string;
  desc: string;
  bullets: { t: string }[];
}

export const GAL: GalleryCard[] = [
  {
    kind: 'quiz',
    num: '04',
    kicker: 'Assessment',
    title: 'Quizzes that meet you where you struggle.',
    desc: "Questions re-tune to your level after every answer, pressing where you're strong, slowing down where you're not.",
    bullets: [
      { t: 'Difficulty re-tunes after every single answer.' },
      { t: 'Missed concepts come back right before you’d forget them.' },
      { t: 'Every question is grounded in your own course materials.' },
    ],
  },
  {
    kind: 'flashcards',
    num: '05',
    kicker: 'Recall',
    title: 'Cards that know when you’ll forget.',
    desc: 'Generate decks per course, or bring your own from anywhere. Spaced repetition schedules each card for the moment it matters.',
    bullets: [
      { t: 'Import from paste, CSV, Anki, a URL, even a photo of notes.' },
      { t: 'Again / good / easy ratings set each card’s return date.' },
      { t: 'Every rating feeds mastery back into your graph.' },
    ],
  },
  {
    kind: 'notetaker',
    num: '06',
    kicker: 'Notes',
    title: 'Notes that feed the graph.',
    desc: 'Write like you always do. Sapling extracts the concepts, links them back to the note, and can quiz you on the weakest one.',
    bullets: [
      { t: 'Autosaves while you type. No save button.' },
      { t: 'Concepts are extracted and mapped as you write.' },
      { t: 'Ask questions answered from your own notes.' },
    ],
  },
  {
    kind: 'guide',
    num: '07',
    kicker: 'Exam Prep',
    title: 'A study guide built from your gaps.',
    desc: 'Before each exam, Sapling assembles a guide from your own uploaded materials, weighted toward the concepts you keep missing.',
    bullets: [
      { t: 'Generated per exam, from your actual uploads.' },
      { t: 'Weighted by your miss history, not chapter order.' },
      { t: 'Every section links back to its source.' },
    ],
  },
  {
    kind: 'rooms',
    num: '08',
    kicker: 'Together',
    title: 'Learn next to your classmates.',
    desc: 'Invite your class, compare knowledge graphs side by side, and keep each other honest. The library table, without the library hours.',
    bullets: [
      { t: 'Live rooms with real-time chat.' },
      { t: 'Graphs side by side. See who’s solid where.' },
      { t: 'Turn any gap into a shared quiz in one click.' },
    ],
  },
  {
    kind: 'gradebook',
    num: '09',
    kicker: 'Grade Calculator',
    title: 'Your real grade, always current.',
    desc: 'Categories and weights straight from your syllabus, per-assignment scores, and a live course grade that never lies to you.',
    bullets: [
      { t: 'Weights parsed from your syllabus automatically.' },
      { t: 'Link Gradescope once. New scores pull themselves in.' },
      { t: '“What do I need on the final” math, built in.' },
    ],
  },
  {
    kind: 'calendar',
    num: '10',
    kicker: 'Deadlines',
    title: 'Paste a syllabus. Get a semester.',
    desc: 'Every problem set, quiz, and midterm extracted from the syllabus and placed on your calendar automatically, before week one is over.',
    bullets: [
      { t: 'Whole-semester extraction from one paste.' },
      { t: 'Assignments, exams, and office hours, all placed.' },
      { t: 'Study blocks suggested around your weakest concepts.' },
    ],
  },
  {
    kind: 'tutor',
    num: '11',
    kicker: 'AI Tutor',
    title: 'It asks. You answer.',
    desc: 'Three modes on the same concept. Socratic questions you toward it, expository explains it from your own materials, teachback makes you do the explaining.',
    bullets: [
      { t: 'Never hands over the solution, by design.' },
      { t: 'Grounded in your uploads, with the sources shown.' },
      { t: 'Teachback finds the gap you did not know you had.' },
    ],
  },
];

export interface Faq {
  q: string;
  a: string;
}

export const FAQS: Faq[] = [
  {
    q: 'Isn’t using AI to study just cheating?',
    a: 'Not the way Sapling works, because it never hands you an answer to copy. The tutor asks you questions, points you to the slide that covers the idea and has you explain it back in your own words, so the work and the learning stay yours.',
  },
  {
    q: 'Will it just do my homework for me?',
    a: 'Paste in a homework problem and you’ll get a question back or a hint about where to start, but never a finished answer to copy, because the point of a problem set is being able to do it yourself.',
  },
  {
    q: 'How is this different from just using ChatGPT?',
    a: 'ChatGPT starts from zero each time you open it, while Sapling keeps a map of what you know in each course, remembers what you got wrong last week and answers from your own slides and notes. Its study guides also spend the most pages on your weakest topics.',
  },
  {
    q: 'Won’t I become dependent on the AI?',
    a: 'Sapling is built to prevent that, since a concept only turns green when you answer questions on it without help and some checks ask you to explain it in your own words. The goal is that you walk into the exam without us.',
  },
  {
    q: 'What happens to my notes and documents?',
    a: 'Your uploads, notes and messages are encrypted at rest (AES-256), used to build your map and study materials, and never sold or used to train outside models. Your notes and finished work stay private, and with Class intel on, course material like lecture slides can also help your classmates. Delete a document and its data goes with it.',
  },
  {
    q: 'Are tools like Sapling allowed in my classes?',
    a: 'Sapling is a study aid in the same way flashcards, a tutor or a study group are, and it doesn’t write anything you hand in. Every course sets its own rules, though, so check your syllabus, and you can read our position on academic integrity in the Journal.',
  },
  {
    q: 'What does it cost?',
    a: 'It’s free during the beta, and beta testers get every feature while we build along with a say in what we build next. Join the list below to get in line.',
  },
  {
    q: 'What if the AI gets something wrong?',
    a: 'It can, which is why the tutor answers from the course materials you uploaded and shows where each answer came from so you can check it. If something looks wrong, flag it in one click and the tutor fixes its answer.',
  },
];

/**
 * Float delays for the three landing journal cards, paired positionally with
 * the landing posts. Negative delays desynchronise the cards' float loops.
 *
 * Everything else the cards render — tag, date, read time, artwork — comes
 * from the article list via toLandingPosts. The old PostMeta carried an image path,
 * a photo/graph flag and hardcoded comment and like counts (12/84, 31/126,
 * 8/57) with nothing behind them; #601 removed the counts and moved artwork
 * onto the post.
 */
export const POST_FLOAT_DELAYS = ['0s', '-2.5s', '-5s'];

export interface Post {
  tag: string;
  /** Formatted by `dateLabel` — never hand-typed. */
  date: string;
  title: string;
  /** Derived from the article body by `readTime`. */
  time: string;
  excerpt: string;
  art: ArticleArt;
  /** /news/[slug] article this card opens. */
  slug: string;
}

/**
 * The three most recent articles, as landing cards.
 *
 * Derived rather than transcribed: the landing used to hold its own copy of
 * this metadata and had drifted (it tagged the graph post `Under the hood`
 * while every other surface said `Product`). The articles come from the
 * server (`lib/journal/server.ts`, newest first) and only these card fields
 * reach the landing's client bundle; read time is worked out here, on the
 * server, where the body is.
 */
export function toLandingPosts(articles: readonly JournalArticle[]): Post[] {
  return articles.slice(0, 3).map((article) => ({
    tag: article.tag,
    date: dateLabel(article.publishedAt),
    title: article.title,
    time: readTime(article.body),
    excerpt: article.deck,
    art: article.art,
    slug: article.slug,
  }));
}
