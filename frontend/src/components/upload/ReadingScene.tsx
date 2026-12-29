"use client";
/**
 * ReadingScene: a file being read, and what it grows.
 *
 * On one side the student's own page, close up, on a small stack of paper; on
 * the other the course's small tree (`ConceptSprout`). Pages turn while the
 * file is read. When the concepts come back, a highlighter marks each one's
 * words where the file says them, and the words travel to their leaf. The
 * order and the timing are `lib/upload/readingScript`; this draws it.
 *
 * It claims nothing it does not know: the server reports stages, not pages,
 * so there is no "page 12", and a concept whose words are not in the file
 * grows without a page. A file with no pages to show is the tree alone.
 *
 * To a screen reader the pages are decoration: the tree is named, and its
 * caption is the live region that says what has been linked.
 */
import React from "react";

import { cn } from "@/lib/cn";
import type { PageBox, PdfPages } from "@/lib/pdf/openPdf";
import { PdfPage } from "@/components/pdf/PdfPage";
import {
  MAX_ZOOM, closeUp, fitSheet, readTo, sheetAspect, type Camera, type Size,
} from "@/lib/upload/readingCamera";
import {
  READ_MS, conceptKey, startReading, type ReadingScript, type ReadingStage, type Sheet,
} from "@/lib/upload/readingScript";
import { SPROUT_CENTRE, SPROUT_SLOTS, sproutConcepts, type SproutConcept } from "@/lib/upload/sprout";
import { usePrefersReducedMotion } from "@/lib/usePrefersReducedMotion";

import { ConceptSprout, FALLBACK_COLOR } from "./ConceptSprout";
import { LiftedWords, type Flight } from "./LiftedWords";
import styles from "./ReadingScene.module.css";

export interface ReadingSceneProps {
  /** The file's pages, or null for one with none to show: the tree is the picture. */
  pdf: PdfPages | null;
  course: { id: string; label: string; color: string | null };
  /** Already on this small tree at the start. */
  planted: string[];
  /** Null until the server names the concepts. */
  found: string[] | null;
  /** The server is still working. */
  active: boolean;
  /** Every found concept has landed. */
  onSettled?: () => void;
  /** Names the tree (`{testid}-caption`, `{testid}-concept`) and the pages (`{testid}-pages`). */
  testid?: string;
}

/**
 * The tree's concepts, in the order they arrived, so a leaf keeps its place
 * as others grow. `hold` keeps newcomers off while words are on their way to
 * the next free leaf.
 */
function useGrowth(planted: string[], landed: string[], hold: boolean): SproutConcept[] {
  const [groups, setGroups] = React.useState<string[][]>(() => [planted]);
  const known = new Set(groups.flat().map(conceptKey));
  const fresh = [...(hold ? [] : planted), ...landed].filter(n => !known.has(conceptKey(n)));
  if (fresh.length) setGroups([...groups, fresh]);

  // A name the server took back (the file failed, or was linked under another
  // name) leaves the tree.
  const here = new Set([...planted, ...landed].map(conceptKey));
  return sproutConcepts(groups.map((names, finishedSeq) => ({
    finishedSeq, concepts: names.filter(n => here.has(conceptKey(n))),
  })));
}

/** The room an element has, as it changes. */
function useRoom(ref: React.RefObject<HTMLElement | null>, watch: boolean): Size {
  const [room, setRoom] = React.useState<Size>({ width: 0, height: 0 });
  React.useLayoutEffect(() => {
    const el = ref.current;
    if (!watch || !el) return;
    const measure = () => setRoom({ width: el.clientWidth, height: el.clientHeight });
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref, watch]);
  return room;
}

function cameraFor(sheet: Sheet, size: Size): Camera {
  if (sheet.focus) return closeUp(sheet.focus, sheet.size, size);
  return sheet.reading ? readTo(sheet.size, size) : { x: 0, y: 0, scale: 1 };
}

