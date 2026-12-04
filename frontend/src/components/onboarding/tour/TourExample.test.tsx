// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { TourExample } from "./TourExample";

const reducedMotion = vi.hoisted(() => ({ value: false }));
vi.mock("@/lib/usePrefersReducedMotion", () => ({ usePrefersReducedMotion: () => reducedMotion.value }));

const asset = {
  src: "/tour/example.webp",
  poster: "/tour/example-poster.webp",
  width: 528,
  height: 476,
  description: "Example document showing its summary and concepts",
};

afterEach(() => {
  cleanup();
  reducedMotion.value = false;
});

it("plays the animated example without requiring interaction", () => {
  render(<TourExample example={{ ...asset, kind: "animation" }} />);
  expect(screen.getByRole("img", { name: asset.description }).getAttribute("src")).toBe(asset.src);
  expect(screen.queryByRole("button")).toBeNull();
});

it.each(["animation", "video"] as const)("shows the still poster for a %s with reduced motion", kind => {
  reducedMotion.value = true;
  render(<TourExample example={{ ...asset, kind }} />);
  expect(screen.getByRole("img", { name: asset.description }).getAttribute("src")).toBe(asset.poster);
});

it("autoplays silent inline video and attaches supplied captions", () => {
  const src = "/tour/example.mp4";
  render(<TourExample example={{ ...asset, src, kind: "video",
    captions: { src: "/tour/example.en.vtt", language: "en", label: "English" },
  }} />);
  const video = screen.getByLabelText(asset.description) as HTMLVideoElement;
  expect(video.autoplay).toBe(true);
  expect(video.muted).toBe(true);
  expect(video.loop).toBe(true);
  expect(video.playsInline).toBe(true);
  expect(video.getAttribute("src")).toBe(src);
  expect(video.querySelector("track")?.getAttribute("src")).toBe("/tour/example.en.vtt");
});
