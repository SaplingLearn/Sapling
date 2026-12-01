import { describe, expect, it } from "vitest";
import { buildTourSteps, resumeTourIndex, TOUR_PAGES, type TourPage, type TourStep } from "./tourPages";

const dashboard: TourPage = {
  path: "/dashboard",
  title: "Dashboard",
  steps: [{ id: "dashboard-start", target: "#start", title: "Today’s work", description: "See what’s due." }],
};
const study: TourPage = {
  path: "/study",
  title: "Study",
  steps: [{ id: "study-start", target: "#start", title: "Pick a course", description: "Choose a class to practice." }],
};

function destinations(steps: TourStep[]) {
  return steps.flatMap(step => step.kind === "handoff" ? [step.destination.href] : []);
}

describe("tour page order", () => {
  it("accepts pages before and after the current tour without changing the walkthrough controller", () => {
    const steps = buildTourSteps([dashboard, ...TOUR_PAGES, study], {});
    expect(steps[0].id).toBe("dashboard-start");
    expect(destinations(steps)).toEqual(["/library", "/calendar", "/study"]);
    expect(steps.at(-1)?.id).toBe("study-start");
  });

  it("targets the next available page and omits the outgoing handoff for the final page", () => {
    const steps = buildTourSteps([dashboard, ...TOUR_PAGES, study], { hide_calendar: "on" });
    expect(destinations(steps)).toEqual(["/library", "/study"]);
    expect(steps.some(step => step.path === "/calendar")).toBe(false);
    expect(steps.at(-1)?.kind).toBe("feature");
  });

  it("resumes the previously saved handoff and advances past hidden steps", () => {
    const steps = buildTourSteps(TOUR_PAGES, {});
    expect(steps[resumeTourIndex(steps, "calendar-handoff")].kind).toBe("handoff");

    const withoutGuides = buildTourSteps(TOUR_PAGES, { hide_study: "on" });
    expect(withoutGuides[resumeTourIndex(withoutGuides, "library-guides")].kind).toBe("handoff");

    const withoutCalendar = buildTourSteps(TOUR_PAGES, { hide_calendar: "on" });
    expect(resumeTourIndex(withoutCalendar, "calendar-handoff")).toBe(-1);
  });
});
