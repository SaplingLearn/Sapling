"use client";

/**
 * Clov's panel, bottom right (build spec U11, M33, M34, 7.5). Each action
 * shows its fixed line from `lib/graphMode/messages.ts` at once: typing dots
 * for about 0.6s, then the line types at 52 characters a second in two
 * bubbles, and its chips appear when it finishes. A typed question streams
 * the tutor's answer instead (no fake typing).
 *
 * The newest bubble carries `data-now="1"`: the pointer line on the map
 * starts from it (`GraphModeOverlay`).
 */
import React from "react";
import { brandIconViewBoxes, brandIcons } from "@/components/BrandIcons";
import { CrisisSupportCard } from "@/components/safety/CrisisSupportCard";
import { useFlag } from "@/context/FlagsContext";
import { cn } from "@/lib/cn";
import { splitBubbles, type Chip } from "@/lib/graphMode/messages";
import { useDictation, useReadAloud } from "../chat/useVoice";
import { MicButton, ReadAloudToggle, VoiceStatus } from "../chat/VoiceControls";
import { Corner, FOG, FoldButton, Pane, PathIcon } from "./Cockpit";
import { useClovChat, type ClovAbout, type ClovChat } from "./useClovChat";
import type { GraphModeState } from "./useGraphMode";
import type { PaneKey } from "./useStage";

type Props = {
  gm: GraphModeState;
  userId: string | null | undefined;
  on: boolean;
  reduced: boolean;
  /** The tutor is switched off (`hide_tutor`): no input, fixed lines only. */
  tutorOff: boolean;
  onHover: (key: PaneKey | null) => void;
  onChip: (chip: Chip) => void;
  /** What a question asked now is about (null: nothing to ask about). */
  aboutNow: () => ClovAbout | null;
};

type OpenProps = Omit<Props, "userId" | "aboutNow"> & { chat: ClovChat; onAsk: (text: string) => void };

const CHARS_PER_SECOND = 52;
/** Dots show for this long before the line starts (M33). */
const DOTS_MS = 600;
/** Left alone, the next note follows this long after one finishes (M34). */
const NEXT_NOTE_MS = 9000;
const TICK_MS = 33;

