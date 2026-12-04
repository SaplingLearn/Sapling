import type { TourPage } from "./tourPages";

export const DASHBOARD_TOUR = {
  path: "/dashboard",
  title: "Dashboard",
  steps: [
    {
      id: "dashboard-graph",
      target: '[data-tour-anchor="dashboard-stage-graph"], [data-tour-anchor="dashboard-graph"], h1',
      title: "Explore your knowledge graph",
      description: "See how your concepts connect and which ones need review.",
    },
    {
      id: "dashboard-plan",
      target: '[data-testid="dashboard-plan"], [data-tour-anchor="dashboard-upcoming"], h1',
      title: "See what’s next",
      description: "Check upcoming deadlines and see what to study today.",
    },
  ],
} satisfies TourPage;

export const TUTOR_TOUR = {
  path: "/learn",
  title: "Tutor",
  steps: [
    {
      id: "tutor-topic",
      target: '[data-tour-anchor="tutor-setup"], [data-testid="tutor-back-to-learn"], h1',
      title: "Choose how to learn",
      description: "Pick a topic and a session mode. Add a course to give Tutor context.",
    },
    {
      id: "tutor-recent",
      target: '[data-tour-anchor="tutor-recent"], [data-testid="tutor-back-to-learn"], h1',
      title: "Pick up where you left off",
      description: "Reopen a past session from Recent sessions.",
    },
  ],
} satisfies TourPage;

const studyEmpty = {
  target: '[data-tour-anchor="study-empty"]',
  title: "Add a course to start studying",
  description: "Your course unlocks a roadmap and targeted practice.",
};

export const STUDY_TOUR = {
  path: "/study",
  title: "Study",
  steps: [
    {
      id: "study-tools",
      target: 'nav[aria-label="Study tools"]',
      fallback: studyEmpty,
      title: "Pick a course and practice",
      description: "Choose a course, then open a study tool such as Flashcards.",
    },
    {
      id: "study-roadmap",
      target: 'section[aria-label="Roadmap"]',
      fallback: studyEmpty,
      title: "Follow your roadmap",
      description: "See which concepts to review and what to study next for your exam.",
    },
  ],
} satisfies TourPage;
