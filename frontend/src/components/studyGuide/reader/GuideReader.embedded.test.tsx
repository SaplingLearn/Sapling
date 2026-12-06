// @vitest-environment jsdom
/**
 * The reader embedded in another surface (the Tutor's artifacts pane): the
 * same guide, read marks and check answers through the same API, without the
 * page's top bar, Export PDF or ask box, and with one link out to Study.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

vi.mock("next/dynamic", async () => (await import("@/test-utils/mockNextDynamic")).mockNextDynamicModule());
const routerPush = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: routerPush }) }));
vi.mock("@/components/quiz/question/askTurn", async importOriginal => ({
  ...(await importOriginal<typeof import("@/components/quiz/question/askTurn")>()),
  openTutorSession: vi.fn(),
  chatWithFallback: vi.fn(),
}));
vi.mock("@/context/UserContext", () => ({ useUser: () => ({ userId: "u1", userReady: true }) }));
vi.mock("@/components/chat/MarkdownChat", () => ({
  MarkdownChat: ({ children }: { children: string }) => <p>{children}</p>,
}));
vi.mock("@/lib/studyGuide/api", async importOriginal => ({
  ...(await importOriginal<typeof import("@/lib/studyGuide/api")>()),
  getGuide: vi.fn(),
  patchGuide: vi.fn(),
  generateGuide: vi.fn(),
  regenerateBlock: vi.fn(),
  answerCheck: vi.fn(),
}));

import { ToastProvider } from "@/components/ToastProvider";
import { answerCheck, getGuide, patchGuide } from "@/lib/studyGuide/api";
import { chatWithFallback, openTutorSession } from "@/components/quiz/question/askTurn";

import { GuideReader, OPEN_IN_STUDY } from "./GuideReader";
import { fixtureGuide, NOW } from "./readerTestKit";

const GUIDE_ID = "guide-fixture-1";

async function openEmbedded(href: string | null = "/study/guide/guide-fixture-1", onAsk?: (message: string) => void) {
  vi.mocked(getGuide).mockResolvedValue(fixtureGuide());
  render(
    <ToastProvider>
      <GuideReader guideId={GUIDE_ID} now={NOW} embedded={{ href, onAsk }} />
    </ToastProvider>,
  );
  await screen.findByTestId("guide-title");
  return userEvent.setup();
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(patchGuide).mockResolvedValue({ read_sections: ["s2"], saved_at: null, feedback: null });
});
afterEach(cleanup);

describe("the embedded reader", () => {
  it("loads the guide by its id, with no page top bar and one link to it in Study", async () => {
    await openEmbedded();
    expect(getGuide).toHaveBeenCalledWith("u1", GUIDE_ID);
    expect(screen.getByTestId("guide-reader-embedded")).not.toHaveAttribute("data-guide-reader");
    expect(screen.queryByRole("heading", { level: 1 })).not.toBeInTheDocument();
    expect(screen.queryByTestId("back-link")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: OPEN_IN_STUDY })).toHaveAttribute("href", "/study/guide/guide-fixture-1");
    // the guide's own Read / Skim stays
    expect(screen.getByTestId("guide-mode-skim")).toBeInTheDocument();
  });

  it("has no link out when Study is hidden", async () => {
    await openEmbedded(null);
    expect(screen.queryByTestId("guide-reader-open")).not.toBeInTheDocument();
  });

  it("saves read marks and check answers through the guide's own API", async () => {
    vi.mocked(answerCheck).mockResolvedValue({ correct: true, correct_id: "a", explanation: "Yes.", counted: true, mastery: null });
    const user = await openEmbedded();
    await user.click(screen.getByTestId("guide-section-read-s1"));
    expect(patchGuide).toHaveBeenCalledWith("u1", GUIDE_ID, { read_sections: ["s2", "s1"] });
    await user.click(screen.getByTestId("guide-check-option-s1-i8-a"));
    expect(answerCheck).toHaveBeenCalledWith("u1", GUIDE_ID, "s1-i8", "a");
    expect(await screen.findByTestId("guide-check-result-s1-i8")).toHaveTextContent("Correct.");
  });

  it("offers no Export PDF (it would print the Tutor) and no ask box (the chat is beside it)", async () => {
    const user = await openEmbedded();
    expect(screen.queryByTestId("guide-ask-input")).not.toBeInTheDocument();
    await user.click(screen.getByTestId("guide-menu"));
    expect(screen.getByTestId("guide-menu-save")).toBeInTheDocument();
    expect(screen.queryByTestId("guide-menu-export")).not.toBeInTheDocument();
  });

  it("beside a chat, Ask tutor asks in that chat and never leaves it for a new session", async () => {
    const onAsk = vi.fn();
    const user = await openEmbedded(undefined, onAsk);
    await user.click(screen.getByTestId("guide-concept-s1-i7-1"));
    await user.click(screen.getByTestId("guide-concept-prompt-s1-i7-1"));
    expect(onAsk).toHaveBeenCalledWith("Give me another example of Loops.");
    expect(openTutorSession).not.toHaveBeenCalled();
    expect(chatWithFallback).not.toHaveBeenCalled();
    expect(routerPush).not.toHaveBeenCalled();
  });
});
