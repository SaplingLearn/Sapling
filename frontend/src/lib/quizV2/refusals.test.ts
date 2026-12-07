/**
 * What a student is told when the server says no (Phase 3b step 0b).
 *
 * Six of §7's thirteen codes are refusals, not failures, and every one of
 * them used to reach the student as "That didn't send. Try Check again."
 * These pin the two things that makes wrong: the network was fine, and
 * retrying cannot work. A student who presses Check twice and gets the
 * same non-answer stops believing the screen.
 */
import { describe, expect, it } from "vitest";

import { ApiError } from "@/lib/apiError";

import { codeOf, messageOf, refusalFor } from "./refusals";

/** A refusal as the envelope (§7) actually arrives. */
const refused = (code: string, message?: string, status = 409) =>
  new ApiError(message ?? "", status, {
    code,
    body: { error: { code, message, retryable: false } },
  });

it("says what the server said, not what the network did", () => {
  // The words live in services/quiz_v2/errors.py, together, written for a
  // student. Reading them means one place to change a phrase.
  const r = refusalFor(
    refused("QUIZ_V2_SKIP_LOCKED", "Try the hints first — skip opens once you've used all three."),
  );
  expect(r.text).toBe("Try the hints first — skip opens once you've used all three.");
  expect(r.fatal).toBe(false);
});

it("has its own words for a server too old to send any", () => {
  // The fallback is the same sentence, so the student never sees a
  // difference between a current server and an older one.
  const r = refusalFor(refused("QUIZ_V2_WAGER_REQUIRED"));
  expect(r.text).toBe("Say how sure you are before you check.");
});

it("covers every refusal the quiz can hit mid-question", () => {
  // The six that are NOT failures. Each must say what the student ran
  // into, and none may fall back to the network line.
  const codes = [
    "QUIZ_V2_WAGER_REQUIRED",
    "QUIZ_V2_SKIP_LOCKED",
    // Pressing Hint on a question with none left. It was answered with
    // ITEM_NOT_FOUND, which is fatal: the session vanished behind the
    // error screen.
    "QUIZ_V2_HINT_NOT_AVAILABLE",
    "QUIZ_V2_ALREADY_ANSWERED",
    "QUIZ_V2_ATTEMPT_NOT_ALLOWED",
    "QUIZ_V2_ANSWER_SHAPE_INVALID",
    "QUIZ_V2_DIALOGUE_TURNS_EXHAUSTED",
  ];
  for (const code of codes) {
    const r = refusalFor(refused(code));
    expect(r.text, code).not.toContain("didn't send");
    expect(r.text.length, code).toBeGreaterThan(10);
    expect(r.fatal, code).toBe(false);
  }
});

it("never alarms about a rule", () => {
  // None of these is a failure, and alarm styling on "say how sure you
  // are" teaches a student that the quiz breaks when they use it.
  for (const code of ["QUIZ_V2_WAGER_REQUIRED", "QUIZ_V2_SKIP_LOCKED"]) {
    expect(["info", "warn"]).toContain(refusalFor(refused(code)).tone);
  }
});

describe("the ones that end the question", () => {
  it("are marked fatal, so the screen changes instead of floating a message", () => {
    // A toast over a question the student cannot answer leaves them
    // reading about a thing that is no longer there.
    for (const code of [
      "QUIZ_V2_ITEM_NOT_FOUND",
      "QUIZ_V2_SESSION_NOT_FOUND",
      "QUIZ_V2_SESSION_CLOSED",
      "QUIZ_V2_NOT_AUTHORIZED",
    ]) {
      expect(refusalFor(refused(code)).fatal, code).toBe(true);
    }
  });
});

it("keeps the network case distinct, because there 'try again' is true", () => {
  // Nothing reached the server, nothing was recorded, and the answer is
  // still in the box. Saying this about a refusal would be advice that
  // cannot work.
  expect(refusalFor(new TypeError("Failed to fetch")).text).toBe(
    "That didn't send. Try Check again.",
  );
  expect(refusalFor(undefined).text).toBe("That didn't send. Try Check again.");
});

it("prefers an unknown code's message over the network line", () => {
  // The server answered, so whatever it said is closer to the truth.
  const r = refusalFor(refused("QUIZ_V2_SOMETHING_NEW", "A thing this build has never heard of."));
  expect(r.text).toBe("A thing this build has never heard of.");
  expect(r.fatal).toBe(false);
});

it("reads the code and the message off the envelope", () => {
  const err = refused("QUIZ_V2_WAGER_REQUIRED", "Say how sure you are before you check.");
  expect(codeOf(err)).toBe("QUIZ_V2_WAGER_REQUIRED");
  expect(messageOf(err)).toBe("Say how sure you are before you check.");
  expect(codeOf(new Error("plain"))).toBeNull();
  expect(messageOf(new Error("plain"))).toBeNull();
});

it("ignores an empty message rather than showing a blank toast", () => {
  const err = new ApiError("", 409, {
    code: "QUIZ_V2_SKIP_LOCKED",
    body: { error: { code: "QUIZ_V2_SKIP_LOCKED", message: "   " } },
  });
  expect(messageOf(err)).toBeNull();
  expect(refusalFor(err).text).toContain("skip opens");
});

it("marks only the network case as retryable, which is what Check reads", () => {
  // Check says "that didn't send" beside itself only when nothing
  // reached the server. A refusal shown there would be telling the
  // student to retry something that cannot work.
  expect(refusalFor(new TypeError("Failed to fetch")).network).toBe(true);
  expect(refusalFor(refused("QUIZ_V2_SKIP_LOCKED")).network).toBe(false);
  expect(refusalFor(refused("QUIZ_V2_ITEM_NOT_FOUND")).network).toBe(false);
});

