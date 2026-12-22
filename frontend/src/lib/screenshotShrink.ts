// Bringing a picture inside the upload's bounds before it is uploaded.
//
// The server is the authority on what a stored screenshot is: it sniffs the
// bytes, caps the long edge at MAX_EDGE and re-encodes every upload
// (backend/services/tutor_screenshots.py::normalise). Nothing here is a
// security check and nothing here is trusted — this only decides what travels.
//
// It exists because of the one case the student cannot get out of on their
// own: a photo from a phone. A 50 MP camera writes an 8-12 MB JPEG, the
// upload refuses anything over 5 MB, and the composer's only answer was "Too
// large (max 5 MB)" — with no resize anywhere in the product, the student has
// to leave, find an image editor and come back. The server was going to scale
// that photo to 1568 px anyway, so doing it here costs no fidelity at all and
// turns a dead end into an upload.
//
// It also makes the ordinary upload cheap: a 4 MB photo leaves as ~150 KB, so
// the wire, the worker's decode and the LANCZOS resize of a 12 MP bitmap all
// go away.
import { SCREENSHOT_MAX_BYTES, SCREENSHOT_MAX_EDGE } from "@/lib/inputLimits";

/** True when the file is already something the server would store as-is. */
function needsShrinking(file: File, width: number, height: number): boolean {
  return file.size > SCREENSHOT_MAX_BYTES || Math.max(width, height) > SCREENSHOT_MAX_EDGE;
}

function encode(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

/**
 * `file`, scaled to `SCREENSHOT_MAX_EDGE` and re-encoded — or `file` itself
 * when it is already inside the bounds, when the browser cannot decode it, or
 * when the result would be no smaller.
 *
 * Returning the original on every failure is deliberate: this is an
 * optimisation in front of an upload that already works. A browser without
 * `createImageBitmap`, an image the canvas refuses to read, a `toBlob` that
 * answers null — each one just uploads what the student gave us, and the
 * server answers for it as it did before.
 *
 * PNG and WebP are both tried and the smaller kept, which is `normalise`'s own
 * rule (`_encode`) and matters for the same reason: flat screen content — a
 * worksheet, small print, a diagram — is smaller LOSSLESS, so it arrives
 * pixel-exact and the server then stores it pixel-exact. A photograph is far
 * smaller lossy, and that is exactly the image with no fine text to lose.
 */
export async function shrinkScreenshot(file: File): Promise<File> {
  if (typeof createImageBitmap !== "function" || typeof document === "undefined") return file;
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    return file;  // not decodable here; let the server give its own answer
  }
  try {
    if (!needsShrinking(file, bitmap.width, bitmap.height)) return file;
    const scale = Math.min(1, SCREENSHOT_MAX_EDGE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    // White underneath, because the server flattens to RGB the same way: a
    // transparent PNG screenshot is what it looks like on screen, not black.
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const candidates = (await Promise.all([
      encode(canvas, "image/png"),
      encode(canvas, "image/webp", 0.92),
    ])).filter((b): b is Blob => !!b && b.size > 0);
    if (!candidates.length) return file;
    const best = candidates.reduce((a, b) => (b.size < a.size ? b : a));
    // No bigger than what we were given, and never a blob the upload would
    // refuse on size when the original would not have been.
    if (best.size >= file.size) return file;
    const ext = best.type === "image/webp" ? "webp" : "png";
    return new File([best], `${file.name.replace(/\.[^.]+$/, "")}.${ext}`, { type: best.type });
  } catch {
    return file;
  } finally {
    bitmap.close?.();
  }
}
