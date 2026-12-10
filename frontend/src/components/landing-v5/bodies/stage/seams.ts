/**
 * The tail's one seam, after the study loop. Two plain sections in a row
 * would meet at twice a section's air (24vh, the widest gap on the page), so
 * where they meet each gives half: 8.5vh from 640 px up, 6vh on a phone.
 * The dashboard reel, the journal and the answers each give half at both
 * sides; the ending's moss ground under the answers is a seam of the same
 * size, half from the answers and the ending's own tight air inside.
 */
export const HALF_SEAMS =
  'max-sm:pb-[clamp(36px,_6vh,_72px)] max-sm:pt-[clamp(36px,_6vh,_72px)] sm:pb-[clamp(48px,_8.5vh,_100px)] sm:pt-[clamp(48px,_8.5vh,_100px)]';
