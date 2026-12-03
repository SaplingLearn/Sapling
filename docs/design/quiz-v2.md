# Quiz v2 — design (Phase 1 of 3)

**Status:** approved by the owner (2026-12-03). Nothing here is built yet; learning-system changes
must pass §21 before rollout.
**Branch:** `feat/quiz-v2`, cut from the AI learning system branch (PR #866, `feat/learning-loop-reland`), not from `main`.
**Flag:** `quiz_v2` (per-user, default off).
**Learning system:** everything about belief, evidence, review and misconceptions is the learning
loop's (`backend/learning/**`, `docs/learning-loop/**`). This quiz is a new *surface* on that system,
not a second brain. §19 is the integration; §8 is how mastery works through it.
**Reference UI:** the "Sapling Quiz Design Handoff" artifact, `project/Quiz Simulation.dc.html`
(plus `Quiz Setup`, `Quiz Launcher 7`, `Quiz Session`, `qtype-previews.js`). Where this doc and the
simulation disagree on *look*, the simulation wins. Where they disagree on *behaviour*, this doc wins
and the simulation gets fixed.

Phases:

1. **This doc.** Data model, endpoints, the 26 question types, generation, grading, mastery math,
   every user action and failure. Sign-off gate.
2. **Backend.** Migrations, `services/quiz_v2/`, agents, routes, tests (unit + function-mode E2E
   handlers). Old quiz untouched.
3. **Frontend.** `components/quizV2/**` matching the simulation, wired to the backend, Playwright
   journeys. Then flag rollout.
4. **Replacement.** A separate follow-up PR, after the flag is at 100%, deletes the old quiz (§14, §18).

Phases 2 and 3 ship in **one PR** (`feat/quiz-v2`, many commits, flag off). Phase 4 is its own PR.

---

