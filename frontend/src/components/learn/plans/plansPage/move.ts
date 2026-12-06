"use client";
// Plans (board 10): how its sections, cards and rows move. They stagger in on
// first show (`list`), glide to their new place when the course filter
// re-lays them (`layout`, position only, so nothing is stretched; off under
// reduced motion) and fade out when the filter hides them.
import { useReducedMotion, type Transition, type Variants } from "framer-motion";
import { useMotionPresets, type MotionPreset } from "@/lib/motion";

export type PlansMove = {
  /** The list stagger: `container` on a list, `item` on each child. */
  list: { container: Variants; item: Variants };
  layout: "position" | false;
  transition: Transition;
  exit: MotionPreset["exit"];
};

export function usePlansMove(): PlansMove {
  const m = useMotionPresets();
  const reduce = useReducedMotion();
  return { list: m.list, layout: reduce ? false : "position", transition: m.transition.base, exit: m.fade.exit };
}

/** Spread onto a staggered child that the filter can move and hide. */
export const itemMotion = (move: PlansMove) => ({
  variants: move.list.item, layout: move.layout, transition: move.transition, exit: move.exit,
});
