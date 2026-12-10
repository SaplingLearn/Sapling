'use client';

/**
 * Sapling's squirrel, drawn from the designer's poses (poses/*.ts) and kept
 * moving (motion.ts) while it is on screen and the visitor allows motion.
 *
 * Every pose stands on the drawing's ground (GROUND), so a squirrel that
 * can change pose draws each one it may show in the same place and shows
 * one: the new one springs in from its feet while the old one fades. Its
 * frame fits every pose it may show, standing on the frame's bottom edge.
 * Each pose is grouped so its parts can move on their own: the whole
 * (`pose`, for the change), a hop and a breath from the feet, the tail from
 * where it meets the body, the eyes from their middle, the sprout from its
 * stem, and, in a pose that moves an arm, the arm from its shoulder (with
 * the fur cut where the arm was, drawing.ts).
 *
 * A page passes the poses it shows ({ wave: WAVE, cheer: CHEER }), each
 * imported from its own file, so it bundles only those.
 *
 * Its eyes follow the pointer (useLook), and a click or tap on it makes it
 * jump; a hover makes it hop. Without `reacts` it does neither and the
 * pointer goes straight past it, for a squirrel that sits over something
 * the visitor is meant to reach (its idle and its look stay).
 *
 * Decorative: hidden from a screen reader, and still under reduced motion.
 */
import { useEffect, useId, useLayoutEffect, useRef, type CSSProperties, type ReactNode, type RefObject } from 'react';
import { cn } from '@/lib/cn';
import { useOnScreenMotion } from '../kit/useOnScreenMotion';
import { GROUND, MIDDLE, type Pose, type PoseName } from './drawing';
import { BLINK, BLINKS, HOP, JUMP, LEAVE, POP, act, blinkGap, doubleBlink, idle, lengthOf, tailPivot, type Move } from './motion';

const FUR = '#dc8b3c';
/** Room around the drawing for its sway, in drawing units. */
const ROOM = 24;

/** How the eyes ease toward where they look. */
const LOOKING = '[transition:transform_180ms_var(--ease-out)]';
/** How far the eyes turn (drawing units, across and down) at most, how
 *  much further their shine goes (a share of that), and how far off the
 *  pointer is (px) when they have turned all the way. */
const LOOK: [number, number] = [22, 15];
const GLINT = 0.4;
const LOOK_REACH = 360;

const around = (x: number, y: number): CSSProperties => ({ transformOrigin: `${x}px ${y}px`, transformBox: 'view-box' });
const middle = (b: number[]) => around((b[0] + b[2]) / 2, (b[1] + b[3]) / 2);

/** The frame that holds every pose given: [x, y, width, height]. With
 *  `centred`, as wide either side of the body's middle, so the body (not
 *  the tail) is in the middle of the frame. */
export function frameOf(poses: Pose[], centred = false): [number, number, number, number] {
  const boxes = poses.flatMap((p) => p.parts.map((l) => l.box));
  let x0 = Math.min(...boxes.map((b) => b[0])) - ROOM;
  let x1 = Math.max(...boxes.map((b) => b[2])) + ROOM;
  if (centred) {
    const half = Math.max(MIDDLE - x0, x1 - MIDDLE);
    [x0, x1] = [MIDDLE - half, MIDDLE + half];
  }
  const y0 = Math.min(...boxes.map((b) => b[1])) - ROOM;
  return [x0, y0, x1 - x0, GROUND - y0];
}

function Shape({ fill, d, mask }: { fill: string; d: string; mask?: string }) {
  return <path fill={fill} fillRule="evenodd" d={d} mask={mask} />;
}

