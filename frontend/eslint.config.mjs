import fs from "node:fs";
import nextCoreWebVitals from "eslint-config-next/core-web-vitals";
import nextTypescript from "eslint-config-next/typescript";

// Files that still hold a function over the complexity limit, read from the
// ratchet's baseline (complexity-baseline.json, keys `<file>::<function>`).
const complexityBaselinedFiles = [
  ...new Set(
    Object.keys(
      JSON.parse(fs.readFileSync(new URL("./complexity-baseline.json", import.meta.url), "utf8"))
        .complexity,
    ).map((key) => key.split("::", 1)[0]),
  ),
].sort();

// The file-size limit, and the files already over it with the line count each
// may not pass (max-lines-baseline.json, see scripts/max_lines_ratchet.mjs).
const MAX_LINES = { max: 800, skipBlankLines: true, skipComments: true };
const maxLinesBaseline = JSON.parse(
  fs.readFileSync(new URL("./max-lines-baseline.json", import.meta.url), "utf8"),
)["max-lines"];

// Bulk suppressions can only baseline a rule that is an ERROR, and CI runs
// with --max-warnings=0, so a rule left at "warn" has no baseline: the day a
// dependency bump adds one (eslint-config-next does, in minor releases), its
// hits in files already on main turn CI red with no way to hold them. Every
// "warn" is therefore promoted to "error" below, where the whole config is
// exported. To take on such a rule: `npx eslint . --suppress-rule <rule>`.
const isWarn = (severity) => severity === "warn" || severity === 1;
function promoteWarnings(block) {
  if (!block.rules) return block;
  const rules = Object.entries(block.rules).map(([id, setting]) => {
    if (Array.isArray(setting)) return [id, isWarn(setting[0]) ? ["error", ...setting.slice(1)] : setting];
    return [id, isWarn(setting) ? "error" : setting];
  });
  return { ...block, rules: Object.fromEntries(rules) };
}

// ── Design system (Tailwind migration) ──────────────────────────────────
// Styling goes through Tailwind classes on the tokens in src/styles/theme.css
// (bg-bg-panel, text-text-dim, text-md, rounded-md ...). These keep new code
// from growing the patterns the migration removed. Code that predates the
// rules is held by eslint-suppressions.json and only shrinks.
const DESIGN_SYNTAX = [
  {
    // A literal in a style object is a value known at build time: a class.
    // Inline style is for values computed at runtime (a position, a width
    // from data, a course colour), or a CSS variable a class reads.
    selector:
      'JSXAttribute[name.name="style"] > JSXExpressionContainer > ObjectExpression > Property[key.name!=/^--/][key.value!=/^--/] > Literal',
    message:
      "Static inline style: use a Tailwind class (tokens in src/styles/theme.css). Keep `style` for values only known at runtime.",
  },
  {
    selector: 'JSXAttribute[name.name="className"] Literal[value=/-\\[#[0-9a-fA-F]{3,8}\\]/]',
    message:
      "Raw hex colour in a class: use a colour token (bg-sap-100, text-moss-700 ...), or add one to src/styles/tokens.css and theme.css.",
  },
  {
    selector: 'JSXAttribute[name.name="role"][value.value="menu"]',
    message: "Hand-built menu: use Menu / MenuContent / MenuItem from @/components/ui/Menu.",
  },
  {
    selector: 'JSXAttribute[name.name="className"] Literal[value=/(^|\\s)fixed\\s+inset-0(\\s|$)/]',
    message:
      "Hand-built overlay: use Dialog, Sheet or PanelModal, or useOverlayBehaviour for a custom panel (focus trap, Escape, scroll lock).",
  },
];

