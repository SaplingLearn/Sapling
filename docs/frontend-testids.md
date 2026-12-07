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
| Graph Mode | `graph-mode` | `frontend/src/components/graphMode/**` (the `/dashboard/graph` screen, behind the `graph_mode` flag): `GraphModeScreen.tsx` (root, the card's map tools), `GraphModeCanvas.tsx` (the map and its nodes), `GraphModeOverlay.tsx` (labels, pins, rings), `GraphModeToolbar.tsx` (toolbar, search, the route / what-if / lasso bars, toast), `LensPanels.tsx`, `MapPanel.tsx`, `ClovPanel.tsx`, `Cockpit.tsx` (shared panel buttons) |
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
| Landing knowledge graph demo | `landing-graph` | `frontend/src/components/marketing/graph/KnowledgeGraphDemo.tsx` (the pre-auth landing page's interactive course-picker + laid-out concept graph, wearing the `landing-surface` chrome with an inspector rail and mastery legend since #344 step 3) |
| Landing feature bands | `landing-band` | `frontend/src/components/marketing/FeatureBand.tsx` (the three full-width bands below the graph; content + side-alternation in `featureBands.tsx`, #344 step 2) |
| Landing surface bento | `landing-bento` | `frontend/src/components/marketing/SurfaceBento.tsx` (the four-tile grid of built product surfaces, #344 step 2) |
| Landing product surfaces | `landing-surface` | `frontend/src/components/marketing/surfaces/*.tsx` (the seven in-page recreations the bands and bento mount, #344 step 2) |
| Admin feedback | `adminfb` | `frontend/src/components/screens/Admin.tsx` (the `feedback` tab — decrypted-server-side feedback + issue-report review, #520) |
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
| `quiz-pick-reset` | "← Back to the suggestion", above the card's name once a concept has been picked off the list |
| `quiz-definition-pending` | the definition's placeholder while its sentence is fetched (nothing remembered for that concept yet) |
| `quiz-start` | "Start" on that card |
| `quiz-adjust` | "Adjust" on the card — toggles the adjust dialog (`aria-pressed`) |
| `quiz-review-due` | "Or review everything due · …" link under the card's Start / Adjust (absent on a due card) |
| `quiz-pick-list` | the topic list beside the proposal (accessible name "Choose a topic"; groups headed by the course name) — every in-scope concept, grouped by course, weakest first; capped to the proposal's height and scrolled inside; leaves out the concept already on the card unless a search names it |
| `quiz-pick-{nodeId}` | one concept row in that list — clicking it makes that concept the card (no dialog); the row the old card's concept returns to carries `data-returned` for a moment |
| `quiz-topic-search` | the search pill in the toolbar above that list — filters by concept name or course code; Escape clears |
| `quiz-course-all` / `quiz-course-{courseId}` | the course pills in that toolbar (`aria-pressed`); only drawn for 2+ courses |
| `quiz-topic-search-empty` | "No concepts match …" when the search finds nothing |
| `quiz-neighbourhood` | the live neighbourhood window under the proposal (`KnowledgeGraph2D` inside; its own `graph-*` ids apply) |
| `quiz-empty-state` | the home's empty states (`ui/EmptyState`) — no courses, empty tree, or nothing left to propose; they are alternatives, so only one ever mounts |
| `quiz-home-error` | the home's load-failure card |
| `quiz-home-retry` | "Retry" inside it |
| `quiz-adjust-dialog` | "Adjust this quiz" dialog |
| `quiz-adjust-done` | its "Done" — keeps the settings without starting |
| `quiz-adjust-start` | its "Start · {count} {difficulty}" — saves and starts in one |
| `quiz-seg-count` / `quiz-seg-difficulty` / `quiz-seg-feedback` | the three `ui/SegmentedControl`s both dialogs share; each option is `${testid}-${value}` |
| `quiz-generating` | the skeleton question screen while a quiz is being written |
| `quiz-cancel-generate` | its "Cancel" — aborts the generation and returns to quiz home (#760) |
| `quiz-panel` | question root (`phase: active \| answered`) |
| `quiz-progress` | the question rail's progress dots (`ui/ProgressDots`) |
| `quiz-answer-options` | answer radiogroup |
| `quiz-written-answer` | the single-line written-answer input (`WrittenAnswer`) for short answers, numeric answers and algebra; Enter submits |
| `quiz-format-hint` | the visible answer-format rules for a written question (what the grader accepts); describes the written-answer input |
| `quiz-key-{id}` | a symbol key under a numeric (`minus`/`fraction`/`percent`/`exponent`) or algebra (`squared`/`power`/`brackets`/`times`/`divide`/`minus`) input; inserts at the cursor |
| `quiz-written-readback` | the live read-back under a numeric or algebra input ("Reads as 0.75", the superscript preview, or why it can't be graded); `data-ok` says which |
| `quiz-material-context` | reports whether retrieved course material, catalog context, or general knowledge was supplied |
| `quiz-seg-format` | question-format selector; each option uses `quiz-seg-format-{value}` |
| `quiz-answer-option-{label}` | one answer choice (`ui/AnswerOption`), suffixed with its label (`A`…) |
| `quiz-submit-answer` | the footer's primary button while the answer is unrevealed |
| `quiz-next` | the same footer button once the verdict is showing — "Next question" / "See results" |
| `quiz-review-verdict` | "Correct." / "Not quite." banner |
| `quiz-flag` | "This question is confusing" (toggles, `aria-pressed`; persists nothing) |
| `quiz-ask` | "Ask about this" — opens the tutor sheet |
| `quiz-leave` | "Leave" |
| `quiz-cancel-submit` | "Cancel" in place of Leave while scoring (`phase: submitting`) — aborts the submit and returns to the final verdict (#760) |
| `quiz-leave-dialog` / `quiz-leave-cancel` / `quiz-leave-confirm` | the leave confirmation |
| `quiz-ask-panel` | the tutor sheet (`ui/Sheet`) |
| `quiz-ask-panel-close` | its × — the `Sheet` derives it as `${testid}-close` |
| `quiz-ask-seed` | the composed first message shown at the top of the sheet |
| `quiz-ask-retry` | "Try again" when the tutor stream failed |
| `quiz-ask-input` / `quiz-ask-send` | the sheet's composer |
| `quiz-results` | results root |
| `quiz-results-graph` | the concept neighbourhood above the score (`graph/ConceptNeighbourhood`) |
| `quiz-results-score` | the "{n} of {total} correct" line — a count, not a percentage |
| `quiz-results-mastery` | the mastery delta line, "B% → A% · tier-before → tier-after" |
| `quiz-results-xp` | "+{Δ} XP · {streak}-day streak" — absent when either gamification read failed |
| `quiz-results-perfect` | the line shown instead of the missed list on a clean sweep |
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

### `graph-mode`

The full-screen map at `/dashboard/graph` (`graph_mode` flag). A node on the
map reuses the `graph` surface's `graph-node` / `graph-node-circle`, scoped by
`graph-mode-canvas`, so one helper reads a node on either screen. Repeated
items carry their id on a separate attribute (`data-node-id`, `data-exam-id`,
`data-stage`, `data-action`), as `graph-node` does.

| testid | element |
| --- | --- |
| `graph-mode` | the screen's root (a portal over the app shell) |
| `graph-mode-morph` | where the dashboard's own drawing is shown during the transition; empty at rest |
| `graph-mode-map-layers` | the map's layers; their `opacity` is how much of Graph Mode shows during the transition |
| `graph-mode-ground` | the full-window catcher behind the map: a drag there pans (or draws the lasso) |
| `graph-mode-canvas` | the 1440x900 world the nodes are drawn in |
| `graph-node` (in the canvas) | one node: a point its dot, tile and label hang from. `data-node-id`, `data-hub` on a course, `data-motion` (`grow` / `fade` / `knot` / `spin` / `plateau` / `ready`) while its status animation plays |
| `graph-mode-node` | the node's click target (`<button>`) |
| `graph-mode-status-tile` | a concept's status tile; `data-node-id`, `data-stage` |
| `graph-mode-hub-badge` | a course's lens badge ("2 ready now") |
| `graph-mode-ghost` / `graph-mode-picked` | By exam day's dashed "then" ring; the ring round a circled or pretended concept |
| `graph-mode-needs-links` / `graph-mode-unlocks-links` | a hovered concept's links down and up |
| `graph-mode-route-line` / `graph-mode-route-pin` / `graph-mode-trace-line` / `graph-mode-whatif-line` | the map tools' lines and numbered pins |
| `graph-mode-bridge-arc` / `graph-mode-bridge-pill` | a bridge's arc and its "same idea" pill |
| `graph-mode-pulse` | a dot travelling a link while the map is at rest |
| `graph-mode-whisper` | a concept's small status label ("ready for you") |
| `graph-mode-ring` / `graph-mode-pointer-line` | the dashed ring round what Clov is talking about; the dotted line from a panel row to its concept |
| `graph-mode-lasso` | the loop being drawn |
| `graph-mode-pending` | "Drawing your map…" while the map's own read runs over the dashboard's last graph |
| `graph-mode-lenses` | the Lenses panel |
| `graph-mode-lens-{ready,exam,bridges}` / `graph-mode-lens-mini-{…}` | a lens button (`aria-pressed`); the same in the compressed panel |
| `graph-mode-lens-result` | the open lens's panel; its `aria-label` is the lens's name |
| `graph-mode-ready-row` / `graph-mode-exam-row` | a row's concept button; `data-node-id` |
| `graph-mode-exam-chip` | an exam chip (two or more exams); `data-exam-id`, `aria-pressed` |
| `graph-mode-bridge-row` / `graph-mode-bridge-point` | a Bridges row; its button |
| `graph-mode-row-go` | the round arrow at the end of a lens row |
| `graph-mode-fold` | a panel's compress / open button (select it inside its panel) |
| `graph-mode-map-panel` | the Map panel |
| `graph-mode-map-tab-{map,key}` | its two tabs |
| `graph-mode-minimap` / `graph-mode-legend` | the minimap (click moves the view); the colour legend under it |
| `graph-mode-key-{stage}` | a Key row (`aria-pressed`, disabled when the map wears none); `stage` is `review` / `fading` / `growing` / `ready` / `mastered` / `progress` / `new` |
| `graph-mode-clov` / `graph-mode-clov-mini` | Clov's panel; the round button it compresses to |
| `graph-mode-clov-text` | the current line's whole text (screen-reader copy of the typed bubbles) |
| `graph-mode-clov-chip` | a suggestion chip; `data-action` |
| `graph-mode-clov-next` | "Another tip" |
| `graph-mode-clov-input` / `graph-mode-clov-send` | the question box (absent under `hide_tutor`) and Send |
| `graph-mode-clov-live` | the tutor's streamed answer |
| `graph-mode-toolbar` | the toolbar |
| `graph-mode-exit` | Exit (a link to the dashboard, carrying the open concept) |
| `graph-mode-search-open` / `graph-mode-search` / `graph-mode-search-close` / `graph-mode-search-hit` | the search button, its input, its close, a result (`data-node-id`) |
| `graph-mode-whatif` / `graph-mode-lasso-toggle` | the What if and Circle to quiz tools (`aria-pressed`; the lasso needs `quiz_multi_concept`) |
| `graph-mode-panels-toggle` / `graph-mode-fold-all` | hide or show the four panels; compress or open them all |
| `graph-mode-zoom-out` / `graph-mode-zoom` / `graph-mode-zoom-in` / `graph-mode-fit` | zoom controls and the zoom readout |
| `graph-mode-color-{course,mastery}` | the colour switch |
| `graph-mode-route-card` / `graph-mode-route-clear` | the route bar and "Clear the route" |
| `graph-mode-whatif-card` / `graph-mode-whatif-take-back` / `graph-mode-whatif-plan` / `graph-mode-whatif-done` | the what-if bar, a pretended concept's chip (`data-node-id`), "Plan these", "Done" |
| `graph-mode-lasso-card` / `graph-mode-lasso-quiz` / `graph-mode-lasso-clear` | the lasso bar, "Quiz these together", clear |
| `graph-mode-toast` | the toast |
| `graph-mode-card-tools` / `graph-mode-card-tool-{route,trace,what_if}` | the concept card's "On the map" section and its tools |

The dashboard's side of the crossing is `dashboard-graph-mode` (the bar's
link). `graph-mode.spec.ts` steps the transition on the stage's test clock:
`window.__graphModeClock = { hold: true, steps, dt }`, read only in
`NEXT_PUBLIC_TEST_MODE` builds (`components/graphMode/useStage.ts`).

### `app`

| testid | element |
| --- | --- |
| `app-shell` | authed shell root — the scrolling `<main id="main-content">` in `ShellFrame.tsx`, present in both (top-nav and sidebar) layout variants; the Playwright harness smoke spec (#385) anchors on it as the "authed shell mounted" signal |
| `[data-shell-frame]` / `[data-shell-panel]` / `[data-sidenav-slot]` / `[data-app-sidenav][data-floating="closed"]` / `[data-app-sidenav][data-floating="open"]` | the desktop side-nav layout (`ShellFrame.tsx`, `SideNav.tsx`): the framed shell's root, the page panel (`app-shell`'s parent), the rail's fixed 64px slot, and the rail's floating state; data hooks, not testids, absent on a phone and in the top-nav layout (`e2e/shell-frame.spec.ts`) |
| `error-fallback` | root `ErrorFallback` surface (`ErrorBoundary.tsx`) — the whole-app "We hit a snag" page; journeys assert its ABSENCE (#538) so the check survives copy rewording |
| `nav-link-<route>` | a SideNav destination row (`SideNav.tsx` `NavLink`), `<route>` = its href minus the leading slash (`nav-link-quiz`, `nav-link-course-planner`, `nav-link-settings`); a feature hidden by its `hide_*` flag (#620) renders no row, so journeys assert its count is 0 |
| `nav-feature-gate` | `NavFeatureGate.tsx` wrapper around every shell page (`display: contents`); carries `data-veiled` while a flagged route waits for flags or is redirecting (#620) |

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
| `calendar-agenda` / `calendar-group-calendar-{this,next,later,earlier}-h` / `calendar-item-{id}` (`data-kind`) / `calendar-earlier` | Agenda: the list, each week's group, each item's row (its title button opens the panel), and the button that shows past dates |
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
| `flag-state-{key}` | the row's current everyone-default in words (`Visible`/`Hidden` for a `hide_*` flag) |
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
`study-modal-backdrop`, and the three lines that say what the selected exam
tab scopes: `roadmap-exam-caption`, `readiness-unlinked-note`,
`focus-fallback-note`). Most of the hub's controls have no testid: a journey
reaches them by role and a name built from DATA — the Daily Goal's target
button (`Daily goal: {n} minutes. Change daily goal`) and its preset radios
(`{n} minutes`), a tile menu's items inside `role="menu"` named
`{concept} actions`, the course field (the page's only
`button[aria-haspopup="listbox"]`).

| testid | element |
| --- | --- |
| `readiness-pct` | the readiness figure (`ReadinessBand.tsx`): the mean mastery of the concepts it is over as `{n}%`, or `–` when there are none to measure |
| `daily-goal` | the Daily Goal card root (`DailyGoalCard.tsx`): today's minutes "of" the goal (the goal is the edit button), the week's bars, today by activity |
| `tile-{conceptId}` | one concept on the roadmap (`RoadmapTile.tsx`; a `role="button"` that selects it), suffixed with the graph node id |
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
| `guide-concept-prompt-{blockId}-{idx}` | one tutor prompt for the selected tile (render index: 0 simpler, 1 example, 2 quiz me) |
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
| `crisis-support-dismiss` | "Back to studying": closes the dialog |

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
