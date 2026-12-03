import { NAV_SECTIONS, navFlagForPath, type NavItem } from "@/lib/navFeatures";

import type { TourExampleAsset } from "./TourExample";

type StepDefinition = {
  id: string;
  target: string;
  title: string;
  description: string;
  feature?: string;
  practice?: { control?: string; details?: string };
  example?: TourExampleAsset;
  fallback?: { target: string; title: string; description: string };
};

export type TourPage = {
  path: `/${string}`;
  title: string;
  steps: readonly StepDefinition[];
};

export type TourDestination = Pick<NavItem, "href" | "label" | "icon">;
type TourStepBase = StepDefinition & { path: string; page: string };
export type TourStep = TourStepBase & ({ kind: "feature" } | { kind: "handoff"; destination: TourDestination });

// To add a page, register it in the primary navigation, then insert its
// definition here in the desired order. Keep saved step IDs stable and unique.
// Optional examples accept a video or animation, a still poster, dimensions,
// and a text description. Put media in public/tour and add captions to narrated videos.
export const TOUR_PAGES = [
  {
    path: "/library",
    title: "Library",
    steps: [
      {
        id: "library-upload", target: '[data-testid="library-upload"]',
        title: "Add your course materials",
        description: "This is where your syllabus, slides, and notes become part of your Knowledge Tree. Choose a course when you upload. Add a course first if Upload is disabled.",
      },
      {
        id: "library-organize", target: '[data-testid="library-course-switcher"]',
        title: "Organize by course",
        description: "Use the course picker to switch between classes, all documents, and Trash. Create folders from the Upload menu when you want to group your files.",
      },
      {
        id: "library-search", target: 'div:has(> [data-testid="library-search"])',
        title: "Find what you need",
        description: "Search document titles, summaries, or concepts. Use Type to narrow the results and Sort to change their order.",
      },
      {
        id: "library-documents", target: '[data-testid^="library-doc-"], [data-testid="library-course-switcher"]',
        practice: { control: '[aria-haspopup="dialog"]', details: '[data-testid="library-doc-menu"]' },
        title: "Work with a document",
        description: "Open the document’s three-dot menu to see its summary and key concepts. If your Library is empty, try the sample document.",
      },
      {
        id: "library-guides", target: '[data-testid="library-guides"]', feature: "hide_study",
        title: "Find your study guides",
        description: "Open Study Guides to find and revisit guides for your classes.",
      },
    ],
  },
  {
    path: "/calendar",
    title: "Calendar",
    steps: [
      {
        id: "calendar-views", target: '[data-testid="calendar-view"]',
        practice: {},
        title: "Choose a calendar view",
        description: "Use Agenda for upcoming work, or switch to Week, Month, or Semester. Use the arrows to move through dates and Today to jump back.",
      },
      {
        id: "calendar-courses", target: '[data-testid="calendar-courses"]',
        practice: { details: '[data-testid="calendar-courses-menu"]' },
        title: "Filter by course",
        description: "Use the course menu to show the classes you want to plan for. Choose all courses to see your deadlines together again.",
        fallback: {
          target: '[data-testid="calendar-empty"]',
          title: "Course filters appear when you have calendar items",
          description: "Add an event or import a syllabus to get started. Once Calendar has items, you can filter them by course.",
        },
      },
      {
        id: "calendar-import", target: '[data-testid="calendar-import-syllabus"]',
        title: "Import syllabus dates",
        description: "Import a syllabus to bring its assignment and exam dates into Calendar. Review the dates against your syllabus after importing.",
      },
      {
        id: "calendar-events", target: '[data-testid^="calendar-item-"], [data-testid^="calendar-pill-"], [data-testid^="calendar-mark-"]',
        practice: { control: "button", details: '[data-testid="calendar-popover"], [data-testid^="calendar-expanded-"]' },
        fallback: {
          target: '[data-testid="calendar-empty"]',
          title: "Open assignments and events",
          description: "Once you have Calendar items, select one to see its date, course, and notes.",
        },
        title: "Open an assignment or event",
        description: "Select an item to see its date, course, and notes. Try a sample if one is shown. Your own items can also be edited here.",
      },
      {
        id: "calendar-more", target: '[data-testid="calendar-more"]',
        title: "Add dates, export, or connect Google",
        description: "Use the More menu to add a date yourself, export your calendar, or manage Google Calendar. Sharing dates with Google is optional.",
      },
    ],
  },
] satisfies readonly TourPage[];

export function buildTourSteps(
  pages: readonly TourPage[],
  flags: Readonly<Record<string, string>>,
): TourStep[] {
  const visible = pages.flatMap(page => {
    const flag = navFlagForPath(page.path);
    if (flag && flags[flag] === "on") return [];
    const steps = page.steps.filter(step => !step.feature || flags[step.feature] !== "on");
    return steps.length ? [{ ...page, steps }] : [];
  });

  return visible.flatMap((page, index): TourStep[] => {
    const features = page.steps.map((step): TourStep => ({
      ...step, kind: "feature", path: page.path, page: page.title,
    }));
    const next = visible[index + 1];
    if (!next) return features;
    const nav = NAV_SECTIONS.flatMap(section => section.items).find(item => item.href === next.path);
    return [...features, {
      kind: "handoff", id: `handoff:${page.path}`, path: page.path, page: page.title,
      destination: { href: next.path, label: nav?.label ?? next.title, icon: nav?.icon ?? "chev" },
      target: `a[href=${JSON.stringify(next.path)}]`,
      title: `Find ${next.title} in the navigation`,
      description: `Click ${next.title} in the navigation to start its walkthrough.`,
    }];
  });
}

const fullTour = buildTourSteps(TOUR_PAGES, {});

export function resumeTourIndex(steps: TourStep[], savedId: string | undefined): number {
  const savedPosition = fullTour.findIndex(step => step.id === savedId);
  const positionById = new Map(fullTour.map((step, position) => [step.id, position]));
  return steps.findIndex(step => (positionById.get(step.id) ?? -1) >= savedPosition);
}
