import { afterEach, describe, expect, it, vi } from "vitest";

const fetchJSON = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api", () => ({ fetchJSON }));

import { fetchQuizV2HubDelta, markQuizV2HubDeltaSeen } from "./hubDelta";

afterEach(() => fetchJSON.mockReset());

describe("quiz v2 hub-delta client", () => {
  it("reads the delta for the session and user", async () => {
    const delta = { session_id: "qs 1", seen: false };
    fetchJSON.mockResolvedValue(delta);
    await expect(fetchQuizV2HubDelta("user a/b", "qs 1", 300)).resolves.toEqual(delta);
    // The hub's own day: the same offset its daily read sends.
    expect(fetchJSON).toHaveBeenCalledWith(
      "/api/quiz/v2/sessions/qs%201/hub-delta?user_id=user+a%2Fb&tz_offset_min=300",
    );
  });

  it("marks it seen with a POST", async () => {
    fetchJSON.mockResolvedValue({ seen: true });
    await expect(markQuizV2HubDeltaSeen("u1", "qs_1")).resolves.toEqual({ seen: true });
    expect(fetchJSON).toHaveBeenCalledWith("/api/quiz/v2/sessions/qs_1/hub-delta/seen?user_id=u1", {
      method: "POST",
    });
  });

  it("lets a failure reach the caller, which decides to show nothing", async () => {
    fetchJSON.mockRejectedValue(new Error("404"));
    await expect(fetchQuizV2HubDelta("u1", "qs_1")).rejects.toThrow("404");
  });
});
