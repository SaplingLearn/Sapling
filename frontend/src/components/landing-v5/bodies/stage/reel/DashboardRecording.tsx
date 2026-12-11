'use client';

/**
 * Maya's Sapling (lib/landing/dashboardDemo) in the app's own pieces, played
 * like a screen recording of a student using it (./script): the app's frame
 * with its sidebar (components/SideNav) and, in its page, the dashboard
 * stage with its greeting, its knowledge graph, the streak, today's plan
 * and the courses. A pointer goes to Eigenvalues, clicks it, reads the card
 * that opens and presses its Learn; the page becomes the Tutor on that
 * concept (the Tutor's own sidebar, components/learn/tutor/TutorSidebar,
 * beside the app's chat panel, ../StageTutor, on a recorded session) and
 * the app's sidebar marks Tutor; the reply arrives and the picture stays
 * there about two seconds; then the pointer goes to the
 * sidebar, which opens under it as it does in the app, presses Dashboard,
 * and is back where it started, over today's plan.
 *
 * Nothing is faked: the pointer's hover and click are events on the graph's
 * own nodes, the card's own Learn and the sidebar's own links, so the graph
 * lights a concept's neighbours, the card peeks and opens, the rail opens
 * and marks where it is, and today's plan answers, exactly as they do in
 * the app. Only the going is the recording's: a press that would change the
 * route changes the recording's screen instead (StageRecording `navigate`,
 * NavRecording), so the landing page never leaves. No request leaves
 * either: the sample's history is handed to the cards, the tutor's session
 * is a recording that says so, and nothing is written to this device.
 *
 * The window is laid out at a laptop's size and scaled to the frame (vector,
 * so it is crisp at any size), and the cards are drawn inside it. A frame
 * too narrow to show it whole (a phone's) shows a part of it at a readable
 * size instead, and that picture follows the pointer (./camera).
 * Nothing in it can be reached or clicked (inert): it is a picture, named as
 * one. `run` says what it does: "play" plays, "pause" holds where it is, and
 * "off" (off screen, or reduced motion) puts it back at its start, at rest.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { CourseProgressRow } from '@/components/dashboard/CourseProgressRow';
import { renderHeroBlock } from '@/components/dashboard/DashboardHero';
import { DashboardStage, type StageRecording } from '@/components/dashboard/DashboardStage';
import { getWeekDays, relativeTime } from '@/components/dashboard/dashboardModel';
import { DashboardActions, TodayColumn } from '@/components/dashboard/TodayColumn';
import { useCourseFocus } from '@/components/dashboard/useCourseFocus';
import { courseProgressFor } from '@/components/graph/CoursesKey';
import { SideNav, type NavRecording } from '@/components/SideNav';
import { cn } from '@/lib/cn';
import { TutorSidebar } from '@/components/learn/tutor/TutorSidebar';
import { DEMO_GREETING, DEMO_OPENED_CHAT, DEMO_OPENED_COURSE, DEMO_QUOTE, DEMO_STUDENT, dashboardDemo } from '@/lib/landing/dashboardDemo';
import { StageTutor } from '../StageTutor';
import { cameraAt, follow, homeFor, lensFor, reframe, sameLens, shiftFor, showsFoot, type Head, type Lens, type Rows, type Shot } from './camera';
import { BEATS, REEL_LENGTH, SCREEN_PATH, actsBetween, beatAt, clockAfter, hoverable, screenFor, type Act, type Screen, type Spot } from './script';

export type RecordingRun = 'play' | 'pause' | 'off';

/* The window is a laptop's, 1368 by 912 (camera PAGE, and the window's
   classes). The sidebar's rail takes 64 px and the frame 8 px round the
   page, which leaves the dashboard 1296 by 896, tall enough for the cards'
   column to show whole. */

export const DASHBOARD_LABEL =
  "A recording of a student using Sapling: the dashboard with a seven-day streak, today's plan, four courses and the knowledge map; a click on Eigenvalues opens its card, Learn opens the tutor on it, and the sidebar goes back to the dashboard.";

