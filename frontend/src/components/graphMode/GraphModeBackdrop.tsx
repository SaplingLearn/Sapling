"use client";

/**
 * What sits under the map (build spec U4, M12, M14): a dotted ground plane
 * that slides sideways with the pointer, a faint tilted ring, and sixteen
 * drifting specks. Decoration only; none of it under reduced motion moves.
 */
import React from "react";
import { cn } from "@/lib/cn";
import { seeded } from "@/lib/graphMode/shape";
import { tiltRef } from "./useStage";

/** Sixteen specks, the same on every visit: 2–5px, drifting over 9–19s. */
const SPECKS = Array.from({ length: 16 }, (_, m) => {
  const rnd = seeded(m * 977 + 3);
  return { x: rnd() * 100, y: rnd() * 100, size: 2 + rnd() * 3, duration: 9 + rnd() * 10, delay: -rnd() * 10 };
});

/** The backdrop enters as the panels do (the prototype's `.ui`): opacity over
 *  .6s, 18px up over .9s. Reduced motion: a .15s fade. */
const ENTER =
  "translate-y-4.5 opacity-0 transition-[opacity,translate] duration-[var(--dur-slower),var(--gm-rise)] ease-(--ease-out) data-[on=true]:translate-y-0 data-[on=true]:opacity-100 motion-reduce:translate-y-0 motion-reduce:duration-150";

export function GraphModeBackdrop({ on }: { on: boolean }) {
  return (
    <div aria-hidden="true" data-on={on} className={cn("pointer-events-none absolute left-0 top-0 size-full", ENTER)}>
      {/* The stage writes the pointer's slide (`--gx`) on this element alone. */}
      <div ref={tiltRef(null)} className="absolute -bottom-82.5 -left-75 -right-75 h-190 bg-(image:--gm-floor-dots) bg-[length:var(--gm-floor-step)_var(--gm-floor-step)] [mask-image:var(--gm-floor-mask)] [transform:perspective(var(--gm-floor-lens))_rotateX(66deg)_translate(var(--gx,0px),0px)]" />
      <div className="absolute left-1/2 top-[52%] -ml-147.5 -mt-147.5 size-295 rounded-full border border-gm-line [transform:perspective(var(--gm-orbit-lens))_rotateX(72deg)]" />
      {SPECKS.map((m, i) => (
        <div
          key={i}
          style={{ left: `${m.x}%`, top: `${m.y}%`, width: m.size, height: m.size, animationDuration: `${m.duration}s`, animationDelay: `${m.delay}s` }}
          className="absolute rounded-full bg-sap-300 opacity-50 animate-gm-drift motion-reduce:animate-none"
        />
      ))}
    </div>
  );
}
