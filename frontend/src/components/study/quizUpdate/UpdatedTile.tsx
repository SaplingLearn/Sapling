"use client";
/**
 * A Roadmap tile playing the §8.6 update for its concept: the percentage
 * counts, the bar grows with a light-green gain (or the lost part turns
 * coral, holds 300ms, then shrinks over 600ms), a chip pops, and a tier
 * crossing says "Leveled up".
 *
 * It is a wrapper with a render prop so `RoadmapTile.tsx` keeps its own
 * markup: a concept the update does not touch gets its children with the tile
 * unchanged. Only an affected tile mounts the counting component.
 */

import React from "react";

import { Chip } from "@/components/ui";
import { cn } from "@/lib/cn";
import { useCountTo } from "@/lib/quizV2/useCountTo";
import type { RoadmapTile } from "../hubModel";
import { TC } from "../studyModel";
import { DeltaChip, HUB_CHIP } from "./DeltaChip";
import { useQuizUpdate } from "./QuizUpdateContext";
import type { HubUpdate } from "./useHubDelta";
import { conceptMove, statusAt, type ConceptMove } from "./timeline";
import s from "./QuizUpdate.module.css";

type Render = (tile: RoadmapTile, extras: React.ReactNode, className: string) => React.ReactNode;

/** How long the lost part of the bar holds before it shrinks. */
const LOSS_HOLD_MS = 300;
/** The gain segment's `width 1.2s`. */
const GAIN_SETTLE_MS = 1200;

function useAfter(on: boolean, ms: number): boolean {
  const [past, setPast] = React.useState(false);
  React.useEffect(() => {
    if (!on) return undefined;
    const t = window.setTimeout(() => setPast(true), ms);
    return () => window.clearTimeout(t);
  }, [on, ms]);
  return past;
}

function Bar({ move, color, past }: { move: ConceptMove; color: string; past: boolean }) {
  // Gain: the base is where they were; the light segment grows to where they
  // are, then settles into the base. Loss: the base is where they are now and
  // the lost part sits on it in coral until it shrinks away.
  const low = Math.min(move.beforePct, move.afterPct);
  const base = move.kind === "gain" && past ? move.afterPct : low;
  const extra = move.kind === "gain" ? (past ? 0 : move.points) : move.kind === "loss" ? (past ? 0 : -move.points) : 0;
  return (
    <span aria-hidden="true" className="pointer-events-none absolute inset-x-2.75 bottom-0.75 flex h-1 overflow-hidden rounded-full bg-bg-soft" data-testid="quiz-update-bar">
      <span className="h-full" style={{ width: `${base}%`, background: color }} />
      <span
        className={cn("h-full transition-[width] ease-out", move.kind === "loss" ? "bg-state-struggle duration-(--dur-slower)" : "bg-sap-300 duration-[1200ms]")}
        style={{ width: `${extra}%` }}
      />
    </span>
  );
}

function Animated({ tile, update, index, children }: { tile: RoadmapTile; update: HubUpdate; index: number; children: Render }) {
  const move = React.useMemo(() => conceptMove(update.delta.concepts[index]), [update.delta, index]);
  const started = update.step >= 3 + index;
  const finished = update.finished;
  const counted = useCountTo(started ? move.afterPct : move.beforePct);
  const lossHeld = useAfter(started && move.kind === "loss", LOSS_HOLD_MS);
  const settled = useAfter(started && move.kind === "gain", GAIN_SETTLE_MS);
  const past = move.kind === "loss" ? lossHeld : settled;

  // Finished: the tile's own (real) numbers, so it ends exactly as a reload does.
  const t = finished
    ? tile.t
    : { ...tile.t, m: counted, st: statusAt((started ? move.afterPct : move.beforePct) / 100) };
  const visible = started || finished;
  const extras = visible && (
    <>
      {!finished && <Bar move={move} color={TC[t.st]} past={past} />}
      <span className="absolute -top-2 right-10 z-[1] flex items-center gap-1">
        {move.leveledUp && (
          <Chip variant="accent" className={cn(HUB_CHIP, s.pop, "[animation-duration:350ms]")} data-testid="quiz-update-leveled">
            Leveled up
          </Chip>
        )}
        <DeltaChip move={move} pop={!finished} testId={`quiz-update-chip-${tile.t.id}`} />
      </span>
    </>
  );
  const glow = started && !finished && move.kind === "gain" ? cn(s.glow, "[animation-duration:1200ms]") : "";
  return <>{children({ ...tile, t }, extras, glow)}</>;
}

export function UpdatedTile({ tile, children }: { tile: RoadmapTile; children: Render }) {
  const update = useQuizUpdate();
  const index = update ? update.delta.concepts.findIndex(c => c.concept_id === tile.t.id) : -1;
  if (!update || index < 0) return <>{children(tile, null, "")}</>;
  return <Animated tile={tile} update={update} index={index}>{children}</Animated>;
}
