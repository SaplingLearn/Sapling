// @vitest-environment jsdom
/**
 * The shared seed components (docs/design/seed-unification.md §6): the source
 * card and picker (a keyboard radiogroup), the stage list and its live
 * region, the result panel's success and failure, and the env banner's tones.
 */
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { SeedSource } from "@/lib/types";
import { SeedSourceCard } from "./SeedSourceCard";
import { SeedSourcePicker } from "./SeedSourcePicker";
import { SeedProgress } from "./SeedProgress";
import { SeedResultPanel } from "./SeedResultPanel";
import { EnvBanner, envTone } from "./EnvBanner";
import { LocalSeedHold } from "./LocalSeedHold";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const BIO: SeedSource = {
  key: "biology", kind: "major", label: "Biology",
  blurb: "Four life-science courses mid-semester.",
  courses: [{ code: "CAS BI 107", name: "Biology 1" }, { code: "CAS CH 101", name: "General Chemistry" }],
  contents: { concepts: 64, flashcards: 80, upcoming: 3 },
  local_only: false,
};
const CS: SeedSource = { ...BIO, key: "cs", label: "Computer Science", blurb: "Four CS courses.", contents: {} };
const DEMO: SeedSource = { ...BIO, key: "local_demo", kind: "demo", label: "Sapling demo", local_only: true };

describe("SeedSourceCard", () => {
  it("shows the label, blurb, what it adds and the courses", () => {
    render(<SeedSourceCard source={BIO} testid="card" />);
    const card = screen.getByTestId("card");
    expect(card).toHaveTextContent("Biology");
    expect(card).toHaveTextContent("Four life-science courses mid-semester.");
    expect(screen.getByTestId("card-contents").querySelectorAll("li")).toHaveLength(4);
    expect(screen.getByTestId("card-contents")).toHaveTextContent("64 concepts");
    expect(screen.getByTestId("card-contents")).toHaveTextContent("3 due in the next 2 weeks");
    expect(screen.getByTestId("card-courses")).toHaveTextContent("CAS BI 107 · Biology 1");
    expect(card.getAttribute("role")).toBeNull();
  });

  it("marks the local demo and keeps course names for screen readers in compact mode", () => {
    render(<SeedSourceCard source={DEMO} compact testid="card" coursesTestid="codes" />);
    expect(screen.getByTestId("card")).toHaveTextContent("Demo");
    expect(screen.getByTestId("card")).toHaveTextContent("Local only");
    expect(screen.getByTestId("codes").querySelectorAll("li")[0]).toHaveTextContent("CAS BI 107 · Biology 1");
  });
});