function PoseArt({ name, pose, shown, maskId, shadow }: { name: string; pose: Pose; shown: boolean; maskId: string; shadow: boolean }) {
  // What it stands on: the span where it touches the ground (not the fur's
  // box, which takes in an arm held out and put the shadow off to the side).
  const [g0, g1] = pose.ground;
  const feet = around((g0 + g1) / 2, GROUND);
  const art: ReactNode[] = [];
  pose.parts.forEach((layer, i) => {
    const box = layer.box;
    if (layer.part === 'shine') return; // drawn with the eyes
    if (layer.part === 'tail') {
      const [fx, fy] = tailPivot(name as PoseName);
      art.push(
        <g key={i} data-sq="tail" style={around(box[0] + fx * (box[2] - box[0]), box[1] + fy * (box[3] - box[1]))}>
          <Shape {...layer} />
          {layer.detail?.map((fur, k) => <Shape key={k} {...fur} />)}
        </g>,
      );
    } else if (layer.part === 'fur') {
      art.push(<Shape key={i} {...layer} mask={pose.arms ? `url(#${maskId})` : undefined} />);
      pose.arms?.forEach((arm) =>
        art.push(
          <g key={`${i}-${arm.side}`} data-sq={`arm-${arm.side}`} style={around(arm.pivot[0], arm.pivot[1])}>
            <path fill={FUR} d={arm.d} />
          </g>,
        ),
      );
    } else if (layer.part === 'eye') {
      const shine = pose.parts[i + 1]?.part === 'shine' ? pose.parts[i + 1] : null;
      // Looking (useLook) moves the eyes and, a little further, their
      // shine; blinking squeezes the eyes from their middle.
      art.push(
        <g key={i} data-sq="look" className={LOOKING}>
          <g data-sq="eyes" style={middle(box)}>
            <Shape {...layer} />
            {shine && (
              <g data-sq="glint" className={LOOKING}>
                <Shape {...shine} />
              </g>
            )}
          </g>
        </g>,
      );
    } else if (layer.part === 'sprout') {
      art.push(
        <g key={i} data-sq="sprout" style={around((box[0] + box[2]) / 2, box[3])}>
          <Shape {...layer} />
        </g>,
      );
    } else art.push(<Shape key={i} {...layer} />);
  });
  const big = { x: -2000, y: -2000, width: 6000, height: 6000 };
  return (
    <g data-pose={name} data-sq="pose" visibility={shown ? undefined : 'hidden'} style={feet}>
      {pose.arms && (
        <defs>
          <mask id={maskId} maskUnits="userSpaceOnUse" {...big}>
            <rect {...big} fill="white" />
            {pose.arms.map((arm) => (
              <path key={arm.side} d={arm.cut} fill="black" />
            ))}
            <path d={pose.keep} fill="white" />
          </mask>
        </defs>
      )}
      {shadow && <ellipse data-sq="shadow" cx={(g0 + g1) / 2} cy={GROUND} rx={(g1 - g0) * 0.66} ry={30} className="fill-moss-900/10" style={feet} />}
      <g data-sq="hop" style={feet}>
        <g data-sq="breathe" style={feet}>
          {art}
        </g>
      </g>
    </g>
  );
}

function play(group: Element, moves: Move[]) {
  for (const m of moves) {
    const el = m.part === 'pose' ? group : group.querySelector(`[data-sq="${m.part}"]`);
    el?.animate(m.keyframes, m.options);
  }
}

/** The change of pose: the old one fades, the new one springs in. Before
 *  paint, so neither flashes. Once the fade is done the old one stops. */
function usePoseChange(svg: RefObject<SVGSVGElement | null>, pose: string, running: boolean) {
  const shown = useRef(pose);
  const live = useRef(running);
  useLayoutEffect(() => {
    live.current = running;
  }, [running]);
  useLayoutEffect(() => {
    const was = shown.current;
    shown.current = pose;
    const root = svg.current;
    if (!root || was === pose || !live.current) return;
    const old = root.querySelector(`[data-pose="${was}"]`);
    const now = root.querySelector(`[data-pose="${pose}"]`);
    if (!old || !now) return;
    // Shown again before its fade was done: it starts over.
    now.getAnimations({ subtree: true }).forEach((a) => a.cancel());
    play(now, [POP]);
    const leave = old.animate(LEAVE.keyframes, LEAVE.options);
    leave.finished.then(
      () => old.getAnimations({ subtree: true }).forEach((a) => a.cancel()),
      () => {},
    );
  }, [svg, pose]);
}

/** Plays a pose's idle, blinks and act while `running`, and — with
 *  `reacts` — its hop and jump at the pointer. */
function usePoseMotion(svg: RefObject<SVGSVGElement | null>, pose: string, running: boolean, reacts: boolean) {
  useEffect(() => {
    const root = svg.current;
    const group = root?.querySelector(`[data-pose="${pose}"]`);
    if (!root || !group || !running) return;
    const name = pose as PoseName;
    const timers: number[] = [];
    const later = (fn: () => void, ms: number) => timers.push(window.setTimeout(fn, ms));
    play(group, idle(name));
    if (BLINKS.has(name)) {
      const blink = () => {
        play(group, [BLINK]);
        if (doubleBlink(Math.random())) later(() => play(group, [BLINK]), 280);
        later(blink, blinkGap(Math.random()));
      };
      later(blink, blinkGap(Math.random()));
    }
    const own = act(name);
    if (own) {
      const burst = () => {
        play(group, own.moves);
        later(burst, lengthOf(own.moves) + own.rest[0] + Math.random() * (own.rest[1] - own.rest[0]));
      };
      later(burst, own.first);
    }
    // A hover makes it hop, unless it is already hopping.
    let until = 0;
    const hop = () => {
      if (performance.now() < until || name === 'cheer' || name === 'sleep') return;
      until = performance.now() + lengthOf(HOP);
      play(group, HOP);
    };
    // A click or tap makes it jump, over whatever it was doing.
    const jump = () => {
      until = performance.now() + lengthOf(JUMP);
      play(group, JUMP);
    };
    if (reacts) {
      root.addEventListener('pointerenter', hop);
      root.addEventListener('click', jump);
    }
    return () => {
      timers.forEach(clearTimeout);
      root.removeEventListener('pointerenter', hop);
      root.removeEventListener('click', jump);
      // A pose fading out keeps moving until its fade is done.
      if (group.getAnimations().some((a) => a.id === 'leave')) return;
      group.getAnimations({ subtree: true }).forEach((a) => a.cancel());
    };
  }, [svg, pose, running, reacts]);
}

