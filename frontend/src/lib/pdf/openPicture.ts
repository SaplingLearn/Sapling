/** A picture opened as a document of one page, so all that shows a PDF shows it too. */
import { POINT } from "@/lib/original/zoom";

import { drawScale, type PdfPages } from "./openPdf";

/** What the server lets a browser draw (`INLINE_TYPES`, original_access.py). */
export const PICTURE_TYPES: ReadonlySet<string> = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"]);

export async function openPicture(file: Blob): Promise<PdfPages> {
  // Turned the way the camera was held, which is the browser's default.
  const picture = await createImageBitmap(file);
  // A page is measured in points.
  const size = { width: picture.width / POINT, height: picture.height / POINT };
  return {
    pageCount: 1,
    ownWidth: picture.width,
    pageSize: async () => size,
    async render(_page, canvas, cssWidth, signal) {
      if (signal?.aborted) return;
      const scale = drawScale(size, cssWidth);
      canvas.width = Math.max(1, Math.round(size.width * scale));
      canvas.height = Math.max(1, Math.round(size.height * scale));
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      // Paper under a picture with see-through parts.
      ctx.fillStyle = "white";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(picture, 0, 0, canvas.width, canvas.height);
    },
    layWords: async () => {},
    find: async () => null,
    findOn: async () => [],
    close: () => picture.close(),
  };
}
