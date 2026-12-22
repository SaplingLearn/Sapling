// @vitest-environment jsdom
import { describe, expect, it, vi, afterEach } from "vitest";
import { SCREENSHOT_MAX_BYTES, SCREENSHOT_MAX_EDGE } from "@/lib/inputLimits";
import { shrinkScreenshot } from "@/lib/screenshotShrink";

/** A File of `size` bytes claiming `width` x `height` to the fake decoder. */
function file(name: string, size: number, type = "image/jpeg") {
  return new File([new Uint8Array(size)], name, { type });
}

/** Stands in for createImageBitmap/canvas, which jsdom has neither of. */
function browser({ width, height, png, webp }:
  { width: number; height: number; png: number; webp: number }) {
  const close = vi.fn();
  vi.stubGlobal("createImageBitmap", vi.fn(async () => ({ width, height, close })));
  const drawn: Array<[number, number]> = [];
  vi.spyOn(document, "createElement").mockImplementation(((tag: string) => {
    if (tag !== "canvas") throw new Error(`unexpected ${tag}`);
    const canvas: Record<string, unknown> = {
      width: 0, height: 0,
      getContext: () => ({
        fillStyle: "", fillRect: vi.fn(),
        drawImage: (_b: unknown, _x: number, _y: number, w: number, h: number) => drawn.push([w, h]),
      }),
      toBlob: (cb: (b: Blob | null) => void, mime: string) =>
        cb(new Blob([new Uint8Array(mime === "image/webp" ? webp : png)], { type: mime })),
    };
    return canvas;
  }) as typeof document.createElement);
  return { drawn, close };
}

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("shrinkScreenshot", () => {
  it("leaves a pasted screenshot that is already inside the bounds alone", async () => {
    browser({ width: 1440, height: 900, png: 10, webp: 10 });
    const original = file("shot.png", 200_000, "image/png");
    // Byte-for-byte the student's file: the server's lossless path then keeps
    // small print pixel-exact, which a re-encode here would have spent.
    expect(await shrinkScreenshot(original)).toBe(original);
  });

  it("brings a phone photo the upload would refuse inside the limit", async () => {
    const { drawn } = browser({ width: 4032, height: 3024, png: 4_000_000, webp: 150_000 });
    const photo = file("IMG_0001.jpg", 9 * 1024 * 1024);
    const out = await shrinkScreenshot(photo);
    expect(out).not.toBe(photo);
    expect(out.size).toBeLessThan(SCREENSHOT_MAX_BYTES);
    // The long edge lands on the server's own, and the aspect ratio holds.
    expect(drawn).toEqual([[SCREENSHOT_MAX_EDGE, Math.round(3024 * (SCREENSHOT_MAX_EDGE / 4032))]]);
  });

  it("keeps the smaller of lossless and lossy, as the server's encoder does", async () => {
    browser({ width: 3000, height: 2000, png: 120_000, webp: 400_000 });
    // Flat screen content: PNG wins, so a shrunk worksheet still arrives
    // unquantised and the server stores it lossless.
    expect((await shrinkScreenshot(file("sheet.png", 6_000_000, "image/png"))).type).toBe("image/png");

    vi.restoreAllMocks();
    browser({ width: 3000, height: 2000, png: 900_000, webp: 90_000 });
    expect((await shrinkScreenshot(file("photo.jpg", 6_000_000))).type).toBe("image/webp");
  });

  it("gives back the original rather than a bigger file", async () => {
    browser({ width: 2000, height: 1200, png: 9_000_000, webp: 8_000_000 });
    const original = file("odd.png", 1_000_000, "image/png");
    expect(await shrinkScreenshot(original)).toBe(original);
  });

  it("gives back the original when the browser cannot decode it", async () => {
    vi.stubGlobal("createImageBitmap", vi.fn(async () => { throw new Error("nope"); }));
    const original = file("weird.gif", 400_000, "image/gif");
    // The server still answers for it, exactly as it did before any of this.
    expect(await shrinkScreenshot(original)).toBe(original);
  });

  it("gives back the original where there is no createImageBitmap at all", async () => {
    vi.stubGlobal("createImageBitmap", undefined);
    const original = file("shot.png", 9 * 1024 * 1024, "image/png");
    expect(await shrinkScreenshot(original)).toBe(original);
  });

  it("releases the decoded bitmap either way", async () => {
    const { close } = browser({ width: 4000, height: 3000, png: 500_000, webp: 100_000 });
    await shrinkScreenshot(file("big.jpg", 7_000_000));
    expect(close).toHaveBeenCalled();
  });
});
