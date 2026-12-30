/**
 * Whether the highlighter meets light paper or a dark slide: the average of
 * the page's own pixels along the top edge of a line's box.
 */
import type { PageBox } from "@/lib/pdf/openPdf";

export type Paper = "light" | "dark";

/** Enough samples to tell a slide from paper whatever letters are in the way. */
const SAMPLES = 16;

export function paperUnder(canvas: HTMLCanvasElement | null, box: PageBox): Paper {
  // Sampled on a small copy: reading back the page itself would move it off the GPU.
  const probe = document.createElement("canvas");
  probe.width = SAMPLES;
  probe.height = 1;
  const ctx = probe.getContext("2d", { willReadFrequently: true });
  if (!canvas?.width || !ctx) return "light";
  ctx.drawImage(
    canvas,
    box.x * canvas.width, box.y * canvas.height, Math.max(1, box.w * canvas.width), 1,
    0, 0, SAMPLES, 1,
  );
  const { data } = ctx.getImageData(0, 0, SAMPLES, 1);
  let light = 0;
  for (let i = 0; i < data.length; i += 4) light += 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
  return light / SAMPLES < 128 ? "dark" : "light";
}
