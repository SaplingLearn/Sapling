# Sapling quiz redesign: handoff (written 2026-11-23, updated 2026-11-30)

Read this first, then `notes/repo-findings.md` (full token, shell and kit reference; long, 30 KB) and `github.md` (repo and screen map).

## 1. The job
The spec is at `uploads/sapling_quiz_spec.md`. They asked for a quiz redesign for Sapling (repo `SaplingLearn/Sapling`, branch `main`, frontend in `frontend/src`). The spec's build order is "17.2", and step 17.3 is a clickable prototype. Rules the user stressed:
- Follow the spec text exactly. Keep given text verbatim.
- The project started empty, so the app was recreated from the GitHub repo.
- Existing app tokens, fonts, icons and components win over anything the spec invents.
- Four reference images are in `uploads/pasted-*.png`.

## 2. Decisions the user made
- Sample data: the spec set (BIO 201 Cell Biology, MATH 151 Calculus I, PHIL 110 Ethics, student Maya Ellis, "today" is Wed Nov 11 2026).
- Mastery: keep the app's four tiers (Unexplored, Struggling, Learning, Mastered) and the hand-drawn blob node. Rewrite the spec's plant stages: Seed→Unexplored, Sprout→Struggling, Sapling→Learning, Tree→Mastered, Wilting→keeps its tier and shows a "Stale" badge ("Last seen N days ago").
- Dark frames: skipped.
- Study Hub additions: fold into existing panels. "Up Next" is the one recommendation and starts a session directly; the Roadmap acts as the course garden; the header Quiz Builder button opens the launcher.
- State coverage: every state for both examples (A and B) of each component.
- Delivery: recreations plus steps 1 to 3 first, then larger batches. "Go ahead" was said after I listed my defaults, so treat these as accepted: partial-credit XP is half base plus half weak-topic bonus with Unsure wager; my added prompts and copy; no Definitive / Mixed / Conceptual selector.
- AI learning system: PR #866. I could not open it, so the branch name is unknown.

## 3. What exists (all in the project root)
Recreations of the existing app (1440×900 frames, canvas mode):
- `SideNav.dc.html` (child component, prop `active`), `Study Hub.dc.html`, `Study Guide.dc.html` (reader), `Knowledge Tree.dc.html`, `Settings.dc.html` (Preferences tab).

New quiz work:
- `Quiz Component Library.dc.html`: step 1. Tokens, shell, hint/skip/wager specimens, 18 empty-state components, mastery nodes.
- `Quiz Shell.dc.html`: steps 2 and 3, 20 frames. The `only="<frame id>"` prop renders a single frame for embedding. Includes hints, skip, wager, feedback panel, study guide drawer, prerequisite banner.
- `Quiz Components 7.1-7.3 / 7.4-7.6 / 7.7-7.9 / 7.10-7.12 / 7.13-7.15 / 7.16-7.18.dc.html`: steps 4 and 5, about 30 to 37 frames each (`show` defaults to true). Data comes from `quiz-data-4.js` and `quiz-data-5.js`, built by `quiz-kit.js`.
- `Quiz Session.dc.html`: steps 6 and 7. Session start (Practice and Exam Twin mode), leave dialog, generating skeleton, session summary (Practice and Exam Twin).
- `Sapling Quiz Components 7.16-7.18.html`: offline export, not yet checked.
- Supporting files: `sapling-graph.js` (concept-node outline and shading ported from the repo), `assets/` (fonts, icons by tone, logo), `support.js` (runtime, do not edit), `Probe.dc.html` (debug loader, can be deleted).

## 4. Final screen set (as of 2026-11-30)
Build from these. Everything superseded is in `archive/superseded/` (Quiz Launcher 1–6, Study Hub v2, Quiz Prototype, Quiz Entry Flow, old All Screens exports).

App pages
- `Study Hub v3.dc.html`: "do the next thing". Up next is the only recommendation; its Start quiz goes straight to Session start (`?from=hub`). Header "Quiz Builder" opens the launcher (original outlined button style). "5 Quick Reviews" opens Quick Reviews. Roadmap tile "⋯" menu: Quiz this concept (→ Quiz Setup) and Make flashcards.
- `Study Guide v2.dc.html`: Quiz this concept / Quiz this section go to Quiz Setup with the concept and section chosen.
- `Knowledge Tree.dc.html`: concept panel has "Quiz this concept" (→ Quiz Setup).
- `Settings v2.dc.html`: Hints before skip / Skip anytime, working switch.

