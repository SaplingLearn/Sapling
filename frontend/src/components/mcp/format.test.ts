import { describe, expect, it } from "vitest";
import { activityText, ago, connectionSummary, initials, weekSummary } from "./format";

const NOW = Date.parse("2026-12-12T18:00:00Z");

describe("Claude connection wording", () => {
  it("says how long ago, then the date", () => {
    expect(ago("2026-12-12T17:59:40Z", NOW)).toBe("just now");
    expect(ago("2026-12-12T17:56:00Z", NOW)).toBe("4 min ago");
    expect(ago("2026-12-12T17:00:00Z", NOW)).toBe("1 hr ago");
    expect(ago("2026-12-11T12:00:00Z", NOW)).toBe("Yesterday");
    expect(ago("2026-12-10T12:00:00Z", NOW)).toBe("Dec 10");
    expect(ago(null, NOW)).toBe("");
  });

  it("summarises the connection in one line", () => {
    expect(connectionSummary("2026-12-12T10:00:00Z", "2026-12-12T17:56:00Z", null, NOW)).toBe(
      "Since Dec 12 · Last used 4 min ago · All courses",
    );
    expect(connectionSummary("2026-12-12T10:00:00Z", null, 2, NOW)).toBe("Since Dec 12 · Not used yet · 2 courses");
  });

  it("counts the week and leaves out kinds with none", () => {
    expect(weekSummary({ notes: 3, files: 1, deadlines: 1, bug_reports: 1 })).toBe(
      "This week: 3 notes, 1 file, 1 deadline, 1 bug report",
    );
    expect(weekSummary({ notes: 1, files: 0, deadlines: 0, bug_reports: 2 })).toBe("This week: 1 note, 2 bug reports");
    expect(weekSummary({ notes: 0, files: 0, deadlines: 0, bug_reports: 0 })).toBe("This week: nothing yet");
  });

  it("words each kind of activity", () => {
    const at = { course_code: "CS 330", created_at: "2026-12-12T17:56:00Z", href: null };
    expect(activityText({ kind: "note", title: "Dynamic programming recap", ...at })).toBe("Saved Dynamic programming recap");
    expect(activityText({ kind: "file", title: "Lecture 14 slides.pdf", ...at })).toBe("Uploaded Lecture 14 slides.pdf");
    expect(activityText({ kind: "deadline", title: "Problem set 6", ...at })).toBe("Added Problem set 6");
    expect(activityText({ kind: "bug_report", title: "quiz will not start", ...at })).toBe("Reported: quiz will not start");
  });

  it("makes two-letter initials", () => {
    expect(initials("Andres Lopez")).toBe("AL");
    expect(initials("Andres F Lopez")).toBe("AL");
    expect(initials("cher")).toBe("CH");
    expect(initials("")).toBe("");
  });
});
