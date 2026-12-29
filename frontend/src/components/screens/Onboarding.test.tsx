// @vitest-environment jsdom
/**
 * The Claude Design onboarding, signed in only (sign in first, 2026-11-12):
 * the per-account draft (#757) and its expiry, screen gating, the birthday
 * rules, the school and course dead ends, the studies screen, the shared legal text, the profile
 * save (versions, under_18, the name) and every way it can fail, the Connect
 * step's hand-offs, and the accessibility of each screen change. Reduced
 * motion is on unless a test turns it off, so the intro/outro choreography is
 * skipped.
 */
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, cleanup, waitFor, fireEvent, screen, act, within } from "@testing-library/react";

const replace = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace }) }));

const signOut = vi.fn(async () => {});
const refreshProfile = vi.fn(async () => {});
const markOnboarded = vi.fn();
let user = { userId: "user_a", userName: "Ada Lovelace" };
let authed = true;
vi.mock("@/context/UserContext", () => ({
  useUser: () => ({ ...user, userReady: true, isAuthenticated: authed, signOut, refreshProfile, markOnboarded }),
}));

const toast = { success: vi.fn(), error: vi.fn(), info: vi.fn() };
vi.mock("@/components/ToastProvider", () => ({ useToast: () => toast }));

let seedRoute: string | null = null;
let seedCheck: () => Promise<string | null> = async () => seedRoute;
vi.mock("@/lib/localSeed", () => ({ onboardingRedirect: () => seedCheck() }));

const COURSES = [
  { id: "c1", course_code: "CAS CS 111", course_name: "Introduction to Computer Science 1" },
  { id: "c2", course_code: "CAS MA 123", course_name: "Calculus I" },
];
const submitOnboardingProfile = vi.fn();
const updateSettings = vi.fn(async () => ({}));
// Driveable so the #802 latest-query-wins case can hold one reply open; it
// answers with the catalog above by default.
type SearchReply = { courses: { id: string; course_code: string; course_name: string }[] };
const allCourses = async (): Promise<SearchReply> => ({ courses: COURSES });
const onboardingCoursesSearch = vi.fn<(q: string) => Promise<SearchReply>>(allCourses);
vi.mock("@/lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api")>()),
  submitOnboardingProfile: (...a: unknown[]) => submitOnboardingProfile(...a),
  updateSettings: (...a: unknown[]) => updateSettings(...(a as [])),
  onboardingCoursesSearch: (q: string) => onboardingCoursesSearch(q),
}));

// The term the courses screen names: the server's answer (GET
// /api/onboarding/term), so each test can say what it is or make it fail.
type TermReply = { label: string | null };
const fallTerm = async (): Promise<TermReply> => ({ label: "Fall 2026" });
const onboardingCourseTerm = vi.fn<() => Promise<TermReply>>(fallTerm);
vi.mock("@/components/onboarding/term", () => ({ onboardingCourseTerm: () => onboardingCourseTerm() }));

// The student's feature flags (#620), read by the Connect step itself.
const fetchFlags = vi.fn<() => Promise<Record<string, string>>>(async () => ({}));
vi.mock("@/lib/flags", () => ({ fetchFlags: () => fetchFlags() }));

import { Onboarding } from "./Onboarding";
import { onboardingDraftKey, GUEST_DRAFT_KEY, DRAFT_TTL_MS } from "@/lib/onboardingDraft";
import { DRAFT_FLOW } from "@/components/onboarding/draft";
import { SAPLING_WORDMARK_SRC } from "@/components/SaplingWordmark";
import { PRIVACY, TERMS } from "@/lib/legal/documents";
import { PRIVACY_VERSION, TERMS_VERSION } from "@/lib/legal/versions";
import { AGE_GATE_MS, ageGateKey, rememberUnder13 } from "@/components/onboarding/age";
import { ApiError } from "@/lib/api";
import crisisFixture from "@/test-utils/crisisSupport.json";

const CONNECT = 9; // index of the last screen (of ten)
const COURSES_SCREEN = 4;
const AT_CONNECT = {
  name: "Ada", lastName: "Lovelace", dobM: "4", dobD: "12", dobY: "2000", school: "bu", year: "junior",
  majors: ["Computer Science"], minors: ["Statistics"],
  courses: [COURSES[0]], coursesLater: false,
  termsEnd: true, termsOk: true, privEnd: true, privOk: true,
  conn: {}, screen: CONNECT, done: [0, 1, 2, 3, 4, 5],
};

/** Stores a draft the way the flow does: stamped for its 7-day expiry, and
 * with the flow its screen and chapter numbers count in. */
function seedDraft(userId: string, draft: object, savedAt = Date.now()) {
  localStorage.setItem(onboardingDraftKey(userId), JSON.stringify({ ...draft, flow: DRAFT_FLOW, savedAt }));
}
function storedDraft(userId = "user_a") {
  const raw = localStorage.getItem(onboardingDraftKey(userId));
  return raw ? JSON.parse(raw) : null;
}

