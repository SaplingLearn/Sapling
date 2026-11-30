"use client";
// Where the artifacts link out to: each place only while it is shown
// (`hide_study`, `hide_quiz`, `hide_library`). Nothing is copied into the
// pane that already has a home: a guide opens in Study, practice in Quiz.
import { useFlag } from "@/context/FlagsContext";
import { buildQuizHref } from "@/lib/quiz/source";
import { flashcardsHref, studyGuideHref, studyGuideReaderHref } from "@/lib/toolHrefs";
import { useStudyNavShown } from "../../../useRetentionNav";
import type { ArtifactLinks } from "./ArtifactView";

export function artifactLinks(courseId: string | null, shown: { study: boolean; quiz: boolean; library: boolean }): ArtifactLinks {
  return {
    flashcards: shown.study ? flashcardsHref(courseId) : null,
    quiz: shown.quiz && courseId ? buildQuizHref({ course: courseId }, { kind: "link", returnTo: "/learn" }) : null,
    newGuide: shown.study ? studyGuideHref({ course: courseId }) : null,
    guide: studyGuideReaderHref,
    note: (id) => `/notetaker?note=${encodeURIComponent(id)}`,
    library: shown.library ? "/library" : null,
  };
}

export function useArtifactLinks(courseId: string | null): ArtifactLinks {
  const study = useStudyNavShown();
  const quiz = useFlag("hide_quiz") !== "on";
  const library = useFlag("hide_library") !== "on";
  return artifactLinks(courseId, { study, quiz, library });
}
