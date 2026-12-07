// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act, cleanup, renderHook } from "@testing-library/react";
import type { ChatMsg } from "@/components/chat/ChatPanel";
import { useOpening } from "./opening";

afterEach(cleanup);

const HISTORY: ChatMsg[] = [{ id: "a1", role: "assistant", content: "Hello there" }];
function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => { resolve = done; });
  return { promise, resolve };
}
const opening = (sessionId: string | null = null) =>
  renderHook(({ sid }: { sid: string | null }) => useOpening(sid), { initialProps: { sid: sessionId } });
const shape = (log: ChatMsg[]) => log.map((m) => `${m.role}:${m.content}`);

describe("useOpening: a start from a page", () => {
  it("the first message carries the Library files it starts with (its chips)", () => {
    const run = deferred();
    const { result } = opening();
    const files = [{ id: "d1", name: "Lecture 3.pdf" }];
    act(() => { void result.current.start("what is in this?", () => run.promise, files); });
    expect(result.current.log([])[0].attachments).toEqual(files);
  });

  it("adds nothing to a session no start from a page opened", () => {
    const { result } = opening("s1");
    expect(result.current.pending).toBe(false);
    expect(result.current.log(HISTORY)).toBe(HISTORY);
    expect(result.current.over("s1")).toBe("s1");
  });

  it("shows what was typed alone until the chat is here (its turn streams below it), then keeps it above the chat's log", async () => {
    const run = deferred();
    const { result, rerender } = opening();
    act(() => { void result.current.start("recursion for the midterm", () => run.promise); });
    expect(result.current.pending).toBe(true);
    expect(shape(result.current.log(HISTORY))).toEqual(["user:recursion for the midterm"]);
    expect(result.current.row(null)?.topic).toBe("recursion for the midterm");
    const said = result.current.log([])[0];

    act(() => result.current.adopt("s9"));
    rerender({ sid: "s9" });
    expect(result.current.pending).toBe(false);
    expect(shape(result.current.log(HISTORY))).toEqual(["user:recursion for the midterm", "assistant:Hello there"]);
    // the same message: its bubble is not remounted when the session arrives
    expect(result.current.log(HISTORY)[0]).toBe(said);
    // the header keeps the name until the session's own row is listed
    expect(result.current.row(null)?.topic).toBe("recursion for the midterm");
    await act(async () => { run.resolve(); });
    expect(shape(result.current.log(HISTORY))).toEqual(["user:recursion for the midterm", "assistant:Hello there"]);

    rerender({ sid: "another" }); // another session on screen: the line is not its
    expect(result.current.log(HISTORY)).toBe(HISTORY);
    expect(result.current.row(null)).toBeNull();
  });

  it("a second start while one is under way changes nothing", () => {
    const { result } = opening();
    act(() => { void result.current.start("Recursion", () => deferred().promise); });
    act(() => { void result.current.start("Trees", async () => {}); });
    expect(result.current.row(null)?.topic).toBe("Recursion");
  });

  it("covers the session being left while it is wrapped up", () => {
    const { result, rerender } = opening("old");
    act(() => { void result.current.start("trees", () => deferred().promise); });
    expect(result.current.pending).toBe(true);
    expect(result.current.over("old")).toBeNull();
    expect(shape(result.current.log(HISTORY))).toEqual(["user:trees"]);
    rerender({ sid: null }); // wrapped up: nothing on screen yet
    expect(result.current.pending).toBe(true);
    rerender({ sid: "resumed" }); // the student opened another session meanwhile
    expect(result.current.pending).toBe(false);
    expect(result.current.log(HISTORY)).toBe(HISTORY);
  });

  it("stands down when the start fails or is refused", async () => {
    const run = deferred();
    const { result } = opening("old");
    act(() => { void result.current.start("trees", () => run.promise); });
    await act(async () => { run.resolve(); }); // nothing was adopted
    expect(result.current.pending).toBe(false);
    expect(result.current.log(HISTORY)).toBe(HISTORY);
    expect(result.current.over("old")).toBe("old");
  });
});