const still = () => {};

interface Point {
  x: number;
  y: number;
}

/** Where the pointer rests: the open middle of the graph, below its
 *  clusters. A following picture's home stops short of it (a phone's shows
 *  the window's left 560 px), so there each take opens with the camera
 *  going from the greeting to the pointer, which stands it where the
 *  concept's card will open whole. Resting inside the home picture was
 *  tried: the camera then came to the concept along the top row, and held
 *  the greeting cut in half over a card cut at its foot. */
const REST: Point = { x: 714, y: 608 };

/** The screen not on show: laid out, unseen. Hidden alone was not enough:
 *  a control whose own transition covers every property (the tutor's New
 *  plan, New chat and All, 0.14 s) stays visible until that transition
 *  ends, so for a quarter of a second after the sidebar's press they stood
 *  over the dashboard's greeting. Opacity is the whole screen's and has no
 *  transition, so nothing of it outlasts the press. */
const UNSEEN = 'invisible opacity-0';

/** What stands on the stage's foot: the graph's key (the count of concepts
 *  and the tiers, lower left) and its bar (search and zoom, lower right). A
 *  picture that does not reach the foot (camera: showsFoot) shows them only
 *  cut: under the concept's card the key was cut in half at the picture's
 *  left edge for as long as the card was open. So that picture goes without
 *  them. */
const NO_FOOT = '[&_section:has(>[data-testid=dashboard-stage-key])]:invisible [&_[data-testid=dashboard-stage-bar]]:invisible';

