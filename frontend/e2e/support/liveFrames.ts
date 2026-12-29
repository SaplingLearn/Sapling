/**
 * The E2E live view's frames (scripts/e2e-live/): what the browser is showing
 * right now, as one JPEG the view's server serves and the page reloads.
 *
 * Playwright's own screencast (`page.screencast`, JPEG frames, sent only
 * when the page paints) runs for the life of a test's `page`; the newest
 * frame is written to $E2E_LIVE_DIR/frame.jpg at most once a second, through
 * a temp file and a rename so the server never reads half a frame. One file,
 * always overwritten: nothing piles up on disk.
 *
 * Not a CDP session's Page.startScreencast: beside the config's video
 * recording (also a screencast) a second CDP client got one frame per
 * navigation. Playwright's screencast shares its one stream with the video,
 * and stopping it leaves the video recording (both measured, 2026-12-21).
 *
 * Inert without E2E_LIVE_DIR (a plain `npx playwright test`) or with
 * E2E_LIVE_FRAMES=0. Nothing here can fail a test: every call is caught, and
 * stopping is bounded in time.
 */
import { randomBytes } from "node:crypto";
import { rename, writeFile } from "node:fs/promises";
import { join } from "node:path";

import type { Page } from "@playwright/test";

/** How often the frame on disk may change. */
const WRITE_EVERY_MS = 1000;
/** The longest a test's teardown waits for the screencast to stop. */
const STOP_WITHIN_MS = 1000;
/** The frame's size: the suite's 1280×720 viewport, scaled down. */
const SIZE = { width: 800, height: 450 };
const QUALITY = 45;

export type StopLiveFrames = () => Promise<void>;

const noop: StopLiveFrames = async () => {};

export function liveFramesOn(): boolean {
  return Boolean(process.env.E2E_LIVE_DIR) && process.env.E2E_LIVE_FRAMES !== "0";
}

export async function startLiveFrames(page: Page): Promise<StopLiveFrames> {
  const dir = process.env.E2E_LIVE_DIR;
  if (!dir || !liveFramesOn()) return noop;
  const target = join(dir, "frame.jpg");
  const temp = join(dir, `.frame-${process.pid}-${randomBytes(4).toString("hex")}.jpg`);

  let latest: Buffer | undefined; // the newest frame not yet on disk
  let lastWrite = 0;
  let writing: Promise<void> | undefined; // the write in flight
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;

  const put = async (data: Buffer): Promise<void> => {
    try {
      await writeFile(temp, data);
      await rename(temp, target);
    } catch {
      // The view misses a frame; the test does not notice.
    }
  };

  const write = async (): Promise<void> => {
    timer = undefined;
    if (writing || latest === undefined) return;
    const data = latest;
    latest = undefined;
    lastWrite = Date.now();
    writing = put(data);
    await writing;
    writing = undefined;
    // A frame that came in while this one was written is not dropped: the
    // page may not paint again (a test waiting on a still screen).
    if (latest !== undefined && !stopped) schedule();
  };

  const schedule = (): void => {
    if (timer) return;
    const wait = Math.max(0, lastWrite + WRITE_EVERY_MS - Date.now());
    timer = setTimeout(() => void write(), wait);
  };

  let screencast: { dispose(): Promise<void> };
  try {
    screencast = await page.screencast.start({
      size: SIZE,
      quality: QUALITY,
      onFrame: ({ data }) => {
        if (stopped) return;
        latest = data;
        schedule();
      },
    });
  } catch {
    return noop; // a browser without it, or the page is already gone
  }

  return async () => {
    stopped = true;
    if (timer) clearTimeout(timer);
    timer = undefined;
    const stop = (async () => {
      try {
        // The last frame of the test stays up until the next test paints.
        // write() declines while an earlier one is in flight, so let that end.
        while (writing) await writing;
        if (latest !== undefined) await write();
        await screencast.dispose();
      } catch {
        // The page or its browser is already closing.
      }
    })();
    await Promise.race([stop, new Promise((resolve) => setTimeout(resolve, STOP_WITHIN_MS))]);
  };
}
