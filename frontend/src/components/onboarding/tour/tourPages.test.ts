import { NAV_SECTIONS } from "@/lib/navFeatures";
import { describe, expect, it } from "vitest";
import { buildTourSteps, resumeTourIndex, TOUR_PAGES, type TourPage, type TourStep } from "./tourPages";

const profile: TourPage = {
  path: "/profile",
  title: "Profile",
  steps: [{ id: "dashboard-start", target: "#start", title: "Today’s work", description: "See what’s due." }],
};
const settings: TourPage = {
  path: "/settings",
  title: "Settings",
  steps: [{ id: "study-start", target: "#start", title: "Pick a course", description: "Choose a class to practice." }],
};

function destinations(steps: TourStep[]) {
  return steps.flatMap(step => step.kind === "handoff" ? [step.destination.href] : []);
}

describe("tour page order", () => {
  it("covers the main navigation in order, from Dashboard to Calendar", () => {
    const nav = NAV_SECTIONS.slice(0, 2).flatMap(section => section.items.map(item => item.href));
    expect(TOUR_PAGES.map(page => page.path)).toEqual(nav);
    const steps = buildTourSteps(TOUR_PAGES, {});
    expect(destinations(steps)).toEqual(nav.slice(1));
    expect(steps.at(-1)?.path).toBe("/calendar");
  });

  it("accepts pages before and after the current tour without changing the walkthrough controller", () => {
    const steps = buildTourSteps([profile, ...TOUR_PAGES, settings], {});
    expect(steps[0].id).toBe("dashboard-start");
    expect(destinations(steps)).toEqual([...TOUR_PAGES.map(page => page.path), "/settings"]);
    expect(steps.at(-1)?.id).toBe("study-start");
  });

  it("targets the next available page and omits the outgoing handoff for the final page", () => {
    const steps = buildTourSteps([profile, ...TOUR_PAGES, settings], { hide_calendar: "on" });
    expect(destinations(steps)).toEqual([...TOUR_PAGES.filter(page => page.path !== "/calendar").map(page => page.path), "/settings"]);
    expect(steps.some(step => step.path === "/calendar")).toBe(false);
    expect(steps.at(-1)?.kind).toBe("feature");
  });

  it("resumes a saved handoff and advances past hidden steps", () => {
    const steps = buildTourSteps(TOUR_PAGES, {});
    expect(steps[resumeTourIndex(steps, "handoff:/library")].kind).toBe("handoff");

    const withoutGuides = buildTourSteps(TOUR_PAGES, { hide_study: "on" });
    expect(withoutGuides[resumeTourIndex(withoutGuides, "library-guides")].kind).toBe("handoff");

    const withoutCalendar = buildTourSteps(TOUR_PAGES, { hide_calendar: "on" });
    expect(resumeTourIndex(withoutCalendar, "handoff:/library")).toBe(-1);
    expect(resumeTourIndex(withoutCalendar, "calendar-courses")).toBe(-1);
  });
});