/** Its eyes follow the pointer while `running`: toward it, further the
 *  further off it is (all the way from LOOK_REACH px), and back to the
 *  middle once it leaves the page. */
function useLook(svg: RefObject<SVGSVGElement | null>, running: boolean) {
  useEffect(() => {
    const root = svg.current;
    if (!root || !running) return;
    let at: { x: number; y: number } | null = null;
    let raf = 0;
    const turn = (el: SVGGElement, x: number, y: number) => {
      el.style.transform = x || y ? `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)` : '';
    };
    const aim = () => {
      raf = 0;
      root.querySelectorAll<SVGGElement>('[data-sq="look"]').forEach((look) => {
        const glint = look.querySelector<SVGGElement>('[data-sq="glint"]');
        let x = 0, y = 0;
        if (at) {
          const r = look.getBoundingClientRect();
          const dx = at.x - (r.left + r.width / 2), dy = at.y - (r.top + r.height / 2);
          const d = Math.hypot(dx, dy);
          const k = d > 1 ? Math.min(1, d / LOOK_REACH) / d : 0;
          [x, y] = [dx * k * LOOK[0], dy * k * LOOK[1]];
        }
        turn(look, x, y);
        if (glint) turn(glint, x * GLINT, y * GLINT);
      });
    };
    const follow = (e: PointerEvent) => {
      at = { x: e.clientX, y: e.clientY };
      if (!raf) raf = requestAnimationFrame(aim);
    };
    const away = () => {
      at = null;
      if (!raf) raf = requestAnimationFrame(aim);
    };
    window.addEventListener('pointermove', follow, { passive: true });
    window.addEventListener('pointerdown', follow, { passive: true });
    document.documentElement.addEventListener('pointerleave', away);
    window.addEventListener('blur', away);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('pointermove', follow);
      window.removeEventListener('pointerdown', follow);
      document.documentElement.removeEventListener('pointerleave', away);
      window.removeEventListener('blur', away);
      root.querySelectorAll<SVGGElement>('[data-sq="look"], [data-sq="glint"]').forEach((el) => turn(el, 0, 0));
    };
  }, [svg, running]);
}

export function Squirrel<P extends PoseName>({
  pose,
  poses,
  className,
  centred = false,
  shadow = true,
  reacts = true,
  testId = 'squirrel',
}: {
  /** The pose shown. */
  pose: P;
  /** Every pose this squirrel may show, each from its own file (poses/). */
  poses: Partial<Record<PoseName, Pose>> & Record<P, Pose>;
  className?: string;
  /** Its body, not its tail, in the middle of its box. */
  centred?: boolean;
  /** Its shadow on the ground; off where it peeks over an edge. */
  shadow?: boolean;
  /** A hover hops it and a click jumps it. Off where that bounce is in the
   *  way: it keeps its idle and its look, and takes no pointer at all. */
  reacts?: boolean;
  testId?: string;
}) {
  const svg = useRef<SVGSVGElement>(null);
  const id = useId().replace(/:/g, '');
  const running = useOnScreenMotion(svg);
  usePoseChange(svg, pose, running);
  usePoseMotion(svg, pose, running, reacts);
  useLook(svg, running);
  const entries = Object.entries(poses) as [PoseName, Pose][];
  const frame = frameOf(
    entries.map(([, p]) => p),
    centred,
  );
  return (
    <svg
      ref={svg}
      aria-hidden
      focusable="false"
      viewBox={frame.join(' ')}
      className={cn('block overflow-visible', reacts ? 'cursor-pointer' : 'pointer-events-none', className)}
      style={{ aspectRatio: `${frame[2]} / ${frame[3]}` }}
      data-testid={testId}
      data-state={pose}
    >
      {entries.map(([name, art]) => (
        <PoseArt key={name} name={name} pose={art} shown={name === pose} maskId={`${id}-${name}`} shadow={shadow} />
      ))}
    </svg>
  );
}
