// @vitest-environment jsdom
import { describe, it, expect, afterEach } from "vitest";
import { render, cleanup } from "@testing-library/react";
import { BadgeArt } from "./BadgeArt";
import { BADGE_ART } from "@/lib/achievements/catalog";

afterEach(cleanup);

describe("BadgeArt", () => {
  it("draws the badge's art by its track", () => {
    const { container } = render(<BadgeArt art="streak" rarity="rare" locked={false} />);
    expect(container.querySelector("image")?.getAttribute("href")).toBe("/achievements/badges/streak.svg");
  });

  it("prefers the drawing over an uploaded icon", () => {
    const { container } = render(<BadgeArt art="quiz" rarity="rare" locked={false} iconUrl="https://cdn/x.png" />);
    expect(container.querySelector("image")?.getAttribute("href")).toBe("/achievements/badges/quiz.svg");
  });

  it("uses an uploaded icon when the badge has no drawing", () => {
    const { container } = render(<BadgeArt art="made-up" rarity="rare" locked={false} iconUrl="https://cdn/x.png" emoji="🔥" />);
    expect(container.querySelector("image")?.getAttribute("href")).toBe("https://cdn/x.png");
  });

  it("falls back to the emoji, then a star", () => {
    expect(render(<BadgeArt art="made-up" rarity="common" locked={false} emoji="🌱" />).container.textContent).toContain("🌱");
    cleanup();
    expect(render(<BadgeArt rarity="common" locked={false} />).container.textContent).toContain("★");
  });

  it("greys the disc and fades the art when locked", () => {
    const { container } = render(<BadgeArt art="streak" rarity="legendary" locked />);
    expect(container.innerHTML).toContain("#eceae4");
    expect(container.querySelector("image")?.getAttribute("style")).toContain("grayscale");
  });

  it("has a drawing for every badge track in the catalog", () => {
    for (const track of BADGE_ART) {
      const { container } = render(<BadgeArt art={track} rarity="common" locked={false} />);
      expect(container.querySelector("image")?.getAttribute("href"), track).toBe(`/achievements/badges/${track}.svg`);
      cleanup();
    }
  });
});
