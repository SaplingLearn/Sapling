// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

vi.mock("../Icon", () => ({ Icon: () => null }));

import { LearnNextCard, recommendationHref } from "./LearnNextCard";

const NAMED = { concept_name: "Graphs & Trees", reason: "builds on Recursion", node_id: "n7", course_id: "c1" };
const TOPIC_LINK = "/learn?topic=Graphs%20%26%20Trees&mode=socratic";

afterEach(cleanup);

describe("Learn next (#866 K05)", () => {
  it("starts the session on the recommended concept in its course", () => {
    const navigate = vi.fn();
    render(<LearnNextCard recommendations={[NAMED]} navigate={navigate} />);
    fireEvent.click(screen.getByText("Graphs & Trees"));
    const params = new URLSearchParams(navigate.mock.calls[0][0].split("?")[1]);
    expect(params.get("concept")).toBe("n7");
    expect(params.get("course")).toBe("c1");
    expect(params.get("topic")).toBe("Graphs & Trees");
    expect(params.get("mode")).toBe("socratic");
  });

  it("a recommendation that names no concept (an older server) opens the Tutor on its topic", () => {
    const navigate = vi.fn();
    render(<LearnNextCard recommendations={[{ concept_name: "Graphs & Trees" }]} navigate={navigate} />);
    fireEvent.click(screen.getByText("Graphs & Trees"));
    expect(navigate).toHaveBeenCalledWith(TOPIC_LINK);
  });

  it("recommendationHref needs both the node and its course to name the concept", () => {
    expect(recommendationHref({ ...NAMED, course_id: null })).toBe(TOPIC_LINK);
    expect(recommendationHref({ ...NAMED, node_id: undefined })).toBe(TOPIC_LINK);
  });
});
