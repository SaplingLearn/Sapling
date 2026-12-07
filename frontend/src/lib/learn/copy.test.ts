import { describe, expect, it } from "vitest";

import { CLOSE_RETRY_COPY, MAX_TIMER_MS, TEACHING, checkClosedCopy } from "./copy";

describe("the submission 409s that mean the check is gone (#866 A1/A2)", () => {
  it("words the two detail strings the server sends", () => {
    expect(checkClosedCopy(true, 409, "This check was closed while your answer was graded. Select another check to continue."))
      .toBe("That check closed while your answer was being graded, so nothing was recorded.");
    expect(checkClosedCopy(true, 409, "This answer could not be recorded. Select another check to continue."))
      .toBe("Your answer to that check couldn't be recorded.");
  });

  it("says nothing for a turn that was not a submission", () => {
    expect(checkClosedCopy(false, 409, "This answer could not be recorded. Select another check to continue.")).toBeNull();
  });

  it("says nothing for another status, another detail, or no detail", () => {
    expect(checkClosedCopy(true, 422, "This answer could not be recorded. Select another check to continue.")).toBeNull();
    expect(checkClosedCopy(true, 409, "already graded")).toBeNull();
    expect(checkClosedCopy(true, 409, undefined)).toBeNull();
    expect(checkClosedCopy(true, undefined, undefined)).toBeNull();
  });
});

describe("the rest of the copy table", () => {
  it("keys the close retries on what POST /close answers with", () => {
    expect(CLOSE_RETRY_COPY["session close in progress"]).toBe("This session is already closing — try again in a moment.");
    expect(CLOSE_RETRY_COPY["a check is being graded; close again in a moment"])
      .toBe("A check is still being graded — close again in a moment.");
  });

  it("holds setTimeout's ceiling, so a later reset time is never armed early", () => {
    expect(MAX_TIMER_MS).toBe(2 ** 31 - 1);
  });

  it("counts teach, check and feedback as teaching — never probe, plan or close", () => {
    expect([...TEACHING]).toEqual(["teach", "check", "feedback"]);
  });
});
