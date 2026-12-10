// The rows a chat makes in the E2E lane's function mode
// (docs/design/tutor-artifacts-in-chat.md): the lesson bodies are
// backend/agents/function_handlers_e2e.py's E2E_TUTOR_ARTIFACTS, byte for
// byte (the title is the row's, the rest its `content`); the deck and the
// practice set are reference rows as services/tutor_artifacts/references.py
// stores them (the deck is E2E_FLASHCARDS' three cards; the concept a journey names).
import type { ChatArtifactRow } from "@/lib/api";

export const E2E_TUTOR_ARTIFACTS = {
  example: {
    title: "[e2e-function-model] Summing a list recursively",
    problem: "Find sum([2, 3, 4]) with a recursive function.",
    steps: [
      { title: "Base case", math: "sum([]) = 0", why: "An empty list adds up to nothing." },
      { title: "Recursive step", math: "sum([2, 3, 4]) = 2 + sum([3, 4])", why: "Take the first item off and sum the rest." },
      { title: "Unwind", math: "2 + (3 + (4 + 0)) = 9", why: "Each call returns to the one that made it." },
    ],
    result: "sum([2, 3, 4]) returns 9.",
  },
  trace: {
    title: "[e2e-function-model] fact(2), step by step",
    code: "def fact(n):\n    if n == 0:\n        return 1\n    return n * fact(n - 1)",
    steps: [
      { line: 0, frames: [{ call: "fact(2)", state: "running" }], caption: "fact(2) starts." },
      { line: 3, frames: [{ call: "fact(2)", state: "waiting" }, { call: "fact(1)", state: "running" }], caption: "fact(2) waits on fact(1)." },
      { line: 2, frames: [{ call: "fact(2)", state: "waiting" }, { call: "fact(1)", state: "waiting" }, { call: "fact(0)", state: "returned", value: "1" }], caption: "fact(0) is the base case and returns 1." },
    ],
    tags: { "1": "base case", "3": "recursive step" },
  },
  diagram: {
    title: "[e2e-function-model] Finding 7: array against linked list",
    tracks: [
      { label: "Array", steps: [{ cells: [{ label: "3" }, { label: "7", on: true }], caption: "Index 1 is one jump." }] },
      { label: "Linked list", steps: [
        { cells: [{ label: "3", on: true }, { label: "7" }], caption: "Start at the head." },
        { cells: [{ label: "3" }, { label: "7", on: true }], caption: "Follow one link." },
      ] },
    ],
    columns: ["Array", "Linked list"],
    rows: [{ label: "Read by index", cells: ["O(1)", "O(n)"], emphasis: true },
      { label: "Insert at front", cells: ["O(n)", "O(1)"] }],
  },
  sheet: {
    title: "[e2e-function-model] Recursion cheat sheet",
    takeaways: ["Every recursive function needs a base case.", "Each call works on a smaller input."],
    columns: [], rows: [],
    traps: [{ title: "No base case", fix: "Write the base case first, then the step." }],
    template: {
      title: "Recursive function",
      code: "def f(n):\n    if n == 0:\n        return base\n    return combine(n, f(n - 1))",
      tags: { "1": "base case", "3": "recursive step" },
    },
  },
} as const;

export const COURSE = "rich-course-cs101";
export const SESSION = "s-chat";
export const TOPIC = "Gradient Descent";
export const NODE = "n-gd";

const at = (n: number) => `2026-12-05T10:0${n}:00+00:00`;

function lesson(kind: keyof typeof E2E_TUTOR_ARTIFACTS, n: number): ChatArtifactRow {
  const { title, ...content } = E2E_TUTOR_ARTIFACTS[kind];
  return { id: `row-${kind}`, course_id: COURSE, session_id: SESSION, kind, title, topic: TOPIC, content: content as Record<string, unknown>, created_at: at(n) };
}

/** One row of each kind a chat makes, oldest first. */
export const MADE_ROWS: ChatArtifactRow[] = [
  lesson("sheet", 1), lesson("example", 2), lesson("trace", 3), lesson("diagram", 4),
  { id: "row-flashcards", course_id: COURSE, session_id: SESSION, kind: "flashcards", title: `${TOPIC} flashcards`, topic: TOPIC,
    content: { topic: TOPIC, count: 3, card_ids: ["fc1", "fc2", "fc3"] }, created_at: at(5) },
  { id: "row-practice", course_id: COURSE, session_id: SESSION, kind: "practice", title: `Practice: ${TOPIC}`, topic: TOPIC,
    content: { concept_ids: [NODE], concept_name: TOPIC }, created_at: at(6) },
];

/** The deck's cards as the Flashcards list reads them: E2E_FLASHCARDS, filed on the topic. */
export const DECK_CARDS = [
  { front: "[e2e-function-model] What must every recursive function have?", back: "A base case that stops the recursion." },
  { front: "[e2e-function-model] What does the recursive step do?", back: "It calls the function on a smaller version of the same problem." },
  { front: "[e2e-function-model] What happens without a base case?", back: "The calls never stop, and the call stack overflows." },
].map((c, i) => ({ id: `fc${i + 1}`, topic: TOPIC, course_id: COURSE, ...c }));
