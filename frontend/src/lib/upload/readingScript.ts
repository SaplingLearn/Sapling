/**
 * What the reading graphic does, in order (ReadingScene draws it).
 *
 * Two parts. While the server has named nothing, the file's pages turn at a
 * calm pace. Once it names the concepts, each one in turn: go to the page
 * that says it, mark the words, carry them to the tree. A concept the file
 * does not say in so many words just grows, with no page pointed at.
 *
 * The script waits for the graphic, never the upload for the script: nothing
 * outside listens to it but `settled`.
 */
import type { PageBox, PdfPages, TextMatch } from "@/lib/pdf/openPdf";
import { MOTION } from "@/lib/designTokens";
import type { Size } from "./readingCamera";

const ms = (seconds: number) => Math.round(seconds * 1000);

/** How long a page is looked at before the next. */
export const READ_MS = 2600;
export const TURN_MS = ms(MOTION.duration.slow);
/** The words lift while the pen is finishing its stroke. */
export const SWEEP_MS = ms(MOTION.duration.slow * 0.75);
export const FLY_MS = ms(MOTION.duration.slower);
/** The leaf starts to grow as the words arrive, not after. */
export const LAND_AT_MS = ms(MOTION.duration.slower * 0.8);
/** One concept with no words to lift. */
export const GROW_MS = ms(MOTION.duration.slower);
/** A page slower than this to find or draw is not waited for. */
export const PATIENCE_MS = 1500;

export const conceptKey = (name: string) => name.trim().toLocaleLowerCase();

/** `waiting`: being drawn, out of sight. `leaving`/`arriving`: turning over the one below. */
export type SheetPhase = "waiting" | "resting" | "leaving" | "arriving";

export interface Sheet {
  id: number;
  page: number;
  size: Size;
  phase: SheetPhase;
  /** The words the sheet is close up on; null shows the whole page. */
  focus: PageBox[] | null;
  /** The highlighter has been over them. */
  marked: boolean;
  /** Being read: a tall page moves up under the eye. */
  reading: boolean;
}

/** What the script asks of the graphic. */
export interface ReadingStage {
  setSheets(update: (sheets: Sheet[]) => Sheet[]): void;
  /** Resolves once the sheet's page is on its canvas (false: it never will be). */
  drawn(sheetId: number): Promise<boolean>;
  /** Lifts the marked words and sends them to the concept's leaf; false if it cannot. */
  lift(name: string, sheetId: number): boolean;
  /** The words have reached the tree, or there were none. Null takes this file's back off it. */
  land(names: string[] | null): void;
  /** The flight is over. */
  clear(): void;
  settled(): void;
}

export interface ReadingInput { found: string[] | null; active: boolean }

export interface ReadingScript {
  /** Something in `input()` changed. */
  wake(): void;
  stop(): void;
}

export interface ReadingScriptOptions {
  pdf: PdfPages;
  stage: ReadingStage;
  input: () => ReadingInput;
  /** Concepts already on the tree from this file, by key. */
  played: Set<string>;
  /** Everything in place at once: no turning, no flight. */
  still: boolean;
}

class Stopped extends Error {}

