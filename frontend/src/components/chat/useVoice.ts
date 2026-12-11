"use client";

/**
 * The tutor's voice (flag `voice_tutor`): dictation in, the reply read out.
 *
 * Both halves are the BROWSER's speech engines. Claude has no speech API:
 * what you say becomes text here, goes to the tutor's ordinary chat stream
 * (the backend's Claude agent, with the key that never leaves the server),
 * and the reply's text is spoken by the browser. Browser speech recognition
 * may send the audio to the browser maker's service (Chrome does); see
 * docs/design/tutor-voice.md.
 */
import React from "react";
import { markdownToSpeech, speechChunks } from "@/lib/voice/speechText";

type Alternative = { transcript: string };
type Result = { isFinal: boolean; 0: Alternative; length: number };
type ResultEvent = { resultIndex: number; results: { length: number; [i: number]: Result } };
type Recognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: ResultEvent) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
};
type RecognitionCtor = new () => Recognition;

function recognitionCtor(): RecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

function synth(): SpeechSynthesis | null {
  if (typeof window === "undefined" || !("speechSynthesis" in window) || typeof SpeechSynthesisUtterance === "undefined") return null;
  return window.speechSynthesis;
}

function lang(): string {
  return (typeof navigator !== "undefined" && navigator.language) || "en-US";
}

/** What a recognition error means to the student; null = say nothing. */
export function dictationError(code: string): string | null {
  switch (code) {
    case "aborted":
      return null;
    case "no-speech":
      return "Didn't catch that. Try again.";
    case "not-allowed":
    case "service-not-allowed":
      return "Microphone access is blocked. Allow it in your browser's site settings.";
    case "audio-capture":
      return "No microphone found.";
    case "network":
      return "Voice input needs a connection. Try again, or type instead.";
    default:
      return "Voice input stopped. Try again, or type instead.";
  }
}

/** Whether this browser can do it, decided after mount (the server can't
 *  know, and a guess would mismatch on hydration). */
function useSupported(check: () => boolean): boolean {
  const [ok, setOk] = React.useState(false);
  React.useEffect(() => setOk(check()), [check]);
  return ok;
}
const canDictate = () => !!recognitionCtor();
const canSpeak = () => !!synth();

/**
 * Press to talk: listens until you pause (or press again), shows the words
 * as they arrive, then hands the whole utterance to `onDone`. `cancel`
 * (Escape) throws it away.
 */
