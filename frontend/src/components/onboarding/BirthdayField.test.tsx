// @vitest-environment jsdom
/**
 * The birthday field: one button that opens a calendar, with Month and Year
 * as dropdowns and the days as a grid. What a date is and how the keys move
 * is birthdayCalendar.test.ts; this is the control around it.
 */
import React, { useState } from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BirthdayField } from "./BirthdayField";
import type { Dob } from "./birthdayCalendar";

const EMPTY: Dob = { m: "", d: "", y: "" };
const onDob = vi.fn<(dob: Dob) => void>();

/** The field as a screen holds it: what is picked comes back as its date. */
function Held({ start = EMPTY, yearHint }: { start?: Dob; yearHint?: string }) {
  const [dob, setDob] = useState(start);
  return (
    <>
      <p id="why">Why we ask.</p>
      <BirthdayField
        dob={dob}
        yearHint={yearHint}
        describedBy="why"
        onDob={next => {
          onDob(next);
          setDob(next);
        }}
      />
    </>
  );
}

const field = () => screen.getByTestId("onboarding-dob");
const calendar = () => screen.queryByTestId("onboarding-dob-calendar");
const dayButton = (d: number) => screen.getByTestId(`onboarding-dob-day-${d}`) as HTMLButtonElement;
/** The month and year on show: what the two dropdowns say. */
const showing = () => ["month", "year"]
  .map(part => screen.getByTestId(`onboarding-dob-${part}`).textContent?.replace("▾", ""))
  .join(" ");
const focusedId = () => document.activeElement?.getAttribute("data-testid");

function choose(part: "month" | "year", value: number) {
  fireEvent.click(screen.getByTestId(`onboarding-dob-${part}`));
  fireEvent.click(screen.getByTestId(`onboarding-dob-${part}-${value}`));
}

/** A key pressed on the day the keys are on. */
function press(key: string, init: KeyboardEventInit = {}) {
  fireEvent.keyDown(document.activeElement as Element, { key, ...init });
}