export function startReading({ pdf, stage, input, played, still }: ReadingScriptOptions): ReadingScript {
  let stopped = false;
  let nextId = 0;
  let current: Sheet | null = null;
  let ready: { sheet: Sheet; drawn: Promise<boolean> } | null = null;
  let settledFor: string | null = null;
  /** The page being read, or the last one that was tried. */
  let reading = 1;
  const timers = new Set<ReturnType<typeof setTimeout>>();
  let wakeUp: () => void = () => {};
  let woken = new Promise<void>(resolve => { wakeUp = resolve; });

  const sleep = (duration: number) => new Promise<void>(resolve => {
    const t = setTimeout(() => { timers.delete(t); resolve(); }, duration);
    timers.add(t);
  });

  /** Every wait goes through here, so a stopped script goes no further. */
  async function until<T>(p: Promise<T>): Promise<T> {
    const value = await p;
    if (stopped) throw new Stopped();
    return value;
  }

  const within = <T>(p: Promise<T>, otherwise: T): Promise<T> =>
    Promise.race([p.catch(() => otherwise), sleep(PATIENCE_MS).then(() => otherwise)]);

  const patch = (id: number, change: Partial<Sheet>) =>
    stage.setSheets(sheets => sheets.map(s => (s.id === id ? { ...s, ...change } : s)));

  /** Draws a page out of sight, close up on `focus`. */
  async function prepare(page: number, focus: PageBox[] | null) {
    if (ready?.sheet.page === page && ready.sheet.focus === focus) return ready;
    const size = await until(pdf.pageSize(page));
    const sheet: Sheet = { id: ++nextId, page, size, phase: "waiting", focus, marked: false, reading: false };
    const old = ready?.sheet.id;
    stage.setSheets(sheets => [...sheets.filter(s => s.id !== old), sheet]);
    ready = { sheet, drawn: within(stage.drawn(sheet.id), false) };
    return ready;
  }

  /**
   * Shows a page, or says it could not: one that will not draw in time is
   * never turned to. `onward` turns forward even to a lower number (back to
   * the start).
   */
  async function turnTo(page: number, focus: PageBox[] | null, onward = false): Promise<boolean> {
    if (current?.page === page) {
            patch(current.id, { focus, marked: false, reading: false });
      if (!still) await until(sleep(TURN_MS));
      return true;
    }
    const next = await prepare(page, focus);
    const drawn = await until(next.drawn);
    ready = null;
    const from = current;
    if (!drawn && from) {
      stage.setSheets(sheets => sheets.filter(s => s.id !== next.sheet.id));
      return false;
    }
    current = next.sheet;
    const only = (sheets: Sheet[]) => sheets
      .filter(s => s.id === next.sheet.id)
      .map(s => ({ ...s, phase: "resting" as const }));
    if (!from || still) {
      stage.setSheets(only);
      return true;
    }
    const forward = onward || page > from.page;
    stage.setSheets(sheets => sheets.map(s => {
      if (s.id === from.id) return { ...s, phase: forward ? "leaving" : "resting" };
      return s.id === next.sheet.id ? { ...s, phase: forward ? "resting" : "arriving" } : s;
    }));
    await until(sleep(TURN_MS));
    stage.setSheets(only);
    return true;
  }

  const searches = new Map<string, Promise<TextMatch | null>>();
  function locate(name: string): Promise<TextMatch | null> {
    const search = searches.get(name) ?? pdf.find(name);
    searches.set(name, search);
    return within(search, null);
  }

  async function plant(name: string, following: string | undefined) {
    // Looked up now, so the next page is ready when this concept lands.
    const next = following === undefined ? null : locate(following);
    const at = await until(locate(name));
    const shown = !!at && await turnTo(at.page, at.boxes);
    if (shown && current) {
      patch(current.id, { marked: true });
      await until(sleep(SWEEP_MS));
    } else if (current) {
      // The last concept's words are not where this one came from.
      patch(current.id, { focus: null, marked: false });
    }
    const lifted = shown && !!current && stage.lift(name, current.id);
    void next?.then(m => (m && !stopped && m.page !== current?.page ? prepare(m.page, m.boxes) : null)).catch(() => {});
    if (lifted) await until(sleep(LAND_AT_MS));
    played.add(conceptKey(name));
    stage.land([name]);
    await until(sleep(lifted ? FLY_MS - LAND_AT_MS : GROW_MS));
    if (lifted) stage.clear();
  }

  /** Reduced motion: every leaf, and the first page that names one, already marked. */
  async function place(names: string[]) {
    for (const n of names) played.add(conceptKey(n));
    stage.land(names);
    for (const n of names) {
      const at = await until(locate(n));
      if (!at || !await turnTo(at.page, at.boxes)) continue;
      if (current) patch(current.id, { marked: true });
      return;
    }
  }

  async function readOn() {
    if (current) patch(current.id, { reading: true });
    await until(Promise.race([sleep(READ_MS), woken]));
    const { found, active } = input();
    if (found || !active || !current || still || pdf.pageCount < 2) return;
    reading = (reading % pdf.pageCount) + 1;
    await turnTo(reading, null, true);
  }

  /** Nothing is named (yet, or any more: the file failed and is being tried again). */
  function startOver() {
    settledFor = null;
    if (!played.size) return;
    played.clear();
    stage.land(null);
  }

  /** The names still to come, and `settled` once per answer when there are none. */
  function remaining(): string[] {
    const { found } = input();
    if (!found) { startOver(); return []; }
    const left = found.filter(n => !played.has(conceptKey(n)));
    const named = found.map(conceptKey).join("\n");
    if (!left.length && named !== settledFor) {
      settledFor = named;
      stage.settled();
    }
    return left;
  }

  async function step() {
    const left = remaining();
    if (left.length) {
      await (still ? place(left) : plant(left[0], left[1]));
      return;
    }
    const { found, active } = input();
    if (!found && active && !still) await readOn();
    else await until(woken);
  }

  void (async () => {
    try {
      await turnTo(1, null);
      for (;;) await step();
    } catch (err) {
      if (stopped || err instanceof Stopped) return;
      // The pages gave out (a damaged page, a closed file). The tree still
      // gets every concept, now and as they come.
      for (;;) {
        const left = remaining();
        for (const n of left) played.add(conceptKey(n));
        if (left.length) { stage.land(left); remaining(); }
        await woken;
        if (stopped) return;
      }
    }
  })();

  return {
    wake() {
      const go = wakeUp;
      woken = new Promise<void>(resolve => { wakeUp = resolve; });
      go();
    },
    stop() {
      stopped = true;
      timers.forEach(clearTimeout);
      timers.clear();
      wakeUp();
    },
  };
}