// Next 16 removed `next lint`, so linting runs through the ESLint CLI (eslint 9
// flat config). eslint-config-next 16 ships native flat-config arrays, spread
// directly here (this replaces the old
// `extends: ["next/core-web-vitals", "next/typescript"]`). Run with `npx eslint .`.
//
// Legacy debt is handled by an ESLint *bulk-suppressions* baseline
// (eslint-suppressions.json), NOT by downgrading rules. Every rule keeps its
// configured severity, the pre-CI violations are baselined once, and any NEW
// violation fails CI (eslint reads the suppressions file automatically). When
// the violation count legitimately changes, regenerate it with
// `npm run lint:baseline` (see package.json) so a shifted count isn't a spurious
// CI failure.
const eslintConfig = [
  {
    ignores: [
      "node_modules/**",
      ".next/**",
      // A sharded E2E run's per-slot copies of the build (scripts/e2e-shards.sh).
      ".next-e2e-*/**",
      ".open-next/**",
      "out/**",
      "dist/**",
      "next-env.d.ts",
      // Generated: the Storybook build and the design system it feeds.
      "storybook-static/**",
      "design-system/project/**",
      "design-system-previews/**",
      // Copied from pdfjs-dist by scripts/copy-pdf-assets.mjs.
      "public/pdfjs/**",
    ],
  },
  ...nextCoreWebVitals,
  ...nextTypescript,
  {
    rules: {
      // exhaustive-deps is warn-by-default in eslint-config-next; an error
      // here so a NEW missing dependency fails CI (the existing ones are
      // baselined). It's the rule most likely to fire on an intentional
      // pattern: if that starts forcing eslint-disable comments on legitimate
      // cases, turn THIS single rule off (a "warn" would be promoted back to
      // an error, see promoteWarnings).
      "react-hooks/exhaustive-deps": "error",
      // Architecture-hardening Phase 4 (Trov #118): no function above
      // cyclomatic complexity 25. Today's offenders are held per function by
      // the ratchet (scripts/complexity_ratchet.mjs, two blocks down), not by
      // eslint-suppressions.json.
      complexity: ["error", 25],
      // File size: the big screens (Learn, notetaker, Social, ...) passed 1,500
      // to 2,700 lines with nothing stopping them. A NEW file over the limit
      // fails here. The files already over it are held to their own line
      // count by the generated blocks below (max-lines/ratchet-baselined), not
      // by eslint-suppressions.json: the rule reports once per file, so a
      // suppressed file could keep growing. Tests are exempt (below): long
      // table-driven suites are fine.
      "max-lines": ["error", MAX_LINES],
      // The codebase's convention for an intentionally unused binding is a
      // leading underscore (`predictedPercent: _predictedPercent`).
      "@typescript-eslint/no-unused-vars": [
        "error",
        {
          argsIgnorePattern: "^_",
          varsIgnorePattern: "^_",
          caughtErrorsIgnorePattern: "^_",
          destructuredArrayIgnorePattern: "^_",
        },
      ],
      // Every <img> here is a user upload, a blob: preview or a markdown image
      // with an unknown size, and the Workers deploy (OpenNext) has no image
      // optimizer configured, so next/image would not help and could break
      // them. Off rather than left as permanent warning noise.
      "@next/next/no-img-element": "off",
      "no-restricted-syntax": ["error", ...DESIGN_SYNTAX],
    },
  },
  {
    // The primitives themselves, and tests, are where those shapes belong.
    name: "design-system/exempt",
    files: [
      "src/components/ui/**",
      "src/components/Dialog.tsx",
      "**/*.test.tsx",
      "**/__fixtures__/**",
    ],
    rules: { "no-restricted-syntax": "off" },
  },
  {
    name: "max-lines/tests-exempt",
    files: ["**/*.test.ts", "**/*.test.tsx", "e2e/**", "scripts/**"],
    rules: { "max-lines": "off" },
  },
  // Generated from max-lines-baseline.json at load: each file already over the
  // limit gets its own ceiling, its line count when it was baselined, so it
  // cannot grow. `npm run max-lines:shrink` lowers a ceiling after a split and
  // deletes the entry once the file is back under the limit; the ratchet
  // (scripts/max_lines_ratchet.test.ts in `npm test`) checks the same numbers
  // with inline eslint-disable comments ignored. Do not edit this list; edit
  // the baseline.
  ...Object.entries(maxLinesBaseline).map(([file, ceiling]) => ({
    name: `max-lines/ratchet-baselined/${file}`,
    files: [file],
    rules: { "max-lines": ["error", { ...MAX_LINES, max: ceiling }] },
  })),
  // The landing-page animation engine is exempt from the complexity limit by
  // decision of its owner (Trov #118 phase 4): it is frame-loop and physics
  // code for the marketing hero, where one long tick function is clearer than
  // a split. The ratchet skips the same glob (EXEMPT_GLOB).
  {
    name: "complexity/landing-engine-exempt",
    files: ["src/lib/landing/engine/**", "scripts/codemods/**"],
    rules: { complexity: "off" },
  },
  // Generated from complexity-baseline.json at load: `complexity` is off for
  // every file that still holds a baselined function, because ESLint can only
  // switch a rule off per file. The ratchet (`npm run complexity`, enforced by
  // scripts/complexity_ratchet.test.ts in `npm test`) holds each of those
  // functions to its own ceiling instead, and any NEW function over 25 in
  // them. This block shrinks to nothing as entries are deleted: once a file's
  // last entry goes (`npm run complexity:shrink`), plain `eslint .` enforces
  // the limit on it again. Do not edit this list; edit the baseline.
  ...(complexityBaselinedFiles.length
    ? [
        {
          name: "complexity/ratchet-baselined",
          files: complexityBaselinedFiles,
          rules: { complexity: "off" },
        },
      ]
    : []),
  // ── data-testid convention on the core E2E surfaces (#382) ───────────────
  //
  // The browser suite (#385) drives six surfaces: sign-in, the approval gate,
  // the upload modal, the tutor composer, the quiz answer flow, and the graph
  // container. Those tests must anchor on `data-testid`, never on CSS classes
  // or copy — both churn on every design pass.
  //
  // This block enforces the convention where it matters: any NEW `<button>`,
  // `<input>` or `<textarea>` added to one of the files that owns those
  // surfaces must carry a `data-testid`. It is deliberately NOT global — the
  // rest of the app is out of scope, and a repo-wide version would be noise.
  //
  // Naming rules live in `docs/frontend-testids.md`. When a new surface joins
  // the browser suite, add its owning file to `files` below.
  {
    files: [
      "src/components/marketing/SignInModal.tsx",
      "src/app/pending/page.tsx",
      "src/app/setting-up/page.tsx",
      "src/components/screens/Onboarding.tsx",
      // Onboarding's screens and chrome, split out of Onboarding.tsx.
      "src/components/onboarding/screens.tsx",
      "src/components/onboarding/CourseStep.tsx",
      "src/components/onboarding/LegalStep.tsx",
      "src/components/onboarding/ConsentSheet.tsx",
      "src/components/onboarding/chrome.tsx",
      "src/components/DocumentUploadModal.tsx",
      // The upload rights notice both upload surfaces render (#1087). New file, no backlog.
      "src/components/upload/UploadRightsNotice.tsx",
      "src/components/TopicChecklistPanel.tsx",
      "src/components/chat/ChatPanel.tsx",
      // The crisis-support card (docs/safety/crisis-support.md). New file, no backlog.
      "src/components/safety/CrisisSupportCard.tsx",
      // Connecting Claude (Trov #168, #169): Settings, consent, Notes review. New files, no backlog.
      "src/components/mcp/*.tsx",
      // The shared card for every account on /settings/connections. New files, no backlog.
      "src/components/connections/*.tsx",
      // The quiz the Tutor embeds (#537). Its screens carry every
      // answer/submit/exit control the Playwright journeys drive; the three
      // `ui/` primitives are listed because those controls render INSIDE
      // them, so a testid-less <button> there would silently un-anchor the
      // whole surface.
      "src/components/quiz/question/QuizQuestion.tsx",
      // QuizQuestion's chrome (session top, pager, action bar) and its answer
      // field, moved out of it. No backlog.
      "src/components/quiz/question/QuestionChrome.tsx",
      "src/components/quiz/question/AnswerField.tsx",
      "src/components/quiz/question/WrittenAnswer.tsx",
      "src/components/quiz/question/AskPanel.tsx",
      "src/components/quiz/question/LeaveDialog.tsx",
      "src/components/quiz/results/QuizResults.tsx",
      "src/components/quiz/results/MissedList.tsx",
      "src/components/quiz/results/LearningBlock.tsx",
      "src/components/ui/AnswerOption.tsx",
      "src/components/ui/SegmentedControl.tsx",
      // The shared search input: every screen's search box (and its ×) will
      // render inside it, so a testid-less control here un-anchors them all.
      "src/components/ui/SearchField.tsx",
      "src/components/ui/Sheet.tsx",
      "src/components/graph/KnowledgeGraph.tsx",
      "src/components/graph/KnowledgeGraph2D.tsx",
      "src/components/graph/KnowledgeGraph3D.tsx",
      "src/components/ShellFrame.tsx",
      "src/components/screens/Social.tsx",
      "src/components/screens/Dashboard.tsx",
      // Dashboard's Learn next card (#866 K05). New file, no baselined backlog.
      "src/components/dashboard/LearnNextCard.tsx",
      "src/components/screens/Learn.tsx",
      // Learning loop (PKG-13): the loop-path Learn screen and its budget banner.
      "src/components/learn/LoopLearn.tsx",
      "src/components/learn/BudgetPausedBanner.tsx",
      // LoopLearn's own render branches, split out of it: the log's tail per
      // phase, the conversation, the open check, the two non-session pages and
      // a plan session's sidebar. Enrolled with it, so a control that moves
      // into one of them does not leave the gate.
      "src/components/learn/LoopTail.tsx",
      "src/components/learn/LoopConversation.tsx",
      "src/components/learn/LoopCheckCard.tsx",
      "src/components/learn/LoopPages.tsx",
      "src/components/learn/LoopSidebars.tsx",
      // LoopLearn's actions between checks, moved out of it. No backlog.
      "src/components/learn/TeachActions.tsx",
      // The plan card (approve / retry; W3.1's dependency block renders inside it)
      // and the session rail that mirrors that block after approve. Every
      // control already carries a testid: no backlog.
      "src/components/learn/PlanPanel.tsx",
      "src/components/learn/tutor/SessionPanel.tsx",
      // The Tutor hierarchy (docs/design/tutor-plans-hierarchy.md): the Tutor
      // sidebar (board 11), a plan session's sidebar (board 13) and the
      // session's bar (boards 3, 11). Every control carries a testid: no backlog.
      "src/components/learn/tutor/TutorSidebar.tsx",
      "src/components/learn/tutor/PlanSidebar.tsx",
      "src/components/learn/tutor/SessionTopBar.tsx",
      // A chat's ⋯ menu, log end and answer box, and the cards that stand in
      // for the session column. New files, no backlog.
      "src/components/learn/tutor/ChatParts.tsx",
      "src/components/learn/tutor/ShellCards.tsx",
      // What is answered in the chat itself (a chat's quiz and cards, the
      // plan's practice exam) and the turn's artifacts. New files, no backlog.
      "src/components/learn/tutor/TurnArtifacts.tsx",
      "src/components/learn/tutor/inChat/*.tsx",
      "src/components/learn/chat/artifacts/ArtifactCard.tsx",
      "src/components/chat/ComposerFrames.tsx",
      // The chat-first Tutor (`tutor_chat`): its message box, New session, the
      // course page, the artifacts pane and its viewers. New files, no backlog.
      "src/components/learn/chat/MessageBox.tsx",
      "src/components/learn/chat/ChatHome.tsx",
      "src/components/learn/chat/ChatCourse.tsx",
      // Tutor plans (docs/design/tutor-plans-ui.md): the course page's
      // sections, Plans, New plan and their shared parts. New files, no backlog.
      "src/components/learn/chat/course/*.tsx",
      "src/components/learn/plans/*.tsx",
      "src/components/learn/plans/plansPage/*.tsx",
      "src/components/learn/plans/newPlan/*.tsx",
      "src/components/learn/plans/parts/*.tsx",
      "src/components/learn/chat/ConceptTile.tsx",
      "src/components/learn/chat/artifacts/ArtifactPane.tsx",
      "src/components/learn/chat/artifacts/MakeSomething.tsx",
      "src/components/learn/chat/artifacts/SessionViews.tsx",
      "src/components/learn/chat/artifacts/StudyViews.tsx",
      "src/components/learn/chat/artifacts/LessonViews.tsx",
      // "Report this question" (spec §13 A113), shared by the loop and review
      // surfaces; its testids are passed in. New file, no baselined backlog.
      "src/components/learn/ReportQuestion.tsx",
      // The stated-confidence control (spec §13 A127), shared by the loop's check
      // and probe cards and the review card; its testids are passed in. New file.
      "src/components/learn/ConfidenceControl.tsx",
      // The shared multiple-choice radio group (spec §13 A135; moved out of
      // LoopLearn for A138), the segment prequestion card (A138) and the
      // self-explanation card (A139). New files, no baselined backlog.
      "src/components/learn/OptionList.tsx",
      "src/components/learn/PrequestionCard.tsx",
      "src/components/learn/SelfExplainCard.tsx",
      "src/components/screens/Library.tsx",
      "src/components/screens/Calendar.tsx",
      "src/components/screens/Gradebook/Landing.tsx",
      "src/components/screens/Gradebook/Course.tsx",
      "src/components/Gradebook/TranscriptModal.tsx",
      "src/components/Gradebook/CourseCard.tsx",
      "src/components/Gradebook/AssignmentList.tsx",
      "src/components/Gradebook/AssignmentModal.tsx",
      "src/components/screens/AdminAnalytics.tsx",
      // The learning-loop help-abuse section (spec §13 A133). New file, no backlog.
      "src/components/screens/admin/HelpAbusePanel.tsx",
      // The learning-loop self-explanation section (spec §13 A139). New file, no backlog.
      "src/components/screens/admin/SelfExplanationPanel.tsx",
      // The Learning loop panel's cost per learning gain (spec §13 A137). New file, no backlog.
      "src/components/screens/AdminLoopCost.tsx",
      // The /admin/check-items review queue (spec §13 A113). New file, no backlog.
      "src/components/screens/AdminCheckItems.tsx",
      "src/components/screens/Tree.tsx",
      // Learning loop review queue (PKG-12) — the launch Study surface.
      "src/components/learn/DueQueue.tsx",
      // The crisis-support card (docs/safety/crisis-support.md). New file, no backlog.
      "src/components/safety/CrisisSupportCard.tsx",
      "src/components/marketing/graph/KnowledgeGraphDemo.tsx",
      "src/components/marketing/FeatureBand.tsx",
      "src/components/marketing/SurfaceBento.tsx",
      "src/components/marketing/surfaces/GradebookSurface.tsx",
      "src/components/marketing/surfaces/NotesSurface.tsx",
      "src/components/marketing/surfaces/QuizSurface.tsx",
      "src/components/marketing/surfaces/ReviewSurface.tsx",
      "src/components/marketing/surfaces/RoomsSurface.tsx",
      "src/components/marketing/surfaces/Surface.tsx",
      "src/components/marketing/surfaces/TutorSurface.tsx",
      "src/components/marketing/surfaces/UploadSurface.tsx",
      "src/components/ProfileView.tsx",
      "src/components/screens/Achievements.tsx",
      "src/components/screens/achievements/HeroCard.tsx",
      "src/components/screens/achievements/LeaderboardTab.tsx",
      "src/components/screens/achievements/ActivityTab.tsx",
      // Admin "Feature flags" tab (#620). New file, no baselined backlog.
      "src/components/screens/admin/FeatureFlags.tsx",
      "src/components/screens/admin/FlagPanel.tsx",
      // Admin "Allowlist" + "Email" tabs (waitlist bulk approve, Resend broadcasts).
      // New files, no baselined backlog.
      "src/components/screens/admin/AllowlistTab.tsx",
      "src/components/screens/admin/EmailBroadcasts.tsx",
      // The admin console's home (a card per admin surface) and the link back to it.
      "src/components/screens/admin/AdminHome.tsx",
      // Admin "Journal" tab (the /news articles). New files, no baselined backlog.
      "src/components/screens/admin/JournalTab.tsx",
      "src/components/screens/admin/JournalEditorDialog.tsx",
      "src/components/screens/admin/JournalBlocksEditor.tsx",
      // Study hub + Flashcards (#870): the two files whose one <button> a
      // journey clicks by testid (a roadmap tile's "..." menu, the tool
      // headers' way back). No baselined backlog. The surfaces' other files
      // are not enrolled: see docs/frontend-testids.md "Enforcement".
      "src/components/study/RoadmapTile.tsx",
      "src/components/BackLink.tsx",
      // Admin "Account tools" dialog (seed / wipe / copy an account). New file,
      // no baselined backlog.
      "src/components/screens/admin/AccountToolsDialog.tsx",
      // AI plans (2026-12-07): Admin → Plans, the per-student AI usage dialog,
      // the Remove access confirm moved out of Admin.tsx, and Settings → AI
      // plan. New files, no backlog.
      "src/components/screens/admin/AiPlansTab.tsx",
      "src/components/screens/admin/AiUsageDialog.tsx",
      "src/components/screens/admin/RemoveAccessDialog.tsx",
      "src/components/settings/AiPlanSection.tsx",
      // Their failed-read box; its "Try again" testid is passed in.
      "src/components/RetryAlert.tsx",
      // Study guides (the reader, the home, the New study guide dialog): every
      // file under components/studyGuide/ that renders an intrinsic control.
      // New files, no baselined backlog.
      "src/components/studyGuide/home/GuidesToolbar.tsx",
      "src/components/studyGuide/home/MaterialTiles.tsx",
      "src/components/studyGuide/home/NewGuideModal.tsx",
      "src/components/studyGuide/home/SortMenu.tsx",
      "src/components/studyGuide/reader/FeedbackRow.tsx",
      "src/components/studyGuide/reader/GuideMenu.tsx",
      "src/components/studyGuide/reader/SectionView.tsx",
      "src/components/studyGuide/reader/blocks/BlockFrame.tsx",
      "src/components/studyGuide/reader/blocks/ConceptMapBlockView.tsx",
      "src/components/studyGuide/reader/blocks/WorkedExampleBlockView.tsx",
      "src/components/studyGuide/reader/rail/AskBox.tsx",
      "src/components/studyGuide/reader/rail/Outline.tsx",
      "src/components/studyGuide/reader/rail/StaleBanner.tsx",
      // Settings (#675 Data tab): NOT a no-backlog file — its pre-existing
      // controls are baselined in eslint-suppressions.json, so the rule
      // covers new elements only. Shrink that baseline as testids are added.
      "src/components/screens/Settings.tsx",
      // Settings' analytics card, moved out of Settings.tsx.
      // Every control already carries a testid: no backlog.
      "src/components/screens/AnalyticsPreference.tsx",
    ],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector:
            'JSXOpeningElement[name.name=/^(button|input|textarea)$/]:not(:has(JSXAttribute[name.name="data-testid"]))',
          message:
            "E2E surface (#382): every <button>/<input>/<textarea> in this file needs a data-testid. See docs/frontend-testids.md for the naming convention.",
        },
        ...DESIGN_SYNTAX,
      ],
    },
  },
];

export default eslintConfig.map(promoteWarnings);