function SheetView({ sheet, pdf, size, onDrawn }: {
  sheet: Sheet; pdf: PdfPages; size: Size; onDrawn: (id: number, ok: boolean) => void;
}) {
  const { x, y, scale } = cameraFor(sheet, size);
  return (
    <div className={cn(styles.sheet, styles[sheet.phase])} data-sheet={sheet.id} data-phase={sheet.phase}>
      <div
        className={styles.camera}
        style={{
          transform: `translate(${x}px, ${y}px) scale(${scale / MAX_ZOOM})`,
          transitionDuration: sheet.reading ? `${READ_MS}ms` : undefined,
        }}
      >
        <PdfPage
          pdf={pdf}
          page={sheet.page}
          width={Math.round(size.width * MAX_ZOOM)}
          boxes={sheet.marked && sheet.focus ? sheet.focus : undefined}
          onDrawn={ok => onDrawn(sheet.id, ok)}
        />
      </div>
    </div>
  );
}

/** Where a concept's leaf is on the page, from the tree's own drawing. */
function leafPoint(svg: SVGSVGElement | null | undefined, slot: number): { x: number; y: number } | null {
  const m = svg?.getScreenCTM?.();
  if (!m) return null;
  const at = SPROUT_SLOTS[slot] ?? SPROUT_CENTRE;
  return { x: m.a * at.x + m.c * at.y + m.e, y: m.b * at.x + m.d * at.y + m.f };
}

function flightFor(root: HTMLElement | null, sheet: number, boxes: PageBox[] | null, slot: number): Flight | null {
  const canvas = root?.querySelector<HTMLCanvasElement>(`[data-sheet="${sheet}"] canvas`);
  const leaf = leafPoint(root?.querySelector<SVGSVGElement>("figure svg"), slot);
  if (!root || !canvas || !leaf || !boxes?.length) return null;
  const own = root.getBoundingClientRect();
  const page = canvas.getBoundingClientRect();
  return {
    id: sheet,
    source: canvas,
    page: { x: page.left - own.left, y: page.top - own.top, width: page.width, height: page.height },
    boxes,
    to: { x: leaf.x - own.left, y: leaf.y - own.top },
  };
}

/** Runs the script over this file's pages, and holds what it has put on stage. */
function useReading({ pdf, found, active, onSettled }: ReadingSceneProps, still: boolean, root: React.RefObject<HTMLElement | null>) {
  const [sheets, setSheets] = React.useState<Sheet[]>([]);
  const [played, setPlayed] = React.useState<string[]>([]);
  const [flight, setFlight] = React.useState<Flight | null>(null);
  const [answer, setAnswer] = React.useState<{ key: string; times: number } | null>(null);

  // What the running script reads, always from the latest render.
  const latest = React.useRef({ found, active, onSettled, sheets, tree: [] as SproutConcept[] });
  const playedKeys = React.useRef(new Set<string>());
  const waiting = React.useRef(new Map<number, (ok: boolean) => void>());
  const script = React.useRef<ReadingScript | null>(null);
  // What the tree took while there were no pages: a PDF that opens after the
  // concepts came does not take them back to show them again.
  const alone = React.useRef<string[]>([]);

  React.useEffect(() => {
    latest.current = { ...latest.current, found, active, onSettled, sheets };
  });

  React.useEffect(() => {
    if (!pdf) return;
    const drawings = waiting.current;
    const keys = playedKeys.current;
    if (alone.current.length) {
      alone.current.forEach(n => keys.add(conceptKey(n)));
      setPlayed(alone.current);
      alone.current = [];
    }
    const stage: ReadingStage = {
      setSheets,
      drawn: id => new Promise(resolve => { drawings.set(id, resolve); }),
      lift(name, id) {
        const { tree, sheets: now } = latest.current;
        const at = tree.findIndex(c => c.key === conceptKey(name));
        const next = flightFor(root.current, id, now.find(s => s.id === id)?.focus ?? null, at < 0 ? tree.length : at);
        setFlight(next);
        return !!next;
      },
      land(names) {
        if (!names) { setPlayed([]); return; }
        // A concept already on the tree answers; a new one grows.
        const known = names.length === 1 && latest.current.tree.find(c => c.key === conceptKey(names[0]));
        if (known) setAnswer(a => ({ key: known.key, times: (a?.times ?? 0) + 1 }));
        setPlayed(p => [...p, ...names]);
      },
      clear: () => setFlight(null),
      settled: () => latest.current.onSettled?.(),
    };
    const running = startReading({
      pdf, stage, still, played: playedKeys.current, input: () => latest.current,
    });
    script.current = running;
    return () => {
      running.stop();
      script.current = null;
      drawings.clear();
      keys.clear();
      setSheets([]);
      setPlayed([]);
      setFlight(null);
    };
  }, [pdf, still, root]);

  const foundKey = found?.join("\n");
  React.useEffect(() => {
    if (pdf) {
      script.current?.wake();
      return;
    }
    // No pages to go through: the tree has them all at once.
    alone.current = latest.current.found ?? [];
    if (foundKey !== undefined) latest.current.onSettled?.();
  }, [pdf, foundKey, active]);

  const onDrawn = React.useCallback((id: number, ok: boolean) => {
    waiting.current.get(id)?.(ok);
    waiting.current.delete(id);
  }, []);

  const names = new Set(played.map(conceptKey));
  const landed = found?.filter(n => !pdf || names.has(conceptKey(n))) ?? [];
  const showTree = React.useCallback((tree: SproutConcept[]) => { latest.current.tree = tree; }, []);
  return { sheets, landed, flight, answer, onDrawn, showTree };
}

