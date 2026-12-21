# Quiz v2 — rollout

What to do before the new quiz merges, what to watch after, and how to stop
if it goes wrong. Written for the person doing it, not as a summary of
the design — for that, read `docs/design/quiz-v2.md`.

There is no flag. The plan was a per-user `quiz_v2` flag rolled out in
steps; the owner withdrew it on 2026-12-08 in favour of a clean swap. Quiz
v2 is the quiz at `/quiz`: when PR #985 merges and deploys, every student
has it. So everything in §1 to §3 happens before the merge, not after.

Two things follow from that:

- The only switch left is `hide_quiz`, the nav flag that hides the whole
  Quiz destination and 404s `/api/quiz/v2` (bar `GET /resume`). It is a
  stop for an emergency, not a rollout tool.
- PR #985 shipped with the learning system switched off
  (`services/quiz_v2/wire.py::LEARNING_SYSTEM = False`): an answer was graded
  and stored, and wrote no evidence and moved no mastery. PR #1015 turned
  that on. The checks below that are about mastery, misconceptions and
  evidence are marked "(#1015)" and pass only from there on. Answers given
  between the two (2026-12-10 until #1015 deployed) wrote no evidence.

---

## 1. Before the merge

### Apply the migrations

All append-only, and all applied against a local Postgres 15 during
development:

```
20261206200000_quiz_v2_flag.sql
20261206200100_quiz_v2_sessions.sql
20261206200200_quiz_v2_items_responses.sql
20261206200300_quiz_v2_sources.sql
20261206200600_quiz_v2_events.sql
20261206200700_chunk_profiles.sql
20261206200900_quiz_v2_items_is_spare.sql
20261207004531_quiz_v2_item_events_text_id.sql
20261207035518_user_settings_quiz_skip_anytime.sql
20261207041645_quiz_v2_sessions_hub_delta.sql
20261207042108_quiz_v2_sessions_version_draft.sql
```

The first one seeds a `quiz_v2` flag row that nothing reads any more. The
journal migrations (`…_mastery_events_quiz_surface.sql`,
`…_evidence_commit_accepts_quiz_surface.sql`) came with #1015 and must be
applied before its code.

```bash
cd backend
dotenv -f .env.staging run -- python -m db.migrate
```

Then confirm the posture, because every one of these tables is service-only
(bucket E) and a missing REVOKE is a silent read path:

```bash
RUN_INTEGRATION=1 python -m pytest tests/integration/test_rls_lockdown_db.py \
    tests/integration/test_rls_policies_db.py -q
```

### Profile the library

Every chunk indexed before v2 has no `chunk_profiles` row, so the planner
sees no affordances and routes **every** concept to `general` — the whole
library is there and none of it is usable. Nothing schedules this; run it.

```bash
cd backend
dotenv -f .env.staging run -- python scripts/backfill_chunk_profiles.py --course <id> --dry-run
dotenv -f .env.staging run -- python scripts/backfill_chunk_profiles.py --course <id>
```

Safe to stop and re-run: it asks for the unprofiled chunks each pass, so a
second run does what the first did not reach and re-does nothing.

---

## 2. Staging

Staging has the quiz as soon as the branch is deployed there; there is
nothing to turn on.

```bash
# 1. the lanes
cd backend && python -m pytest tests/ -q
RUN_INTEGRATION=1 SAPLING_MODEL_MODE=function \
  SAPLING_FUNCTION_HANDLERS=agents.function_handlers_e2e \
  python -m pytest -m integration -q

# 2. the E2E stack and its judges
make e2e
cd backend && venv/bin/python -m e2e_oracles --check quiz_v2 --check learn_loop --check ciphertext

# 3. accessibility (A135: every student surface, every key state)
cd frontend && npx playwright test e2e/a11y.spec.ts e2e/quiz-v2-a11y.spec.ts e2e/learn-keyboard.spec.ts

# 4. every question type through the real writer (needs ANTHROPIC_API_KEY, no database)
cd backend && venv/bin/python -m scripts.quiz_v2_generate_all_types
```

The `quiz_v2` oracle passes cleanly on a stack without the migrations, so a
clean run there is only meaningful **after** they are applied.

Step 4 matters because function mode has no retrieval: `calc`, `steps`,
`passage` and `highlight` are never planned in the E2E lane, and `label`
only on a concept a curated diagram template names. The harness asks the
real writer for one slot of each of the 26 types and of the planned
variants (`mc.multi`, `sequence.rank`), runs the server's gates and checks
on them, and exits 0 only when each has a servable, gradable item.

### Live evaluation

The eval lanes run against recorded cassettes. To judge real generation
quality on staging, run one session per preset and read the
`generation_json` each leaves behind:

```bash
dotenv -f .env.staging run -- python - <<'PY'
from db.connection import table
rows = table("quiz_v2_sessions").select(
    "id,preset,length,generation_json,created_at",
    order="created_at.desc", limit=20) or []
for r in rows:
    g = r.get("generation_json") or {}
    print(f"{r['preset']:14} {g.get('served')}/{g.get('wanted')} "
          f"concepts={g.get('concepts')} dropped={g.get('dropped')}")
PY
```

What good looks like: `served == wanted` on most sessions, `dropped` empty
or a handful of `shape_invalid`, and `concepts` matching what the quiz home offered.
A consistent `gate_dropped` count means the writer and the checker disagree
about something: read the items before merging.

---

## 3. The staff check — 18 sessions

Run these yourself before any student sees it. One line each, and the point
is the ones that are *supposed* to be refused.

**Generation (6)**

1. Quick / Learn, one concept with a good library → 5 items, all cited.
2. Standard / Best for next exam, three concepts → 12 items, exam-leaning.
3. Deep / Custom, every type enabled → 20 items, no type more than ~30%.
4. A concept with **no** material → every item labelled "General practice",
   none claiming a document.
5. A course with no graph → the quiz home says so rather than offering an empty list.
6. A second session on the same concept → different questions from the first
   (the repeat check reads quiz v2's own items, `store.recent_questions`).

**Answering (7)**

7. A correct `mc` → key revealed after; the mastery bar moves (#1015).
8. A wrong `mc` marked **Certain** → a misconception is recorded; check
   `misconceptions` for the row (#1015).
9. Three hints then Skip → skip unlocks only at the third, item returns at
   the end, and the correct answer after a hint earns **half** weight (#1015).
10. A hint on every type → never states the answer (invariant 27).
11. Try again after a wrong or partly right answer → allowed once, and the
    first attempt's response holds the answer back.
12. An `explain` answer pasted from the passage → graded, scored, and marked
    assisted (A168).
13. Check twice very fast → one response row (and one evidence write, #1015);
    the second request gets the stored answer with `unmoved_reason: "replayed"`.

**Finishing (4)**

14. Retry round → isomorphs, not the items you missed.
15. Report a problem → the item stops counting; the note is **not** in
    `quiz_v2_item_events.meta`.
16. Complete, then complete again → nothing stamped twice.
17. Leave mid-quiz, return within 7 days → resumes on the first unanswered
    item with the answer you were writing restored.

**The gate (1)**

18. `hide_quiz` on for your user → the Quiz destination is gone and every
    `/api/quiz/v2` path 404s except `GET /resume`.

---

## 4. After the merge

There is no step-by-step rollout: the merge is the rollout. Watch these
from the first deploy.

### What to watch (§13)

| event | what a bad number looks like |
|---|---|
| `quiz_v2.session_created` vs `.ready` | the gap IS the generation failure rate |
| `quiz_v2.ready` `dropped` | a rising cause, especially `gate_dropped` |
| `quiz_v2.item_answered` `moved=false` | answers that counted for nothing, by `unmoved_reason` |
| `quiz_v2.ungraded` | our failure rate, separate from wrong answers |
| `quiz_v2.reported` per type | the fastest signal a type's prompt has gone wrong |
| `quiz_v2.abandoned` `answered`/`total` | where people stop — says whether 12 is too many |

### Stopping

There is no `quiz_v2` kill switch, because there is no `quiz_v2` flag. Two
ways to stop:

- `hide_quiz` on (Admin → Flags, or `SAPLING_FLAG_HIDE_QUIZ=on`) hides Quiz
  for everyone and 404s the API. A session in progress becomes unreachable
  rather than lost, and resumes if the flag goes back off inside the 7-day
  window. The old `/quiz` screen is deleted, so this leaves students with
  no quiz, not the old one.
- Revert the merge. That is the only way back to the old quiz screen.

**What stopping does not undo (#1015 onward):** evidence. Once the learning
system is connected, a quiz answer is graded evidence and moves mastery
through the single writer, exactly as a Tutor answer does; hiding the quiz
stops new answers, it does not retract old ones. If an item turns out to be
wrong, retire it through the admin review queue, which voids its evidence
properly (A123). In #985 there is no evidence to undo.

---

## 5. Known exceptions at merge

- **Security / npm audit** fails on `ws` 8.0.0–8.22.2 (GHSA-37g9-w4hg-h9qr,
  high). Inherited: this branch's `frontend/package.json` and
  `package-lock.json` are byte-identical to its base, whose own Security runs
  fail the same way. Not fixed here because bumping a transitive dependency
  inside a quiz PR is a scope decision, and `npm audit fix` on one can
  cascade through the lockfile.
- **type_ratchet** reports exactly one pre-existing error,
  `services/study_guides/verify.py:127`. Confirmed before every commit.
- **Frontend vitest** has a known set of load- and order-dependent failures
  that pass in isolation: `src/components/flashcards/**` (FlashcardsHome,
  SetBuilder, Review), `src/components/Gradebook/modals.dialog.test.tsx`,
  `src/components/TopNav.test.tsx`, `src/lib/licensedFonts.test.ts`, and
  `scripts/complexity_ratchet.test.ts` (which fails on a clean tree).
  Re-run a file alone before treating it as a regression.

---

## 6. Phase 4 — the kickoff prompt

Phase 4 is the replacement: when it merges, no code path, route, table
writer or test of the old quiz remains, and every screen that opened the old
quiz opens the new one (§14). It is a separate PR, after #985 and #1015 have
merged. The `/quiz` screen itself was already swapped in #985; what is left
is the old engine, which the Tutor's in-chat quiz still uses.

> Read `docs/design/quiz-v2.md` §14 and §22 and this file, then replace the
> old quiz with v2 in one PR.
>
> The old quiz is `routes/quiz.py` + `services/quiz/` + `agents/quiz.py` +
> `services/quiz_learning.py`, and the `quiz_attempts` / `quiz_responses` /
> `quiz_context` tables. v2 is `routes/quiz_v2.py` + `services/quiz_v2/`.
>
> Rules, in order of how badly breaking them hurts:
>
> 1. **Nothing is deleted while a student can still be mid-session on it.**
>    Verify no `quiz_attempts` row is younger than the resume window, and
>    that nothing in the app still starts one, before removing a writer.
> 2. **History survives.** Past attempts stay readable. If that means
>    keeping a read path for the old tables, keep it and say so — a student
>    losing their quiz history is a worse outcome than a tidy diff.
> 3. **The learning system is untouched.** Both quizzes were clients of it;
>    removing one client changes no belief, no weight and no amendment.
>    §19.4 Q8 (remove `exam_twin`) belongs to this PR — it removes a mode of
>    the OLD quiz, which is why it was deferred out of Phase 2/3.
> 4. **There is no `quiz_v2` flag to remove.** It was withdrawn before the
>    merge; `20261206200000_quiz_v2_flag.sql` left a row nothing reads.
>
> Then: `services/quiz_v2/` loses its `v2`, the PR #846 migration check
> (§15.8) is done, and `CLAUDE.md`'s repo map says "the quiz" again.
