Work on quiz v2 (PR #985). `$ARGUMENTS` names the frame to build, or is empty.

**Read `docs/design/quiz-v2-build.md` first, in full. It is the only instruction
document for this feature.** Do not read `docs/design/quiz-v2-takeover.md`,
`quiz-v2-read-log.md`, `quiz-v2-implementation-plan.md`, `design-handoff/PLAN.md`
or `design-handoff/HANDOFF.txt` (both gitignored, local to Jack) — all superseded. Never open
`docs/design/quiz-v2-reference/sapling-quiz-handoff.html`; it is 11.7 MB and is
already unpacked beside it in `docs/design/quiz-v2-reference/`.

Then:

1. **If `$ARGUMENTS` is empty**, run quiz-v2-build.md §2 (hour one): merge `main`, seed
   an account, turn on both flags, start the dev stack, and walk every seeded
   session. Fill in the "bucket / needs" column of quiz-v2-build.md §5 from what you
   actually see, commit that, and stop. Report what you found, sorted into
   quiz-v2-build.md §3's three buckets (A needs a backend feed, B needs design work,
   C needs Jack). Do not start building frames in the same session.

2. **If `$ARGUMENTS` names a frame**, do exactly that one frame through quiz-v2-build.md
   §4's loop, and nothing else:
   - find it in quiz-v2-build.md §5 to get its design source file and component
   - read only that frame's section of that one `.dc.html` — grep for its copy,
     then read around the match
   - write the component. Copy text is verbatim, but apply §1b's THREE
     OVERRIDES: flat on the repo's own `@/components/ui` components (keeping
     only the banner, the pill boxes and the progress bar as the handoff draws
     them), NO timer or stopwatch anywhere, and NO learning-system read or
     write. The handoff shows 3D surfaces, clocks and mastery — for this PR it
     is wrong on all three, and must not be followed there.
   - verify ONLY this frame: `npx vitest run <the files you touched>` and
     `npx tsc --noEmit`
   - look at it once in the running app at 1440x900
   - commit the named paths you wrote

**Hard limits, every time:**

- Do not run full suites — not vitest-all, not pytest-all, not `make e2e`. CI
  runs them; read `gh pr checks 985` if you need them.
- Do not `git add -A` or stage from a `diff --name-only` sweep. Stage the paths
  you wrote, by name.
- Do not merge PR #985 or mark it ready for review.
- Every claim cites a file path or a command's output. If you cannot name one,
  do not make the claim.
- Blocked? Add a line to quiz-v2-build.md §6 and move to the next frame. Never stall,
  never guess.

When the frame is done, report in three lines: what you changed, the command
output that verifies it, and what you did not check.