describe("SeedSourcePicker", () => {
  function Harness({ onChange = () => {} }: { onChange?: (k: string) => void }) {
    const [v, setV] = React.useState("cs");
    return <SeedSourcePicker sources={[CS, BIO, DEMO]} value={v} onChange={(k) => { setV(k); onChange(k); }} label="Sample data" testid="pick" />;
  }

  it("is a radiogroup with one tab stop, on the checked card", () => {
    render(<Harness />);
    const group = screen.getByRole("radiogroup", { name: "Sample data" });
    const radios = within(group).getAllByRole("radio");
    expect(radios).toHaveLength(3);
    expect(radios.map((r) => r.getAttribute("aria-checked"))).toEqual(["true", "false", "false"]);
    expect(radios.map((r) => r.tabIndex)).toEqual([0, -1, -1]);
    expect(radios[1]).toHaveAccessibleName("Biology");
  });

  it("moves and chooses with the arrow keys, wrapping, and Home/End", () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    const card = (k: string) => screen.getByTestId(`pick-${k}`);
    card("cs").focus();
    fireEvent.keyDown(card("cs"), { key: "ArrowDown" });
    expect(onChange).toHaveBeenLastCalledWith("biology");
    expect(document.activeElement).toBe(card("biology"));
    expect(card("biology")).toHaveAttribute("aria-checked", "true");
    fireEvent.keyDown(card("biology"), { key: "End" });
    expect(onChange).toHaveBeenLastCalledWith("local_demo");
    fireEvent.keyDown(card("local_demo"), { key: "ArrowRight" });
    expect(onChange).toHaveBeenLastCalledWith("cs");
    fireEvent.keyDown(card("cs"), { key: "ArrowUp" });
    expect(onChange).toHaveBeenLastCalledWith("local_demo");
    fireEvent.click(card("biology"));
    expect(onChange).toHaveBeenLastCalledWith("biology");
  });

  it("chooses nothing while disabled", () => {
    const onChange = vi.fn();
    render(<SeedSourcePicker sources={[CS, BIO]} value="cs" onChange={onChange} label="x" disabled testid="pick" />);
    fireEvent.click(screen.getByTestId("pick-biology"));
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe("SeedProgress", () => {
  it("has its live region from the first render and says 'waiting' before a run", () => {
    render(<SeedProgress state="waiting" testid="p" />);
    expect(screen.getByRole("status")).toHaveTextContent("Waiting to start");
    expect(screen.getByTestId("p-steps")).toHaveAttribute("aria-busy", "true");
    // The live region is not inside the busy list: its announcements are not held back.
    expect(screen.getByRole("status").closest('[aria-busy="true"]')).toBeNull();
    expect(screen.queryByTestId("p-elapsed")).toBeNull();
    expect([...screen.getByTestId("p").querySelectorAll("li")].every((li) => li.dataset.status === "todo")).toBe(true);
  });

  it("names the step, marks done / in progress / to do, and changes its text per stage", () => {
    const { rerender } = render(<SeedProgress state="running" stage="courses" testid="p" />);
    const status = screen.getByRole("status");
    expect(status).toHaveTextContent("Step 3 of 6: Enrolling in courses");
    const lis = [...screen.getByTestId("p").querySelectorAll("li")];
    expect(lis.map((l) => l.dataset.status)).toEqual(["done", "done", "current", "todo", "todo", "todo"]);
    expect(lis[2]).toHaveAttribute("aria-current", "step");
    expect(lis[2]).toHaveTextContent("In progress");
    rerender(<SeedProgress state="running" stage="study" testid="p" />);
    // The same element: the region was there before its content changed.
    expect(screen.getByRole("status")).toBe(status);
    expect(status).toHaveTextContent("Step 5 of 6");
  });

  it("leaves a skipped wipe out of the count", () => {
    render(<SeedProgress state="running" stage="courses" skipWipe testid="p" />);
    expect(screen.getByRole("status")).toHaveTextContent("Step 2 of 5: Enrolling in courses");
    expect(screen.getByTestId("p").querySelector('[data-stage="wipe"]')).toBeNull();
  });

  it("counts elapsed time from started_at", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-14T10:00:12Z"));
    render(<SeedProgress state="running" stage="prepare" startedAt="2026-12-14T10:00:00Z" testid="p" />);
    expect(screen.getByTestId("p-elapsed")).toHaveTextContent("0:12 elapsed");
    act(() => { vi.advanceTimersByTime(3000); });
    expect(screen.getByTestId("p-elapsed")).toHaveTextContent("0:15 elapsed");
  });

  it("says a run's steps are estimated when they are", () => {
    render(<SeedProgress state="running" stage="wipe" estimated testid="p" />);
    expect(screen.getByTestId("p")).toHaveTextContent(/estimated/);
  });

  it("is done, not busy, once finished; and says where a failed run stopped", () => {
    const { rerender } = render(<SeedProgress state="done" stage="study" testid="p" />);
    expect(screen.getByTestId("p-steps")).toHaveAttribute("aria-busy", "false");
    expect(screen.getByRole("status")).toHaveTextContent("All steps done");
    rerender(<SeedProgress state="failed" stage="coursework" testid="p" />);
    expect(screen.getByRole("status")).toHaveTextContent("Stopped at step 4 of 6: Writing materials and coursework");
  });
});

describe("SeedResultPanel", () => {
  it("lists what a run added by area and what it replaced in one line, with actions", () => {
    render(
      <SeedResultPanel
        tone="success"
        heading="Biology is on Ada's account"
        sections={[
          { label: "Added", counts: { enrollments: 4, documents: 8, notes: 16, xp_events: 30 }, testid: "added" },
          { label: "Replaced", counts: { enrollments: 2, notes: 1 }, testid: "replaced" },
        ]}
        actions={<button type="button">Done</button>}
        testid="r"
      />,
    );
    expect(screen.getByTestId("added-total")).toHaveTextContent("Added 28 items");
    const added = screen.getByTestId("added");
    expect(added.querySelector('[data-area="materials"]')).toHaveTextContent("8 documents, 16 notes");
    expect(added.querySelector('[data-area="other"]')).toHaveTextContent("30 XP entries");
    expect(screen.getByTestId("replaced")).toHaveTextContent("Replaced 3 items: 2 courses, 1 note");
    expect(screen.getByRole("button", { name: "Done" })).toBeTruthy();
  });

  it("takes focus when asked to", () => {
    render(<SeedResultPanel tone="success" heading="Done" sections={[]} autoFocus testid="r" />);
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Done" }));
  });

  it("says a failure in a sentence and keeps the raw error behind Show details, with Copy", async () => {
    const writeText = vi.fn(async () => {});
    Object.assign(navigator, { clipboard: { writeText } });
    render(
      <SeedResultPanel
        tone="error"
        heading="Seeding didn't finish"
        message="Something went wrong on our end."
        detail={'psycopg.errors.ForeignKeyViolation: insert on "assignments"'}
        meta="Attempt 2 · next retry in 28 s"
        testid="e"
        messageTestid="msg"
      />,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("Attempt 2 · next retry in 28 s");
    expect(screen.getByTestId("msg")).toHaveTextContent("Something went wrong on our end.");
    expect(screen.queryByTestId("e-details")).toBeNull();
    const toggle = screen.getByTestId("e-details-toggle");
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByTestId("e-details")).toHaveTextContent("ForeignKeyViolation");
    await act(async () => { fireEvent.click(screen.getByTestId("e-copy")); });
    expect(writeText).toHaveBeenCalledWith('psycopg.errors.ForeignKeyViolation: insert on "assignments"');
    expect(screen.getByTestId("e-copy")).toHaveTextContent("Copied");
  });

  it("offers no details when there are none beyond the message", () => {
    render(<SeedResultPanel tone="error" heading="x" message="Same." detail="Same." testid="e" />);
    expect(screen.queryByTestId("e-details-toggle")).toBeNull();
  });
});

describe("EnvBanner", () => {
  it("gives production, staging and local three tones", () => {
    expect(envTone("production")).toBe("production");
    expect(envTone("PROD")).toBe("production");
    expect(envTone("staging")).toBe("staging");
    expect(envTone("local")).toBe("local");
    expect(envTone("")).toBe("local");
    render(
      <>
        <EnvBanner env="production" testid="p" badgeTestid="pb" />
        <EnvBanner env="staging" testid="s" />
      </>,
    );
    expect(screen.getByTestId("p")).toHaveAttribute("data-tone", "production");
    expect(screen.getByTestId("pb")).toHaveTextContent("PRODUCTION");
    expect(screen.getByTestId("p")).toHaveTextContent(/production database/);
    expect(screen.getByTestId("s")).toHaveAttribute("data-tone", "staging");
    expect(screen.getByTestId("s")).toHaveTextContent("Actions here write to the staging database.");
  });
});

describe("LocalSeedHold focus", () => {
  const base = {
    status: null, source: null, accountName: "Ada", retrying: false, retryNote: null,
    onRetry: () => {}, onContinue: () => {}, onDashboard: () => {},
  };
  const failure = { error: "Boom.", detail: null, attempt: 1, retryAt: null };

  it("moves focus to the retry banner when Retry now replaces the failure", () => {
    const { rerender } = render(<LocalSeedHold {...base} phase="failed" failure={failure} />);
    screen.getByTestId("setup-retry").focus();
    rerender(<LocalSeedHold {...base} phase="seeding" failure={failure} />);
    expect(document.activeElement).toBe(screen.getByTestId("setup-retrying-frame"));
  });

  it("focuses the ready result when a failed run recovers between polls", () => {
    const { rerender } = render(<LocalSeedHold {...base} phase="failed" failure={failure} />);
    rerender(<LocalSeedHold {...base} phase="ready" failure={failure} autoContinue={false} />);
    expect(document.activeElement?.textContent).toBe("Added to your account");
  });
});
