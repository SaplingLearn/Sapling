"use client";
// Where the artifacts link out to: each place only while its kind's section is
// shown (lib/artifactKinds.ts `hiddenBy`), and the Library while
// `hide_library` is off. What has a home is mounted from it (the Flashcards
// review, the Study reader, a quiz run), with one link out to it. Every link
// out carries `?return=` the exact place the student opened it from (`back`:
// this session, the course page, or the Tutor home; lib/returnTarget.ts), so
// the page it opens comes back there.
import { useFlag } from "@/context/FlagsContext";
import type { ArtifactKind } from "@/lib/artifactKinds";
import { buildQuizHref } from "@/lib/quiz/source";
import { withReturn } from "@/lib/returnTarget";
import { flashcardsHref, studyGuideReaderHref } from "@/lib/toolHrefs";
import { useHiddenArtifactKinds } from "@/lib/useHiddenArtifactKinds";
import type { ArtifactLinks } from "./ArtifactView";

/** The Tutor's own default way back, for a link made with no `back`. */
const TUTOR = "/learn";

export function artifactLinks(
  courseId: string | null,
  shown: { hidden: ReadonlySet<ArtifactKind>; library?: boolean },
  back: string | null = null,
): ArtifactLinks {
  const open = (k: ArtifactKind) => !shown.hidden.has(k);
  return {
    flashcards: open("flashcards") ? withReturn(flashcardsHref(courseId), back) : null,
    quiz: open("practice") && courseId ? buildQuizHref({ course: courseId }, { kind: "link", returnTo: back ?? TUTOR }) : null,
    guide: (guideId) => (open("guide") ? withReturn(studyGuideReaderHref(guideId), back) : null),
    notes: (noteId) => (open("notes") ? withReturn(`/notetaker?${new URLSearchParams({ note: noteId })}`, back) : null),
    library: shown.library === false ? null : withReturn("/library", back),
    back,
  };
}

/** The links out of the pane, coming back to `back` (the host's own place). */
export function useArtifactLinks(courseId: string | null, back: string | null = null): ArtifactLinks {
  const hidden = useHiddenArtifactKinds();
  const library = useFlag("hide_library") !== "on";
  return artifactLinks(courseId, { hidden, library }, back);
}