/** The element a spot is on, in the window (the cards are drawn inside it). */
function elementOf(page: HTMLElement, spot: Spot): Element | null {
  switch (spot.kind) {
    case 'node':
      return page.querySelector(`[data-testid="graph-node"][data-node-id="${spot.id}"] [data-testid="graph-node-circle"]`);
    case 'quizzes':
      return page.querySelector('[data-testid="stage-concept-card-quizzes"] ul');
    case 'learn':
      return page.querySelector('[data-testid="tree-node-action-teach"]');
    case 'reply':
      return page.querySelector('[data-reel-screen="tutor"] [role="log"]');
    case 'rail':
    case 'nav':
      return page.querySelector(`[data-app-sidenav] a[href="${spot.href}"][data-testid^="nav-link-"]`);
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
  learn: { x: 0.5, y: 0.55 },
  reply: { x: 0.6, y: 0.66 },
  // The closed rail's row is its icon; the open one's, icon then name.
  rail: { x: 0.5, y: 0.5 },
  nav: { x: 0.36, y: 0.56 },
  plan: { x: 0.42, y: 0.42 },
};

/** The window's drawn size over its own, across and down: the lens's zoom
 *  and, while the frame is still leaning into place (useReel scales and
 *  tilts it until it stands 15% down the window), the frame's own. By the
 *  zoom alone a spot was read up to a tenth short while the frame leaned.
 *  The zoom where the window has no drawn size to read. */
function drawnScale(page: HTMLElement, box: DOMRect, zoom: number): Point {
  return {
    x: page.offsetWidth > 0 && box.width > 0 ? box.width / page.offsetWidth : zoom,
    y: page.offsetHeight > 0 && box.height > 0 ? box.height / page.offsetHeight : zoom,
  };
}

/** A spot's place in page px; null when it is not on the page (a card a
 *  visitor's click closed). */
function pointOf(page: HTMLElement, spot: Spot, scale: number): Point | null {
  if (spot.kind === 'rest') return REST;
  const el = elementOf(page, spot);
  if (!el) return null;
  const box = page.getBoundingClientRect();
  const by = drawnScale(page, box, scale);
  const r = el.getBoundingClientRect();
  const aim = AIM[spot.kind];
  return { x: (r.left + r.width * aim.x - box.left) / by.x, y: (r.top + r.height * aim.y - box.top) / by.y };
}

/** The beat the pointer is on, the glide it is making and where it is; and,
 *  for a camera, the middle of the pane this beat is read in (the tutor's
 *  conversation), when it has one. */
interface Glide {
  beat: number;
  from: Point;
  to: Point;
  here: Point;
  pane: number | null;
  /** How deep the page's head is (the dashboard's greeting and quote), in
   *  page px; null on a screen without one. */
  head: Head | null;
  /** What the spot's rows stand in, for a shot that shows it whole. */
  rows: Rows[] | null;
}

const atRest = (): Glide => ({ beat: -1, from: REST, to: REST, here: REST, pane: null, head: null, rows: null });

/** The middle (across, page px) of the pane a spot is read in: the tutor's
 *  conversation for its reply, the cards' column for a row of today's plan
 *  (the row is as wide as its column). Null when the camera just follows
 *  the pointer there. */
function paneOf(page: HTMLElement, spot: Spot, scale: number): number | null {
  const pane = spot.kind === 'reply' ? page.querySelector('[data-reel-chat]') : spot.kind === 'plan' ? elementOf(page, spot) : null;
  if (!pane) return null;
  const box = page.getBoundingClientRect();
  const r = pane.getBoundingClientRect();
  return (r.left + r.width / 2 - box.left) / drawnScale(page, box, scale).x;
}

/** How deep the head of the screen on show is (page px): the dashboard's
 *  greeting and quote. Null on the tutor, which has none. */
function headOf(page: HTMLElement, scale: number): Head | null {
  const head = page.querySelector('[data-reel-screen]:not(.invisible) [data-reel-head]');
  if (!head) return null;
  const box = page.getBoundingClientRect();
  const r = head.getBoundingClientRect();
  const drawn = drawnScale(page, box, scale);
  return { foot: (r.bottom - box.top) / drawn.y, right: (r.right - box.left) / drawn.x };
}
/** What a spot's rows stand in, the largest first (today's plan is one of
 *  the cards in the column beside the graph: the column, then the plan's
 *  own card): each one's top and foot on the page. */
const ROWS_IN = ['[data-testid="dashboard-stage-panels"]', '[data-testid="dashboard-plan"]'];
function rowsOf(page: HTMLElement, spot: Spot, scale: number): Rows[] | null {
  const row = spot.kind === 'plan' ? elementOf(page, spot) : null;
  if (!row) return null;
  const box = page.getBoundingClientRect();
  const drawn = drawnScale(page, box, scale).y;
  return ROWS_IN.flatMap((within) => {
    const r = row.closest(within)?.getBoundingClientRect();
    return r ? [[(r.top - box.top) / drawn, (r.bottom - box.top) / drawn] as Rows] : [];
  });
}

/** What the camera frames on this beat (./camera). */
function shotFor(g: Glide): Shot {
  if (BEATS[g.beat].to.kind === 'rest') return { kind: 'home' };
  const head = g.head ?? undefined;
  return g.pane === null ? { kind: 'pointer', at: g.here, head } : { kind: 'pane', middle: g.pane, at: g.here, head, rows: g.rows ?? undefined };
}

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
 *  Nodes listen for pointer events and plan rows for mouse events. The
 *  sidebar listens for both: its rail opens when the pointer comes in off
 *  the page (`rail`) and closes when it goes back (`nav`, left); a row
 *  lights on the mouse (`nav`). Going from the rail to a row never leaves
 *  the sidebar, so it tells the rail nothing. Off a concept or a plan row
 *  the pointer is on the dashboard's stage. */
function hover(page: HTMLElement, spot: Spot, on: boolean) {
  const el = elementOf(page, spot);
  const side = spot.kind === 'rail' || spot.kind === 'nav';
  const other = page.querySelector(side ? '[data-reel-panel]' : '[data-testid="dashboard-stage"]');
  if (!el || !other) return;
  if (spot.kind === 'rail' && !on) return;
  const [from, to] = on ? [other, el] : [el, other];
  const init = { bubbles: true, relatedTarget: to };
  const pointer = spot.kind === 'node' || spot.kind === 'rail' || (spot.kind === 'nav' && !on);
  const mouse = spot.kind === 'plan' || spot.kind === 'nav';
  if (pointer) from.dispatchEvent(new PointerEvent('pointerout', init));
  if (mouse) from.dispatchEvent(new MouseEvent('mouseout', init));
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
  // How the frame shows the window: all of it, scaled to the frame, or (a
  // phone's frame) a part of it that follows the pointer (./camera).
  const [lens, setLens] = useState<Lens>(() => lensFor(0, 0));
  const scale = lens.zoom;
  // Where the cards are drawn: a layer of the page, so they scale with it.
  const [cards, setCards] = useState<HTMLDivElement | null>(null);
  // A fresh take remounts the stage: nothing open, nothing hovered.
  const [take, setTake] = useState(0);
  // The screen in the page, and how many times the dashboard has been left:
  // coming back to it is a fresh page, as it is in the app.
  const [screen, setScreen] = useState<Screen>('dashboard');
  const [left, setLeft] = useState(0);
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
      setScreen('dashboard');
    }
  }
  // Seconds into the reel and the pointer's glide; kept across a pause.
  const time = useRef(0);
  const glide = useRef<Glide>(atRest());
  // Whether the greeting has typed itself (for the tick), and how long the
  // first beat has waited for it (script's clockAfter).
  const typed = useRef(greeted);
  const waited = useRef(0);
  useEffect(() => {
    typed.current = greeted;
  }, [greeted]);
  const camera = useRef(cameraAt(homeFor(lens)));

  const [nowMs] = useState(() => Date.now());
  const demo = useMemo(() => dashboardDemo(nowMs), [nowMs]);
  const focus = useCourseFocus();
  // A press that would change the route changes the screen instead.
  const navigate = useCallback((href: string) => {
    const next = screenFor(href);
    if (!next) return;
    // Leaving the dashboard (the only way to another screen is from it).
    if (next !== 'dashboard') setLeft((n) => n + 1);
    setScreen(next);
  }, []);
  const recording = useMemo<StageRecording>(
    () => ({ history: { attempts: demo.attempts, quizSessions: [], sessions: demo.sessions, ensure: still }, cardContainer: cards, navigate }),
    [demo, cards, navigate],
  );
  const nav = useMemo<NavRecording>(() => ({ pathname: SCREEN_PATH[screen], userName: DEMO_STUDENT, onNavigate: navigate }), [screen, navigate]);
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

  // The lens: the frame's size against the window's.
  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    const measure = () => {
      const next = lensFor(el.clientWidth, el.clientHeight);
      setLens((was) => (sameLens(was, next) ? was : next));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // A new take starts the reel and the pointer over, at rest.
  useLayoutEffect(() => {
    time.current = 0;
    waited.current = 0;
    glide.current = atRest();
  }, [take]);

  // The pointer's place at rest and its size (the reel moves it).
  useLayoutEffect(() => {
    const el = pointer.current;
    if (!el) return;
    if (glide.current.beat < 0) el.style.setProperty('translate', `${REST.x}px ${REST.y}px`);
    el.style.setProperty('scale', pointerSize(scale).toFixed(3));
  }, [scale, take]);

  // The camera's place: home at rest, where it was (kept inside the window)
  // when the frame is resized under way. A frame that shows the whole
  // window has no camera.
  useLayoutEffect(() => {
    const el = page.current;
    if (!el) return;
    if (!lens.follows) {
      el.style.removeProperty('translate');
      return;
    }
    if (glide.current.beat < 0) camera.current = cameraAt(homeFor(lens));
    else reframe(camera.current, lens);
    el.style.setProperty('translate', shiftFor(lens, camera.current.at));
  }, [lens, take]);

  useEffect(() => {
    const el = page.current;
    const arrow = pointer.current;
    if (run !== 'play' || !el || !arrow || !scale) return;
    let raf = 0;
    let last = performance.now();
    const g = glide.current;
    const size = pointerSize(scale);
    // Under way already (the frame changed size: a phone turned, or the
    // reel was paused): the beat's spot and its pane are where this layout
    // puts them, not where the last one did.
    if (g.beat >= 0) {
      g.to = pointOf(el, BEATS[g.beat].to, scale) ?? g.to;
      g.pane = lens.follows ? paneOf(el, BEATS[g.beat].to, scale) : null;
      g.head = lens.follows ? headOf(el, scale) : null;
      g.rows = lens.follows ? rowsOf(el, BEATS[g.beat].to, scale) : null;
    }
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
      // A picture of the whole window never leaves the greeting: no wait.
      const clock = clockAfter(time.current, dt, { typed: typed.current || !lens.follows, waited: waited.current });
      waited.current = clock.waited;
      const next = clock.time;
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
        g.pane = lens.follows ? paneOf(el, BEATS[g.beat].to, scale) : null;
        g.head = lens.follows ? headOf(el, scale) : null;
        g.rows = lens.follows ? rowsOf(el, BEATS[g.beat].to, scale) : null;
      }
      g.here = along(g.from, g.to, at.along);
      arrow.style.setProperty('translate', `${g.here.x.toFixed(1)}px ${g.here.y.toFixed(1)}px`);
      arrow.style.setProperty('scale', (size * (1 - 0.14 * at.press)).toFixed(3));
      if (lens.follows) {
        follow(camera.current, lens, shotFor(g), dt);
        el.style.setProperty('translate', shiftFor(lens, camera.current.at));
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [run, scale, lens, take]);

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
      {/* A layer of its own while the camera follows: the tick writes
          `translate` from script every frame, which the browser does not
          promote by itself, and without a layer each frame would repaint
          the whole app window under it. Not on the whole-window picture,
          which never moves. */}
      <div
        ref={page}
        inert
        data-reel-window
        className={cn('absolute left-0 top-0 flex h-[912px] w-[1368px] origin-top-left flex-row bg-sidenav-bg', lens.follows && 'will-change-[translate]', lens.follows && !showsFoot(lens) && NO_FOOT)}
        style={{ transform: `scale(${scale})`, visibility: scale ? undefined : 'hidden' }}
      >
        <SideNav recording={nav} />
        {/* The page, as the app's frame holds it (ShellFrame): one rounded
            panel inside the sidebar's colour. Both screens stay laid out;
            the one not shown is unseen. */}
        <div data-reel-panel className="relative my-2 mr-2 min-w-0 flex-1 overflow-hidden rounded-md bg-bg">
        <div data-reel-screen="dashboard" className={cn('absolute inset-0 flex flex-col', screen !== 'dashboard' && UNSEEN)}>
        <DashboardStage
          key={`${take}-${left}`}
          hero={<div key={greet} data-reel-head>{hero}</div>}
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
        </div>
        {/* The Tutor as the app lays it out: its own sidebar (New plan and
            New chat, the courses, the plans in progress, the recent chats,
            the one just opened marked), then the conversation. */}
        <div data-reel-screen="tutor" className={cn('absolute inset-0 flex flex-row bg-bg-panel', screen !== 'tutor' && UNSEEN)}>
          <TutorSidebar
            courses={demo.courses}
            courseId={null}
            plans={demo.tutor.plans}
            chats={demo.tutor.chats}
            currentChatId={DEMO_OPENED_CHAT}
            query=""
            setQuery={still}
            newDisabled={false}
            showNew
            onNewPlan={still}
            onNewChat={still}
            onCourse={still}
            onPlan={still}
            onPlans={still}
            onChat={still}
            onAllChats={still}
            onHide={still}
          />
          {/* A following frame shows a part of the window: there the
              conversation is laid out as wide as that part, so its lines
              are read whole (it is a container, and sets itself narrow as
              it does in a narrow window). */}
          <div data-reel-chat className="flex min-h-0 min-w-0 flex-1 flex-col" style={lens.follows ? { maxWidth: Math.round(lens.w) } : undefined}>
            <StageTutor key={`${take}-${left}`} run={screen === 'tutor' && run === 'play'} finished={false} course={DEMO_OPENED_COURSE} picture />
          </div>
        </div>
        </div>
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
