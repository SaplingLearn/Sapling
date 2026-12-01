# Frontend `data-testid` convention

Browser tests (Playwright, #385) must anchor on `data-testid`. They must **not**
anchor on CSS classes or copy: the app is mid-redesign, classes are utility-ish
(`btn btn--primary btn--sm`) and non-unique, and every copy tweak would break a
selector. `data-testid` is the one attribute that exists purely as a test
contract and can be kept stable across visual churn.

Introduced by #382. Scope today is the six surfaces the Chapter-1 regression
suite drives, plus the authed app-shell anchor added with the Playwright
harness (#385); this is deliberately **not** a whole-app sweep.

## Naming

Topic Checklist uses the `topic-checklist` prefix in
`src/components/TopicChecklistPanel.tsx`: root `topic-checklist`, controls
`topic-checklist-toggle`, `topic-checklist-semester`, `topic-checklist-filter`,
`topic-checklist-refresh`, and repeated `topic-checklist-topic-{topicId}` /
`topic-checklist-check-{topicId}`. Topic IDs are stable name hashes supplied by
the API. The panel is not mounted anywhere right now (it was dropped from the
Tree toolbar). Course selection on the map uses `graph-course-filter-{courseId}`:
the course key's rows on the Tree, which double as its course filter.

Kebab-case, `<surface>-<element>`:

```
signin-google-button
pending-gate
upload-modal-dropzone
tutor-input
tutor-send
quiz-answer-option-A
graph-container
```

Rules:

1. **Surface prefix first.** One prefix per surface (`signin`, `pending`,
   `upload-modal`, `tutor`, `quiz`, `graph`). The prefix names the user-facing
   surface, not the React component — `tutor-input` lives in `ChatPanel.tsx`
   because that is where the tutor composer renders.
2. **Element name describes the role, not the markup or the copy.**
   `quiz-submit-answer`, not `quiz-primary-btn` and not `quiz-submit-answer-button`
   for a `<button>`. Suffix with `-button` / `-input` only when it disambiguates
   (`signin-google-button` vs. the `signin-trigger` on the landing nav).
3. **Container roots get a bare noun**: `signin-modal`, `upload-modal`,
   `quiz-panel`, `graph-container`, `pending-gate`.
4. **Lowercase and hyphens only**, except for a stable id suffix (below).
5. **Stable across redesigns.** A testid is API. Renaming one is a breaking
   change to the browser suite — do it in the same PR as the test update.

## Repeated / list items

A repeated element gets the base name plus a suffix. Pick, in order of
preference:

1. **A stable domain id** the test can predict or read from the payload.
   Quiz answers use the option's own label (`A`/`B`/`C`/`D`), so:
   `quiz-answer-option-${o.label}` → `quiz-answer-option-A`. Catalog courses use
   the catalog id: `upload-modal-course-result-${c.id}`.
2. **A render index** when there is no stable id worth exposing. Upload rows key
   on the queue position: `upload-modal-file-row-${idx}`,
   `upload-modal-file-remove-${idx}`.

Never suffix with a user-visible string (file name, course title, question
text) — that is copy-anchoring by another route.

When a list needs a "the whole list" handle, add a plural container testid next
to the items: `quiz-answer-options` wraps `quiz-answer-option-*`.

## Where the testids live

The surface prefix is a UX concept; the attribute goes on the file that actually
renders the element.

| Surface | Prefix | Owning file(s) |
| --- | --- | --- |
| Sign-in | `signin` | `frontend/src/components/marketing/SignInModal.tsx` (+ the landing nav's Sign In trigger and Get Started in `src/components/landing-v5/Navbar.tsx`, and the status line of `src/app/auth/callback/page.tsx`) |
| Approval gate | `pending` | `frontend/src/app/pending/page.tsx` |
| Local sample-data hold screen | `setup` | `frontend/src/app/setting-up/page.tsx` (where a new account waits after signing in to a LOCAL backend while the sample dataset is copied onto it, #715) |
| Onboarding | `onboarding` | `frontend/src/components/screens/Onboarding.tsx` (the first-run funnel, rendered bare outside `(shell)`) and the pieces it was split into under `frontend/src/components/onboarding/` (`screens.tsx`, `CourseStep.tsx`, `LegalStep.tsx`, `ConsentSheet.tsx`, `chrome.tsx`, `ScreenHead.tsx`) |
| Legal pages | `legal` | `frontend/src/components/legal/LegalDocumentPage.tsx` (the `/terms` and `/privacy` body, rendered from `src/lib/legal/documents.ts`) |
| Upload modal | `upload-modal` | `frontend/src/components/DocumentUploadModal.tsx` |
| Tutor | `tutor` | `frontend/src/components/chat/ChatPanel.tsx` (rendered by `screens/Learn.tsx`; + the session-resume rows in `src/components/screens/Learn.tsx` itself) |
| Quiz | `quiz` | `frontend/src/components/quiz/**` — `QuizScreen.tsx` (route root + error card) switching on phase between `home/QuizHome.tsx` (+ `AdjustDialog`/`TopicList`/`LiveNeighbourhood`/`QuizSettings`), `question/QuizQuestion.tsx` (+ `AskPanel`/`LeaveDialog`) and `results/QuizResults.tsx` (+ `MissedList`); the ids on the shared `ui/` primitives and `graph/ConceptNeighbourhood.tsx` are passed in from those files as a `testid` prop (#537) |
| Knowledge graph | `graph` | `frontend/src/components/graph/KnowledgeGraph.tsx` (wrapper: container root + mode toggle) plus `KnowledgeGraph2D.tsx`/`KnowledgeGraph3D.tsx` (the render/data-layer seam — hidden a11y node list, SVG node/edge marks, zoom controls — added with the #395 graph-integrity journey) |
| Topic Checklist | `topic-checklist` | `frontend/src/components/TopicChecklistPanel.tsx` (course-scoped outline and study checkmarks) |
| App shell | `app` | `frontend/src/components/ShellFrame.tsx` (the authed layout frame every `(shell)` route renders inside) |
| Study rooms | `social` | `frontend/src/components/screens/Social.tsx` (rooms sidebar, chat, overview, study match, directory — added with the #394 two-context journey) |
| Dashboard | `dashboard` | `frontend/src/components/screens/Dashboard.tsx` (rendered by `(shell)/dashboard/page.tsx`) |
| Library | `library` | `frontend/src/components/library/` (the `/library` document screen, rebuilt in #717 — header, course switcher, folders, document rows, the upload dialog) |
| Study guide reader | `guide` | `frontend/src/components/studyGuide/reader/**` (the `/study/guide/{guideId}` screen: `GuideReader.tsx` mounts `ReaderTopBar`, `GuideHeader` + `GuideMenu`, `GenerationBanner`, `SectionView` + `Prose`, one file per block type under `blocks/` inside the shared `BlockFrame`, `Sources`, `FeedbackRow` and the rail under `rail/`); `guide-space-bar` is `studyGuide/shared/SpaceBar.tsx`. The ids on `ui/Toggle`, `ui/AnswerOption` and `ui/InlineBanner` are passed in as a `testid` prop |
| Study Guides home | `guides` | `frontend/src/components/studyGuide/home/GuidesHome.tsx` (the `/study/guide` screen) + `GuidesToolbar.tsx`, `SortMenu.tsx`, `GuideCard.tsx`, `GuidesStates.tsx` |
| New study guide dialog | `guide-new` | `frontend/src/components/studyGuide/home/NewGuideModal.tsx` (opened from the home) + `ScopeFields.tsx`, `ChoiceFields.tsx`, `MaterialTiles.tsx`, `PlannedOutline.tsx`. The ids on `CustomSelect`, `ui/Toggle` and `ui/Switch` are passed in as a `testId` / `testid` prop |
| Calendar | `calendar` | `frontend/src/components/screens/Calendar.tsx` (the `/calendar` screen — today just the #185 load-failure banner + retry) |
| Gradebook | `gradebook` | `frontend/src/components/screens/Gradebook/Landing.tsx` + `Course.tsx` (the `/gradebook` screens), `frontend/src/components/Gradebook/TranscriptModal.tsx` (the transcript modal), `frontend/src/components/Gradebook/CourseCard.tsx` (the term-aware card links), `frontend/src/components/Gradebook/AssignmentList.tsx` + `AssignmentModal.tsx` (the add-assignment flow the #468 mutation leg drives) — added with the #139 term-switcher/transcript journey |
| Admin analytics | `admin-analytics` | `frontend/src/components/screens/AdminAnalytics.tsx` (the `/admin/analytics` dashboard — range presets/inputs, cost group-by toggle, per-panel retry) — added with the #121 data layer |
| Admin check-item review | `admin-items`, `admin-audit` | `frontend/src/components/screens/AdminCheckItems.tsx` (the `/admin/check-items` queue of learning-loop check items the item-flaw linter flagged, a key hold withdraws or students reported, with Approve / Retire — learning-loop spec §13 A113, A124 — one course's item statistics and its "Flagged by data" view — A131 — and its Key audit tab, a stratified sample of one course's keys with the key-error rate — A124) |
| Report a question | passed in (`loop-check-report`, `review-report`) | `frontend/src/components/learn/ReportQuestion.tsx` (the shared "Report this question" control; the `loop` and `review` call sites write its prefix — spec §13 A113, GitHub #695) |
| Stated confidence | passed in (`loop-check-confidence`, `loop-probe-confidence`, `review-confidence`, `quiz-confidence`) | `frontend/src/components/learn/ConfidenceControl.tsx` (the shared optional "How sure?" radio group — Guessing / Fairly sure / Sure — on the loop's check and probe cards, the review card and every quiz question, never the post-test; the call sites write its prefix — spec §13 A127, A132) |
| Landing knowledge graph demo | `landing-graph` | `frontend/src/components/marketing/graph/KnowledgeGraphDemo.tsx` (the pre-auth landing page's interactive course-picker + laid-out concept graph, wearing the `landing-surface` chrome with an inspector rail and mastery legend since #344 step 3) |
| Landing feature bands | `landing-band` | `frontend/src/components/marketing/FeatureBand.tsx` (the three full-width bands below the graph; content + side-alternation in `featureBands.tsx`, #344 step 2) |
| Landing surface bento | `landing-bento` | `frontend/src/components/marketing/SurfaceBento.tsx` (the four-tile grid of built product surfaces, #344 step 2) |
| Landing product surfaces | `landing-surface` | `frontend/src/components/marketing/surfaces/*.tsx` (the seven in-page recreations the bands and bento mount, #344 step 2) |
| Learning loop | `loop` | `frontend/src/components/learn/LoopLearn.tsx` (the loop-path Learn screen `Learn()` renders when the loop status probe reports `{active: true}`; build phase: staff/QA toggle, after launch: every student — PKG-13) + `frontend/src/components/learn/BudgetPausedBanner.tsx` (the shared pause banner; the testid is passed in) + `OptionList.tsx` (the shared multiple-choice radio group; its prefix is passed in — `loop-probe-option`, `loop-attempt-option`, `loop-prequestion-option`) + `PrequestionCard.tsx` (the segment prequestion, spec §13 A138) + `SelfExplainCard.tsx` (the self-explanation prompt, spec §13 A139) |
| Chat-first Tutor | `chat`, `artifact` | `frontend/src/components/learn/chat/` (`tutor_chat` on; port map `docs/learning-loop/w8-tutor-chat-port-map.md`): `MessageBox.tsx` (the box and its suggestions), `ChatHome.tsx` (New session), `ChatCourse.tsx` (the course page), `ConceptTile.tsx`, and the artifacts pane `artifacts/ArtifactPane.tsx` and `artifacts/MakeSomething.tsx` with its viewers `SessionViews.tsx`, `StudyViews.tsx`, `LessonViews.tsx`. Mounted by LoopLearn through `ChatSlots.tsx`; the pane's close in a session is the panel's `tutor-panel-hide` |
| Review queue | `review` | `frontend/src/components/learn/DueQueue.tsx` (the learning loop's "Due today" panel, rendered at the top of Study → Flashcards only while the loop is on — PKG-12; the launch Study surface, spec §11.3) |
| Admin feedback | `adminfb` | `frontend/src/components/screens/Admin.tsx` (the `feedback` tab — decrypted-server-side feedback + issue-report review, #520) |
| Crisis support | `crisis-support` | `frontend/src/components/safety/CrisisSupportCard.tsx` (the card shown instead of an AI turn when the crisis screen fired, inline or in its dialog — docs/safety/crisis-support.md) |
| Admin users | `admin-user` (+ `admin-users-summary`) | `frontend/src/components/screens/Admin.tsx` (the `users` tab — people with access, and the "Remove access" confirm that sends one back to the Allowlist) |
| Admin feature flags | `flag` (+ `admin-tab-*`) | `frontend/src/components/screens/admin/FeatureFlags.tsx` + `FlagPanel.tsx` (the `flags` tab — grouped list with a Visible/Hidden switch per flag, and a right-hand panel for rollout, per-user/per-role overrides, and a per-student check; #620/ADR 0029). The tab-bar buttons across every Admin tab carry `admin-tab-{tab}` (added with this surface, tagged directly in `Admin.tsx`). |
| Admin account tools | `admin-account` | `frontend/src/components/screens/admin/AccountToolsDialog.tsx` (the per-account dialog opened from Admin → Users: environment badge, seed-by-major, wipe, copy to/from the peer environment; each action opens a review of what will be deleted, with counts, behind a typed email confirmation) |
| Admin allowlist | `allowlist` | `frontend/src/components/screens/admin/AllowlistTab.tsx` (the `allowlist` tab: waitlist with status filters, row selection + bulk approve behind a confirm dialog, per-row "you're in" invite status) |
| Admin email | `email` | `frontend/src/components/screens/admin/EmailBroadcasts.tsx` (the `email` tab: compose + preview, audience picker with live counts, test send, typed-confirmation broadcast, history) |
| Profile | `profile` | `frontend/src/components/ProfileView.tsx` (the add-friend action rendered on another user's profile — `Settings.tsx` and `app/(shell)/profile/[userId]/page.tsx` both mount `ProfileView`, but the interactive control lives in this one file) — added with the gamification/friends work (Task 16/17) |
| Settings | `settings` | `frontend/src/components/screens/Settings.tsx` (the `/settings` screen — tab rail + the Data tab's product-analytics opt-out) — added with the PostHog frontend integration |
| Study hub | none shared (see its inventory note) | `frontend/src/components/study/*.tsx` (the `/study` hub since #870: `ReadinessBand.tsx`, `RoadmapTile.tsx`, `DailyGoalCard.tsx`, `FocusCard.tsx`, `RecentActivity.tsx`, `StudyModal.tsx`), rendered by `screens/Study.tsx` through `study/StudyHub.tsx` |
| Flashcards | `flashcards` (+ the shared `back-link`) | `frontend/src/components/screens/Flashcards.tsx` (the `/flashcards` page frame and header), `frontend/src/components/flashcards/home/*.tsx` (the home: hero figures, deck grid, mix bar; and the set builder: concept map, tray) and `frontend/src/components/flashcards/review/Review.tsx` (the flip-card review). The header's way back is `frontend/src/components/BackLink.tsx`, shared with the Quiz and Study Guide headers — added with #870 |
| Achievements | `achievements` (see note below) | `frontend/src/components/screens/Achievements.tsx` (tab bar, showcase) + `frontend/src/components/screens/achievements/HeroCard.tsx` (level/XP hero) + `LeaderboardTab.tsx` + `ActivityTab.tsx` — the `/achievements` screen added across Tasks 13–14, testids added with the Task 17 E2E journey |
| Crisis support | `crisis-support` | `frontend/src/components/safety/CrisisSupportCard.tsx` (the card shown instead of an AI result when the crisis screen fired, inline in a conversation or in its dialog — docs/safety/crisis-support.md) |

Two surfaces do **not** carry their testids in the screen file named by the
route:

- **Tutor.** `screens/Learn.tsx` passes `onSend` to `ChatPanel`; the `<textarea>`
  and the send `<button>` render in `ChatPanel.tsx`. `ChatPanel` has exactly one
  consumer (Learn), so tagging it there is unambiguous. The notetaker's chat is
  a separate `AIChatPanel` and is out of scope.
- **Quiz.** The route mounts one component, `components/quiz/QuizScreen.tsx`,
  which switches on phase between `home/QuizHome.tsx`,
  `question/QuizQuestion.tsx` and `results/QuizResults.tsx`; each of the three
  owns its own ids and its own dialogs. Three shared `ui/` primitives
  (`AnswerOption`, `SegmentedControl`, `Sheet`) are in the eslint file list too:
  the controls render inside them, so a testid-less `<button>` there would
  un-anchor the surface from outside the screen files. Those primitives — plus
  `ui/EmptyState`, `ui/InlineBanner`, `ui/ProgressDots` and
  `graph/ConceptNeighbourhood` — take the id as a `testid` prop, so the value is
  always written at the quiz call site, never inside the primitive.
- **Search fields.** `ui/SearchField` (the one search input, in the eslint file
  list) takes the id the same way, as a `testid` prop written at the call site.
  It lands on the native `<input>` itself, not a wrapper, because tests fire
  `change` on it — so a screen that migrates keeps its existing id
  (`allowlist-search`, `guides-search`, `upload-modal-course-search`, …)
  unchanged. Its clear button is `${testid}-clear`. The input is
  `type="search"`, so a test that finds it by role uses `searchbox`, not
  `textbox`.

## Current inventory

### `signin`

| testid | element |
| --- | --- |
| `signin-trigger` | landing-nav "Sign In" button that opens the modal ("Welcome back.") |
| `landing-get-started` | landing-nav "Get Started": signed out it opens the modal as "Get started."; signed in it goes to `/onboarding`, `/dashboard` or `/pending` |
| `signin-modal` | modal panel root (`role="dialog"`, labelled by its title) |
| `signin-title` | the modal's heading: "Welcome back." (Sign In) or "Get started." (Get Started) |
| `signin-close` | × close button |
| `signin-google-button` | "Continue with Google" |
| `signin-cancel` | "Cancel" (only while waiting on the popup) |
| `signin-error` | error banner (`role="alert"`; e.g. "Sign-in was cancelled." for `cancelled`) |
| `auth-callback-status` | `/auth/callback`'s status line: "Signing you in…", or the sign-in error's sentence while a failed sign-in is handed on |

### `pending`

| testid | element |
| --- | --- |
| `pending-gate` | approval-gate page root |
| `pending-signout` | "Sign out" / "Use a different account" (same control; the label depends on whether a pending token resolved) |
| `pending-loading` | "Checking your account…" while the pending-token status is in flight |
| `pending-not-on-waitlist` | state root: signed in, not approved, not on the waitlist yet |
| `pending-join` | "Join the waitlist" (only in `pending-not-on-waitlist`) |
| `pending-join-error` | inline error after a failed join (`role="alert"`) |
| `pending-on-waitlist` | state root: signed in, not approved, already on the waitlist |
| `pending-joined` | "You're on the waitlist" confirmation, only right after a join in this visit |
| `pending-unknown` | state root: no usable pending token (missing, expired, network failure) |
| `pending-home` | "Back to home" (only in `pending-unknown`) |

### `onboarding`

Signed in only (2026-11-12): the middleware gates `/onboarding` like the shell.

| testid | element |
| --- | --- |
| `onboarding-gate` | first-run onboarding page root |
| `onboarding-continue` | primary advance button ("Next" / "Read the terms" / "Finish") |
| `onboarding-back` | "Back" in the action row (absent on the first screen); a real button at every width |
| `onboarding-skip` | "Skip for now" (Connect screen only): finishes with no accounts chosen |
| `onboarding-sign-out` | "Sign out", top right on every screen |
| `onboarding-next-key` / `onboarding-back-key` | the desktop Enter / Esc hints (mouse only: `tabIndex -1`, `aria-hidden`; hidden on phones) |
| `onboarding-step` | visually hidden "Step n of 6: chapter" on the progress strip |
| `onboarding-notice` | why a save sent the student back to this screen (courses gone, Terms changed); the heading's description |
| `onboarding-name` | first-name field ("First name"), prefilled from the Google account |
| `onboarding-last-name` | last-name field ("Last name (optional)"), prefilled from the Google account |
| `onboarding-dob-month` / `onboarding-dob-day` / `onboarding-dob-year` | the birthday `CustomSelect` triggers; options are `onboarding-dob-${field}-${value}` |
| `onboarding-minor-note` | the under-18 note (profile private, class sharing off) |
| `onboarding-under13-confirm` / `onboarding-under13-confirm-title` | the "under 13. Is it right?" question a birthday under 13 asks first, and its focused title |
| `onboarding-under13-yes` / `onboarding-under13-change` | its "Yes, it's right" (blocks the account for a day) and "No, change it" (back to the date fields, year cleared) |
| `onboarding-blocked` / `onboarding-blocked-title` | the under-13 panel and its focused title |
| `onboarding-blocked-sign-out` | the under-13 panel's "Sign out" |
| `onboarding-school-bu` | the Boston University tile |
| `onboarding-school-missing` | "My school isn't listed" (`aria-expanded`) |
| `onboarding-school-missing-panel` | its answer: open to BU for now, the beta list, sign out |
| `onboarding-beta-link` | "Join the beta list" (to the landing's `#newsletter`) |
| `onboarding-school-sign-out` | the school panel's "Sign out" |
| `onboarding-year-${year}` | one year choice (`freshman` … `other`) |
| `onboarding-course-search` | course search field (Enter adds the top result) |
| `onboarding-course-result-${course.id}` | one course search result |
| `onboarding-course-remove-${course.id}` | one selected-course chip's remove control |
| `onboarding-course-search-error` / `onboarding-course-search-retry` | a failed search's message and its "Try again" |
| `onboarding-course-search-empty` | "No courses match" (a search that worked and found nothing) |
| `onboarding-course-search-status` | visually hidden live line with each search's outcome |
| `onboarding-courses-later` | "My courses aren't listed — I'll add them later" (`aria-pressed`); saves no courses |
| `onboarding-courses-later-note` | where to add them afterwards |
| `onboarding-legal-body` | the Terms / Privacy document (scrollable region) |
| `onboarding-legal-updated` | its "Last updated" date (the version accepted) |
| `onboarding-agree` | the "I agree" checkbox button |
| `onboarding-agree-hint` | "Scroll to the end to accept." (the checkbox's description until the end is reached) |
| `onboarding-legal-reload` | "Reload" in the notice after a 422 `legal_outdated` |
| `onboarding-connect-${key}` | a Connect option's control: "Connect" / "Will connect after setup" for `gradescope` and `gcal`, a "Coming soon" label (not a button) for the rest. Left out while its feature's `hide_*` flag is on |
| `onboarding-consent` | the consent sheet (`role="dialog"`) |
| `onboarding-consent-continue` / `onboarding-consent-cancel` | "Connect after setup" / "Not now" |
| `onboarding-setting-up` | the white hand-off's "Setting up…" status (`role="status"`, empty until it waits on the save) |

### `setup`

| testid | element |
| --- | --- |
| `setup-gate` | local sample-data hold screen root (`/setting-up`) |
| `setup-error` | why the seed failed (failed state only) |
| `setup-continue` | "Continue anyway" link to `/onboarding` (failed state only) |

### `legal`

| testid | element |
| --- | --- |
| `legal-updated` | the public `/terms` or `/privacy` page's "Last updated" date (from the document's version) |

### `upload-modal`

| testid | element |
| --- | --- |
| `upload-modal` | modal card root |
| `upload-modal-close` | header × |
| `upload-modal-dropzone` | drag & drop target |
| `upload-modal-browse` | "Browse" label wrapping the file input |
| `upload-modal-file-input` | the hidden `<input type="file">` (use `setInputFiles`) |
| `upload-modal-course-search` | "+ Add a course" search input |
| `upload-modal-course-result-{courseId}` | a course search result |
| `upload-modal-file-row-{idx}` | a queued file row |
| `upload-modal-file-remove-{idx}` | remove that row |
| `upload-modal-file-reanalyze-{idx}` | "Re-analyze" (processed rows) |
| `upload-modal-file-retry-{idx}` | "Retry" (error/aborted rows) |
| `upload-modal-file-copy-request-id-{idx}` | "copy" the support reference |
| `upload-modal-cancel` | footer "Cancel" |
| `upload-modal-submit` | footer "Start upload" |
| `upload-modal-done` | footer "Done" (replaces submit once every row finished) |

### `tutor`

| testid | element |
| --- | --- |
| `tutor-messages` | conversation log (`role="log"`) |
| `tutor-input` | message `<textarea>` |
| `tutor-send` | send button |
| `tutor-stop` | stop-streaming button (visible only while a streamed reply is in flight, #349) |
| `tutor-action-hint` | "Hint" |
| `tutor-action-confused` | "I'm confused" |
| `tutor-action-skip` | "Skip" |
| `tutor-session-resume-{sessionId}` | a "Recent sessions" row's resume button (`screens/Learn.tsx`), suffixed with the session's own id per the stable-domain-id rule |
| `tutor-interrupted` | the "Interrupted" marker inside a stopped/failed assistant bubble (ADR 0020, #356; the partial text stays in the bubble itself) |
| `tutor-retry` | the Retry button inside that marker — re-dispatches the interrupted turn |
| `tutor-back-to-learn` | the chat header's breadcrumb back to the session picker (`screens/Learn.tsx::BackToLearnLink`) |
| `tutor-resume-loading` | the transient loading state while a session resume hydrates — a `/learn?resume=` deep link (#164) or any in-app resume (#762) |
| `tutor-session-ended` | the banner shown when the server refuses a turn because the session has ended (409, #762); the composer is disabled while it shows |
| `tutor-session-ended-new` | that banner's "Start a new session" button — starts a fresh session on the same topic |
| `tutor-focus-concept-description` | the knowledge-map rail's "Focused concept" card description text (`screens/Learn.tsx`) — stored `description` if the node has one, else the AI-fetched blurb (`POST /api/graph/{user}/concept-description`, #446), else the connected-concepts fallback sentence |
| `tutor-topic-picker` | the entry screen's topic dropdown trigger (`screens/Learn.tsx::TopicPicker`) — opens the concept/custom-topic search |
| `tutor-topic-search` | the search input inside the open topic dropdown; Enter picks the first match, or the typed text as a custom topic |
| `tutor-start` | the entry screen's "Start learning" button — dispatches the streamed session opener (#151a greeting journey) |

### `quiz`

The quiz is one surface: `components/quiz/QuizScreen.tsx` reads the entry off
the URL and switches on phase between `home/QuizHome.tsx`,
`question/QuizQuestion.tsx` and `results/QuizResults.tsx`. The table is grouped
in that order; the screen-level ids (the error card) come last, followed by the
entry points the quiz wave added inside other surfaces' files.

Three ids are **renamed** from the pre-#537 quiz — same role, clearer name:
`quiz-exit` → `quiz-leave`, `quiz-retake` → `quiz-again`,
`quiz-explain-concept` → `quiz-ask`. Ten are **kept** verbatim so existing
journeys keep anchoring: `quiz-panel`, `quiz-start`,
`quiz-answer-options`, `quiz-answer-option-{label}`, `quiz-submit-answer`,
`quiz-next`, `quiz-review-verdict`, `quiz-results-score`,
`quiz-results-mastery`, `quiz-done`.

| testid | element |
| --- | --- |
| `quiz-home` | quiz-home root (`phase: home \| configuring`) |
| `quiz-resume-strip` | the "you left a quiz on X" banner (`ui/InlineBanner`) |
| `quiz-resume` | "Resume" on that banner |
| `quiz-resume-discard` | "Discard" — abandons the attempt server-side (`POST /attempts/{id}/abandon`) and hides it locally |
| `quiz-proposal` | the primary proposal card (headed by the concept's name; no eyebrow since #849) |
| `quiz-proposal-name` | the card's title — the concept name, or "Practice {course}" / "Review everything due" on a queued card |
| `quiz-plan-reason` | why the learner model proposes the card's concept, and its skill meter ("Due for review — … Skill meter: 62%.") — on the plan's own suggestion only, with `quiz_concept_plan` on (learning-loop spec §13 A143) |
| `quiz-pick-reset` | "← Back to the suggestion", above the card's name once a concept has been picked off the list |
| `quiz-definition-pending` | the definition's placeholder while its sentence is fetched (nothing remembered for that concept yet) |
| `quiz-start` | "Start" on that card |
| `quiz-adjust` | "Adjust" on the card — toggles the adjust dialog (`aria-pressed`) |
| `quiz-review-due` | "Or review everything due · …" link under the card's Start / Adjust (absent on a due card) |
| `quiz-pick-list` | the topic list beside the proposal (accessible name "Choose a topic"; groups headed by the course name) — every in-scope concept, grouped by course, weakest first; capped to the proposal's height and scrolled inside; leaves out the concept already on the card unless a search names it |
| `quiz-pick-{nodeId}` | one concept row in that list — clicking it makes that concept the card (no dialog); the row the old card's concept returns to carries `data-returned` for a moment |
| `quiz-topic-search` | the search pill in the toolbar above that list — filters by concept name or course code; Escape clears; List mode only |
| `quiz-course-all` / `quiz-course-{courseId}` | the course pills in that toolbar (`aria-pressed`); only drawn for 2+ courses; filter List and Map |
| `quiz-browse` / `quiz-browse-list` / `quiz-browse-map` | List \| Map segmented control on the topics/Map pane (W7.10); Map replaces the topic list with `quiz-launcher-map` |
| `quiz-launcher-map` | course-scoped full graph in Map mode (`KnowledgeGraph2D`; `graph-*` ids apply); node activate → choose, not start |
| `quiz-launcher-map-empty` | honest empty copy when the course filter has no nodes (no ghost MATH 151) |
| `quiz-topic-search-empty` | "No concepts match …" when the search finds nothing |
| `quiz-neighbourhood` | the live neighbourhood window under the proposal in List mode (`KnowledgeGraph2D` inside; its own `graph-*` ids apply); hidden in Map mode |
| `quiz-empty-state` | the home's empty states (`ui/EmptyState`) — no courses, empty tree, or nothing left to propose; they are alternatives, so only one ever mounts |
| `quiz-home-error` | the home's load-failure card |
| `quiz-home-retry` | "Retry" inside it |
| `quiz-adjust-dialog` | "Adjust this quiz" dialog |
| `quiz-adjust-done` | its "Done" — keeps the settings without starting |
| `quiz-adjust-start` | its "Start · {count} {difficulty}" — saves and starts in one |
| `quiz-seg-session-mode` / `quiz-seg-count` / `quiz-seg-difficulty` / `quiz-seg-feedback` | the `ui/SegmentedControl`s both dialogs share (Mode = Practice / Exam Twin, W7.8); each option is `${testid}-${value}` |
| `quiz-exam-twin-note` | Adjust / Settings note when Mode is Exam Twin (score-only, no Ask) |
| `quiz-generating` | the skeleton question screen while a quiz is being written |
| `quiz-cancel-generate` | its "Cancel" — aborts the generation and returns to quiz home (#760) |
| `quiz-panel` | question root (`phase: active \| answered`) |
| `quiz-progress` | the question rail's progress dots (`ui/ProgressDots`) |
| `quiz-question-meta` | W7.1 meta row (concept pill, tier / Returning chips, exam-distance pips, format tag, difficulty) |
| `quiz-format-tag` | W7.2: `data-format` includes core types plus kit tags `sort`…`rank` (still `short_answer` on the wire) |
| `quiz-action-bar` | W7.1 footer: Hint / Study guide / pager / Skip / Check |
| `quiz-answer-options` | answer radiogroup (multiple choice) |
| `quiz-keyboard-hint` | W7.2: sr-only MC keyboard map (`A`–`F` / `1`–`6`, Enter, Escape); describes `quiz-answer-options` |
| `quiz-written` | W7.2: written answer surface root (`WrittenAnswer`); `data-format` = `short_answer` / `numeric` / `symbolic` |
| `quiz-written-answer` | the single-line written-answer input (`WrittenAnswer`) for short answers, numeric answers and algebra; Enter submits |
| `quiz-format-hint` | the visible answer-format rules for a written question (what the grader accepts); kit types (Sort…Calculate) use kit copy |
| `quiz-sort` | W7.2 kit 7.1: Sort interaction root (`data-complete`, optional `data-verdict`); mounts when `question.interaction.kind === "sort"` on a short_answer item; Playwright `e2e/quiz-kit.spec.ts` |
| `quiz-sort-tray` / `quiz-sort-tray-empty` | unassigned Items tray, or “Every item is sorted.” when empty |
| `quiz-sort-buckets` | bucket grid |
| `quiz-sort-bucket-{index}` | one bucket (`data-bucket` = name); place via “Place in {name}” |
| `quiz-sort-item-{id}` | one sortable card (tray or bucket); `aria-pressed` while selected in the tray |
| `quiz-sequence` | W7.2 kit 7.2: Sequence interaction root (`data-complete`, optional `data-verdict`); mounts when `question.interaction.kind === "sequence"` on a short_answer item |
| `quiz-sequence-tray` / `quiz-sequence-tray-empty` | unassigned Steps tray, or “Every step is placed.” when empty |
| `quiz-sequence-slots` | ordered slot list (1…n) |
| `quiz-sequence-slot-{index}` | one slot (`data-slot` = index); place via “Place in position {n}” |
| `quiz-sequence-item-{id}` | one step card (tray or slot); `aria-pressed` while selected in the tray |
| `quiz-label` | W7.2 kit 7.4: Label interaction root (`data-complete`, optional `data-verdict`); mounts when `question.interaction.kind === "label"` on a short_answer item |
| `quiz-label-tray` / `quiz-label-tray-empty` | unassigned Labels tray, or “Every label is placed.” when empty |
| `quiz-label-spots` | numbered region grid (diagram SVG deferred) |
| `quiz-label-spot-{id}` | one region (`data-spot` = id); place via “Place on {caption}” |
| `quiz-label-item-{id}` | one label card (tray or spot); `aria-pressed` while selected in the tray |
| `quiz-build` | W7.2d Build (~7.x construct): interaction root (`data-complete`, optional `data-verdict`); mounts when `question.interaction.kind === "build"` on a short_answer item |
| `quiz-build-tray` / `quiz-build-tray-empty` | unassigned Parts tray, or “Every part is placed.” when empty (extras may remain when `parts > slots`) |
| `quiz-build-slots` | target slot grid |
| `quiz-build-slot-{id}` | one slot (`data-slot` = id); place via “Place on {caption}” |
| `quiz-build-item-{id}` | one part card (tray or slot); `aria-pressed` while selected in the tray |
| `quiz-compare` | W7.2 Compare: interaction root (`data-complete`, optional `data-verdict`); mounts when `question.interaction.kind === "compare"` on a short_answer item |
| `quiz-compare-sides` | left/right panel grid |
| `quiz-compare-side-{id}` | one side panel (`data-side` = id) |
| `quiz-compare-options` | relation chip group |
| `quiz-compare-option-{id}` | one relation chip; `aria-pressed` while selected |
| `quiz-dialogue` | W7.2 Dialogue (7.17): interaction root (`data-complete`, `data-replies`, optional `data-verdict`); mounts when `question.interaction.kind === "dialogue"` on a short_answer item |
| `quiz-dialogue-role` | partner role label |
| `quiz-dialogue-thread` | chat log (opening + replies + follow-up) |
| `quiz-dialogue-open` | partner opening bubble |
| `quiz-dialogue-follow` | partner follow-up bubble (after the first student reply) |
| `quiz-dialogue-reply-{i}` | one student reply bubble (0-indexed) |
| `quiz-dialogue-composer` / `quiz-dialogue-input` / `quiz-dialogue-send` / `quiz-dialogue-count` | reply composer, textarea, Send, and message counter |
| `quiz-explain` | W7.2 Explain (7.16): interaction root (`data-complete`, optional `data-verdict`); mounts when `question.interaction.kind === "explain"` on a short_answer item |
| `quiz-explain-input` | multi-line explanation textarea |
| `quiz-explain-rubric` / `quiz-explain-rubric-{i}` | optional criteria list shown after a verdict (informational; overall tone only) |
| `quiz-highlight` | W7.2 Highlight (7.10): interaction root (`data-complete`, optional `data-verdict`); mounts when `question.interaction.kind === "highlight"` |
| `quiz-highlight-note` | optional instruction above the passages |
| `quiz-highlight-passages` / `quiz-highlight-row-{id}` | passage group / one toggle row (`data-selected`, `aria-pressed`) |
| `quiz-calculate` | W7.2 Calculate (7.13): interaction root (`data-complete`, optional `data-verdict`); mounts when `question.interaction.kind === "calculate"` |
| `quiz-calculate-value` / `quiz-calculate-unit` | number and unit inputs; encode as `value\|unit` |
| `quiz-position` | W7.2 Position (7.12): interaction root; mounts when `kind === "position"` |
| `quiz-position-axis` / `quiz-position-stops` / `quiz-position-stop-{id}` | axis caption, stop grid, one stop |
| `quiz-position-tray` / `quiz-position-item-{id}` | markers tray / marker card |
| `quiz-rank` | W7.2 Rank (7.15): interaction root; mounts when `kind === "rank"` |
| `quiz-rank-hint` / `quiz-rank-slots` / `quiz-rank-slot-{i}` | hint, ordered slots |
| `quiz-rank-tray` / `quiz-rank-item-{id}` / `quiz-rank-why` | items tray / card / why textarea |
| `quiz-connect` | W7.2 Connect: interaction root (`data-mode` = `match` \| `map`); mounts when `kind === "connect"` |
| `quiz-connect-map-nodes` / `quiz-connect-node-{id}` | Concept-map mode: concept chips |
| `quiz-connect-map-edges` / `quiz-connect-edge-{a}-{b}` / `quiz-connect-remove-{a}-{b}` | Concept-map mode: undirected edge list + remove |
| `quiz-connect-note` / `quiz-connect-columns` | optional note / two-column layout |
| `quiz-connect-left` / `quiz-connect-left-{id}` | left column / one left node (`data-paired`) |
| `quiz-connect-right` / `quiz-connect-right-{id}` | right column / one right node (`data-taken`) |
| `quiz-key-{id}` | a symbol key under a numeric (`minus`/`fraction`/`percent`/`exponent`/`space`) or algebra (`squared`/`power`/`brackets`/`plus`/`minus`/`times`/`divide`, plus `more` toggle and `digit-*`/`point` behind it) input; inserts at the cursor |
| `quiz-written-readback` | the live read-back under a numeric or algebra input ("Reads as 0.75", the superscript preview, or why it can't be graded); `data-ok` says which |
| `quiz-material-context` | reports whether retrieved course material, catalog context, or general knowledge was supplied |
| `quiz-seg-format` | question-format selector; each option uses `quiz-seg-format-{value}` |
| `quiz-answer-option-{label}` | one answer choice (`ui/AnswerOption`), suffixed with its label (`A`…) |
| `quiz-confidence` | the optional "How sure?" radio group under the answer, on multiple-choice and written questions alike (`learn/ConfidenceControl`; learning-loop spec §13 A132) — no request of its own, the level rides the question's `/answer`; shown only while the learning loop is on for the student (#866 K46) |
| `quiz-confidence-{level}` | one level in it: `quiz-confidence-guessing` / `-fairly_sure` / `-sure` (`aria-checked`) |
| `quiz-confidence-clear` | its "Clear", present once a level is chosen — takes the choice back (nothing is sent) |
| `quiz-submit-answer` | the footer's primary button while the answer is unrevealed |
| `quiz-next` | the same footer button once the verdict is showing — "Next question" / "See results" |
| `quiz-review-verdict` | "Correct." / "Not quite." banner |
| `quiz-flag` | "This question is confusing" (toggles, `aria-pressed`; persists nothing) |
| `quiz-ask` | "Ask about this" — opens the tutor sheet |
| `quiz-leave` | "Leave" (W7.1 session top uses this as the X control) |
| `quiz-session-top` | W7.1: 64px focus-session top bar (course/topic, N-of-M, leave) |
| `quiz-session-progress` | W7.1: “Question N of M” + progress in `quiz-session-top` |
| `quiz-hint-slot` | W7.5: Hint control — toggles client scaffolding panel (Practice); disabled in Exam Twin |
| `quiz-hint-panel` / `quiz-hint-rubric` / `quiz-hint-open-guide` | W7.5: scaffolding card (concept focus + format rules; never the answer); CTA opens study-guide drawer |
| `quiz-skip-slot` | W7.5: Skip — enabled when `GO_TO` ahead is allowed (no mastery until answered); else disabled with reason in `title` |
| `quiz-guide-slot` | W7.5: opens the leak-safe study-guide drawer scaffold |
| `quiz-guide-drawer` / `quiz-guide-drawer-close` | W7.5: study-guide `Sheet` (cards + concept Ask; no answer key) |
| `quiz-guide-open-home` / `quiz-guide-list` / `quiz-guide-card-{id}` / `quiz-guide-empty` | W7.5: drawer guide links (list cards only, never detail keys) |
| `quiz-guide-ask-input` / `quiz-guide-ask-send` / `quiz-guide-ask-retry` | W7.5: concept Ask in the drawer (`guide_ask`; no quiz seed) |
| `quiz-tier-chip` | W7.1: mastery tier chip in the question meta row |
| `quiz-returning-chip` | W7 meta: “Returning” when `times_studied ≥ 1` or `last_studied_at` set ([`w7-meta-chips.md`](learning-loop/w7-meta-chips.md)) |
| `quiz-exam-distance` | W7 meta: five exam-distance pips (`data-pips` 1…5; nearer exam-ready → more filled) |
| `quiz-cancel-submit` | "Cancel" in place of Leave while scoring (`phase: submitting`) — aborts the submit and returns to the final verdict (#760) |
| `quiz-leave-dialog` / `quiz-leave-cancel` / `quiz-leave-confirm` | the leave confirmation |
| `quiz-ask-panel` | the tutor sheet (`ui/Sheet`) |
| `quiz-ask-panel-close` | its × — the `Sheet` derives it as `${testid}-close` |
| `quiz-ask-seed` | the composed first message shown at the top of the sheet |
| `quiz-ask-retry` | "Try again" when the tutor stream failed |
| `quiz-ask-input` / `quiz-ask-send` | the sheet's composer |
| `quiz-ask-budget-paused` | the tutor is paused for the student's AI budget (the loop's `budget` event, or a 429 `ai budget reached`): the pause copy, no error and no Retry |
| `quiz-results` | results root |
| `quiz-results-graph` | the concept neighbourhood above the score (`graph/ConceptNeighbourhood`) |
| `quiz-results-score` | the "{n} of {total} correct" line — a count, not a percentage |
| `quiz-results-mastery` | the line under the concept's name: "B% → A% · tier-before → tier-after" (the map's mastery) without the learner block; with `quiz-results-learning` shown, the quizzed concept's skill move, "Skill rose from B% to A% (still / now {level})", the screen's one measure (#866 K42), or no line when its meter did not move |
| `quiz-results-unchanged` | why the mastery did not move, when the shown percent did not and submit's `mastery_unmoved` names why (a question counts once a day, one that failed its checks does not count, a right answer with help earns no credit, the write failed; a round of the last quiz's missed questions that was all counted already was practice) — absent when submit names no reason (evidence was written), and while `quiz-results-learning` is shown, whose `quiz-results-no-change` says it (#866 K40) |
| `quiz-results-xp` | "+{Δ} XP · {streak}-day streak" — absent when either gamification read failed |
| `quiz-results-perfect` | the line shown instead of the missed list on a clean sweep |
| `quiz-results-learning` | the "Your skill meters" block (`results/LearningBlock`) — present only when the submit returned a `learning` block (`quiz_results_routing`, learning-loop spec §13 A147) |
| `quiz-results-change` | one OTHER skill meter that moved, under "Also moved": "{concept}: rose from B% to A% (still / now {level})" — the prerequisites and dependents the quiz's answers reached (the quizzed concept's own move is `quiz-results-mastery`) |
| `quiz-results-no-change` | the line shown instead when no meter moved |
| `quiz-results-due` | how many concepts are due for review, and when this concept comes back |
| `quiz-learning-next` | the "Next:" CTA row inside the learning block (W7.7) — Study review / Learn / Tree links that survive the matching `hide_*` flags |
| `quiz-next-step-review` | "{n} reviews due" (`LEARNING_COPY.reviewLink`) — Study hub (`studyHref` / W3.4); only when the server's next step is review and the learning loop is on; omitted while `hide_study` |
| `quiz-next-step-learn` | "Learn {concept}" — Tutor deep link on the weakest ready concept; omitted while `hide_tutor` |
| `quiz-next-step-tree` | "See on your map" — Tree on the quizzed concept; omitted while `hide_tree` |
| `quiz-missed-list` | the "to look at" section |
| `quiz-missed-{questionId}` | one missed item |
| `quiz-missed-explain-{questionId}` | its "Show explanation" disclosure |
| `quiz-missed-ask-{questionId}` | its "Ask about this" |
| `quiz-practise-missed` | "Practise the one(s) you missed" |
| `quiz-next-concept` | "Next: {concept} →" while the scope queue has more |
| `quiz-again` | "Keep going — quiz again" (mounts in `quiz-practise-missed`'s place on a clean sweep) |
| `quiz-back-to-source` | the secondary exit, labelled by where the quiz was entered from |
| `quiz-done` | "Done" — back to `/quiz` |
| `quiz-error` | the route-level error card (mapped copy + retry/back), rendered by `QuizScreen` in place of the phase |
| `quiz-error-retry` / `quiz-error-back` | its "Try again" and "Back" |
| `tree-node-recent-quizzes` | the tree node panel's "Recent quizzes" block (`screens/Tree.tsx`) |
| `tree-node-recent-quiz-{attemptId}` | one row in it, suffixed with the attempt's `quiz_id` per the stable-domain-id rule |
| `tree-node-actions` | W8.2: Learn / Quiz / Cards / Guide action menu on the selected node panel |
| `tree-node-action-teach` / `tree-node-action-quiz` / `tree-node-action-cards` / `tree-node-action-guide` | one action link; Cards/Guide only when `learning_loop` is on and Study is shown |

The last three carry another surface's prefix because they render in that
surface's file. They are listed here because they are quiz entry points, and a
quiz journey is what drives them.

### `graph`

| testid | element |
| --- | --- |
| `graph-container` | graph wrapper root (sized box holding the 2D graph) |
| `graph-color-toggle` | "Mastery colors" switch (`aria-pressed`) — flips every graph between course colours and the per-tier mastery palette; persisted as `sapling.kg.colors` |
| `graph-color-legend` | tier legend (Mastered/Learning/Struggling/Unexplored), shown only in mastery colours |
| `graph-node-items` | hidden a11y node list (`<ul>`) — the whole-list handle; mirrors the rendered nodes 1:1 |
| `graph-node-item` | one a11y list entry (`<li>`); carries `data-node-id={node.id}` so tests assert by node identity, never by label — concept names are only unique per course |
| `graph-node-activate` | the activation `<button>` inside an a11y entry (when the graph is clickable) |
| `graph-node` | 2D SVG node group (`<g>`); carries `data-node-id={node.id}` |
| `graph-node-circle` | the main mark inside a 2D node group — the shape that encodes the mastery tier as `opacity`. A hand-drawn outline (`<path>`, its radius on `data-r`) in the default variant; a `<circle>` in the thin-line variants. The name is kept so existing selectors hold |
| `graph-node-highlight` | the pulsing ring round the highlighted node (`highlightId`); it holds the `<animate>` the capture recipes wait on |
| `graph-course-label` | the course code drawn under a course root's mark in the 2D graph (`CS 101`); it keeps a readable size however far the graph is zoomed out, unlike concept captions, which fade out below 0.55× on the legible graph |
| `graph-edge` | one 2D SVG edge `<line>` |
| `graph-zoom-in` / `graph-zoom-out` / `graph-zoom-reset` | 2D zoom controls |
| `graph-add-concept` | Tree toolbar: "＋ Add concept" opener (#330) — rendered only when a single course pill is selected (the "all" filter gives no course to attribute the node to) |
| `graph-add-concept-input` | the concept-name `<input>` (Enter submits, Escape cancels) |
| `graph-add-concept-submit` | the "Add" button — POSTs create-or-merge, toasts, reloads the graph |
| `graph-crash-fallback` | graph-local crash placeholder (#538) — rendered by the wrapper's error boundary when the renderer throws; never contains a graph |
| `graph-crash-retry` | "Try again" button inside the crash placeholder — wired to the boundary's reset |

`graph-node-item` / `graph-node` carry the node id as a separate
`data-node-id` attribute instead of a testid suffix (the repeated-items rule
above): graph node ids are long seeded/UUID strings, and the pair
`[data-testid="graph-node-item"][data-node-id="…"]` keeps both the "all
items" handle and the exact-id handle selectable. The 2D and 3D variants
share these testids — only one implementation mounts at a time, so they
never collide in the DOM.

### `app`

| testid | element |
| --- | --- |
| `app-shell` | authed shell root — the scrolling `<main id="main-content">` in `ShellFrame.tsx`, present in both (top-nav and sidebar) layout variants; the Playwright harness smoke spec (#385) anchors on it as the "authed shell mounted" signal |
| `[data-shell-frame]` / `[data-shell-panel]` / `[data-sidenav-slot]` / `[data-app-sidenav][data-floating="closed"]` / `[data-app-sidenav][data-floating="open"]` | the desktop side-nav layout (`ShellFrame.tsx`, `SideNav.tsx`): the framed shell's root, the page panel (`app-shell`'s parent), the rail's fixed 64px slot, and the rail's floating state; data hooks, not testids, absent on a phone and in the top-nav layout (`e2e/shell-frame.spec.ts`) |
| `error-fallback` | root `ErrorFallback` surface (`ErrorBoundary.tsx`) — the whole-app "We hit a snag" page; journeys assert its ABSENCE (#538) so the check survives copy rewording |
| `nav-link-<route>` | a SideNav destination row (`SideNav.tsx` `NavLink`), `<route>` = its href minus the leading slash (`nav-link-quiz`, `nav-link-course-planner`, `nav-link-settings`); a feature hidden by its `hide_*` flag (#620) renders no row, so journeys assert its count is 0 |
| `nav-feature-gate` | `NavFeatureGate.tsx` wrapper around every shell page (`display: contents`); carries `data-veiled` while a flagged route waits for flags or is redirecting (#620) |
| `nav-retention-due` | the "retention check due" dot on the SideNav Study row's icon (`RetentionDueDot.tsx`; spec §13 A126, behind the `retention_due_badge` flag); the row's aria-label then reads "Study, retention check due" |
| `topnav-group-retention-due` / `topnav-retention-due` / `topnav-menu-retention-due` / `topnav-mobile-retention-due` | the same dot in `TopNav.tsx`: on the group trigger holding Study, on the Study row of its dropdown, on the closed mobile menu button, and on the Study row of the open mobile menu |

### `social`

| testid | element |
| --- | --- |
| `social-create-room` | sidebar "Create" (opens the room-name input) |
| `social-join-room` | sidebar "Join" (opens the invite-code input) |
| `social-create-join-input` | shared create/join text input |
| `social-create-join-submit` | "Go" |
| `social-create-topic` / `social-create-course` | create-mode optional labeling inputs (#405) |
| `social-create-public` | create-mode "Public" checkbox (#405) — public rooms are joinable without an invite |
| `social-public-join-{roomId}` | "Join" on a discovered public room (stable domain id, #405) |
| `social-room-item-{roomId}` | a room in the sidebar list (stable seeded/domain id) |
| `social-room-name` | active room title in the header |
| `social-invite-copy` | invite-code copy chip in the header |
| `social-directory-open` | sidebar "Browse directory" |
| `social-directory-search` | directory search input |
| `social-chat-messages` | chat scroll log (the "messages render here" container) |
| `social-chat-message-{messageId}` | one message row (server UUID suffix) |
| `social-chat-load-earlier` | "Load earlier messages" |
| `social-chat-input` | message composer `<textarea>` |
| `social-chat-send` | send button |
| `social-chat-attach` | attach-image button |
| `social-chat-image-input` | hidden `<input type="file">` (use `setInputFiles`) |
| `social-chat-reply-cancel` | × on the "Replying to…" bar |
| `social-chat-mention-{userId}` | an @mention autocomplete option |
| `social-chat-message-react` | per-message menu: open emoji picker (one menu open at a time) |
| `social-chat-message-reply` | per-message menu: reply |
| `social-chat-message-edit` | per-message menu: edit (own messages) |
| `social-chat-message-delete` | per-message menu: delete (own messages) |
| `social-chat-emoji-{emoji}` | an option in the emoji picker grid |
| `social-chat-reaction-{emoji}` | an existing reaction chip on a message (scope by the message row) |
| `social-chat-edit-input` | inline edit input |
| `social-chat-edit-save` | inline edit "Save" |
| `social-chat-edit-cancel` | inline edit cancel |
| `social-room-leave` | overview "Leave room" |
| `social-member-{userId}` | a member row on the overview |
| `social-member-kick-{userId}` | "Kick" on that member row (leader only) |
| `social-match-run` | "Find matches" on the study-match tab |
| `social-friend-row-{userId}` | a friend row in the Friends panel (`FriendsPanel`/`FriendRow`, Task 16) |
| `social-friend-remove-{userId}` | "Remove" on that friend row (two-click confirm) |
| `social-friend-incoming-{requestId}` | an incoming friend-request row |
| `social-friend-accept-{requestId}` | "Accept" on an incoming request |
| `social-friend-decline-{requestId}` | "Decline" on an incoming request |
| `social-friend-outgoing-{requestId}` | an outgoing (pending) friend-request row |

### `dashboard`

| testid | element |
| --- | --- |
| `dashboard-courses-key` | the always-open course key overlay on the graph panel (default sidebar layout; mounts once enrollments have loaded, absent when no course is in the graph) |
| `dashboard-course-row` | a course row button inside the key (click: zoom to the course, again to zoom out); carries `data-course-id` |
| `dashboard-course-code` | a course row's code/name label inside the key — repeated per course with **no suffix** (deliberate deviation from the suffix rule above: journeys select a row by seeded content, `getByTestId(…).filter({ hasText })`, so no per-row identity is exposed) |
| `dashboard-courses-manage` | the "Manage →" link in the "Courses" header of the course list (right column's mastery card) that opens the Courses & Semesters hub (the hub's own semester tabs are plain text buttons — journeys select them by role/name, e.g. "All semesters" / "Fall 2025") |
| `dashboard-resume-{sessionId}` | Today's plan session item — deep-links to `/learn?resume={sessionId}` (#164), suffixed with the session's own id per the stable-domain-id rule |
| `dashboard-today-column` / `dashboard-streak` / `dashboard-plan` / `dashboard-mastery` | the sidebar layout's right column and its three cards (`dashboard/TodayColumn.tsx`) |
| `dashboard-plan-progress` | the plan's "N of M done today" line |
| `dashboard-plan-quiz` / `dashboard-plan-first-session` / `dashboard-plan-due-{assignmentId}` | plan items other than the session resume |
| `dashboard-action-start` / `dashboard-action-calendar` | the greeting row's Start learning / Calendar buttons |
| `dashboard-course-rows` / `dashboard-mastery-tree` | the mastery card's per-course rows and its Open Tree link |
| `dashboard-learn-next` / `dashboard-study-room` | the top-nav layout's Learn next card (`dashboard/LearnNextCard.tsx`) and its Study room button |
| `dashboard-learn-next-item` | one Learn next recommendation, repeated with **no suffix** (an older server names no concept); carries `data-node-id` when the recommendation names its concept. With the learning loop on it opens the Tutor on that concept (`?concept=&course=`, #866 K05), otherwise main's `?topic=&mode=socratic` link |
| `dashboard-retention-due` / `dashboard-retention-open` | the "A retention check is due" notice (spec §13 A126; only while the shell's due read says so, behind the `retention_due_badge` flag) and its button to `/study?retention-course={courseId}` — a link, never an opened check |

### `calendar`

Added with the #185 load-failure fix (a failed initial fetch must be
distinguishable from a genuinely empty calendar).

| testid | element |
| --- | --- |
| `calendar-load-error` | the load-failure banner (`role="alert"`) rendered instead of the calendar when the initial assignments/courses fetch fails |
| `calendar-load-retry` | the banner's "Try again" button — re-runs the load through the skeleton state |
| `calendar-skeleton` | the Agenda-shaped skeleton shown while the first load is in flight (`Skeleton.tsx` `CalendarAgendaSkeleton`) |
| `calendar-import-syllabus` | the header's "Import syllabus" button, which opens the upload modal (`upload-modal`) |
| `calendar-v2` (`data-view` = `agenda` / `month` / `week` / `semester`) | the calendar's page (`calendar/v2/CalendarV2.tsx`); `calendar-view-{agenda,month,week,semester}` its view switch, `calendar-more` / `calendar-more-menu` / `calendar-add-date` the More menu, `calendar-courses` the course filter's dropdown button (`aria-expanded`) and `calendar-courses-menu` its list: `calendar-course-all` (`aria-pressed`) and `calendar-course-{courseId}` (a checkbox, checked = shown), `calendar-period` / `calendar-prev` / `calendar-today` / `calendar-next` a period's title, then its arrows and Today |
| `calendar-agenda` / `calendar-group-calendar-{this,next,later,earlier}-h` / `calendar-item-{id}` (`data-kind`) / `calendar-readiness` / `calendar-prepare-{id}` / `calendar-earlier` | Agenda: the list, each week's group, each item's row (its title button opens the panel), an upcoming exam's readiness and Prepare (with `milestones` on and the loop on), and the button that shows past dates |
| `calendar-card-prepare` / `calendar-busiest-prepare` | `milestones` (and the loop) on: Prepare in the Tutor in an exam's card, and the busiest week's exam's Prepare link |
| `calendar-mini` / `calendar-busiest` / `calendar-google-card` | Agenda's side column: the small month (a day opens its week), the busiest week ahead, Google Calendar |
| `calendar-month` / `calendar-week` / `calendar-day-{YYYY-MM-DD}` (`aria-current="date"` today) / `calendar-pill-{id}` | Month and Week: the grid, each day, each item's pill (opens the panel) |
| `calendar-semester` / `calendar-week-load` / `calendar-mark-{id}` | Semester: the timeline, each week's load, each item's mark (opens the panel) |
| `calendar-panel` / `calendar-panel-close` / `calendar-panel-edit` / `calendar-panel-form` / `calendar-field-{title,date,type,course}` / `calendar-panel-save` / `calendar-panel-google` / `calendar-panel-delete` | an item opened (or a new date): Edit and its form, Save, Add to Google Calendar (connected), Delete (click twice) |
| `calendar-empty` / `calendar-empty-import` / `calendar-empty-add` | nothing on the calendar: the empty state and its Import a syllabus and Add a date yourself |

### `gradebook`

Added with the #139 term-switcher/transcript journey. The landing's semester
chips and the course cards stay untagged on purpose: chips are `Toggle`
buttons selected by role/name (the term label is seeded DATA, not copy —
same posture as the Courses & Semesters hub tabs), and the cards are links
inside the `role="grid"` "Courses" grid.

| testid | element |
| --- | --- |
| `gradebook-term-gpa` | landing: the selected term's credit-weighted GPA next to the chips (absent while the term has no graded work) |
| `gradebook-upload-syllabus` | landing: the blank-semester empty state's "Upload syllabus" CTA (`ui/EmptyState` action slot) |
| `gradebook-transcript-open` | landing: "Transcript" button opening the transcript modal |
| `gradebook-transcript-gpa` | transcript modal: the cumulative GPA value |
| `gradebook-transcript-retry` | transcript modal: inline "Try again" after a failed load (#463 catch+toast pattern) |
| `gradebook-add-assignment` | course page: "+ Add Assignment" (`AssignmentList.tsx`) — opens the assignment modal |
| `gradebook-assignment-title` | assignment modal: the required title `<input>` |
| `gradebook-assignment-save` | assignment modal: the Save button |

### `admin-analytics`

Added with the #121 data layer (raw tables; #122 replaces the tables with
charts on the same testids). Every interactive element is tagged — the file
entered the lint block new, so there is no baselined backlog.

| testid | element |
| --- | --- |
| `admin-analytics-range-7d` / `-30d` / `-90d` | the last-N-days range presets — each re-queries every panel |
| `admin-analytics-range-from` / `-to` | the custom date inputs (UTC day start/end) |
| `admin-analytics-cost-group-feature` / `-user` / `-model` | the LLM-cost group-by toggle (drives the `group_by` query) |
| `admin-analytics-usage-retry` / `-users-retry` / `-cost-retry` / `-errors-retry` | per-panel "Try again" after a failed load (`error && !data` gate) |
| `admin-analytics-users-sort-events` / `-cost` / `-tokens` | Top-users table column-sort headers (#122) — first click sorts desc, second flips |
| `admin-loop-gate-leaks` / `-ceiling` / `-earnest` | the spec §10 gate chips (`screens/admin/LoopGates.tsx`), `data-state` `pass` / `fail` / `inconclusive` — inconclusive when nothing in the range carries the gate's signal (#866 K56), never a silent pass |
| `admin-loop-gate-counts` / `admin-loop-gate-unscanned` | #866 K57: what the gates counted — served reveals, leaks caught and cut before serving, turns served unscanned, the steps ceiling compliance was measured on — and, when any turn was served unscanned, the note that "Zero served reveals" cannot vouch for it (absent at zero) |
| `admin-loop-items-link` | the Learning loop panel's link to the `/admin/check-items` review queue (spec §13 A113) |
| `admin-loop-calibration-void` | the calibration's "N answers to retired questions left out" line (spec §13 A123: void evidence; absent at zero) |
| `admin-loop-confidence` | the Learning loop panel's "Do students know what they know?" table (spec §13 A127): stated confidence vs correctness; rows `admin-loop-confidence-{channel}-{level}` (`other` for a value no level names) and `admin-loop-confidence-{channel}-all` |
| `admin-loop-gain-{window}-post-ci` / `-diff-ci` / `admin-loop-gain-{window}-hidden` / `admin-loop-gain-ci-note` | spec §13 A126 in the learning-gain table: a window's bootstrap intervals under its post-test rate and paired change, its "page hidden while answering" stratum row, and the note naming the interval method |
| `admin-loop-funnel` / `admin-loop-funnel-{window}` / `admin-loop-funnel-{window}-skipped` | A126: the funnel of the post-test windows that opened in the range (due, opened, answered, expired, open, skipped by reason, never opened, still open); the container says so when the funnel could not be read |
| `admin-loop-delay` / `admin-loop-delay-{loDays}` | A126: the pairs binned by the days from the concept's first graded answer to the post-test answer |
| `admin-loop-help-abuse` / `-overall` / `-unavailable` / `-limits` | spec §13 A133 (`screens/admin/HelpAbusePanel.tsx`): the "Are students gaming the hints?" section, its headline numbers, the note when its reads failed, and the note on what it cannot measure |
| `admin-loop-help-abuse-{gate\|band\|course\|student}` / `…-{group}-{key}` | A133: the by-gate (standard / strict / none), by-band, by-course and by-student tables and their rows |
| `admin-loop-help-abuse-students-toggle` | A133: "Show all N students" / "Show the top 10" under the by-student table |
| `admin-loop-help-abuse-next` / `…-next-{none\|partial\|bottom_out}` | A133: what happened on the next item on the concept, by the help the item got |
| `admin-loop-cost` / `admin-loop-cost-student-month` / `-tutor-month` / `-session` / `-total` | spec §13 A137 (`AdminLoopCost.tsx`): the "What did it cost?" section and its figures — $ per active student-month against the §3.5 target, the tutor share, $ per session, the loop spend — each with its n |
| `admin-loop-cost-windows` / `admin-loop-cost-window-{window}` (`-pair-ci`, `-gain`, `-gain-ci`) | A137: per post-test window, pairs, gain points, $ per pair and per gain point with their bootstrap intervals ("unbounded" upper bound; "no net gain") |
| `admin-loop-cost-courses` / `admin-loop-cost-course-{courseId}` / `admin-loop-cost-unattributed` / `admin-loop-cost-note` / `admin-loop-cost-unavailable` | A137: the per-course table, the spend with no course on record, the method note, and the state when the spend could not be read |
| `admin-loop-self-explain` / `-unavailable` / `-empty` | spec §13 A139 (`screens/admin/SelfExplanationPanel.tsx`): the "Do students explain their steps?" section, the note when its reads failed, and the note when no prompt was shown in the range |
| `admin-loop-self-explain-shown` / `-reply-rate` / `-reply-chars` | A139: prompts shown (replied / skipped / unanswered), the reply rate (n = shown) and the median reply length in characters (n = replies) |
| `admin-loop-self-explain-next-replied` / `-next-not-replied` | A139: the next graded item on the concept, right with no help, after a reply against after none — each with its n and the prompts with no next item yet |
| `admin-loop-self-explain-by-juncture` / `admin-loop-self-explain-juncture-{juncture}` | A139: the per-juncture table (`worked_example` / `released_solution` / `first_correct`) and its rows |

### `admin-items`

Added with the learning-loop check-item quality guards (spec §13 A113; GitHub
#695). Owner: `frontend/src/components/screens/AdminCheckItems.tsx`, rendered by
`src/app/(shell)/admin/check-items/page.tsx`; staff only (`require_admin` on every
`/api/admin/check-items` call; a non-admin gets the refusal and no request). The
file entered the lint block new, so there is no baselined backlog.

| testid | element |
| --- | --- |
| `admin-items-tab-{view}` | the page's two tabs (`queue` / `audit`): the review queue and the A124 key audit |
| `admin-items` | the queue's root |
| `admin-items-count` | "N to review" (and "showing the first P" when the queue is longer than a page) |
| `admin-items-empty` | nothing flagged, held or reported is waiting (the server's count is 0, never only an emptied page) |
| `admin-items-more` | #866 K25: every row of the page was decided while the server counted more waiting — "N more to review", read again at once (the next page comes up), with the read's error and `admin-items-retry` if it failed |
| `admin-items-retry` | "Try again" after the queue failed to load (`error && !data` gate), or after the next page failed to load (inside `admin-items-more`) |
| `admin-items-row-{itemId}` | one queued check item: course · concept, format, flags, reports, the question with its key marked, the final answer, a numeric item's key value ± tolerance (A124) and the reference (`<details>`) |
| `admin-items-held-{itemId}` | "Held — served to no one until approved": a hold withdraws it from every student — a key hold (spec §13 A124) or a staff hold (A123: quarantined by `quarantine_min_reporters` students' reports, nothing deleted; or retired and waiting to be removed, where it reads "Held — served to no one": a retired question is never approved); absent once approved. After a failed Approve or Retire the queue (and a loaded course's statistics) is read again, so a retire left pending shows as one (#866 K58) |
| `admin-items-reports-{itemId}-{reason}` | a report-count chip by reason (`wrong_answer` / `unclear` / `not_from_my_course`); absent at zero |
| `admin-items-flag-{itemId}-{flag}` | an item-flaw lint chip (`correct_longest` / `correct_repeats_stem` / `all_or_none_of_above` / `duplicate_options` / `negative_stem`), what the A119 alignment check changed (`rubric_unasked_dropped` / `concept_retagged`), or why it is held — A124's key holds (`key_disputed` / `key_unsolved` / `key_audit_wrong` / `key_audit_ambiguous`) or A123's staff holds (`reports_threshold` "Quarantined by student reports", `staff_retired`) |
| `admin-items-approve-{itemId}` | Approve — reviewed, OK: its key confirmed (A124) and any hold lifted (A123: the quarantine), so a held item is restored to students ("Approve and restore" on a held item); every row of that course question leaves the queue until a newer report (absent on a retire-pending item) |
| `admin-items-retire-{itemId}` | Retire — two clicks (`useConfirm`): withdraws the question for the whole course and voids every student's results on it (A123) |
| `admin-items-stats-course` / `admin-items-stats-load` | spec §13 A131: the course id input and "Show item statistics" (disabled until a course id is typed) — one read of the course's evidence journal |
| `admin-items-stats-summary` / `admin-items-stats-error` | A131: what the statistics count (students' first unassisted attempts), from how many graded answers, the minimum students a flag needs, and a cut-short read; or the failed read |
| `admin-items-filter-queue` / `admin-items-filter-data` | A131: the two views once a course's statistics are loaded — the review queue, or "Flagged by data (N)": the course's questions the numbers flag, queued or not (`aria-pressed` on the shown one) |
| `admin-items-data-empty` | A131: the numbers flag no question in the course |
| `admin-items-data-more` / `admin-items-data-reload` | A131: every question of the loaded page was decided while more are flagged beyond it — "N more flagged" and "Load again" (re-reads the course's statistics) |
| `admin-items-stats-{itemId}` | A131: a question's numbers — n first unassisted attempts, the share right with its Wilson 95% interval, the item–rest discrimination and its n — or "No unassisted first attempt yet." |
| `admin-items-data-flag-{itemId}-{flag}` | A131: what the numbers flag (`too_easy` / `too_hard` / `low_discrimination` / `negative_discrimination`); a prompt to review, never written to the question |
| `admin-audit` | the Key audit tab's root (spec §13 A124: a stratified sample of one course's stored keys) |
| `admin-audit-course` | the course id input |
| `admin-audit-draw` | "Draw sample" (disabled until a course id is typed) |
| `admin-audit-retry` | "Try again" after the sample failed to load |
| `admin-audit-summary` | the course's key-error rate with its Wilson 95% interval, the wrong-or-ambiguous rate, the sample's size against the stored questions, and the rate among keys the solve verified |
| `admin-audit-empty` | the course has no stored question to audit |
| `admin-audit-row-{itemId}` | one sampled item: concept, format · difficulty, key status, and the same text as a queue row |
| `admin-audit-status-{itemId}` | the key's status when audited (`Key verified` / `Key held` / `Key unverified`) |
| `admin-audit-{verdict}-{itemId}` | a verdict button (`correct` / `wrong` / `ambiguous`), `aria-pressed` on the recorded one; "wrong" and "ambiguous" hold the item, "correct" confirms its key |

### `admin-tab-*` / `flag`

Added with the #620 feature-flags admin UI (ADR 0029). `admin-tab-{tab}` is
on every button in `Admin.tsx`'s tab bar (one per `Tab` value — `users`,
`allowlist`, `email`, `roles`, `flags`, `achievements`, `cosmetics`,
`analytics`, `audit`, `feedback`); Task 8's E2E journey opens the flags tab via
`admin-tab-flags`. The tab's own content is `admin/FeatureFlags.tsx` (the
list) and `admin/FlagPanel.tsx` (the right-hand panel), both new files with no
baselined backlog — every button/input in them is tagged.

| testid | element |
| --- | --- |
| `admin-tab-{tab}` | one tab-bar button per `Tab` value (`Admin.tsx`) |
| `flag-row-{key}` | a flag's list row (grouped by nav section); click opens its right-hand panel |
| `flag-state-{key}` | the row's current everyone-default in words (`Visible`/`Hidden` for a `hide_*` flag); for a learning-loop flag the server forces for everyone (#866 K24: the `LEARNING_LOOP_ENABLED` kill switch, a `SAPLING_FLAG_` override), that answer instead |
| `flag-forced-{key}` | #866 K24: the chip beside it when the server decides above the stored settings — "Kill switch on", "Learning loop off" (the loop forced off by its env override) or "Set on the server" — its tooltip saying what every student gets and why (a loop flag's own env override that forces it on while `learning_loop` is not forced says it holds only for students with the loop on); `flag-forced-note-{key}` is the same note in the panel's Everyone section |
| `flag-requires-{key}` | #866 K24: "Needs Learning loop" on a flag that acts only where the student's `learning_loop` flag is on (`learning/gate.py::LOOP_FLAGS`) |
| `flag-toggle-{key}` | the row's `role="switch"` (`ui/Switch.tsx`); checked = Visible for a hide flag. Opens the confirm dialog, never saves directly |
| `flag-open-{key}` | the row's chevron button that opens the panel (the keyboard path to it) |
| `flag-save-scope-{key}` | the plain-language scope of a pending default/rollout change (design spec §7) — in the row switch's confirm dialog, or in the panel's sticky footer while edits are staged |
| `flag-confirm-{key}` / `flag-cancel-{key}` | the row switch's confirm dialog buttons; confirm calls `adminUpdateFlag` |
| `flag-panel-{key}` | the panel itself (`admin/FlagPanel.tsx`, a `ui/Sheet`); `flag-panel-{key}-close` is its close button |
| `flag-default-{key}` | the panel's everyone-default `Toggle`; each option is `flag-default-{key}-{variant}` (`-off`/`-on`) |
| `flag-rollout-{key}` | the rollout-percent `<input type="range">` |
| `flag-rollout-preset-{key}-{n}` | a rollout preset chip (`0`/`10`/`25`/`50`/`100`) |
| `flag-rollout-value-{key}` | the staged rollout percentage readout |
| `flag-rollout-variant-{key}` | the rollout-variant `Toggle`, shown only for a flag with more than two variants (otherwise the rollout serves the other variant) |
| `flag-save-{key}` / `flag-discard-{key}` | the panel footer's Save (calls `adminUpdateFlag`) and Discard; the footer only exists while edits are staged |
| `flag-target-row-{key}-{type}-{id}` | one override row, suffixed with the rule's `target_type` (`user`/`role`) and `target_id` |
| `flag-target-remove-{key}-{type}-{id}` | that row's remove button (`adminDeleteFlagTarget`) |
| `flag-target-type-{key}` | the new-override Role/Student `Toggle` (options `-role`/`-user`) |
| `flag-target-role-{key}` | the role picker `<select>`, shown for a Role override |
| `flag-target-user-search-{key}` | the student search `<input>`, shown for a Student override (debounced `adminFetchUsers`) |
| `flag-target-user-result-{key}-{userId}` | one student search result |
| `flag-target-variant-{key}` | the new-override variant `Toggle` |
| `flag-target-add-{key}` | "Add override" (`adminUpsertFlagTarget`) |
| `flag-explain-input-{key}` | "Check a student" input — name/email search, or a raw user id + Enter (`adminExplainFlag`) |
| `flag-explain-user-{key}-{userId}` | one student search result there; clicking it runs the check |
| `flag-explain-result-{key}` | the answer in words, e.g. `Hidden: from the Admin role override`; a learning-loop flag answers under the loop's gate (#866 K24), e.g. `Off: the LEARNING_LOOP_ENABLED kill switch turns the learning loop off for everyone` or `Off: needs Learning loop, which is off for them — the default for everyone` |

### `admin-user`

Added with the waitlist-approval-at-sign-in change (PR #741). Admin → Users
lists only approved accounts; the per-row actions are "Account tools" (opens
the `admin-account` dialog below) and "Remove access", which confirms in an
in-page `Dialog` before calling `adminRemoveUserAccess`
(`PATCH /api/admin/users/{id}/unapprove`). Only these elements are tagged —
`Admin.tsx` stays out of the lint `files` list (see Enforcement).

| testid | element |
| --- | --- |
| `admin-users-summary` | the "N users" count line above the table |
| `admin-user-account-tools-{userId}` | a row's "Account tools" button; opens the `admin-account` dialog, never calls the API directly |
| `admin-user-remove-access-{userId}` | a row's "Remove access" button; opens the confirm dialog, never calls the API directly |
| `admin-user-remove-body` | the confirm dialog's explanation (what removal does) |
| `admin-user-remove-confirm` / `admin-user-remove-cancel` | the confirm dialog's buttons; confirm calls `adminRemoveUserAccess` then reloads the list |

### `admin-account`

Added with the admin account tools (spec
`docs/superpowers/specs/2026-11-08-admin-account-tools-design.md`). The dialog
lives in `admin/AccountToolsDialog.tsx` (in the lint `files` list, no
baselined backlog) and is opened per row from Admin → Users. It reads
`GET /api/admin/accounts/meta` on open. Two steps: the action list never
runs anything — Seed / Wipe / Copy open a review (`admin-account-review-*`)
that reads `GET /{id}/summary` (or `GET /{id}/copy-preview?direction=` for a
copy) and shows what will be deleted with real counts and what replaces it.
The final confirm stays disabled until the admin types the account's email
(case-insensitive; the user id for an undecryptable row). Success toasts and
closes; an error toasts, keeps the review open and re-reads the summary.

| testid | element |
| --- | --- |
| `admin-account-tools` | dialog content root |
| `admin-account-env` | the environment banner (`data-env` = the raw `env` from `/meta`; danger style on production) |
| `admin-account-env-badge` | the upper-cased environment name inside it (`PRODUCTION` / `STAGING` / `LOCAL`) |
| `admin-account-meta-loading` / `admin-account-meta-error` | `/meta` in flight / failed |
| `admin-account-meta-retry` | the "Try again" button in the `/meta` error state |
| `admin-account-major` | the major `<select>` (options from `/meta` `majors`) |
| `admin-account-major-courses` | the selected major's course list (one `<li>` per catalog code) |
| `admin-account-seed` | "Seed {major}…"; opens the seed review (never calls `adminSeedAccount` itself) |
| `admin-account-wipe` | "Wipe data…"; opens the wipe review (never calls `adminWipeAccount` itself) |
| `admin-account-copy-push` / `admin-account-copy-pull` | "Copy to/from {peer_env}…"; open the copy review for `push` / `pull`. Rendered only when `/meta` `sync.configured` |
| `admin-account-review` | the review step's root (`data-action` = `seed` / `wipe` / `push` / `pull`); replaces the action list |
| `admin-account-review-target` / `admin-account-review-target-badge` | the "Writes to" banner naming the environment whose data the action deletes (`data-env`; danger style on production) / its upper-cased name |
| `admin-account-review-loading` / `admin-account-review-error` | the summary (or copy preview) in flight / failed |
| `admin-account-review-retry` | the "Try again" button in the review's error state |
| `admin-account-review-delete` | seed/wipe: the "Will delete from {ENV}" block (danger frame on production) |
| `admin-account-review-destination` / `admin-account-review-source` | copy: "{DEST} currently has (will be deleted)" / "Replaced with, from {SOURCE}" |
| `{block}-counts` | inside each block above: the non-zero counts in plain words ("4 courses, 31 assignments, …, 1,250 XP") |
| `{block}-courses` | inside each block above: the account's current course codes (one `<li>` each) |
| `{block}-empty` | inside each block above, instead of the counts: the account has no study data there |
| `admin-account-review-missing` | copy: the blocking alert when the account doesn't exist on the destination (or source); the confirm input is hidden and the confirm disabled |
| `admin-account-review-add` / `admin-account-review-add-courses` | seed: the "Will add" block / the chosen major's course list |
| `admin-account-review-kept` | wipe: the reminder of what is kept |
| `admin-account-confirm-input` | the typed-confirmation input (account email) inside the review; arms the final confirm |
| `admin-account-review-confirm` | the final confirm, labelled with the action and its size ("Delete 138 items and seed Biology", "Wipe 138 items", "Overwrite production's 138 items with staging's data"); calls `adminSeedAccount` / `adminWipeAccount` / `adminCopyAccount` |
| `admin-account-review-back` | "Back" to the action list (disabled while the action runs) |
| `admin-account-copy-unconfigured` | the muted note shown instead of the copy buttons when sync isn't configured |
| `admin-account-copy-unreachable` | shown (and both copy buttons disabled) when sync is configured but `peer_env` is null |
| `admin-account-close` | the action list's footer "Close" button |

### `allowlist`

The waitlist (`newsletter_emails`). Only signup rows (not approved, not
joined) are selectable; selection survives filter changes, and the confirm
dialog lists every selected address.

| testid | element |
| --- | --- |
| `allowlist-search` | email search input |
| `allowlist-add-input` / `allowlist-add` | add-an-address input and its "Allowlist" button (approves + sends the invite) |
| `allowlist-filter-{all\|signup\|open\|approved\|joined}` | status filter chips (with counts); `open` = in (or waiting) through open access |
| `allowlist-filter-non-bu` | toggle: only non-BU addresses (composes with the status filter and search) |
| `allowlist-select-all` | header checkbox: selects every selectable row under the current filter |
| `allowlist-select-{email}` | an unapproved row's checkbox (a signup, or an open-access row) |
| `allowlist-row-{email}` | a table row |
| `allowlist-status-{email}` | the row's status chip (`signup`, `open access` / `waiting`, `approved`, `joined`) |
| `allowlist-non-bu-{email}` | the "Non-BU" label beside a non-school address (a label only) |
| `allowlist-invite-{email}` | the row's "you're in" email status chip (`invite_status`) |
| `allowlist-toggle-{email}` | the row's Approve / Revoke button |
| `allowlist-bulk-approve` | "Approve selected (N)"; opens the confirm dialog |
| `allowlist-bulk-confirm-text` | the confirm dialog's summary (count, and the not-configured caveat) |
| `open-access-banner` | the waitlist-gate banner on the Allowlist tab; `data-open` = `true` while `open_access` is on (docs/design/open-access-gate.md) |
| `open-access-toggle` / `open-access-confirm` / `open-access-confirm-text` | the banner's switch, and its confirm dialog's button and copy |
| `allowlist-bulk-confirm` / `allowlist-bulk-cancel` | the confirm dialog buttons; confirm calls `adminApproveAllowlistBulk` |

### `email`

Admin broadcasts. The final send is gated by typing the recipient count (or
`SEND`) in the confirm dialog.

| testid | element |
| --- | --- |
| `email-not-configured-banner` | shown on both the allowlist and email tabs when `GET /api/admin/email/status` says Resend isn't configured |
| `email-subject` / `email-subject-count` | subject input and its 200-char counter |
| `email-body` / `email-body-count` | plain-text body textarea and its 20000-char counter |
| `email-variables` | the "Personalize:" chip row, one chip per `variables` entry from `GET /api/admin/email/status` (hidden when there are none) |
| `email-variable-{key}` | one variable chip (`first_name`/`name`/`email`/`app_link`/`signin_link`); click inserts `{{key}}` at the caret of the last-focused field (subject or body; body by default) |
| `email-unknown-variables` | inline warning listing the preview's `unknown_variables`; while shown, `email-send` and `email-send-test` are disabled |
| `email-audience-{key}` | one audience radio (`waitlist_all`/`waitlist_pending`/`waitlist_approved_not_joined`/`users_all`) |
| `email-preview` / `email-preview-subject` | the preview pane and its subject line |
| `email-preview-frame` | sandboxed iframe whose `srcdoc` is the server-rendered email from `POST /api/admin/email/broadcasts/preview` (debounced) |
| `email-preview-error` | inline "Couldn't load the preview." when the preview request fails |
| `email-send-test` | "Send test to me" |
| `email-send` | "Send to N people"; opens the confirm dialog |
| `email-send-confirm-input` | the typed-confirmation input |
| `email-send-confirm` / `email-send-cancel` | the confirm dialog buttons; confirm calls `adminSendBroadcast` |
| `email-history` | the history table |
| `email-history-row-{id}` / `email-history-status-{id}` | one broadcast row and its status chip |

### `profile`

Added with the Task 16/17 friends work — the add-friend action rendered on
someone else's profile (`AddFriendAction` in `ProfileView.tsx`).

| testid | element |
| --- | --- |
| `profile-friend-status` | "Friends" chip shown in place of the button once already friends |
| `profile-add-friend` | "Add friend" / disabled "Request sent" button |

### `achievements`

Added with the Task 17 E2E journey over the `/achievements` screen
(`Achievements.tsx` + `screens/achievements/*.tsx`, built in Tasks 13–14).
The surface spans four files, and — unlike every other multi-file surface
above — the testids are **not** all `achievements-`-prefixed: the hero/level/
XP readout uses a `gamification-` prefix (the XP/level system's own name,
reused verbatim from the spec this journey was written against) and the
leaderboard/activity tab panels prefix with their own tab name
(`leaderboard-`, `activity-`) since each panel is a distinct, self-contained
sub-view a test targets independently of the `achievements-tab-*` control
that opens it. Treat this as the fixed vocabulary for the `/achievements`
screen; don't add a fifth prefix here without a reason as strong as these.

| testid | element |
| --- | --- |
| `achievements-tab-achievements` / `-leaderboard` / `-activity` | the three tab-bar buttons (`Achievements.tsx::TabBar`) |
| `achievements-showcase-remove-{achievementId}` | the showcase card's "×" remove-from-showcase button, suffixed with the achievement id |
| `gamification-hero` | the hero card root (`achievements/HeroCard.tsx`) — level ring, growth-stage art, XP bar |
| `gamification-level` | the "LVL {n}" pill on the hero card |
| `gamification-total-xp` | the plain numeric total-XP readout on the hero card (no thousands separator, so tests can `Number()` it directly) |
| `leaderboard-row-you` | the current viewer's row in the leaderboard list (`achievements/LeaderboardTab.tsx::RankRow`), present only when `row.is_you` |
| `activity-week-total` | the "Week total" stat tile's value on the Activity tab (`achievements/ActivityTab.tsx`) |

### Study hub (`/study`)

Added with the #870 hub journey (`study-hub.spec.ts`). The ids were written
with the hub's own unit suite (`study/StudyHub.test.tsx`), before any browser
journey, and are **not** `study-`-prefixed: each names the panel it is on
(`readiness-`, `daily-goal`, `tile-`). They are unique to the hub (no other
screen renders these panels), and renaming them is a breaking change to that
suite as well as to the journey. A new id on the hub takes the `study-` prefix
(`study-modal-backdrop` already does).

Only the ids a browser journey uses are listed; the hub carries a few more
for its unit suite (`focus-card`, `recent-toggle`, `recent-all`,
`study-modal-backdrop`, `study-tile-select-{conceptId}` (a tile's select
button: its ring and name, `aria-pressed` while the concept is selected), and
the three lines that say what the selected exam tab scopes:
`roadmap-exam-caption`, `readiness-unlinked-note`, `focus-fallback-note`).
Most of the hub's controls have no testid: a journey reaches them by role and
a name built from DATA — the Daily Goal's target button (`Daily goal: {n}
minutes. Change daily goal`) and its preset radios (`{n} minutes`), a tile
menu's items inside `role="menu"` named `{concept} actions`, the course field
(the page's only `button[aria-haspopup="listbox"]`). The accessibility lane
(`a11y.spec.ts`) reaches the rest the same way: the exam tabs (`role="tab"`
inside the `tablist` named "Exams"), the bell (`Upcoming deadlines, {n} this
week`) and its `dialog` "Upcoming deadlines", and the dates editor's `dialog`
"Exams and deadlines".

| testid | element |
| --- | --- |
| `readiness-pct` | the readiness figure (`ReadinessBand.tsx`): the mean mastery of the concepts it is over as `{n}%`, or `–` when there are none to measure |
| `daily-goal` | the Daily Goal card root (`DailyGoalCard.tsx`): today's minutes "of" the goal (the goal is the edit button), the week's bars, today by activity |
| `tile-{conceptId}` | one concept on the roadmap (`RoadmapTile.tsx`), suffixed with the graph node id. Not itself a control (it holds two, spec §13 A135): a click on it selects the concept, as its select button `study-tile-select-{conceptId}` does from the keyboard; `data-dim` while the highlight is not about it |
| `tile-actions-{conceptId}` | that tile's "..." button, which opens its menu: "Quiz Me" (absent under `hide_quiz`) and "Make Flashcards" / "{n} Flashcards", each a link INTO the tool for that concept (`start=1`, `lib/toolHrefs.ts`) |

### `flashcards`

Added with #870, when Flashcards became a page of its own (`/flashcards`; the
old `/study?mode=cards` pane redirects to it). Driven by
`study-semester.spec.ts` (the semester selector scopes the card read, #141)
and `study-hub.spec.ts` (the hub's "Make Flashcards" arrives with `start=1`).

The page has three states — home, set builder, review — and one header. Only
the ids a browser journey uses are listed; the files carry more for their
unit suites (`flashcards-home-status`, `flashcards-mix`, `flashcards-tally-*`,
`flashcards-segment`, `flashcards-summary`, …). The decks' controls have no
testid of their own: a journey scopes to the deck by its testid and takes the
control by role and name (`Review {deck name}` plays it, `Open {deck name}`
opens a saved set in the builder, the `Select {deck name}` checkbox ticks it
for the mix bar).

| testid | element |
| --- | --- |
| `flashcards-figure-{kind}` | one of the home hero's three figures (`home/Hero.tsx`), `kind` = `cards` / `concepts` / `sets`; a `<dt>` label and a `<dd>` number (`–` while loading). `cards` counts the chosen course's cards under the active term |
| `flashcards-deck-{deckId}` | one deck on the home (`home/Decks.tsx`), suffixed with the saved set's id, or `auto:all` ("All of {course}": every concept of the course, never generates) / `auto:due` ("Due today") for the two decks that are not stored |
| `flashcards-deck-name` | in the page header (`screens/Flashcards.tsx`), what is being reviewed or built: the deck's title in a review, "New set" / the set's name in the builder. Absent on the home, where the course field stands in its place |
| `flashcards-card` | the review's flip card (`review/Review.tsx`); `data-flipped` says which face is up. Holds both faces' text |
| `flashcards-topic` | the card's topic, on its front face (absent for a card with none) |
| `flashcards-selection` | the builder tray's headline (`home/Tray.tsx`): "{n} concepts · {m} cards" for what is ticked |
| `back-link` | the header's one way back, last in its actions (`BackLink.tsx`, shared by the Quiz, Flashcards and Study Guide headers): a link to Study on a tool's home, a button ("All sets" / "Back") inside a review or the builder |

### `library`

Added with the upload → SSE → library journey (#387); redone with the Library
rebuild (#717), which dropped the sidebar course filters, the detail panel and
the saved-guides section (saved guides are listed on the Study Guides home,
under its Saved toggle).

| testid | element |
| --- | --- |
| `library-upload` | header "Upload" button that opens the Upload menu (Upload Documents / New Folder; disabled with zero courses) |
| `library-upload-input` | the hidden `<input type="file">` behind "Upload Documents" (use `setInputFiles`, or the menu item with a `filechooser` wait) |
| `library-upload-where` | the "Where Does This Belong?" dialog: course + folder pickers, then the files' live progress |
| `library-upload-confirm` | that dialog's "Add to Library" button (disabled until a course is picked) |
| `library-upload-done` | that dialog's "Done" button once the upload has started (disabled while any file is still working) |
| `library-guides` | header "Study Guide" link to the Study Guides home |
| `library-search` | header search input |
| `library-course-switcher` | the scope heading and its menu: All Documents, each course, No Course, Trash |
| `library-course-scan` | "Scan <course>" concept-scan button (only while a course is the scope) |
| `library-folder-{folderId}` | one folder row / tile |
| `library-doc-{docId}` | one document row (list view) / tile (panel view); its subtitle is the summary |
| `library-doc-menu` | a document's menu (summary, key concepts, actions) |
| `library-detail-scan` / `library-detail-delete` | that menu's concept scan and delete |
| `library-bulk-reveal` / `library-bulk-bar` / `library-bulk-menu` | the selection bar for checked rows and its menu |
| `library-empty` / `library-empty-trash` | the empty state / "Empty Trash" |
| `library-skeleton` | the first-load skeleton |
| `library-toast` / `library-toast-undo` | the action toast and its Undo |
| `library-next` | W8.1: Tree / Quiz CTA block on the document detail panel (`library/LibraryNextCtas.tsx`) |
| `library-next-status` | drafting/ready status line inside `library-next` (loop on) |
| `library-next-tree` / `library-next-quiz` | Open Tree / Quiz these concepts links |
| `upload-next` | same CTA block on upload success (`DocumentUploadModal`; `testIdPrefix="upload-next"`) |
| `upload-next-status` / `upload-next-tree` / `upload-next-quiz` | upload-success twins of the library-next ids |
| `library-load-error` | load-failure notice (#769): the full error state when nothing has loaded, or an inline banner over the last-loaded list |
| `library-load-retry` | that notice's "Try again" / "Retry" button |

### `guide`

The study-guide reader (`/study/guide/{guideId}`), added with the study-guide
redesign. `{sectionId}`, `{itemId}` and `{blockId}` are the ids the guide's
content carries (`s1`, `s1-i2`, ...); a block's id is its item id.

| testid | element |
| --- | --- |
| `guide-mode` | the top bar's Read / Skim toggle (container) |
| `guide-mode-read` / `guide-mode-skim` | its two options |
| `back-link` | the shared `BackLink` in the top bar; here it goes to the Study Guides home |
| `guide-load-error` | the guide could not be loaded (`role="alert"`) |
| `guide-generating` | the banner that follows the page while the guide is being written: the current label over its progress bar |
| `guide-generating-bar` | that bar (`role="progressbar"`, `aria-valuenow` 0 to 100) |
| `guide-generation-error` | the banner when a generation stopped or was turned away (an Update with nothing new, the hourly limit), or the guide's status is `failed` on load. For a failed guide with nothing written it is the whole page |
| `guide-generation-retry` | its "Retry" button: always present, as a `resume`, when the guide read again after the failure is `generating` or `failed`; otherwise it asks again for what failed (`update` / `regenerate`) and is absent when asking again cannot help (a 422, a stream error marked not retryable); disabled while a block is being regenerated |
| `guide-generation-dismiss` | its "Dismiss" button: only when the guide, read again after the failure, is `ready` |
| `guide-title` | the guide's title (`<h2>`: the top bar's "Study" is the page's `<h1>`, and each section's title is an `<h3>`) |
| `guide-menu` | the three-dot menu button beside the title |
| `guide-menu-save` | menu item "Save to Library" (only while the guide is not saved) |
| `guide-menu-saved` | menu item "Saved to Library", a link to the Study Guides home with Saved on (`/study/guide?saved=1`), which lists saved guides (only once saved; takes the focus when Save swaps it in) |
| `guide-menu-export` | menu item "Export PDF" (the browser's print dialog) |
| `guide-menu-regenerate` | menu item "Regenerate whole guide" (disabled while the guide is generating or a block is being regenerated) |
| `guide-space-bar` | the bar that shows each section's share of the guide by mastery (`shared/SpaceBar.tsx`). Also rendered on every home card and in the dialog's planned outline, so scope it to its parent there |
| `guide-section-{sectionId}` | one section (also its anchor `id`) |
| `guide-section-read-{sectionId}` | the section's "Mark as read" / "Read" toggle (`aria-pressed`; disabled until the section is written) |
| `guide-section-expand-{sectionId}` | a mastered section's "Show full section" / "Hide full section" |
| `guide-section-retry-{sectionId}` | "Try again" on a section that could not be written (runs a `resume` generation; disabled while a block is being regenerated, and gone while a generation runs: the section then shows as being written or queued) |
| `guide-prose-{itemId}` | one prose passage in Read mode |
| `guide-skim-{itemId}` | the same passage's one-line summary in Skim mode (absent when it has none) |
| `guide-block-{blockId}` | one typed block, whatever its type (the shared frame) |
| `guide-block-regenerate-{blockId}` | the block's "Regenerate" (not on a check block; hidden while the guide is generating; every block's is disabled while one block is being regenerated) |
| `guide-chart-state-{blockId}` | a chart's Before / After toggle (container; only when the chart has an After state) |
| `guide-chart-state-{blockId}-before` / `-after` | its two options |
| `guide-step-next-{blockId}` | a worked example's "Show first step" / "Show next step" |
| `guide-step-reset-{blockId}` | a worked example's "Start over" |
| `guide-concept-{blockId}-{idx}` | one concept-map tile (render index; `aria-pressed` while its tutor prompts are open) |
| `guide-concept-quiz-{blockId}` | "Quiz this concept" deep link (`topic` + `start=1`, return to the guide; absent under `hide_quiz`) |
| `guide-concept-prompt-{blockId}-{idx}` | one tutor Ask prompt for the selected tile (render index: 0 simpler, 1 example — Quiz is the tool link above) |
| `guide-concept-close-{blockId}` | closes the tutor prompts |
| `guide-check-option-{blockId}-{optionId}` | one answer of a check-yourself question (`optionId` is `a`..`d`; `aria-checked` on the picked one, right or wrong) |
| `guide-check-result-{blockId}` | the result line after an answer: correct or not, the explanation, and the mastery change when there was one |
| `guide-sources` | the sources list (also the anchor every citation links to) |
| `guide-feedback-yes` / `guide-feedback-no` | the "Was this guide useful?" answers (`aria-pressed`) |
| `guide-progress` | the rail's progress ring: sections read, what the guide is for, days left |
| `guide-stale` | the rail's "n new lectures since this guide was made" notice |
| `guide-update` | its "Update guide" button (runs an `update` generation; disabled while the guide is generating or a block is being regenerated) |
| `guide-updated` | the "Guide is up to date" notice after an Update finished in this visit |
| `guide-outline-{sectionId}` | the rail outline's link to a section, with its mastery or writing state |
| `guide-outline-read-{sectionId}` | the rail outline's read mark for a section (`aria-pressed`) |
| `guide-ask-input` | the rail's "Ask about this guide" input |
| `guide-ask-send` | its send button (opens the tutor on a new session) |

### `guides`

The Study Guides home (`/study/guide`), added with the study-guide redesign.

| testid | element |
| --- | --- |
| `back-link` | the shared `BackLink` in the top bar; here it goes to the Study hub |
| `guides-search` | the toolbar's search input (title, class name or code, scope) |
| `guides-sort` | the sort button; its text is the current choice |
| `guides-sort-{key}` | one sort menu item: `recent`, `oldest`, `class` |
| `guides-saved-only` | the toolbar's "Saved" toggle (`aria-pressed`): on, the grid keeps only the guides saved to the Library; `?saved=1` opens the home with it on, and the URL follows it |
| `guides-new` | the toolbar's "New study guide" button |
| `guides-grid` | the list of guide cards |
| `guides-card-{guideId}` | one guide's card, a link to the reader; `data-status` is the guide's status |
| `guides-card-status-{guideId}` | "Not finished" or "Could not finish" after the date on a card whose guide is not ready (it takes the new-lectures text's place) |
| `guides-card-new-{guideId}` | "n new lectures" after the date on a card (only when there are some, and the guide is ready) |
| `guides-card-saved-{guideId}` | "In Library" on a card whose guide is saved (read out as "Saved: In Library"); absent on an unsaved guide |
| `guides-card-unsaved-{guideId}` | "Not saved" in the same place on a card whose guide is not in the Library |
| `guides-card-room-{guideId}` | the row under the card's bar: "Most room: section" and that section's tier label; absent while the guide has no section |
| `guides-card-sections-{guideId}` / `-blocks-` / `-practice-` / `-minutes-` | the card's four numbers |
| `guides-loading` | the skeleton grid while the list loads (`aria-busy`) |
| `guides-empty` | the empty state when the student has no guide |
| `guides-empty-new` | its "New study guide" button |
| `guides-no-match` | "No guide matches ..." when the search keeps none ("No saved guide matches ..." with Saved on) |
| `guides-none-saved` | Saved is on and no guide is saved: how to save one (`role="status"`) |
| `guides-none-saved-show-all` | its "Show all guides" button, which turns Saved off |
| `guides-load-error` | the list could not be loaded (`role="alert"`) |
| `guides-load-retry` | its "Try again" button |

One guide testid lives outside the two screens:

| testid | element |
| --- | --- |
| `recent-g{guideId}` | a study guide's row in the Study hub's Recent Activity (`components/study/RecentActivity.tsx`), a link to the reader. The suffix is the row's key: `g` + the guide's id. Quiz and flashcard rows are not links and carry no testid |

### `guide-new`

The New study guide dialog on the Study Guides home.

| testid | element |
| --- | --- |
| `guide-new-dialog` | the dialog's body |
| `guide-new-class` | the Class select's trigger |
| `guide-new-class-option-{courseId}` | one class in its list |
| `guide-new-scope` | the "Studying for" select's trigger |
| `guide-new-scope-option-{scopeKey}` | one scope in its list: `course`, `exam:{id}` or `assignment:{id}` |
| `guide-new-goal` | the Goal toggle (container) |
| `guide-new-goal-{goal}` | its options: `practice`, `review`, `exam_prep` |
| `guide-new-depth` | the Depth toggle (container) |
| `guide-new-depth-{depth}` | its options: `cram`, `standard`, `deep` |
| `guide-new-materials-count` | "n of m selected", or the note that the class has no material yet |
| `guide-new-materials-suggested` / `-all` / `-none` | the three quick picks over the tiles |
| `guide-new-material-{documentId}` | one material tile (`aria-pressed`; `aria-disabled` when the cap is reached and it is off) |
| `guide-new-upload` | the "Add from Library or upload" tile |
| `guide-new-materials-cap` | the note shown once 30 materials are selected |
| `guide-new-options-retry` | "Try again" when the class's materials could not be loaded |
| `guide-new-history` | the "Use my quiz history and mastery" switch |
| `guide-new-outline` | the planned outline panel (`aria-busy` while it is planned again) |
| `guide-new-outline-section-{idx}` | one planned section (render index; `data-tier` is its mastery tier) |
| `guide-new-outline-minutes` | "about n min" |
| `guide-new-error` | why the guide could not be created (`role="alert"`) |
| `guide-new-cancel` | the footer's "Cancel" |
| `guide-new-generate` | the footer's "Generate guide" (disabled until there is a class and a material) |

### `review`

Added with the learning loop's daily review queue (PKG-12). Owner:
`frontend/src/components/learn/DueQueue.tsx` (PKG-12; launch polish PKG-13 — the
launch Study surface, spec §11.3). Rendered above the
Flashcards filter bar in `screens/Study.tsx` only when `getLoopStatus` reports the
loop active (`GET /api/learn/loop/review/active` 200 — a gate-only probe; the gate's 404 → absent).

| testid | element |
| --- | --- |
| `review-due-panel` | the "Due today" panel root |
| `review-budget` | chip: minutes left of today's review budget |
| `review-empty` | "All caught up — nothing is due right now." (no item and nothing due; never shown beside a stale item; makes no "due later" claim — `/review/summary` counts today, as of its read); "Nothing else is due right now." while the summary holds concepts back (`paused` / `grading_paused`) |
| `review-budget-paused` | the budget pause banner (PKG-13, spec §3.5): a review call answered 429 `ai budget reached` (by its `scope`: the per-minute rate limit says "Too many AI requests in the last minute. Send this answer again at <time>.", the grader cap "Today's grading limit is reached: checks can't be graded until <time>. Flashcards keep working.") or `/review/summary` reports `paused` > 0 novice concepts ("<n> concept(s) paused until <reset>, when your monthly AI budget resets. …" — the cap its `paused_scope` names, the reset `paused_until`, dated when a week or more away; #866 K18) or `grading_paused` > 0 concepts held at the grader cap ("Checks on <n> concept(s) wait until <time>, when today's grading limit resets. …", #866 K16); `role="status"`, `data-reset-at`, `data-session-capped` |
| `review-budget-spent` | no item while items are still due — today's review budget is spent (shows how many remain: the due reviews, and the never-rated cards as "new cards", #866 K14) |
| `review-item` | the served item (a check's prompt, or a flashcard's front/back) |
| `review-new-card` | "New card" chip on a served flashcard never rated yet (`/review/next` item `new`; spec §13 A74's pool — a new card, not a review that is due; #866 K14) |
| `review-answer-input` | free-response answer textarea (a `free` check) |
| `review-option-{letter}` | one stored `mc_reason` option radio, suffixed with the option's own letter (stored order; correctness never marked, A22); the radio group is named by the question (spec §13 A135) |
| `review-reason-input` | the one-sentence reason textarea of an `mc_reason` check, labelled "In one sentence: why?" (the shared `learn/question/QuestionCard`, bare in the panel) |
| `review-confidence` | the optional "How sure?" radio group on a check, never a flashcard (spec §13 A127; shared `ConfidenceControl`); hidden once the answer is graded |
| `review-confidence-{guessing,fairly_sure,sure}` | one level; a chosen one rides `/review/answer` as `confidence` |
| `review-confidence-clear` | "Clear" — takes the choice back |
| `review-submit` | "Submit answer" ("Checking…" while it is sent) / "Try again" — sends a check answer |
| `review-flip` | "Show answer" on a flashcard |
| `review-rate-1` / `review-rate-2` / `review-rate-3` | a flashcard self-rating (forgot / hard / easy) |
| `review-hint` | the result line: verdict + corrective hint (with the answer when wrong), the grader-could-not-grade line (nothing recorded; Next moves on and the question comes back after the rest of today's review — #866 K16), or the A33 own-words prompt |
| `review-graded` | "Your answer is already recorded" — a resend met `409 already graded` (the answer counted) |
| `review-next` | "Next" — polls `/review/next` after a graded answer (also while paused, so review keeps moving, and after a grade the grader could not make — never after an A33 refusal; a check the queue moves past unanswered comes back with what was typed, #866 K16) |
| `review-report` | "Report this question" on a served check (answered or not; never on a flashcard), only while the `item_reports` flag is on (spec §13 A113, #695) — opens the reasons |
| `review-report-reasons` | the reasons group (`role="group"`): buttons only, no text box |
| `review-report-reason-{reason}` | one reason — `wrong_answer` / `unclear` / `not_from_my_course` — posts `/api/learn/loop/report` (`surface: review`, the item's id) and loads the next item |
| `review-report-cancel` | closes the reasons without reporting |
| `review-reported` | "Thanks — that question is reported…" above the next item |
| `review-skipped` | "That question is no longer available, so it was skipped." — a 404 on `/review/answer` or `/report` moved on to the next item |
| `review-new-day` | "A new review day began, so the queue reloaded. …" — an answer met `409 review session expired`: the review session is one per the student's LOCAL day (`tz_offset_min`), and what was typed comes back with that check: on screen when today's queue serves it first, else kept until it is served again (the text says which; #866 K17) |
| `review-not-reported` | a report met `409 review session expired` and today's queue does not serve the question again, so the report was not sent (said, never silently dropped; when the question is served again the report goes to today's session) (#866 K17) |
| `review-load-error` / `review-load-retry` | `/review/next` failed: why, and "Try again" |

### `retention`

The delayed retention check (spec §13 A112, A126) on Study. Owner:
`frontend/src/components/learn/RetentionCheck.tsx`, rendered by
`screens/Study.tsx` beside the review queue while the loop is on.

| testid | element |
| --- | --- |
| `retention-course` | the course select |
| `retention-course-fallback` | the note that a deep-linked course (`?retention-course=`) is not one of the student's, so the first course shows instead |
| `retention-open` | "Open eligible retention checks" — the only control that poses one |
| `retention-budget-paused` | the budget pause banner (#866 K13): `/posttest/start` or `/posttest/answer` answered 429 `ai budget reached` ("AI checks are paused until <time>. Nothing was recorded; try again then."); `role="status"`, `data-reset-at`, `data-session-capped` |
| `retention-empty` / `retention-finished` | no eligible check is open for the course / the opened set is done; W3.4 cross-links `retention-study-link` / `retention-tutor-link` (and `retention-finished-{study\|tutor}-link`) when Study / Tutor are visible |
| `retention-skipped` | "That question is no longer available, so it was skipped." — a 404 on an answer |
| `retention-item` | the question on screen |
| `retention-answer` / `retention-reason` | the free answer textarea ("Your answer") / an `mc_reason` question's reason ("In one sentence: why?") |
| `retention-option-{letter}` | one `mc_reason` option of a retention question: a radio of the group named by the question (`learn/OptionList`, as the loop's cards) |
| `retention-submit` / `retention-idk` | "Submit answer" / "I don't know" |
| `retention-result` / `retention-next` | the graded line / "Continue" |

### `loop`

Added with the learning loop's student UI (PKG-13; spec §9, §11.3). Owner:
`frontend/src/components/learn/LoopLearn.tsx`. `Learn()` (`screens/Learn.tsx`)
mounts it when `getLoopStatus` reports the loop active; the legacy `tutor`
screen only when it reports inactive (the kill switch, PKG-14b). The chat log
inside `loop-messages` is `ChatPanel`, whose own `tutor-*` ids
(`tutor-messages`, `tutor-input`, `tutor-send`, `tutor-stop`) stay.

| testid | element |
| --- | --- |
| `loop-status-error` | PKG-14b (spec §11.2): `Learn()`'s retry state — the status probe failed (5xx, network, timeout); "Couldn't reach the tutor. Try again." Never the legacy tree |
| `loop-status-retry` | its button — re-runs `GET /api/learn/loop/review/active` |
| `loop-phase` | root container; `data-phase` = probe / plan / teach / check / feedback / close (server-driven); `data-session-id` (empty until a session exists); `data-view` = session / home / course / all / goal (the Tutor shell's page, wireframes T1–T3; `goal` is the home's goal editor before a session starts) |
| `tutor-sidebar` | the Tutor's own sidebar (`learn/tutor/TutorSidebar.tsx`): New session, the session search, the courses and the recents; a drawer on a phone (`tutor-sidebar-show` opens it, `tutor-sidebar-hide` closes it) |
| `tutor-session-search` | the sidebar's session search (`type="search"`) |
| `tutor-course-{courseId}` | one course in the sidebar; a click opens its page (T2); `aria-current="true"` while that page shows |
| `loop-session-picker` | the sidebar's recents (`GET /api/learn/sessions/{user}` merged with `GET /api/learn/loop/sessions`, spec §11.3), one list per day group (Today / Yesterday / Previous 7 days / Older); no list while it lists nothing — it holds the "None yet" line (spec §13 A135) |
| `loop-session-{sessionId}` | one OPEN session of the course on screen; `aria-current="true"` on the one shown; a click resumes it |
| `tutor-recent-{sessionId}` | any other recent: an open session in another course (a click switches course and resumes it) or a wrapped-up one (opens read-only, T14) |
| `tutor-view-all` | "View all sessions" — the all-sessions page (T3) |
| `loop-new-session` | New session: opens the Tutor home (T1) and writes nothing; in the sidebar on wide screens, "+ New" in the TopBar on a phone |
| `tutor-home` | the Tutor home (T1): "What do you want to learn today?" — where `/learn` lands when the course has no open session (a `?topic=` link still starts one) |
| `loop-start-guided` | the home's "New session": wraps up (`/close`) the open session on screen first, so sessions do not pile up open (a 409 there starts nothing), then starts one |
| `tutor-home-continue` / `tutor-home-due` / `tutor-home-start-with` / `tutor-home-goal` | the home's suggestions: back to the open session; Study's due review; a session on the weakest concept (its goal, #866 K05); the goal editor (`data-view="goal"`), before anything starts — saving starts the session on that goal |
| `tutor-course-page` | a course page (T2); `data-course-id`: its sessions, progress and material; `tutor-course-start` (TopBar) goes to the home. Each skill meter in its progress (`Meter`, no testid: journeys select `[data-tier]` inside the page) carries `data-tier` = its concept's map tier (`unexplored` / `struggling` / `learning` / `mastered`, `nodeStyle.tierFor`, #866 K21) |
| `tutor-all-sessions` | every session (T3), with a search and an All / In progress / Wrapped up filter |
| `tutor-session-row-{sessionId}` | one session of every session's list: the button that opens it, then its Rename and Delete (#866 K31, as the legacy Learn screen's recent sessions) |
| `tutor-session-rename-{sessionId}` / `tutor-session-name-{sessionId}` | Rename turns the row's name into the field `tutor-session-name-{sessionId}` (Enter or leaving it saves, Escape keeps the name) |
| `tutor-session-delete-{sessionId}` | Delete, then "Confirm delete" within 3 s; the session leaves every list, and the screen lets go of it if it was on screen |
| `tutor-learn-progress` | inside the stepper's current Learn step only: " i of n", the approved plan's cursor (a turn or Check me that moves it reports it); absent on a one-concept plan and in every other phase. It replaced the TopBar's `tutor-phase-line`, removed in the Tutor redesign's subtract pass (the stepper already said the phase) |
| `tutor-phase-stepper` | the first row of the conversation column (`learn/tutor/PhaseStepper.tsx`): the ordered Check-in · Plan · Learn · Wrap-up list (`<ol aria-label="Session progress">`); each `li` has `data-state` = done / current / todo and the current one has `aria-current="step"` |
| `tutor-turn` | a `ChatPanel` tutor turn drawn on the page (`turnStyle="page"`, `PageTurn`: the tutor's mark and name over the text, no bubble); `data-visually-hidden` while unpainted |
| `tutor-session-map` | the session panel's knowledge map (`learn/tutor/SessionMap.tsx`): fixed mastery colours, no zoom buttons; it frames its nodes until the student zooms or pans it, and re-frames on a double-click or a new node set |
| `tutor-map-key` | the map's key under it: four mastery tier swatches plus the W3.2 “Practiced” outline row |
| `tutor-map-key-practiced` | legend row: solid outline = practiced this session (orthogonal to mastery fill) |
| `tutor-map-practiced-{nodeId}` | solid practiced outline on a concept in the session map (`KnowledgeGraph2D`) |
| `tutor-map-error` | in place of the session panel's map when the knowledge map failed to load: "Couldn't load …" with Try again (#866 Z63) |
| `tutor-panel-due-count` | the session panel's count of reviews due (`GET /review/summary`: flashcards plus checks, all courses); absent while `hide_study` hides Study |
| `tutor-drawer` / `tutor-drawer-scrim` | on a phone, the sidebar or session panel as a modal drawer (`learn/tutor/TutorDrawer.tsx`, `role="dialog"`, `aria-modal`) and its scrim (a click closes it) |
| `tutor-recents-error` / `tutor-course-sessions-error` / `tutor-course-materials-error` / `tutor-all-sessions-error` | a failed sessions or materials read: "Couldn't load …" with Try again — never an empty state |
| `tutor-course-sessions-count` | the course page's session count; after a failed read "Not loaded" (or "At least N" for the sessions that did load), never "0 sessions" |
| `tutor-course-concepts-error` | the course page's concept count when the map failed to load: "Couldn't load …" with Try again, never "0 concepts" (#866 Z63) |
| `tutor-crumb-course` | the TopBar's course breadcrumb (opens the course page) |
| `tutor-panel-hide` / `tutor-panel-toggle` | hide the session panel (its head) / show it again (the TopBar, only while it is hidden) |
| `tutor-key-idea` | the tutor turn's "Key idea:" paragraph, shown as the labelled key-idea block (`ChatPanel`'s `splitKeyIdea`) |
| `chat-footer` | `ChatPanel`'s footer: the check card or the actions, right under the latest turn |
| `loop-sessions-error` | `GET /sessions` (or a read-only resume) failed |
| `loop-sessions-retry` | retry — never falls through to a new session or probe |
| `loop-no-course` | the student has no enrolled course |
| `loop-no-course-link` | the link inside `loop-no-course` to the Dashboard, where courses are added (#866 Z61) |
| `loop-start-error` | a new session could not start (a 429 or an error on `/start-session`) — never an empty probe |
| `loop-start-retry` | retry the start |
| `loop-start-crisis` | `/start-session` answered with the crisis-support card (no session was opened); the card's `crisis-support-dismiss` starts a fresh session on the course (docs/safety/crisis-support.md) |
| `loop-topic-offer` | a `?topic=` deep link arrived while a session is open: the session resumed, the topic is offered (`loop-topic-start`; with the link's `?concept=` of the course on screen, a session on that concept) |
| `loop-topic-start` | "Learn <topic>" (wraps up the open session first, like `loop-new-session`; the offer says so) |
| `loop-readonly-transcript` | a `?resume=` session that is not an open loop session (a legacy one), shown read-only |
| `loop-readonly-new-session` | "New session" beside the read-only transcript |
| `loop-notices` | the notices container (`components/ui/StatusSlot`) — always on the page, `aria-live="polite"` and empty until a notice arrives, so each notice below is announced as it is added (spec §13 A135). It shows ONE notice at a time, most important first: the budget pause, the topic offer, practice unavailable, no check items, preparing, materials unavailable; `data-notice` names the one shown ("" when none), `data-has-notices` whether there is one |
| `loop-budget-paused` | the budget pause banner (A20/A26/A39); `role="status"`, `data-reset-at` (ISO or empty), `data-session-capped` (`true`: "paused for this session", no reset time); when the 429 or `budget` notice says `pause_novice`, it says checks on concepts the student is just starting are paused too, and a "Check me" that met that pause says so beside the button (#866 K35) |
| `loop-budget-study-link` | link to `/study?mode=cards` inside the banner |
| `loop-no-check-items` | "No check items for this course yet" (A23) |
| `loop-tree-link` | link to `/tree` (`?node=<id>` once a `learner_state` event names the concept): the session panel's "Open map", or "Map" in the TopBar on a phone; absent while `hide_tree` hides the Tree |
| `loop-rail` | the session panel, "Today's session" (wide screens only): the plan (the approved one from `/status` after a reload), optional `session-plan-deps` when kept `prereq_edges` are non-empty, a skill meter per concept, due review (`tutor-panel-review`) and the knowledge map; the tree link sits in the TopBar on narrow screens |
| `loop-verdict` | wireframe T9: the graded check's verdict over the feedback; `data-verdict` = correct / not_yet / idk; a not_yet names the next concept ("Next up: …") when the grade moved the plan on. On a correct verdict `data-credit` = `full` / `partial` / `none`, the weight the answer's evidence was journaled at (#866 K07; absent from an older server); a partial one names what reduced it (the response's `credit_reasons`: a hint, a same-session re-check, a low-confidence grade, a multi-concept item) |
| `loop-verdict-credit` / `loop-verdict-skill` / `loop-verdict-sure` | `verdict_v2` on (`learn/verdict/VerdictCard.tsx`): the card's title is "Correct", "Correct, half credit" (a hint), "Correct, part credit" or "Not quite"; then at most one credit line ("You used a hint, so this counts half toward {concept}. …"), the concept's skill change shown once ("{concept}: Getting started → Developing", "…, a little higher", or the first measurement "{concept}: Developing"), and after a confident miss "You were sure about this one, so take a moment with it." |
| `loop-close-new-session` | the wrap-up's "New session" (to the Tutor home) |
| `tutor-attach` | the composer's "+" next to Send: opens the Library to add material |
| `loop-learner-state` | a hidden state hook (no visible chip since the Tutor redesign's subtract pass): the current concept's belief; `data-node-id`, `data-p-known`, `data-band` (present, empty, before any event) |
| `loop-probe-greeting` | the session opener above the check-in (spec §13 A121: a template — a welcome and the check-in's intro, never teaching or a question) |
| `loop-probe-item` | the current probe card; `data-question-hash` |
| `loop-probe-input` | free/teachback probe answer textarea, labelled "Your answer" (the shared `learn/question/QuestionCard`) |
| `loop-probe-options` | the options' radio group (`role="radiogroup"`, named by the question; spec §13 A135): one tab stop, the arrow keys move and choose, Home / End choose the ends |
| `loop-probe-option-{letter}` | one served `mc_reason` option (stored order; never marked correct, A22); `role="radio"`, named "{letter}. {text}" |
| `loop-probe-reason` | the one-sentence reason input (`mc_reason`) |
| `loop-probe-confidence` | the optional "How sure?" radio group on the probe card (spec §13 A127; `role="radiogroup"`, labelled by its question): one tab stop, arrow keys move and choose; nothing chosen = nothing sent |
| `loop-probe-confidence-{guessing,fairly_sure,sure}` | one level (`role="radio"`, `aria-checked`); a chosen one rides `/probe/answer` as `confidence` (never with an idk) |
| `loop-probe-confidence-clear` | "Clear" — takes the choice back (shown only while one is chosen) |
| `loop-probe-submit` | submit the probe answer (`/probe/answer`) |
| `loop-probe-idk` | "I don't know" (submits `idk: true`, no answer text) |
| `loop-probe-reference` | the answer shown after a wrong answer or idk (spec §3.3) |
| `loop-probe-retry` | the next probe item failed to load — retry (`/probe/next`, same session) |
| `loop-probe-next` | "Next" under the reference — the next probe item, or the plan after the probe's last answer |
| `loop-plan-concept-{nodeId}` | one planned concept: its name, its one kind badge `loop-plan-kind-{nodeId}` (Due for review / New / Keep practicing / Related practice) and, in a goal session only, `loop-plan-reason-{nodeId}` (Your selected goal / Prerequisite for your goal), which /status's approved plan carries too |
| `loop-plan-kind-{nodeId}` | that concept's kind badge (`learn/planLabels.ts::planKind`, from GET /plan `kind`: review / new / started / sibling); the session panel shows the same label under the concept's name |
| `loop-plan-reason-{nodeId}` | why a goal session plans it (`planGoalReason`: `goal` / `prerequisite`); absent outside a goal session |
| `loop-plan-retry` | the plan failed to load — retry (`GET /plan`) |
| `loop-plan-deps` | W3.1: PlanPanel compact “How these connect” section (named by its heading) under the numbered plan; present only when at least one GET /plan `prereq_edges` pair touches a planned concept. Structure only — prerequisite order, never mastery |
| `loop-plan-dep-{prereqId}-{dependentId}` | one prerequisite → dependent line in `loop-plan-deps` (concept names from the plan / names map), once per pair, in plan order (`PlanDeps.orderedPlanEdges`; an edge up to a goal target off the plan sorts last) |
| `session-plan-deps` | W3.1b: SessionPanel twin of `loop-plan-deps` (same `PlanDeps` markup, `session-plan` prefix); under the rail’s Plan list when LoopLearn’s kept `prereq_edges` is non-empty; omitted when empty or while phase is `plan` (rail plan is hidden) |
| `session-plan-dep-{prereqId}-{dependentId}` | one prerequisite → dependent line in `session-plan-deps` (same name resolution as PlanPanel) |
| `loop-plan-approve` | approve the plan (`/plan/approve`, the proposed ids in order) |
| `loop-plan-v2` / `loop-plan-intro` | `plan_v2` on (`learn/plan/PlanV2.tsx`): the rebuilt check-in result and plan, and the tutor's one line built from it ("Thanks. You have a head start on Stacks. You're just getting started on Hash tables. Collision resolution is new to you. Here's where you're starting and what I suggest for today."; "Building your plan…" until GET /plan lands), which takes focus. `loop-plan-starting` ("Where you're starting") holds `loop-plan-start-{nodeId}` per concept the check-in covered, `data-level` the ladder band (`not_started` / `novice` / `develop` / `profic`) from GET /plan's `starting`, never the prior. The plan rows keep `loop-plan-concept-{nodeId}` and `loop-plan-kind-{nodeId}` ("New, after Hash tables" when a planned prerequisite comes first; no `loop-plan-reason-*`, no `loop-plan-deps`). `loop-set-goal` moves into the plan beside `loop-plan-approve` as "Change goal" / "Set goal" (the header's copy steps aside in the plan phase) |
| `tutor-new-session-v2` | `new_session_v2` on (`learn/tutor/NewSessionV2.tsx`), inside `tutor-home`: "What are we working on?" (takes focus), one radio card `tutor-new-intent-{prepare,continue,concept,course,goal,ask,review}` per kind of session (`prepare` with `milestones`, `ask`, "Just ask a question", with `just_ask`: an ungraded chat with no `loop-check-me`) (`data-picked`), the start button `loop-start-guided` with `data-intent` the pick (the whole-course session first, as before; an `<a>` to Study for review), and `tutor-new-wraps-up` ("This wraps up your open session, …") only for a pick that starts a new session |
| `tutor-panel-v2` / `tutor-panel-concept-{nodeId}` / `tutor-side-review` | `session_v2` on (`learn/tutor/SessionPanelV2.tsx`, inside `loop-rail`): the panel's one list, a row per planned concept with `data-state` (`now`, which also carries `aria-current="step"`; `done` for the rows before it; `next`), `data-tier` and a `role="meter"` named "{concept} skill" whose `aria-valuetext` is its level; `loop-tree-link` at the foot. No `tutor-panel-due-count`, `tutor-map-key` or `session-plan-deps`. `tutor-side-review` is the Tutor sidebar's Review (to Study), with `tutor-side-review-count` when reviews are due |
| `tutor-save-reply` / `tutor-panel-tab-{plan,saved}` / `tutor-saved-list` / `tutor-saved-{id}` / `tutor-saved-empty` | `saved_items` on (`learn/tutor/saved.tsx`): "Save" (then "Saved", disabled) under each settled tutor reply; with `session_v2`, the session panel's two tabs (Plan, "Saved (n)") and the Saved list (each item a `<details>` with Remove), or its empty line; with `milestones`, `tutor-milestone-saved-{id}` on the milestone page |
| `tutor-course-setup` / `tutor-setup` (`data-step`) / `tutor-setup-steps` / `tutor-setup-back` / `tutor-setup-file` / `tutor-setup-choose` / `tutor-setup-skip` / `tutor-setup-status` / `tutor-setup-error` / `tutor-setup-row-{id}` / `tutor-setup-name-{id}` / `tutor-setup-date-{id}` / `tutor-setup-remove-{id}` / `tutor-setup-add-date` / `tutor-setup-concept-{nodeId}` / `tutor-setup-confirm` / `tutor-setup-done` / `tutor-setup-start` | `course_setup` on, with `course_page_v2` (`learn/tutor/CourseSetup.tsx`): Coming up's "Set up from syllabus", then the setup (`data-step` = `syllabus` / `review` / `done`): the steps, the back link, the hidden file input behind "Choose your syllabus", Skip, the reading status and an error; on Review each date row (a new row's name input), its date and Remove, Add a date, each concept's chip (its checkbox inside), Confirm; then Done and Start learning |
| `tutor-course-v2` | `course_page_v2` on (`learn/tutor/CourseV2.tsx`, inside `tutor-course-page`): `tutor-course-ready-{nodeId}` per ready concept (`data-tier`, a `role="meter"`, and `tutor-course-learn-{nodeId}`, which starts a session on it), `tutor-course-session-{id}` per recent session, `tutor-course-due-{assignmentId}` per upcoming assignment ("Dec 2, in 6 days"), `tutor-course-retention` / `tutor-course-review` for the one note on top, `tutor-course-library` (the course's study guides `tutor-course-guide-{guideId}` and `tutor-course-flashcards` with its card count; absent while Study is hidden or the course has neither), and `tutor-course-{concepts,sessions,materials,upcoming}-error` when a read failed (with a retry) |
| `tutor-milestone` / `tutor-milestone-{id}` | `milestones` on (`learn/tutor/MilestonePage.tsx`, `milestones.ts`): a milestone's page in the course view (`data-milestone-id`; `tutor-milestone-back`, `tutor-milestone-prepare`, `tutor-milestone-levels`, `tutor-milestone-concept-{nodeId}` with `data-level`, `tutor-milestone-guide-{guideId}`, `tutor-milestone-unlinked` when nothing is linked); `tutor-milestone-{assignmentId}` is a sidebar row under its course (title and countdown). With `course_page_v2`, `tutor-course-due-{id}` holds a button that opens it and `tutor-course-due-ready-{id}` ("3 of 8 ready"); with `new_session_v2`, `tutor-new-intent-prepare` |
| `review-scope` / `review-scope-{courseId\|all}` / `review-progress` / `retention-title` | `review_v2` on (`learn/review/ReviewHead.tsx`, inside `review-due-panel`, which is headed "Review"): the course chips (a radiogroup named "Course", "All courses" first; shown with more than one course), the item's place ("3 of 9") while an item is on screen, and no `review-budget`. `retention-title` is the retention check's heading: "Retention check ready for {course}" when one is due for the course it shows, else "Retention check" |
| `study-reviews` / `study-rail-review` / `study-rail-retention` | `review_v2` on (`learn/review/RailReviews.tsx`, in the Study hub's rail under Quick Reviews): the two rows that open the review queue (`study-rail-review-count`, "7 due", when reviews are due) and the retention check (`study-rail-retention-ready` when one is due) in the hub's modal (a `role="dialog"` named "Review" / "Retention check"); with the flag off `study-reviews` is the pair of cards under the hub's header |
| `loop-messages` | the teach/check/feedback chat container (wraps `ChatPanel`) |
| `loop-teach-start` | "Start with <first plan concept>" — sends that as the first chat turn (shown until the student has chatted) |
| `loop-check-me` | "Check me": posts `/check/next` when no item is current (A27) |
| `loop-check-prompt` | the current check pose (`check.prompt`, A17/A27); `data-question-hash`, `data-format` |
| `loop-materials-grounded` | W4.3: calm "Grounded in your materials" status under a teach/opener assistant turn when the server sent `materials_grounded: true` (passages in the prompt); `title` / `aria-label` explain course-material grounding (never a cite list) |
| `loop-figure-withheld` | W4.1a: honest empty figure slot when pose carries `figure.status === "withheld"` (visual surface, no drawable asset yet); never invents SVG client-side |
| `loop-attempt-input` | free/teachback attempt textarea |
| `loop-attempt-options` | the attempt box's options radio group, as `loop-probe-options` |
| `loop-attempt-option-{letter}` | one served `mc_reason` option in the attempt box |
| `loop-attempt-reason` | the one-sentence reason input in the attempt box (`mc_reason`) |
| `loop-check-confidence` | the optional "How sure?" radio group on the check card (spec §13 A127), as `loop-probe-confidence`; it never holds up `loop-attempt-submit` |
| `loop-check-confidence-{guessing,fairly_sure,sure}` | one level; a chosen one rides `/check/answer/stream` as `confidence` (never with an idk) |
| `loop-check-confidence-clear` | "Clear" — takes the choice back |
| `loop-attempt-submit` | submit the attempt to `/check/answer/stream` (never a chat turn, A16) |
| `loop-attempt-idk` | "I don't know" in the attempt box (`idk: true`) |
| `loop-hint-button` | request a hint: records the draft as an attempt (`/step/attempt`), moves the rung (`/hint`), then fetches the hint turn (`/action`) |
| `loop-hint-denied` | denial line; `data-reason` = `no_genuine_attempt` / `too_soon` (a written attempt time alone kept from counting yet: /step/attempt's `wait_s`, #866 K32) / `dwell` / `ceiling` / `h6_gate` (never lifts on this item) / `h6_attempt` (an H6 gate another genuine try lifts: /hint's `lifts: "attempt"`) / `no_active_item` |
| `loop-hint-reply` | the hint turn's text when allowed |
| `loop-hint-ladder` | `hint_ladder` on (`learn/question/HintLadder.tsx`): the hints taken on the question, stacked, each `li` with `data-rung`; "Hint 1.", "Hint 2.", "Worked steps." (H4+). The latest step is `loop-hint-reply`, the earlier ones `loop-hint-step-{i}`. The button names the next step ("Hint 2", "Show worked steps") or, locked for time alone, counts down ("Hint in 0:30", `aria-disabled`) |
| `loop-hint-cost` | `hint_ladder` on: what the next step costs, before it is taken: "Hints: half credit", "Worked steps: no credit", and before the worked steps "Showing steps means this question won't raise your skill level." |
| `loop-check-report` | "Report this question" on the check card, only while the `item_reports` flag is on (spec §13 A113, #695) — opens the reasons |
| `loop-check-report-reasons` | the reasons group (`role="group"`): buttons only, no text box |
| `loop-check-report-reason-{reason}` | one reason — `wrong_answer` / `unclear` / `not_from_my_course` — posts `/api/learn/loop/report` (`surface: loop`, the pose's `question_hash`); the card goes and "Check me" brings another |
| `loop-check-report-cancel` | closes the reasons without reporting |
| `loop-check-reported` | the status line after a report ("…won't be shown to you again. Use Check me for another."); cleared by the next check |
| `loop-prequestion` | spec §13 A138 (`PrequestionCard.tsx`, the `segment_prequestion` flag): the ungraded guess that opens a teaching segment — a `QuestionCard` with `data-graded="false"` whose meta line (its heading) is "Not graded"; a region named by its heading, in place of the Continue / Check me row; `data-question-hash`, `data-format` (`mc_reason` / `free`), `data-difficulty`, `data-answered` (`true`: the guess is saved and its explanation is owed — a resume) |
| `loop-prequestion-prompt` | the guess's question (names the options' radio group, describes the guess box) |
| `loop-prequestion-options` / `loop-prequestion-option-{letter}` | the multiple-choice guess: a radio group named by the question (spec §13 A135; never marked correct, A22) and one option, "{letter}. {text}" |
| `loop-prequestion-reason` | the optional one-line "Why?" beside a multiple-choice guess |
| `loop-prequestion-input` | the typed guess (a free item) |
| `loop-prequestion-submit` | "Save guess": posts `/prequestion/answer/stream` — the guess, then in the same stream the explanation turn (the answer first, from code); nothing is graded |
| `loop-prequestion-no-idea` | "No idea": the same stream with `no_idea: true` and no guess — no penalty |
| `loop-prequestion-explain` | "Show the explanation" in the `data-answered` state: the same stream again (the saved guess stands) |
| `loop-self-explain` | spec §13 A139 (`SelfExplainCard.tsx`, the `self_explanation_prompts` flag): the "why does this follow?" prompt — inside the check card under a worked-example or solution hint, or in place of the Continue / Check me row after feedback; `data-juncture` (`worked_example` / `released_solution` / `first_correct`), `data-prompt-id` |
| `loop-self-explain-prompt` | the prompt (the turn's own last line; it describes the reply box) |
| `loop-self-explain-input` | the reply box (after feedback, lost focus moves here) |
| `loop-self-explain-send` | "Send": posts `/self-explain` with the reply — stored for diagnosis only, never graded |
| `loop-self-explain-skip` | "Skip": posts `/self-explain` with `skip: true` |
| `loop-self-explain-saved` | "Saved — thanks." in a polite live region that is always on the page (cleared by the next turn) |
| `loop-continue` | "Continue" after feedback — sends the next chat turn; disabled while `loop-feedback-dwell` is showing (W2.5 hypercorrection). With `verdict_v2` on it names the plan's next concept ("Next: {concept}") and counts the hold down on itself ("Continue in 0:06"); `loop-feedback-dwell` is then not shown (the verdict card says why) |
| `loop-feedback-dwell` | W2.5 status line while Continue / probe Next / review Next waits after a high-confidence wrong (`feedback_dwell_ms` from the grade) |
| `loop-rating` | PKG-14: the perceived-difficulty prompt, shown when a graded check's `done` carries `ask_rating` (every `ZPD_RATING_EVERY_N_CHECKS` checks); hidden after one click |
| `loop-rating-{too_easy,appropriate,too_hard}` | its three buttons — `POST /api/learn/loop/rating` |
| `loop-close-button` | end the session (`/close`; teach/check/feedback only) |
| `loop-close-summary` | the close summary text |
| `loop-close-concept-{nodeId}` | one checked concept on the wrap-up (spec §13 A117): `data-baseline` = `pre_session` / `check_in` / `teaching` (where its change starts; a close stored before A117 reads `pre_session`), `data-direction` = `up` / `down` / `same` — a first measurement with no move after it is `same` with a "first measured" label, never an arrow |
| `loop-close-if-then` | the stored if-then plan (rendered only when non-empty) |
| `loop-close-rating` | the wrap-up's "How was that session?" card (paced: once per session, `lib/feedbackPacing.ts`); the 1–4 scale's buttons are `loop-close-rating-{1..4}` |
| `loop-close-rating-details` | the follow-ups a rating reveals on the same card (U9): `loop-close-rating-helpful-{i}` / `loop-close-rating-friction-{i}` chips (`aria-pressed`), `loop-close-rating-comment` |
| `loop-close-rating-send` | sends the rating, chips and note as ONE session feedback row |
| `loop-close-rating-sent` | the thanks line once the feedback is sent |
| `loop-close-done` | the closed state (the wrap-up's next-step links); also a session found closed elsewhere (a 409 `this session is closed`) whose stored close could not be read |
| `loop-wrapup-v2` / `loop-close-headline` | `wrapup_v2` on (`learn/wrapup/WrapUpV2.tsx`): the rebuilt wrap-up and its headline, built from what moved ("Hash tables moved up to Developing", "2 concepts measured for the first time", "Nothing measured yet"), which takes focus. Its rows are `loop-close-concept-{id}` in the ladder's words, with `data-reached="false"` for the plan's concepts the session did not reach ("Not reached today"); `loop-close-done` holds ONE primary step (the Review link when reviews are due, else `loop-close-new-session`); the other hand-offs sit under "More practice"; no retention link |
| `loop-close-study-link` | W3.4 "Review" inside `loop-close-done` (`/study?course=` when known); omitted while `hide_study` |
| `loop-close-practice-link` | W3.3c "Practice what's due" → Quiz `scope=due` + learner_next due[] queue (or course+`start=1`); omitted while `hide_quiz` or `hide_study` |
| `loop-close-quiz-link` | W3.4 "Quiz this concept" on a wrap-up concept that went down (else the first); omitted while `hide_quiz` or with no concept id |
| `loop-close-tree-link` | W3.4 "See on your map" (`/tree?course=`); omitted while `hide_tree` |
| `loop-practice-study-link` / `loop-practice-quiz-link` | practice-unavailable notice → Review / Quiz this concept |
| `due-reviews-flashcards` | Study Hub Quick / Due Reviews primary link, "Review" (the concepts' flashcards), inside the list the row opens: the row is a disclosure (`aria-expanded`; a click or Enter opens it, Escape or a click outside closes it), never a hover pop-up |
| `due-reviews-quiz` | Study Hub Due Reviews secondary link; label "Practice what's due" (W3.3b); omitted while `hide_quiz` / flags off |
| `focus-learn` | Study Hub Focus "Learn"; omitted while `hide_tutor` |

`loop-hint-offer` was removed in the PKG-13 fix round: PKG-07 sends `hint_offer`
on the FEEDBACK turn, after the item closed, so the affordance (inside the check
card) could never render, and a hint then has no item (`/hint` → `no_active_item`).
Where a novice offer should live is PKG-07's open question (HANDOFF-13).

### `chat` / `artifact`

Added with the chat-first Tutor (`tutor_chat`). Owner: `frontend/src/components/learn/chat/`.
Each fixed id below; `{…}` ids are suffixed with the item's own id.

| testid | element |
| --- | --- |
| `chat-home` | New session's column (`ChatHome.tsx`) |
| `chat-home-box` / `-input` / `-send` | its message box, the textarea, and send (what is typed starts a session on that topic) |
| `chat-suggestions`, `chat-suggest-{intent}` | the starts under the box (`intentsFor`'s ids: prepare, continue, concept, course, goal, ask, review) |
| `chat-course` | the course page's sections under the box (`ChatCourse.tsx`; `data-course-id`) |
| `chat-course-sessions-all`, `chat-course-session-{sessionId}` | All sessions, and one session row |
| `chat-course-artifacts-all`, `chat-course-artifact-tiles` | All artifacts (the pane full screen), and the first tiles |
| `chat-course-ready-{nodeId}` | a ready concept's tile (starts a session on it) |
| `chat-course-due-{assignmentId}`, `chat-course-material-{documentId}` | a Coming up row; a material (opens it as an artifact) |
| `chat-course-{sessions,concepts,upcoming,materials}-error` | a failed read, with its retry |
| `artifact-pane` | the pane; `data-wide` = true when full screen |
| `artifact-pane-back` / `-wide` / `-close` | All artifacts, full screen on/off, close (in a session the close is `tutor-panel-hide`) |
| `artifact-list`, `artifact-row-{artifactId}` | the tiles, and one (`plan`, `summary`, `map`, `practice`, `mistakes`, `cards:{topic}`, `note:{id}`, `guide:{id}`, `saved:{id}`, `made:{id}`, `material:{id}`) |
| `artifact-make` (`MakeSomething.tsx`), `artifact-make-{cards,example,trace,diagram,sheet}` / `-go`, `artifact-make-cancel`, `artifact-make-topic`, `artifact-make-topic-{topic}` | Make something: pick a kind, make it, cancel, the topic field and a suggested topic |
| `artifact-pane-delete` | delete a made lesson artifact or a saved reply (asks once, then deletes) |
| `artifact-{plan,summary,map,material,notes,guide,practice,mistakes,saved,example,trace,diagram,sheet,flashcards}` | each viewer's root |
| `artifact-plan-{nodeId}` | a plan concept (`aria-current="step"` on the one being taught) |
| `artifact-card`, `artifact-card-{n}`, `artifact-rate-{forgot,hard,easy}` | the flip card, a card's segment, and the ratings (sent to Flashcards) |
| `artifact-material-start`, `artifact-example-next` / `-restart`, `artifact-trace-step` / `-back` / `-restart`, `artifact-diagram-step` / `-restart` | the viewers' own controls |

### `landing-graph`

Added with the #344 landing-page knowledge-graph demo. Ships the static,
fully laid-out render (chips to switch course, nodes/edges for the selected
graph), the helical assembly animation, and hover interaction (detail-panel
swap + copy fade on first engagement); click-to-expand is a later task in the
same spec and will reuse these same testids.

Step 3 wrapped the whole thing in the same `landing-surface` chrome the bands
and bento use — a titled bar over a `--bg-mesh` canvas, an inspector rail and a
mastery legend — so the ids below split into the section's own controls and the
screen's panes.

| testid | element |
| --- | --- |
| `landing-graph` | demo section root (`aria-label` names the selected course) |
| `landing-graph-chip-{courseId}` | one course-picker chip, per `COURSE_GRAPHS` entry — `aria-pressed` marks the active course |
| `landing-graph-copy` | the section's instructional copy block (eyebrow label + heading) — `data-engaged` flips `"true"` on the visitor's first node hover and stays that way across course switches |
| `landing-graph-eyebrow` | the "Your knowledge, mapped" eyebrow label — deliberately *not* faded on engagement (WCAG AA at 0.7rem) |
| `landing-graph-headline` | the "Pick a course. Watch it grow." heading — carries the engagement fade (`ENGAGED_HEADLINE_OPACITY`) |
| `landing-graph-surface` | the product-chrome frame the whole screen sits in (`landing-surface`) |
| `landing-graph-meta` | the chrome bar's right-hand status — `{code} · {conceptCount} concepts · {n}% mastery`, all read off the selected `CourseGraph` |
| `landing-graph-svg` | the `<svg>` itself — its `viewBox` is the desktop or the phone `GraphView` (`graph/layout.ts`), swapped at the mobile breakpoint |
| `landing-graph-node-{nodeId}` | one SVG node group (`<g>`) in the selected course's graph. Its **first `<circle>` is the tier-painted disc at the full node radius** — the phone legibility gate measures that element, so nothing may be drawn in front of it |
| `landing-graph-detail` | the inspector rail's frame. Never empty: with nothing hovered it shows the course (the root node) |
| `landing-graph-detail-name` | the inspected node's name |
| `landing-graph-detail-tier` | its mastery tier as a labelled chip (`Course` for the root, which is an anchor rather than a status) |
| `landing-graph-detail-mastery` | its mastery as a percentage |
| `landing-graph-blurb` | the reserved-height paragraph in the panel that shows the inspected node's one-sentence blurb |
| `landing-graph-legend` | the mastery legend pinned to the foot of the rail |
| `landing-graph-legend-{tier}` | one legend row — `mastered`, `learning`, `struggling` or `unexplored`, each with the tier's own count of drawn concepts |

### `landing-band` / `landing-bento` / `landing-surface`

Added with the #344 step-2 build (feature bands + surface bento). These
surfaces are **static recreations** of shipped product screens — there is
deliberately not a single `<button>`, `<input>` or `<textarea>` among them
(the spec's "no per-tile buttons"), so the lint block below is satisfied
vacuously and stays as a guard on anything added later.

| testid | element |
| --- | --- |
| `landing-band-{bandId}` | one feature band's `<section>` — `bandId` is `upload`, `quiz` or `review` (a stable content id, per the repeated-items rule). Carries `data-surface-side="left"\|"right"`, the resolved alternation |
| `landing-band-{bandId}-eyebrow` | that band's mono micro-label |
| `landing-bento` | the four-tile grid's `<section>` root |
| `landing-bento-eyebrow` | the bento's mono micro-label |
| `landing-surface-upload` | Document Library ingest queue (band 1) |
| `landing-surface-quiz` | an Adaptive Quizzes question mid-answer (band 2) |
| `landing-surface-review` | the Study screen's spaced review + rating trio (band 3) |
| `landing-surface-tutor` | a Tutor exchange (bento) |
| `landing-surface-notes` | a Notetaker note with its linked concepts (bento) |
| `landing-surface-rooms` | a Study Rooms conversation (bento) |
| `landing-surface-gradebook` | a Gradebook course header + assignment rows (bento) |

The `landing-surface-*` ids suffix the *surface* rather than a render index
because each one mounts exactly once and the surface name is the stable
domain id here.

### `settings`

Added with the PostHog frontend integration (the `analytics.spec.ts`
journey reaches `/settings` by clicking the side nav's "Settings" link — a
role locator, since `SideNav.tsx` is not a testid surface — checks the
opt-out shows the account's saved setting, and asserts the E2E build sends
no analytics).

| testid | element |
| --- | --- |
| `settings-tab-${tab}` | a row of the section list on the left (`components/settings/SettingsNav.tsx`) — `tab` is the fixed key: `profile` / `cosmetics` / `preferences` / `notifications` / `data` (in-page buttons on `/settings`, links to `/settings?tab=…` on `/settings/connections`), plus `connections`, the link to `/settings/connections` |
| `settings-sign-out` | "Sign out" at the foot of the section list (hidden on a phone, where the Profile section shows its own) |
| `settings-save-status` | the one status line in the top bar: "Changes save automatically", or "Saving…" while any field's save is in flight |
| `settings-layout` / `settings-font-size` / `settings-visibility` | a Preferences row's pick-one pill (`ui/Toggle`); each option is `${testid}-${value}` (`settings-font-size-large`, `settings-visibility-private`) |
| `settings-quiz-prefs` | Preferences → Quiz block (Length / Difficulty / Answers / Format ↔ `lib/quiz/prefs.ts`; absent under `hide_quiz`) |
| `settings-quiz-length` / `settings-quiz-difficulty` / `settings-quiz-answers` / `settings-quiz-format` | CustomSelect triggers for those rows (`-option-<value>` on each open option) |
| `cosmetics-yours` / `cosmetics-locked` | the Cosmetics section's two lists: what the student owns (each with Equip / Unequip), then what is still to unlock (no buttons; each says how to unlock it) |
| `settings-delete-open` | the Data section's "Delete my account…" — opens the confirmation dialog |
| `settings-delete-dialog` / `settings-delete-input` / `settings-delete-confirm` | the dialog's form, its "Type DELETE to confirm" field, and "Delete account" (a wrong word shows an inline message and deletes nothing) |
| `settings-analytics` | the Data tab's "Product analytics" card root (its description lists everything PostHog receives: pageviews, product events, AI-generation records, server error reports — all keyed to the Sapling account ID) |
| `settings-analytics-toggle` | its switch (the shared `Toggle`: `role="switch"` + `aria-checked`) — shows and PATCHes the account's `analytics_opt_out`, which governs both the browser's pageviews and the backend's PostHog mirror (opt-out stops capture first, opt-in saves first). Usable whenever the account answer has loaded — also in a build that sends no pageviews (no key, local mode, the E2E/test build), with the `product_analytics` flag off, and under Do Not Track / GPC. **Disabled** only until that answer has loaded (or after a failed read) and while a save is in flight |
| `settings-analytics-note` | the status line under it ("Loading your saved setting…" / "We couldn't load your saved setting…" / "No choice is saved to your account yet…" / "On — saved to your account…" (+ DNT/GPC or "Page views couldn't start in this browser…" variants) / "Off — saved to your account…" / "Off in this browser for this visit only…") |
| `settings-analytics-reload` | "Try again" inside the note, shown only after the account read failed — re-reads the settings (`lib/accountSettings.ts`) |
| `settings-analytics-retry` | "Retry saving" inside the note, shown only after an opt-out whose account save failed (off in this browser for this visit only) — re-sends `analytics_opt_out: true` |
| `settings-toggle-${key}` | a Notifications-tab switch (the same `Toggle`) — `key` is the `user_settings` field it PATCHes: `notification_email` / `notification_push` / `notification_in_app` / `activity_status_visible` |

### `adminfb`

Added with the #520 admin feedback tab. Reads the two decrypting admin
endpoints (`GET /api/admin/feedback`, `GET /api/admin/issue-reports`) and
renders them read-only — there are no interactive elements (no
button/input/textarea), just the two list cards and their rows.

| testid | element |
| --- | --- |
| `adminfb-feedback-card` | feedback list card root |
| `adminfb-feedback-row` | one feedback entry (repeated, no suffix — read-only list, no per-row action to select) |
| `adminfb-issues-card` | issue-report list card root |
| `adminfb-issue-row` | one issue report (repeated, no suffix) |

### `crisis-support`

The crisis-support card (docs/safety/crisis-support.md). Owner:
`frontend/src/components/safety/CrisisSupportCard.tsx`. Inline it renders in
a conversation (`tutor-messages`, the quiz's Ask panel, the notes chat); its
dialog form is `role="dialog"`, labelled by the card's title, over a surface
with no conversation (the tutor's start, a note action, a flashcard
generator, the study guide's "ask the tutor"). All its text comes from the
backend payload, so a journey asserts the payload's strings, never literals
written in the spec.

| testid | element |
| --- | --- |
| `crisis-support-card` | the card's root (`<section>`, labelled by its title) |
| `crisis-support-resource-{id}` | one resource; `id` is the payload's (`lifeline_988`, `crisis_text_line`, `campus_counseling`, `emergency`, `international`) |
| `crisis-support-action` | one tappable way to reach a resource (`tel:`, `sms:` or `https:` link; repeated) |
| `crisis-support-dismiss` | "Back to studying": closes the dialog (or, on the loop's start, starts a fresh session) |

## Enforcement

`frontend/eslint.config.mjs` has a per-file `no-restricted-syntax` block scoped
to the owning files listed above. It errors on any `<button>`, `<input>` or
`<textarea>` in those files that has no `data-testid` attribute:

```js
{
  files: [ /* the surface files */ ],
  rules: {
    "no-restricted-syntax": ["error", {
      selector:
        'JSXOpeningElement[name.name=/^(button|input|textarea)$/]' +
        ':not(:has(JSXAttribute[name.name="data-testid"]))',
      message: "E2E surface (#382): …",
    }],
  },
}
```

It is intentionally narrow:

- **Only the listed owning files.** A repo-wide version would be pure noise; the
  rest of the app has no browser coverage to protect.
- **Only intrinsic interactive elements.** Custom components (`<CustomSelect>`,
  `<Button>`) are not matched — a testid on a component is a prop the component
  has to forward, which is a code change, not an attribute. Tag the element
  inside the component instead.
- **Container roots are not enforced**, only added by convention. A selector for
  "the root `<div>` of this component" is not expressible without false
  positives.

There is no lint coverage on `signin-trigger` and `landing-get-started` in
`src/components/landing-v5/Navbar.tsx` — the landing has dozens of buttons that
are not part of any browser test, so those files stay out of the `files` list.
The triggers are documented here instead.

There is likewise no lint coverage on `adminfb-*` in `Admin.tsx`. `FeedbackTab`
(the tab that owns them) has zero `<button>`/`<input>`/`<textarea>` elements,
so nothing there needs the rule — but `Admin.tsx` as a whole stays out of the
`files` list deliberately: enrolling it would flag 51 pre-existing untagged
elements across the file's other tabs (Users, Roles, Achievements, Cosmetics,
Allowlist, Audit), none of which have browser coverage today. Revisit when an
admin journey lands.

`screens/Dashboard.tsx` joined the `files` list with the `dashboard` surface
(#386) carrying 25 pre-existing untagged intrinsic elements; those are
baselined in `eslint-suppressions.json` (the repo's legacy-debt mechanism —
see the header of `eslint.config.mjs`), so only **new** interactive elements
in the file must carry a testid. Tag baselined elements as they get browser
coverage and regenerate with `npm run lint:baseline`.

`src/components/screens/Learn.tsx` (the session-resume rows, #392) is in the
`files` list with the same treatment: its 21 pre-existing untagged elements are
baselined, so only NEW interactive elements there must carry a testid.

`screens/Tree.tsx` (#330) gets the same treatment: its 8 pre-existing
untagged elements — the search input, the five detail-panel actions
(close / learn / quiz / delete / resume), and the two fullscreen toggles —
are baselined in `eslint-suppressions.json`; only NEW interactive elements
there must carry a testid (the `graph-add-concept*` trio entered tagged).
Note the `graph-zoom-*` controls live in `KnowledgeGraph2D.tsx`, not here.

The `gradebook` surface files (#139/#468) get the same treatment:
`screens/Gradebook/Course.tsx`, `Landing.tsx`, `Gradebook/AssignmentList.tsx`
and `Gradebook/AssignmentModal.tsx` carry pre-existing untagged
buttons/inputs that are baselined in `eslint-suppressions.json`; only NEW
interactive elements there must carry a testid.

`ProfileView.tsx` (`profile` surface) and `screens/Achievements.tsx` +
`screens/achievements/HeroCard.tsx`/`LeaderboardTab.tsx`/`ActivityTab.tsx`
(`achievements` surface, Task 17) joined the `files` list with no baselined
backlog: `ProfileView.tsx`'s buttons already carried testids from Task 16,
and `Achievements.tsx`'s one pre-existing untagged button (showcase
"remove") was tagged (`achievements-showcase-remove-{achievementId}`)
rather than baselined.

`screens/Settings.tsx` (`settings` surface) joined the `files` list with
the same treatment. Its pre-existing untagged buttons and inputs (profile
form, avatar picker, accent swatches, export/delete, cosmetics manager) are
baselined in `frontend/eslint-suppressions.json`, so only NEW interactive
elements there must carry a testid. The tab rail and the shared `Toggle`
switch (analytics opt-out and the Notifications toggles) entered tagged.

The Study hub and Flashcards (#870) are only partly in the `files` list:
`study/RoadmapTile.tsx` and `BackLink.tsx`, whose one `<button>` each a
journey clicks by testid and already carried it. Their other files hold
dozens of untagged buttons and inputs (the deck grid, the set builder, the review's
rating row, the dates editor) that journeys reach by role and name, as the
inventory notes say; enrolling those files means tagging each control, which
is for whoever first needs one by id.

The study-guide files (`guide`, `guides` and `guide-new` surfaces) joined the
`files` list with no baselined backlog: every file under
`components/studyGuide/` that renders a `<button>`, `<input>` or `<textarea>`
is listed, and each of those elements entered tagged. A new file there that
renders one must be added to the list.

### Adding a surface

1. Pick a prefix, add the row to the table above and the testids to the
   inventory.
2. Add the owning file to the `files` array in the lint block.
3. Run `npm run lint` from `frontend/` — it will list every interactive element
   in the new file that still needs a testid.
