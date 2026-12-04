import { NAV_SECTIONS, navFlagForPath, type NavItem } from "@/lib/navFeatures";

import { DASHBOARD_TOUR, STUDY_TOUR, TUTOR_TOUR } from "./additionalTourPages";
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
  DASHBOARD_TOUR,
  TUTOR_TOUR,
  STUDY_TOUR,
  {
    path: "/library",
    title: "Library",
    steps: [
      {
        id: "library-upload", target: '[data-testid="library-upload"]',
        title: "Add your course materials",
        description: "Add a course first, then upload your syllabus, slides, or notes.",
      },
      {
        id: "library-search", target: 'div:has(> [data-testid="library-search"])',
        title: "Find what you need",
        description: "Search by title or concept. Use Type and Sort to narrow the list.",
      },
      {
        id: "library-documents", target: '[data-testid^="library-doc-"], [data-testid="library-course-switcher"]',
        practice: { control: '[aria-haspopup="dialog"]', details: '[data-testid="library-doc-menu"]' },
        title: "Work with a document",
        description: "Open the three-dot menu to see the document’s summary and key concepts.",
      },
    ],
  },
  {
    path: "/calendar",
    title: "Calendar",
    steps: [
      {
        id: "calendar-views", target: '[data-testid="calendar-view"]',
        title: "Choose a calendar view",
        description: "See deadlines in Agenda, Week, Month, or Semester.",
      },
      {
        id: "calendar-import", target: '[data-testid="calendar-import-syllabus"]',
        title: "Import syllabus dates",
        description: "Bring assignment and exam dates into Calendar from a syllabus.",
      },
      {
        id: "calendar-more", target: '[data-testid="calendar-more"]',
        title: "Manage your Calendar",
        description: "Use More to add a date, export your calendar, or connect Google Calendar.",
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
      title: `${page.title} walkthrough complete`,
      description: `When you’re ready, select the ${next.title} icon in the navigation.`,
    }];
  });
}

const fullTour = buildTourSteps(TOUR_PAGES, {});

const retiredSteps = new Map([
  ["library-organize", "library-search"],
  ["library-guides", "handoff:/library"],
  ["calendar-courses", "calendar-import"],
  ["calendar-events", "calendar-more"],
]);

export function resumeTourIndex(steps: TourStep[], savedId: string | undefined): number {
  const currentId = retiredSteps.get(savedId ?? "") ?? savedId;
  const savedPosition = fullTour.findIndex(step => step.id === currentId);
  const positionById = new Map(fullTour.map((step, position) => [step.id, position]));
  return steps.findIndex(step => (positionById.get(step.id) ?? -1) >= savedPosition);
}
