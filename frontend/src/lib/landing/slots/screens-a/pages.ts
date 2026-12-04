/**
 * The app tour's pages (stage slot "screens", variant a): which of the app's
 * main-nav destinations the window shows, and how. The nav itself is the
 * app's own list (lib/navFeatures NAV_SECTIONS): its sections, order, labels
 * and icons, keeping only the destinations shown here, so the tour's sidebar
 * is the app's sidebar with two rows left out (Achievements, which has
 * nothing earned in the sample account, and Course Planner, which is not
 * built yet).
 *
 * A page is either a real screenshot from public/gallery (1440 x 900, taken
 * from the sample account of Maya Ellis) cropped to its page area, or the
 * app's own component on fixture data (the calendar, ./calendar). A crop is
 * given in the screenshot's own pixels: the top-left corner the pane starts
 * at, and the scale the shot is drawn at. `wide` is the crop from a tablet
 * up (the pane is a page wide, so the scale keeps the app's 13 px text at
 * 11 px or more, and the pane's edge crops the rest); `phone` is a crop of
 * the page's top-left at a legible scale (13 px text at 9 px or more), its
 * content 16 px or more inside the pane, never the whole page shrunk.
 */
import { NAV_SECTIONS, type NavSection } from '@/lib/navFeatures';

export interface Crop {
  /** The screenshot is drawn at this scale (1 = its own pixels). */
  scale: number;
  /** The screenshot pixel at the pane's top-left corner. */
  x: number;
  y: number;
}

export interface ShotView {
  kind: 'shot';
  src: string;
  wide: Crop;
  phone: Crop;
}

export interface LiveView {
  kind: 'calendar';
}

export interface TourPage {
  /** The nav row this page is (NAV_SECTIONS href). */
  href: string;
  /** The nav row's label and icon, from the app's nav list. */
  label: string;
  icon: string;
  /** The caption: what the page does for the student, bold lead first. */
  lead: string;
  rest: string;
  /** What the picture shows, for a reader who cannot see it. */
  alt: string;
  view: ShotView | LiveView;
}

/** The screenshots' width and height. */
export const SHOT_W = 1440;
export const SHOT_H = 900;

/** The September shots: a 232 px sidebar, the page from x = 232. Drawn at
 *  0.855 the page area (1208 px) fills a 1032 px pane: 13 px text is 11. */
const PAGE: Crop = { scale: 0.855, x: 232, y: 0 };

const shot = (name: string, phone: Crop, wide: Crop = PAGE): ShotView => ({ kind: 'shot', src: `/gallery/shot-${name}.png`, wide, phone });

type PageCopy = Omit<TourPage, 'href' | 'label' | 'icon'>;

const PAGES: Record<string, PageCopy> = {
  '/dashboard': {
    lead: 'Every course on one map.',
    rest: 'Each concept coloured by how well you know it.',
    alt: 'The dashboard: “Good morning, Maya” above a map of 13 concepts across four courses, each course a cluster of coloured nodes, with a key for mastered, learning, struggling and unexplored.',
    // The November shot: the framed shell, the page a panel from (64, 8).
    view: shot('tree', { scale: 0.7, x: 72, y: 16 }, { scale: 0.77, x: 78, y: 8 }),
  },
  '/learn': {
    lead: 'A tutor that asks before it tells.',
    rest: 'With your course’s map beside the chat.',
    alt: 'The tutor: a Socratic session on Recursion in CS101, two questions and the tutor’s replies, beside the course’s knowledge map and the concept in focus, marked needs work.',
    view: shot('learn', { scale: 0.86, x: 245, y: 0 }),
  },
  '/study': {
    lead: 'Flashcards that come back when they’re due.',
    rest: 'Rate each one forgot, hard or easy.',
    alt: 'Flashcards in Study: card 1 of 6, from Linear Algebra, asks “What is an eigenvalue?”, with Forgot, Hard and Easy under it.',
    view: shot('study', { scale: 0.72, x: 242, y: 0 }),
  },
  '/library': {
    lead: 'Everything you upload, summarised.',
    rest: 'Filed by course, with a line on each file.',
    alt: 'The library: three uploaded files (a cell biology study guide, linear algebra lecture notes and the CS101 syllabus), each with its course, date and a one-line summary.',
    view: shot('library', { scale: 0.95, x: 248, y: 0 }),
  },
  '/calendar': {
    lead: 'Every date from your syllabi.',
    rest: 'Exams, quizzes and homework, soonest first.',
    alt: 'The calendar’s agenda on Monday 9 March: this week a MATH210 problem set, a CS101 lab and a BIO110 lab report; next week MATH210’s Exam 2 on Tuesday, then a CS101 problem set and an ENG150 essay draft.',
    view: { kind: 'calendar' },
  },
  '/social': {
    lead: 'A room for your class.',
    rest: 'Plan a session with classmates and share what you made.',
    alt: 'A study room, CS101 Study Group: Maya and a classmate plan a Thursday session on recursion, and he asks her to bring the study guide.',
    view: shot('social', { scale: 0.8, x: 236, y: 0 }),
  },
  '/gradebook': {
    lead: 'Your grades, course by course.',
    rest: 'Where each course stands, and the term’s GPA.',
    alt: 'Grades for Spring 2026: CS101 at A− (90.0%) and MATH210 at B− (82.3%), with a term GPA of 3.13.',
    view: shot('gradebook', { scale: 0.9, x: 236, y: 0 }),
  },
  '/notetaker': {
    lead: 'Notes that know your course.',
    rest: 'Summarise one, quiz yourself, or send it to the tutor.',
    alt: 'The notetaker: a MATH210 note, Vectors Overview, open beside the list of notes, with Sapling’s actions to summarise it, extract its concepts, generate a quiz or send it to the tutor.',
    view: shot('notetaker', { scale: 0.72, x: 243, y: 16 }),
  },
};

/** The app's nav list, keeping only the destinations the tour shows. */
export const TOUR_SECTIONS: NavSection[] = NAV_SECTIONS.map((s) => ({
  ...s,
  items: s.items.filter((i) => i.href in PAGES),
})).filter((s) => s.items.length > 0);

/** The tour's pages, in the nav's order. */
export const TOUR_PAGES: TourPage[] = TOUR_SECTIONS.flatMap((s) =>
  s.items.map((i) => ({ href: i.href, label: i.label, icon: i.icon, ...PAGES[i.href] })),
);

/** How long the tour stays on a page while it plays by itself. */
export const DWELL_MS = 6500;
