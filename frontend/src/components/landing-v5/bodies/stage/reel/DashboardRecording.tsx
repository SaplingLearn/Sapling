'use client';

/**
 * Maya's dashboard (lib/landing/dashboardDemo) in the app's own pieces,
 * played like a screen recording of a student using it (./script): the
 * dashboard stage with its greeting, its knowledge graph, the streak,
 * today's plan and the courses, and a pointer that goes to Recursion,
 * clicks it, reads the card that opens, closes it, peeks at Eigenvalues and
 * goes over to today's plan.
 *
 * Nothing is faked: the pointer's hover and click are events on the graph's
 * own nodes and the card's own Close, so the graph lights a concept's
 * neighbours, the card peeks and opens, and today's plan answers, exactly
 * as they do in the app. No request leaves: the sample's history is handed
 * to the cards, and nothing is written to this device (StageRecording).
 *
 * The page is laid out at a laptop's size and scaled to the frame (vector,
 * so a phone's small copy is crisp), and the cards are drawn inside it.
 * Nothing in it can be reached or clicked (inert): it is a picture, named as
 * one. `run` says what it does: "play" plays, "pause" holds where it is, and
 * "off" (off screen, or reduced motion) puts it back at its start, at rest.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { CourseProgressRow } from '@/components/dashboard/CourseProgressRow';
import { renderHeroBlock } from '@/components/dashboard/DashboardHero';
import { DashboardStage, type StageRecording } from '@/components/dashboard/DashboardStage';
import { getWeekDays, relativeTime } from '@/components/dashboard/dashboardModel';
import { DashboardActions, TodayColumn } from '@/components/dashboard/TodayColumn';
import { useCourseFocus } from '@/components/dashboard/useCourseFocus';
import { courseProgressFor } from '@/components/graph/CoursesKey';
import { DEMO_GREETING, DEMO_QUOTE, dashboardDemo } from '@/lib/landing/dashboardDemo';
import { BEATS, REEL_LENGTH, actsBetween, beatAt, hoverable, type Act, type Spot } from './script';

export type RecordingRun = 'play' | 'pause' | 'off';

/** The page's width: a laptop's window, 1296 by 864 (the page's classes),
 *  tall enough for the cards' column to show whole. */
const PAGE_W = 1296;

export const DASHBOARD_LABEL =
  "A recording of a student's Sapling dashboard: a seven-day streak, today's plan, four courses and the knowledge map, where a click on Recursion opens its card.";

const still = () => {};

interface Point {
  x: number;
  y: number;
}

/** Where the pointer rests: the open middle of the graph, below its
 *  clusters. */
const REST: Point = { x: 650, y: 600 };

/** The element a spot is on, in the page (the cards are drawn inside it). */
function elementOf(page: HTMLElement, spot: Spot): Element | null {
  switch (spot.kind) {
    case 'node':
      return page.querySelector(`[data-testid="graph-node"][data-node-id="${spot.id}"] [data-testid="graph-node-circle"]`);
    case 'quizzes':
      return page.querySelector('[data-testid="stage-concept-card-quizzes"] ul');
    case 'close':
      return page.querySelector('[data-testid="stage-concept-card"] button[aria-label="Close"]');
    case 'plan':
      return page.querySelector(`[data-testid="${spot.testId}"]`);
    default:
      return null;
  }
}

/** Where on its element the pointer lands, as a share of its box: a row's
 *  words, not its middle. */
const AIM: Record<Spot['kind'], Point> = {
  rest: { x: 0.5, y: 0.5 },
  node: { x: 0.5, y: 0.5 },
  quizzes: { x: 0.34, y: 0.4 },
  close: { x: 0.5, y: 0.5 },
  plan: { x: 0.42, y: 0.42 },
};

/** A spot's place in page px; null when it is not on the page (a card a
 *  visitor's click closed). */
function pointOf(page: HTMLElement, spot: Spot, scale: number): Point | null {
  if (spot.kind === 'rest') return REST;
  const el = elementOf(page, spot);
  if (!el) return null;
  const box = page.getBoundingClientRect();
  const r = el.getBoundingClientRect();
  const aim = AIM[spot.kind];
  return { x: (r.left + r.width * aim.x - box.left) / scale, y: (r.top + r.height * aim.y - box.top) / scale };
}

/** The beat the pointer is on, the glide it is making and where it is. */
interface Glide {
  beat: number;
  from: Point;
  to: Point;
  here: Point;
}

