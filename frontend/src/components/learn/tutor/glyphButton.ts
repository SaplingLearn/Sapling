// The Tutor's square glyph button: a transparent box the size of a touch
// target with one icon centred in it, dim until the pointer is on it. The
// sidebar's Hide and the control that brings it back (SidebarReopen) are the
// same control either way round and wrote the same 180 characters out twice;
// this is the one copy. The box's size stays the caller's, because Tailwind
// reads class names literally: it is a class, not a number.
//
// A chat's ⋯ menu trigger looks the same but writes `border-0` where these
// write `border border-transparent` — the same picture, a different computed
// border — so it keeps its own string rather than change what it renders.
//
// Not `ui/Button`: `.btn` would put a bordered, padded, filled control under
// the glyph, which is the opposite of what these are.
export const GLYPH_BUTTON =
  "inline-grid shrink-0 cursor-pointer place-items-center rounded-sm border border-transparent bg-transparent text-text-dim transition-colors hover:bg-bg-soft hover:text-text";
