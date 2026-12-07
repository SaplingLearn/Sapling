# Quiz v2 — rollout

How to take the new quiz from "merged, off" to "on for everyone", and how to
stop if it goes wrong. Written for the person doing it, not as a summary of
the design — for that, read `docs/design/quiz-v2.md`.

Two flags gate everything:

| flag | scope | default | what it does |
|---|---|---|---|
| `quiz_v2` | per user | off | the `/api/quiz/v2` router 404s while it is off, so the feature does not exist for that student |
| `mastery_xp` | **global** | off | XP is read from mastery instead of the activity ledger (§9.4) |

With both off the product behaves exactly as it does today. That is pinned,
not hoped: `tests/test_quiz_learning_flags_off.py` holds the old quiz's
request and route flow byte-identical.

---

## 1. Before you turn anything on

### Apply the migrations

Eight, all append-only and all applied against a local Postgres 15 during
development:

```
20261206200000_quiz_v2_flag.sql
20261206200100_quiz_v2_sessions.sql
20261206200200_quiz_v2_items_responses.sql
20261206200300_quiz_v2_sources.sql
20261206200400_mastery_xp.sql
20261206200500_mastery_events_quiz_surface.sql
20261206200600_quiz_v2_events.sql
20261206200700_chunk_profiles.sql
```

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

### Baseline the XP ledger

Only when you are about to turn `mastery_xp` on. It writes one
`cause='baseline'` row per student so nobody's first post-flag answer is
credited with their entire history:

```bash
dotenv -f .env.staging run -- python scripts/backfill_mastery_xp.py --dry-run
dotenv -f .env.staging run -- python scripts/backfill_mastery_xp.py
```

---

## 2. Staging

```bash
# 1. the flag, for yourself only
curl -X POST "$STAGING/api/admin/flags/quiz_v2/targets" \
     -H "Cookie: $ADMIN_COOKIE" -H 'Content-Type: application/json' \
     -d '{"user_id": "<your user id>", "variant": "on"}'

# 2. the lanes
cd backend && python -m pytest tests/ -q
RUN_INTEGRATION=1 SAPLING_MODEL_MODE=function \
  SAPLING_FUNCTION_HANDLERS=agents.function_handlers_e2e \
  python -m pytest -m integration -q

# 3. the E2E stack and its judges
make e2e
cd backend && venv/Scripts/python -m e2e_oracles quiz_v2 learn_loop ciphertext

# 4. accessibility (A135: every student surface, every key state)
cd frontend && npx playwright test e2e/a11y.spec.ts e2e/learn-keyboard.spec.ts
```

The `quiz_v2` oracle passes cleanly on a stack without the migrations, so a
clean run there is only meaningful **after** step 1.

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
or a handful of `shape_invalid`, and `concepts` matching what Setup offered.
A consistent `gate_dropped` count means the writer and the checker disagree
about something — read the items before turning the flag on for anyone else.

---

## 3. The staff check — 20 sessions

Run these yourself before any student sees it. One line each, and the point
is the ones that are *supposed* to be refused.

**Generation (6)**

1. Quick / Learn, one concept with a good library → 5 items, all cited.
2. Standard / Best for next exam, three concepts → 12 items, exam-leaning.
3. Deep / Custom, every type enabled → 20 items, no type more than ~30%.
4. A concept with **no** material → every item labelled "General practice",
   none claiming a document.
5. A course with no graph → Setup says so rather than offering an empty list.
6. A second session on the same concept → different questions from the first
   (the E6 repetition guard).

**Answering (7)**

7. A correct `mc` → mastery bar moves, XP rises, key revealed after.
8. A wrong `mc` marked **Sure** → a misconception is recorded; check
   `misconceptions` for the row.
9. Three hints then Skip → skip unlocks only at the third, item returns at
   the end, and the correct answer after a hint earns **half** weight.
10. A hint on every type → never states the answer (invariant 27).
11. Try again after a wrong answer → allowed once; after a *partial* answer
    → refused.
12. An `explain` answer pasted from the passage → graded, scored, and marked
    assisted (A164).
13. Check twice very fast → one response row, one XP row.

**Finishing (4)**

14. Retry round → isomorphs, not the items you missed.
15. Report a problem → the item stops counting; the note is **not** in
    `quiz_v2_item_events.meta`.
16. Complete, then complete again → nothing stamped twice.
17. Leave mid-quiz, return within 7 days → resumes on the first unanswered
    item with the stopwatch restored.

**The flags (3)**

18. `quiz_v2` off for your user → every `/api/quiz/v2` path 404s, and the old
    quiz is unchanged.
19. `mastery_xp` off → `/api/gamification/me` returns the ledger's numbers,
    exactly as before.
20. `mastery_xp` on, then off again → the old numbers come back. Nothing is
    rewritten; the seam just reads the other source.

---

## 4. Turning it on

`quiz_v2` is per-user, so roll it the usual way: yourself, then staff, then
a cohort, then everyone. Watch between each step.

`mastery_xp` is **global and goes on for everyone at once** — never by
percentage. Two students on different XP scales share one leaderboard, and
that is a bug nobody can explain. Run the baseline backfill first.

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

Both flags have env kill switches that beat every stored rule:

```bash
SAPLING_FLAG_QUIZ_V2=off
SAPLING_FLAG_MASTERY_XP=off
```

Turning `quiz_v2` off strands nothing: a session in progress becomes
unreachable rather than lost, and resumes if you turn it back on inside the
7-day window. Turning `mastery_xp` off restores the ledger's numbers
immediately — `award_xp` never stopped writing `xp_events`, so the old
total is still correct and nothing has to be rebuilt.

**What a rollback does not undo:** evidence. A quiz answer is graded
evidence and moves mastery through the single writer, exactly as a Tutor
answer does; turning the flag off stops new answers, it does not retract old
ones. If an item turns out to be wrong, retire it through the admin review
queue, which voids its evidence properly (A123).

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
quiz opens the new one (§14). It is a separate PR, after 100% rollout.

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
>    Verify the `quiz_v2` flag is at 100% and no `quiz_attempts` row is
>    younger than the resume window before removing a writer.
> 2. **History survives.** Past attempts stay readable. If that means
>    keeping a read path for the old tables, keep it and say so — a student
>    losing their quiz history is a worse outcome than a tidy diff.
> 3. **The learning system is untouched.** Both quizzes were clients of it;
>    removing one client changes no belief, no weight and no amendment.
>    §19.4 Q8 (remove `exam_twin`) belongs to this PR — it removes a mode of
>    the OLD quiz, which is why it was deferred out of Phase 2/3.
> 4. **The flag goes last.** Remove `quiz_v2` from the registry only once
>    nothing reads it, so the kill switch exists for as long as there is
>    anything to kill.
>
> Then: `services/quiz_v2/` loses its `v2`, the PR #846 migration check
> (§15.8) is done, and `CLAUDE.md`'s repo map says "the quiz" again.
