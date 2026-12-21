import { describe, expect, it } from "vitest";
import { NO_LISTED_SCHOOL_NOTE, visibilityHelp, visibilityOptions } from "./visibility";

describe("profile visibility", () => {
  it("offers 'school' only when the student's school is listed (or unknown)", () => {
    expect(visibilityOptions(false, "public")).toEqual(["public", "school", "private"]);
    expect(visibilityOptions(undefined, "public")).toEqual(["public", "school", "private"]);
    expect(visibilityOptions(true, "public")).toEqual(["public", "private"]);
    // A setting already on it keeps it on show.
    expect(visibilityOptions(true, "school")).toEqual(["public", "school", "private"]);
  });

  it("says why 'school' is missing", () => {
    expect(visibilityHelp("public")).not.toContain(NO_LISTED_SCHOOL_NOTE);
    expect(visibilityHelp("public", true)).toContain(NO_LISTED_SCHOOL_NOTE);
  });
});