function reducedMotion(on: boolean) {
  window.matchMedia = ((query: string) => ({
    matches: on && query.includes("reduce"), media: query, onchange: null,
    addEventListener: () => {}, removeEventListener: () => {},
    addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}

// jsdom has no 2D canvas; the graph already tolerates a null context.
HTMLCanvasElement.prototype.getContext = (() => null) as typeof HTMLCanvasElement.prototype.getContext;

const continueBtn = () => screen.getByTestId("onboarding-continue") as HTMLButtonElement;
const heading = () => screen.getByRole("heading", { level: 1 });

/** A resumed draft agrees to the Terms and Privacy again (they are never
 * stored), then reaches the Connect screen. jsdom lays nothing out, so each
 * document "fits" and its box unlocks at once. */
async function agreeToLegal() {
  for (const title of ["Terms of Service", "Privacy Policy"]) {
    await screen.findByRole("heading", { level: 1, name: title });
    const agree = screen.getByTestId("onboarding-agree") as HTMLButtonElement;
    await waitFor(() => expect(agree.disabled).toBe(false));
    fireEvent.click(agree);
    fireEvent.click(continueBtn());
  }
  await screen.findByText("Finish");
}

const dobField = () => screen.getByTestId("onboarding-dob");

/** The flow draws once the local-seed check answers (a microtask here): let
 * it, and the draft's hydration after it, settle inside act. */
const settleSeedCheck = () => act(async () => {});
const dobCalendar = () => screen.queryByTestId("onboarding-dob-calendar");

/** The calendar's Month or Year, chosen from its list. */
function chooseDob(part: "month" | "year", value: number) {
  fireEvent.click(screen.getByTestId(`onboarding-dob-${part}`));
  fireEvent.click(screen.getByTestId(`onboarding-dob-${part}-${value}`));
}

/** The birthday is picked in a calendar: open it from the field (unless it is
 * open), choose the year and the month from their lists, then click the day. */
function pickDob(year: number, month: number, day: number) {
  if (!dobCalendar()) fireEvent.click(dobField());
  chooseDob("year", year);
  chooseDob("month", month);
  fireEvent.click(screen.getByTestId(`onboarding-dob-day-${day}`));
}

function resetAll() {
  vi.clearAllMocks();
  localStorage.clear();
  user = { userId: "user_a", userName: "Ada Lovelace" };
  authed = true;
  seedRoute = null;
  seedCheck = async () => seedRoute;
  reducedMotion(true);
  onboardingCoursesSearch.mockImplementation(allCourses);
  onboardingCourseTerm.mockImplementation(fallTerm);
  fetchFlags.mockImplementation(async () => ({}));
}

describe("Onboarding: the draft", () => {
  beforeEach(resetAll);
  afterEach(cleanup);

  it("never shows another account's draft, and drops the legacy key", async () => {
    seedDraft("user_b", { ...AT_CONNECT, name: "Bob" });
    localStorage.setItem("sapling_onboarding_draft", JSON.stringify({ ...AT_CONNECT, name: "Legacy" }));
    render(<Onboarding />);
    await settleSeedCheck();
    // Fresh account → the name screen, prefilled from Google, not user_b's draft.
    const name = (await screen.findByTestId("onboarding-name")) as HTMLInputElement;
    expect(name.value).toBe("Ada");
    expect(localStorage.getItem("sapling_onboarding_draft")).toBeNull();
    expect(storedDraft("user_b").name).toBe("Bob");
  });

  it("never reads a signed-out visitor's guest draft", async () => {
    localStorage.setItem(GUEST_DRAFT_KEY, JSON.stringify({ ...AT_CONNECT, name: "Sam", savedAt: Date.now() }));
    render(<Onboarding />);
    await settleSeedCheck();
    expect(((await screen.findByTestId("onboarding-name")) as HTMLInputElement).value).toBe("Ada");
    expect(continueBtn().textContent).toBe("Next");
  });

  it("restores the draft under the account's own key, stamped for its expiry", async () => {
    seedDraft("user_a", AT_CONNECT);
    render(<Onboarding />);
    await agreeToLegal();
    await waitFor(() => expect(continueBtn().textContent).toBe("Finish"));
    const stored = storedDraft();
    expect(stored.screen).toBe(CONNECT);
    expect(Math.abs(stored.savedAt - Date.now())).toBeLessThan(5_000);
  });

  it("drops a draft older than seven days, and one with no date", async () => {
    seedDraft("user_a", AT_CONNECT, Date.now() - DRAFT_TTL_MS - 1000);
    const view = render(<Onboarding />);
    expect(await screen.findByTestId("onboarding-name")).toBeTruthy();
    view.unmount();
    localStorage.setItem(onboardingDraftKey("user_a"), JSON.stringify(AT_CONNECT));
    render(<Onboarding />);
    expect(await screen.findByTestId("onboarding-name")).toBeTruthy();
  });

  it("resumes a draft six days old", async () => {
    seedDraft("user_a", AT_CONNECT, Date.now() - 6 * 24 * 60 * 60 * 1000);
    render(<Onboarding />);
    await agreeToLegal();
    await waitFor(() => expect(continueBtn().textContent).toBe("Finish"));
  });

  it("ignores a draft from the previous onboarding shape", async () => {
    seedDraft("user_a", { first_name: "Ada", step: 5, course_ids: ["c1"] });
    render(<Onboarding />);
    expect(await screen.findByTestId("onboarding-name")).toBeTruthy();
  });

  it("a resumed draft agrees to the Terms and Privacy again: it resumes on the Terms, unticked", async () => {
    seedDraft("user_a", AT_CONNECT);
    render(<Onboarding />);
    await screen.findByRole("heading", { level: 1, name: "Terms of Service" });
    expect(screen.getByTestId("onboarding-agree").getAttribute("aria-checked")).toBe("false");
    expect(continueBtn().disabled).toBe(true);
    fireEvent.keyDown(window, { key: "Enter" });
    expect(heading().textContent).toBe("Terms of Service");
    expect(submitOnboardingProfile).not.toHaveBeenCalled();
    // Ticking it is never stored.
    fireEvent.click(screen.getByTestId("onboarding-agree"));
    await waitFor(() => expect(storedDraft()).toMatchObject({ screen: 7, termsOk: false, name: "Ada" }));
  });

  it("a switch of account never finishes with the previous account's answers", async () => {
    seedDraft("user_a", AT_CONNECT);
    // Presses Finish in the very commit that brings the new account, before
    // the draft's own effect has loaded that account's draft.
    let pressed = false;
    function FinishOnSwitch() {
      React.useLayoutEffect(() => {
        if (user.userId !== "user_b" || pressed) return;
        pressed = true;
        continueBtn().click();
      });
      return null;
    }
    const view = render(<><Onboarding /><FinishOnSwitch /></>);
    await agreeToLegal();
    await screen.findByText("Finish");
    user = { userId: "user_b", userName: "Bob Builder" };
    view.rerender(<><Onboarding /><FinishOnSwitch /></>);
    await act(async () => {});
    expect(pressed).toBe(true);
    expect(submitOnboardingProfile).not.toHaveBeenCalled();
    // The new account starts on its own first screen; nothing of Ada's is kept under its key.
    expect(((await screen.findByTestId("onboarding-name")) as HTMLInputElement).value).toBe("Bob");
    await waitFor(() => expect(storedDraft("user_b")).toMatchObject({ name: "Bob", screen: 0, courses: [] }));
    expect(storedDraft("user_a").name).toBe("Ada");
  });
});

describe("Onboarding: signed in only", () => {
  beforeEach(resetAll);
  afterEach(cleanup);

  it("sends a signed-out visitor to sign in", async () => {
    user = { userId: "", userName: "" };
    authed = false;
    render(<Onboarding />);
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/?signin=1"));
  });

  it("keeps the local-seed hold redirect (#715), without flashing the flow first", async () => {
    seedRoute = "/setting-up";
    render(<Onboarding />);
    expect(screen.getByTestId("onboarding-checking").getAttribute("aria-busy")).toBe("true");
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/setting-up"));
    // Still the neutral stand-in: the intro never showed to an account that is leaving.
    expect(screen.getByTestId("onboarding-checking")).toBeTruthy();
    expect(screen.queryByTestId("onboarding-name")).toBeNull();
    expect(document.querySelector(".ob-content")).toBeNull();
  });

  it("draws the flow anyway if the local-seed check hangs", async () => {
    vi.useFakeTimers();
    seedCheck = () => new Promise<string | null>(() => {});
    render(<Onboarding />);
    expect(screen.getByTestId("onboarding-checking")).toBeTruthy();
    await act(async () => { vi.advanceTimersByTime(1400); });
    expect(screen.getByTestId("onboarding-checking")).toBeTruthy();
    await act(async () => { vi.advanceTimersByTime(200); });
    expect(screen.queryByTestId("onboarding-checking")).toBeNull();
    expect(document.querySelector(".ob-content")).not.toBeNull();
    vi.useRealTimers();
  });

  it("has a visible Sign out on every screen that signs out and leaves", async () => {
    seedDraft("user_a", { ...AT_CONNECT, screen: COURSES_SCREEN, done: [0, 1, 2] });
    render(<Onboarding />);
    await screen.findByText("What are you taking this term?");
    fireEvent.click(screen.getByTestId("onboarding-sign-out"));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/"));
    expect(signOut).toHaveBeenCalled();
    expect(storedDraft()).toBeNull();
  });

  it("draws its own graph, and every mark is the shared wordmark", async () => {
    render(<Onboarding />);
    await screen.findByTestId("onboarding-name");
    expect(document.querySelector("canvas.ob-canvas")).not.toBeNull();
    const marks = [...document.querySelectorAll<HTMLImageElement>(".ob-logo img")];
    expect(marks.length).toBeGreaterThan(0);
    for (const m of marks) expect(m.getAttribute("src")).toBe(SAPLING_WORDMARK_SRC);
  });
});

describe("Onboarding: screens", () => {
  beforeEach(resetAll);
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("gates each screen: name, birthday (13+), school, year, course", async () => {
    render(<Onboarding />);
    await settleSeedCheck();
    const name = await screen.findByTestId("onboarding-name");
    fireEvent.change(name, { target: { value: "  " } });
    expect(continueBtn().disabled).toBe(true);
    fireEvent.change(name, { target: { value: "Ada" } });
    fireEvent.click(continueBtn());

    const thisYear = new Date().getFullYear();
    pickDob(thisYear - 16, 1, 1);
    expect(screen.getByTestId("onboarding-minor-note").textContent).toMatch(
      /under 18, your profile starts private and sharing with your class starts\s+off/,
    );
    expect(screen.queryByText(/study-room invites/)).toBeNull();
    fireEvent.click(continueBtn());

    expect(continueBtn().disabled).toBe(true);
    fireEvent.click(screen.getByTestId("onboarding-school-bu"));
    fireEvent.click(continueBtn());

    // The studies screen: the year is asked for here, and is all it needs.
    expect(heading().textContent).toBe("What are you studying?");
    expect(continueBtn().disabled).toBe(true);
    fireEvent.click(screen.getByTestId("onboarding-year"));
    fireEvent.click(screen.getByTestId("onboarding-year-junior"));
    expect(continueBtn().disabled).toBe(false);
    fireEvent.click(continueBtn());

    // The courses screen no longer asks for the year.
    expect(heading().textContent).toBe("What are you taking this term?");
    expect(screen.queryByTestId("onboarding-year")).toBeNull();
    expect(continueBtn().disabled).toBe(true);
    fireEvent.click(await screen.findByTestId("onboarding-course-result-c1"));
    expect(screen.getByTestId("onboarding-course-remove-c1").getAttribute("aria-label")).toBe("Remove CAS CS 111");
    expect(continueBtn().disabled).toBe(false);
    fireEvent.click(continueBtn());
    expect(screen.getByText("Your notes become a map.")).toBeTruthy();
  });

  it("asks for a first and an optional last name, both from the Google account", async () => {
    render(<Onboarding />);
    await settleSeedCheck();
    const first = (await screen.findByTestId("onboarding-name")) as HTMLInputElement;
    const last = screen.getByTestId("onboarding-last-name") as HTMLInputElement;
    // Each field is named by its visible label, and shows what goes in it when empty.
    expect(screen.getByLabelText("First name")).toBe(first);
    expect(screen.getByLabelText("Last name (optional)")).toBe(last);
    expect([first.getAttribute("placeholder"), first.value]).toEqual(["First name", "Ada"]);
    expect([last.getAttribute("placeholder"), last.value]).toEqual(["Last name", "Lovelace"]);
    // The last name can be left empty; the first can't.
    fireEvent.change(last, { target: { value: "" } });
    expect(continueBtn().disabled).toBe(false);
    fireEvent.change(first, { target: { value: " " } });
    expect(continueBtn().disabled).toBe(true);
  });

  it("the birthday is picked from a calendar, and the draft keeps it", async () => {
    seedDraft("user_a", { ...AT_CONNECT, dobM: "", dobD: "", dobY: "", screen: 1, done: [] });
    render(<Onboarding />);
    await screen.findByText("When's your birthday?");
    // One field, a button named by its label and what it holds.
    expect(dobField().textContent).toBe("Select your birthday");
    expect(screen.getByRole("button", { name: "Birthday Select your birthday" })).toBe(dobField());
    expect(continueBtn().disabled).toBe(true);
    // Opening the calendar, and choosing a year and a month in it, picks nothing.
    fireEvent.click(dobField());
    expect(screen.getByRole("dialog", { name: "Choose your birthday" })).toBeTruthy();
    chooseDob("year", 2004);
    chooseDob("month", 4);
    expect(dobField().textContent).toBe("Select your birthday");
    expect(continueBtn().disabled).toBe(true);
    // A day does: the calendar closes and the date is written out.
    fireEvent.click(screen.getByTestId("onboarding-dob-day-12"));
    expect(dobCalendar()).toBeNull();
    expect(dobField().textContent).toBe("April 12, 2004");
    expect(continueBtn().disabled).toBe(false);
    await waitFor(() => expect(storedDraft()).toMatchObject({ dobM: "4", dobD: "12", dobY: "2004" }));
    // Reopened, it is on that month with the day marked; another pick replaces it.
    fireEvent.click(dobField());
    expect(screen.getByRole("grid", { name: "April 2004" })).toBeTruthy();
    expect(screen.getByTestId("onboarding-dob-day-12").parentElement?.getAttribute("aria-selected")).toBe("true");
    pickDob(1999, 11, 3);
    expect(dobField().textContent).toBe("November 3, 1999");
    await waitFor(() => expect(storedDraft()).toMatchObject({ dobM: "11", dobD: "3", dobY: "1999" }));
  });

  it("the calendar offers a hundred years and no day after today", async () => {
    seedDraft("user_a", { ...AT_CONNECT, dobM: "", dobD: "", dobY: "", screen: 1, done: [] });
    render(<Onboarding />);
    await screen.findByText("When's your birthday?");
    const today = new Date();
    const thisYear = today.getFullYear();
    fireEvent.click(dobField());
    // It opens where most students were born, not on this month.
    expect(screen.getByTestId("onboarding-dob-year").textContent).toContain(String(thisYear - 18));
    fireEvent.click(screen.getByTestId("onboarding-dob-year"));
    const years = within(screen.getByRole("listbox")).getAllByRole("option").map(o => o.textContent?.replace("✓", ""));
    expect(years).toHaveLength(101);
    expect([years[0], years.at(-1)]).toEqual([String(thisYear), String(thisYear - 100)]);
    fireEvent.click(screen.getByTestId(`onboarding-dob-year-${thisYear}`));
    // This year, this month: today can be picked, and nothing after it.
    const days = within(screen.getByRole("grid")).getAllByRole("button") as HTMLButtonElement[];
    expect(days.find(b => b.getAttribute("aria-current") === "date")?.textContent).toBe(String(today.getDate()));
    expect(days.filter(b => !b.disabled).map(b => Number(b.textContent))).toEqual(Array.from({ length: today.getDate() }, (_, i) => i + 1));
    expect((screen.getByRole("button", { name: "Next month" }) as HTMLButtonElement).disabled).toBe(true);
    expect(continueBtn().disabled).toBe(true);
  });

  it("the calendar's Esc and Enter are its own: they are not Back and Next", async () => {
    seedDraft("user_a", { ...AT_CONNECT, screen: 1, done: [] });
    render(<Onboarding />);
    await screen.findByText("When's your birthday?");
    expect(continueBtn().disabled).toBe(false);
    fireEvent.click(dobField());
    // Focus opens on the chosen day; the arrow keys move it.
    expect(document.activeElement).toBe(screen.getByTestId("onboarding-dob-day-12"));
    fireEvent.keyDown(document.activeElement as Element, { key: "ArrowRight" });
    expect(document.activeElement).toBe(screen.getByTestId("onboarding-dob-day-13"));
    // Enter on a day is that day's button, not Next.
    fireEvent.keyDown(document.activeElement as Element, { key: "Enter" });
    expect(heading().textContent).toBe("When's your birthday?");
    // Esc closes the Month list, then the calendar, and never goes Back.
    fireEvent.click(screen.getByTestId("onboarding-dob-month"));
    fireEvent.keyDown(screen.getByRole("listbox"), { key: "Escape" });
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(dobCalendar()).not.toBeNull();
    fireEvent.keyDown(document.activeElement as Element, { key: "Escape" });
    expect(dobCalendar()).toBeNull();
    expect(heading().textContent).toBe("When's your birthday?");
    await waitFor(() => expect(document.activeElement).toBe(dobField()));
    // With the calendar shut, Esc is Back again.
    fireEvent.keyDown(window, { key: "Escape" });
    expect(heading().textContent).toBe("First, what should I call you?");
  });

  it("says why the birthday is asked for and where it goes, with the Privacy Policy a new tab away", async () => {
    seedDraft("user_a", { ...AT_CONNECT, dobM: "", dobD: "", dobY: "", screen: 1, done: [] });
    render(<Onboarding />);
    await screen.findByText("When's your birthday?");
    const why = screen.getByTestId("onboarding-dob-why");
    expect(why.textContent).toContain("Sapling is for students 13 and up, and under-18s start with a private profile");
    expect(why.textContent).toContain("Your birthday stays in this browser: all we receive is whether you're under 18.");
    // The field is described by it.
    expect(dobField().getAttribute("aria-describedby")).toBe(why.id);
    const link = screen.getByTestId("onboarding-dob-privacy");
    expect(link.textContent).toContain("Privacy Policy");
    expect([link.getAttribute("href"), link.getAttribute("target"), link.getAttribute("rel")])
      .toEqual(["/privacy", "_blank", "noopener noreferrer"]);
  });

  it("an under-13 birthday is asked about first, and only a yes blocks", async () => {
    seedDraft("user_a", { ...AT_CONNECT, dobM: "", dobD: "", dobY: "", screen: 1, done: [0] });
    render(<Onboarding />);
    await screen.findByText("When's your birthday?");
    const slipped = new Date().getFullYear() - 10;
    pickDob(slipped, 1, 1);

    const ask = screen.getByTestId("onboarding-under13-confirm");
    expect(ask.textContent).toContain("under 13. Is it right?");
    expect(document.activeElement).toBe(screen.getByTestId("onboarding-under13-confirm-title"));
    expect(continueBtn().disabled).toBe(true);
    fireEvent.keyDown(window, { key: "Enter" });
    expect(heading().textContent).toBe("When's your birthday?");
    // A slipped year: back to the field, month and day kept, nothing remembered.
    fireEvent.click(screen.getByTestId("onboarding-under13-change"));
    expect(screen.queryByTestId("onboarding-under13-confirm")).toBeNull();
    // The button removed itself: focus goes to the field, which holds no date.
    expect(document.activeElement).toBe(dobField());
    expect(dobField().textContent).toBe("Select your birthday");
    expect(continueBtn().disabled).toBe(true);
    expect(localStorage.getItem(ageGateKey("user_a"))).toBeNull();
    await waitFor(() => expect(storedDraft()).toMatchObject({ dobM: "1", dobD: "1", dobY: "" }));
    // The calendar reopens where it was, with nothing chosen: only the year is left to put right.
    fireEvent.click(dobField());
    expect(screen.getByRole("grid", { name: `January ${slipped}` })).toBeTruthy();
    expect(screen.getByRole("grid").querySelector('[aria-selected="true"]')).toBeNull();
    chooseDob("year", 2000);
    fireEvent.click(screen.getByTestId("onboarding-dob-day-1"));
    expect(dobField().textContent).toBe("January 1, 2000");
    expect(continueBtn().disabled).toBe(false);
  });

  it("a confirmed under-13 answer says what is true, keeps nothing, and holds for a day for that account", async () => {
    seedDraft("user_a", { ...AT_CONNECT, dobM: "", dobD: "", dobY: "", screen: 1, done: [0] });
    const view = render(<Onboarding />);
    await screen.findByText("When's your birthday?");
    pickDob(new Date().getFullYear() - 10, 1, 1);
    fireEvent.click(screen.getByTestId("onboarding-under13-yes"));

    const panel = screen.getByTestId("onboarding-blocked");
    expect(panel.textContent).toContain("13 and up");
    expect(panel.textContent).toContain("Signing in with Google created a Sapling account");
    expect(panel.textContent).toContain("haven't kept your birthday");
    expect(document.activeElement).toBe(screen.getByTestId("onboarding-blocked-title"));
    // No straight retry: the date field and the old "I made a mistake" are gone.
    expect(screen.queryByTestId("onboarding-dob")).toBeNull();
    expect(screen.queryByTestId("onboarding-dob-fix")).toBeNull();
    expect(continueBtn().disabled).toBe(true);
    // Nothing they entered is kept: not the birthday, not the name.
    await waitFor(() => expect(storedDraft().dobY).toBe(""));
    expect(storedDraft()).toMatchObject({ name: "", lastName: "" });

    // A reload of the same account is still blocked...
    view.unmount();
    render(<Onboarding />);
    await screen.findByTestId("onboarding-blocked");
    cleanup();
    // ...another account in this browser is not...
    user = { userId: "user_b", userName: "Bob Builder" };
    render(<Onboarding />);
    expect(await screen.findByTestId("onboarding-name")).toBeTruthy();
    expect(screen.queryByTestId("onboarding-blocked")).toBeNull();
    cleanup();
    // ...and the block lapses after a day.
    user = { userId: "user_a", userName: "Ada Lovelace" };
    const until = Number(localStorage.getItem(ageGateKey("user_a")));
    expect(until - Date.now()).toBeGreaterThan(AGE_GATE_MS - 60_000);
    localStorage.setItem(ageGateKey("user_a"), String(Date.now() - 1));
    render(<Onboarding />);
    await screen.findByText("When's your birthday?");
    expect(screen.queryByTestId("onboarding-blocked")).toBeNull();
    expect(dobField()).toBeTruthy();
  });

  it("the under-13 panel signs out", async () => {
    localStorage.setItem(ageGateKey("user_a"), String(Date.now() + 1000 * 60));
    seedDraft("user_a", { ...AT_CONNECT, screen: 1, done: [] });
    render(<Onboarding />);
    fireEvent.click(await screen.findByTestId("onboarding-blocked-sign-out"));
    await waitFor(() => expect(signOut).toHaveBeenCalled());
  });

  it("a school that isn't listed is named in a field, and Next needs the name", async () => {
    seedDraft("user_a", { ...AT_CONNECT, school: "", screen: 2, done: [0] });
    render(<Onboarding />);
    await screen.findByText("Where do you study?");
    // No beta list and no coming-soon tiles any more.
    expect(document.querySelectorAll("[data-soon]")).toHaveLength(0);
    expect(screen.queryByText(/open to Boston University students/)).toBeNull();
    expect(screen.queryByTestId("onboarding-school-name")).toBeNull();
    const missing = screen.getByTestId("onboarding-school-missing");
    expect(missing.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(missing);
    expect(missing.getAttribute("aria-pressed")).toBe("true");
    const field = screen.getByTestId("onboarding-school-name");
    expect(field).toHaveFocus();
    expect(screen.getByLabelText("Your school's name")).toBe(field);
    expect(continueBtn().disabled).toBe(true);
    fireEvent.change(field, { target: { value: "   " } });
    expect(continueBtn().disabled).toBe(true);
    fireEvent.change(field, { target: { value: "University of Michigan" } });
    expect(continueBtn().disabled).toBe(false);
    // Boston University again hides the field, and is enough on its own.
    fireEvent.click(screen.getByTestId("onboarding-school-bu"));
    expect(screen.queryByTestId("onboarding-school-name")).toBeNull();
    expect(continueBtn().disabled).toBe(false);
  });

  it("a student at another school types their courses, and the save sends them with the school", async () => {
    seedDraft("user_a", {
      ...AT_CONNECT, school: "other", schoolName: "  University of Michigan ", courses: [],
      screen: COURSES_SCREEN, done: [0, 1, 2],
    });
    submitOnboardingProfile.mockResolvedValue({ ok: true, courses_linked: 2 });
    render(<Onboarding />);
    await screen.findByText("What are you taking this term?");
    // No catalog: the form is all there is, and it says the courses are private.
    expect(screen.queryByTestId("onboarding-course-search")).toBeNull();
    expect(screen.getByTestId("onboarding-custom-course-private-note").textContent).toContain("private to you");
    expect(continueBtn().disabled).toBe(true);
    const code = screen.getByTestId("onboarding-custom-course-code");
    const name = screen.getByTestId("onboarding-custom-course-name");
    fireEvent.change(code, { target: { value: "CHEM 130" } });
    fireEvent.change(name, { target: { value: "General Chemistry" } });
    fireEvent.click(screen.getByTestId("onboarding-custom-course-add"));
    expect(screen.getByTestId("onboarding-custom-course-status").textContent).toBe("Added CHEM 130.");
    await waitFor(() => expect(code).toHaveFocus());
    expect((name as HTMLInputElement).value).toBe("");
    // Enter adds too, and does not leave the screen; a course needs no code.
    fireEvent.change(name, { target: { value: "Writing Seminar" } });
    fireEvent.keyDown(name, { key: "Enter" });
    await waitFor(() => expect((name as HTMLInputElement).value).toBe(""));
    expect(heading().textContent).toBe("What are you taking this term?");
    // The same course again is not added twice.
    fireEvent.change(code, { target: { value: "chem  130" } });
    fireEvent.change(name, { target: { value: "general chemistry" } });
    fireEvent.click(screen.getByTestId("onboarding-custom-course-add"));
    await waitFor(() => expect(screen.getByTestId("onboarding-custom-course-status").textContent).toContain("already"));
    const picked = screen.getByTestId("onboarding-courses-picked");
    expect(picked.querySelectorAll("li")).toHaveLength(2);
    expect(screen.getByLabelText("Remove Writing Seminar")).toBeTruthy();
    expect(continueBtn().disabled).toBe(false);
    for (let i = 0; i < 3; i++) fireEvent.click(continueBtn());
    await agreeToLegal();
    fireEvent.click(continueBtn());
    await waitFor(() => expect(submitOnboardingProfile).toHaveBeenCalled());
    const body = submitOnboardingProfile.mock.calls[0][0];
    expect(body.course_ids).toEqual([]);
    expect(body.school_name).toBe("University of Michigan");
    expect(body.custom_courses).toEqual([
      { course_code: "CHEM 130", course_name: "General Chemistry" },
      { course_code: "", course_name: "Writing Seminar" },
    ]);
  });

  it("holds at most 20 courses, catalog and typed together; removing is still allowed", async () => {
    const twenty = Array.from({ length: 20 }, (_, i) => (
      { id: `custom:/course%20${i}`, course_code: "", course_name: `Course ${i}`, custom: true }
    ));
    seedDraft("user_a", { ...AT_CONNECT, courses: twenty, screen: COURSES_SCREEN, done: [0, 1, 2] });
    render(<Onboarding />);
    await screen.findByText("What are you taking this term?");
    expect(screen.getByTestId("onboarding-courses-full").textContent).toContain("20 courses");
    const result = await screen.findByTestId("onboarding-course-result-c1");
    expect((result as HTMLButtonElement).disabled).toBe(true);
    // Enter in the search adds nothing either.
    fireEvent.keyDown(screen.getByTestId("onboarding-course-search"), { key: "Enter" });
    expect(screen.queryByTestId("onboarding-course-remove-c1")).toBeNull();
    fireEvent.click(screen.getByTestId("onboarding-custom-course-toggle"));
    fireEvent.change(screen.getByTestId("onboarding-custom-course-name"), { target: { value: "One more" } });
    expect((screen.getByTestId("onboarding-custom-course-add") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByTestId("onboarding-course-remove-custom:/course%200"));
    expect(screen.getByTestId("onboarding-courses-full").textContent).toBe("");
    fireEvent.click(result);
    expect(screen.getByTestId("onboarding-course-remove-c1")).toBeTruthy();
  });

  it("a typed course the save's crisis screen flagged: the card, back to the courses, nothing finished", async () => {
    seedDraft("user_a", {
      ...AT_CONNECT, school: "other", schoolName: "Tufts",
      courses: [{ id: "custom:/something", course_code: "", course_name: "Something typed", custom: true }],
    });
    submitOnboardingProfile.mockResolvedValueOnce({
      ok: false, user_id: "user_a", courses_linked: 0, reply: "the card as text", crisis_support: crisisFixture,
    });
    render(<Onboarding />);
    await agreeToLegal();
    fireEvent.click(await screen.findByText("Finish"));
    expect(await screen.findByText(crisisFixture.title)).toBeInTheDocument();
    await waitFor(() => expect(heading().textContent).toBe("What are you taking this term?"));
    expect(markOnboarded).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
    expect(refreshProfile).not.toHaveBeenCalled();
    // The draft, with the typed course, is kept to be changed.
    expect(storedDraft()).not.toBeNull();
    expect(screen.getByTestId("onboarding-courses-picked")).toHaveTextContent("Something typed");
  });

  it("a Boston University student can add a course that isn't listed beside the catalog", async () => {
    seedDraft("user_a", { ...AT_CONNECT, courses: [], screen: COURSES_SCREEN, done: [0, 1, 2] });
    render(<Onboarding />);
    await screen.findByText("What are you taking this term?");
    expect(screen.getByTestId("onboarding-course-search")).toBeTruthy();
    expect(screen.queryByTestId("onboarding-custom-course-name")).toBeNull();
    const toggle = screen.getByTestId("onboarding-custom-course-toggle");
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    fireEvent.change(screen.getByTestId("onboarding-custom-course-name"), { target: { value: "Directed Study" } });
    fireEvent.click(screen.getByTestId("onboarding-custom-course-add"));
    await waitFor(() => expect(screen.getByTestId("onboarding-custom-course-status").textContent).toBe("Added Directed Study."));
    fireEvent.click(await screen.findByTestId("onboarding-course-result-c1"));
    expect(screen.getByTestId("onboarding-courses-picked").querySelectorAll("li")).toHaveLength(2);
  });

  it("a failed course search says so and retries, never 'no matches'", async () => {
    onboardingCoursesSearch.mockRejectedValueOnce(new Error("Failed to fetch"));
    seedDraft("user_a", { ...AT_CONNECT, courses: [], screen: COURSES_SCREEN, done: [0, 1, 2] });
    render(<Onboarding />);
    const error = await screen.findByTestId("onboarding-course-search-error");
    expect(error.textContent).toContain("couldn't search the course list");
    expect(screen.queryByTestId("onboarding-course-search-empty")).toBeNull();
    expect(screen.getByTestId("onboarding-course-search-status").textContent).toContain("didn't work");
    fireEvent.click(screen.getByTestId("onboarding-course-search-retry"));
    expect(await screen.findByTestId("onboarding-course-result-c1")).toBeTruthy();
    expect(screen.queryByTestId("onboarding-course-search-error")).toBeNull();
  });

  it("an empty search says no courses match", async () => {
    onboardingCoursesSearch.mockResolvedValue({ courses: [] });
    seedDraft("user_a", { ...AT_CONNECT, courses: [], screen: COURSES_SCREEN, done: [0, 1, 2] });
    render(<Onboarding />);
    expect((await screen.findByTestId("onboarding-course-search-empty")).textContent).toContain("No courses match");
  });

  it("labels the picked courses with the term the server enrolls them into, and counts them", async () => {
    seedDraft("user_a", { ...AT_CONNECT, courses: COURSES, screen: COURSES_SCREEN, done: [0, 1, 2] });
    render(<Onboarding />);
    const label = await screen.findByTestId("onboarding-courses-label");
    await waitFor(() => expect(label.textContent).toBe("Your Fall 2026 courses · 2"));
    expect(onboardingCourseTerm).toHaveBeenCalledTimes(1);
    // The list is named by that label, and the search above it has its own.
    expect(screen.getByRole("list", { name: /Your Fall 2026 courses/ })).toBe(
      screen.getByTestId("onboarding-courses-picked"),
    );
    expect(screen.getByText("Add your courses")).toBeTruthy();
  });

  it("names no semester while the term is loading, and the screen works meanwhile", async () => {
    let answer: (r: TermReply) => void = () => {};
    onboardingCourseTerm.mockImplementation(() => new Promise<TermReply>(res => { answer = res; }));
    seedDraft("user_a", { ...AT_CONNECT, courses: [], screen: COURSES_SCREEN, done: [0, 1, 2] });
    render(<Onboarding />);
    const label = await screen.findByTestId("onboarding-courses-label");
    expect(label.textContent).toBe("Your courses this term");
    fireEvent.click(await screen.findByTestId("onboarding-course-result-c1"));
    expect(label.textContent).toBe("Your courses this term · 1");
    expect(continueBtn().disabled).toBe(false);
    await act(async () => { answer({ label: "Spring 2027" }); });
    expect(label.textContent).toBe("Your Spring 2027 courses · 1");
  });

  it.each<[string, () => Promise<TermReply>]>([
    ["the call fails", async () => { throw new Error("Failed to fetch"); }],
    ["no term is seeded", async () => ({ label: null })],
    ["the label is blank", async () => ({ label: "  " })],
  ])("falls back to 'Your courses this term' when %s, with no error shown", async (_case, reply) => {
    onboardingCourseTerm.mockImplementation(reply);
    seedDraft("user_a", { ...AT_CONNECT, screen: COURSES_SCREEN, done: [0, 1, 2] });
    render(<Onboarding />);
    await screen.findByTestId("onboarding-course-result-c1");
    await waitFor(() => expect(onboardingCourseTerm).toHaveBeenCalled());
    await act(async () => {});
    expect(screen.getByTestId("onboarding-courses-label").textContent).toBe("Your courses this term · 1");
    expect(screen.getByTestId("onboarding-course-remove-c1")).toBeTruthy();
    expect(toast.error).not.toHaveBeenCalled();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(continueBtn().disabled).toBe(false);
  });

  it("lists each picked course as a row with its code, name and a remove button", async () => {
    seedDraft("user_a", { ...AT_CONNECT, courses: COURSES, screen: COURSES_SCREEN, done: [0, 1, 2] });
    render(<Onboarding />);
    const list = await screen.findByTestId("onboarding-courses-picked");
    const rows = within(list).getAllByRole("listitem");
    expect(rows).toHaveLength(2);
    expect(within(rows[0]).getByText("Introduction to Computer Science 1")).toBeTruthy();
    expect(within(rows[1]).getByText("CAS MA 123")).toBeTruthy();
    expect(within(rows[1]).getByText("Calculus I")).toBeTruthy();
    expect(within(rows[0]).getByText("CAS CS 111")).toHaveTwStyle({ color: "var(--brand-forest)" });
    expect(within(rows[0]).getByRole("button", { name: "Remove CAS CS 111" })).toBe(
      screen.getByTestId("onboarding-course-remove-c1"),
    );
    expect(within(rows[1]).getByRole("button", { name: "Remove CAS MA 123" })).toBe(
      screen.getByTestId("onboarding-course-remove-c2"),
    );
    expect(screen.queryByTestId("onboarding-courses-empty")).toBeNull();

    // Removing one takes its row, and its result is no longer marked as added.
    const result = await screen.findByTestId("onboarding-course-result-c1");
    expect(result.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByTestId("onboarding-course-remove-c1"));
    expect(screen.queryByTestId("onboarding-course-remove-c1")).toBeNull();
    expect(within(list).getAllByRole("listitem")).toHaveLength(1);
    expect(result.getAttribute("aria-pressed")).toBe("false");
    await waitFor(() => expect(screen.getByTestId("onboarding-courses-label").textContent).toBe("Your Fall 2026 courses · 1"));
    expect(storedDraft().courses).toEqual([COURSES[1]]);
  });

  it("marks a picked result in the brand green: its row tinted, its code and 'Added' forest", async () => {
    seedDraft("user_a", { ...AT_CONNECT, screen: COURSES_SCREEN, done: [0, 1, 2] });
    render(<Onboarding />);
    const added = await screen.findByTestId("onboarding-course-result-c1");
    const open = screen.getByTestId("onboarding-course-result-c2");
    expect(added.getAttribute("aria-pressed")).toBe("true");
    expect(open.getAttribute("aria-pressed")).toBe("false");
    // jsdom resolves no variants, so the tint is read off the class itself.
    for (const row of [added, open]) {
      expect(row.className).toContain("aria-pressed:bg-sap-100");
      expect(row.className).toContain("hover:bg-bg-subtle");
      expect(row.className).not.toMatch(/accent/);
    }
    expect(within(added).getByText("CAS CS 111")).toHaveTwStyle({ color: "var(--brand-forest)" });
    expect(within(added).getByText("Added").closest("span")).toHaveTwStyle({ color: "var(--brand-forest)" });
    expect(within(open).getByText("Add").closest("span")).toHaveTwStyle({ color: "var(--brand-forest)" });
  });

  it("with nothing picked it says where the courses will show, and 'add later' says that instead", async () => {
    seedDraft("user_a", { ...AT_CONNECT, courses: [], screen: COURSES_SCREEN, done: [0, 1, 2] });
    render(<Onboarding />);
    const empty = await screen.findByTestId("onboarding-courses-empty");
    expect(empty.textContent).toBe("Courses you add will show up here.");
    const region = empty.closest("[aria-live]");
    expect(screen.queryByTestId("onboarding-courses-picked")).toBeNull();
    expect(screen.queryByTestId("onboarding-courses-later-note")).toBeNull();
    await waitFor(() => expect(screen.getByTestId("onboarding-courses-label").textContent).toBe("Your Fall 2026 courses"));
    expect(continueBtn().disabled).toBe(true);

    const later = screen.getByTestId("onboarding-courses-later");
    expect(later.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(later);
    expect(later.getAttribute("aria-pressed")).toBe("true");
    const note = screen.getByTestId("onboarding-courses-later-note");
    expect(note.textContent).toBe("You'll add your courses later, from the dashboard.");
    // Read out when it appears: it sits in a live region that was already there.
    expect(region?.getAttribute("aria-live")).toBe("polite");
    expect(note.closest("[aria-live]")).toBe(region);
    expect(screen.queryByTestId("onboarding-courses-empty")).toBeNull();
    expect(screen.queryByTestId("onboarding-courses-picked")).toBeNull();
    expect(continueBtn().disabled).toBe(false);

    // Changing their mind brings the empty line back; a pick replaces both.
    fireEvent.click(later);
    expect(screen.getByTestId("onboarding-courses-empty")).toBeTruthy();
    expect(screen.queryByTestId("onboarding-courses-later-note")).toBeNull();
    fireEvent.click(later);
    fireEvent.click(await screen.findByTestId("onboarding-course-result-c2"));
    expect(screen.getByTestId("onboarding-course-remove-c2")).toBeTruthy();
    expect(screen.queryByTestId("onboarding-courses-later-note")).toBeNull();
    expect(screen.queryByTestId("onboarding-courses-empty")).toBeNull();
  });

  it("Enter in the course search adds the top result instead of moving on", async () => {
    seedDraft("user_a", { ...AT_CONNECT, courses: [], screen: COURSES_SCREEN, done: [0, 1, 2] });
    render(<Onboarding />);
    const input = await screen.findByTestId("onboarding-course-search");
    await screen.findByTestId("onboarding-course-result-c1");
    fireEvent.keyDown(input, { key: "Enter" });
    expect(screen.getByTestId("onboarding-course-remove-c1")).toBeTruthy();
    expect(screen.getByText("What are you taking this term?")).toBeTruthy();
    // Again: the top result is already added, so nothing changes.
    fireEvent.keyDown(input, { key: "Enter" });
    expect(screen.getByTestId("onboarding-course-remove-c1")).toBeTruthy();
    expect(screen.getByText("What are you taking this term?")).toBeTruthy();
  });

  it("Esc in the course search clears the text first, and only then goes back", async () => {
    seedDraft("user_a", { ...AT_CONNECT, courses: [], screen: COURSES_SCREEN, done: [0, 1, 2] });
    render(<Onboarding />);
    const input = (await screen.findByTestId("onboarding-course-search")) as HTMLInputElement;
    fireEvent.change(input, { target: { value: "cs" } });
    fireEvent.keyDown(input, { key: "Escape" });
    expect(input.value).toBe("");
    expect(screen.getByText("What are you taking this term?")).toBeTruthy();
    fireEvent.keyDown(input, { key: "Escape" });
    expect(await screen.findByText("What are you studying?")).toBeTruthy();
  });

  it("Enter adds nothing while the results on show are still the previous query's", async () => {
    let answerMa: (v: SearchReply) => void = () => {};
    onboardingCoursesSearch.mockImplementation((q: string) =>
      q === "ma" ? new Promise<SearchReply>(res => { answerMa = res; }) : allCourses(),
    );
    seedDraft("user_a", { ...AT_CONNECT, courses: [], screen: COURSES_SCREEN, done: [0, 1, 2] });
    render(<Onboarding />);
    const input = await screen.findByTestId("onboarding-course-search");
    await screen.findByTestId("onboarding-course-result-c1");
    // The new query is typed; the results (c1 first) are still the empty query's.
    fireEvent.change(input, { target: { value: "ma" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(screen.queryByTestId("onboarding-course-remove-c1")).toBeNull();
    await waitFor(() => expect(onboardingCoursesSearch).toHaveBeenCalledWith("ma"), { timeout: 2000 });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(screen.queryByTestId("onboarding-course-remove-c1")).toBeNull();
    // Once "ma" answers, Enter adds its top result.
    await act(async () => { answerMa({ courses: [COURSES[1]] }); });
    expect(screen.queryByTestId("onboarding-course-result-c1")).toBeNull();
    fireEvent.keyDown(input, { key: "Enter" });
    expect(screen.getByTestId("onboarding-course-remove-c2")).toBeTruthy();
    expect(screen.queryByTestId("onboarding-course-remove-c1")).toBeNull();
  });

  it("'I'll add my courses later' moves on with no courses, and saves none", async () => {
    seedDraft("user_a", { ...AT_CONNECT, courses: [COURSES[1]], screen: COURSES_SCREEN, done: [0, 1, 2] });
    submitOnboardingProfile.mockResolvedValue({ ok: true, courses_linked: 0 });
    render(<Onboarding />);
    await screen.findByText("What are you taking this term?");
    const later = screen.getByTestId("onboarding-courses-later");
    fireEvent.click(later);
    expect(later.getAttribute("aria-pressed")).toBe("true");
    expect(screen.queryByTestId("onboarding-course-remove-c2")).toBeNull();
    expect(screen.getByTestId("onboarding-courses-later-note")).toBeTruthy();
    expect(continueBtn().disabled).toBe(false);
    // Picking a course again undoes it.
    fireEvent.click(await screen.findByTestId("onboarding-course-result-c1"));
    expect(later.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(later);
    // On through the tour, agree to the Terms and Privacy, and finish.
    for (let i = 0; i < 3; i++) fireEvent.click(continueBtn());
    await agreeToLegal();
    fireEvent.click(continueBtn());
    await waitFor(() => expect(submitOnboardingProfile).toHaveBeenCalled());
    expect(submitOnboardingProfile.mock.calls[0][0].course_ids).toEqual([]);
    expect(submitOnboardingProfile.mock.calls[0][0].custom_courses).toEqual([]);
  });

  it("legal screens show the published document, and need the end reached and the box ticked", async () => {
    const scrollHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollHeight");
    const clientHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientHeight");
    Object.defineProperty(HTMLElement.prototype, "scrollHeight", { configurable: true, get() { return this.dataset.testid === "onboarding-legal-body" ? 1000 : 0; } });
    Object.defineProperty(HTMLElement.prototype, "clientHeight", { configurable: true, get() { return this.dataset.testid === "onboarding-legal-body" ? 200 : 0; } });
    try {
      seedDraft("user_a", { ...AT_CONNECT, screen: 7, termsEnd: false, termsOk: false, privEnd: false, privOk: false, done: [0, 1, 2, 3, 4] });
      render(<Onboarding />);
      await screen.findByRole("heading", { level: 1, name: "Terms of Service" });
      const body = screen.getByTestId("onboarding-legal-body");
      expect(within(body).getByText(TERMS.sections[4].body!)).toBeTruthy();
      expect(screen.getByTestId("onboarding-legal-updated").textContent).toBe("Last updated: December 12, 2026");

      const agree = screen.getByTestId("onboarding-agree") as HTMLButtonElement;
      const hint = screen.getByTestId("onboarding-agree-hint");
      expect(hint.textContent).toBe("Scroll to the end to accept.");
      expect(agree.getAttribute("aria-describedby")).toBe(hint.id);
      expect(agree.getAttribute("title")).toBeNull();
      expect(agree.disabled).toBe(true);
      expect(continueBtn().disabled).toBe(true);

      body.scrollTop = 800;
      fireEvent.scroll(body);
      await waitFor(() => expect(agree.disabled).toBe(false));
      expect(screen.queryByTestId("onboarding-agree-hint")).toBeNull();
      expect(agree.getAttribute("aria-describedby")).toBeNull();
      fireEvent.click(agree);
      expect(continueBtn().disabled).toBe(false);

      fireEvent.click(continueBtn());
      await screen.findByRole("heading", { level: 1, name: "Privacy Policy" });
      expect(screen.getByTestId("onboarding-legal-updated").textContent).toBe("Last updated: November 16, 2026");
      expect(within(screen.getByTestId("onboarding-legal-body")).getByText(PRIVACY.sections[5].bodyAfter!)).toBeTruthy();
    } finally {
      // jsdom keeps both on Element.prototype, so there is usually nothing here
      // to restore: delete the stand-ins and later tests read the real ones.
      if (scrollHeight) Object.defineProperty(HTMLElement.prototype, "scrollHeight", scrollHeight);
      else Reflect.deleteProperty(HTMLElement.prototype, "scrollHeight");
      if (clientHeight) Object.defineProperty(HTMLElement.prototype, "clientHeight", clientHeight);
      else Reflect.deleteProperty(HTMLElement.prototype, "clientHeight");
    }
  });

  it("Escape goes back a screen, and so does the visible Back button", async () => {
    seedDraft("user_a", { ...AT_CONNECT, screen: COURSES_SCREEN, done: [0, 1, 2] });
    render(<Onboarding />);
    await screen.findByText("What are you taking this term?");
    fireEvent.keyDown(window, { key: "Escape" });
    expect(await screen.findByText("What are you studying?")).toBeTruthy();
    const back = screen.getByTestId("onboarding-back");
    expect(back.tagName).toBe("BUTTON");
    // Reachable from the keyboard (the old one was tabIndex -1 and hidden on phones).
    expect(back.getAttribute("tabindex")).toBeNull();
    fireEvent.click(back);
    expect(await screen.findByText("Where do you study?")).toBeTruthy();
  });

  it("has no Back on the first screen", async () => {
    render(<Onboarding />);
    await screen.findByTestId("onboarding-name");
    expect(screen.queryByTestId("onboarding-back")).toBeNull();
  });
});

describe("Onboarding: accessibility", () => {
  beforeEach(resetAll);
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("moves focus to each new screen's heading", async () => {
    render(<Onboarding />);
    await screen.findByTestId("onboarding-name");
    await waitFor(() => expect(document.activeElement).toBe(heading()));
    expect(heading().textContent).toBe("First, what should I call you?");
    fireEvent.click(continueBtn());
    await waitFor(() => expect(document.activeElement?.textContent).toBe("When's your birthday?"));
    expect(document.activeElement?.tagName).toBe("H1");
  });

  it("exposes 'Step n of 7' on the progress strip", async () => {
    seedDraft("user_a", { ...AT_CONNECT, screen: COURSES_SCREEN, done: [0, 1, 2] });
    render(<Onboarding />);
    await screen.findByText("What are you taking this term?");
    expect(screen.getByTestId("onboarding-step").textContent).toBe("Step 4 of 7: Your courses");
  });

  it("keeps the screens inert while they are hidden for the intro", async () => {
    reducedMotion(false);
    vi.useFakeTimers();
    render(<Onboarding />);
    await settleSeedCheck();
    const content = document.querySelector(".ob-content")!;
    expect(content.getAttribute("aria-hidden")).toBe("true");
    expect(content.hasAttribute("inert")).toBe(true);
    expect(continueBtn().disabled).toBe(true);
    // The form arrives a fade after the zoom starts (INTRO_DONE = 3200).
    await act(async () => { vi.advanceTimersByTime(2600); });
    expect(content.hasAttribute("inert")).toBe(true);
    await act(async () => { vi.advanceTimersByTime(700); });
    expect(content.hasAttribute("inert")).toBe(false);
    expect(content.getAttribute("aria-hidden")).toBe("false");
    expect(continueBtn().disabled).toBe(false);
  });

  it("the consent dialog holds focus, closes on Esc without going back, and returns focus", async () => {
    seedDraft("user_a", AT_CONNECT);
    render(<Onboarding />);
    await agreeToLegal();
    const connect = await screen.findByTestId("onboarding-connect-gradescope");
    connect.focus();
    fireEvent.click(connect);
    const dialog = screen.getByTestId("onboarding-consent").closest('[role="dialog"]')!;
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(screen.getByRole("dialog", { name: "Connect Gradescope" })).toBe(dialog);
    const go = screen.getByTestId("onboarding-consent-continue");
    const cancel = screen.getByTestId("onboarding-consent-cancel");
    await waitFor(() => expect(document.activeElement).toBe(go));
    // Tab from the last control wraps to the first.
    fireEvent.keyDown(go, { key: "Tab" });
    expect(document.activeElement).toBe(cancel);
    go.focus();
    // The screens behind it are inert while it is open.
    expect(document.querySelector(".ob-content")!.hasAttribute("inert")).toBe(true);
    fireEvent.keyDown(go, { key: "Escape" });
    expect(screen.queryByTestId("onboarding-consent")).toBeNull();
    expect(heading().textContent).toBe("Connect your accounts");
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId("onboarding-connect-gradescope")));
  });

  it("mounts the outro's live region empty and fills it when the outro starts", async () => {
    seedDraft("user_a", AT_CONNECT);
    submitOnboardingProfile.mockReturnValue(new Promise(() => {}));
    render(<Onboarding />);
    await agreeToLegal();
    await screen.findByText("Finish");
    const outro = document.querySelector(".ob-moment--outro")!;
    expect(outro.getAttribute("aria-live")).toBe("polite");
    expect(outro.textContent).toBe("");
    fireEvent.click(continueBtn());
    expect(outro.textContent).toContain("Welcome to");
    expect(outro.querySelector("img")?.getAttribute("alt")).toBe("Sapling");
  });
});

describe("Onboarding: Finish", () => {
  beforeEach(resetAll);
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("saves the profile with the legal versions and under_18, refreshes the name, and goes to the dashboard", async () => {
    seedDraft("user_a", AT_CONNECT);
    submitOnboardingProfile.mockResolvedValueOnce({ ok: true, courses_linked: 1 });
    render(<Onboarding />);
    await agreeToLegal();
    fireEvent.click(await screen.findByText("Finish"));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/dashboard"));
    expect(submitOnboardingProfile).toHaveBeenCalledWith(
      {
        user_id: "user_a", first_name: "Ada", last_name: "Lovelace", year: "junior",
        majors: ["Computer Science"], minors: ["Statistics"], course_ids: ["c1"],
        custom_courses: [], school_name: null,
        under_18: false, accepted_terms_version: TERMS_VERSION, accepted_privacy_version: PRIVACY_VERSION,
      },
      { signal: expect.any(AbortSignal) },
    );
    expect(TERMS_VERSION).toBe("2026-12-12");
    expect(PRIVACY_VERSION).toBe("2026-11-16");
    expect(updateSettings).not.toHaveBeenCalled();
    expect(refreshProfile).toHaveBeenCalled();
    // Marked onboarded before leaving, so the shell doesn't send them back.
    expect(markOnboarded).toHaveBeenCalled();
    expect(markOnboarded.mock.invocationCallOrder[0]).toBeLessThan(replace.mock.invocationCallOrder[0]);
    expect(storedDraft()).toBeNull();
  });

  it("saves the first and last name as the student left them", async () => {
    seedDraft("user_a", { ...AT_CONNECT, name: "Augusta", lastName: "King" });
    submitOnboardingProfile.mockResolvedValueOnce({ ok: true });
    render(<Onboarding />);
    await agreeToLegal();
    fireEvent.click(await screen.findByText("Finish"));
    await waitFor(() => expect(submitOnboardingProfile).toHaveBeenCalled());
    expect(submitOnboardingProfile.mock.calls[0][0]).toMatchObject({ first_name: "Augusta", last_name: "King" });
  });

  it("an under-18 account sends under_18 with the save, and nothing else", async () => {
    const dobY = String(new Date().getFullYear() - 16);
    seedDraft("user_a", { ...AT_CONNECT, dobM: "1", dobD: "1", dobY });
    submitOnboardingProfile.mockResolvedValueOnce({ ok: true });
    render(<Onboarding />);
    await agreeToLegal();
    fireEvent.click(await screen.findByText("Finish"));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/dashboard"));
    expect(submitOnboardingProfile.mock.calls[0][0].under_18).toBe(true);
    expect(updateSettings).not.toHaveBeenCalled();
  });

  it("shows 'Setting up…' while the white hand-off waits on the save", async () => {
    seedDraft("user_a", AT_CONNECT);
    let resolve: (v: unknown) => void = () => {};
    submitOnboardingProfile.mockReturnValueOnce(new Promise(r => { resolve = r; }));
    render(<Onboarding />);
    await agreeToLegal();
    await screen.findByText("Finish");
    const status = screen.getByTestId("onboarding-setting-up");
    expect(status.getAttribute("role")).toBe("status");
    expect(status.textContent).toBe("");
    fireEvent.click(continueBtn());
    expect(status.textContent).toBe("Setting up…");
    expect(replace).not.toHaveBeenCalled();
    await act(async () => { resolve({ ok: true }); });
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/dashboard"));
  });

  it("with motion, the outro plays before the hand-off and the status shows once it is white", async () => {
    reducedMotion(false);
    seedDraft("user_a", AT_CONNECT);
    let resolve: (v: unknown) => void = () => {};
    submitOnboardingProfile.mockReturnValueOnce(new Promise(r => { resolve = r; }));
    render(<Onboarding />);
    await agreeToLegal();
    vi.useFakeTimers();
    await act(async () => {});
    fireEvent.click(continueBtn());
    const status = screen.getByTestId("onboarding-setting-up");
    await act(async () => { vi.advanceTimersByTime(3000); });
    expect(status.textContent).toBe("");
    await act(async () => { vi.advanceTimersByTime(1500); });
    expect(status.textContent).toBe("Setting up…");
    expect(replace).not.toHaveBeenCalled();
    await act(async () => { resolve({ ok: true }); });
    expect(replace).toHaveBeenCalledWith("/dashboard");
  });

  it("an already-onboarded account (409) goes to the dashboard and says so", async () => {
    seedDraft("user_a", AT_CONNECT);
    submitOnboardingProfile.mockRejectedValueOnce(new ApiError('{"detail":"Onboarding is already complete."}', 409));
    render(<Onboarding />);
    await agreeToLegal();
    fireEvent.click(await screen.findByText("Finish"));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/dashboard"));
    expect(toast.info).toHaveBeenCalledWith("Your account was already set up.");
    expect(toast.error).not.toHaveBeenCalled();
    expect(markOnboarded).toHaveBeenCalled();
    // The name saved in the other tab shows, as after a save here.
    expect(refreshProfile).toHaveBeenCalled();
    expect(storedDraft()).toBeNull();
  });

  it("an under-13 birthday given in another tab since stops Finish: nothing is saved, and the birthday screen says why", async () => {
    seedDraft("user_a", AT_CONNECT);
    render(<Onboarding />);
    await agreeToLegal();
    await screen.findByText("Finish");
    // Another tab confirmed an under-13 birthday for this account.
    rememberUnder13("user_a");
    fireEvent.click(continueBtn());
    expect(await screen.findByTestId("onboarding-blocked")).toBeTruthy();
    expect(heading().textContent).toBe("When's your birthday?");
    expect(continueBtn().disabled).toBe(true);
    expect(submitOnboardingProfile).not.toHaveBeenCalled();
    // As on the birthday screen: nothing the student entered is kept.
    await waitFor(() => expect(storedDraft()).toMatchObject({ screen: 1, name: "", dobY: "", courses: [] }));
  });

  it("an account that isn't approved (403 not_approved) goes to /pending", async () => {
    seedDraft("user_a", AT_CONNECT);
    submitOnboardingProfile.mockRejectedValueOnce(new ApiError(
      '{"detail":{"code":"not_approved"}}', 403, { body: { detail: { code: "not_approved" } } },
    ));
    render(<Onboarding />);
    await agreeToLegal();
    fireEvent.click(await screen.findByText("Finish"));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/pending"));
    expect(markOnboarded).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("courses that no longer exist (422 no_known_courses) go back to the courses screen with a message", async () => {
    seedDraft("user_a", AT_CONNECT);
    submitOnboardingProfile.mockRejectedValueOnce(new ApiError("", 422, {
      body: { detail: { code: "no_known_courses", message: "None of those courses exist." } },
    }));
    render(<Onboarding />);
    await agreeToLegal();
    fireEvent.click(await screen.findByText("Finish"));
    await screen.findByText("What are you taking this term?");
    const notice = screen.getByTestId("onboarding-notice");
    expect(notice.textContent).toContain("None of the courses you picked are in the catalog any more");
    expect(heading().getAttribute("aria-describedby")).toBe(notice.id);
    await waitFor(() => expect(document.activeElement).toBe(heading()));
    expect(screen.queryByTestId("onboarding-course-remove-c1")).toBeNull();
    expect(replace).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("an outdated Terms or Privacy Policy (422 legal_outdated) goes back to the Terms with a message", async () => {
    seedDraft("user_a", AT_CONNECT);
    submitOnboardingProfile.mockRejectedValueOnce(new ApiError("", 422, {
      body: { detail: { code: "legal_outdated", message: "Please accept the current terms." } },
    }));
    render(<Onboarding />);
    await agreeToLegal();
    fireEvent.click(await screen.findByText("Finish"));
    await screen.findByRole("heading", { level: 1, name: "Terms of Service" });
    expect(screen.getByTestId("onboarding-notice").textContent).toContain("changed after this page opened");
    expect(screen.getByTestId("onboarding-legal-reload")).toBeTruthy();
    // The draft is written in an effect after the screen shows.
    await waitFor(() => expect([storedDraft().termsOk, storedDraft().privOk]).toEqual([false, false]));
    expect(replace).not.toHaveBeenCalled();
  });

  it("any other failure keeps the draft, says so in words (never raw JSON), and returns to the form", async () => {
    seedDraft("user_a", AT_CONNECT);
    submitOnboardingProfile.mockRejectedValueOnce(new ApiError('{"detail":{"oops":true}}', 500, { body: { detail: { oops: true } } }));
    render(<Onboarding />);
    await agreeToLegal();
    fireEvent.click(await screen.findByText("Finish"));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    const message = toast.error.mock.calls[0][0] as string;
    expect(message).not.toMatch(/[{}]/);
    expect(message).toBe("Something went wrong on our end. Try again in a moment.");
    expect(replace).not.toHaveBeenCalled();
    expect(storedDraft()).not.toBeNull();
    await waitFor(() => expect(continueBtn().disabled).toBe(false));
    expect(screen.getByTestId("onboarding-setting-up").textContent).toBe("");
  });
});

describe("Onboarding: Connect", () => {
  beforeEach(resetAll);
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("explains Gradescope truthfully and says what will happen, then lands on the gradebook", async () => {
    seedDraft("user_a", AT_CONNECT);
    submitOnboardingProfile.mockResolvedValueOnce({ ok: true });
    render(<Onboarding />);
    await agreeToLegal();
    fireEvent.click(await screen.findByTestId("onboarding-connect-gradescope"));
    const sheet = screen.getByTestId("onboarding-consent");
    expect(sheet.textContent).toContain("sign in to Gradescope");
    expect(sheet.textContent).toContain("Assignment names and due dates");
    expect(sheet.textContent).toContain("Scores are encrypted");
    fireEvent.click(screen.getByTestId("onboarding-consent-continue"));
    const chosen = screen.getByTestId("onboarding-connect-gradescope");
    expect(chosen.textContent?.trim()).toBe("Will connect after setup");
    expect(screen.queryByText(/Connected ✓/)).toBeNull();
    fireEvent.click(continueBtn());
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/settings/connections"));
  });

  it("a chosen account can be un-chosen", async () => {
    seedDraft("user_a", { ...AT_CONNECT, conn: { gradescope: true } });
    render(<Onboarding />);
    await agreeToLegal();
    const chosen = await screen.findByTestId("onboarding-connect-gradescope");
    expect(chosen.textContent?.trim()).toBe("Will connect after setup");
    fireEvent.click(chosen);
    expect(screen.getByTestId("onboarding-connect-gradescope").textContent).toBe("Connect");
  });

  it("Google Calendar is a full page load to its consent flow, back to Connected accounts when Gradescope was chosen too", async () => {
    const assign = vi.fn();
    vi.stubGlobal("location", { ...window.location, assign, reload: vi.fn() });
    seedDraft("user_a", { ...AT_CONNECT, conn: { gradescope: true } });
    submitOnboardingProfile.mockResolvedValueOnce({ ok: true });
    render(<Onboarding />);
    await agreeToLegal();
    fireEvent.click(await screen.findByTestId("onboarding-connect-gcal"));
    expect(screen.getByTestId("onboarding-consent").textContent).toContain("Google will ask for your permission");
    fireEvent.click(screen.getByTestId("onboarding-consent-continue"));
    fireEvent.click(continueBtn());
    await waitFor(() => expect(assign).toHaveBeenCalledWith("/api/calendar/auth-url?user_id=user_a&next=%2Fsettings%2Fconnections"));
    expect(replace).not.toHaveBeenCalled();
  });

  it("Google Calendar alone goes to its consent flow with no next", async () => {
    const assign = vi.fn();
    vi.stubGlobal("location", { ...window.location, assign, reload: vi.fn() });
    seedDraft("user_a", { ...AT_CONNECT, conn: { gcal: true } });
    submitOnboardingProfile.mockResolvedValueOnce({ ok: true });
    render(<Onboarding />);
    await agreeToLegal();
    fireEvent.click(await screen.findByText("Finish"));
    await waitFor(() => expect(assign).toHaveBeenCalledWith("/api/calendar/auth-url?user_id=user_a"));
  });

  it("Skip for now clears the choices and goes to the dashboard", async () => {
    const assign = vi.fn();
    vi.stubGlobal("location", { ...window.location, assign, reload: vi.fn() });
    seedDraft("user_a", { ...AT_CONNECT, conn: { gcal: true, gradescope: true } });
    submitOnboardingProfile.mockResolvedValueOnce({ ok: true });
    render(<Onboarding />);
    await agreeToLegal();
    fireEvent.click(await screen.findByTestId("onboarding-skip"));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/dashboard"));
    expect(assign).not.toHaveBeenCalled();
  });

  it("leaves out Google Calendar while hide_calendar is on (its API answers 404)", async () => {
    fetchFlags.mockResolvedValue({ hide_calendar: "on" });
    seedDraft("user_a", AT_CONNECT);
    render(<Onboarding />);
    await agreeToLegal();
    await screen.findByTestId("onboarding-connect-gradescope");
    await waitFor(() => expect(fetchFlags).toHaveBeenCalled());
    expect(screen.queryByTestId("onboarding-connect-gcal")).toBeNull();
  });

  it("drops a Calendar choice made before hide_calendar went on: Finish goes to the dashboard", async () => {
    const assign = vi.fn();
    vi.stubGlobal("location", { ...window.location, assign, reload: vi.fn() });
    fetchFlags.mockResolvedValue({ hide_calendar: "on" });
    seedDraft("user_a", { ...AT_CONNECT, conn: { gcal: true } });
    submitOnboardingProfile.mockResolvedValueOnce({ ok: true });
    render(<Onboarding />);
    await agreeToLegal();
    await waitFor(() => expect(fetchFlags).toHaveBeenCalled());
    await act(async () => {});
    fireEvent.click(await screen.findByText("Finish"));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/dashboard"));
    expect(assign).not.toHaveBeenCalled();
  });

  it("with flags unreadable it uses this browser's last copy, and with none leaves the flagged options out", async () => {
    fetchFlags.mockRejectedValue(new Error("down"));
    seedDraft("user_a", AT_CONNECT);
    const view = render(<Onboarding />);
    await agreeToLegal();
    await screen.findByTestId("onboarding-connect-canvas");
    await waitFor(() => expect(fetchFlags).toHaveBeenCalled());
    await act(async () => {});
    expect(screen.queryByTestId("onboarding-connect-gcal")).toBeNull();
    expect(screen.queryByTestId("onboarding-connect-gradescope")).toBeNull();
    view.unmount();
    localStorage.setItem("sapling.flags.v1:user_a", JSON.stringify({ hide_grades: "on" }));
    render(<Onboarding />);
    await agreeToLegal();
    expect(await screen.findByTestId("onboarding-connect-gcal")).toBeTruthy();
    expect(screen.queryByTestId("onboarding-connect-gradescope")).toBeNull();
  });

  it("accounts Sapling can't connect yet say 'Coming soon' and record nothing", async () => {
    seedDraft("user_a", AT_CONNECT);
    render(<Onboarding />);
    await agreeToLegal();
    for (const key of ["blackboard", "canvas", "classroom"]) {
      const tag = await screen.findByTestId(`onboarding-connect-${key}`);
      expect(tag.tagName).not.toBe("BUTTON");
      expect(tag.textContent).toBe("Coming soon");
    }
    expect(screen.queryByText("Notify me")).toBeNull();
  });
});

describe("onboarding course search: latest query wins (#802/#769)", () => {
  beforeEach(resetAll);
  afterEach(cleanup);

  it("a slow reply for 'fe' can't replace the results for 'fe 223'", async () => {
    const pending: Record<string, (v: SearchReply) => void> = {};
    onboardingCoursesSearch.mockImplementation((q: string) =>
      q === "fe 223"
        ? Promise.resolve({ courses: [{ id: "c-fe223", course_code: "QST FE 223", course_name: "Introduction to Corporate Finance" }] })
        : q === "fe"
          ? new Promise<SearchReply>(res => { pending.fe = res; })
          : Promise.resolve({ courses: [] }),
    );
    seedDraft("user_a", { ...AT_CONNECT, courses: [], screen: COURSES_SCREEN, done: [0, 1, 2] });
    render(<Onboarding />);
    const input = await screen.findByTestId("onboarding-course-search");

    fireEvent.change(input, { target: { value: "fe" } });
    await waitFor(() => expect(pending.fe).toBeDefined(), { timeout: 2000 });
    fireEvent.change(input, { target: { value: "fe 223" } });
    expect(await screen.findByText("QST FE 223", undefined, { timeout: 2000 })).toBeTruthy();

    await act(async () => {
      pending.fe({ courses: [{ id: "c-fe101", course_code: "QST FE 101", course_name: "Free Enterprise" }] });
    });
    expect(screen.queryByText("QST FE 101")).toBeNull();
    expect(screen.getByText("QST FE 223")).toBeTruthy();
  });
});

describe("Onboarding: the studies screen (year, major, minor)", () => {
  beforeEach(resetAll);
  afterEach(cleanup);

  const STUDIES_SCREEN = 3;
  const atStudies = (draft: object = {}) =>
    seedDraft("user_a", { ...AT_CONNECT, year: "", majors: [], minors: [], screen: STUDIES_SCREEN, done: [0, 1], ...draft });
  const field = (id: string) => screen.getByTestId(`onboarding-${id}`) as HTMLButtonElement;

  it("is its own step, between the school and the courses, and needs only the year", async () => {
    atStudies();
    render(<Onboarding />);
    await screen.findByRole("heading", { level: 1, name: "What are you studying?" });
    expect(screen.getByTestId("onboarding-step").textContent).toBe("Step 3 of 7: Your studies");
    expect(continueBtn().disabled).toBe(true);
    // A major alone is not enough: the year is the one thing asked for.
    fireEvent.click(field("major"));
    fireEvent.click(screen.getByTestId("onboarding-major-option-economics"));
    expect(continueBtn().disabled).toBe(true);
    fireEvent.click(field("year"));
    fireEvent.click(screen.getByTestId("onboarding-year-freshman"));
    expect(continueBtn().disabled).toBe(false);
    await waitFor(() => expect(storedDraft()).toMatchObject({ year: "freshman", majors: ["Economics"], minors: [] }));
    fireEvent.click(continueBtn());
    expect(heading().textContent).toBe("What are you taking this term?");
    // The chapter is finished: its cluster grows on the graph.
    await waitFor(() => expect(storedDraft()).toMatchObject({ screen: COURSES_SCREEN, done: [0, 1, 2] }));
    fireEvent.click(screen.getByTestId("onboarding-back"));
    expect(heading().textContent).toBe("What are you studying?");
    fireEvent.click(screen.getByTestId("onboarding-back"));
    expect(heading().textContent).toBe("Where do you study?");
  });

  it("with only a year, Next moves on: a major and a minor are optional", async () => {
    atStudies({ year: "freshman" });
    render(<Onboarding />);
    await screen.findByText("What are you studying?");
    expect(field("major").textContent).toContain("Select your major");
    expect(field("minor").textContent).toContain("Select your minor");
    fireEvent.keyDown(window, { key: "Enter" });
    expect(heading().textContent).toBe("What are you taking this term?");
  });

  it("Enter in an open list picks the program and stays on the screen; Esc shuts the list and stays too", async () => {
    atStudies({ year: "junior" });
    render(<Onboarding />);
    await screen.findByText("What are you studying?");
    fireEvent.click(field("major"));
    const search = screen.getByTestId("onboarding-major-search");
    fireEvent.change(search, { target: { value: "computer sc" } });
    fireEvent.keyDown(search, { key: "Enter" });
    expect(heading().textContent).toBe("What are you studying?");
    expect(field("major").textContent).toContain("Computer Science");
    fireEvent.click(field("minor"));
    fireEvent.keyDown(screen.getByTestId("onboarding-minor-search"), { key: "Escape" });
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(heading().textContent).toBe("What are you studying?");
    await waitFor(() => expect(storedDraft()).toMatchObject({ majors: ["Computer Science"], minors: [], screen: STUDIES_SCREEN }));
  });

  it("saves a second major, a typed-in minor, and leaves out a field left empty", async () => {
    seedDraft("user_a", { ...AT_CONNECT, majors: ["Economics", "Mathematics"], minors: ["", "Data Science & Policy"] });
    submitOnboardingProfile.mockResolvedValueOnce({ ok: true, courses_linked: 1 });
    render(<Onboarding />);
    await agreeToLegal();
    fireEvent.click(await screen.findByText("Finish"));
    await waitFor(() => expect(submitOnboardingProfile).toHaveBeenCalled());
    expect(submitOnboardingProfile.mock.calls[0][0]).toMatchObject({
      year: "junior", majors: ["Economics", "Mathematics"], minors: ["Data Science & Policy"],
    });
  });

  // A draft the nine-screen flow stored (before this screen existed): no
  // `flow` stamp, no majors or minors, the year asked for with the courses,
  // and `screen` / `done` counted over nine screens and six chapters.
  const NINE_SCREEN_DRAFT = {
    name: "Ada", lastName: "Lovelace", dobM: "4", dobD: "12", dobY: "2000", school: "bu", year: "junior",
    courses: [COURSES[0]], coursesLater: false, termsEnd: false, termsOk: false, privEnd: false, privOk: false,
    conn: { gradescope: true },
  };
  const seedOld = (screen: number, done: number[]) =>
    localStorage.setItem(onboardingDraftKey("user_a"), JSON.stringify({ ...NINE_SCREEN_DRAFT, screen, done, savedAt: Date.now() }));

  it.each([
    ["the courses (old screen 3)", 3, [0, 1]],
    ["the tour (old screen 4, which is the courses now)", 4, [0, 1, 2]],
    ["the Terms (old screen 6, which is the features now)", 6, [0, 1, 2, 3]],
    ["Connect (old screen 8, which is the Privacy Policy now)", 8, [0, 1, 2, 3, 4]],
  ])("a draft the nine-screen flow left on %s resumes on the studies screen with its answers", async (_, oldScreen, oldDone) => {
    seedOld(oldScreen, oldDone);
    render(<Onboarding />);
    await screen.findByRole("heading", { level: 1, name: "What are you studying?" });
    // The year it gave on the old courses screen is here; nothing else is lost.
    expect(field("year").textContent).toContain("Junior");
    await waitFor(() => expect(storedDraft()).toMatchObject({
      flow: DRAFT_FLOW, screen: STUDIES_SCREEN, done: [0, 1], year: "junior", majors: [], minors: [],
      courses: [COURSES[0]], conn: { gradescope: true },
    }));
    fireEvent.click(continueBtn());
    expect(heading().textContent).toBe("What are you taking this term?");
    expect(screen.getByTestId("onboarding-course-remove-c1")).toBeTruthy();
  });

  it("a nine-screen draft short of the courses resumes where it was", async () => {
    seedOld(2, [0]);
    render(<Onboarding />);
    await screen.findByRole("heading", { level: 1, name: "Where do you study?" });
    await waitFor(() => expect(storedDraft()).toMatchObject({ flow: DRAFT_FLOW, screen: 2, done: [0] }));
  });
});

describe("Onboarding: guided (flag guided_onboarding)", () => {
  beforeEach(() => {
    resetAll();
    fetchFlags.mockImplementation(async () => ({ guided_onboarding: "on" }));
  });
  afterEach(cleanup);

  const AT_COURSES = { ...AT_CONNECT, screen: COURSES_SCREEN, done: [0, 1, 2], termsEnd: false, termsOk: false, privEnd: false, privOk: false };
  const step = () => screen.getByTestId("onboarding-step").textContent;
  /** The stepper's pills: one a chapter. */
  const pills = () => screen.getByTestId("onboarding-step").nextElementSibling!.children.length;
  /** Flags that arrive when the test says so. */
  function lateFlags() {
    let arrive: (flags: Record<string, string>) => void = () => {};
    fetchFlags.mockImplementation(() => new Promise(resolve => { arrive = resolve; }));
    return (flags: Record<string, string>) => act(async () => { arrive(flags); });
  }

  /** From the courses to the Terms, as the guided flow goes. */
  async function reachTerms() {
    seedDraft("user_a", AT_COURSES);
    render(<Onboarding />);
    await screen.findByTestId("onboarding-course-search");
    await waitFor(() => expect(step()).toBe("Step 4 of 6: Your courses"));
    fireEvent.click(continueBtn());
    await screen.findByRole("heading", { level: 1, name: "Terms of Service" });
  }

  it("counts six chapters from the first screen", async () => {
    render(<Onboarding />);
    await screen.findByTestId("onboarding-name");
    await waitFor(() => expect(step()).toBe("Step 1 of 6: About you"));
    expect(pills()).toBe(6);
  });

  it("goes from the courses straight to the terms: no explainer, goal or plan screen", async () => {
    await reachTerms();
    expect(step()).toBe("Step 5 of 6: Terms");
    expect(storedDraft()).toMatchObject({ screen: 7, done: [0, 1, 2, 3] });
    // Back passes over the same screens.
    fireEvent.click(screen.getByTestId("onboarding-back"));
    await screen.findByTestId("onboarding-course-search");
    expect(step()).toBe("Step 4 of 6: Your courses");
  });

  it("Finish is the classic one: the save, then the dashboard, with no step in between", async () => {
    submitOnboardingProfile.mockResolvedValueOnce({ ok: true, courses_linked: 1 });
    await reachTerms();
    await agreeToLegal();
    // The Connect screen is the last one: nothing about a goal, a plan or a first map.
    expect(step()).toBe("Step 6 of 6: Connect your accounts");
    expect(heading().textContent).toBe("Connect your accounts");
    fireEvent.click(await screen.findByText("Finish"));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/dashboard"));
    // The save is the classic flow's, key for key.
    expect(Object.keys(submitOnboardingProfile.mock.calls[0][0]).sort()).toEqual([
      "accepted_privacy_version", "accepted_terms_version", "course_ids", "custom_courses", "first_name",
      "last_name", "majors", "minors", "school_name", "under_18", "user_id", "year",
    ]);
    expect(markOnboarded.mock.invocationCallOrder[0]).toBeLessThan(replace.mock.invocationCallOrder[0]);
    expect(storedDraft()).toBeNull();
    expect(updateSettings).not.toHaveBeenCalled();
  });

  it("a failed save comes back to the Connect screen, as the classic one does", async () => {
    submitOnboardingProfile.mockRejectedValueOnce(new Error("boom"));
    await reachTerms();
    await agreeToLegal();
    fireEvent.click(await screen.findByText("Finish"));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    await waitFor(() => expect(continueBtn().disabled).toBe(false));
    expect(continueBtn().textContent).toBe("Finish");
    expect(replace).not.toHaveBeenCalled();
  });

  it("flags that arrive on a shared screen only change the count", async () => {
    const arrive = lateFlags();
    seedDraft("user_a", AT_COURSES);
    render(<Onboarding />);
    await screen.findByTestId("onboarding-course-search");
    expect(step()).toBe("Step 4 of 7: Your courses");
    await arrive({ guided_onboarding: "on" });
    expect(step()).toBe("Step 4 of 6: Your courses");
    fireEvent.click(continueBtn());
    await screen.findByRole("heading", { level: 1, name: "Terms of Service" });
  });

  it("flags that arrive after the courses leave the visit classic: nothing changes under the student", async () => {
    const arrive = lateFlags();
    seedDraft("user_a", AT_COURSES);
    render(<Onboarding />);
    await screen.findByTestId("onboarding-course-search");
    fireEvent.click(continueBtn());
    await screen.findByRole("heading", { level: 1, name: "Your notes become a map." });
    await arrive({ guided_onboarding: "on" });
    expect(heading().textContent).toBe("Your notes become a map.");
    expect(step()).toBe("Step 5 of 7: Get to know Sapling");
    fireEvent.click(continueBtn());
    await screen.findByRole("heading", { level: 1, name: "More than a map." });
    fireEvent.click(continueBtn());
    await screen.findByRole("heading", { level: 1, name: "Terms of Service" });
    expect(step()).toBe("Step 6 of 7: Terms");
    // Back is the classic one too.
    fireEvent.click(screen.getByTestId("onboarding-back"));
    await screen.findByRole("heading", { level: 1, name: "More than a map." });
  });

  it("a draft resumed past the courses before the flags are in stays classic", async () => {
    const arrive = lateFlags();
    seedDraft("user_a", { ...AT_COURSES, screen: 7, done: [0, 1, 2, 3, 4] });
    render(<Onboarding />);
    await screen.findByRole("heading", { level: 1, name: "Terms of Service" });
    expect(step()).toBe("Step 6 of 7: Terms");
    await arrive({ guided_onboarding: "on" });
    expect(step()).toBe("Step 6 of 7: Terms");
    expect(pills()).toBe(7);
  });

  it("a draft resumed on an explainer screen keeps it, and the classic count", async () => {
    seedDraft("user_a", { ...AT_COURSES, screen: 5, done: [0, 1, 2, 3] });
    render(<Onboarding />);
    await screen.findByRole("heading", { level: 1, name: "Your notes become a map." });
    await act(async () => {});
    expect(heading().textContent).toBe("Your notes become a map.");
    expect(step()).toBe("Step 5 of 7: Get to know Sapling");
  });

  it("off, the flow is the classic one", async () => {
    fetchFlags.mockImplementation(async () => ({}));
    seedDraft("user_a", AT_COURSES);
    render(<Onboarding />);
    await screen.findByTestId("onboarding-course-search");
    await act(async () => {});
    expect(step()).toBe("Step 4 of 7: Your courses");
    expect(pills()).toBe(7);
    fireEvent.click(continueBtn());
    await screen.findByRole("heading", { level: 1, name: "Your notes become a map." });
    expect(step()).toBe("Step 5 of 7: Get to know Sapling");
    fireEvent.click(continueBtn());
    await screen.findByRole("heading", { level: 1, name: "More than a map." });
    expect(continueBtn().textContent).toBe("Read the terms");
  });
});
