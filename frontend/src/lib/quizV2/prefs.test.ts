import { afterEach, describe, expect, it, vi } from "vitest";

const fetchJSON = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api", () => ({ fetchJSON }));

import { fetchQuizV2Prefs, saveQuizV2Prefs } from "./prefs";

afterEach(() => fetchJSON.mockReset());

describe("quiz v2 prefs client", () => {
  it("reads the prefs for the user", async () => {
    fetchJSON.mockResolvedValue({ skip_anytime: true });
    await expect(fetchQuizV2Prefs("user a/b")).resolves.toEqual({ skip_anytime: true });
    expect(fetchJSON).toHaveBeenCalledWith("/api/quiz/v2/prefs?user_id=user+a%2Fb");
  });

  it("saves with PATCH and a JSON body carrying only skip_anytime", async () => {
    fetchJSON.mockResolvedValue({ skip_anytime: false });
    await expect(saveQuizV2Prefs("u1", { skip_anytime: false })).resolves.toEqual({ skip_anytime: false });
    expect(fetchJSON).toHaveBeenCalledWith("/api/quiz/v2/prefs?user_id=u1", {
      method: "PATCH",
      body: JSON.stringify({ skip_anytime: false }),
    });
  });

  it("lets a failed save reach the caller", async () => {
    fetchJSON.mockRejectedValue(new Error("boom"));
    await expect(saveQuizV2Prefs("u1", { skip_anytime: true })).rejects.toThrow("boom");
  });
});