const atRest = (): Glide => ({ beat: -1, from: REST, to: REST, here: REST });

/** The pointer's size over the page's: bigger on a small frame, so it can
 *  be followed on a phone. */
const pointerSize = (scale: number) => (scale ? Math.min(2.2, Math.max(1, 0.85 / Math.sqrt(scale))) : 1);

/** A hand's path between two points bows a little to one side. */
function along(a: Point, b: Point, p: number): Point {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const bow = 0.1;
  const c = { x: (a.x + b.x) / 2 + dy * bow, y: (a.y + b.y) / 2 - dx * bow };
  const q = 1 - p;
  return { x: q * q * a.x + 2 * q * p * c.x + p * p * b.x, y: q * q * a.y + 2 * q * p * c.y + p * p * b.y };
}

/** The pointer entering (`on`) or leaving a spot, as the browser tells
 *  React: one `out` event from the element left, naming the one entered.
 *  Nodes listen for pointer events, plan rows for mouse events. */
function hover(page: HTMLElement, spot: Spot, on: boolean) {
  const el = elementOf(page, spot);
  const stage = page.querySelector('[data-testid="dashboard-stage"]');
  if (!el || !stage) return;
  const [from, to] = on ? [stage, el] : [el, stage];
  const init = { bubbles: true, relatedTarget: to };
  from.dispatchEvent(spot.kind === 'node' ? new PointerEvent('pointerout', init) : new MouseEvent('mouseout', init));
}

function click(page: HTMLElement, spot: Spot) {
  elementOf(page, spot)?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
}

/** The pointer's arrow, drawn at page scale. */
function Arrow() {
  return (
    <svg aria-hidden width="20" height="28" viewBox="0 0 20 28" className="block overflow-visible [filter:drop-shadow(0_1.5px_2px_rgb(0_0_0/0.35))]">
      <path d="M2 2 L2 22.5 L7.1 17.6 L10.6 25.6 L14 24.1 L10.5 16.3 L17.4 16.3 Z" className="fill-text stroke-bg-panel" strokeWidth="1.6" strokeLinejoin="round" />
    </svg>
  );
}

