// @vitest-environment jsdom
/**
 * The tutor's voice (flag `voice_tutor`): the mic sends what was said
 * through the same onSend as typing, and only a SPOKEN turn's reply is read
 * aloud, after it finishes streaming. The browser's speech engines are faked.
 */
import React from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ChatPanel, type ChatMsg } from "./ChatPanel";
import { dictationError } from "./useVoice";
import { markdownToSpeech, speechChunks } from "@/lib/voice/speechText";

vi.mock("../Icon", () => ({ Icon: () => null }));
vi.mock("next/dynamic", () => ({
  default: () =>
    function MarkdownStub({ children }: { children: React.ReactNode }) {
      return <div>{children}</div>;
    },
}));
let flags: Record<string, string> = {};
vi.mock("@/context/FlagsContext", () => ({
  useFlag: (k: string) => flags[k] ?? "off",
  useFlagMap: () => ({ flags, ready: true }),
}));

class FakeRecognition {
  static last: FakeRecognition | null = null;
  lang = "";
  continuous = true;
  interimResults = false;
  onresult: ((e: unknown) => void) | null = null;
  onerror: ((e: { error: string }) => void) | null = null;
  onend: (() => void) | null = null;
  start = vi.fn();
  stop = vi.fn(() => this.onend?.());
  abort = vi.fn(() => {
    this.onerror?.({ error: "aborted" });
    this.onend?.();
  });
  constructor() {
    FakeRecognition.last = this;
  }
  /** The engine hears `text` (final or still interim). */
  hear(text: string, isFinal: boolean) {
    const result = Object.assign([{ transcript: text }], { isFinal });
    this.onresult?.({ resultIndex: 0, results: Object.assign([result], { length: 1 }) });
  }
}

const spoken: string[] = [];
const synth = { speak: vi.fn((u: { text: string }) => spoken.push(u.text)), cancel: vi.fn() };

beforeEach(() => {
  flags = { voice_tutor: "on" };
  spoken.length = 0;
  synth.speak.mockClear();
  synth.cancel.mockClear();
  FakeRecognition.last = null;
  Object.assign(window, { webkitSpeechRecognition: FakeRecognition, speechSynthesis: synth });
  vi.stubGlobal("SpeechSynthesisUtterance", class { onend = null; onerror = null; lang = ""; constructor(public text: string) {} });
  try { window.localStorage.clear(); } catch { /* none */ }
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  delete (window as unknown as Record<string, unknown>).webkitSpeechRecognition;
  delete (window as unknown as Record<string, unknown>).speechSynthesis;
});

const user = (id: string, content: string): ChatMsg => ({ id, role: "user", content });
const tutor = (id: string, content: string, over: Partial<ChatMsg> = {}): ChatMsg => ({ id, role: "assistant", content, ...over });

function Harness({ initial = [tutor("a0", "Hi! What shall we study?")] }: { initial?: ChatMsg[] }) {
  const [messages, setMessages] = React.useState(initial);
  const [streaming, setStreaming] = React.useState<string | null>(null);
  const onSend = (text: string) => {
    setMessages((m) => [...m, user(`u${m.length}`, text)]);
    setStreaming("");
  };
  return (
    <>
      <ChatPanel messages={messages} onSend={onSend} streamingText={streaming} />
      <button
        type="button"
        data-testid="finish"
        onClick={() => {
          setStreaming(null);
          setMessages((m) => [...m, tutor(`a${m.length}`, "Recursion is a function **calling itself**.")]);
        }}
      >
        finish
      </button>
    </>
  );
}

describe("tutor voice", () => {
  it("shows no voice controls with the flag off", () => {
    flags = {};
    render(<Harness />);
    expect(screen.queryByTestId("tutor-mic")).toBeNull();
    expect(screen.queryByTestId("tutor-read-aloud")).toBeNull();
  });

  it("sends what was said and reads the finished reply aloud", () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: "Speak your message" }));
    const rec = FakeRecognition.last!;
    expect(rec.start).toHaveBeenCalled();
    act(() => rec.hear("what is recur", false));
    expect(screen.getByTestId("tutor-voice-status").textContent).toMatch(/Listening… what is recur/);
    act(() => rec.hear("what is recursion", true));
    act(() => rec.onend?.());
    expect(screen.getByText("what is recursion")).toBeTruthy();
    // Nothing is read while the reply streams.
    expect(synth.speak).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("finish"));
    expect(spoken.join(" ")).toBe("Recursion is a function calling itself.");
  });

  it("never reads the reply to a typed message", () => {
    render(<Harness />);
    fireEvent.change(screen.getByTestId("tutor-input"), { target: { value: "typed question" } });
    fireEvent.click(screen.getByTestId("tutor-send"));
    fireEvent.click(screen.getByTestId("finish"));
    expect(synth.speak).not.toHaveBeenCalled();
  });

  it("Escape throws the utterance away", () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: "Speak your message" }));
    const rec = FakeRecognition.last!;
    act(() => rec.hear("never mind", true));
    act(() => {
      fireEvent.keyDown(window, { key: "Escape" });
    });
    expect(rec.abort).toHaveBeenCalled();
    expect(screen.queryByText("never mind")).toBeNull();
  });

  it("muting stops the reading and is remembered", () => {
    render(<Harness />);
    const toggle = screen.getByRole("button", { name: "Read replies aloud" });
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    expect(window.localStorage.getItem("sapling.tutor.voiceMuted")).toBe("1");
    fireEvent.click(screen.getByRole("button", { name: "Speak your message" }));
    const rec = FakeRecognition.last!;
    act(() => rec.hear("hello", true));
    act(() => rec.onend?.());
    fireEvent.click(screen.getByTestId("finish"));
    expect(synth.speak).not.toHaveBeenCalled();
  });

  it("says why the mic stopped", () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: "Speak your message" }));
    const rec = FakeRecognition.last!;
    act(() => {
      rec.onerror?.({ error: "not-allowed" });
      rec.onend?.();
    });
    expect(screen.getByTestId("tutor-voice-status").textContent).toMatch(/Microphone access is blocked/);
    expect(dictationError("aborted")).toBeNull();
  });
});

describe("speech text", () => {
  it("says what a reply means, not its markdown", () => {
    const md = "## Base case\nUse `n == 0`. See [the notes](https://x.y).\n\n```python\ndef f(n): ...\n```\n\n- one\n- two\n\n$$x^2$$";
    expect(markdownToSpeech(md)).toBe(
      "Base case.\nUse n == 0. See the notes.\nThere's a code example on screen.\none\ntwo\nThere's an equation on screen.",
    );
  });

  it("speaks a long reply as short pieces at sentence ends", () => {
    const text = Array.from({ length: 12 }, (_, i) => `Sentence number ${i} is here.`).join(" ");
    const chunks = speechChunks(text, 80);
    expect(chunks.length).toBeGreaterThan(3);
    expect(chunks.every((c) => c.length <= 80 && /\.$/.test(c))).toBe(true);
    expect(chunks.join(" ")).toBe(text);
  });
});
