"use client";

/**
 * The tutor composer's voice controls (flag `voice_tutor`, useVoice.ts):
 * the mic, the read-aloud switch and the one line that says what voice is
 * doing. Each shows only where the browser can do it.
 */
import React from "react";
import { cn } from "@/lib/cn";
import type { useDictation, useReadAloud } from "./useVoice";

const MIC = "M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5 11a7 7 0 0 0 14 0M12 18v3M9 21h6";
const SPEAKER = "M11 5 6 9H3v6h3l5 4z";
const WAVES = "M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13";
const MUTED = "M16 9l5 6M21 9l-5 6";

function Glyph({ d }: { d: string }) {
  return (
    <svg aria-hidden="true" width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
      <path d={d} />
    </svg>
  );
}

export type Dictation = ReturnType<typeof useDictation>;
export type ReadAloud = ReturnType<typeof useReadAloud>;

/** Press to talk; press again to stop and send. */
export function MicButton({ dictation, disabled }: { dictation: Dictation; disabled?: boolean }) {
  if (!dictation.supported) return null;
  const on = dictation.listening;
  return (
    <button
      type="button"
      data-testid="tutor-mic"
      aria-pressed={on}
      aria-label={on ? "Stop and send" : "Speak your message"}
      title={on ? "Stop and send (Esc to cancel)" : "Speak your message"}
      disabled={disabled && !on}
      onClick={on ? dictation.stop : dictation.start}
      className={cn("btn btn--sm relative", on && "btn--primary")}
    >
      {on && <span aria-hidden="true" className="absolute inset-0 rounded-[inherit] ring-2 ring-accent motion-safe:animate-ping opacity-40" />}
      <Glyph d={MIC} />
    </button>
  );
}

/** Whether replies to what you say are read out. */
export function ReadAloudToggle({ readAloud }: { readAloud: ReadAloud }) {
  if (!readAloud.supported) return null;
  const on = !readAloud.muted;
  return (
    <button
      type="button"
      data-testid="tutor-read-aloud"
      aria-pressed={on}
      aria-label="Read replies aloud"
      title={on ? "Replies to what you say are read aloud. Press to mute." : "Replies are not read aloud. Press to turn on."}
      onClick={() => readAloud.setMuted(on)}
      className="btn btn--sm btn--ghost text-text-muted"
    >
      <svg aria-hidden="true" width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
        <path d={SPEAKER} />
        <path d={on ? WAVES : MUTED} />
      </svg>
    </button>
  );
}

/** What a screen reader is told as voice changes state: never the words as they are heard. */
function useVoiceAnnouncement(dictation: Dictation, readAloud: ReadAloud): string {
  const phase = dictation.listening ? "listening" : dictation.error ? `error:${dictation.error}` : readAloud.speaking ? "speaking" : "idle";
  const [prev, setPrev] = React.useState(phase);
  const [said, setSaid] = React.useState("");
  if (phase !== prev) {
    setPrev(phase);
    if (phase === "listening") setSaid("Listening. Press Escape to cancel.");
    else if (dictation.error && !dictation.listening) setSaid(dictation.error);
    else if (phase === "speaking") setSaid("Reading the reply aloud");
    else setSaid(prev === "listening" ? "Stopped listening" : "");
  }
  return said;
}

/** "Listening… what you said so far", an error, or "Reading the reply". */
export function VoiceStatus({ dictation, readAloud }: { dictation: Dictation; readAloud: ReadAloud }) {
  const said = useVoiceAnnouncement(dictation, readAloud);
  let body: React.ReactNode = null;
  if (dictation.listening) {
    body = (
      <>
        <span className="font-medium text-accent">Listening…</span>{" "}
        <span className="text-text">{dictation.heard}</span>
        <span className="ml-1 text-text-muted">· Esc to cancel</span>
      </>
    );
  } else if (dictation.error) {
    body = <span className="text-text-dim">{dictation.error}</span>;
  } else if (readAloud.speaking) {
    body = (
      <>
        <span className="text-text-dim">Reading the reply aloud</span>{" "}
        <button type="button" onClick={readAloud.stop} className="border-0 bg-transparent p-0 text-accent underline cursor-pointer">
          Stop
        </button>
      </>
    );
  }
  // The line itself is not a live region (it would read out every word as
  // it is heard); the state changes are announced on their own.
  return (
    <>
      <div data-testid="tutor-voice-status" className={cn("text-sm min-h-0", !body && "sr-only")}>
        {body}
      </div>
      <div aria-live="polite" data-testid="tutor-voice-announce" className="sr-only">
        {said}
      </div>
    </>
  );
}