export function ReadingScene(props: ReadingSceneProps) {
  const { pdf, course, planted, found, active, testid } = props;
  const still = usePrefersReducedMotion();
  const root = React.useRef<HTMLDivElement>(null);
  const desk = React.useRef<HTMLDivElement>(null);
  const room = useRoom(desk, !!pdf);
  const { sheets, landed, flight, answer, onDrawn, showTree } = useReading(props, still, root);
  const tree = useGrowth(planted, landed, !!flight);
  React.useEffect(() => { showTree(tree); });

  // The first page sets the sheet's shape, and it keeps it.
  const [shape, setShape] = React.useState<{ pdf: PdfPages; aspect: number } | null>(null);
  if (pdf && sheets.length && shape?.pdf !== pdf) setShape({ pdf, aspect: sheetAspect(sheets[0].size) });
  const size = fitSheet(room, shape?.aspect ?? 1);

  const playing = landed.length < (found?.length ?? 0);
  const color = course.color || FALLBACK_COLOR;

  return (
    <div className="@container flex min-h-0 flex-auto flex-col">
      <div
        ref={root}
        className={cn("relative flex min-h-0 flex-auto flex-col", pdf && "gap-4 @2xl:grid @2xl:grid-cols-[minmax(0,3fr)_minmax(0,4fr)] @2xl:grid-rows-[minmax(0,1fr)] @2xl:gap-6")}
        style={{
          "--scene-colour": color,
          "--pdf-mark": `color-mix(in srgb, ${color} 55%, var(--bg-panel))`,
        } as React.CSSProperties}
      >
        {pdf && (
          <div key="pages" data-testid={testid ? `${testid}-pages` : undefined} className="flex h-48 min-h-0 flex-col gap-3 @2xl:h-auto">
            <div ref={desk} aria-hidden="true" className="relative grid min-h-0 flex-1 place-items-center">
              {size.width > 0 && shape?.pdf === pdf && (
                <div className={cn("absolute", styles.desk)} style={size}>
                  <span className={styles.under} />
                  <span className={styles.under} />
                  {sheets.map(s => (
                    <SheetView key={s.id} sheet={s} pdf={pdf} size={size} onDrawn={onDrawn} />
                  ))}
                  {active && !found && <span className={styles.band} />}
                </div>
              )}
            </div>
            <p className="m-0 text-center text-md text-text-dim">
              {pdf.pageCount} {pdf.pageCount === 1 ? "page" : "pages"}
            </p>
          </div>
        )}
        <ConceptSprout
          key="tree"
          courseLabel={course.label}
          courseId={course.id}
          courseColor={course.color}
          concepts={tree}
          active={active || playing}
          answer={answer}
          testid={testid}
        />
        {flight && <LiftedWords key={flight.id} flight={flight} />}
      </div>
    </div>
  );
}