beforeEach(() => {
  // Only the clock's date: the popover's own timers run as they are.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 10, 7, 12));
  onDob.mockClear();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("the field", () => {
  it("is a button that says what it is, what is chosen and why it is asked", () => {
    render(<Held />);
    expect(field().tagName).toBe("BUTTON");
    expect(field().textContent).toBe("Select your birthday");
    expect(screen.getByRole("button", { name: "Birthday Select your birthday" })).toBe(field());
    expect(field().getAttribute("aria-describedby")).toBe("why");
    expect(field().getAttribute("aria-haspopup")).toBe("dialog");
    expect(field().getAttribute("aria-expanded")).toBe("false");
    expect(calendar()).toBeNull();
  });

  it("writes a chosen date out", () => {
    render(<Held start={{ m: "4", d: "12", y: "2004" }} />);
    expect(field().textContent).toBe("April 12, 2004");
    expect(screen.getByRole("button", { name: "Birthday April 12, 2004" })).toBe(field());
  });

  it("shows a date that arrives from outside, and its going", () => {
    const { rerender } = render(<BirthdayField dob={EMPTY} onDob={onDob} />);
    expect(field().textContent).toBe("Select your birthday");
    // The stored draft arriving.
    rerender(<BirthdayField dob={{ m: "7", d: "9", y: "2001" }} onDob={onDob} />);
    expect(field().textContent).toBe("July 9, 2001");
    fireEvent.click(field());
    expect(showing()).toBe("July 2001");
    expect(dayButton(9).parentElement?.getAttribute("aria-selected")).toBe("true");
    fireEvent.keyDown(document.activeElement as Element, { key: "Escape" });
    // "No, change it": the month and day stay, the year goes.
    rerender(<BirthdayField dob={{ m: "7", d: "9", y: "" }} onDob={onDob} />);
    expect(field().textContent).toBe("Select your birthday");
    expect(onDob).not.toHaveBeenCalled();
  });

  it("treats a stored date that is not a day, or is still to come, as none", () => {
    const { rerender } = render(<BirthdayField dob={{ m: "2", d: "30", y: "2004" }} onDob={onDob} />);
    expect(field().textContent).toBe("Select your birthday");
    rerender(<BirthdayField dob={{ m: "11", d: "8", y: "2026" }} onDob={onDob} />);
    expect(field().textContent).toBe("Select your birthday");
  });
});

describe("the calendar", () => {
  it("opens as a dialog on the month eighteen years back, with nothing chosen", () => {
    render(<Held />);
    fireEvent.click(field());
    expect(screen.getByRole("dialog", { name: "Choose your birthday" })).toBe(calendar());
    expect(field().getAttribute("aria-expanded")).toBe("true");
    expect(showing()).toBe("November 2008");
    const grid = screen.getByRole("grid", { name: "November 2008" });
    expect(within(grid).getAllByRole("columnheader").map(th => [th.textContent, th.getAttribute("abbr")]).at(0)).toEqual(["Su", "Sunday"]);
    // Every day of the month, each a button that reads as a whole date.
    expect(within(grid).getAllByRole("button")).toHaveLength(30);
    expect(dayButton(1).getAttribute("aria-label")).toBe("Saturday, November 1, 2008");
    expect(grid.querySelector('[aria-selected="true"]')).toBeNull();
    // Six weeks whatever the month, so the calendar keeps one height.
    expect(within(grid).getAllByRole("row")).toHaveLength(7);
    // Focus starts on the day the keys start from: eighteen years ago today.
    expect(focusedId()).toBe("onboarding-dob-day-7");
    expect(within(grid).getAllByRole("button").filter(b => b.tabIndex === 0)).toEqual([dayButton(7)]);
  });

  it("opens on the chosen date, with it marked", () => {
    render(<Held start={{ m: "4", d: "12", y: "2004" }} />);
    fireEvent.click(field());
    expect(showing()).toBe("April 2004");
    expect(dayButton(12).parentElement?.getAttribute("aria-selected")).toBe("true");
    expect(dayButton(12).getAttribute("aria-label")).toBe("Monday, April 12, 2004, selected");
    expect(dayButton(12).className).toContain("bg-brand-forest");
    expect(dayButton(13).parentElement?.getAttribute("aria-selected")).toBe("false");
    expect(focusedId()).toBe("onboarding-dob-day-12");
  });

  it("picks by year, month and day, then closes and hands focus back to the field", async () => {
    render(<Held />);
    fireEvent.click(field());
    choose("year", 2004);
    expect(showing()).toBe("November 2004");
    // The list is gone and its own button has focus, not the page.
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(focusedId()).toBe("onboarding-dob-year");
    choose("month", 4);
    expect(showing()).toBe("April 2004");
    expect(focusedId()).toBe("onboarding-dob-month");
    expect(onDob).not.toHaveBeenCalled();
    fireEvent.click(dayButton(12));
    expect(onDob).toHaveBeenCalledExactlyOnceWith({ m: "4", d: "12", y: "2004" });
    expect(calendar()).toBeNull();
    expect(field().textContent).toBe("April 12, 2004");
    await waitFor(() => expect(document.activeElement).toBe(field()));
  });

  it("lists the months by name and a hundred years, newest first", () => {
    render(<Held />);
    fireEvent.click(field());
    fireEvent.click(screen.getByTestId("onboarding-dob-month"));
    const months = within(screen.getByRole("listbox")).getAllByRole("option");
    expect(months.map(o => o.getAttribute("data-testid"))).toEqual(Array.from({ length: 12 }, (_, i) => `onboarding-dob-month-${i + 1}`));
    expect([months[0].textContent, months[11].textContent]).toEqual(["January", "December"]);
    fireEvent.keyDown(screen.getByRole("listbox"), { key: "Escape" });
    fireEvent.click(screen.getByTestId("onboarding-dob-year"));
    const years = within(screen.getByRole("listbox")).getAllByRole("option");
    expect(years).toHaveLength(101);
    expect([years[0].getAttribute("data-testid"), years.at(-1)?.getAttribute("data-testid")]).toEqual(["onboarding-dob-year-2026", "onboarding-dob-year-1926"]);
  });

  it("steps a month at a time with the arrows", () => {
    render(<Held start={{ m: "1", d: "31", y: "2004" }} />);
    fireEvent.click(field());
    fireEvent.click(screen.getByRole("button", { name: "Next month" }));
    expect(showing()).toBe("February 2004");
    expect(screen.getByRole("grid", { name: "February 2004" })).toBeTruthy();
    // The chosen day is January's: February shows none.
    expect(document.querySelector('[aria-selected="true"]')).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Previous month" }));
    fireEvent.click(screen.getByRole("button", { name: "Previous month" }));
    expect(showing()).toBe("December 2003");
  });

  it("offers no day after today", () => {
    render(<Held />);
    fireEvent.click(field());
    choose("year", 2026);
    expect(showing()).toBe("November 2026");
    expect(dayButton(7).disabled).toBe(false);
    expect(dayButton(7).getAttribute("aria-current")).toBe("date");
    expect(dayButton(6).getAttribute("aria-current")).toBeNull();
    expect(dayButton(8).disabled).toBe(true);
    expect(dayButton(30).disabled).toBe(true);
    fireEvent.click(dayButton(8));
    expect(onDob).not.toHaveBeenCalled();
    expect((screen.getByRole("button", { name: "Next month" }) as HTMLButtonElement).disabled).toBe(true);
    // December of this year can't be gone to, by the list or the keys.
    fireEvent.click(screen.getByTestId("onboarding-dob-month"));
    expect(screen.getByTestId("onboarding-dob-month-12").getAttribute("aria-disabled")).toBe("true");
    expect(screen.getByTestId("onboarding-dob-month-11").getAttribute("aria-disabled")).toBe("false");
    fireEvent.click(screen.getByTestId("onboarding-dob-month-12"));
    expect(showing()).toBe("November 2026");
  });

  it("brings a later month back to today when this year is chosen", () => {
    render(<Held start={{ m: "12", d: "25", y: "2004" }} />);
    fireEvent.click(field());
    choose("year", 2026);
    expect(showing()).toBe("November 2026");
    expect(dayButton(7).tabIndex).toBe(0);
  });

  it("stops at the first year", () => {
    render(<Held start={{ m: "1", d: "15", y: "1926" }} />);
    fireEvent.click(field());
    expect((screen.getByRole("button", { name: "Previous month" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Next month" }) as HTMLButtonElement).disabled).toBe(false);
  });
});

describe("the calendar's keys", () => {
  it("move by day, week and month, and focus follows", () => {
    render(<Held start={{ m: "4", d: "12", y: "2004" }} />);
    fireEvent.click(field());
    press("ArrowRight");
    expect(focusedId()).toBe("onboarding-dob-day-13");
    press("ArrowDown");
    expect(focusedId()).toBe("onboarding-dob-day-20");
    press("ArrowLeft");
    expect(focusedId()).toBe("onboarding-dob-day-19");
    press("ArrowUp");
    expect(focusedId()).toBe("onboarding-dob-day-12");
    press("Home");
    expect(focusedId()).toBe("onboarding-dob-day-11");
    press("End");
    expect(focusedId()).toBe("onboarding-dob-day-17");
    press("PageDown");
    expect([showing(), focusedId()]).toEqual(["May 2004", "onboarding-dob-day-17"]);
    press("PageUp", { shiftKey: true });
    expect([showing(), focusedId()]).toEqual(["May 2003", "onboarding-dob-day-17"]);
    // Off the top of the month into the one before.
    press("ArrowUp"); press("ArrowUp"); press("ArrowUp");
    expect([showing(), focusedId()]).toEqual(["April 2003", "onboarding-dob-day-26"]);
    // Still one stop in the tab order, and nothing picked by moving.
    expect(within(screen.getByRole("grid")).getAllByRole("button").filter(b => b.tabIndex === 0)).toEqual([dayButton(26)]);
    expect(onDob).not.toHaveBeenCalled();
    // Enter and Space are the button's own click.
    fireEvent.click(document.activeElement as Element);
    expect(onDob).toHaveBeenCalledExactlyOnceWith({ m: "4", d: "26", y: "2003" });
  });

  it("never reach a day after today", () => {
    render(<Held start={{ m: "11", d: "6", y: "2026" }} />);
    fireEvent.click(field());
    press("ArrowRight");
    expect(focusedId()).toBe("onboarding-dob-day-7");
    press("ArrowRight"); press("ArrowDown"); press("End"); press("PageDown");
    expect([showing(), focusedId()]).toEqual(["November 2026", "onboarding-dob-day-7"]);
  });

  it("leave other keys, and keys with a modifier, alone", () => {
    render(<Held start={{ m: "4", d: "12", y: "2004" }} />);
    fireEvent.click(field());
    press("ArrowRight", { ctrlKey: true });
    press("a");
    expect(focusedId()).toBe("onboarding-dob-day-12");
  });

  it("Escape closes an open list first, then the calendar, and focus goes back to the field", async () => {
    render(<Held start={{ m: "4", d: "12", y: "2004" }} />);
    fireEvent.click(field());
    fireEvent.click(screen.getByTestId("onboarding-dob-month"));
    expect(screen.getByRole("listbox")).toBeTruthy();
    fireEvent.keyDown(screen.getByRole("listbox"), { key: "Escape" });
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(calendar()).not.toBeNull();
    expect(focusedId()).toBe("onboarding-dob-month");
    fireEvent.keyDown(document.activeElement as Element, { key: "Escape" });
    expect(calendar()).toBeNull();
    expect(onDob).not.toHaveBeenCalled();
    await waitFor(() => expect(document.activeElement).toBe(field()));
  });
});

describe('after "No, change it"', () => {
  it("is empty, and reopens on the month and year that were picked with nothing chosen", () => {
    render(<Held start={{ m: "1", d: "1", y: "" }} yearHint="2016" />);
    expect(field().textContent).toBe("Select your birthday");
    fireEvent.click(field());
    expect(showing()).toBe("January 2016");
    expect(document.querySelector('[aria-selected="true"]')).toBeNull();
    // The keys start on the day that was picked; the year is one list away.
    expect(focusedId()).toBe("onboarding-dob-day-1");
    choose("year", 2006);
    fireEvent.click(dayButton(1));
    expect(onDob).toHaveBeenCalledExactlyOnceWith({ m: "1", d: "1", y: "2006" });
    expect(field().textContent).toBe("January 1, 2006");
  });

  it("opens on the usual year when it has none to go on", () => {
    render(<Held start={{ m: "1", d: "1", y: "" }} />);
    fireEvent.click(field());
    expect(showing()).toBe("January 2008");
  });
});

describe("the frame's zoom", () => {
  it("is put on the calendar, which is drawn outside the frame", () => {
    render(<Held />);
    fireEvent.click(field());
    // jsdom's window is 1024 x 768: uiScale's 0.711.
    expect(calendar()?.style.zoom).toBe(String(1024 / 1440));
    expect(document.querySelector(".ob-root")).toBeNull();
  });
});
