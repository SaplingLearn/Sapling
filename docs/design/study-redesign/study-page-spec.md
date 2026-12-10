# Study page redesign ("2b"): build spec (BUILT on feat/study-bento; kept for reference)

Owner-approved design. Reference: `Study-page.png` in this folder. Build with the app's own
components and Tailwind token classes (frontend/CLAUDE.md). Sample data in the
mock (CAS CS 111, Midterm Exam 1, "Quiz 1", "Problem Set 2") is illustration only.

## What changes on /study (the Study hub, `frontend/src/components/study/StudyHub.tsx`)

Today: header (title, course picker, three tool buttons), exam tabs, readiness band +
Up Next block, roadmap grid, right rail (daily goal, reviews, recent activity).

New layout, left to right inside the page:

1. **Study sidebar** (about 248px, hairline divider on its right)
   - "Study" page title (same h-serif 42px title as today), then the existing CoursePicker, full width.
   - "All concepts" row (sub line: "N concepts", trailing: course mastery percent).
   - Group "Exams": one row per exam (title, date sub line, trailing readiness percent).
   - Group "Quizzes and homework": the course's other dated assessments, same row shape.
   - Dashed "Add an exam or quiz" button (opens the existing dates editor, as "+" does today).
   - Selected row: solid `brand-forest` fill, white text (sub line slightly dimmed white).
   - Foot of the sidebar: compact Daily goal ("Daily goal", "0 of 30 min", a 6px progress bar).
     Clicking it may open the existing DailyGoalCard in a popover or dialog so the goal stays editable.
   - The sidebar REPLACES the exam tabs (ExamTabs) and the deadlines bell. Selection state is the
     same state the tabs drive today (`st.exam`; none selected = all concepts).

2. **Main column**
   - **Green hero** (one block, `sidenav-bg` fill, white text, radius lg). Left half: big percent,
     "Ready for <exam>" (or "<course> Mastery" for all concepts), date and concept count, the concept
     squares. Right half (hairline divider): "Up Next" with the small ring, concept name,
     prerequisites line and the existing three actions (Start quiz / Make flashcards / Learn).
     It merges today's ReadinessBand and FocusCard. No page title row above it.
   - Below, two columns:
     - Left (about one third): open (unboxed) **concept list**, "On this exam" / "Concepts" label,
       grouped by roadmap category with the existing per-group fraction and bars; one 34px row per
       concept: ring, name, "Next" tag, prerequisite warning mark, the existing "..." menu.
       Selecting a concept keeps today's behaviour (it becomes the focus in the hero).
     - Right (about two thirds): **Study tools** = three boxes.
       - Quiz and Flashcards side by side, same structure: header (tool glyph, name, "All quizzes" /
         "All sets" link), title, one meta line, one tag, one "last / set" row, primary + secondary button.
       - Study guide below, full width, taller: guide title, made/status line, tags, "Open guide";
         a tinted inset panel with "Most room", a labelled section progress bar and four counts.

Dropped from the page: the three header tool buttons, the right rail, Recent Activity.
Keep `railReviews` (the learning loop's review rows passed in by the page) rendered under the
concept list so nothing loses its entry point; flag it in your report.

## Status

Built: StudySidebar, ReadinessHero, ConceptList, StudyTools with the tiles in `components/study/tiles/`.
