/*
 * How the act's finished map compares with the frame's real graph, course
 * by course (scene.ts, for the hand-off): how much larger the real graph
 * draws a course, and the turn and scale that best lay each course's
 * points, as the act draws them round its hub, onto where the real graph
 * draws them round its hub (a least-squares fit), so a course can be
 * carried there as one piece, turning as it goes, and its points have
 * little left to slide on their own (no point crossing another).
 */
import { NO_TURN, type Seats, type Turn } from './handOff';
import { HUBS, STARS, type Star } from './points';

type ToScreen = (s: Star) => { x: number; y: number };

/** Each seated point's offset from its hub, as the act draws it and as the
 *  real graph does, by course. */
function offsets(seats: Seats, toScreen: ToScreen) {
  const out: { course: number; a: { x: number; y: number }; b: { x: number; y: number } }[] = [];
  for (const s of STARS) {
    const hub = HUBS[s.course];
    const seat = s.id ? seats.nodes.get(s.id) : undefined;
    const hubSeat = hub?.id ? seats.nodes.get(hub.id) : undefined;
    if (s.hub || !hub || !seat || !hubSeat) continue;
    const p = toScreen(s), h = toScreen(hub);
    out.push({ course: s.course, a: { x: p.x - h.x, y: p.y - h.y }, b: { x: seat.x - hubSeat.x, y: seat.y - hubSeat.y } });
  }
  return out;
}

/** For each seated point, how far the real graph draws it from its hub
 *  over how far the act does (`toScreen`: a star on screen). */
export function restRatios(seats: Seats, toScreen: ToScreen): number[] {
  return offsets(seats, toScreen).flatMap(({ a, b }) => {
    const act = Math.hypot(a.x, a.y);
    return act > 4 ? [Math.hypot(b.x, b.y) / act] : [];
  });
}

/** Each course's turn (radians, screen px: y down) and scale onto the real
 *  graph, by course; none where the course has no seats. The turn is the
 *  one that best lays the act's offsets onto the real ones. */
export function courseTurns(seats: Seats, toScreen: ToScreen): Turn[] {
  const sums = HUBS.map(() => ({ dot: 0, cross: 0, norm: 0, real: 0 }));
  for (const { course, a, b } of offsets(seats, toScreen)) {
    const s = sums[course];
    if (!s) continue;
    s.dot += a.x * b.x + a.y * b.y;
    s.cross += a.x * b.y - a.y * b.x;
    s.norm += a.x * a.x + a.y * a.y;
    s.real += b.x * b.x + b.y * b.y;
  }
  // The scale is the courses' own sizes' ratio, so a course whose points
  // the turn lays poorly is never shrunk onto its hub.
  return sums.map(({ dot, cross, norm, real }) => (norm > 0 ? { angle: Math.atan2(cross, dot), scale: Math.sqrt(real / norm) } : NO_TURN));
}