export function useDictation(onDone: (text: string) => void, { cancelOnEscape = false }: { cancelOnEscape?: boolean } = {}) {
  const supported = useSupported(canDictate);
  const [listening, setListening] = React.useState(false);
  const [heard, setHeard] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const rec = React.useRef<Recognition | null>(null);
  /** Escape (or leaving the page) throws the utterance away. */
  const cancelled = React.useRef(false);
  const done = React.useRef(onDone);
  React.useEffect(() => {
    done.current = onDone;
  }, [onDone]);
  React.useEffect(() => () => {
    cancelled.current = true;
    rec.current?.abort();
  }, []);

  const start = React.useCallback(() => {
    const Ctor = recognitionCtor();
    if (!Ctor || rec.current) return;
    const r = new Ctor();
    let final = "";
    cancelled.current = false;
    r.lang = lang();
    r.continuous = false;
    r.interimResults = true;
    r.onresult = (e) => {
      let interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i];
        if (res.isFinal) final += res[0].transcript;
        else interim += res[0].transcript;
      }
      setHeard(`${final}${interim}`.trim());
    };
    r.onerror = (e) => {
      // Any failure sends nothing: a half-heard sentence is not a message.
      cancelled.current = true;
      setError(dictationError(e.error));
    };
    r.onend = () => {
      rec.current = null;
      setListening(false);
      setHeard("");
      const text = final.trim();
      if (!cancelled.current && text) done.current(text);
    };
    rec.current = r;
    setError(null);
    setHeard("");
    try {
      r.start();
      setListening(true);
    } catch {
      rec.current = null;
      setError(dictationError("start"));
    }
  }, []);

  /** Stop listening and send what was heard. */
  const stop = React.useCallback(() => rec.current?.stop(), []);
  /** Stop listening and throw it away. */
  const cancel = React.useCallback(() => {
    cancelled.current = true;
    rec.current?.abort();
  }, []);

  // The tutor's composer: Escape, anywhere on the page, throws it away.
  React.useEffect(() => {
    if (!cancelOnEscape || !listening) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") cancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [cancelOnEscape, listening, cancel]);

  return { supported, listening, heard, error, start, stop, cancel };
}

const MUTE_KEY = "sapling.tutor.voiceMuted";

/** The browser reads a reply aloud. Muting is remembered on this device. */
export function useReadAloud() {
  const supported = useSupported(canSpeak);
  const [speaking, setSpeaking] = React.useState(false);
  const [muted, setMutedState] = React.useState(false);
  React.useEffect(() => {
    try {
      setMutedState(window.localStorage.getItem(MUTE_KEY) === "1");
    } catch {
      // Storage blocked: start unmuted.
    }
  }, []);

  const stop = React.useCallback(() => {
    synth()?.cancel();
    setSpeaking(false);
  }, []);
  React.useEffect(() => () => synth()?.cancel(), []);

  const setMuted = React.useCallback((next: boolean) => {
    setMutedState(next);
    if (next) stop();
    try {
      window.localStorage.setItem(MUTE_KEY, next ? "1" : "0");
    } catch {
      // Not remembered; it still applies now.
    }
  }, [stop]);

  const speak = React.useCallback((markdown: string) => {
    const s = synth();
    if (!s || muted) return;
    const chunks = speechChunks(markdownToSpeech(markdown));
    if (!chunks.length) return;
    s.cancel();
    chunks.forEach((text, i) => {
      const u = new SpeechSynthesisUtterance(text);
      u.lang = lang();
      if (i === chunks.length - 1) {
        u.onend = () => setSpeaking(false);
        u.onerror = () => setSpeaking(false);
      }
      s.speak(u);
    });
    setSpeaking(true);
  }, [muted]);

  // One object while nothing in it changes: the composer it is handed to is
  // memoised, and must not redraw on every streamed token.
  return React.useMemo(
    () => ({ supported, speaking, muted, setMuted, speak, stop }),
    [supported, speaking, muted, setMuted, speak, stop],
  );
}

/** What a voice turn reads of a chat message. */
type TurnMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  loading?: boolean;
  interrupted?: boolean;
  crisisSupport?: unknown;
};

/**
 * Voice turns in the tutor's chat (flag `voice_tutor`): a message you SAY
 * gets its reply read aloud once it has finished streaming; a typed one never
 * does, and any new message stops a reading in progress. A stopped, failed or
 * crisis-support turn is not read. A spoken message carries no files.
 */
export function useVoiceTurns<F>(
  on: boolean,
  messages: readonly TurnMessage[],
  isStreaming: boolean,
  onSend: (text: string, files: readonly F[]) => void,
) {
  const readAloud = useReadAloud();
  const { speak, stop } = readAloud;
  // The last message's id when a spoken turn was sent: the reply is the
  // first settled assistant message after it. null = no message yet.
  const awaiting = React.useRef<{ after: string | null } | null>(null);
  const lastId = messages.length ? messages[messages.length - 1].id : null;

  const sendTyped = React.useCallback((text: string, files: readonly F[]) => {
    stop();
    awaiting.current = null;
    onSend(text, files);
  }, [onSend, stop]);
  const sendSpoken = React.useCallback((text: string) => {
    stop();
    awaiting.current = { after: lastId };
    onSend(text, []);
  }, [onSend, stop, lastId]);

  React.useEffect(() => {
    const wait = awaiting.current;
    if (!wait || isStreaming || !messages.length) return;
    const last = messages[messages.length - 1];
    if (last.role !== "assistant" || last.id === wait.after || last.loading) return;
    awaiting.current = null;
    if (!last.interrupted && !last.crisisSupport && last.content) speak(last.content);
  }, [messages, isStreaming, speak]);

  return { on, readAloud, sendTyped, sendSpoken };
}
