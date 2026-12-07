// Every kind of thing the Tutor shows beside or in a conversation, in one
// place (the owner's "Tutor artifacts: what goes where", 2026-12-06). The
// backend owns it: backend/services/tutor_artifacts/kinds.py, which
// backend/tests/test_artifact_kinds_frontend_twin.py pins this twin to, line
// for line and in order. Keep one kind per line, in exactly this shape.
//
// - `label`: a tile's name; `noun`: how a sentence names one;
// - `icon`: the block icon (components/Icon.tsx);
// - `places`: `chat` (answerable or short, in the log), `panel` (the
//   Artifacts panel, the real feature embedded), `page` (the owning section's
//   own page, where it is made and managed);
// - `hiddenBy`: the `hide_<feature>` flag that takes it away (null: the
//   Tutor's own); while it is on the kind is neither read nor shown;
// - `maker`: whether the Tutor makes it in a conversation (a study guide
//   through Study's own maker: a normal guide, listed in Study too).

export type ArtifactPlace = "chat" | "panel" | "page";
export type ArtifactMaker = "yes" | "no";
export type ArtifactKindSpec = {
  label: string;
  noun: string;
  icon: string;
  places: readonly ArtifactPlace[];
  hiddenBy: string | null;
  maker: ArtifactMaker;
};

/** In the order the panel lists them: the session's own first, then the course's. */
export const ARTIFACT_KINDS = {
  plan: { label: "Plan", noun: "a plan", icon: "art-plan", places: ["chat", "panel"], hiddenBy: null, maker: "no" },
  summary: { label: "Session summary", noun: "a session summary", icon: "art-check", places: ["chat", "panel"], hiddenBy: null, maker: "no" },
  flashcards: { label: "Flashcards", noun: "a flashcard deck", icon: "art-cards", places: ["chat", "panel", "page"], hiddenBy: "hide_study", maker: "yes" },
  practice: { label: "Practice set", noun: "a practice set", icon: "art-bulb", places: ["chat", "panel", "page"], hiddenBy: "hide_quiz", maker: "yes" },
  mistakes: { label: "Mistake log", noun: "a mistake log", icon: "art-alert", places: ["panel"], hiddenBy: "hide_quiz", maker: "no" },
  example: { label: "Worked example", noun: "a worked example", icon: "art-bulb", places: ["panel"], hiddenBy: null, maker: "yes" },
  trace: { label: "Step-through", noun: "a step-through", icon: "art-play", places: ["panel"], hiddenBy: null, maker: "yes" },
  diagram: { label: "Diagram", noun: "a diagram", icon: "art-play", places: ["panel"], hiddenBy: null, maker: "yes" },
  sheet: { label: "Cheat sheet", noun: "a cheat sheet", icon: "art-table", places: ["panel"], hiddenBy: null, maker: "yes" },
  notes: { label: "Notes", noun: "a note", icon: "art-notes", places: ["panel", "page"], hiddenBy: "hide_notetaker", maker: "no" },
  guide: { label: "Study guide", noun: "a study guide", icon: "art-notes", places: ["panel", "page"], hiddenBy: "hide_study", maker: "yes" },
  map: { label: "Concept map", noun: "a concept map", icon: "art-map", places: ["panel"], hiddenBy: null, maker: "no" },
  material: { label: "Material", noun: "a course file", icon: "art-doc", places: ["panel", "page"], hiddenBy: "hide_library", maker: "no" },
} as const satisfies Record<string, ArtifactKindSpec>;

export type ArtifactKind = keyof typeof ARTIFACT_KINDS;

/** Every kind, in the panel's order. */
export const ARTIFACT_ORDER = Object.keys(ARTIFACT_KINDS) as ArtifactKind[];

/** The kinds hidden from this student, given the `hide_<feature>` flags that are on. */
export function hiddenArtifactKinds(flagOn: (flag: string) => boolean): ReadonlySet<ArtifactKind> {
  return new Set(ARTIFACT_ORDER.filter((k) => {
    const flag: string | null = ARTIFACT_KINDS[k].hiddenBy;
    return flag !== null && flagOn(flag);
  }));
}

/** Whether a kind is answered in the conversation itself (its `places` has
 *  `chat`): a stored row of it is drawn there, not as a card to open beside. */
export function answeredInChat(kind: string): boolean {
  const spec: ArtifactKindSpec | undefined = (ARTIFACT_KINDS as Record<string, ArtifactKindSpec>)[kind];
  return !!spec && spec.maker === "yes" && spec.places.includes("chat");
}
