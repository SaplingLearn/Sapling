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
| Upload modal | `upload-modal` | `frontend/src/components/DocumentUploadModal.tsx` (+ the rights notice `src/components/upload/UploadRightsNotice.tsx`, shared with the Library's upload dialog; its prefix is passed in) |
| Tutor | `tutor` | `frontend/src/components/chat/ChatPanel.tsx` (rendered by `screens/Learn.tsx`; + the session-resume rows in `src/components/screens/Learn.tsx` itself) |
| Quiz | `quiz` | `frontend/src/components/quiz/**` — `QuizScreen.tsx` (route root + error card) switching on phase between `home/QuizHome.tsx` (+ `AdjustDialog`/`TopicList`/`LiveNeighbourhood`/`QuizSettings`), `question/QuizQuestion.tsx` (+ `AskPanel`/`LeaveDialog`) and `results/QuizResults.tsx` (+ `MissedList`); the ids on the shared `ui/` primitives and `graph/ConceptNeighbourhood.tsx` are passed in from those files as a `testid` prop (#537) |
| Quiz v2 | `quiz-v2` | `frontend/src/components/quizV2/**` — the `/quiz` home is `list/QuizzesPage.tsx`; the session is `QuizV2Screen.tsx` inside `QuizV2Root.tsx`, switching between `builder/QuizV2Builder.tsx`, `QuizV2Setup.tsx` (+ `setup/TypePicker.tsx`, `ConceptCard.tsx`, `SettingsRail.tsx`), `QuizV2Loading.tsx`, `QuizV2Session.tsx` (+ `types/`, `SessionChrome.tsx`, `Feedback.tsx`), `QuizV2Summary.tsx` and `QuizV2States.tsx`; `QuizV2ResumeRail.tsx` renders on the Study hub's rail. Behind the `quiz_v2` flag, chosen by `components/quiz/QuizRoute.tsx`; it shares no id with `quiz` |
| Knowledge graph | `graph` | `frontend/src/components/graph/KnowledgeGraph.tsx` (wrapper: container root + mode toggle) plus `KnowledgeGraph2D.tsx`/`KnowledgeGraph3D.tsx` (the render/data-layer seam — hidden a11y node list, SVG node/edge marks, zoom controls — added with the #395 graph-integrity journey) |
| Topic Checklist | `topic-checklist` | `frontend/src/components/TopicChecklistPanel.tsx` (course-scoped outline and study checkmarks) |
| App shell | `app` | `frontend/src/components/ShellFrame.tsx` (the authed layout frame every `(shell)` route renders inside) |
| Study rooms | `social` | `frontend/src/components/screens/Social.tsx` (rooms sidebar, chat, overview, study match, directory — added with the #394 two-context journey) |
| Dashboard | `dashboard` | `frontend/src/components/screens/Dashboard.tsx` (rendered by `(shell)/dashboard/page.tsx`) |
| Library | `library` | `frontend/src/components/library/` (the `/library` document screen, rebuilt in #717 — header, course switcher, folders, document rows, the upload dialog) |
| Original document | `original` | `frontend/src/components/original/` (the `/library/{docId}` page, flag `library_workspace`: the bar, the PDF, image and text views, the page list and find) |
| Study guide reader | `guide` | `frontend/src/components/studyGuide/reader/**` (the `/study/guide/{guideId}` screen: `GuideReader.tsx` mounts `ReaderTopBar`, `GuideHeader` + `GuideMenu`, `GenerationBanner`, `SectionView` + `Prose`, one file per block type under `blocks/` inside the shared `BlockFrame`, `Sources`, `FeedbackRow` and the rail under `rail/`); `guide-space-bar` is `studyGuide/shared/SpaceBar.tsx`. The ids on `ui/Toggle`, `ui/AnswerOption` and `ui/InlineBanner` are passed in as a `testid` prop |
| Study guides page | `guides` | `frontend/src/components/studyGuide/home/GuidesHome.tsx` (the `/study/guide` screen, a Study list page in `components/study/shell/StudyListShell`) + `GuidesNext.tsx`, `GuidesLists.tsx`, `GuidesToolbar.tsx`, `GuideCard.tsx`, `GuidesStates.tsx`, `GuidesHomeSkeleton.tsx`. The header's `study-list-back` / `study-list-meta` are the shell's (`shell/ListParts.tsx`) |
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
| Learning loop | `loop` | `frontend/src/components/learn/LoopLearn.tsx` (the Learn screen `Learn()` always renders: the loop is on for every student — PKG-13) + `frontend/src/components/learn/BudgetPausedBanner.tsx` (the shared pause banner; the testid is passed in) + `OptionList.tsx` (the shared multiple-choice radio group; its prefix is passed in — `loop-probe-option`, `loop-attempt-option`, `loop-prequestion-option`) + `PrequestionCard.tsx` (the segment prequestion, spec §13 A138) + `SelfExplainCard.tsx` (the self-explanation prompt, spec §13 A139) |
| Chat-first Tutor | `chat`, `artifact` | `frontend/src/components/learn/chat/` (port map `docs/learning-loop/w8-tutor-chat-port-map.md`): `MessageBox.tsx` (the box and its suggestions), `ChatHome.tsx` (New session), `ChatCourse.tsx` (the course page), `ConceptTile.tsx`, and the artifacts pane `artifacts/ArtifactPane.tsx` (nothing is made in it: artifacts are made by asking in a chat) with its viewers `SessionViews.tsx`, `StudyViews.tsx`, `LessonViews.tsx`. Mounted by LoopLearn through `ChatSlots.tsx`; the pane's close in a session is the panel's `tutor-panel-hide` |
| Review queue | `review` | `frontend/src/components/learn/DueQueue.tsx` (the learning loop's "Due today" panel, rendered at the top of Study → Flashcards only while the loop is on — PKG-12; the launch Study surface, spec §11.3) |
| Admin feedback | `adminfb` | `frontend/src/components/screens/Admin.tsx` (the `feedback` tab — decrypted-server-side feedback + issue-report review, #520) |
| Crisis support | `crisis-support` | `frontend/src/components/safety/CrisisSupportCard.tsx` (the card shown instead of an AI turn when the crisis screen fired, inline or in its dialog — docs/safety/crisis-support.md) |
| Admin users | `admin-user` (+ `admin-users-summary`) | `frontend/src/components/screens/Admin.tsx` (the `users` tab — people with access, and the "Remove access" confirm that sends one back to the Allowlist) |
| Admin feature flags | `flag` (+ `admin-card-*`, `admin-section-*`, `admin-back`, `admin-home`) | `frontend/src/components/screens/admin/FeatureFlags.tsx` + `FlagPanel.tsx` (the `flags` tab — grouped list with a Visible/Hidden switch per flag, and a right-hand panel for rollout, per-user/per-role overrides, and a per-student check; #620/ADR 0029). It is opened from the console home's `admin-card-flags` (see `admin-card-*` below). |
| Admin account tools | `admin-account` | `frontend/src/components/screens/admin/AccountToolsDialog.tsx` (the per-account dialog opened from Admin → Users: environment badge, seed-by-major, wipe, copy to/from the peer environment; each action opens a review of what will be deleted, with counts, behind a typed email confirmation) |
| Admin AI plans | `admin-ai` (+ `admin-user-ai-*`) | `frontend/src/components/screens/admin/AiPlansTab.tsx` (the `plans` tab — the Free / Plus / Pro tier cards with their daily dollar limits, and the top spenders by window) + `AiUsageDialog.tsx` (one student's AI usage and plan, opened from a spender row or from Admin → Users) |
| Admin journal | `admin-journal` | `frontend/src/components/screens/admin/JournalTab.tsx` (the Journal section: every /news article, drafts marked, with a publish switch, Edit and Delete) + `JournalEditorDialog.tsx` (write or change an article; "Paste JSON" loads one in the wire shape) + `JournalBlocksEditor.tsx` (the body as a list of heading, paragraph, list and image blocks) |
| Admin allowlist | `allowlist` | `frontend/src/components/screens/admin/AllowlistTab.tsx` (the `allowlist` tab: waitlist with status filters, row selection + bulk approve behind a confirm dialog, per-row "you're in" invite status) |
| Admin email | `email` | `frontend/src/components/screens/admin/EmailBroadcasts.tsx` (the `email` tab: compose + preview, audience picker with live counts, test send, typed-confirmation broadcast, history) |
| Profile | `profile` | `frontend/src/components/ProfileView.tsx` (the add-friend action rendered on another user's profile — `Settings.tsx` and `app/(shell)/profile/[userId]/page.tsx` both mount `ProfileView`, but the interactive control lives in this one file) — added with the gamification/friends work (Task 16/17) |
| Settings | `settings` | `frontend/src/components/screens/Settings.tsx` (the `/settings` screen — tab rail + the Data tab's product-analytics opt-out) — added with the PostHog frontend integration |
| Study hub | none shared (see its inventory note) | `frontend/src/components/study/*.tsx` (the `/study` hub since #870: `ReadinessBand.tsx`, `RoadmapTile.tsx`, `DailyGoalCard.tsx`, `FocusCard.tsx`, `RecentActivity.tsx`, `StudyModal.tsx`), rendered by `screens/Study.tsx` through `study/StudyHub.tsx` |
| Flashcards | `flashcards` (+ the shared `back-link`) | `frontend/src/components/screens/Flashcards.tsx` (the `/flashcards` page frame and header), `frontend/src/components/flashcards/home/*.tsx` (the list: due block, chart, set rows, mix bar, Make cards; and the set builder: concept map, tray) and `frontend/src/components/flashcards/review/Review.tsx` (the flip-card review). The header's way back is `frontend/src/components/BackLink.tsx`, shared with the Quiz and Study Guide headers — added with #870 |
| Achievements | `achievements` (see note below) | `frontend/src/components/screens/Achievements.tsx` (tab bar, showcase) + `frontend/src/components/screens/achievements/HeroCard.tsx` (level/XP hero) + `LeaderboardTab.tsx` + `ActivityTab.tsx` — the `/achievements` screen added across Tasks 13–14, testids added with the Task 17 E2E journey |
| Crisis support | `crisis-support` | `frontend/src/components/safety/CrisisSupportCard.tsx` (the card shown instead of an AI result when the crisis screen fired, inline in a conversation or in its dialog — docs/safety/crisis-support.md) |
| Connected accounts cards | `gradescope`, `gcal` | `frontend/src/components/connections/*.tsx`: the shared `ConnectionCard.tsx` every account on `/settings/connections` is drawn with (testids from its `idBase`), `GradescopeCard.tsx` and `GoogleCalendarCard.tsx`, mounted by `screens/ConnectedAccounts.tsx` |
| Connecting Claude | `mcp` (+ `notes-row-*`) | `frontend/src/components/mcp/*.tsx` (Trov #168, #169; flag `mcp_connect`): the Claude section of `/settings/connections` (`ClaudeSection.tsx` over `ClaudeConnectCard.tsx`, `ClaudeConnectedCard.tsx`, `ClaudeDialogs.tsx`), the consent page `/connect/claude` (`ClaudeConsent.tsx`), and the Notes review pieces (`NotesFromClaude.tsx`, mounted by the notetaker page) |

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
| `onboarding-step` | visually hidden "Step n of 7: chapter" on the progress strip ("of 6" in the guided flow, flag `guided_onboarding`) |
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
| `onboarding-school-missing` | "My school isn't listed" (`aria-pressed`): picks another school and reveals the name field |
| `onboarding-school-name` | "Your school's name" (focused when revealed); Next needs it non-empty. Saved as `school_name` |
| `onboarding-school-name-note` | the line under it: the student types their own courses, private to them |
| `onboarding-year-${year}` | one year choice (`freshman` … `other`) |
| `onboarding-course-search` | course search field (Enter adds the top result) |
| `onboarding-course-result-${course.id}` | one course search result |
| `onboarding-course-remove-${course.id}` | one selected-course chip's remove control |
| `onboarding-course-search-error` / `onboarding-course-search-retry` | a failed search's message and its "Try again" |
| `onboarding-course-search-empty` | "No courses match" (a search that worked and found nothing) |
| `onboarding-course-search-status` | visually hidden live line with each search's outcome |
| `onboarding-custom-course-toggle` | "Add a course that isn't listed" (`aria-expanded`), a Boston University student's way to the typed-course form (another school's student has the form open and no catalog search) |
| `onboarding-custom-course-code` / `onboarding-custom-course-name` / `onboarding-custom-course-add` | the typed-course form (`components/CustomCourseForm.tsx`): code (optional), name, Add (Enter in either field adds). A typed course joins the picked list with a "Private" chip and an id `custom:<code>/<name>` (each part lowercased and URI-encoded); the save sends it in `custom_courses`, not `course_ids` |
| `onboarding-custom-course-status` | the form's live line ("Added …", "You've added … already") |
| `onboarding-courses-full` | live line under the add controls, empty until the picked list holds 20 courses (catalog and typed together): then it says so, unpicked results and the form's Add are disabled, and removing still works |
| `onboarding-custom-course-private-note` | another school's note: courses added are private to the student |
| `onboarding-courses-later` | "I'll add my courses later" (`aria-pressed`); saves no courses |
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

With flag `guided_onboarding` on, the two explainer screens ("Your notes become a map.", "More than a map.") are left out, so the flow has six chapters and no testids of its own (`components/onboarding/flow.ts`, `useGuidedFlow.ts`).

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
| `upload-modal-browse-folder` | "Folder" label wrapping the folder input |
| `upload-modal-folder-input` | the hidden `webkitdirectory` input (use `setInputFiles(dir)`) |
| `upload-modal-course-search` | "+ Add a course" search input |
| `upload-modal-course-result-{courseId}` | a course search result |
| `upload-modal-course-add-own` | "Add "<typed text>" as your own course", offered once the search for the typed text came back empty; makes a private course named by the text (`POST /api/graph/{uid}/courses/custom`) |
| `upload-modal-file-row-{idx}` | a queued file row |
| `upload-modal-file-remove-{idx}` | remove that row |
| `upload-modal-file-reanalyze-{idx}` | "Re-analyze" (processed rows) |
| `upload-modal-file-retry-{idx}` | "Retry" (error/aborted rows) |
| `upload-modal-file-copy-request-id-{idx}` | "copy" the support reference |
| `upload-modal-cancel` | footer "Cancel" |
| `upload-modal-submit` | footer "Start upload" |
| `upload-modal-done` | footer "Done" (replaces submit once every row finished) |
| `upload-modal-rights` | the upload rights notice above the footer (flag `document_originals`, #1087; `upload/UploadRightsNotice.tsx`): what Sapling does with an uploaded file. Absent while the flag is off |
| `upload-modal-rights-confirm` | its required checkbox, "I have the right to upload these files for my own study." Shown only before this account's first upload on this device (remembered in localStorage, `lib/upload/uploadRights.ts`); `upload-modal-submit` stays disabled until it is ticked |

### `tutor`

| testid | element |
| --- | --- |
| `tutor-messages` | conversation log (`role="log"`) |
| `tutor-input` | message `<textarea>` |
| `tutor-send` | send button: a round arrow up in the composer's card (on, the accent, only with text), the same while it answers an open check. While a reply streams and it can be stopped, `tutor-stop` stands in its place |
| `tutor-stop` | stop-streaming button, Send's round accent circle with a solid 11px square in it (`tutor-stop-square`; visible only while a streamed reply is in flight, #349; it replaces `tutor-send` until the reply ends) |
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
| `quiz-plan-reason` | why the learner model proposes the card's concept, and its skill meter ("Due for review — … Skill meter: 62%.") — on the plan's own suggestion only (learning-loop spec §13 A143) |
| `quiz-pick-reset` | "← Back to the suggestion", above the card's name once a concept has been picked off the list |
| `quiz-definition-pending` | the definition's placeholder while its sentence is fetched (nothing remembered for that concept yet) |
| `quiz-start` | "Start" on that card |
| `quiz-adjust` | "Adjust" on the card — toggles the adjust dialog (`aria-pressed`) |
| `quiz-review-due` | "Or review everything due · …" link under the card's Start / Adjust (absent on a due card) |
| `quiz-pick-list` | the topic list beside the proposal (accessible name "Choose a topic"; groups headed by the course name) — every in-scope concept, grouped by course, weakest first; capped to the proposal's height and scrolled inside; leaves out the concept already on the card unless a search names it |
| `quiz-pick-{nodeId}` | one concept row in that list — clicking it makes that concept the card (no dialog); the row the old card's concept returns to carries `data-returned` for a moment |
| `quiz-topic-search` | the search pill in the toolbar above that list — filters by concept name or course code; Escape clears; List mode only |
| `quiz-course-all` / `quiz-course-{courseId}` | the course pills in that toolbar (`aria-pressed`); only drawn for 2+ courses; filter List and Map |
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
| `quiz-skill-chip` | W7 meta: the skill the question asks for (“Understand”, “Apply”…; `lib/quiz/skillChip.ts`); the concept's level is the dot's colour, not a chip |
| `quiz-returning-chip` | W7 meta: “Returning” when `times_studied ≥ 1` or `last_studied_at` set ([`w7-meta-chips.md`](learning-loop/w7-meta-chips.md)) |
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
| `quiz-results-learning` | the "Your skill meters" block (`results/LearningBlock`) — present only when the submit returned a `learning` block (learning-loop spec §13 A147) |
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
| `quiz-back-to-source` | the secondary exit, labelled by where the quiz was entered from (absent in the Tutor's embedded practice run) |
| `quiz-done` | "Done" — back to `/quiz` (embedded in the Tutor's pane: back to the run's start) |
| `quiz-error` | the route-level error card (mapped copy + retry/back), rendered by `QuizScreen` in place of the phase |
| `quiz-error-retry` / `quiz-error-back` | its "Try again" and "Back" (`QuizErrorPanel`, also the Tutor's embedded practice run's) |
| `tree-node-recent-quizzes` | the tree node panel's "Recent quizzes" block (`screens/Tree.tsx`) |
| `tree-node-recent-quiz-{attemptId}` | one row in it, suffixed with the attempt's `quiz_id` per the stable-domain-id rule |
| `tree-node-actions` | W8.2: Learn / Quiz / Cards / Guide action menu on the selected node panel |
| `tree-node-action-teach` / `tree-node-action-quiz` / `tree-node-action-cards` / `tree-node-action-guide` | one action link; Cards/Guide only when Study is shown |

The last three carry another surface's prefix because they render in that
surface's file. They are listed here because they are quiz entry points, and a
quiz journey is what drives them.

### `quiz-v2`

Quiz v2 (`docs/design/quiz-v2.md`), behind the per-user `quiz_v2` flag. It is a
second surface rather than a rename of `quiz`: both exist until Phase 4 deletes
the old one, `components/quiz/QuizRoute.tsx` chooses between them, and a journey
has to be able to say which quiz it is looking at. So every id here is prefixed
`quiz-v2-`, and none of the `quiz-` ids are reused — an anchor that matched both
would make a flag-off regression invisible.

Owning files: `frontend/src/components/quizV2/**` — `QuizV2Screen.tsx` (the one
stateful component) inside `QuizV2Root.tsx`, switching between
`builder/QuizV2Builder.tsx`, `QuizV2Setup.tsx` (+ `setup/`),
`QuizV2Loading.tsx`, `QuizV2Session.tsx` (+ `types/`,
`SessionLayout.tsx`, `SessionChrome.tsx`, `SessionFooter.tsx`, `panels.tsx`,
`kit.tsx`, `Feedback.tsx`) and `QuizV2Summary.tsx` (+ `summaryParts.tsx`), with
`QuizV2States.tsx` for the error state and the leave and stale dialogs and
`QuizV2ResumeRail.tsx` on the Study hub's rail.

**The screens.**

| testid | element |
| --- | --- |
| `quiz-v2-root` | the session frame's root, whichever of the five states is showing (`data-screen`: `opening`, `loading`, `session`, `summary`, `error`). A page in the app shell: no focus mode |
| `quiz-v2-title` | the quiz's title, in the house `TopBar` under "Quiz" |
| `quiz-v2-leave` | the one way out, last in the top bar on every state: a wrapper round the house `BackLink` (`back-link`). `data-live="true"` while a session is live, when it is a button that opens the Leave dialog; otherwise a plain link |
| `quiz-v2-column` | the frame's one centred column (800px), shared by every state |
| `quiz-v2-opening` / `quiz-v2-finishing` | the skeletons shown while a session is read and while it is finalised (`aria-busy`, labelled) |
| `quiz-v2-loading` | "Building your quiz", with §6.1's four steps; it opens on question 1 by itself, and also holds the moment before the retry questions |
| `quiz-v2-session` | the question screen's content in the column: the progress line and the question under it |
| `quiz-v2-summary` | the finished session |
| `quiz-v2-error` | a failure, `role="alert"` |

**The quiz home** (`/quiz`: `QuizRoute.tsx` → `list/QuizzesPage.tsx`, the Quizzes list page inside the Study list shell, with `list/PastQuizzes.tsx`, `list/SetupDialog.tsx` → `launcher/StartCard.tsx` + `launcher/DueCard.tsx`). It replaced the quiz home's bento (the Start card, Due for review, Your mastery, the concept map and History on one page); `quiz-v2-mastery-*`, `quiz-v2-concept-map*`, `quiz-v2-map-node-*` and `quiz-v2-history-more` no longer exist. The older Builder's and Setup's `quiz-v2-builder*`, `quiz-v2-type-picker*` and `quiz-v2-preset-*` ids are gone too; `quiz-v2-setup*` now names the setup dialog below. The header (back chevron `study-list-back`, `study-list-meta` "CS 111 · 3 taken") is the shell's.

| testid | element |
| --- | --- |
| `quiz-v2-home` / `quiz-v2-home-loading` / `quiz-v2-home-skeleton` | the page's main column, its sections in outline while the plan is read, and the route's skeleton (Study frame included) |
| `quiz-v2-opening` | "Opening your quiz…" (`role="status"`), shown in place of the sections while a link that asked to start a quiz directly (`?start=1`) is being followed |
| `quiz-v2-start-card` | the green block: the quiz the page proposes ("Practice CS 111") |
| `quiz-v2-start-summary` / `quiz-v2-start-why` | its sentence ("4 concepts that need the most work, 12 questions, …"), or why Start is refused |
| `quiz-v2-start` | the green block's Start quiz |
| `quiz-v2-adjust` | the green block's Adjust: opens the setup dialog |
| `quiz-v2-setup` | the setup dialog's body (a house `Dialog`, "Adjust your quiz") |
| `quiz-v2-setup-card` | the Start card in it |
| `quiz-v2-subject` (+ `-option-{key}`) | what the quiz is about |
| `quiz-v2-style` (+ `-option-{preset}`) | "Style", the question mix |
| `quiz-v2-length` / `quiz-v2-length-{key}` | Quick / Standard / Deep |
| `quiz-v2-setup-summary` / `quiz-v2-setup-why` | "N concepts · about M min", or why Start is refused |
| `quiz-v2-advanced-open` / `quiz-v2-twin-open` | Pick concepts / Copy an exam: the Advanced panel on that job (its Cancel comes back to the setup) |
| `quiz-v2-setup-start` | the setup's Start |
| `quiz-v2-due-card` (+ `-due-loading`, `-due-none`, `-due-meta`, `-due-backlog`) | "Due for review", in the setup dialog (`?reviews=1` opens the dialog on it): its skeleton, "All caught up", the review's question count, and how much stays due after it |
| `quiz-v2-due-start` | start the review |
| `quiz-v2-scores` (+ `-scores-empty`) | "Your scores": the last three finished quizzes' scores, or none yet |
| `quiz-v2-history-resume` | wraps the unfinished quiz's resume card (`quiz-v2-resume-card`, `-resume-title`, `-resume-progress`, `-resume`, as on the Study hub) |
| `quiz-v2-history` (+ `-history-loading`, `-history-empty`) | "Past quizzes" |
| `quiz-v2-history-sort` / `quiz-v2-history-sort-{recent,oldest,best,worst}` | the list's sort menu and its choices |
| `quiz-v2-history-row-{id}` / `quiz-v2-history-score-{id}` | one past quiz and its score ring; no score is drawn when none was kept |
| `quiz-v2-history-review-{id}` | "Review answers": the session's summary |
| `quiz-v2-build` | "Build a quiz from chosen concepts": the Advanced panel on its concept picker |

**The Advanced panel** (`launcher/AdvancedPanel.tsx`, `ConceptPicker.tsx`, `FilePickers.tsx`), a house `Dialog` titled "Advanced quiz".

| testid | element |
| --- | --- |
| `quiz-v2-advanced` | the panel's body |
| `quiz-v2-advanced-mode` / `-mode-pick` / `-mode-twin` | "Choose what to cover" or "Copy an exam's format" |
| `quiz-v2-advanced-search` | search the concepts |
| `quiz-v2-advanced-concepts` (+ `-empty`) / `quiz-v2-advanced-unit-{name}` / `quiz-v2-advanced-concept-{conceptId}` | the concept list by unit; a unit row picks its whole unit |
| `quiz-v2-advanced-count` / `quiz-v2-advanced-clear` | "N selected", and Clear |
| `quiz-v2-advanced-files` / `quiz-v2-advanced-file-{id}` | the files to write from |
| `quiz-v2-advanced-mix` (+ `-option-{preset}`) / `quiz-v2-advanced-length` (+ `-{key}`) | Style and length, as on the Start card |
| `quiz-v2-twin-files` / `quiz-v2-twin-file-{id}` / `quiz-v2-twin-kind` | the exam to copy, and what kind of file it is |
| `quiz-v2-twin-reading` / `quiz-v2-twin-error` | the file being read (`role="status"`), or why it could not be (`role="alert"`) |
| `quiz-v2-files-loading` / `quiz-v2-files-empty` / `quiz-v2-files-failed` / `quiz-v2-files-library` | either file list's states, and the link to Library |
| `quiz-v2-advanced-why` | why Start is refused |
| `quiz-v2-advanced-cancel` / `quiz-v2-advanced-start` | Cancel, Start |

**The Study hub's "Start a quiz" dialog** (`components/study/setup/QuizSetupDialog.tsx` + `QuizSetupForm.tsx`, the Quiz tool's Change dialog over `StudyModal`). It reuses the setup's ids for the same parts, plus the Advanced panel's concept picker (`quiz-v2-advanced-search`, `-concepts`, `-unit-*`, `-concept-*`, `-count`, `-clear`, `-files`, `-file-*`) under "My own pick", and its Library picker (`quiz-v2-twin-files`, `-twin-file-*`, `-twin-kind`, `quiz-v2-files-*`) under "Copy an exam's format".

| testid | element |
| --- | --- |
| `study-setup-quiz` | the dialog's content |
| `study-setup-quiz-close` / `study-setup-quiz-cancel` / `study-setup-quiz-save` | the header's close, Cancel, "Save for next time" |
| `quiz-v2-setup` / `quiz-v2-setup-loading` | the form (left column), and the form in outline while the config and concepts are read |
| `quiz-v2-subject` (+ `-option-exam:{title}`, `-option-course`, `-option-own`) | "Studying for" |
| `quiz-v2-length` / `quiz-v2-length-{key}` / `quiz-v2-style` (+ `-option-{preset}`) | Length and Style (one exam mix, and `custom`) |
| `quiz-v2-types` / `quiz-v2-type-{key}` | the custom mix's question types (checkboxes) |
| `quiz-v2-twin-open` / `quiz-v2-twin` | the "Copy an exam's format" disclosure and its panel |
| `quiz-v2-setup-mix` | "Question mix" in "Your quiz" |
| `quiz-v2-setup-summary` / `quiz-v2-setup-why` / `quiz-v2-twin-reading` / `quiz-v2-twin-error` | the footer's live note: what the quiz will be, why Start is off, a file being read, or why it could not be |
| `quiz-v2-setup-start` | Start quiz |

**Loading** (`QuizV2Loading.tsx`).

| testid | element |
| --- | --- |
| `quiz-v2-loading-title` / `-status` / `-pct` / `-bar` | the generation screen's progress: its label (a `status`), the step said for a screen reader, the percent, and the track's fill |
| `quiz-v2-step-{read/concepts/write/check}` (+ `quiz-v2-step-detail-{key}`, `quiz-v2-step-mark-{done/current/pending}`) | §6.1's four steps; `data-state`, and `data-done` when reached |
| `quiz-v2-tip` / `quiz-v2-tip-body` / `quiz-v2-tip-text` | the rotating study tip |

**The session** (`QuizV2Session.tsx`, `SessionLayout.tsx`, `SessionChrome.tsx`, `SessionFooter.tsx`, `Feedback.tsx`, `panels.tsx`).

| testid | element |
| --- | --- |
| `quiz-v2-progress` / `quiz-v2-meta` / `quiz-v2-progress-label` / `quiz-v2-progress-fill` | the progress line: "Question N of M" (or "Retry N of M") over one `role="progressbar"` bar |
| `quiz-v2-concept` | the concept chip at the line's right end |
| `quiz-v2-body` | what slides between questions: the question card, the hints, and what "Why?" opens |
| `quiz-v2-question` / `quiz-v2-prompt` | the question card and its stem (an `h2`) |
| `quiz-v2-returning` / `quiz-v2-warmup` | on the card: "Skipped earlier" (§9.2), and a prerequisite warm-up's notice |
| `quiz-v2-how-to` / `quiz-v2-how-to-popover` / `-close` | the "?" beside the prompt, and the popover it opens |
| `quiz-v2-hints` | the hints served so far, one list under the card |
| `quiz-v2-shortcuts-toggle` / `quiz-v2-shortcuts` | the top bar's key card |
| `quiz-v2-guide-open` / `quiz-v2-guide` (+ `-loading`, `-empty`, `-mark`) | §9.2's study-guide drawer, from the top bar or on `G`: the one way into the material |
| `quiz-v2-action-bar` | the bar stuck to the bottom of the page, the column's width: the verdict slot over the action row |
| `quiz-v2-banner-row` | the slot directly above the buttons, inside the bar: the verdict, the check-failed notice, or the hinted-wager note |
| `quiz-v2-footer` | the action row: "How sure?", then Hint, the ghost opt-out, and the primary last |
| `quiz-v2-wager` / `quiz-v2-wager-{unsure\|fairly\|certain}` | §9.2's "How sure?" (`ui/SegmentedControl`, a `radiogroup`), keys 1–3. Absent once the answer is marked |
| `quiz-v2-wager-caption` | "Hints used: wager set to Unsure.", present only once a hint has been taken |
| `quiz-v2-check` / `quiz-v2-hint` / `quiz-v2-skip` | the actions. All three use `aria-disabled`, never `disabled`: a dark one still takes the click and answers in the app's toast |
| `quiz-v2-retry-skip` | "Skip to results", the row's ghost opt-out through the retry round only: straight to the summary |
| `quiz-v2-feedback` / `quiz-v2-verdict` / `quiz-v2-attempt` / `quiz-v2-explanation` | the verdict, in `quiz-v2-banner-row`: the label, which attempt it was, and the explanation |
| `quiz-v2-check-failed` | in the same slot when Check could not reach the server (`role="alert"`). Check itself is the retry |
| `quiz-v2-misconception` / `quiz-v2-unmoved` | on the verdict: the named mix-up, and why mastery did not move |
| `quiz-v2-self-assess` / `quiz-v2-got-it` / `quiz-v2-missed-it` / `quiz-v2-ungraded` | §5.4's ungraded verdict |
| `quiz-v2-try-again` / `quiz-v2-next` | the row's one way forward, where Check was: §9.2's one retry while it is on offer, otherwise Continue (Finish on the last). Never both |
| `quiz-v2-why-open` / `quiz-v2-why-panel` / `quiz-v2-why-this` (+ `-reasons`, `-plain`, `-excerpt`) | the row's "Why?" / "Hide why" (final verdict only), the panel it opens under the question, and §16.5's "Why this question?" inside it. Not `quiz-v2-why`, which is the **why** question TYPE |
| `quiz-v2-parts` / `quiz-v2-mastery` / `quiz-v2-mastery-{nodeId}` | inside `quiz-v2-why-panel`: per-part marks (§5.1) and §8.2's mastery changes |
| `quiz-v2-source` | inside `quiz-v2-why-panel`: where the question came from, named once |
| `quiz-v2-report` | report a problem (§7), inside `quiz-v2-why-panel` |

**The 26 types** each own a root testid equal to their catalog key, prefixed:
`quiz-v2-mc`, `-tf`, `-fill`, `-short`, `-explain`, `-connect`, `-compare`,
`-flaw`, `-dialogue`, `-label`, `-sequence`, `-sketch`, `-sort`, `-highlight`,
`-position`, `-calc`, `-manip`, `-predict`, `-build`, `-data`, `-scenario`,
`-why`, `-case`, `-passage`, `-design`, `-steps` (`types/*`, on one layout:
`types/shared.tsx`). `quiz-v2-stem` is the stem, wherever it is drawn. Their
inner controls are keyed by index or by the payload's own ids:

| testid | element |
| --- | --- |
| `{list}-option-{i}` | one option of any list of choices (the house answer row). The lists: `quiz-v2-data-options`, `quiz-v2-data-part-{i}` (a `data` item with parts), `quiz-v2-passage-part-{i}`, `quiz-v2-case-part-{i}`, `quiz-v2-role-{key}` (`design`), `quiz-v2-why-answer` / `quiz-v2-why-reason`, `quiz-v2-predict-options`, `quiz-v2-flaw-lines` |
| `quiz-v2-option-{i}` / `quiz-v2-mc-multi` | `mc`, whose list is the root: one option, and the "Select all that apply" line of an `mc.multi` item |
| `quiz-v2-tf-statement` / `quiz-v2-tf-options` / `quiz-v2-tf-{i}` | `tf`: the statement, the pair, and True (0) or False (1) |
| `{box}-input` (+ `-chars`, `-words`, `-verdict`) | a written answer: `quiz-v2-short`, `quiz-v2-explain`, `quiz-v2-scenario`, `quiz-v2-flaw-fix`, `quiz-v2-dialogue-reply`, `quiz-v2-case-part-{i}` |
| `quiz-v2-{explain\|scenario\|dialogue}-rubric` (+ `-{i}`) | the rubric lines |
| `{id}-model` | the model answer, once the verdict is final: `quiz-v2-short-model`, `-explain-model`, `-scenario-model`, `-flaw-model`, `-dialogue-model`, `quiz-v2-case-part-{i}-model`, `quiz-v2-sketch-model` |
| `{id}-answer` | the right answer, shown once when the verdict is final and the answer was missed (`shared.tsx::Reveal`): `quiz-v2-fill-answer` (and `quiz-v2-blank-{id}-answer`), `-connect-answer`, `-compare-answer`, `-label-answer`, `-sequence-answer`, `-sort-answer`, `-highlight-answer`, `-position-answer`, `-calc-answer`, `-steps-answer`, `-sketch-answer`, `quiz-v2-evidence-{i}-answer` |
| `quiz-v2-blank-{id}` | `fill`: one gap |
| `quiz-v2-chart` (+ `-bar`, `-group`, `-value`, `-fill`, `-legend`, `-line`, `-table`, `-description`) / `quiz-v2-chart-missing` | `data`: the chart and its parts, or the notice when it cannot be drawn |
| `quiz-v2-sentence-{i}` / `quiz-v2-evidence-{i}` / `quiz-v2-passage-cite-hint` | `passage`: a sentence of the source (the control that cites it), the evidence part's line saying which sentence is cited, and the line saying how to cite |
| `quiz-v2-connect-how` / `-left-{i}` / `-right-{i}` / `-lines` / `-line-{i}` | `connect`: the instruction, the two columns, and the drawn links |
| `quiz-v2-compare-card` / `quiz-v2-cell-{r}-{c}-box` / `quiz-v2-cell-{r}-{c}` (+ `-option-{index}`) | `compare`: the table, a cell (`data-mark` once marked), and its `CustomSelect` (a text input when the cell has no options) |
| `quiz-v2-dialogue-persona` / `-opening` / `quiz-v2-turn-{i}` / `-typing` / `-send` / `-turns` / `-verdict` | `dialogue`: who is speaking, their first line, each turn, the reply on its way, Send, the turn count, and the verdict on the conversation |
| `quiz-v2-label-how` / `quiz-v2-chip-{i}` / `quiz-v2-pin-{id}` / `quiz-v2-slot-{id}` | `label`: the instruction, a label to place, the numbered pin on the diagram, and the same number's place in the list (`data-state`) |
| `quiz-v2-generated-diagram` / `quiz-v2-leader-{id}` / `quiz-v2-ai-drawn` / `quiz-v2-diagram-missing` | `label`: the drawn diagram, the line from pin `{id}` to the part it names, the "AI-drawn" note, or the notice when nothing could be drawn (never an empty frame) |
| `quiz-v2-sequence-how` / `quiz-v2-sequence-{pos}` (+ `-up-{pos}` / `-down-{pos}`) | `sequence`: the instruction, a row, and the keyboard path A135 requires for every drag |
| `quiz-v2-sort-how` / `quiz-v2-sort-item-{i}` / `quiz-v2-bucket-zone-{b}` / `quiz-v2-bucket-{b}` / `quiz-v2-sorted-{i}` | `sort`: the instruction, a card to place, a bucket and its button, and a placed card |
| `quiz-v2-span-{i}` | `highlight`: one span |
| `quiz-v2-position-{i}` (+ `-track-{i}`, `-pin-{i}`, `-ghost-{i}`) | `position`: one item's slider, its track and pin, and the right place once revealed |
| `quiz-v2-sketch-board` / `-line` / `-clear` / `-shape-{line\|step\|curve}` / `-key-{i}` | `sketch`: the board, the drawn line, Clear, the shape picker, and the key's points once revealed |
| `quiz-v2-calc-value` / `quiz-v2-calc-unit-box` / `quiz-v2-calc-unit` (+ `-option-{unit}`) | `calc`: the number, and the unit (`CustomSelect` in a box that carries `data-state`) |
| `quiz-v2-calc-work` (+ `-work-chars`) / `quiz-v2-calc-work-shown` | `calc`: the working, always offered when the item allows it (there is no show-work toggle), and the working as submitted |
| `quiz-v2-step-{i}` / `quiz-v2-step-note-{i}` | `steps`: one step, and a missed step's line inside `quiz-v2-steps-answer` |
| `quiz-v2-manip-slider` / `-stop` / `-result` | `manip`: the slider, the stop it is set to in words, and the result |
| `quiz-v2-predict-reveal` | `predict`: what happened, after the answer |
| `quiz-v2-build-note` / `quiz-v2-block-{i}` / `quiz-v2-build-area` / `quiz-v2-build-placed-{pos}` / `quiz-v2-build-ghost` | `build`: the instruction, a block to place, the area, a placed block, and the correct order once the verdict is final and the answer was missed |

**Summary, and the states.**

| testid | element |
| --- | --- |
| `quiz-v2-summary-score` / `-hints` / `-skipped` | the result (with `quiz-v2-squares-caption`, its one sentence) and the two counts |
| `quiz-v2-squares` / `quiz-v2-square-{n}` / `quiz-v2-square-retry-{n}` / `quiz-v2-squares-caption` | every question as one labelled square; the retry round past a divider |
| `quiz-v2-summary-mastery` / `quiz-v2-summary-mastery-{nodeId}` (+ `quiz-v2-leveled`, `quiz-v2-steady`) | §9.5's meters |
| `quiz-v2-summary-handoffs` | §19.3.6's next steps, built by `learningHandoffs` |
| `quiz-v2-summary-run-again` / `quiz-v2-summary-hub` | "Run it again", and the summary's own exit link |
| `quiz-v2-error-title` / `-body` / `-retry` / `-setup` | the error state (the app's load-error pattern); no retry where retrying cannot work |
| `quiz-v2-leave-dialog` / `-confirm` / `-stay` | §9.6's leave dialog (the house `Dialog`, titled "Leave this quiz?") |
| `quiz-v2-stale-dialog` / `quiz-v2-stale-reload` | "This quiz is open in another tab" (§3.6) |
| `quiz-v2-resume-card` / `quiz-v2-resume` / `-progress` / `-title` | the Study hub's resume card (`study/HubResumeCard.tsx`) |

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
| `graph-node-highlight` | the ring round the highlighted node (`highlightId`), which the capture recipes wait on; it pulses, except with reduced motion or in a test build |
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
| `app-shell` | authed shell root — the scrolling `<main id="main-content">` in `ShellFrame.tsx`, present on a computer (side rail) and on a phone (`PhoneNav` bar) alike; the Playwright harness smoke spec (#385) anchors on it as the "authed shell mounted" signal |
| `[data-shell-frame]` / `[data-shell-panel]` / `[data-sidenav-slot]` / `[data-app-sidenav][data-floating="closed"]` / `[data-app-sidenav][data-floating="open"]` | the desktop side-nav layout (`ShellFrame.tsx`, `SideNav.tsx`): the framed shell's root, the page panel (`app-shell`'s parent), the rail's fixed 64px slot, and the rail's floating state; data hooks, not testids, absent on a phone (`e2e/shell-frame.spec.ts`) |
| `error-fallback` | root `ErrorFallback` surface (`ErrorBoundary.tsx`) — the whole-app "We hit a snag" page; journeys assert its ABSENCE (#538) so the check survives copy rewording |
| `nav-link-<route>` | a SideNav destination row (`SideNav.tsx` `NavLink`), `<route>` = its href minus the leading slash (`nav-link-quiz`, `nav-link-course-planner`, `nav-link-settings`); a feature hidden by its `hide_*` flag (#620) renders no row, so journeys assert its count is 0 |
| `nav-report-issue` | the SideNav footer's Report button (a bug icon, accessible name "Report an issue"), directly above the profile block; opens `ReportIssueFlow`. Computers only: a phone opens the same dialog from the phone bar's bug button (`ShellActions.tsx`, no testid) |
| `nav-feature-gate` | `NavFeatureGate.tsx` wrapper around every shell page (`display: contents`); carries `data-veiled` while a flagged route waits for flags or is redirecting (#620) |
| `nav-retention-due` | the "retention check due" dot on the SideNav Study row's icon (`RetentionDueDot.tsx`; spec §13 A126); the row's aria-label then reads "Study, retention check due" |
| `phonenav-menu-retention-due` / `phonenav-retention-due` | the same dot in `PhoneNav.tsx` (the phone's nav bar): on the closed menu button, and on the Study row of the open menu |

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
| `social-directory-unlisted-school` | the Directory's empty state for a student whose school Sapling doesn't list (typed at onboarding, no listed-school course; `components/social/SchoolDirectory.tsx`): classmates show up once the school is on Sapling, and rooms and invite links still work |
| `social-friends-unlisted-school` | the same note under "No friends yet." in the Friends panel |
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
| `manage-courses-search` / `manage-courses-add-term` | the Courses & Semesters hub's catalog search and its "Adding to <term>" line (`ManageCoursesModal.tsx`) |
| `manage-courses-custom-code` / `manage-courses-custom-name` / `manage-courses-custom-credits` / `manage-courses-custom-add` / `manage-courses-custom-status` | the hub's "Add your own course" form (`components/CustomCourseForm.tsx`; "Add course"): a private course, `POST /api/graph/{uid}/courses/custom` into the add term, with optional credits (a whole number, 1 to 12; anything else is said in the status line and nothing is sent). An own course's row reads "Private to you", and any course's row its credits |
| `manage-courses-edit-${courseId}` | an own course's "Edit" (`aria-expanded`), opening its inline editor `manage-courses-editor-${courseId}` (`components/OwnCourseEditor.tsx`); closing it puts focus back here |
| `manage-courses-edit-code` / `manage-courses-edit-name` / `manage-courses-edit-credits` / `manage-courses-edit-description` / `manage-courses-edit-add` / `manage-courses-edit-cancel` / `manage-courses-edit-status` | the editor's fields (the description is a textarea, at most 1000 characters, described by "The tutor uses this to understand your course."), "Save", "Cancel" (Escape too) and live line: sends only what changed (`PATCH /api/graph/{uid}/courses/{id}/custom`; emptied credits or description = null); a 409 `course_exists` reads "You already have a course with that code and name." |
| `dashboard-resume-{sessionId}` | Today's plan session item — deep-links to `/learn?resume={sessionId}` (#164), suffixed with the session's own id per the stable-domain-id rule |
| `dashboard-today-column` / `dashboard-streak` / `dashboard-plan` / `dashboard-mastery` | the sidebar layout's right column and its three cards (`dashboard/TodayColumn.tsx`) |
| `dashboard-plan-progress` | the plan's "N of M done today" line |
| `dashboard-plan-quiz` / `dashboard-plan-first-session` / `dashboard-plan-due-{assignmentId}` | plan items other than the session resume |
| `dashboard-action-start` / `dashboard-action-calendar` | the greeting row's Start learning / Calendar buttons |
| `dashboard-course-rows` / `dashboard-mastery-tree` | the mastery card's per-course rows and its Open Tree link |
| `dashboard-getting-started` | the "Getting started" card (flag `guided_onboarding`; `dashboard/GettingStarted.tsx`), first in the right column in place of `dashboard-plan` for a new student until closed; `data-complete="true"` once every step is done |
| `dashboard-getting-started-tour` | "Show me around" under the steps: runs the whole welcome tour (`welcome`), at once. Nothing else starts it (flag `guided_onboarding`) |
| `dashboard-getting-started-step-{stepId}` | one step (`file` / `tutor` / `study` / `deadlines`, suffixed with the step's fixed id, and before them `courses` only while the student has none); `data-state` is `done`, `next` or `todo`. `deadlines` is done once the student has opened the Calendar from it; the rest are ticked from their data |
| `dashboard-getting-started-start-here` / `dashboard-getting-started-go` | the next step's "Start here" mark and its button |
| `dashboard-getting-started-progress` / `dashboard-getting-started-close` / `dashboard-getting-started-finish` | the "N of M done" line, the close (X) button, and the all-done state's "Show today's plan" button |
| `dashboard-graph` | the knowledge-map container on a phone (`screens/Dashboard.tsx`; the desktop stage's is `dashboard-stage-graph`) |
| `dashboard-retention-due` / `dashboard-retention-open` | the "A retention check is due" notice (spec §13 A126; only while the shell's due read says so) and its button to `/study?retention-course={courseId}` — a link, never an opened check |

### `tour`

The guided tours (flag `guided_onboarding`; `components/tour/`): a spotlight
over the page with a card beside it, portalled to `<body>`. On the dashboard
one pointer at the Getting started card's next step (`start`, a single step
to act on) runs by itself, once per device; the whole welcome (`welcome`:
hello, the steps, then that same step) runs only from "Show me around". Each
Getting started step that opens a page queues that page's tour (`file`,
`tutor`, `study`, `deadlines`). The steps point at the pages' own testids
(`components/tour/tours.ts`). Settings > Preferences has
`settings-getting-started-show` to bring the card and the pointer back.

| testid | element |
| --- | --- |
| `tour` | the overlay root; `data-tour-step` is the step on screen, `data-phase` is `shown`, or `seeking` while the next target is found; `data-paused` while a menu, list or dialog the student opened is over the page; `data-center` on a welcome drawn in the middle of the screen (no spotlight). Inside a dialog the whole dialog stays clickable (its Cancel, its other pickers). It ends when what it is about leaves the page (the pointer and the welcome, when Getting started is closed), gives up on a control that stays disabled (`DISABLED_MS`), and runs only in the tab whose Getting started step queued it. A step can wait on something still on the page with no time limit (`TourStep.pending`: the Library tour's last step waits for as long as the upload dialog is open) and can open a page once its control is used (`TourStep.thenGo`: that step's Done goes to `/dashboard`) |
| `tour-card` | the step's card (`role="dialog"`, non-modal): progress, title, what to do. It takes focus on a step that explains (Enter on it moves on) |
| `tour-spotlight` | the lit cut-out around the step's target (its shadow is the dim); no size on a welcome |
| `tour-beacon` | the rings growing out of the control the student must use (`act` steps only); on the step's `press` control when the spotlight frames a bigger target, with `data-inside` |
| `tour-progress` | the segmented progress bar (a tour of two or more steps; not on a welcome) |
| `tour-next` / `tour-skip` | Next ("Show me around" on a welcome, "Got it" on the last step) on a step that explains; "Skip tour" ("Not now" on a welcome or a one-step tour) |

### `calendar`

Added with the #185 load-failure fix (a failed initial fetch must be
distinguishable from a genuinely empty calendar).

| testid | element |
| --- | --- |
| `calendar-load-error` | the load-failure banner (`role="alert"`) rendered instead of the calendar when the initial assignments/courses fetch fails |
| `calendar-load-retry` | the banner's "Try again" button — re-runs the load through the skeleton state |
| `calendar-skeleton` | the Agenda-shaped skeleton (CalendarV2's default view) shown while the first load is in flight (`screens/CalendarSkeleton.tsx`) |
| `calendar-screen` | the screen's root (`screens/Calendar.tsx`), around the skeleton, the banner or the calendar. `data-google` is `connected` or `off`, and absent until the Google Calendar status read has answered: the deadlines tour picks its steps by it |
| `calendar-import-syllabus` | the header's "Import syllabus" button, which opens the upload modal (`upload-modal`) |
| `calendar-v2` (`data-view` = `agenda` / `month` / `week` / `semester`) | the calendar's page (`calendar/v2/CalendarV2.tsx`); `calendar-view-{agenda,month,week,semester}` its view switch, `calendar-more` / `calendar-more-menu` / `calendar-add-date` the More menu, `calendar-courses` the course filter's dropdown button (`aria-expanded`) and `calendar-courses-menu` its list: `calendar-course-all` (`aria-pressed`) and `calendar-course-{courseId}` (a checkbox, checked = shown), `calendar-period` / `calendar-prev` / `calendar-today` / `calendar-next` a period's title, then its arrows and Today |
| `calendar-agenda` / `calendar-group-calendar-{this,next,later,earlier}-h` / `calendar-item-{id}` (`data-kind`) / `calendar-readiness` / `calendar-prepare-{id}` / `calendar-earlier` | Agenda: the list, each week's group, each item's row (its title button opens the panel), an upcoming exam's readiness and Prepare, and the button that shows past dates. `calendar-agenda` carries `data-syllabus` while a dated item on show came from a syllabus (the deadlines tour's first step words itself by it) |
| `calendar-card-prepare` / `calendar-busiest-prepare` | Prepare in the Tutor in an exam's card, and the busiest week's exam's Prepare link |
| `calendar-mini` / `calendar-busiest` / `calendar-google-card` | Agenda's side column: the small month (a day opens its week), the busiest week ahead, Google Calendar |
| `calendar-google-connect` / `calendar-google-status` | that column's Google Calendar line (`CalendarV2.tsx` `GoogleStatus`): the "Connect Google Calendar" link, or "Google Calendar connected" once it is. The deadlines tour's second step points at the link |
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

### `admin-card-*` / `flag`

The admin console's home (`/admin`, `admin/AdminHome.tsx`) is a card for every
admin surface, listed in `admin/sections.ts`: a console section opens at
`/admin?section={key}` (`users`, `allowlist`, `roles`, `passkeys`, `plans`,
`promos`, `flags`, `achievements`, `cosmetics`, `journal`, `email`,
`analytics`, `audit`, `feedback`), and two cards lead to pages of their own
(`usage` to `/admin/analytics`, `check-items` to `/admin/check-items`). The
cards replaced the tab bar and its `admin-tab-{tab}` buttons (2026-12-13). A
section and both pages share one header (`admin/AdminPageHeader.tsx`) with
the link back to the cards. `AdminHome.tsx` is in the lint `files` list.

The flags section's own content is `admin/FeatureFlags.tsx` (the list) and
`admin/FlagPanel.tsx` (the right-hand panel, #620 / ADR 0029), both with no
baselined backlog: every button/input in them is tagged.

| testid | element |
| --- | --- |
| `admin-home` | the console home's card grid |
| `admin-card-{key}` | one card (a link) per entry in `admin/sections.ts` |
| `admin-section-{key}` | the body of the open console section |
| `admin-back` | "All sections", the link back to `/admin` at the top of a section, `/admin/analytics` and `/admin/check-items` |
| `admin-home-skeleton` | the home's loading region, inside `admin-skeleton` (`admin/AdminSkeletons.tsx`) |
| `flag-row-{key}` | a flag's list row (grouped by nav section); click opens its right-hand panel |
| `flag-state-{key}` | the row's current everyone-default in words (`Visible`/`Hidden` for a `hide_*` flag); for a flag a `SAPLING_FLAG_` env override forces for everyone, that answer instead |
| `flag-forced-{key}` | the chip beside it when the server decides above the stored settings (a `SAPLING_FLAG_` env override) — "Set on the server" — its tooltip saying what every student gets and why; `flag-forced-note-{key}` is the same note in the panel's Everyone section. The learning-loop flags that once added "Kill switch on" / "Learning loop off" (#866 K24) were retired on 2026-11-30 |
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
| `flag-explain-result-{key}` | the answer in words, e.g. `Hidden: from the Admin role override` |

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
| `admin-user-remove-confirm` / `admin-user-remove-cancel` | the confirm dialog's buttons; confirm calls `adminRemoveUserAccess` then reloads the list (the dialog lives in `admin/RemoveAccessDialog.tsx`, in the lint `files` list) |
| `admin-user-ai-tier-{userId}` | a row's "AI plan" cell: the tier chip (`admin/TierChip.tsx`; the tier's name as the admins set it, else Free / Plus / Pro), or "—" when the list could not read tiers |
| `admin-user-ai-usage-{userId}` | a row's "AI usage" button; opens the `admin-ai` usage dialog, never calls the API directly |

### `admin-ai`

Added with AI plans (2026-12-07; backend `routes/admin_llm.py` over
`services/ai_plans/`). Admin → Plans (`admin/AiPlansTab.tsx`) edits the three
tiers' daily dollar limits and lists the top spenders; each spender row, and
each Admin → Users row, opens the usage dialog (`admin/AiUsageDialog.tsx`):
today's spend against the student's limit, their plan (tier + limit override),
and their spend over the last 30 UTC days. Both files are in the lint `files`
list, no baselined backlog, as is `RetryAlert.tsx`, the failed-read box whose
"Try again" carries the `*-retry` testids passed in.

| testid | element |
| --- | --- |
| `admin-ai-plans` | the Plans tab root |
| `admin-ai-plans-skeleton` | the whole tab's skeleton until the first tier read lands (`admin/AdminSkeletons.tsx` `AiPlansTabSkeleton`, a busy `role="status"` region) |
| `admin-ai-plans-loop-only` | the banner shown while the `llm_budget` flag is not on (limits cap the learning loop only, not every AI feature) |
| `admin-ai-tiers-retry` | "Try again" in the `role="alert"` box shown instead of the tier cards when the first tier read failed (`RetryAlert.tsx`) |
| `admin-ai-tier-{slug}` | a tier card (`free` / `plus` / `pro`) |
| `admin-ai-tier-{slug}-limit` | its limit as read ("$2.00 a day", "No limit", "AI off") |
| `admin-ai-tier-{slug}-edit` / `-name` / `-amount` / `-unlimited` / `-save` / `-cancel` | the card's Edit button and its edit form: name, dollars a day, the "No limit" switch (`ui/Switch`), Save (calls `adminSetAiTier`), Cancel |
| `admin-ai-spend-window` | the Today / 7 days / 30 days pick-one (`ui/SegmentedControl`) |
| `admin-ai-spend-table` / `admin-ai-spend-row-{userId}` | the top-spenders table and a row (student, plan, spent, daily limit, and today's share of the limit when the window is Today) |
| `admin-ai-spend-open-{userId}` | a row's "Details": opens the usage dialog |
| `admin-ai-spend-skeleton` | the spenders table's skeleton while a window's first read is in flight (`AiSpendTableSkeleton`); a later window switch keeps the shown table until the new one lands |
| `admin-ai-spend-empty` / `admin-ai-spend-retry` | no AI use in the window / "Try again" in the `role="alert"` box after the spend read failed |
| `admin-ai-usage` | the usage dialog's content root |
| `admin-ai-usage-retry` | "Try again" in the `role="alert"` box after the student's usage failed to load |
| `admin-ai-usage-loop-only` | the note that the `llm_budget` flag is off for this student, so the limit caps the learning loop only |
| `admin-ai-usage-today` | today's spend and the limit it is measured against |
| `admin-ai-usage-tier` / `admin-ai-usage-mode` | the plan's tier and daily-limit pick-ones (`ui/SegmentedControl`: Tier limit / Custom / No limit) |
| `admin-ai-usage-mode-help` | the line under them saying what the chosen limit means |
| `admin-ai-usage-amount` / `admin-ai-usage-note` | the custom dollars-a-day field (shown only for Custom) / the note for other admins |
| `admin-ai-usage-save` | "Save plan": disabled until something changed and a custom amount is a number; calls `adminSetAiPlan` |
| `admin-ai-usage-totals` / `admin-ai-usage-bars` | the last-30-days / this month / all time figures / the cost-per-day chart (`AnalyticsCharts` `DayLineChart`) with its "View data" table (`admin/DaySeriesTable.tsx`), absent with no spend |
| `admin-ai-usage-features` / `admin-ai-usage-models` | the by-feature and by-model tables (or their "no AI use" line) |

### `admin-journal`

Added with the Journal's admin screen (2026-12-13; backend
`routes/admin_journal.py` over `services/journal/`). Admin → Journal
(`admin/JournalTab.tsx`, opened from `admin-card-journal`) lists the /news articles; its editor
(`admin/JournalEditorDialog.tsx`, body in `admin/JournalBlocksEditor.tsx`)
writes one through `PUT /api/admin/journal/{slug}`. All three files are in the
lint `files` list, no baselined backlog. `{slug}` is the article's link;
`{n}` is a body block's 1-based position.

| testid | element |
| --- | --- |
| `admin-journal` | the Journal tab root |
| `admin-journal-new` | "New article" (disabled until the list has loaded) |
| `admin-journal-retry` | "Try again" in the `role="alert"` box shown when the list read failed (`RetryAlert.tsx`) |
| `admin-journal-empty` | the "No articles yet." card |
| `admin-journal-table` | the article table |
| `admin-journal-row-{slug}` | one article's row |
| `admin-journal-toggle-{slug}` | the row's publish switch (sends the whole article back with `published` flipped) |
| `admin-journal-view-{slug}` | the row's link to `/news/{slug}`, on published articles only |
| `admin-journal-edit-{slug}` | the row's "Edit" |
| `admin-journal-delete-{slug}` | the row's "Delete"; the first click arms it ("Click again to delete") |
| `admin-journal-form` | the editor's form |
| `admin-journal-import-toggle` | "Paste JSON" / "Hide JSON" |
| `admin-journal-import` | the paste panel |
| `admin-journal-import-text` | the JSON textarea |
| `admin-journal-import-load` | "Load into the form" |
| `admin-journal-import-error` | why a paste was refused (`role="alert"`) |
| `admin-journal-title` / `-slug` / `-deck` / `-tag` / `-date` | the title, link, summary, tag and date fields (the link is read-only when editing) |
| `admin-journal-cat` (+ `-founding` / `-perspective` / `-product` / `-release`) | the /news filter the article is filed under |
| `admin-journal-art` (+ `-motif` / `-photo`) | cover kind: a drawing or an image |
| `admin-journal-art-src` | the cover image's site path |
| `admin-journal-motif` / `admin-journal-style` | the cover drawing and its art style |
| `admin-journal-blocks` | the body's block list |
| `admin-journal-block-{n}` | one block |
| `admin-journal-block-{n}-text` | a heading's or paragraph's text, or a list's items (one per line) |
| `admin-journal-block-{n}-src` / `-alt` / `-caption` | an image block's path, alt text and caption |
| `admin-journal-block-{n}-up` / `-down` / `-remove` | move or remove a block |
| `admin-journal-add-h2` / `-p` / `-ul` / `-img` | add a block of that kind at the end |
| `admin-journal-published` | the editor's publish switch |
| `admin-journal-problems` | what must be fixed before the save is sent (`role="alert"`, after the first save attempt) |
| `admin-journal-cancel` | "Cancel"; with unsaved changes the first click arms it ("Click again to discard") |
| `admin-journal-save` | "Save draft" / "Save and publish" / "Save" / "Save and unpublish" |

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

Rebuilt in the achievements redesign (`Achievements.tsx` +
`screens/achievements/*.tsx`, the toast stack in
`components/achievements/AchievementToasts.tsx`). The hero/level/XP readout
keeps the `gamification-` prefix (the XP/level system's own name, reused from
the spec the first journey was written against); everything else on the screen
is `achievements-`-prefixed. Badges are tracks (`Badge.key`, the track or the
slug of a one-off badge); the shelf and its remove buttons key on achievement
ids, because the shelf holds tiers.

| testid | element |
| --- | --- |
| `gamification-hero` | the hero root (`achievements/AchievementsHero.tsx`): growth-stage ring, squirrel, level, XP |
| `gamification-level` | the "Level {n}" heading in the hero |
| `gamification-total-xp` | the plain numeric total-XP readout in the hero (no thousands separator, so tests can `Number()` it directly) |
| `achievements-closest-{badgeKey}` | a "Closest to earning" row in the hero |
| `achievements-shelf-{achievementId}` | a filled shelf spot (`achievements/Shelf.tsx`); draggable, Arrow keys move it, Delete removes it |
| `achievements-showcase-remove-{achievementId}` | the shelf spot's "×" take-off-the-shelf button |
| `achievements-search` / `-sort` / `-show` | the badge search field and the Sort and Show menus inside it (`achievements/AllBadges.tsx`) |
| `achievements-category-{category}` | one category's section of the grid |
| `achievements-badge-{badgeKey}` | a badge tile (`achievements/BadgeTile.tsx`) |
| `achievements-detail` | the detail that opens under a tile's row (`achievements/BadgeDetail.tsx`) |
| `achievements-detail-shelf` | the detail's put-on / take-off shelf button |
| `achievements-empty` | the no-match state of the grid |
| `achievement-toast-{badgeKey}` | an unlock toast (`components/achievements/AchievementToasts.tsx`) |
| `nav-achievements-ping` | the sidebar's new-badge dot on the Achievements row (`SideNav.tsx`) |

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
| `study-tools` | the header's "Study tools" nav (`HubHeader.tsx`: Quiz, Flashcards, Study Guide); the Study tour waits for a press on any of them |
| `study-empty` | the copy of the page a student with no course this term gets instead of the hub (`StudyHub.tsx` `NoCourses`); the Study tour explains it |
| `tile-actions-{conceptId}` | that tile's "..." button, which opens its menu: "Quiz Me" (absent under `hide_quiz`) and "Make Flashcards" / "{n} Flashcards", each a link INTO the tool for that concept (`start=1`, `lib/toolHrefs.ts`) |
| `study-tool-{id}` | one of "Or study your own way"'s four radio cards (`id`: `quiz`, `cards`, `guide`, `clov`; Direction A, `docs/design/study-redesign/study-page-spec.md`): a `role="radio"` in the tools' radiogroup, `aria-checked` on the picked one. `study-tool-clov` is absent under `hide_tutor` |
| `study-tool-bar` | the one bar under the cards: the picked tool's name, its settings as chips, Change and Start |
| `study-tool-start` | the bar's full-width Start; its label follows the pick ("Start quiz", "Start plan", "Start chat", …) and it runs the tool with the settings the student last chose (`components/study/setup/`) |
| `study-tool-change` | the bar's Change: opens the picked tool's setup dialog, or for Ask Clov is a link to the Tutor's New plan page for the exam |
| `study-setup-{id}` | a tool's setup dialog, opened by Change (`quiz`, `cards`, `guide`; Ask Clov has none) |

### `flashcards`

Added with #870, when Flashcards became a page of its own (`/flashcards`; the
old `/study?mode=cards` pane redirects to it). Driven by
`study-semester.spec.ts` (the semester selector scopes the card read, #141)
and `study-hub.spec.ts` (the hub's "Make Flashcards" arrives with `start=1`).

The page has three states: the list, the set builder and a review. The list
is a Study list page (`components/study/shell/`: the Study sidebar, the
`study-list-meta` line "{course} · {n} cards" under the title, Import in the
header); the builder and a review keep the tool's own header. Only the ids a
browser journey uses are listed; the files carry more for their unit suites
(`flashcards-home-status`, `flashcards-mix`, `flashcards-tally-*`,
`flashcards-segment`, `flashcards-summary`, …). A row's controls are taken by
role and name inside the row's testid: `Practice {set name}` plays it; its
"More for {set name}" menu holds "Edit set" (opens it in the builder),
"Rename", "Delete" and the "Study with other sets" checkbox item that ticks it
for the mix bar.

| testid | element |
| --- | --- |
| `flashcards-due` | the list's green block (`home/FlashcardsList.tsx`): "{n} cards to review" or "Nothing due", the due concepts, and its buttons `flashcards-review-due` ("Review cards", the due cards in the server's order) / `flashcards-practice-all` ("Practice cards", when nothing is due) and `flashcards-make-cards` ("Make cards": the "What do you want to practice?" prompt, `home/Hero.tsx`, in a dialog) |
| `flashcards-figure-{kind}` | one of the Make cards prompt's three figures (`home/Hero.tsx`), `kind` = `cards` / `concepts` / `sets`; a `<dt>` label and a `<dd>` number |
| `flashcards-reviewed` | the list's "Cards reviewed" chart: the course's cards by the local day of their latest review, the last seven days |
| `flashcards-sets` / `flashcards-sets-sort` | the "Your sets" list and its sort menu button (Most recent / Name / Most due) |
| `flashcards-deck-{deckId}` | one row of "Your sets" (`home/SetRow.tsx`), suffixed with the saved set's id, or `auto:all` ("All of {course}": every concept of the course, never generates); its parts `flashcards-practice-{deckId}` and `flashcards-deck-menu-{deckId}` |
| `flashcards-build-by-hand` | the list's last row, "Build a set by hand": the builder with nothing ticked |
| `flashcards-import` | the list header's Import button (the import dialog) |
| `flashcards-deck-name` | in the builder's and a review's header (`screens/Flashcards.tsx`), what is being reviewed or built: the deck's title in a review, "New set" / the set's name in the builder. Absent on the list |
| `flashcards-card` | the review's flip card (`review/Review.tsx`); `data-flipped` says which face is up. Holds both faces' text |
| `flashcards-topic` | the card's topic, on its front face (absent for a card with none) |
| `flashcards-review-embedded` | the review embedded in the Tutor's artifacts pane (`Review`'s `embedded`): its root, which holds the focus its keys need (Space / arrows / 1-2-3 are heard only inside it). The card, ratings, tally and summary inside keep the ids above |
| `flashcards-review-open` | the embedded review's one link out, "Open in Flashcards", in its top bar (absent while `hide_study`) |
| `flashcards-review-back` / `flashcards-review-next` | the embedded review's Back / Next buttons under the ratings (the ← → keys' twins; move without rating, disabled at either end of the deck). Embedded only: the Flashcards page keeps its shortcut line there |
| `flashcards-selection` | the builder tray's headline (`home/Tray.tsx`): "{n} concepts · {m} cards" for what is ticked |
| `study-setup-cards` | the Study hub's Flashcards setup dialog (`study/setup/CardsSetupDialog.tsx`, the bar's Change): its frame. Inside: `study-setup-cards-concept-{itemId}` (a concept row, `role="checkbox"`; units are checkboxes named "Select all of {unit}"), `study-setup-cards-set-{deckId}` (a "Your sets" chip, `auto:all` or a set's id; `aria-pressed` on the loaded one), `study-setup-cards-total` ("{n} cards" this session), `study-setup-cards-note` (what "Sort it" did), `study-setup-cards-foot` (the footer's live line), `study-setup-cards-save` ("Save for next time") and `study-setup-cards-start` ("Start flashcards": leaves for `/flashcards?…&start=1` with the options, `due=1` / `shuffle=0` / `per=` / `title=`) |
| `back-link` | the header's one way back, last in its actions (`BackLink.tsx`, shared by the Quiz, Flashcards and Study Guide headers): a link to Study on a tool's home, a button ("All sets" / "Back") inside a review or the builder. The Flashcards list's own way back is the Study shell's `study-list-back` (plus a "Back to …" link when opened with `return=`) |

### `library`

Added with the upload → SSE → library journey (#387); redone with the Library
rebuild (#717), which dropped the sidebar course filters, the detail panel and
the saved-guides section (saved guides are listed on the Study Guides home,
under its Saved toggle).

| testid | element |
| --- | --- |
| `library-upload` | header "Upload" button that opens the Upload menu (Upload Documents / Upload Folder / New Folder; disabled with zero courses) |
| `library-upload-documents` | the Upload menu's "Upload Documents" item, which opens the file picker (the Library tour's second step) |
| `library-upload-input` | the hidden `<input type="file">` behind "Upload Documents" (use `setInputFiles`, or the menu item with a `filechooser` wait) |
| `library-upload-folder` | the Upload menu's "Upload Folder" item, which opens the folder picker |
| `library-upload-folder-input` | the hidden `webkitdirectory` input behind "Upload Folder" (use `setInputFiles(dir)`, or the menu item with a `filechooser` wait) |
| `library-upload-where` | the "Where Does This Belong?" dialog: course + folder pickers, then the files' live progress. `data-upload` says where the upload stands: `pick`, `reading` (a file still in flight), `done` (every file settled and at least one in) or `failed` (every file failed); the Library tour's last step shows only on `done` |
| `library-upload-confirm` | that dialog's "Add to Library" button (disabled until a course is picked) |
| `library-upload-done` | that dialog's "Done" button once the upload has started (disabled while any file is still working) |
| `library-upload-rights` / `library-upload-rights-confirm` | that dialog's upload rights notice under the folder picker and its required checkbox (flag `document_originals`, #1087; the same `upload/UploadRightsNotice.tsx` and rules as `upload-modal-rights`): `library-upload-confirm` stays disabled until the box is ticked, and the box is asked only before the account's first upload |
| `library-guides` | header "Study Guide" link to the Study Guides home |
| `library-search` | header search input |
| `library-course-switcher` | the scope heading and its menu: All Documents, each course, No Course, Trash |
| `library-course-scan` | "Scan <course>" concept-scan button (only while a course is the scope) |
| `library-folder-{folderId}` | one folder row / tile |
| `library-doc-{docId}` | one document row (list view) / tile (panel view); its subtitle is the summary |
| `library-doc-menu` | a document's menu (summary, key concepts, actions) |
| `library-notes-mark` | the "Notes" button on a row or card whose file has notes (flag `library_workspace`): opens them, where a click elsewhere on the row opens the original |
| `library-doc-notes` | that menu's notes item, for a document that came from a file: Notes, or with flag `library_workspace` Open Notes / Create Notes |
| `library-detail-scan` / `library-detail-delete` | that menu's concept scan and delete |
| `library-doc-original` | that menu's "View original" link: the uploaded file, `GET /api/documents/doc/{id}/original`, in a new tab (#1087). Only while the document has `has_original`, and never with flag `library_workspace`, where Open is the original |
| `library-doc-open` / `library-doc-again` | that menu's "Open" (a link to `/library/{id}`) and "Read again" (`/library/{id}?again=1`, which asks first; only while the file is saved, `original_state` = `stored`) |
| `library-preview-{docId}` | the document's first page on its row or card (`library/PagePreview.tsx`), only with `has_preview`; `data-phase` = `waiting` / `shown`. Gone when it fails to load |
| `library-bulk-reveal` / `library-bulk-bar` / `library-bulk-menu` | the selection bar for checked rows and its menu |
| `library-empty` / `library-empty-trash` | the empty state / "Empty Trash" |
| `library-skeleton` | the first-load skeleton |
| `library-toast` / `library-toast-undo` | the action toast and its Undo |
| `library-next` | W8.1: Tree / Quiz CTA block on the document detail panel (`library/LibraryNextCtas.tsx`) |
| `library-next-status` | drafting/ready status line inside `library-next` (loop on) |
| `library-next-tree` / `library-next-quiz` | Open knowledge map / Quiz these concepts links |
| `upload-next` | same CTA block on upload success (`DocumentUploadModal`; `testIdPrefix="upload-next"`) |
| `upload-next-status` / `upload-next-tree` / `upload-next-quiz` | upload-success twins of the library-next ids |
| `library-load-error` | load-failure notice (#769): the full error state when nothing has loaded, or an inline banner over the last-loaded list |
| `library-load-retry` | that notice's "Try again" / "Retry" button |

### `library-document`

A document's own page (`/library/{id}`, `components/library/document/`), reached
by a double-click or Enter on its row and by the row menu's Open.

| testid | element |
| --- | --- |
| `library-document-loading` | the page in outline while the list loads |
| `library-document-failed` / `library-document-trashed` / `library-document-unknown` | there is no document to show: the Library did not load, it is in the Trash, or it is not this student's. `library-document-failed` is also the pages' own "did not load" |
| `library-document-facts` | under the title: course, type, pages, date |
| `library-document-original` / `library-document-read-again` | the header's View original link (Download original for an Office file) and Read again button (both only while the file is saved; the button is `aria-disabled` during a reading) |
| `library-document-notes` | the document page's button to its notes: Notes, or in the workspace Create Notes, Continue Notes or Open Notes |
| `original-words` | the words of one page, unseen over its picture so they can be selected; in the workspace only |
| `original-zoom` / `original-zoom-out` / `original-zoom-in` | the zoom menu over the pages, showing the percentage, and a step either way (hidden where the page is narrow); in the workspace only |
| `original-find` | the button that opens find (Ctrl+F too); in the workspace only. Inside the bar: `original-find-input`, `original-find-count`, `original-find-previous`, `original-find-next`, `original-find-close`. `original-find-mark` is one marked place on a page, `data-now` on the one in front |
| `library-document-text` / `library-document-text-add` | the text read from a file whose pages cannot be shown, and its Add the file button; in the workspace only |
| `library-document-pane` | the pages' side; `data-pages` = `loading` / `ready` / `ask` / `failed` / `office` / `missing` / `removed` / `unavailable` |
| `library-document-pages` / `library-document-page` | the scrolling column of pages, and the page number field above it |
| `library-document-ask` / `library-document-office` / `library-document-removed` / `library-document-unavailable` | why the pages are not shown: over 25 MB (asks first), an Office file the server could not draw (`GET /api/documents/doc/{id}/pages`), taken down, or no file kept |
| `library-document-add` | the document has no file yet: the drop area. Inside: `library-document-add-pick` (the button), `library-document-add-input` (use `setInputFiles`), `library-document-add-status` (progress and refusals), `library-document-rights` / `library-document-rights-confirm` (the upload rights notice, `upload/UploadRightsNotice.tsx`) |
| `library-document-found` | the summary, the key concepts and the next steps (`library-next`) |
| `library-document-concept` | one key concept; a button inside it only when the file names it. After a reading its chip carries `data-change` = `added` / `kept` / `not_found` |
| `library-document-no-words` | the note over the concepts when none of them is in the file's text (a scan) |
| `library-document-confirm` / `library-document-confirm-go` | the "Read this file again?" dialog and its Read it again button |
| `library-document-run` | the reading in the pages' place. Inside: `library-document-run-stage` (the stage's words), `library-document-run-bar` (`UploadStageBar`), `library-document-scene` (`ReadingScene`), `library-document-run-stop` (Cancel, then See what changed) |
| `library-document-notice` | the strip under the header (a `StatusSlot`), showing one of `library-document-changed`, `library-document-run-failed`, `library-document-stopped`, `library-document-added` |

### `workspace`

The Library's tabs (flag `library_workspace`). `{tab}` is `original:{docId}` or
`notes:{docId}`, or `library:1`, `library:2`, … for a Library tab. Up to five tabs stay in the
page, so a page's own testids can match more than once: scope them to the pane.

| testid | element |
| --- | --- |
| `workspace-tabs`, `workspace-tabs-2` … `-4` | a window's tab row (absent below 768px): the left column from the top, then the right one |
| `workspace-tab-{tab}` | one tab (`role="tab"`, `aria-selected`) |
| `workspace-tab-writing` / `workspace-tab-failed` | inside a tab: Clov is writing; a save failed or was refused |
| `workspace-close-{tab}` | its close button, for the pointer only (Delete and the menu close it too) |
| `workspace-add`, `workspace-add-2` … `-4` | the row's plus: a new Library tab in that window |
| `workspace-drop` | where a tab held out of its row would land: `data-in` is `edge` (a new window; `data-edge` says where), `page` or `row`, and `data-at` the number of the window, from 0 |
| `workspace-divider` / `workspace-divider-row` | between the columns, and between the two windows of one (`role="separator"`) |
| `workspace-menu-window-left` / `-right` / `-top` / `-bottom` | a tab's menu, from 1000px: a window of its own there, where there is room for one |
| `workspace-menu-to-{name}` / `workspace-menu-merge` | the same with several: to the window of that name (`left`, `top-right`), or all tabs in one |
| `workspace-menu-close` / `-close-others` / `-reopen` / `-left` / `-right` | a tab's menu |
| `workspace-pane-{tab}` | the tab's page; `inert` while it is not shown. `data-half` when its window has half of the width |
| `workspace-keep-open` / `workspace-close-anyway` | the question asked before closing notes that could not be saved |
| `notes-conflict` / `notes-conflict-mine` / `notes-conflict-newer` | the notes were changed in another window; the two ways to end it |

Clov, one for the whole screen (`components/clov/`); without the flag, on the notes page only.

| testid | element |
| --- | --- |
| `clov` | its layer over the page, which lets clicks through everywhere but on its own parts |
| `clov-button` | the button in the bottom right corner (`aria-expanded`); Alt+C does the same |
| `clov-thread` | the conversation, only while it is open; `clov-sheet` instead of it below 768px |
| `clov-answer` | one answer |
| `clov-peek` | the latest answer cut short, while the student works in the page |
| `clov-reads` / `clov-add` | what a question will read, and the menu that adds another open document |
| `clov-input` / `clov-send` | the box and Send |
| `clov-link` | words of an original that an answer rests on; opens it there. Not without the workspace |
| `clov-chats` | the clock that lists past chats; `clov-chat-confirm` is Rename or Delete Chat in its dialog |
| `clov-block` | a block Clov made, small, with Add to Notes (click it, or drag it into notes) |
| `clov-changes` | how many of its changes wait in the notes, with Accept All and Reject All |
| `clov-carried` | what is being dragged into notes, at the pointer |
| `notes-suggestion` | a change Clov suggests, under its line in the notes, with Accept and Reject; never part of what is saved |
| `original-add-passage` | Add to Notes over a passage selected in an original (the bar is `notes-selection-bubble`, as in notes) |

### `guide`

The study-guide reader (`/study/guide/{guideId}`), added with the study-guide
redesign. `{sectionId}`, `{itemId}` and `{blockId}` are the ids the guide's
content carries (`s1`, `s1-i2`, ...); a block's id is its item id.

| testid | element |
| --- | --- |
| `guide-mode` | the top bar's Read / Skim toggle (container) |
| `guide-mode-read` / `guide-mode-skim` | its two options |
| `guide-reader-embedded` | the reader embedded in the Tutor's artifacts pane (`GuideReader`'s `embedded`): no top bar (its own Read / Skim stays), no Export PDF, no ask box; the rail is hidden below 640px of container width |
| `guide-reader-open` | the embedded reader's one link out, "Open in Study" (absent while `hide_study`) |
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
| `guide-menu-export` | menu item "Export PDF" (the browser's print dialog); absent in the embedded reader |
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

The Study guides page (`/study/guide`): a Study list page inside the Study
shell (sidebar, back chevron, title, meta line), rebuilt with the Study redesign.

| testid | element |
| --- | --- |
| `guides-home` | the page's main column (beside the Study sidebar) |
| `guides-home-skeleton` | the route's loading outline (`loading.tsx` and the Suspense fallback) |
| `study-list-back` / `study-list-meta` | the shell header's back chevron (to the Study page for the course) and its meta line ("CS101 · 2 guides") |
| `guides-next` | the green block: the guide to make next (the course's next exam with no guide, else the whole course) |
| `guides-next-make` | its "Make a guide": the New study guide dialog on that exam (or the whole course) |
| `guides-next-choose` | its "Choose what it covers": the dialog on the course, nothing else chosen |
| `guides-next-concept-{conceptId}` | one row of "It would start with": a concept the guide would start with, weakest first, with its level and mastery |
| `guides-next-rest` | the line under them ("+7 concepts not studied yet"); absent with none left |
| `guides-yours` | the "Your guides" section (the page's course's guides; the toolbar on its right) |
| `guides-others` | the "Other courses" section (the student's guides in the other courses); absent when there are none |
| `guides-search` | the toolbar's search input (title, class name or code, scope); it filters both lists |
| `guides-sort` | the sort button inside the search; its text is the current choice |
| `guides-sort-{key}` | one sort menu item: `recent`, `oldest`, `class` |
| `guides-saved-only` | the toolbar's "Saved" toggle (`aria-pressed`): on, both lists keep only the guides saved to the Library; `?saved=1` opens the page with it on, and the URL follows it |
| `guides-new` | the dashed "New study guide" tile at the end of "Your guides": the dialog on the page's course |
| `guides-grid` | "Your guides": the list of the course's guide cards, then the `guides-new` tile |
| `guides-grid-other` | "Other courses": the list of the other courses' guide cards |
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
| `guides-no-match` | "No guide matches ..." when the search keeps none in either list ("No saved guide matches ..." with Saved on) |
| `guides-none-saved` | Saved is on and no guide is saved: how to save one (`role="status"`) |
| `guides-none-saved-show-all` | its "Show all guides" button, which turns Saved off |
| `guides-load-error` | the list could not be loaded (`role="alert"`) |
| `guides-load-retry` | its "Try again" button |

One guide testid lives outside the two screens:

| testid | element |
| --- | --- |
| `recent-g{guideId}` | a study guide's row in the Study hub's Recent Activity (`components/study/RecentActivity.tsx`), a link to the reader. The suffix is the row's key: `g` + the guide's id. Quiz and flashcard rows are not links and carry no testid |

### `guide-new`

The New study guide dialog on the Study guides page.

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
launch Study surface, spec §11.3). Rendered by the Study hub's review slot
(`learn/review/ReviewSlot.tsx`); the loop is on for every student.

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
| `review-report` | "Report this question" on a served check (answered or not; never on a flashcard) (spec §13 A113, #695) — opens the reasons |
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
always mounts it: the loop is on for every student (its flag and the kill
switch were retired on 2026-11-30, and the legacy tutor screen went with
them). The chat log
inside `loop-messages` is `ChatPanel`, whose own `tutor-*` ids
(`tutor-messages`, `tutor-input`, `tutor-send`, `tutor-stop`) stay.

| testid | element |
| --- | --- |
| `loop-phase` | root container; `data-phase` = probe / plan / teach / check / feedback / close (server-driven); `data-session-id` (empty until a session exists); `data-view` = session / home / course / goal (the Tutor shell's page; `goal` is New session's goal editor after a start was refused, K30); `data-goal` = the session's goal (its text, else its concepts' names; empty for a whole-course session) — a state hook, the design shows no goal line |
| `tutor-sidebar` | the Tutor's own sidebar (`learn/tutor/TutorSidebar.tsx`, board 11; docs/design/tutor-plans-hierarchy.md rule 4): "Tutor", New plan (`tutor-side-new-plan`, primary) and New chat (`tutor-side-new-chat`), the search, then Courses, Plans and Chats; nothing else (no recents of loop sessions, no Review, no due counts). A drawer on a phone (`tutor-sidebar-show` opens it, `tutor-sidebar-hide` closes it), where the New buttons are left to the TopBar |
| `tutor-sidebar-show` | the ONE "Show sidebar" (`learn/tutor/SidebarReopen.tsx`, the hide button's glyph, accessible name "Show sidebar"), drawn by LoopLearn while the Tutor sidebar is hidden: `data-placement="corner"` pinned (absolute) in the main column's top-left corner over the home, a course page, New plan and Plans, the same place on each; `data-placement="bar"` leading a session's bar or a phone's page bar. Never beside a plan's own sidebar |
| `tutor-session-search` | the sidebar's search over its plans and chats (`ui/SearchField`, `type="search"`; its × is `tutor-session-search-clear`) |
| `tutor-side-plans` | the sidebar's Plans: the plans in progress, every course's; "All" (`tutor-side-plans-all`, the word alone, no icon) opens the Plans page |
| `tutor-side-plan-{planId}` | one plan in progress: its glyph (`data-glyph="plan"`) and title on the first line with the course's dot (`[data-course-dot]`) at its right end, then "session 3 of 4" with a small mark per session (`data-mark` = done / current / todo) under the dot. No course code is shown (owner 2026-12-05): an sr-only "CS 112 · " leads the meta line (so the row's text still reads "CS 112 · session 3 of 4") and the dot's `title` names the course; a course not among the student's gets the neutral dot and neither; a click goes into the plan: its next session, started or resumed (with every session done, its course page) |
| `tutor-side-chats` | the sidebar's Chats: the recent chats, every course's, up to 12 (the search reaches the rest); "All" is `tutor-side-chats-all` (the word alone, no icon) |
| `tutor-side-chat-{sessionId}` | one chat: its title with the course's dot at the line's right end, then "today" (the course code sr-only before it, the course name the dot's `title`, as a plan row's); `aria-current="true"` on the one on screen; a click opens it. Its glyph carries `data-glyph` (`chat`, or `session` for an older plan-less loop session, which wears the session spark) |
| `tutor-session-row-{sessionId}` | one of the sidebar's chats (`learn/tutor/SidebarSessionRow.tsx`): the button that opens it, then Rename and Delete, shown on hover or keyboard focus (#866 K31; owner 2026-12-01: kept in the Tutor) |
| `tutor-session-menu-{sessionId}` | A chat row's "…" button (named "More for “title”"), shown on hover or focus where the course dot sits (the dot hides); opens a menu (portaled to the body) with Rename and Delete |
| `tutor-session-rename-{sessionId}` / `tutor-session-name-{sessionId}` | The menu's Rename item: turns the row's name into the field `tutor-session-name-{sessionId}` (Enter or leaving it saves, Escape keeps the name; a refused rename puts it back with a toast) |
| `tutor-session-delete-{sessionId}` | The menu's Delete item: the first pick keeps the menu open and turns it into a red "Confirm delete …"; pick it again within 3 s; the session leaves the lists, and the screen lets go of it and goes home if it was on screen |
| `tutor-course-{courseId}` | one course in the sidebar (dot, code, name); a click opens its page (T2); `aria-current="true"` while that page shows |
| `loop-new-session` | a phone's "+ New" in the session bar's menu: opens New chat (the Tutor home) and writes nothing. On wide screens New chat is the sidebar's `tutor-side-new-chat` (New plan: `tutor-side-new-plan`) |
| `tutor-course-page` | a course page (T2); `data-course-id`: its sessions, progress and material; `tutor-course-start` (TopBar) goes to the home. Each skill meter in its progress (`Meter`, no testid: journeys select `[data-tier]` inside the page) carries `data-tier` = its concept's map tier (`unexplored` / `struggling` / `learning` / `mastered`, `nodeStyle.tierFor`, #866 K21) |
| `tutor-turn` | a `ChatPanel` tutor turn (Chat.dc.html `.x-trow`: the clover avatar on the first of a run, then the bubble and whatever sits under it); `data-visually-hidden` while unpainted |
| `tutor-activity` | a tutor turn's activity trail, first in its `tutor-turn`, above the text (`components/chat/ActivityTrail.tsx`, docs/design/tutor-activity-trail.md): quiet rows of what the tutor did, while it streams, after, and after a reload. Absent when the turn did nothing |
| `tutor-activity-row-{id}` | one row; `{id}` is the server's row id: `plan` ("Checked today's plan · Recursion"), `mistake` ("Remembered a past mix-up"), `course` ("Read the course description"), `passages` ("Read your course files", or "Couldn't reach your course files"), `mastery` ("Checked what you've mastered · 8 concepts"), `answer` ("Checked your answer"), `tool-{call id}` (a tool call: `data-kind` `files` / `mastery`, "Looked up related concepts"), `artifact` ("Deciding what to make", then "Made a cheat sheet" / "Decided to just answer" / "Asked which one to make"), `thinking-{n}` ("Thinking…" while it runs, then "Thought for 4s"). `data-status` = `running` / `done`, `data-kind` = the row's kind. A row with something under it is a button (`aria-expanded`) that opens `tutor-activity-details-{id}` in place; "· No results" has no button |
| `tutor-activity-latest` | a running thought's latest line of reasoning, muted, on one line beside its "Thinking…" label |
| `tutor-activity-item-{id}` | an openable item under an open row: one of the student's own documents (`{id}` = document id; opens `material:{id}` beside the chat) or the artifact the turn made (`{id}` = its `tutor_artifacts` id). Class material a passage came from, and a concept with its mastery, are listed, never a button |
| `tutor-thinking` | the live "Thinking…" row (`role="status"`, a small moving mark) while the tutor works and before its first word, a chat's first message included (its start streams); hidden while a trail row is running (that row carries the mark) |
| `tutor-topbar` | the session's one slim bar (`learn/tutor/SessionTopBar.tsx`, boards 3 and 11; `data-kind` = plan / chat / session): on the left a breadcrumb (`nav` named "Breadcrumb", `›` separators hidden from screen readers; owner, 2026-12-06): the course (`tutor-crumb-course`, opens the course page), in a plan session the plan's title (plain text, shrinks first), then the kind pill (`tutor-session-kind`; not in a plan session beside its sidebar) and the title (`tutor-session-title`, the h1). A plan session beside its sidebar reads "CS101 › Midterm 2": the plan's title is the current segment (`aria-current="page"`) and the session's h1 is screen-reader only, folded or not; Artifacts (`tutor-panel-toggle`) and Wrap up (`loop-close-button`) on the right, or a chat's ⋯ menu only (a chat has no Artifacts button: its artifacts are "Open beside" cards in its log, `artifact-card-{id}`) |
| `tutor-session-kind` | the bar's pill, `data-kind` = `plan` (forest, "Plan") or `chat` (outlined, "Chat"); absent for an older plan-less session |
| `tutor-session-title` | the bar's h1, the breadcrumb's last segment (`aria-current="page"` when shown): a chat's title; a plan session's "Session 3 of 4", screen-reader only beside the plan sidebar (open or folded), shown after the plan's title and the Plan pill without it (a phone); a finished session opened from the sidebar names its own n; while a switch brings another session it is already that session's (the row picked names it from the click, never "Tutor") |
| `tutor-conversation-loading` | a switch's skeleton (`learn/tutor/ConversationSkeleton.tsx`, `role="status"` "Loading the conversation"; owner, 2026-12-07): from the click until the picked session's messages are here, in the log of a live session (the composer stays, disabled) or alone in the column for a transcript on its way (no composer), and while the plan sidebar's switch waits for its session |
| `tutor-chat-menu` | a chat's ⋯ in the session bar (`learn/tutor/ChatParts.tsx`, a `ui/Menu`): `tutor-chat-rename` (a dialog: the field `tutor-chat-name`, `tutor-chat-rename-save`, `tutor-chat-rename-cancel`) and `tutor-chat-delete` (asked again: `tutor-chat-delete-confirm`, `tutor-chat-delete-cancel`) |
| `tutor-chat-plan-line` / `tutor-chat-practice` | under a chat's log when the concept it is about is in the course's active plan's next session: "<Concept> is on today's plan. Practice it there ›" (starts that plan session) |
| `tutor-quick-check-counts` | under a chat's answered quick check: "✓ Counts toward <concept>." |
| `loop-check-skip` | a chat's quick check's Skip, a bare text action in the composer's foot while the check is open (`/chat/check/skip`: closed with no grade) |
| `artifact-card-{artifactId}` | an artifact as a card in the log; a chat's own artifacts (`beside`, board 6) read "<kind> / title / what is in it" and "Open beside ›". One the student asked for in a chat or a plan session (docs/design/tutor-artifacts-in-chat.md; `learn/tutor/useChatArtifacts.tsx`) sits under the tutor's reply of that turn, and again there after a reload (placed by `created_at`); `{artifactId}` is the pane's id: `made:<row id>`, or `cards:<topic>` for a deck |
| `artifact-making` | while an asked-for artifact is made (the turn's `progress` step `artifact`): "Making a cheat sheet…" under the student's message, `data-kind` = the component (`sheet` / `example` / `trace` / `diagram` / `flashcards` / `practice`); gone once it is made (its card replaces it) or the turn ends. A failure shows nothing more: the reply says why |
| `artifact-ask` / `artifact-ask-{kind}` | a "which one?" reply's choices (the student asked for "something"): one chip per component under the reply, labelled with its name; a pick sends "Make me a <name>" (+ " on <topic>" the asking message named). Shown while that reply is the latest message. Not the pane's "Ask Clov" chips (`artifact-ask-{index}` in `artifact-pane-ask`) |
| `chat-practice` | a practice set made in a chat, taken right under the reply that made it (`tutor/inChat/ChatArtifacts.tsx`; `data-artifact-id` = the stored row). Inside: `chat-quiz-offer` / `chat-quiz-start` (an older set not started), `chat-quiz-reading` (its quiz being read back after a reload), or the run `chat-quiz` |
| `chat-quiz` | a quiz in the conversation (`tutor/inChat/ChatQuiz.tsx`), `data-mode` `practice` / `exam`, `data-phase` (`done` once summarised): `chat-quiz-writing` while its questions are written, the open question `chat-quiz-question` (`data-index`, `data-format`; options `chat-quiz-option-{letter}`, `chat-quiz-confidence-*`, `chat-quiz-submit`; a written one has none: it is answered in `tutor-input`), each answered one `chat-quiz-record` (its quiet verdict `chat-quiz-verdict`, `data-correct`; a written answer `chat-quiz-written`), `chat-quiz-scoring`, `chat-quiz-error` (with `chat-quiz-retry`), and the summary `chat-quiz-summary` with `chat-quiz-review` ("Review in Quiz") |
| `chat-exam` | a plan's practice exam in the check-in's place (`tutor/inChat/ChatExam.tsx`): a `chat-quiz` with `data-mode="exam"`, then `chat-exam-next` ("See your plan") |
| `chat-cards` / `chat-cards-all` | a deck's new cards made in a chat, in Flashcards' review (`flashcards-review-embedded`) under the reply; "Open the whole deck" opens the deck beside the chat |
| `plan-sidebar` | a plan session's own sidebar (`learn/tutor/PlanSidebar.tsx`, board 13) in place of the Tutor sidebar; `data-folded="true"` while an artifact is open beside the session (board 4's icon rail). Holds `plan-sidebar-back` ("‹ Tutor", back to the Tutor's home, owner 2026-12-06: the bar's breadcrumb goes to the course; an icon named "Back to Tutor" in the rail), the plan's name as its `h2`, right under the title `plan-sidebar-progress`, one quiet line, "2 of 6 concepts ready · Session 3 of 4" (owner, 2026-12-06: it was the foot; no ring, bar, dots or legend, as the session rows' dots already show the concepts), then the sessions as a timeline (`plan-sidebar-session-{index}` per plan session, then `plan-sidebar-exam`). The rail is back and today's marks only (no readiness). No minutes anywhere (owner, 2026-12-06). The Tutor sidebar's width (`SIDEBAR_W`, `tutor-sidebar`'s `w-63`), not resizable (owner, 2026-12-06): no splitter. No "Details" (owner, 2026-12-06): Today's plan opens from the pane's list or its card in the chat |
| `plan-sidebar-dots` | a plan sidebar row's concepts (not the raised one): a dot per named concept in its level's colour (filled once started, a ring for Not started), the levels in words for screen readers and as its `title` ("1 Proficient, 2 Not started"); the row also says "3 concepts". A concept the graph has no name for is left out |
| `plan-sidebar-exam` | the plan sidebar timeline's end, for an exam or assignment with a day: a diamond, its title and its countdown (no date) by the local day ("in 8 days", "tomorrow", "today", "2 days ago"); screen readers hear "Exam: Midterm 2, in 8 days" |
| `plan-sidebar-session-{index}` | one plan session's row on the timeline (its node on the rail at the left edge: done ✓, today's ◉, later ○; the rail is forest down from each session done; no days, no "today", no minutes: owner, 2026-12-06). Not the one shown: `data-state` `done` / `today` / `todo`, its button `plan-sidebar-open-{index}` (a done one opens its conversation read-only; today's goes back to it, or starts it from a transcript; a later one shows what it covers). The one shown: `data-state="current"`, `aria-current="step"`, raised (the expanded row: no card and no mark beside it), its concepts listed with their mastery rings (no tick) and levels in words, `data-view` = `live` (today's concepts as `tutor-plan-pill-{nodeId}`), `transcript` (a finished session open read-only: its date and concepts) or `preview` (a later one: its concepts and `plan-sidebar-start-{index}`, "Start session n now", which starts it early). The rows sit in one list named "Sessions" (no heading). A click raises the clicked row at once; while that session loads the conversation area is empty (no `tutor-input`), so wait for `loop-readonly-transcript` or `loop-phase`'s `data-session-id`. Switching, the old row's concepts fold away as the new row's open (still in the DOM for a moment); reduced motion swaps them at once |
| `plan-sidebar-row-{nodeId}` | the button inside one of today's concepts in `plan-sidebar`, when the host takes a click |
| `tutor-session-map` | the session panel's knowledge map (`learn/tutor/SessionMap.tsx`): fixed mastery colours, no zoom buttons; it frames its nodes until the student zooms or pans it, and re-frames on a double-click or a new node set |
| `tutor-map-key` | the map's key under it: four mastery tier swatches plus the W3.2 “Practiced” outline row |
| `tutor-map-key-practiced` | legend row: solid outline = practiced this session (orthogonal to mastery fill) |
| `tutor-map-practiced-{nodeId}` | solid practiced outline on a concept in the session map (`KnowledgeGraph2D`) |
| `tutor-map-error` | in place of the session panel's map when the knowledge map failed to load: "Couldn't load …" with Try again (#866 Z63) |
| `tutor-drawer` / `tutor-drawer-scrim` | on a phone, the sidebar or session panel as a modal drawer (`learn/tutor/TutorDrawer.tsx`, `role="dialog"`, `aria-modal`) and its scrim (a click closes it) |
| `tutor-recents-error` / `tutor-course-sessions-error` / `tutor-course-materials-error` | a failed sessions or materials read: "Couldn't load …" with Try again (the sidebar's chats: `tutor-recents-retry`) — never an empty state |
| `tutor-course-sessions-count` | the course page's session count; after a failed read "Not loaded" (or "At least N" for the sessions that did load), never "0 sessions" |
| `tutor-course-concepts-error` | the course page's concept count when the map failed to load: "Couldn't load …" with Try again, never "0 concepts" (#866 Z63) |
| `tutor-crumb-course` | the session bar breadcrumb's first segment, "{course code}" (a bare text button; opens the course page) |
| `tutor-panel-hide` / `tutor-panel-toggle` | hide the session panel (its head) / the header's "Artifacts · n" button, `aria-pressed` while the panel shows (toggles it); plan and plan-less sessions only. In a chat, hiding the pane hands focus back to the artifact card that opened it (else the composer) |
| `tutor-side-slide` | the desktop chat history sidebar's sliding wrapper (`tutor/Presence.tsx`, lib/motion `collapseX`): opens from 0 width and slides shut; the sidebar stays mounted until it has (wait for `tutor-sidebar` to go). Skipped in test-mode builds |
| `tutor-side-switch` | the sidebar column inside `tutor-side-slide` (`tutor/SidebarSwitch.tsx`): `data-pane` `tutor` / `plan`. Going into a plan session and back out, the two are one width (nothing tweens), and the outgoing one fades out and the incoming one fades and rises in (wait for the outgoing `tutor-sidebar` / `plan-sidebar` to go). Reduced motion: an instant swap. Skipped in test-mode builds |
| `artifact-pane-view` | the pane's current view (`artifacts/PaneSwap.tsx`): re-keyed as an artifact opens (slides in from the right) and the list comes back (from the left) |
| `tutor-panel-window` | the artifacts window (`chat/ArtifactWindow.tsx`), where an artifact opens from the session, the course page and the home (one shared, remembered width: `tutor/panelWidth.ts` `usePanelSize`). Beside the page: on a computer with the side nav it renders (portal, `components/ShellAside.tsx`) into ShellFrame's `[data-shell-aside]` slot to the right of `[data-shell-panel]`, on the nav's colour, popping out of the page's right edge; holds `tutor-panel-resize` and `artifact-pane`. It slides open from 0 width and shut again (closing keeps it mounted until it has; skipped in test-mode builds). Absent on phones, where the panel stays inside the page. Not a descendant of `app-shell`/`loop-phase`: locate the pane from `page`. Full screen hides `[data-shell-panel]` (the page stays mounted) |
| `tutor-panel-resize` | the gap between the conversation and the session panel (`tutor/PanelResizer.tsx`): a vertical `separator`, `aria-valuenow` = the panel's width in px, `aria-controls` = the pane; drag, ←/→ (Shift ×4), Home/End, Enter or double-click resets; the width is remembered per browser (`tutor/panelWidth.ts`). Absent while the pane is full screen; `data-dragging` during a drag |
| `tutor-key-idea` | the tutor turn's "Key idea:" paragraph, shown as the labelled key-idea block (`ChatPanel`'s `splitKeyIdea`) |
| `chat-footer` | `ChatPanel`'s `tail`, inside the log: the open check-in question, the plan turn, the actions between checks, the wrap-up. A check card sits under the turn that posed it and stays there once answered (`loop-check-card` `data-answered="true"`); a written answer is typed in the composer (`tutor-input`) |
| `loop-sessions-error` | `GET /sessions` (or a read-only resume) failed |
| `loop-sessions-retry` | retry — never falls through to a new session or probe |
| `loop-no-course` | the student has no enrolled course |
| `loop-no-course-link` | the link inside `loop-no-course` to the Dashboard, where courses are added (#866 Z61) |
| `loop-start-error` | a new session could not start (a 429 or an error on `/start-session`) — never an empty probe |
| `loop-start-retry` | retry the start |
| `loop-start-crisis` | `/start-session` answered with the crisis-support card (no session was opened); the card's `crisis-support-dismiss` starts a fresh session on the course (docs/safety/crisis-support.md) |
| `loop-topic-offer` | a bare `?topic=` deep link (no `?note=`, no `?concept=`) arrived while a session is open: the session resumed, the topic is offered (`loop-topic-start`). A `?concept=` link opens New plan with that concept picked; a `?note=` link (Send to tutor) starts a chat; a `?milestone=` link opens New plan with that exam picked |
| `loop-topic-start` | "Learn <topic>": a plan-less session on the `?topic=` link's topic (wraps up the open plan-less session first, never a chat or a plan's; the offer says so) |
| `loop-readonly-transcript` | a session shown read-only (a `?resume=` of one that is not open, or a finished plan session opened from `plan-sidebar`), drawn by the live log (`ChatPanel`, markdown as the loop draws it); its bar in the composer's place is `tutor-readonly-footer` |
| `tutor-readonly-footer` | the read-only bar (`ReadOnlyBar` in `learn/ReadOnlyTranscript.tsx`) in the composer's place: a reopened session's, and a live session's the moment it is wrapped up (no composer from then on). "Read-only", what the session is (`loop-readonly-lede`: "This session is wrapped up. Start a new one to keep learning.", a plan session's "Session n of <plan>, done.", a reopened one's "“<topic>” — an earlier session. …") and its one action |
| `loop-readonly-new-session` | the read-only bar's one action: "New session"; a finished plan session's "Back to session n" when reopened, and on its wrap-up the plan's next session ("Start session n" / "Continue session n", "Back to the course" when none is left) |
| `tutor-note` | what the session says about itself, as a tutor turn in the log (`learn/tutor/sessionNotes.tsx`; owner 2026-12-05: no notice box over the conversation). Each is said ONCE, under the message that was latest when it arose, stays there as history, and is announced by the log's live region (`tutor-messages`, spec §13 A135); its actions show only while it still applies. None is drawn once the session is wrapped up (they were about the lesson as it ran; the wrap-up carries the goal's named prerequisites itself, `loop-close-goal`). The goal note is said only when it can name what it is about (an unnamed prerequisite says nothing). Its bubble is one of `loop-budget-paused`, `loop-topic-offer`, `loop-practice-unavailable`, `loop-goal-progress`, `loop-no-check-items`, `loop-preparing-items` (waits while a crisis card is the latest reply). A course-files outage (spec §13 A128) is the turn's own activity row, "Couldn't reach your course files" (`tutor-activity-row-passages`), not a note |
| `loop-budget-paused` | the budget pause (a `tutor-note`, or on the failed-start card) (A20/A26/A39); `role="status"`, `data-reset-at` (ISO or empty), `data-session-capped` (`true`: "paused for this session", no reset time); when the 429 or `budget` notice says `pause_novice`, it says checks on concepts the student is just starting are paused too, and a "Check me" that met that pause says so beside the button (#866 K35) |
| `loop-no-check-items` | "No check items for this course yet" (A23) |
| `loop-tree-link` | link to `/tree` (`?node=<id>` once a `learner_state` event names the concept): the session panel's "Open map", or "Map" in the TopBar on a phone; absent while `hide_tree` hides the Tree |
| `loop-rail` | the session panel, "Today's session" (wide screens only): the plan (the approved one from `/status` after a reload), optional `session-plan-deps` when kept `prereq_edges` are non-empty, a skill meter per concept, due review (`tutor-panel-review`) and the knowledge map; the tree link sits in the TopBar on narrow screens |
| `loop-verdict` | a graded answer's verdict: quiet lines inside the tutor's feedback turn (`ChatPanel` `turnFoot`, `tutor/checkRecords.tsx`; its own turn only when no tutor turn followed the answer); `data-verdict` = correct / not_yet / idk. On a correct verdict `data-credit` = `full` / `partial` / `none`, the weight the answer's evidence was journaled at (#866 K07; absent from an older server); a partial one names what reduced it (the response's `credit_reasons`: a hint, a same-session re-check, a low-confidence grade, a multi-concept item) |
| `loop-verdict-title` / `loop-verdict-credit` / `loop-verdict-skill` / `loop-verdict-sure` | (`learn/verdict/VerdictCard.tsx`, muted text, no chip): the title is "Right", "Partly right" (partial credit) or "Not quite"; then "{concept}: " and the level (the skill span holds the level alone: "Developing", "Developing, a little higher"); then at most one line ("You used a hint, so this counts half toward {concept}. …", or after a confident miss "You were sure about this one, so take a moment with it."); a chat's adds `tutor-quick-check-counts` |
| `tutor-attach` | the composer's "+", a quiet round button at the left of the card's foot (the chat composer, and the Tutor home's and course page's `chat-home-box`): opens `tutor-attach-menu`. Absent while `hide_library` hides the Library, and while the composer answers an open check (an answer carries no files; the check's Hint stands there) |
| `tutor-attach-menu` | the "+" popover (`chat/AttachPicker.tsx`, `ui/Popover`, a `dialog`; never a menu, which may hold no search field): a search field (`tutor-attach-search`), the student's Library files as a multi-select `listbox` ("Your files"; the course's, with no course every file, grouped by course), at most five picked; `tutor-attach-empty` in the list's place when none is listed (loading, none in the course, none matching). Keys: Down from the field into the list, Up/Down/Home/End move, Space/Enter pick, a letter searches, Tab to Upload a file, Escape closes it back on "+" |
| `tutor-attach-file-{id}` | one file in the list, an `option` (`aria-selected` while picked; the list's one tab stop is the last one focused): a box, the file glyph, its name (truncated, the whole name in its tooltip) and, grouped, its course. Picking it keeps the popover open; past five the rest are `aria-disabled` |
| `tutor-attach-upload` | the popover's last control, "Upload a file": a link to the Library (`/library`) |
| `tutor-attached` / `tutor-attached-{id}` | the picked files as chips above the field inside the composer's card, each with a Remove ("Remove <name>") ×; sent with the message (`document_ids`) and cleared |
| `tutor-sent-files` / `tutor-sent-file-{id}` | the files a student's message carried, small chips under their bubble; after a reload too (the session read's `attachments`) |
| `loop-learner-state` | a hidden state hook (no visible chip since the Tutor redesign's subtract pass): the current concept's belief; `data-node-id`, `data-p-known`, `data-band` (present, empty, before any event) |
| `loop-probe-item` | a check-in question card; `data-question-hash`, `data-difficulty`; an answered one stays in the conversation as the record with `data-answered="true"` (the live question is the one without it) |
| `loop-probe-input` | a written probe answer's textarea, only where the card takes it itself; in the Tutor a written check-in answer is typed in the composer (`tutor-input`, described by the open question `#loop-open-question`) and sent with `tutor-send` |
| `loop-probe-options` | the options' radio group (`role="radiogroup"`, named by the question; spec §13 A135): one tab stop, the arrow keys move and choose, Home / End choose the ends |
| `loop-probe-option-{letter}` | one served `mc_reason` option (stored order; never marked correct, A22); `role="radio"`, named "{letter}. {text}" |
| `loop-probe-confidence` | the optional "How sure?" radio group on the probe card (spec §13 A127; `role="radiogroup"`, labelled by its question): one tab stop, arrow keys move and choose; nothing chosen = nothing sent |
| `loop-probe-confidence-{guessing,fairly_sure,sure}` | one level (`role="radio"`, `aria-checked`); a chosen one rides `/probe/answer` as `confidence` (never with an idk) |
| `loop-probe-submit` | submit the probe answer (`/probe/answer`) |
| `loop-probe-idk` | "I don't know" (submits `idk: true`, no answer text) |
| `loop-probe-retry` | the next probe item failed to load — retry (`/probe/next`, same session) |
| `tutor-plan-pill-{nodeId}` | one of today's concepts in a plan session's `plan-sidebar` (a row, or an icon in the folded rail): `data-state` `done` / `current` / `todo` / `checking`, `aria-current="step"` on the current one. The plan's rows are also `artifact-plan-{nodeId}` in the plan artifact the pane opens. (The pills under the old header are gone with it.) |
| `loop-plan-retry` | the plan failed to load — retry (`GET /plan`) |
| `loop-plan-approve` | approve the plan (`/plan/approve`, the proposed ids in order) |
| `loop-plan-v2` / `loop-plan-intro` | (`learn/plan/PlanV2.tsx`): the rebuilt check-in result and plan, and the tutor's one line built from it ("Thanks. You have a head start on Stacks. You're just getting started on Hash tables. Collision resolution is new to you. Here's where you're starting and what I suggest for today."; "Building your plan…" until GET /plan lands), which takes focus. `loop-plan-starting` ("Where you're starting") holds `loop-plan-start-{nodeId}` per concept the check-in covered, `data-level` the ladder band (`not_started` / `novice` / `develop` / `profic`) from GET /plan's `starting`, never the prior. The plan rows keep `loop-plan-concept-{nodeId}` and `loop-plan-kind-{nodeId}` ("New, after Hash tables" when a planned prerequisite comes first; no `loop-plan-reason-*`, no `loop-plan-deps`). `loop-set-goal` moves into the plan beside `loop-plan-approve` as "Change the plan" / "Set goal" (the one name of the goal editor: Today's plan has no button of its own) (the header's copy steps aside in the plan phase) |
| `review-scope` / `review-scope-{courseId\|all}` / `review-progress` / `retention-title` | (`learn/review/ReviewHead.tsx`, inside `review-due-panel`, which is headed "Review"): the course chips (a radiogroup named "Course", "All courses" first; shown with more than one course), the item's place ("3 of 9") while an item is on screen, and no `review-budget`. `retention-title` is the retention check's heading: "Retention check ready for {course}" when one is due for the course it shows, else "Retention check" |
| `study-reviews` / `study-rail-review` / `study-rail-retention` | (`learn/review/RailReviews.tsx`, in the Study hub's rail under Quick Reviews): the two rows that open the review queue (`study-rail-review-count`, "7 due", when reviews are due) and the retention check (`study-rail-retention-ready` when one is due) in the hub's modal (a `role="dialog"` named "Review" / "Retention check"); with the flag off `study-reviews` is the pair of cards under the hub's header |
| `loop-messages` | the teach/check/feedback chat container (wraps `ChatPanel`) |
| `loop-check-me` | "Check me": a plan session's posts `/check/next` when no item is current (A27); a chat's, "Check me on <concept>", posts `/chat/check` on the concept the chat is about (its status's `focus_node_id`, else the course concept its latest turns name) and is absent when it names none, until `GET /checkable` (read after the chat's status) lists that concept, and when that read fails. It sits in `loop-turn-actions` |
| `loop-turn-actions` | `TeachActions` (`learn/TeachActions.tsx`): quiet icon+text actions under the latest tutor turn, only when they apply: `loop-continue` (after a graded answer), `loop-check-me`, `loop-explain-again`. Never in the composer |
| `tutor-composer` | the composer under the log (`ChatPanel` `ChatInputBar`): no band of its own, it holds the conversation column's side padding (`CHAT_COLUMN`) and the fade over the log's foot; inside, its note, then the rounded card (`ComposerFrames.tsx`: the auto-growing field, then `tutor-attach` … `tutor-send`), which is `loop-answer-box` while a written check is open |
| `loop-answer-box` | the composer's own card while it answers an open written check (`ChatPanel` `answer`): the same field (`tutor-input`, named "Your answer", placeholder "Answer the check…") and round `tutor-send` (Enter sends), with the check's Hint (`loop-hint-button`: its cost "Uses half the credit" in its tooltip and accessible description) and a chat's Skip as bare text where "+" sits. `data-graded="true"` a plan session's check, `"false"` a chat's quick check (a state hook: nothing on screen says Graded) |
| `loop-check-prompt` | a check's question (`check.prompt`, A17/A27); `data-question-hash`, `data-format`. Its turn is `loop-check-card`: a tutor turn (no box) under a quiet label "Check · <concept>" (an h2, the activity trail's style; "· Half credit" / "· No credit" once a hint is taken, `question-credit`), then a multiple-choice check's options and row, and the hints taken. Answered, the turn stays in the conversation as the record (`data-answered="true"`; the log's pose row stays hidden), so the open check is the turn without that mark; its verdict `loop-verdict` is in the feedback turn |
| `loop-materials-grounded` | W4.3: calm "Grounded in your materials" status under a teach/opener assistant turn when the server sent `materials_grounded: true` (passages in the prompt); `title` / `aria-label` explain course-material grounding (never a cite list) |
| `loop-figure-withheld` | W4.1a: honest empty figure slot when pose carries `figure.status === "withheld"` (visual surface, no drawable asset yet); never invents SVG client-side |
| `loop-attempt-input` | a written check answer's textarea, only where the card takes it itself; in the Tutor a written check answer is typed in the composer (`tutor-input`, described by the open question `#loop-open-question`), sent with `tutor-send`, and what is typed there is the attempt a Hint records |
| `loop-attempt-options` | the attempt box's options radio group, as `loop-probe-options` |
| `loop-attempt-option-{letter}` | one served `mc_reason` option in the attempt box |
| `loop-check-confidence` | the optional "How sure?" radio group on the check card (spec §13 A127), as `loop-probe-confidence`; it never holds up `loop-attempt-submit` |
| `loop-check-confidence-{guessing,fairly_sure,sure}` | one level; a chosen one rides `/check/answer/stream` as `confidence` (never with an idk) |
| `loop-attempt-submit` | submit the attempt to `/check/answer/stream` (never a chat turn, A16) |
| `loop-attempt-idk` | "I don't know" in the attempt box (`idk: true`) |
| `loop-hint-button` | request a hint: records the draft as an attempt (`/step/attempt`), moves the rung (`/hint`), then fetches the hint turn (`/action`) |
| `loop-hint-denied` | denial line; `data-reason` = `no_genuine_attempt` / `too_soon` (a written attempt time alone kept from counting yet: /step/attempt's `wait_s`, #866 K32) / `dwell` / `ceiling` / `h6_gate` (never lifts on this item) / `h6_attempt` (an H6 gate another genuine try lifts: /hint's `lifts: "attempt"`) / `no_active_item` |
| `loop-hint-reply` | the hint turn's text when allowed |
| `loop-hint-ladder` | (`learn/question/HintLadder.tsx`): the hints taken on the question, stacked, each `li` with `data-rung`; "Hint 1.", "Hint 2.", "Worked steps." (H4+). The latest step is `loop-hint-reply`, the earlier ones `loop-hint-step-{i}`. The button names the next step ("Hint 2", "Show worked steps") or, locked for time alone, counts down ("Hint in 0:30", `aria-disabled`) |
| `loop-prequestion` | spec §13 A138 (`PrequestionCard.tsx`): the ungraded guess that opens a teaching segment — a `QuestionCard` with `data-graded="false"` whose meta line (its heading) is "Not graded"; a region named by its heading, in place of the Continue / Check me row; `data-question-hash`, `data-format` (`mc_reason` / `free`), `data-difficulty`, `data-answered` (`true`: the guess is saved and its explanation is owed — a resume) |
| `loop-prequestion-prompt` | the guess's question (names the options' radio group, describes the guess box) |
| `loop-prequestion-options` / `loop-prequestion-option-{letter}` | the multiple-choice guess: a radio group named by the question (spec §13 A135; never marked correct, A22) and one option, "{letter}. {text}" |
| `loop-prequestion-reason` | the optional one-line "Why?" beside a multiple-choice guess |
| `loop-prequestion-input` | the typed guess (a free item) |
| `loop-prequestion-submit` | "Save guess": posts `/prequestion/answer/stream` — the guess, then in the same stream the explanation turn (the answer first, from code); nothing is graded |
| `loop-prequestion-no-idea` | "No idea": the same stream with `no_idea: true` and no guess — no penalty |
| `loop-prequestion-explain` | "Show the explanation" in the `data-answered` state: the same stream again (the saved guess stands) |
| `loop-self-explain` | spec §13 A139 (`SelfExplainCard.tsx`): the "why does this follow?" prompt — inside the check card under a worked-example or solution hint, or in place of the Continue / Check me row after feedback; `data-juncture` (`worked_example` / `released_solution` / `first_correct`), `data-prompt-id` |
| `loop-self-explain-prompt` | the prompt (the turn's own last line; it describes the reply box) |
| `loop-self-explain-input` | the reply box (after feedback, lost focus moves here) |
| `loop-self-explain-send` | "Send": posts `/self-explain` with the reply — stored for diagnosis only, never graded |
| `loop-self-explain-skip` | "Skip": posts `/self-explain` with `skip: true` |
| `loop-self-explain-saved` | "Saved — thanks." in a polite live region that is always on the page (cleared by the next turn) |
| `loop-continue` | "Continue" after feedback — sends the next chat turn; disabled while `loop-feedback-dwell` is showing (W2.5 hypercorrection). It names the plan's next concept ("Next: {concept}") and counts the hold down on itself ("Continue in 0:06"); `loop-feedback-dwell` is then not shown (the verdict card says why) |
| `loop-feedback-dwell` | W2.5 status line while Continue / probe Next / review Next waits after a high-confidence wrong (`feedback_dwell_ms` from the grade) |
| `loop-close-button` | end the session (`/close`; teach/check/feedback only) |
| `loop-close-summary` | the wrap-up's lead: what moved ("Nice work. Hash tables moved up to Developing.", "Everything held steady or went up a little.", or with nothing answered "You didn't answer any questions this session, so your progress stays where it was."), then "The full summary is below." only when the summary's card (`artifact-card-summary`) is in the turn |
| `loop-close-if-then` | the stored if-then plan, "One thing to try next time: …" (rendered only when non-empty) |
| `loop-close-goal` | the goal's unresolved prerequisites, by name, carried over from the lesson ("Your goal needs practice on Recursion and Stacks first."); absent when none can be named |
| `loop-close-rating` | the wrap-up's "How was that session?", the last lines of its turn (paced: once per session, `lib/feedbackPacing.ts`); the 1–4 scale is main's four boxes (`SessionRatingScale`: the digit shown, the word its name), `loop-close-rating-{1..4}` |
| `loop-close-rating-sent` | the thanks line once the feedback is sent |
| `loop-close-note` | a session found closed elsewhere (a 409 `this session is closed`) whose stored close could not be read: the tutor's note, which takes focus; the read-only bar carries the way on |
| `loop-wrapup-v2` / `loop-close-headline` | (`learn/wrapup/WrapUpV2.tsx`): the wrap-up, ONE tutor turn after the lesson, spaced inside as any turn is (lead, summary card, next time, goal line, rating); the headline wraps the lead and takes focus. It has no way on of its own: that is the read-only bar's (`loop-readonly-new-session`) |
| `loop-practice-quiz-link` / `loop-practice-refresh` | the practice-unavailable note's actions: Quiz this concept, and "Check for new questions" (while the concepts are still out of questions and a check can be asked for) |
| `due-reviews-flashcards` | Study Hub Quick / Due Reviews primary link, "Review" (the concepts' flashcards), inside the list the row opens: the row is a disclosure (`aria-expanded`; a click or Enter opens it, Escape or a click outside closes it), never a hover pop-up |
| `due-reviews-quiz` | Study Hub Due Reviews secondary link; label "Practice what's due" (W3.3b); omitted while `hide_quiz` / flags off |
| `focus-learn` | Study Hub Focus "Learn"; omitted while `hide_tutor` |

`loop-hint-offer` was removed in the PKG-13 fix round: PKG-07 sends `hint_offer`
on the FEEDBACK turn, after the item closed, so the affordance (inside the check
card) could never render, and a hint then has no item (`/hint` → `no_active_item`).
Where a novice offer should live is PKG-07's open question (HANDOFF-13).

### `chat` / `artifact`

Added with the chat-first Tutor (once behind `tutor_chat`; always on since 2026-11-30). Owner: `frontend/src/components/learn/chat/`.
Each fixed id below; `{…}` ids are suffixed with the item's own id.

| testid | element |
| --- | --- |
| `chat-home` | New session's column (`ChatHome.tsx`) |
| `chat-home-box` / `-input` / `-course` / `-send` | its message box (the composer's rounded card, `MessageBox`), the auto-growing textarea, the course it starts in (a click moves to the next course), and the round arrow-up send (`aria-disabled` until there is text; what is typed starts a chat: its first message, answered with the start) |
| `chat-suggestions`, `chat-suggest-{intent}` | the starts under the box (`intentsFor`'s ids: `prepare` "Prepare for <exam>", `concept` "Learn <concept>"; each opens New plan with it picked, a concept as My own pick); `chat-home-recent-artifacts` is the Recent artifacts card under them |
| `chat-course` | the course page, board 1 of the Tutor plans design (`ChatCourse.tsx`; `data-course-id`): on the left the head, the ask box (full width), the Plan, then Chats (two fifths) beside Artifacts (three fifths; stacked, Artifacts first, when the column is narrow); on the right, from the top of the page, Recent concepts (only once a concept of the course has a level above Not started) then Course files (stacked under the left column when the page is narrow) |
| `chat-course-head` / `chat-course-code` / `chat-course-name` | the head (`course/CourseHead.tsx`, the left column's): the name as the `h1`, the course's label at the row's right end: its dot and code, not a menu (the sidebar switches courses) |
| `chat-course-files`, `chat-course-file-{documentId}`, `chat-course-files-all` | Course files (`course/CourseFiles.tsx`, under Recent concepts): the course's uploaded materials, five at most (the file glyph, the name with the whole name as its tooltip, its pages or category); a file opens in the artifacts pane as the `material` kind; "All" (the library icon) is the Library, absent while `hide_library` (the files are still listed) |
| `chat-course-chats`, `chat-course-session-{sessionId}` | Chats: every session of the course no plan runs (chats and older plan-less sessions) — rows (title, day, one-line summary), one row; the full-width ask box at the top of the main column (above the plan), under its own "Start a chat" title, is `chat-home-box` (`-input`, `-send`) and starts a chat |
| `chat-course-artifact-rows`, `chat-course-artifact-{artifactId}`, `chat-course-all-artifacts` | Artifacts: two rows of the Tutor home's tiles (`ArtifactTile`, its button `artifact-row-{artifactId}`) in an auto-fill grid of at most four columns (so eight at most), one tile's cell (its tile opens it in the pane), All N |
| `chat-course-concepts`, `chat-course-ready-{nodeId}`, `chat-course-all-concepts` | Recent concepts, about the course (never the plan), absent (link included) until a concept of the course is studied (a level above Not started; owner 2026-12-06), so Course files moves up: five tiles at most in the Study roadmap's column, the ones studied most recently; a concept's tile (starts a session on it); "All N concepts" in the section head, with the Study icon (the Study page on this course; the map while Study is hidden) |
| `chat-course-{sessions,concepts,materials}-error` | a failed read, with its retry (`materials` is in Course files) |
| `plan-section` | the course page's Plan section (`course/CoursePlan.tsx`) |
| `plan-card`, `plan-title`, `plan-line` | the active plan's card (`course/PlanCard.tsx`; `data-plan-id`; white, never a gradient), its target, "about M min each" (the timeline names the exam and lists the sessions) beside it on one row, ending in `plan-today-chip` |
| `plan-today`, `plan-today-chip`, `plan-today-concept-{nodeId}`, `plan-start`, `plan-start-error` | the next session: its chip ("Today · session 3 of 4", at the end of the title row), its panel of concepts (tiles, three to a row on a wide card), Start (or Continue, once its tutor session is open) session N, a refused start. The left side is as tall as the card: the title stays at its top and Start at its bottom, any spare height between the tiles and Start |
| `plan-toward`, `plan-ready` | the plan's readiness side (no visible heading; "Toward the exam" is its accessible name only): N of M ready, the readiness squares (no legend: the squares' picture is labelled with every level's count), the session timeline |
| `plan-finished`, `plan-finished-{planId}` | "N finished in <course>" and one ended plan (opens Plans) |
| `plan-empty`, `plan-empty-new`, `plan-loading`, `plan-error` | no plan yet (with New plan), loading, a failed read |
| `plan-segments`, `plan-readiness` | shared parts (`learn/plans/parts/`): the session bar with its caption, the readiness squares (+ legend, except on the course page's plan card and Plans' cards) |
| `plans-page`, `plans-filter` / `plans-filter-{all,courseId}`, `plans-new` | Plans (board 10, `plans/PlansPage.tsx`): the course filter, New plan (for the filtered course, else the Tutor's) |
| `plans-active`, `plans-active-{planId}` (`data-now` on the one with a session today), `plans-start-{planId}`, `plans-start-error-{planId}`, `plans-open-{planId}`, `plans-course-`/`plans-readiness-`/`plans-ready-`/`plans-segments-{planId}` | In progress: a plan's card, its start (Start session N / Start early / Continue session N), a refused start or Open, Open (goes into the plan: its next session, started or resumed), and its parts |
| `plans-finished`, `plans-ended-{planId}`, `plans-ended-course-{planId}`, `plans-ended-readiness-{planId}` | Finished: one finished or stopped plan's row (its whole summary; it opens nothing) |
| `plans-loading`, `plans-failed`, `plans-empty` / `plans-empty-new`, `plans-none` | loading, a failed read, no plans at all, a filter with none |
| `new-plan`, `new-plan-loading`, `new-plan-load-failed` | New plan (board 9, `plans/NewPlan.tsx`): as wide as the course page (`COURSE_GUTTER`, its main column + aside grid), four numbered steps (1 Studying for, 2 Concepts, 3 Sessions, 4 Anything else?) beside a sticky "Your plan"; loading, a failed options read |
| `new-plan-targets`, `new-plan-target-{kind}-{refId}` / `new-plan-target-{course,custom}`, `new-plan-target-tag` | Step 1, Studying for (a radiogroup of cards filling the column), one option card, the "Next exam" tag |
| `new-plan-concepts-caption`, `new-plan-select-all`, `new-plan-clear-all`, `new-plan-column`, `new-plan-concept-{nodeId}` (`aria-pressed`, `data-needed`), `new-plan-search`, `new-plan-search-{nodeId}` | Step 2, Concepts: the head's hint ("What they build on is added for you"), its Select all (Clear all once every concept is in) and search (a match shows under the head), a roadmap group (its name, bar and count over a grid of tiles), a concept tile (a tap drops any selected one, a "Needed first" prerequisite included, and it stays dropped: the draft's `excluded_ids`; a tap on a dropped one picks it), a match |
| `new-plan-count-{n}`, `new-plan-minutes-{n}`, `new-plan-week`, `new-plan-day-{isoDate}`, `new-plan-week-hint`, `new-plan-checkin`, `new-plan-practice`, `new-plan-note` | Step 3, Sessions: how many, how long, the day strip (fixed 44px day cells from the left, two weeks to a row, no box) and a day, its hint (at the end of the how many / how long row), the two switches (side by side when wide); step 4, Anything else? |
| `new-plan-preview`, `new-plan-preview-title`, `new-plan-stat-{concepts,sessions,total}`, `new-plan-ready`, `new-plan-readiness`, `new-plan-sessions`, `new-plan-session-{n}`, `new-plan-session-target`, `new-plan-preview-failed`, `new-plan-preview-loading` | "Your plan" (the aside, sticky beside the steps, no taller than the window: its middle scrolls, the create buttons stay at its foot): its title, the three counts, Where you start (the squares alone, each titled with its concept and level; no legend), the session rows and the exam row, a failed or pending preview |
| `new-plan-create-start`, `new-plan-create-later`, `new-plan-pick-one`, `new-plan-create-error`, `new-plan-open-active` | Create and start session 1, Create, start later (both disabled with "Pick at least one concept" while nothing is picked), a refused create (409: the course's plan in progress, with Open it, which goes into that plan; a refused Open says so with Try again) |
| `artifact-pane` | the pane (`id=tutor-artifact-pane`); docked it is its own panel at the student's width (inline `width`), `data-wide` = true when full screen |
| `artifact-pane-back` / `-wide` / `-close` | All artifacts, full screen on/off, close (in a session the close is `tutor-panel-hide`) |
| `artifact-list`, `artifact-row-{artifactId}` | the tiles (a session's in `artifact-group-session` "This session" and `artifact-group-course` "From your course"; as many columns as the pane's width fits, two at its default width, so widening it adds a column; a session's list has no label over it), and one (`plan`, `summary`, `map`, `practice`, `mistakes`, `cards:{topic}`, `note:{id}`, `guide:{id}`, `saved:{id}`, `made:{id}`, `material:{id}`) |
| `artifact-{plan,summary,map,material,notes,guide,practice,mistakes,saved,example,trace,diagram,sheet,flashcards}` | each viewer's root |
| `artifact-plan-{nodeId}` | a plan concept (`aria-current="step"` on the one being taught) |
| `artifact-summary-row-{nodeId}` / `artifact-summary-next` | one concept in the session summary (from → to; tag Up a level / Slipped / Held) / the summary's "Next time" line |
| `artifact-flashcards` / `artifact-guide` / `artifact-practice` | these three mount the REAL feature (no lookalike): the Flashcards review (`flashcards-review-embedded`, then the `flashcards-*` ids), the Study reader by guide id (`guide-reader-embedded`, then the `guide-*` ids), a quiz run (`artifact-practice-run`, then the `quiz-*` ids) |
| `artifact-practice-run` | the embedded quiz run on the session plan's concepts (`PracticeRun.tsx`; `data-phase` = the quiz session's phase); absent with no plan or while `hide_quiz` |
| `artifact-practice-setup`, `artifact-practice-start` | the run's start: the concepts, the count and difficulty, and "Start practice" (each concept is a real attempt, saved to Quiz) |
| `artifact-practice-earlier`, `artifact-practice-open` | the earlier attempts on those concepts, and "Open in Quiz" |
| `artifact-practice-attempt` (`data-band` high / mid / low / none), `artifact-practice-finish`, `artifact-practice-chart`, `artifact-practice-summary` | the practice history: one attempt row (its score band), "Finish in Quiz" on an unfinished one (`/quiz?attempt=<id>`), the bar chart of finished quizzes (3+), the summary line |
| `artifact-notes-open`, `artifact-notes-summary`, `artifact-notes-body` | a note (`StudyViews.tsx`): "Open in Notetaker" (`/notetaker?note={id}`; absent while `hide_notetaker`), the summary as its "In short" lead, the body's Markdown |
| `artifact-mistakes-filter`, `artifact-mistakes-filter-all` / `-{concept}`, `artifact-mistakes-group`, `artifact-mistake-{id}` | the mistake log: the concept filter (`aria-pressed`; only with 2+ concepts), one concept's group (`aria-label` = the concept), one miss |
| `artifact-map-canvas` / `artifact-map-key` / `artifact-map-caption`, `artifact-material-facts` / `artifact-material-covers` / `artifact-material-library` | the concept map's framed graph, its tier key and its caption; a material's file facts (type, length, format), "What it covers" (the upload's summary + concept notes) and "Open in Library" (absent while `hide_library`) |
| `artifact-sheet-traps` / `artifact-sheet-print` / `artifact-sheet-printout` | the cheat sheet's "Watch out" traps, its Print button, and the print-only copy it mounts under `<body>` while the print dialog is open |
| `artifact-material-start`, `artifact-example-next` / `-restart` / `-all` / `-result` / `-upcoming` / `-code` / `-step-{i}`, `artifact-trace-step` / `-back` / `-restart`, `artifact-diagram-step` / `-back` / `-restart` / `-goto-{k}` (jump to step k, 1-based) / `-track` (one per track) | the viewers' own controls |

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
| `settings-tab-${tab}` | a row of the section list on the left (`components/settings/SettingsNav.tsx`) — `tab` is the fixed key: `profile` / `cosmetics` / `preferences` / `notifications` / `plan` / `data` (in-page buttons on `/settings`, links to `/settings?tab=…` on `/settings/connections`), plus `connections`, the link to `/settings/connections` |
| `settings-sign-out` | "Sign out" at the foot of the section list (hidden on a phone, where the Profile section shows its own) |
| `settings-school-name` | Profile's "School" field (`components/settings/SchoolField.tsx`): the school the student typed, saved on blur as `school_name` through `PATCH /api/profile/{id}` (emptied = null); a school that comes from the student's courses is its placeholder |
| `settings-save-status` | the one status line in the top bar: "Changes save automatically", or "Saving…" while any field's save is in flight |
| `settings-font-size` / `settings-visibility` | a Preferences row's pick-one pill (`ui/Toggle`); each option is `${testid}-${value}` (`settings-font-size-large`, `settings-visibility-private`). A student whose school Sapling doesn't list has no `settings-visibility-school` (unless already set), and the row's help says why; a 422 `no_listed_school` is said in words |
| `settings-getting-started-show` | Preferences' last row, "Getting started" (flag `guided_onboarding`; absent with it off): "Show again" clears what this device remembers for this student about the dashboard's Getting started card and the tours (closed, celebrated, Calendar seen, pointer shown), then goes to `/dashboard` |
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
| `settings-ai-plan` | the AI plan section root (`components/settings/AiPlanSection.tsx`, in the lint `files` list): the student's tier and today's AI use as a share of their limit, never in dollars |
| `settings-ai-plan-tier` | the tier's name |
| `settings-ai-plan-usage` | the meter and its "N% of today's AI used" / "You've reached today's limit for AI features. It resets at …" line (the tutor's words, `lib/resetTime.ts`), shown only while a limit applies |
| `settings-ai-plan-no-limit` | the line shown instead when the plan has no daily limit |
| `settings-ai-plan-retry` | "Try again" in the `role="alert"` box after the plan failed to load |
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

### `mcp`

Connecting Claude (Trov #168, #169). Everything except the consent page is
hidden while flag `mcp_connect` is off. The journeys are `e2e/mcp-connect.spec.ts`.

| testid | element |
| --- | --- |
| `mcp-loading` / `mcp-error` / `mcp-retry` | the Claude card while its connection is read; the failed-read card and its "Try again" |
| `mcp-card` | the card before Claude is connected (root) |
| `mcp-collapse` | the header's "Collapse" / "Expand" (`aria-expanded`, `aria-controls="mcp-card-body"`), on both cards; the choice is remembered per student and per state |
| `mcp-card-body` | the collapsible body (also its DOM id), kept in the DOM with `hidden` while collapsed |
| `mcp-status` | the header's status (`ui/StatusDot`): "Not connected" / "Connected" |
| `mcp-connect-collapsed` | the header's small "Connect", only while collapsed: opens the card and does what `mcp-connect` does |
| `mcp-connect` | "Connect Claude": copies the server URL and shows the steps |
| `mcp-how-it-works` / `mcp-connect-steps` | "How it works" (`aria-expanded`) and the three steps it shows |
| `mcp-server-url` / `mcp-copy-url` | the server URL from `GET /api/mcp/connection` and its "Copy" ("Copied" after) |
| `mcp-connected` | the card once connected (root) |
| `mcp-connected-banner` | "Claude is connected." banner, once per connection on the first visit within a day of connecting |
| `mcp-summary` | "Since … · Last used … · All courses" |
| `mcp-scope-${key}` | an ability's switch, `key` = `notes` / `files` / `deadlines` / `bugs`; saves at once, rolls back if the PATCH fails |
| `mcp-choose-courses` | "Choose courses", opens `mcp-courses-dialog` |
| `mcp-courses-dialog` / `mcp-courses-all` / `mcp-courses-some` / `mcp-courses-pick-${courseId}` / `mcp-courses-save` / `mcp-courses-cancel` | the course picker: its form, the two choices, a course's checkbox, Save, Cancel |
| `mcp-disconnect` | "Disconnect", opens `mcp-disconnect-dialog` |
| `mcp-disconnect-dialog` / `mcp-disconnect-confirm` / `mcp-disconnect-cancel` / `mcp-disconnect-error` | the confirm dialog, its buttons, and the reason a disconnect failed |
| `mcp-activity` / `mcp-week-counts` / `mcp-activity-empty` | Recent activity, its "This week: …" line, and the line shown when there is none |
| `mcp-activity-row-${i}` / `mcp-activity-open-${i}` | one activity row by position, and its "Open" (only when the row has an in-app link) |
| `mcp-consent` | the `/connect/claude` page root |
| `mcp-consent-title` / `mcp-consent-account` / `mcp-consent-not-you` | the question, "Signed in as …", and "Not you?" (signs out) |
| `mcp-consent-allow` / `mcp-consent-cancel` / `mcp-consent-decide-error` | Allow, Cancel, and why a decision failed (a 429 says to wait a minute) |
| `mcp-consent-redirect-host` | "You'll go back to {redirect_host}." under the buttons |
| `mcp-consent-loading` / `mcp-consent-expired` / `mcp-consent-signed-out` / `mcp-consent-error` | the card's other states; `mcp-consent-sign-in` (stashes this page for `/auth/callback` to resume, then signs in) and `mcp-consent-retry` are their buttons |
| `mcp-notes-filter` | the notetaker list's "All notes / From Claude" filter (`ui/Toggle`); options `mcp-notes-filter-all` / `mcp-notes-filter-claude` |
| `mcp-notes-banner` / `mcp-notes-keep-all` | "Claude added N notes." and its "Keep all" |
| `mcp-note-chip-${noteId}` | the "From Claude" chip on a row whose note waits for review |
| `mcp-note-review` / `mcp-note-keep` / `mcp-note-remove` | the bar on an open note that waits for review; Remove is the notetaker's delete |
| `mcp-note-kept` | "From Claude · Kept …", where focus goes after Keep |
| `notes-row-${noteId}` | a row of the notetaker list (`NotetakerPanes.tsx`); the open one has `aria-current="true"` |

### `gradescope` / `gcal`

The other two cards on `/settings/connections`, under "Course tools", drawn
with the shared `components/connections/ConnectionCard.tsx` (whose ids come
from `idBase`: `${idBase}-status`, `${idBase}-collapse`, `${idBase}-card-body`,
`${idBase}-name`). Each card's open or collapsed state is remembered per
student in localStorage.

| testid | element |
| --- | --- |
| `gradescope-card` / `gcal-card` | the card roots |
| `gradescope-status` / `gcal-status` | the status (`ui/StatusDot`, `data-tone` ok / off / attention): "Checking…", "Connected", "Not connected", "Sign in again" and "Sync failed" (Gradescope), "Couldn't check status" |
| `gradescope-collapse` / `gcal-collapse` | Collapse / Expand |
| `gradescope-card-body` / `gcal-card-body` | the bodies (hidden while collapsed) |
| `gradescope-connect` / `gradescope-reconnect` / `gradescope-sync` / `gradescope-disconnect` | the Gradescope actions (the footer's, or the header's quick action while collapsed): Connect and Reconnect open the existing sync modal, Sync now is the existing matching-course sync |
| `gradescope-sync-summary` / `gradescope-sync-problem` | the last sync's summary (`role="status"`) and a failed attempt's line |
| `gradescope-linked-courses` | the "Linked courses" list (connected only): each of the student's courses, "Linked" or "Not linked" |
| `gcal-connect` / `gcal-connect-collapsed` | "Connect Google Calendar" (footer) and the header's "Connect" while collapsed: the Calendar page's consent flow |
| `gcal-open` | "Open Calendar", once connected |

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
