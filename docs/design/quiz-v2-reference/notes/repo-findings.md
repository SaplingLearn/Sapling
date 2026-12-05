# Sapling repo findings (SaplingLearn/Sapling@main, read 2026-11-20)

Project was EMPTY at start (spec's claim that "Sapling Notes.dc.html" etc. exist here is false) → source of truth = GitHub repo.
Gallery PNGs in reference/repo-gallery/ are OUTDATED (Playfair-era shell); trust code, not shots.

## Root
- `frontend/src/app/layout.tsx`: `<html data-accent="sage" data-density="compact">`; fonts self-hosted in `frontend/src/app/fonts/` (Aleo-variable(.italic).woff2, SUSE-variable.woff2, IBM_Plex_Mono-400/500/600/700.woff2, Caveat-variable.woff2).
- Gummi (headings) is licensed, NOT in repo → `--font-gummi` falls back to Aleo. Use Aleo for display.
- Shell: `(shell)/layout.tsx` → `OnboardingGate` → `components/ShellFrame.tsx` (sidebar pref: `SideNav` + `<main>` scrollport + `ShellCornerActions`; else `TopNav`). Screens use `TopBar`, `FullHeightScreen`, `BackLink`.
- Light theme only. No dark tokens anywhere.

## Tokens (frontend/src/app/globals.css, 141KB — grep, don't read whole)
- Fonts: --font-display: gummi→Aleo, georgia, serif; --font-serif: Aleo; --font-sans: SUSE, system-ui; --font-mono: IBM Plex Mono
- Brand: --brand-forest #445D22 (hover #384E19); --brand-forest-bright #597536 (hover #4B6627)
- sap scale: 50 #f2f6ee, 100 #e1ecd7, 200 #c5d7b2, 300 #a1bc83, 400 #7ea055, 500 #60842c, 600 #49671d, 700 #385015, 800 #293c0e, 900 #19250b
- ink scale: 0 #faf8f3, 50 #f4f1ea, 100 #ebe6dc, 200 #ddd6c6, 300 #b9b1a0, 400 #8a8372, 500 #5d5749, 600 #3f3b31, 700 #2a271f, 800 #1a1814, 900 #12110d
- --bg ink-0; --bg-panel #fdfcf9; --bg-subtle ink-50; --bg-soft ink-100; --bg-input #fdfcf9; --bg-inset #f7f3eb; --bg-topbar ink-50
- --border rgba(42,39,31,.10); --border-strong rgba(42,39,31,.18)
- --text ink-800; --text-dim ink-600; --text-muted #6f6857
- --accent = brand-forest-bright; --accent-fg #fff; --accent-soft sap-50; --accent-border sap-200
- --warn #b4562c / --warn-soft #f7e6d8; --err #a83a3a / --err-soft #f5d8d3; --info #3e6f8a / --info-soft #dfe9ef
- --positive #3a7d4e; --state-mastery = positive; --state-progress #c89b5e; --state-struggle #b25855; --state-neutral #9a9a9a
- Course colours: --c-crimson #c03535, rust #c06020, amber #a88020, brown #7a4220, sage #3e8030, teal #207878, sky #2868b0, plum #7030a8, magenta #b02888, rose #b83060, ink #3f3b31
- Radii: xs 4, sm 6, md 10, lg 16, xl 22, full 999. Buttons (.btn) are 6px.
- Shadows: sm `0 1px 2px rgba(25,37,11,.04), 0 1px 1px rgba(25,37,11,.03)`; md `0 4px 12px rgba(25,37,11,.06), 0 1px 2px rgba(25,37,11,.04)`; lg `0 20px 48px rgba(25,37,11,.10), 0 4px 8px rgba(25,37,11,.04)`
- Pad (compact density, active): sm 8, md 12, lg 16, xl 22, row-h 34. (default: 10/16/22/32, row 40)
- Type ramp: 2xs 10, xs 11, sm 12, md 13 (body), base 14, lg 16, xl 18, 2xl 22, 3xl 26, 4xl 30 (screen title), 5xl 32
- Motion: --ease cubic-bezier(.2,.7,.2,1); fast 140ms, dur 220ms, slow 420ms
- Mastery palette (lib/graph/nodeStyle.ts MASTERY_PALETTE): mastered #A3B06D, learning #FCC98A, struggling #EF908F, unexplored #DECDC1, hub #6C462F. Tiers: mastered ≥.75, learning ≥.45, struggling ≥.1, else unexplored. Tier opacity 1/.78/.55/.28.
- Classes to grep later: .btn, .btn--primary/--sm/--link, .seg, .seg__opt, .label-micro, .h-serif, .chip, .card, .concept-node, --sidenav-bg

## Design principles (.impeccable.md)
Light only; no glassmorphism; no gradient text; "hierarchy through type, not cards"; avoid identical rounded card grids; green = growth/mastery, amber = in progress, red = struggling; serif for soul, sans for function, mono for numerals.

## Existing quiz (frontend/src/components/quiz/**, lib/quiz/**)
- `QuizScreen.tsx`: TopBar title "Quiz" subtitle "Test what you know." + AIDisclaimerChip + BackLink; phases home / question / results. `--quiz-accent` = course colour.
- `quiz.css`: columns home 1200, question 880, results 640; pads home `52px pad-xl 32px`, question `56px pad-xl 36px`, results `28px pad-xl 32px`; rail 64px.
- home/: `QuizHome` (2 cols: `ProposalCard` 500px [name 34px display, meta, rationale, definition 15px/1.55 max 460, config line, `LiveNeighbourhood` graph 340px framed 3px, Start + Adjust link, "Or review everything due…"] | 1px divider | `TopicsColumn` [course Pills + search pill 240px, `TopicList` rows]); gap 56px; `AdjustDialog` + `QuizSettings` (Length / Difficulty / Answers / Format: Multiple choice, Short answer, Numeric, Algebra, Mixed) using `SegmentedControl` (mono uppercase, 2px accent underline); `ResumeStrip` (InlineBanner) full-bleed.
- question/: `QuizQuestion`, `WrittenAnswer`, `AskPanel` (Sheet, "Ask about this"), `LeaveDialog`, `question.css` (24KB).
- results/: `QuizResults`, `MissedList`, `results.css`. ConceptNode growth variant (dashed before ring).
- ui/: AnswerOption, Badge, Button, Chip, EmptyState, FilterPills, InlineBanner, ProgressDots, SegmentedControl, Sheet, Switch, Toggle, Tooltip. Also components/Pill.tsx, Dialog.tsx, Icon.tsx, CustomSelect.tsx, Skeleton, ToastProvider.
- XP, levels, streak exist (gamification); XP is awarded per completed quiz server-side.

## Existing Study hub (frontend/src/components/study/**) — one page per course
HubHeader (h1 "Study" 42px display + CoursePicker + tool buttons Quiz/Flashcards/Study Guide, tints quiz #EBDDEE/#7A4A78, cards sap-100/brand-forest, guide #F1E3C4/warn) → ExamTabs (+bell) → ReadinessBand + FocusCard ("Up Next", dark `--sidenav-bg` block r-lg, 72px mastery ring, prereq chips, "Start quiz") → Roadmap (unit columns of RoadmapTile) → rail: DailyGoalCard, QuickReviews, RecentActivity. CSS: StudyHub.module.css.

## Other existing screens
- Tree (knowledge graph): `components/screens/Tree.tsx`, `components/graph/KnowledgeGraph2D.tsx`, `ConceptNode.tsx` (hand-drawn blob, lib/graph/blobShape.ts), `CoursesKey.tsx`.
- Study guide: `components/studyGuide/home/**`, `reader/**` (GuideView, SectionView, blocks/*, rail/Outline, reader.module.css).
- Settings: `components/screens/Settings.tsx` (49KB).
- Nav items: Dashboard, Tutor, Quiz(now under Study), Tree, Study, Library, Calendar, Social, Achievements, Grades, Notetaker, Course Planner, Settings. No "Courses" page.
- Assets: `frontend/public/sapling-icon.svg`, `sapling-word-icon.png`, `design/sapling/originals/icon-*.svg` + logo-letters.svg/logo-symbol.svg, `growth/*.svg` (soil, seed, seedling, sprout, sapling, young, branch, bloom, fruit, old, bare).

## Seed sample data (backend/db/local_study_data/**)
Student Maya Ellis. Courses: CS101 Introduction to Computer Science, MATH210 Linear Algebra, BIO110 Cell Biology, ENG150 College Writing.
BIO110 units: Cell Structure (Cell Membrane .84, Organelles .90, Membrane Transport .62, Cytoskeleton .46), Energy (ATP and Energy Coupling .77, Enzymes .70, Mitochondria .55, Cellular Respiration .33, Photosynthesis .12), Genetic Information (DNA Replication .15, Transcription .38, Translation 0, Gene Regulation 0), Cell Division (Cell Cycle .50, Mitosis .28, Meiosis 0).


## Assets copied into project (2026-11-20)
- assets/fonts/*.woff2 (Aleo-variable, Aleo-variable-italic, SUSE-variable, IBM_Plex_Mono-400/500/600)
- assets/icons/*.svg = repo frontend/public/design/sapling/originals/icon-*.svg (brand icons, filled; recolour via CSS mask). Names: achievements, bulb, calendar, check, chevron-down/left/right/up, clover, cross, error, file, home, leaf, library, minus, nofitication, plus, search, send, setting, social, study, trees
- assets/logo/logo-letters.svg (wordmark, aspect 1294.89x395.02), logo-symbol.svg, sapling-icon.svg
- Repo CSS kept at repo paths for reference: frontend/src/app/globals.css (read by line range!), frontend/src/components/study/*.module.css, quiz/question/question.css, quiz/results/results.css, studyGuide/reader/**/*.module.css, studyGuide/shared/pieces.module.css

## Shell specifics
- --sidenav-bg #688443. Rail tokens inside: text #fff, dim rgba(255,255,255,.98), muted rgba(255,255,255,.96), border rgba(250,248,243,.14), active fill (--bg-soft) rgba(250,248,243,.16), hover = half of that.
- SideNav: width 200, height 100%, radius 0 16px 16px 0, padding 16px 10px, flex column gap 1. Logo link: height 34 + padding-bottom 14, border-bottom, margin-bottom 8; wordmark 112px wide at left 6, filter brightness(0) invert(1). Group header slot 32px tall, .label-micro at left 10 / bottom 6, line-height 14. Rows: min-height 38, padding 6px 12px, gap 10, radius 4, 13px, active 600 + fill. Icons 15px. Footer: margin-top 4, padding-top 10, border-top; "Collapse" row (panel icon: rect 3,3 18x18 rx2.5, path M9 3v18, chevron M16 9l-3 3 3 3; stroke 1.8 round); profile block padding 10px 0 4px, link padding 6px 12px gap 10 radius 6, Avatar 30 (palette ["#4e873c","#3e6f8a","#a8456b","#b4862c","#7b4b99","#b4562c"][charCode%6], initials, font size*0.36, 600, border 1px rgba(0,0,0,.08)), name 13/600, "Account" 11px, gear 15.
- Nav sections: Learn [Dashboard home, Tutor clover, Tree trees, Study study]; Organize [Library library, Calendar calendar]; Community [Social social, Achievements achievements]; Tools [Grades star, Notetaker pencil, Course Planner planner]. Quiz/Flashcards/Study guide keep "Study" lit.
- Stroke icons (24 viewBox, stroke 1.8 round): star "M12 2l3 7h7l-5.5 4.5L18 21l-6-4-6 4 1.5-7.5L2 9h7z"; pencil "M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"; planner "M9 4h6a1 1 0 0 1 1 1v1H8V5a1 1 0 0 1 1-1zM16 6h2a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h2M9 11l1 1 2-2M9 16l1 1 2-2M14.5 11h2.5M14.5 16h2.5"; sparkle "M12 2l2.5 7L22 11.5l-7.5 2.5L12 22l-2.5-8L2 11.5 9.5 9z"; fire "M12 2s5 4 5 9a5 5 0 0 1-10 0c0-3 2-4 2-7 2 2 3 3 3 5 1-2 0-5 0-7z"; check "M5 12l5 5L20 7"; x "M6 6l12 12M18 6L6 18"; doc "M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6"; flask "M9 3h6M10 3v6l-5 10a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-10V3"; search "M11 19a8 8 0 1 1 0-16 8 8 0 0 1 0 16zM21 21l-4.3-4.3"; send "M22 2L11 13M22 2l-7 20-4-9-9-4z"; bell "M18 8a6 6 0 1 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M14 21a2 2 0 0 1-4 0"; chev "M9 18l6-6-6-6"; plus "M12 5v14M5 12h14"; up "M12 19V5M5 12l7-7 7 7". (check, cross, search, send, plus, file, bell also exist as brand icons and those win.)
- ShellFrame: row, 100dvh; main flex 1 scroll; Report corner button .shell-corner-actions (absolute bottom 20 right 24) holding one .shell-action (30x30, 1px border, r 6, bg-panel, muted, icon "error" 16).
- TopBar: flex, align flex-end, space-between, padding 22px 32px 16px, border-bottom, bg --bg, sticky; breadcrumb .label-micro mb 4; h1 .h-serif 30px/500; subtitle 13px text-dim mt 4; actions gap 8.
- BackLink: .btn, height 40, padding 0 14px, gap 6, 13px, chevron-left 12.

## Base classes (globals.css)
- body 14px/1.5 SUSE, bg --bg. ::selection accent.
- .h-serif: display font, -0.015em, 500, lh 1.15. .body-serif: Aleo 400 lh 1.6. .mono: Plex, -0.02em.
- .label-micro: mono 10px, 0.14em, uppercase, text-muted.
- .chip: inline-flex gap 6, padding 3px 9px, r-full, 11px mono, 0.02em, uppercase, bg-soft / text-dim / 1px border. --accent: accent-soft, sap-600 text, accent-border. --warn/--err/--info: soft bg + tone text, no border.
- .btn: inline-flex gap 8, padding 8px 14px, r 6, 13px/500, 1px border, bg-panel, text. hover: border-strong + bg-subtle. --primary: brand-forest fill, white, hover brightness 1.05; disabled opacity .55. --ghost transparent. --danger err text + rgba(168,58,58,.3) border. --sm 5px 10px/12px. --lg 9px 18px/14px/600. --xl 14px 32px/16px/600. --link: no padding/border, 13px/400 text-muted, hover text; active = text + 1px accent underline.
- .card: bg-panel, 1px border, r-lg 16, shadow-sm.
- .seg: flex baseline; .seg__opt (label-micro) padding 6px 1px, margin-right pad-lg(16), 2px transparent bottom border; checked: text colour + accent underline; disabled .4.
- .answer-option: flex gap 14, padding 16px 18px 16px 16px, 1px border-strong, r-md 10, bg-panel, shadow-sm; letter cap 28x28, 1px border-strong + 2px bottom, r 6, bg --bg, mono 13/500; mark 22px circle white glyph; selected: tone border + 7% tint + inset ring, cap filled; correct: --positive 9% tint, text 600; chosen-wrong: --state-struggle 7% tint, line-through; muted: transparent, border, muted text.
- .progress-dots column rail w/ 1px line; current: ring 1.5px accent; done: filled accent; todo: smaller, border-strong; outcome correct=positive, incorrect=err. Step variant: 32px numbered circles.
- .inline-banner: flex gap 14, padding 12px 22px, border-bottom, 13px text-dim; accent tone = accent 6% tint. actions gap 12.
- .switch: 36x20, r-full, border-strong; on = brand-forest; knob 16px white, top/left 2, translateX(16px), shadow 0 1px 2px rgba(0,0,0,.2).
- .skeleton: shimmer gradient bg-soft → bg-subtle → bg-soft, 400px, 1.8s linear, r 6.
- .sheet-backdrop: ink-900 45%.
- :focus-visible 2px accent outline, offset 2.
- --alert-warn #e87734, --alert-err #e94b5c (dashboard streak/notification one-offs).

## Icon usage rule (learned 2026-11-20)
CSS mask icons render as solid squares in screenshots/exports. Use <img src="assets/icons/{tone}/{name}.svg" width height style="display:block;flex-shrink:0">. Tones generated: white, muted #6f6857, dim #3f3b31, ink #1a1814, forest #445D22, accent #597536, plum #7A4A78, warn #b4562c, info #3e6f8a, err #a83a3a, positive #3a7d4e, gold #c89b5e. Add white-space:nowrap to chips/pills (capture uses wider fallback fonts).

## Built so far
- SideNav.dc.html (child DC, prop active = nav href; LINKS map inside logic names which pages exist).
- Study Hub.dc.html = faithful recreation of the existing hub at 1440x900 with spec data (BIO 201, Midterm 2 Fri Nov 20 / Final Tue Dec 15, "today" Wed Nov 11 2026). Reuse its literal styles for hub/tiles/rail/Daily goal/Quick Reviews/Recent Activity. Status labels in hub: Mastered / Learning / Struggling / Not Started; fills TC mastered #3a7d4e, progress #c89b5e, review #b25855, new #9a9a9a; text SC #49671d / #b4562c / #a83a3a / #6f6857; dark-block arcs sap-300 #a1bc83 / #F0C75E / #F08A80 / rgba(255,255,255,.4).
- Stage mapping agreed (user chose existing tiers): Seed→Unexplored (hub: Not Started), Sprout→Struggling, Sapling→Learning, Tree→Mastered, Wilting→keeps tier + "Last seen N days ago" (stale). Concept data used: Cell membrane M94, Organelles M91, Membrane transport S38, Osmosis L62, Cell cycle L58, Cell cycle checkpoints L47 (stale 12d), Mitosis S36, Meiosis S28 (misconception), Cytokinesis new (ready; prereq Cell membrane). Genetics all new; Metabolism: Enzymes L62, Cellular respiration new, Photosynthesis new. Courses: BIO 201 Cell Biology (#3e8030), MATH 151 Calculus I (#2868b0), PHIL 110 Ethics (#7030a8).
- User decisions: sample data = spec set; mastery = existing 4 tiers + blob nodes, rewrite spec stage strings; dark frames skipped; hub additions folded into existing panels; question container undecided → card from existing panel tokens; Definitive/Mixed/Conceptual selector undecided → left out (spec body); all states for both examples; delivery = recreations + steps 1–3 first. AI learning system = PR #866 (could not open; need branch name).

## Recreated existing screens (all 1440x900 frames, canvas mode, fonts via @font-face in helmet)
- Study Hub.dc.html, Study Guide.dc.html (reader, guide "Meiosis", sections 01 What meiosis does / 02 Prophase I / 03 Meiosis I and meiosis II / 04 Mitosis basics [mastered one-line]), Knowledge Tree.dc.html (graph via sapling-graph.js, node panel open on Meiosis), Settings.dc.html (Preferences tab; tabs column on the right; rows = label + CustomSelect/Toggle; settings Toggle = 36x20, on: accent #597536, knob left 18).
- sapling-graph.js → window.SaplingGraph {nodePath(id,r,cx,cy), shadeFor, radiusFor, opacityFor, tierFor, conceptMark(id,mastery,tier,courseColor,isRoot)->{d,fill,opacity} in a 30x30 box, conceptBeforeRing, linkSegment, edgeWidthFor, MASTERY_PALETTE}. Load with <script src="sapling-graph.js"> in helmet; poll for window.SaplingGraph in componentDidMount then forceUpdate. NEVER put sc-if inside <svg> (it does not render); sc-for inside svg works.
- Existing quiz question vocab (question.css): stem 26px/1.5 max 720; column 880; options gap 12; verdict card = .card padding 12px 16px, line 16px, explanation 14px/1.6 text-dim; written field = .field padding 10px 12px, serif for numeric/short answers, status mark 22px circle at right; generating = title 26px + detail + 6px bar; Leave dialog body 13px dim + right-aligned actions; Toggle pill (bg-soft container padding 3 gap 2; option 7px 15px 13px; on = brand-forest fill, white, 600).

## New quiz design system (decided 2026-11-20)
- Session = full-screen focus mode on --bg, no app nav. Top bar 64px (X, course muted + topic 600, centered "Question 4 of 12" over 6px bar, XP gold star + mono number, flame + streak, "?" button). Meta row 52px (concept pill with blob dot, .chip skill, EXAM DISTANCE pips, source pill, .chip--info "Returning concept"). Question card 880 wide: bg-panel, 1px border, r16, shadow-sm, padding 32; prompt SUSE 22px/1.35 600 (Exam Twin switches to Aleo 400). Action bar 84px: Hint (.btn 44px with 3 pips) + "Study guide" link | wager Toggle pill with stakes caption | Skip (.btn 40px, lock icon) + Check (.btn--primary 40px).
- Accent = app --accent #597536 / brand-forest #445D22 (not the per-course quiz accent the old quiz used).
- Tones: correct #3a7d4e on #e1ecd7; incorrect marks/borders #b25855 (state-struggle) on #f5d8d3; partial #b4562c on #f7e6d8; hint/info #3e6f8a on #dfe9ef; XP gold #c89b5e. Verdict text always --text.
- Hint cards: bg-subtle, 3px info left border, r10. Ghost (correct value) = 1.5px dashed #3a7d4e pill. AI annotation = 2px #b25855 outline + small panel chip with sparkle.
- Demo XP: Sequence Q4 (distance 2, struggling concept): correct with Certain = "+8 base · +4 weak topic bonus · +25 wager = +37 XP"; incorrect with Fairly sure = "+0 base · −5 wager = −5 XP"; partial XP is NOT defined by the spec (shown as half base, Unsure wager; flagged to user). Q5 Compare: "+12 base · +6 weak topic bonus · +25 wager = +43 XP".
- Prereq banner reading: banner sits above the prerequisite's own question (chip "Mitosis") on info-soft.
- Files: Quiz Shell.dc.html (steps 2+3 frames), Quiz Component Library.dc.html (step 1).

## Status after batch 1 (2026-11-20)
- Done: recreations (Study Hub, Study Guide, Knowledge Tree, Settings, SideNav child), Quiz Shell.dc.html (20 frames, steps 2+3; prop only=<frame id> renders one frame for embedding), Quiz Component Library.dc.html (step 1: tokens, shell embed, hint/skip/wager specimens, 5 scaled shell embeds, 18 empty states with Example A, mastery nodes).
- Quiz Shell frame ids: 4-default, 4-progress, 4-2-returning, 2-7-shortcuts, 4-5-checking, 4-5-error, 5-2-wager, 5-1-hint-1/2/3, 5-1-skip-locked, 5-1-skip-anytime, 5-1-stuck, 5-1-solution, 5-5-correct, 5-5-partial, 5-5-incorrect, 5-5-explain, 6-1-drawer, 6-2-banner.
- Library component markup (inside sc-if c.k1..k18) is the base for steps 4-5 (all states x both examples). Prompts I had to add because the spec gives none: 7.3 "Match each drug to its mechanism.", 7.4 "Label the parts of the heart.", 7.8 helper "One line of this solution is wrong. Click it, then write the fix.", 7.12 "Place each substance on the pH scale.", 7.14 "Compare mitosis and meiosis.", 7.17 "Correct your classmate's misconception."
- Open questions for the user: partial-credit XP rule; "Wilting" shown as Stale badge on existing node; added prompts above; MATH 151 concept list for the diagnostic state (spec only names Derivatives, Chain Rule); PR #866 branch name; heart diagram is a schematic.
- Remaining per 17.2: step 4 (7.1-7.9 all states, both examples), 5 (7.10-7.18), 6 (session start, leave dialog, generating), 7 (summary x2), 8 (study guide additions), 9 (hub with/without resume + settings Quiz section), 10 (launcher states), 17.3 prototype. Dark frames skipped by user.
- Screenshot technique: show_html first, then save_screenshot steps with document.documentElement.style.zoom and window.scrollTo to a frame id.

## SVG rule (verifier, 2026-11-20)
Text holes inside <svg><text> do NOT paint (runtime wraps them in a span). Attribute holes in SVG work. Render any data-driven SVG label as an absolutely positioned HTML span in an overlay div (left = x, top = baseline y, transform translate(-50%,-100%), white-space:nowrap). Applies to the Quiz Launcher Map view and Session Summary nodes. Knowledge Tree.dc.html already does this.

## Component frames architecture (steps 4-5), built 2026-11-20
- "Quiz Components 7.1-7.9.dc.html" = copy of Quiz Shell with the question parametrised (f.course/topic/concept/skill/pips/source/prompt/dot, card style holes f.cardBg/cardRadius/promptFont/promptWeight, f.isExam/examTag, f.hasTimer/timer/timerBorder/timerBg) plus a generic block renderer: <sc-for f.blocks as b> with sc-if per b.isBanner/Note/Lines/Toolbar/Tray/Options/Lock/Buckets/Stage/Table/Sliders/Chat/Fields/Rubric. Group grid uses grp.cols. Logic: groups = QuizKit.build(QuizData4(K), F, FB, G). Helmet loads sapling-graph.js, quiz-kit.js, quiz-data-4.js.
- For step 5: copy that file to "Quiz Components 7.10-7.18.dc.html" and replace "quiz-data-4.js"→"quiz-data-5.js" and "QuizData4"→"QuizData5" (run_script), then write quiz-data-5.js.
- quiz-kit.js (window.QuizKit): card(text,kind,{ghost,ai,font,op,tf,grip}), kinds/tones: plain sel right wrong part lift empty target muted flag. Blocks: note(text); banner(kind goal|reached|time,title,text,right); tray(label,cards,emptyText); buckets(cols,[bucket(name,items,tone,hint,minH)]); lines(rows,opts)/code(rows) with row(pre,{tag,post,blank,blankTone,blankW,blankH,bg,rule,hl,center,mark,ghost,ai}); stage(w,h,paths,tags,{bg,border}) with P(d,stroke,sw,{fill,dash,marker:'url(#mk-a|g|r|i)',op}), L(x1,y1,x2,y2), C(cx,cy,r), R(x,y,w,h,r), tag(x,y,text,variant,{w,h,ws,tf,fw,font,color,border,mark}) variants node slot chip input label ghost ai tip num right wrong sel target lift (tags are centred on x,y); options([opt(text,kind plain|sel|right|wrong|muted,{font,ai})]); lock(off|ready|done,text); sliders([sl(label,value,pct,min,max,color)]); toolbar(drawn,text); table(cols,head,[tr(label,[cell(text,kind,{ph,caret,ghost,ai})],last)],{w,align}); chat([msg('ai'|'me',text,{role,icon,ai})]); fields([fld(text,{label,ph,off,tone,w,h,area,font,size,status,mark,unit,unitPh,unitTone,btn:'dim/mic'|'err/stop',send:true|'off',hint,ghost,ai})]); rubric([rr(text,kind)],title).
- Data shape: window.QuizDataN = K => [{num:"7.1",name:"Sort",ex:[{key:"A",meta:{course,topic,concept?,id?,tier?,mastery?,color,skill,dist},prompt,exam,states:{empty:{c:[blocks]},progress:{c},correct:{c,text,wager?},partial:{c,text,mis},incorrect:{c,text,mis,wager?}}}]}]. A state may set seq:"empty|dragging|correct|partial|incorrect" to use the shell's built-in mitosis list (7.2A), label (state label override) and frame:{...overrides, e.g. isExam,examTag,hasTimer,timer,cardBg:"#ffffff",cardRadius:"4px",promptFont:K.SERIF,promptWeight:400,cardBorder}.
- XP line is computed by the kit (base by distance, +50% if tier struggling, wager Certain +25/−15, Fairly +10/−5; partial = half base, Unsure). Wager defaults: correct→certain, incorrect→fairly, partial→unsure.
- Frame ids: "7-1a-empty" etc. Labels "7.1A – Sort – Empty".
- Line icons added (stroke style): assets/icons/{white,muted,dim,ink,err,warn,info}/{mic,stop,lock,clock,target}.svg.
- Step 5 plans: 7.10 Highlight A = lines (poem rows, hl on selected), B = table (Trial / Measurement, 6 rows, selected cell tone sel); 7.11 Build = buckets (one bucket "Your proof", ordered cards) + tray; 7.12 Position = stage (scale line + marker tags) + tray; 7.13 Calculate = fields (answer + unit) + lines "Show your working" steps; 7.14 Compare = table (2 value columns); 7.15 Rank = buckets/cards numbered + fields; 7.16 Explain = fields (area, mic states Idle/Recording 0:12/Transcribing/Done) + rubric; 7.17 Dialogue = chat + fields + "Finish conversation" + rubric; 7.18 Exam Twin = frame overrides around Calculate A and Explain A, timer 12:00, amber at 1:00, banner time "Time's up. Your answer was submitted.".

## Steps 4-5 status (2026-11-20, later)
- Files: Quiz Components 7.1-7.3 / 7.4-7.6 / 7.7-7.9 (quiz-data-4.js, slices 0-3, 3-6, 6-9) and 7.10-7.12 / 7.13-7.15 / 7.16-7.18 (quiz-data-5.js). ~30 frames each. NOT yet visually verified: my own preview iframe died after loading an 84-frame page + screenshot (capture overload), so rely on ready_for_verification. Keep pages ≤ ~35 frames; marks render through sc-if x.hasMark.
- Kit additions: STATES now empty, progress, voice1-3, warn, correct, partial, incorrect, timeup; state.as = verdict kind for extra states; action(label,text); bucket(...,dir 'row'|'column'); fld dot/spin.
- Prompts I added where the spec gives none: 7.3A "Match each drug to its mechanism.", 7.3B "Connect the nodes to show how a rise in interest rates reaches aggregate demand. Label each arrow.", 7.4A/B "Label the parts of the heart." / "Label the circuit components.", 7.7B "What does this code print?", 7.8B "Find the flaw in this argument.", 7.9B "Complete the function.", 7.12A/B, 7.14A/B "Compare mitosis and meiosis." / "Compare TCP and UDP.", 7.17A/B. Also wrote: exam lines, misconception chips, feedback texts, Dialogue rubrics and student replies, STAT 200 sigma (10), ISS/econ sample answers.
- Remaining: steps 6-7 (session start, leave dialog, generating, session summary x2), 8-9 (study guide/hub/settings additions on copies of the recreations), 10 (launcher states), 17.3 prototype.

## BLOCKER: Quiz Components pages freeze the browser tab (found 2026-11-20)
- All six "Quiz Components *.dc.html" hard-hang on load (verifier confirmed in a fresh iframe; it also killed my own preview for the rest of that session). They are now DISABLED: logic renders zero groups unless prop show is set (`this.props.show ? D(K).slice(a,b) : []`). Do NOT surface them with show set, and do not load them in a preview you still need.
- Ruled out offline (run_script sandbox, cannot hang anything): kit + data build in ~10 ms with the real F; real support.js compileTemplate + render of the 30-frame page takes ~30 ms and 7,024 elements; hole resolver fine; template tags balanced; contentKey attribute stripping fine. So it is NOT a JS loop in logic or the DC runtime. Remaining suspects: browser layout/paint of something in the generic block markup (stage SVG markers/dashes, grip radial-gradient, dashed pills, card overflow rules), or the host/editor choking on the script-assembled file (it was built with run_script from Quiz Shell.dc.html, data-props was regex-replaced with "{}", three helmet scripts).
- Next steps: (1) in a FRESH session with a live preview, use Probe.dc.html (props file, which) to load ONE frame: 7-2a-empty first (no blocks). If even that hangs, the shell patches / file assembly are at fault → rebuild the file with dc_write instead of run_script. If it loads, try 7-1a-empty (tray+buckets), 7-2b-empty and 7-3a-empty (stage) to find the block. (2) Cheaper alternative: rebuild a components page from scratch with dc_write using a much smaller template (one block kind at a time), verifying after each addition.
- The data files quiz-data-4.js / quiz-data-5.js and quiz-kit.js are sound and reusable.
- Study Guide.dc.html and Settings.dc.html still need a verifier pass.

## CORRECTION to the blocker above (2026-11-20, after second verifier pass)
- The "pages freeze the tab" diagnosis is UNPROVEN. The second verifier's preview was dead on arrival even for a 1.7KB static SVG, so the first verifier's "hangs on plain load" was almost certainly measured on an already-dead preview. The only thing proven to kill a preview: the original 84-frame page plus a zoomed html-to-image capture. Offline evidence says the pages are fine.
- Current state: each Quiz Components file has a boolean Tweak "show" (default false) and a short "Frames are switched off" note. With show off nothing heavy renders.
- Plan: ask the user to open "Quiz Components 7.1-7.3.dc.html" and turn on show. If 30 frames render, set the default to true in all six files (logic: this.props.show ?? true; data-props default true) and run verification on each. If it freezes, bisect with Probe.dc.html.
- No working preview existed for me or the verifier for the rest of that session. Unverified in any browser: Study Guide.dc.html, Settings.dc.html, six Quiz Components files, Probe.dc.html. Source review of Study Guide and Settings found no defects (rail sticky top 96px equals the source's 80px fallback + 16px).
- Never capture a page with more than ~30 frames; never zoom-capture a multi-frame canvas page. Capture single frames via the "only" prop instead.

## Blocker closed (2026-11-20)
- User turned on show in "Quiz Components 7.16-7.18": 37 frames, 5,572 elements, tab responsive. The pages do not freeze. show now defaults to true in all six files.
- My preview and the verifier's are still dead this session; use eval_js_user_view / screenshot_user_view after show_to_user for checks.
- Seen in the user's view: tall submitted states (Explain with rubric, Dialogue with rubric) scroll inside the card as the spec allows; Explain's field now shrinks to its text in submitted states.

## Steps 6-7 built (2026-11-20)
- Quiz Session.dc.html: 13.1 Session Start (Practice, Exam Twin mode), 13.2 Leave dialog (over Quiz Shell frame 4-progress), 13.3 Generating skeleton, 9 Session Summary (Practice, Exam Twin). Frame ids 13-1-practice, 13-1-exam, 13-2-leave, 13-3-generating, 9-practice, 9-exam. Checked in the user's view: all six render, nothing overflows (the "overlaps footer" hit on 13.2 is the embedded shell's own footer, a false positive); summaries have 180-250px spare above the footer.
- User said "go ahead" after I listed the defaults (partial XP, Stale badge, added prompts/copy, no Definitive/Mixed/Conceptual selector) → treat as accepted. Still unknown: PR #866 branch; MATH 151 concept list for the launcher's new-course state.
- Next: steps 8-9 (copy Study Guide.dc.html / Study Hub.dc.html / Settings.dc.html and add the spec's elements), step 10 (Quiz Launcher), 17.3 prototype. Start a fresh session if context is tight; everything needed is in this notes file.