export function DashboardRecording({ run }: { run: RecordingRun }) {
  const root = useRef<HTMLDivElement>(null);
  const page = useRef<HTMLDivElement>(null);
  const pointer = useRef<HTMLDivElement>(null);
  const ring = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0);
  // Where the cards are drawn: a layer of the page, so they scale with it.
  const [cards, setCards] = useState<HTMLDivElement | null>(null);
  // A fresh take remounts the stage: nothing open, nothing hovered.
  const [take, setTake] = useState(0);
  // The greeting types itself again each time the recording starts.
  const [greet, setGreet] = useState(0);
  const [greeted, setGreeted] = useState(false);
  // Whether it has played since its last start (mounted playing, it has),
  // and `run` last time.
  const [started, setStarted] = useState(run === 'play');
  const [was, setWas] = useState(run);
  if (run !== was) {
    setWas(run);
    if (run === 'play' && !started) {
      // A start from rest: the greeting types again.
      setStarted(true);
      setGreeted(false);
      setGreet((g) => g + 1);
    } else if (run === 'off' && started) {
      // Stopped for good (off screen): back to the start.
      setStarted(false);
      setTake((k) => k + 1);
    }
  }
  // Seconds into the reel and the pointer's glide; kept across a pause.
  const time = useRef(0);
  const glide = useRef<Glide>(atRest());

  const [nowMs] = useState(() => Date.now());
  const demo = useMemo(() => dashboardDemo(nowMs), [nowMs]);
  const focus = useCourseFocus();
  const recording = useMemo<StageRecording>(
    () => ({ history: { attempts: demo.attempts, sessions: demo.sessions, ensure: still }, cardContainer: cards }),
    [demo, cards],
  );
  const view = useMemo(() => {
    const today = new Date(nowMs);
    const code = new Map(demo.courses.map((c) => [c.course_id, c.course_code]));
    return {
      today,
      weekDays: getWeekDays(today),
      courseLabel: (id: string | null | undefined) => (id ? code.get(id) ?? null : null),
      relTime: (iso: string | null | undefined) => relativeTime(iso, nowMs),
      rows: courseProgressFor(demo.courses, demo.nodes).map((entry) => <CourseProgressRow key={entry.course.course_id} entry={entry} spacing={0} />),
    };
  }, [demo, nowMs]);

  // The page's scale: the frame's width over the page's.
  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    const measure = () => setScale(el.clientWidth / PAGE_W);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // A new take starts the reel and the pointer over, at rest.
  useLayoutEffect(() => {
    time.current = 0;
    glide.current = atRest();
  }, [take]);

  // The pointer's place at rest and its size (the reel moves it).
  useLayoutEffect(() => {
    const el = pointer.current;
    if (!el) return;
    if (glide.current.beat < 0) el.style.setProperty('translate', `${REST.x}px ${REST.y}px`);
    el.style.setProperty('scale', pointerSize(scale).toFixed(3));
  }, [scale, take]);

  useEffect(() => {
    const el = page.current;
    const arrow = pointer.current;
    if (run !== 'play' || !el || !arrow || !scale) return;
    let raf = 0;
    let last = performance.now();
    const g = glide.current;
    const size = pointerSize(scale);
    const act = (a: Act) => {
      const spot = BEATS[a.beat].to;
      if (a.kind === 'click') {
        click(el, spot);
        ring.current?.style.setProperty('translate', `${g.here.x}px ${g.here.y}px`);
        ring.current?.animate?.([{ scale: 0.3, opacity: 0.55 }, { scale: 1, opacity: 0 }], { duration: 460, easing: 'cubic-bezier(0.2, 0, 0, 1)' });
      } else if (hoverable(spot)) hover(el, spot, a.kind === 'enter');
    };
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const next = time.current + dt;
      if (next >= REEL_LENGTH) {
        actsBetween(time.current, REEL_LENGTH).forEach(act);
        time.current = next - REEL_LENGTH;
        actsBetween(0, time.current).forEach(act);
      } else {
        actsBetween(time.current, next).forEach(act);
        time.current = next;
      }
      const at = beatAt(time.current);
      if (at.beat !== g.beat) {
        // Setting off: from where the pointer is to where the beat goes,
        // read now (a card opened by the last click is in place by then).
        g.beat = at.beat;
        g.from = g.here;
        g.to = pointOf(el, BEATS[g.beat].to, scale) ?? g.here;
      }
      g.here = along(g.from, g.to, at.along);
      arrow.style.setProperty('translate', `${g.here.x.toFixed(1)}px ${g.here.y.toFixed(1)}px`);
      arrow.style.setProperty('scale', (size * (1 - 0.14 * at.press)).toFixed(3));
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [run, scale, take]);

  const hero = renderHeroBlock({
    centered: false,
    isMobile: false,
    greetingText: DEMO_GREETING,
    greetingDone: greeted,
    onGreetingDone: () => setGreeted(true),
    quote: DEMO_QUOTE,
  });

  return (
    <div ref={root} role="img" aria-label={DASHBOARD_LABEL} className="absolute inset-0 overflow-hidden [background:var(--surface-stage)]">
      <div
        ref={page}
        inert
        className="absolute left-0 top-0 flex h-[864px] w-[1296px] origin-top-left flex-col"
        style={{ transform: `scale(${scale})`, visibility: scale ? undefined : 'hidden' }}
      >
        <DashboardStage
          key={take}
          hero={<div key={greet}>{hero}</div>}
          actions={<DashboardActions navigate={still} />}
          suggest={null}
          panels={
            <TodayColumn
              sessions={demo.sessions}
              nodes={demo.nodes}
              assignments={demo.assignments}
              hasCourses
              stats={demo.stats}
              xpDays={demo.xpDays}
              today={view.today}
              weekDays={view.weekDays}
              nowMs={nowMs}
              courseLabel={view.courseLabel}
              relTime={view.relTime}
              navigate={still}
              openCourses={still}
              variant="stage"
              courseRows={view.rows}
            />
          }
          nodes={demo.nodes}
          edges={demo.edges}
          highlightId={undefined}
          focus={focus}
          conceptCount={demo.stats.total}
          courseCount={demo.courses.length}
          userId={null}
          reload={still}
          focusNodeId={null}
          recording={recording}
        />
        <div ref={setCards} />
        <div ref={ring} aria-hidden className="pointer-events-none absolute -left-6 -top-6 z-400 size-12 rounded-full border-2 border-text/40 opacity-0" />
        <div
          ref={pointer}
          aria-hidden
          className="pointer-events-none absolute left-0 top-0 z-400 origin-top-left"
        >
          <Arrow />
        </div>
      </div>
    </div>
  );
}
