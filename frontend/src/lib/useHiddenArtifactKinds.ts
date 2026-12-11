"use client";
// The artifact kinds hidden from this student: each kind's own section flag
// (lib/artifactKinds.ts `hiddenBy`), read the way the nav reads it (a flag not
// loaded yet, or unreadable, hides nothing).
import { useMemo } from "react";
import { useFlagMap } from "@/context/FlagsContext";
import { ARTIFACT_ORDER, hiddenArtifactKinds, type ArtifactKind } from "./artifactKinds";

export function useHiddenArtifactKinds(): ReadonlySet<ArtifactKind> {
  const { flags } = useFlagMap();
  const hidden = hiddenArtifactKinds((flag) => flags[flag] === "on");
  // one stable Set per combination, so a caller's effect re-runs only when it changes
  const key = ARTIFACT_ORDER.filter((k) => hidden.has(k)).join(",");
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` names exactly what `hidden` holds
  return useMemo(() => hidden, [key]);
}
