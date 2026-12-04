// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

const submitOnboardingProfile = vi.fn();
const onboardingCoursesSearch = vi.fn();
vi.mock("@/lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api")>()),
  submitOnboardingProfile: (...a: unknown[]) => submitOnboardingProfile(...a),
  onboardingCoursesSearch: (...a: unknown[]) => onboardingCoursesSearch(...a),
}));

const onboardingCourseTerm = vi.fn();
vi.mock("@/components/onboarding/term", () => ({ onboardingCourseTerm: () => onboardingCourseTerm() }));

import OnboardingPreview from "./OnboardingPreview";

// jsdom has no 2D canvas; the graph tolerates a null context.
HTMLCanvasElement.prototype.getContext = (() => null) as typeof HTMLCanvasElement.prototype.getContext;
window.matchMedia = ((query: string) => ({
  matches: false, media: query, onchange: null,
  addEventListener: () => {}, removeEventListener: () => {},
  addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false,
})) as unknown as typeof window.matchMedia;

const heading = () => screen.getByRole("heading", { level: 1 }).textContent;

describe("OnboardingPreview", () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("opens on the first screen with sample answers, with no intro to sit through", () => {
    render(<OnboardingPreview />);
    expect(heading()).toBe("First, what should I call you?");
    expect((screen.getByTestId("onboarding-name") as HTMLInputElement).value).toBe("Ada");
    expect((screen.getByTestId("onboarding-continue") as HTMLButtonElement).disabled).toBe(false);
  });

  it("jumps to any screen from the bar, in either direction", () => {
    render(<OnboardingPreview />);
    fireEvent.click(screen.getByTestId("onboarding-preview-screen-9"));
    expect(heading()).toBe("Connect your accounts");
    fireEvent.click(screen.getByTestId("onboarding-preview-screen-7"));
    expect(heading()).toBe("Terms of Service");
    fireEvent.click(screen.getByTestId("onboarding-preview-screen-2"));
    expect(heading()).toBe("Where do you study?");
  });

  it("has a button a screen, the studies screen among them with a sample year, major and minor", () => {
    render(<OnboardingPreview />);
    const bar = screen.getByTestId("onboarding-preview-bar");
    expect([...bar.querySelectorAll('[data-testid^="onboarding-preview-screen-"]')].map(b => b.textContent)).toEqual([
      "Name", "Birthday", "School", "Studies", "Courses", "Tour", "Features", "Terms", "Privacy", "Connect",
    ]);
    fireEvent.click(screen.getByTestId("onboarding-preview-screen-3"));
    expect(heading()).toBe("What are you studying?");
    expect(screen.getByTestId("onboarding-year").textContent).toContain("Junior");
    expect(screen.getByTestId("onboarding-major").textContent).toContain("Computer Science");
    expect(screen.getByTestId("onboarding-minor").textContent).toContain("Mathematics");
    // Its own step in the header: the third of seven.
    expect(screen.getByTestId("onboarding-step").textContent).toBe("Step 3 of 7: Your studies");
  });

  it("lets Next and Back through every screen without answers", () => {
    render(<OnboardingPreview />);
    fireEvent.click(screen.getByTestId("onboarding-preview-screen-7"));
    // The Terms are not agreed to, and Next still moves on.
    expect(screen.getByTestId("onboarding-agree").getAttribute("aria-checked")).toBe("false");
    fireEvent.click(screen.getByTestId("onboarding-continue"));
    expect(heading()).toBe("Privacy Policy");
    fireEvent.click(screen.getByTestId("onboarding-back"));
    expect(heading()).toBe("Terms of Service");
  });

  it("searches its own sample catalog and never saves", async () => {
    render(<OnboardingPreview />);
    fireEvent.click(screen.getByTestId("onboarding-preview-screen-4"));
    expect(await screen.findByTestId("onboarding-course-result-p4")).toBeTruthy();
    // The term over the picked courses is the preview's own made-up one.
    await waitFor(() =>
      expect(screen.getByTestId("onboarding-courses-label").textContent).toBe("Your Spring 2027 courses · 2"),
    );
    fireEvent.click(screen.getByTestId("onboarding-preview-screen-9"));
    fireEvent.click(screen.getByTestId("onboarding-continue"));
    expect(onboardingCoursesSearch).not.toHaveBeenCalled();
    expect(onboardingCourseTerm).not.toHaveBeenCalled();
    expect(submitOnboardingProfile).not.toHaveBeenCalled();
  });
});
