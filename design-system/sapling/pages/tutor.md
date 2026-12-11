# Tutor overrides

> Overrides `../MASTER.md` for the Tutor (Clov) only. The Tutor follows the
> owner's Claude Design boards: chat-first, with an Artifacts pane.

## Layout

- Chat is the main column. Artifacts (worked examples, step-throughs, diagrams,
  cheat sheets) open in a pane beside it, like Claude's artifacts sidebar.
- Each class works like a project: its chats are tagged (homework, midterm,
  final, ...) rather than nested under exams.
- Artifact kinds, labels and icons come from `frontend/src/lib/artifactKinds.ts`;
  never hard-code a kind.

## Type and motion

- The tutor's voice is Aleo (`--font-serif`); the student's messages and all
  chrome are SUSE.
- Stream replies token by token. New content (a question, a result) takes focus
  or lands in a live region that was already on the page.
- No typing bounce or pulsing dots; a quiet status line is enough.
