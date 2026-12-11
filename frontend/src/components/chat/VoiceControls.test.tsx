// @vitest-environment jsdom
import React from "react";
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { VoiceStatus, type Dictation, type ReadAloud } from "./VoiceControls";

const readAloud = { supported: true, muted: false, speaking: false, setMuted: vi.fn(), stop: vi.fn() } as unknown as ReadAloud;
const dictation = (over: Partial<Dictation>) =>
  ({ supported: true, listening: false, heard: "", error: null, start: vi.fn(), stop: vi.fn(), ...over }) as unknown as Dictation;

describe("VoiceStatus", () => {
  it("announces a change of state, never the words as they are heard", () => {
    const { rerender } = render(<VoiceStatus dictation={dictation({})} readAloud={readAloud} />);
    const live = screen.getByTestId("tutor-voice-announce");
    expect(live).toHaveAttribute("aria-live", "polite");
    expect(screen.getByTestId("tutor-voice-status")).not.toHaveAttribute("aria-live");

    rerender(<VoiceStatus dictation={dictation({ listening: true, heard: "what" })} readAloud={readAloud} />);
    expect(live.textContent).toMatch(/^Listening/);
    rerender(<VoiceStatus dictation={dictation({ listening: true, heard: "what is recursion" })} readAloud={readAloud} />);
    expect(live.textContent).not.toMatch(/recursion/);
    expect(screen.getByTestId("tutor-voice-status").textContent).toMatch(/what is recursion/);

    rerender(<VoiceStatus dictation={dictation({})} readAloud={readAloud} />);
    expect(live.textContent).toBe("Stopped listening");

    rerender(<VoiceStatus dictation={dictation({ error: "Microphone access is blocked." })} readAloud={readAloud} />);
    expect(live.textContent).toBe("Microphone access is blocked.");
  });
});
