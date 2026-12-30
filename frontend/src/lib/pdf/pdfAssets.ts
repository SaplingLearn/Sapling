/**
 * The pdf.js files the browser fetches by address: its worker and its image
 * decoders. The bundler copies them into the build, so they load from our own
 * origin under a hashed name. On their own here because a test under Node has
 * no bundler to do that.
 *
 * The `legacy` build is pdf.js's own build for browsers a few years old; the
 * other one needs features only the newest have.
 */
export const pdfWorkerUrl = () =>
  new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs", import.meta.url).toString();

/** Scanned pages are often JBIG2 or JPEG 2000 images, which need these. */
export const pdfDecoderUrl = (filename: string): string | null => {
  if (filename === "jbig2.wasm") return new URL("pdfjs-dist/wasm/jbig2.wasm", import.meta.url).toString();
  if (filename === "openjpeg.wasm") return new URL("pdfjs-dist/wasm/openjpeg.wasm", import.meta.url).toString();
  return null;
};
