import type { Pose } from './drawing';

/**
 * `pose` with its arm on `side` turned `degrees` about its shoulder (its
 * pivot); negative turns it up. Only the arm's outline turns: its cut (what
 * it takes out of the fur where the drawing has it) stays put, as it does
 * while the arm moves, so the body is unchanged. An arm's outline is
 * absolute M/L/A commands with circular arcs, and a circle turned about any
 * point is the same circle, so turning the end points turns the shape.
 */
export function aimArm(pose: Pose, side: 'left' | 'right', degrees: number): Pose {
  const t = (degrees * Math.PI) / 180;
  const [c, s] = [Math.cos(t), Math.sin(t)];
  return {
    ...pose,
    arms: pose.arms?.map((arm) => {
      if (arm.side !== side) return arm;
      const [px, py] = arm.pivot;
      const turn = (x: number, y: number) =>
        `${(px + (x - px) * c - (y - py) * s).toFixed(1)} ${(py + (x - px) * s + (y - py) * c).toFixed(1)}`;
      const d = arm.d.replace(/([ML])\s*(-?[\d.]+)[ ,]+(-?[\d.]+)|(A\s*[\d.]+[ ,]+[\d.]+[ ,]+[\d.]+[ ,]+[01][ ,]*[01])[ ,]*(-?[\d.]+)[ ,]+(-?[\d.]+)/g,
        (_m, cmd, x, y, arc, ax, ay) => (cmd ? `${cmd}${turn(+x, +y)}` : `${arc} ${turn(+ax, +ay)}`));
      return { ...arm, d };
    }),
  };
}
