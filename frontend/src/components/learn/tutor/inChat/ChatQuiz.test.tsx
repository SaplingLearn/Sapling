// @vitest-environment jsdom
/**
 * The quiz taken in the chat (the owner's "Tutor artifacts: what goes where"):
 * the quiz's own session, drawn as check-like turns. A practice set marks each
 * answer as it is given with a quiet line and ends on a one-line summary with
 * "Review in Quiz"; a written question is answered in the conversation's
 * composer; the plan's practice exam holds every verdict to the end and then
 * ends the exam on the server.
 */
import React from "react";
import { cleanup, configure, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
const quizApi = vi.hoisted(() => ({
  fetchQuizConfig: vi.fn(), generateQuiz: vi.fn(), answerQuestion: vi.fn(), submitQuiz: vi.fn(),
  getAttempt: vi.fn(), listAttempts: vi.fn(), describeConcept: vi.fn(), abandonAttempt: vi.fn(),
}));
vi.mock("@/lib/quiz/api", () => quizApi);
const loop = vi.hoisted(() => ({ finishLoopExam: vi.fn() }));
vi.mock("@/lib/loopExam", () => loop);
const arts = vi.hoisted(() => ({ linkPracticeAttempt: vi.fn(), listArtifacts: vi.fn(), listMistakes: vi.fn() }));
vi.mock("../../chat/artifacts/api", () => arts);
const lib = vi.hoisted(() => ({ fetchGamificationMe: vi.fn() }));
vi.mock("@/lib/api", async (orig) => ({ ...(await orig<typeof import("@/lib/api")>()), ...lib }));

import type { ChatArtifactRow } from "@/lib/api";
import { resetQuizConfigCache } from "@/lib/quiz/useQuizConfig";
import type { QuizItem, WireQuestion } from "@/lib/quiz/types";
import { ChatQuiz } from "./ChatQuiz";
import { ChatExam, ExamResults } from "./ChatExam";
import { ChatPractice } from "./ChatArtifacts";
import { useAnyRunOpen, useComposerClaim } from "./composerClaim";
import { CHAT_QUIZ_COPY, examPlan, summaryLines, typedInComposer, verdictLines } from "./chatQuizModel";

const mc = (id: number, stem = `Q${id}?`): WireQuestion => ({ id, question: stem, difficulty: "medium", type: "multiple_choice",
  options: [{ label: "A", text: "first" }, { label: "B", text: "second" }] });
const written = (id: number): WireQuestion => ({ id, question: `Write ${id}`, difficulty: "medium", type: "short_answer", options: [] });
const generated = (quizId: string, questions: WireQuestion[]) => ({ quiz_id: quizId, requested_difficulty: "medium", resolved_difficulty: "medium",
  requested_count: questions.length, delivered_count: questions.length, questions });
const answer = (index: number, correct: boolean) => ({ question_index: index, question_id: index + 1, is_correct: correct, correct_index: 0,
  explanation: correct ? "" : "Because A.", next_question: null, recorded: true });
const scored = (score: number, total: number) => ({ score, total, mastery_before: 0.3, mastery_after: 0.4, results: [] });
const NAMES = new Map([["n1", "Recursion"], ["n2", "Trees"]]);

beforeEach(() => {
  resetQuizConfigCache();
  quizApi.fetchQuizConfig.mockResolvedValue({ num_questions: { min: 1, max: 10, options: [5] }, difficulties: ["medium"], question_types: ["multiple_choice"] });
  lib.fetchGamificationMe.mockResolvedValue(null);
  arts.linkPracticeAttempt.mockResolvedValue({});
});
afterEach(() => { cleanup(); vi.resetAllMocks(); });
// a quiz run is several chained requests: room for a loaded machine
configure({ asyncUtilTimeout: 5000 });

const pick = async (letter: string) => {
  const turn = await screen.findByTestId("chat-quiz-question");
  fireEvent.click(within(turn).getByTestId(`chat-quiz-option-${letter}`));
  fireEvent.click(within(turn).getByTestId("chat-quiz-submit"));
};

describe("the model", () => {
  it("spreads an exam over its concepts, at most its question count", () => {
    expect(examPlan(["a", "b"], 5)).toEqual({ concepts: ["a", "b"], perConcept: 2 });
    expect(examPlan(["a", "a", "b", "c", "d", "e", "f"], 5)).toEqual({ concepts: ["a", "b", "c", "d", "e"], perConcept: 1 });
    expect(examPlan(["a"], 5)).toEqual({ concepts: ["a"], perConcept: 5 });
  });

  it("types a written answer in the composer, never a kit's or an option's", () => {
    const item = (q: WireQuestion): QuizItem => ({ index: 0, question: q, selectedIndex: null, verdict: null, flagged: false });
    expect(typedInComposer(item(written(1)))).toBe(true);
    expect(typedInComposer(item(mc(1)))).toBe(false);
  });

  it("reads a verdict as quiet lines, and a run as its score", () => {
    const base: QuizItem = { index: 0, question: mc(1), selectedIndex: 1, flagged: false, verdict: { isCorrect: false, correctIndex: 0, explanation: "Because A." } };
    // the record marks the right option itself: the lines are the check's, then the why
    expect(verdictLines(base)).toEqual({ correct: false, notes: ["Because A."] });
    expect(verdictLines({ ...base, verdict: { isCorrect: true, correctIndex: 0, explanation: "" } })).toEqual({ correct: true, notes: [] });
    // a written miss has no row to mark: it says the expected answer
    const typed: QuizItem = { ...base, question: written(1), verdict: { isCorrect: false, correctIndex: -1, correctAnswer: "a base case", explanation: "" } };
    expect(verdictLines(typed)).toEqual({ correct: false, notes: ["The expected answer is a base case."] });
    const run = (name: string, score: number) => ({ conceptId: name, name, attemptId: name, items: [], result: scored(score, 2) });
    expect(summaryLines("practice", [run("Recursion", 1)])).toEqual(["You got 1 of 2 right."]);
    expect(summaryLines("exam", [run("Recursion", 1), run("Trees", 2)])).toEqual(["Practice exam done: 3 of 4 right.", "Recursion: 1 of 2", "Trees: 2 of 2"]);
  });
});

describe("a practice set in the chat", () => {
  it("asks each question as a turn, marks each answer as it is given, and ends on the score", async () => {
    quizApi.generateQuiz.mockResolvedValue(generated("qa", [mc(1), mc(2)]));
    quizApi.answerQuestion.mockResolvedValueOnce(answer(0, true)).mockResolvedValueOnce(answer(1, false));
    quizApi.submitQuiz.mockResolvedValue(scored(1, 2));
    const onAttempt = vi.fn();
    render(<ChatQuiz userId="u1" mode="practice" concepts={["n1"]} names={NAMES} courseId="cs" perConcept={5} back="/learn?resume=s1" onAttempt={onAttempt} />);
    expect((await screen.findByTestId("chat-quiz-writing")).textContent).toBe(CHAT_QUIZ_COPY.writing("Recursion"));
    await waitFor(() => expect(quizApi.generateQuiz).toHaveBeenCalled());
    expect(quizApi.generateQuiz.mock.calls[0][0]).toMatchObject({ conceptNodeId: "n1", numQuestions: 5, explicitConcept: true });
    const first = await screen.findByTestId("chat-quiz-question");
    expect(first.textContent).toContain("Quiz");
    expect(first.textContent).toContain("Recursion");
    expect(first.textContent).toContain("1 of 2");
    await waitFor(() => expect(onAttempt).toHaveBeenCalledWith("qa"));
    await pick("A");
    // the record stays, with its quiet verdict; the next question is the next turn
    await waitFor(() => expect(screen.getAllByTestId("chat-quiz-record")).toHaveLength(1));
    expect(screen.getByTestId("chat-quiz-verdict").textContent).toBe("Right");
    // the next question arrives on the effect that advances past "answered", so
    // the record can be in the DOM a tick before it (as at line ~197)
    await waitFor(() => expect(screen.getByTestId("chat-quiz-question").dataset.index).toBe("1"));
    await pick("B");
    const summary = await screen.findByTestId("chat-quiz-summary");
    expect(summary.textContent).toContain("You got 1 of 2 right.");
    expect(screen.getByTestId("chat-quiz-review").getAttribute("href")).toBe("/quiz?concept=n1&from=link&return=%2Flearn%3Fresume%3Ds1");
    const verdicts = screen.getAllByTestId("chat-quiz-verdict");
    // the check's lines: "Not quite", the why; the record marks the right row
    expect(verdicts[1].textContent).toBe("Not quiteBecause A.");
    expect(screen.getByTestId("chat-quiz-record-1-option-A").textContent).toContain("Correct");
    expect(quizApi.submitQuiz).toHaveBeenCalledWith("qa", expect.anything(), expect.anything());
    // no coloured card: the verdict is text only
    expect(document.querySelector(".quiz-question__verdict-card")).toBeNull();
  });

  it("takes a written answer from the composer while the question is open", async () => {
    quizApi.generateQuiz.mockResolvedValue(generated("qw", [written(1)]));
    quizApi.answerQuestion.mockResolvedValue({ ...answer(0, true), answer_text: "a base case" });
    quizApi.submitQuiz.mockResolvedValue(scored(1, 1));
    // the conversation's composer, as LoopLearn reads the claim
    function Composer() {
      const claim = useComposerClaim();
      return claim && <button type="button" data-testid="composer" data-placeholder={claim.placeholder} data-label={claim.answer?.label}
        onClick={() => claim.send("a base case")} />;
    }
    // the turn actions ("Check me on …") wait while the quiz is open (useAnyRunOpen)
    function RunOpen() {
      return <span data-testid="run-open">{String(useAnyRunOpen())}</span>;
    }
    render(<><Composer /><RunOpen /><ChatQuiz userId="u1" mode="practice" concepts={["n1"]} names={NAMES} courseId={null} perConcept={5} back="/learn" /></>);
    expect(screen.getByTestId("run-open").textContent).toBe("true");
    const turn = await screen.findByTestId("chat-quiz-question");
    expect(within(turn).queryByTestId("chat-quiz-submit")).toBeNull();
    const composer = await screen.findByTestId("composer");
    expect(composer.dataset).toMatchObject({ placeholder: CHAT_QUIZ_COPY.placeholder, label: "Your answer" });
    fireEvent.click(composer);
    await waitFor(() => expect(quizApi.answerQuestion).toHaveBeenCalledWith("qw", expect.objectContaining({ answerText: "a base case" })));
    await screen.findByTestId("chat-quiz-summary");
    expect(screen.queryByTestId("composer")).toBeNull();
    expect(screen.getByTestId("chat-quiz-written").textContent).toBe("a base case");
    expect(screen.getByTestId("run-open").textContent).toBe("false");
  });
});

describe("a chat's practice set row", () => {
  const row = (content: Record<string, unknown>): ChatArtifactRow => ({ id: "r1", kind: "practice", title: "Practice: Recursion", course_id: "cs",
    session_id: "s1", created_at: "2026-12-06T10:00:00Z", content: { concept_ids: ["n1"], concept_name: "Recursion", ...content } } as unknown as ChatArtifactRow);

  it("starts at once when made on this screen, and keeps the quiz it started", async () => {
    quizApi.generateQuiz.mockResolvedValue(generated("qn", [mc(1)]));
    render(<ChatPractice row={row({})} userId="u1" live answerable back="/learn" />);
    await screen.findByTestId("chat-quiz-question");
    await waitFor(() => expect(arts.linkPracticeAttempt).toHaveBeenCalledWith("u1", "r1", "qn"));
  });

  it("shows a finished quiz as its score after a reload", async () => {
    quizApi.getAttempt.mockResolvedValue({ quiz_id: "qd", status: "completed", resumable: false, difficulty: "medium", concept_node_id: "n1",
      questions: [], responses: [], score: 4, total: 5, created_at: "" });
    render(<ChatPractice row={{ ...row({ attempt_id: "qd" }), id: "r2" }} userId="u1" live={false} answerable back="/learn" />);
    expect((await screen.findByTestId("chat-quiz-summary")).textContent).toContain("You got 4 of 5 right.");
    expect(quizApi.generateQuiz).not.toHaveBeenCalled();
  });

  it("offers an older set not yet taken, and shows nothing to answer in a transcript", async () => {
    quizApi.generateQuiz.mockReturnValue(new Promise(() => {}));
    render(<ChatPractice row={{ ...row({}), id: "r3" }} userId="u1" live={false} answerable back="/learn" />);
    expect(screen.getByTestId("chat-quiz-offer").textContent).toContain(CHAT_QUIZ_COPY.ready(5, "Recursion"));
    fireEvent.click(screen.getByTestId("chat-quiz-start"));
    await waitFor(() => expect(quizApi.generateQuiz).toHaveBeenCalledTimes(1));
    cleanup();
    render(<ChatPractice row={{ ...row({}), id: "r4" }} userId="u1" live answerable={false} back="/learn" />);
    expect(screen.queryByTestId("chat-practice")).toBeNull();
  });
});

describe("the plan's practice exam", () => {
  it("runs a quiz per concept with every verdict held to the end, then ends the exam for the plan", async () => {
    quizApi.generateQuiz.mockImplementation(({ conceptNodeId }: { conceptNodeId: string }) =>
      Promise.resolve(generated(`q-${conceptNodeId}`, [mc(1, `${conceptNodeId}?`)])));
    quizApi.answerQuestion.mockResolvedValueOnce(answer(0, false)).mockResolvedValueOnce(answer(0, true));
    quizApi.submitQuiz.mockResolvedValueOnce(scored(0, 1)).mockResolvedValueOnce(scored(1, 1));
    const scope = { done: true, phase: "plan", practice_exam_results: [{ concept_id: "n1", score: 0, total: 1 }, { concept_id: "n2", score: 1, total: 1 }] };
    loop.finishLoopExam.mockResolvedValue(scope);
    const onDone = vi.fn();
    render(<ChatExam exam={{ concept_ids: ["n1", "n2"], questions: 2 }} userId="u1" sessionId="s1" names={NAMES} courseId="cs" back="/learn?resume=s1" onDone={onDone} />);
    expect((await screen.findByTestId("chat-quiz-writing")).textContent).toBe(CHAT_QUIZ_COPY.writingExam);
    await pick("B");
    // the next concept's quiz follows; the answer stays without its verdict
    await waitFor(() => expect(screen.getByTestId("chat-quiz-question").textContent).toContain("n2?"));
    expect(screen.getByTestId("chat-quiz-record").textContent).toContain("Practice exam");
    expect(screen.queryByTestId("chat-quiz-verdict")).toBeNull();
    expect(quizApi.generateQuiz.mock.calls.map((c) => c[0].numQuestions)).toEqual([1, 1]);
    await pick("A");
    const summary = await screen.findByTestId("chat-quiz-summary");
    expect(summary.textContent).toContain("Practice exam done: 1 of 2 right.");
    expect(summary.textContent).toContain("Recursion: 0 of 1");
    expect(screen.getAllByTestId("chat-quiz-verdict")).toHaveLength(2);
    expect(onDone).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("chat-exam-next"));
    await waitFor(() => expect(onDone).toHaveBeenCalledWith(scope));
    // the server is told which quizzes the exam was, in the order taken
    expect(loop.finishLoopExam).toHaveBeenCalledWith("s1", "u1", ["q-n1", "q-n2"]);
  });

  it("keeps a taken exam's results as the server has them: the score, each concept's, and Review in Quiz", () => {
    render(<ExamResults results={[{ concept_id: "n1", score: 0, total: 1 }, { concept_id: "n2", score: 1, total: 1 }]} names={NAMES} back="/learn?resume=s1" />);
    const results = screen.getByTestId("chat-exam-results");
    expect(within(results).getByTestId("chat-quiz-summary").textContent).toContain("Practice exam done: 1 of 2 right.");
    expect(results.textContent).toContain("Recursion: 0 of 1");
    expect(results.textContent).toContain("Trees: 1 of 1");
    expect(within(results).getByTestId("chat-quiz-review").getAttribute("href")).toContain("concept=n1");
    // nothing to go on to: the session has moved on
    expect(screen.queryByTestId("chat-exam-next")).toBeNull();
  });
});
