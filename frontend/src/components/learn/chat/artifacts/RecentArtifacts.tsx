"use client";
// The chat home's "Recent artifacts" (Chat.dc.html): a card with three tiles
// to a row. Nothing when there is nothing yet.
import React from "react";
import { ArtifactTile } from "./ArtifactTile";
import type { Artifact } from "./model";

/** How many the home shows: two rows of three. */
export const RECENT_MAX = 6;

export function RecentArtifacts({ artifacts, onOpen }: { artifacts: readonly Artifact[]; onOpen: (a: Artifact) => void }) {
  if (artifacts.length === 0) return null;
  return (
    <section className="card flex flex-col gap-3 px-[22px] py-[18px]" aria-label="Recent artifacts" data-testid="chat-home-recent-artifacts">
      <span className="label-micro">Recent artifacts</span>
      <div className="grid grid-cols-3 gap-2.5 max-md:grid-cols-2">
        {artifacts.slice(0, RECENT_MAX).map((a) => <ArtifactTile key={a.id} a={a} flat onOpen={() => onOpen(a)} />)}
      </div>
    </section>
  );
}
