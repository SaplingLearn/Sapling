// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";

import { progressFor } from "@/lib/upload/stages";

import { UploadStageBar } from "./UploadStageBar";

const bar = () => screen.getByRole("progressbar");
const now = () => Number(bar().getAttribute("aria-valuenow"));
const pct = (n: number) => Math.round(n * 100);

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("UploadStageBar", () => {
  it("draws one segment per stage", () => {
    render(<UploadStageBar status="uploading" step="starting" />);
    expect(bar().children).toHaveLength(5);
    expect(bar().getAttribute("data-stage")).toBe("read");
  });

  it("jumps to a step's start, then creeps to its end", () => {
    render(<UploadStageBar status="uploading" step="extract" />);
    expect(now()).toBe(pct(progressFor("extract").from));
    act(() => { vi.advanceTimersByTime(400); });
    expect(now()).toBe(pct(progressFor("extract").to));
    expect(bar().getAttribute("data-stage")).toBe("concepts");
    expect(bar().getAttribute("aria-valuetext")).toBe("Summarizing and finding concepts…");
  });

  it("does not go back when the steps start over mid-upload", () => {
    const { rerender } = render(<UploadStageBar status="uploading" step="extract" />);
    act(() => { vi.advanceTimersByTime(400); });
    rerender(<UploadStageBar status="uploading" step="start" />);
    act(() => { vi.advanceTimersByTime(400); });
    expect(now()).toBe(pct(progressFor("extract").to));
    expect(bar().getAttribute("data-stage")).toBe("concepts");
  });

  it("starts again from the beginning on a fresh attempt", () => {
    const { rerender } = render(<UploadStageBar status="error" step="extract" />);
    rerender(<UploadStageBar status="uploading" step="starting" />);
    expect(now()).toBe(pct(progressFor("starting").from));
    expect(bar().getAttribute("data-stage")).toBe("read");
  });

  it("is full once the file is saved", () => {
    const { rerender } = render(<UploadStageBar status="uploading" step="finalize" />);
    rerender(<UploadStageBar status="done" step="finalize" />);
    expect(now()).toBe(100);
    expect(bar().getAttribute("data-status")).toBe("done");
    expect(bar().getAttribute("aria-valuetext")).toBe("Done");
  });

  it("stays where it stopped when the file fails", () => {
    const { rerender } = render(<UploadStageBar status="uploading" step="classify" />);
    act(() => { vi.advanceTimersByTime(400); });
    const stopped = now();
    rerender(<UploadStageBar status="error" step="classify" />);
    act(() => { vi.advanceTimersByTime(20_000); });
    expect(now()).toBe(stopped);
    expect(bar().getAttribute("aria-valuetext")).toBe("Failed");
  });
});