Choosing and starting
- `Quiz Launcher 7.dc.html` = the Quiz Builder, "choose it yourself". By unit (default) and Map, search (concept name or plain-language build), Focus on dropdown (All material / Midterm 2 / Final), selection tray, concept detail panel. No recommendations or ranked groups: Smart groups were removed because they duplicated the Study Hub. Back link is a plain "‹ Study Hub" style link that follows `?from=`.
- `Quiz Setup.dc.html`: one-concept and multi-concept setup (length, prerequisites) before a session.
- `Quick Reviews.dc.html`: review cards; "Quiz Osmosis" goes to Quiz Setup.

Session
- `Quiz Session.dc.html`: Session start (Practice / Exam Twin, working switch; Question types row), leave dialog, 13.3 generating status (animated four-step progress), Session summary (Practice / Exam Twin, banded layout). The close button follows `?from=` (hub, guide, tree; default Quiz Setup).
- `Quiz Shell.dc.html`: shell, hints, skip, wager, feedback banners (Nice work! / Almost there / Not quite, coloured Continue), drawer, prerequisite banner.
- `Quiz Components 7.x.dc.html`: all 18 question types. Interactive pieces (options, drag cards, diagram labels, sequence items, Lock in, toolbar, slider thumbs) use the raised 3D style; text inputs stay flat. Feedback uses the same banners as the Shell. Styling lives in `quiz-kit.js` (TONE, FLAT).

Flows and index
- `Quiz Prototype 2.dc.html`: clickable flows (Study Guide concept → Setup → session; Hub → Quiz Builder → Setup → session).
- `Sapling Quiz - All Screens.dc.html`: index of the final set.

Interaction rules
- Raised 3D: 1.5px border plus a solid 4px bottom shadow (#e3ddd0 neutral, #2f4016 under primary green); pressing drops 3px.
- Dropdowns open with `qs-drop` (180ms fade and slide). Switches and segmented controls animate background, colour and shadow (200ms); toggle knobs slide.

## 5. Open items
- Study Hub Up next should follow the plan order (fix what you got wrong → unblock prerequisites → learn next on the exam → refresh stale); not applied yet.
- "Focus on Final" shows all concepts; needs real Final coverage data.
- The "+XP" float on feedback screens was dropped when the feedback banner replaced the old bottom bar.
- 13.3 generating numbers (42 slides, 9 concepts, 10 questions) are placeholders.
- Dark mode (Quiz Shell, feedback, summary, launcher) not re-checked after the redesign.
- Confirm Question types on Session start for the Meiosis, quick review and study-guide scopes.
- Still open from before: PR #866 branch, real MATH 151 list.

## 6. Gotchas learned
- Preview: my preview and the verifier's died early in one session, so the freeze diagnosis was wrong. The pages are fine in the user's tab. Check pages through `show_to_user` then `eval_js_user_view` or `screenshot_user_view`. Never zoom-capture a page with more than about 30 frames; capture single frames instead.
- Icons: CSS-mask icons render as solid squares. Use `<img src="assets/icons/{tone}/{name}.svg">`. Tones: white, muted, dim, ink, forest, accent, plum, warn, info, err, positive, gold. Line icons mic, stop, lock, clock, target exist in the first seven tones.
- SVG: `<text>` holes inside `<svg>` do not paint; use positioned HTML spans. Never put `sc-if` inside `<svg>`; `sc-for` and attribute holes work.
- Chips and pills need `white-space:nowrap` (capture fonts are wider).
- Build the whole file with `dc_write`, and avoid large `run_script` text patches to `.dc.html` files unless the anchors are verified unique.
- Fonts: Aleo (display), SUSE (UI), IBM Plex Mono (numerals). The licensed Gummi heading face is not in the repo.
- Standalone export: runtime-chosen asset paths need `ext-resource-dependency` metas plus a `window.__resources` lookup (see `Quiz Components 7.16-7.18 standalone.dc.html`).
- Do not recreate or edit `support.js`.

## 7. Suggested next-session order
1. Visual pass on the four unchecked component files (single frames via a tiny test DC with `<dc-import name="…" only="…">`).
2. Ask the open questions in one form.

Extra gotchas from 2026-11-26:
- A page with ~11 frames that each `dc-import` SideNav and many SVG blobs can freeze the preview; the Launcher inlines its nav and is split into two files for this reason.
- To capture one frame, make a throwaway DC that imports the file with `only`, then delete it.