/** How many characters of `text` have been typed, or -1 while the dots show. */
function useTyped(text: string, turn: number, reduced: boolean): number {
  const [state, setState] = React.useState({ turn, n: reduced ? text.length : -1 });
  if (state.turn !== turn) setState({ turn, n: reduced ? text.length : -1 });
  const done = state.n >= text.length;
  React.useEffect(() => {
    if (done || reduced) return;
    const started = performance.now();
    const timer = window.setInterval(() => {
      const since = performance.now() - started - DOTS_MS;
      const n = since < 0 ? -1 : Math.min(text.length, Math.floor((since / 1000) * CHARS_PER_SECOND));
      setState((cur) => (cur.turn === turn && cur.n !== n ? { turn, n } : cur));
    }, TICK_MS);
    return () => window.clearInterval(timer);
    // `done` is left out on purpose: the interval runs from a turn's start to its end.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, turn, reduced]);
  return state.turn === turn ? state.n : -1;
}

function Clover({ size }: { size: number }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox={brandIconViewBoxes.clover} className="fill-brand-forest-bright">
      {brandIcons.clover}
    </svg>
  );
}

const CLOV_BUBBLE = "max-w-69 self-start rounded-lg rounded-bl-[--spacing(1.25)] border border-white/80 bg-white/72 px-3.25 py-2.25 font-serif text-base leading-normal shadow-(--gm-shadow-bubble) [text-shadow:none]";
const ASKED_BUBBLE = "mt-1 max-w-60 self-end rounded-lg rounded-br-[--spacing(1.25)] bg-brand-forest px-3.25 py-2 text-(length:--gm-fs-bubble) leading-[1.4] text-white [text-shadow:none]";

function Dots() {
  return (
    <div data-now="1" role="status" aria-label="Clov is typing" className="flex gap-1 self-start rounded-lg rounded-bl-[--spacing(1.25)] border border-gm-line bg-bg-panel px-3.5 py-3">
      {["", "[--gm-wait:.15s] [animation-delay:var(--gm-wait)]", "[--gm-wait:.3s] [animation-delay:var(--gm-wait)]"].map((delay) => (
        <span key={delay} className={cn("size-1.5 rounded-full bg-brand-forest-bright animate-gm-dot motion-reduce:animate-none", delay)} />
      ))}
    </div>
  );
}

const Caret = () => <span aria-hidden="true" className="ml-0.5 inline-block h-3.5 w-0.5 translate-y-0.5 bg-brand-forest-bright animate-gm-caret motion-reduce:hidden" />;

/** Clov's fixed line, typed out in two bubbles. */
function TypedLine({ text, typed }: { text: string; typed: number }) {
  if (typed < 0) return <Dots />;
  const groups = splitBubbles(text);
  // Where each bubble starts in the whole line.
  const starts = groups.map((_, i) => groups.slice(0, i).reduce((n, g) => n + g.length, 0));
  return (
    <>
      {groups.map((g, i) => {
        const shown = Math.max(0, Math.min(g.length, typed - starts[i]));
        if (!shown) return null;
        const typing = typed < starts[i] + g.length && typed < text.length;
        return (
          <div key={i} aria-hidden="true" data-now={i === 0 ? "1" : undefined} className={cn(CLOV_BUBBLE, "animate-gm-pop motion-reduce:animate-none")}>
            {g.slice(0, shown).trim()}
            {typing && <Caret />}
          </div>
        );
      })}
    </>
  );
}

/** A streamed tutor answer: dots until the first token, then the text as it arrives. */
function LiveAnswer({ chat }: { chat: ClovChat }) {
  const live = chat.live;
  if (!live) return null;
  if (live.crisis) return <CrisisSupportCard support={live.crisis} />;
  if (live.state === "waiting") return <Dots />;
  return (
    <div data-now="1" data-testid="graph-mode-clov-live" aria-live="polite" className={cn(CLOV_BUBBLE, "whitespace-pre-wrap", live.state === "error" && "text-text-dim")}>
      {live.text}
      {live.state === "streaming" && <Caret />}
    </div>
  );
}

/**
 * Voice (flag `voice_tutor`; build spec 7.5): the tutor composer's own mic
 * and read-aloud controls. A question you SAY has Clov's answer read out
 * once it has finished; a typed one never does, and any new question stops
 * a reading in progress. A failed or crisis-support turn is not read.
 */
function useClovVoice(chat: ClovChat, onAsk: (text: string) => void) {
  const on = useFlag("voice_tutor") === "on";
  const readAloud = useReadAloud();
  const { speak, stop } = readAloud;
  const awaiting = React.useRef(false);
  const ask = React.useCallback((text: string, spoken: boolean) => {
    stop();
    awaiting.current = spoken;
    onAsk(text);
  }, [onAsk, stop]);
  const { live } = chat;
  React.useEffect(() => {
    if (!awaiting.current || !live || live.state === "waiting" || live.state === "streaming") return;
    awaiting.current = false;
    if (live.state === "done" && !live.crisis && live.text) speak(live.text);
  }, [live, speak]);
  return { on, readAloud, ask };
}

function Composer({ chat, onAsk, onType }: { chat: ClovChat; onAsk: (text: string) => void; onType: () => void }) {
  const [text, setText] = React.useState("");
  const voice = useClovVoice(chat, onAsk);
  const send = (e: React.FormEvent) => {
    e.preventDefault();
    const q = text.trim();
    if (!q || chat.busy) return;
    setText("");
    voice.ask(q, false);
  };
  // What was said joins anything already typed. While an answer is still
  // streaming it can't be sent yet, so it waits in the box.
  const dictation = useDictation((spoken) => {
    const said = [text.trim(), spoken].filter(Boolean).join(" ");
    if (!said) return;
    onType();
    if (chat.busy) {
      setText(said);
      return;
    }
    setText("");
    voice.ask(said, true);
  });
  const { listening, cancel } = dictation;
  React.useEffect(() => {
    if (!listening) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") cancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [listening, cancel]);
  return (
    <form onSubmit={send} className="flex-none px-3 pb-3 pt-1.5">
      <div className="flex items-center gap-1 rounded-[--spacing(3.5)] border border-white/85 bg-white/70 py-0.75 pl-3.25 pr-0.75 shadow-(--gm-shadow-chip) focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-brand-forest-bright">
        <input
          type="text"
          value={text}
          maxLength={2000}
          aria-label="Message Clov about your graph"
          placeholder="Ask Clov, or click anywhere on the map"
          data-testid="graph-mode-clov-input"
          onChange={(e) => {
            setText(e.target.value);
            onType();
          }}
          className="h-8.5 min-w-0 flex-1 border-0 bg-transparent px-0.5 py-px text-md text-text outline-none [text-shadow:none] placeholder:text-text-muted"
        />
        {voice.on && (
          <>
            <ReadAloudToggle readAloud={voice.readAloud} />
            <MicButton dictation={dictation} disabled={chat.busy} />
          </>
        )}
        <button data-testid="graph-mode-clov-send"
          type="submit"
          aria-label="Send"
          disabled={!text.trim() || chat.busy}
          className="grid size-7.5 flex-none cursor-pointer place-items-center rounded-full border-0 bg-brand-forest text-white hover:bg-brand-forest-hover disabled:cursor-default"
        >
          <PathIcon d="M12 19V5M5 12l7-7 7 7" width={2.6} />
        </button>
      </div>
      {voice.on && <VoiceStatus dictation={dictation} readAloud={voice.readAloud} />}
    </form>
  );
}

function OpenPanel({ gm, chat, on, reduced, tutorOff, onHover, onChip, onAsk }: OpenProps) {
  const { clov } = gm;
  const m = clov.message;
  const live = chat.live;
  const typed = useTyped(m.text, clov.turn, reduced);
  const done = !live && typed >= m.text.length;
  const { nextNote } = clov;

  // Left alone, the next note follows 9s after this one finishes typing.
  React.useEffect(() => {
    if (!done) return;
    const timer = window.setTimeout(() => nextNote(false), NEXT_NOTE_MS);
    return () => window.clearTimeout(timer);
  }, [done, clov.turn, nextNote]);

  const fold = () => {
    clov.hold();
    clov.setOpen(false);
  };
  // A pointed-at row moves the ring, so the line under Clov's name follows it.
  const pointed = (gm.rowFocus ?? []).flatMap((id) => gm.model.concepts.get(id)?.name ?? []);
  const circling = pointed.length ? pointed.join(" and ") : m.label;
  return (
    <Pane as="aside" pane="clov" side="right" depth={1.45} delay={0.2} on={on} onHover={onHover} aria-label="Clov" data-testid="graph-mode-clov" className={cn(FOG, "absolute bottom-5 right-5 flex h-105 w-80 flex-col")}>
      <div className="flex flex-none items-center gap-2.5 pb-1 pl-3.5 pr-2.5 pt-2.75">
        <span className="grid size-8.5 flex-none place-items-center rounded-full bg-[radial-gradient(circle_at_40%_35%,color-mix(in_srgb,var(--sap-300)_60%,transparent),color-mix(in_srgb,var(--sap-300)_16%,transparent))]">
          <Clover size={20} />
        </span>
        <span className="flex min-w-0 flex-1 flex-col leading-tight">
          <span className="font-serif text-lg font-semibold">Clov</span>
          <span className="flex items-center gap-1 text-(length:--gm-fs-note) text-text-muted">
            <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="none" strokeWidth="2.4" strokeDasharray="3 3" className="flex-none stroke-brand-forest-bright">
              <circle cx="12" cy="12" r="8" />
            </svg>
            <span className="truncate">Circling {circling}</span>
          </span>
        </span>
        <FoldButton folded={false} name="Clov" onClick={fold} />
      </div>

      <div data-gm-scroll className="flex min-h-0 flex-1 flex-col justify-end gap-1.5 overflow-hidden px-3 pb-2 pt-3 [mask-image:var(--gm-scroll-mask)]">
        {(live?.q ?? m.q) && <div className={ASKED_BUBBLE}>{live?.q ?? m.q}</div>}
        {live ? (
          <LiveAnswer chat={chat} />
        ) : (
          <>
            <p className="sr-only" role="status" data-testid="graph-mode-clov-text">{m.text}</p>
            <TypedLine text={m.text} typed={typed} />
          </>
        )}
        <div className={cn("flex transition-opacity duration-400", done || live?.state === "done" || live?.state === "error" ? "opacity-100" : "opacity-0")}>
          <button data-testid="graph-mode-clov-next"
            type="button"
            onClick={() => {
              chat.clear();
              nextNote(true);
            }}
            className="flex h-6 cursor-pointer items-center gap-1 rounded-[--spacing(1.75)] border-0 bg-transparent px-1.5 text-(length:--gm-fs-note) font-semibold text-text-muted hover:bg-ink-700/7 hover:text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-forest-bright"
          >
            Another tip
            <PathIcon d="M9 6l6 6-6 6" size={11} width={2.4} />
          </button>
        </div>
        {done && m.chips.length > 0 && (
          <div className="flex flex-wrap justify-end gap-1.5">
            {m.chips.map((chip) => (
              <button data-testid="graph-mode-clov-chip" data-action={chip.action.kind}
                key={chip.label}
                type="button"
                onClick={() => onChip(chip)}
                className="cursor-pointer rounded-lg rounded-br-[--spacing(1.25)] border border-brand-forest/42 bg-transparent px-3 py-1.75 text-(length:--gm-fs-label) font-semibold text-brand-forest [text-shadow:none] hover:bg-brand-forest-bright/12 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-forest-bright animate-gm-pop motion-reduce:animate-none"
              >
                {chip.label}
              </button>
            ))}
          </div>
        )}
      </div>
      {!tutorOff && <Composer chat={chat} onAsk={onAsk} onType={clov.hold} />}
    </Pane>
  );
}

/**
 * Clov's live answers are this panel's own state: a streamed token redraws
 * the panel and nothing else on the screen.
 */
function useLiveClov(userId: Props["userId"], turn: number, aboutNow: Props["aboutNow"]) {
  const chat = useClovChat(userId);
  // Clov's fixed lines and its live answers share one panel: a new fixed
  // line (a click on the map, a lens, a tool) ends the live turn on screen.
  const { clear, ask } = chat;
  React.useEffect(() => clear, [turn, clear]);
  const onAsk = React.useCallback((text: string) => {
    const about = aboutNow();
    if (about) void ask(text, about);
  }, [aboutNow, ask]);
  return { chat, onAsk };
}

export const ClovPanel = React.memo(function ClovPanel({ userId, aboutNow, ...props }: Props) {
  const { gm, on, onHover } = props;
  const { clov } = gm;
  const { chat, onAsk } = useLiveClov(userId, clov.turn, aboutNow);
  // The turn Clov was on when the panel was folded: a later one is news.
  const [foldedAt, setFoldedAt] = React.useState(clov.turn);
  if (clov.open && foldedAt !== clov.turn) setFoldedAt(clov.turn);
  if (clov.open) {
    return (
      <Corner at="bottom-right">
        <OpenPanel {...props} chat={chat} onAsk={onAsk} />
      </Corner>
    );
  }
  const news = clov.turn !== foldedAt;
  return (
    <Corner at="bottom-right">
      <Pane pane="clov" side="right" depth={1.45} delay={0.2} on={on} onHover={onHover} className="absolute bottom-5 right-5">
        <button
          type="button"
          aria-label="Open Clov"
          data-testid="graph-mode-clov-mini"
          onClick={() => clov.setOpen(true)}
          className={cn(FOG, "flex cursor-pointer items-center gap-2.5 rounded-[--spacing(6.5)] border-0 py-1.25 pl-1.25 pr-3.5 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-forest-bright")}
        >
          <span className="relative grid size-10 flex-none place-items-center rounded-full bg-[radial-gradient(circle_at_40%_35%,color-mix(in_srgb,var(--sap-300)_75%,transparent),color-mix(in_srgb,var(--sap-300)_20%,transparent))] shadow-(--gm-shadow-avatar)">
            <Clover size={22} />
            <span className={cn("absolute right-0 top-0 size-2.5 rounded-full bg-positive shadow-(--gm-shadow-dot)", news && "animate-gm-glow [--gm-beat:2s] [animation-duration:var(--gm-beat)] motion-reduce:animate-none")} />
          </span>
          <span className="flex flex-col leading-tight">
            <span className="font-serif text-(length:--gm-fs-title) font-semibold">Clov</span>
            <span className="text-(length:--gm-fs-note) text-text-muted">Ask about your graph</span>
          </span>
        </button>
      </Pane>
    </Corner>
  );
});
