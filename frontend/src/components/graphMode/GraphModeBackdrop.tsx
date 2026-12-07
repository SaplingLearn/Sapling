"use client";

/**
 * What sits under the map (build spec U4, M12, M14): a dotted ground plane
 * that slides sideways with the pointer, a faint tilted ring, and sixteen
 * drifting specks. Decoration only; none of it under reduced motion moves.
 */
import React from "react";
import { seeded } from "@/lib/graphMode/shape";

/** Sixteen specks, the same on every visit: 2–5px, drifting over 9–19s. */
const SPECKS = Array.from({ length: 16 }, (_, m) => {
  const rnd = seeded(m * 977 + 3);
  return { x: rnd() * 100, y: rnd() * 100, size: 2 + rnd() * 3, duration: 9 + rnd() * 10, delay: -rnd() * 10 };
});

export function GraphModeBackdrop() {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute left-0 top-0 size-full">
      <div className="absolute -bottom-[330px] -left-[300px] -right-[300px] h-[760px] bg-[radial-gradient(var(--gm-grid)_1.3px,transparent_1.7px)] bg-[length:34px_34px] [mask-image:linear-gradient(to_top,#000_15%,transparent_78%)] [transform:perspective(900px)_rotateX(66deg)_translate(var(--gx,0px),0px)]" />
      <div className="absolute left-1/2 top-[52%] -ml-[590px] -mt-[590px] size-[1180px] rounded-full border border-gm-line [transform:perspective(1400px)_rotateX(72deg)]" />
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
