# Quiz v2 — UI gaps against the handoff

**Method, so you can re-run it.** Every visible string in each reference frame was
extracted and checked against every string in `frontend/src/components/quizV2/`. A
design string absent from our source is either missing UI or different copy. Demo
content ("BIO 201", "Maya Ellis", "Anaphase", "Osmosis") is noise and is excluded
below.

Re-run after any batch of fixes:

```bash
# strings in the frames that appear nowhere in our quiz v2 source
python docs/design/scripts/ui_gap_scan.py      # see §6 for the script
```

Counts at the time of writing (design strings with no match in our code):

| Frame file | Unmatched | Of which real gaps |
| --- | --- | --- |
| `Quiz Shell.dc.html` | 36 / 50 | high — the session screen |
| `Quick Reviews.dc.html` | 26 / 42 | high — the done screen is absent |
| `Quiz Launcher 7.dc.html` | 46 / 68 | high — several whole sections |
| `Quiz Retry Round.dc.html` | 10 / 16 | medium — copy mismatch throughout |
| `Quiz Session.dc.html` | 13 / 35 | medium — summary stats |
| `Quiz Simulation.dc.html` | 32 / 68 | medium — mostly per-type affordances |
| `Quiz Setup.dc.html` | 5 / 20 | low |

---

## 1. The session screen (`Quiz Shell.dc.html`) — the most-seen screen

Missing outright:

| Design element | Note |
| --- | --- |
| **"All 3 used"** | the hint pips' exhausted state. We draw three pips and never say they are spent. |
| **"Worked solution"** | §4.23/§4.22 show a worked solution in feedback for `steps` / `calc`. Not built. |
| **"See in your study guide"** | a link from feedback into the guide at the cited place. |
| **"−12 XP"** on the question screen | we show the wager's stake in the footer; the frame also shows the running XP delta. |
| **"Let's check the foundation first"** | the prerequisite warm-up banner. `is_prereq_warmup` exists on the item and nothing renders it. |
| **"Lecture 7, slide 14"** | the source citation chip on the question. We show a grounding chip ("General practice") but not the locator. |
| **Drag affordance copy** | "Drag the first stage here", "All four stages are placed." — the empty and complete states of a drag target. |

Deliberately excluded, but **the frame has it and the owner should confirm**:

- **"What got you stuck?"** and its four reasons ("Forgot a rule or formula", "Don't
  get the concept", "Misread the question", …), then **"You said: …"** and the full
  worked solution. This is the `5-1-stuck` / `5-1-solution` pair. It was excluded on
  the reading that §19.4 Q4 limits the help ladder to H1–H3, "exactly the rungs that
  do not show a solution". The design clearly includes it. **One of the two is wrong
  and it is not my call.**

## 2. Quick reviews (`Quick Reviews.dc.html`)

`16-review-card` is built. **`16-review-done` is not built at all** — a quick review
currently ends on the generic "Session complete" summary.

Missing: "Quick review complete", "+40 XP", "4 correct · 1 missed", "Answered
correctly", "Time spent", "Concepts kept fresh", "When each comes back", "Worth a
closer look", and the three exits ("Back to quiz launcher", "Open study guide", "Back
to study hub").

Also missing on the question screen during a review: the **"Quick review · Missed on
Nov 8"** meta chip, and **"Review in study guide"**.

## 3. The launcher (`Quiz Launcher 7.dc.html`)

Whole sections absent:

- **Diagnostic entry** — "Map what you know", "Start with a quick diagnostic", "Start
  diagnostic". There is no diagnostic flow in the build at all.
- **"Include prerequisites"** — the toggle exists on Setup as "Warm up with
  prerequisites"; the launcher's own version does not.
- **"Where you stand"**, **"On Midterm 2"**, **"Appears on Midterm 2 and the Final."**
  — the concept detail panel's exam context.
- **"Open in study guide"** from a concept.
- **"Why these types for Midterm 2"** / **"Based on"** — the preset's reasoning.
- **Practice-from-your-files chrome**: "Practice the way you'll be tested", "Practice
  with your own material", "Drop PDFs here, or choose files", "Choose files". Our
  `practice/` pane exists but uses different copy.
- Map view, course menu, focus menu (already known open).

## 4. The retry round (`Quiz Retry Round.dc.html`)

Built, but the copy does not match any of the frame's:

| Design | Ours |
| --- | --- |
| "Fix these 3 to finish" | (different) |
| "Each one comes back as a new version." | (different) |
| "Start retries" | (different) |
| "Retries can't be skipped." | missing |
| "Retry round done" | missing |
| "2 fixed. 1 goes to the top of your study plan." | missing |
| "See summary" | missing |

## 5. The summary (`Quiz Session.dc.html`)

Missing stats the frame shows: **"34 of 50 marks"**, **"of 45:00 used"**, **"Average
confidence"**, **"Answered correctly"**. We show correct/answered and a time chart,
not marks-out-of, budget-used, or calibration.

Leave dialog: the frame's **"Your progress is saved. You can pick up where you left
off."** is not our wording.

## 6. The scan script

```python
# docs/design/scripts/ui_gap_scan.py
import io, re, html, os
REF, SRC = "docs/design/quiz-v2-reference", "frontend/src/components/quizV2"
ours = []
for root, _, fs in os.walk(SRC):
    for f in fs:
        if f.endswith((".tsx", ".ts")) and ".test." not in f:
            ours.append(io.open(os.path.join(root, f), encoding="utf-8", errors="replace").read())
blob = " ".join(ours).lower()

def strings_of(path):
    s = io.open(path, encoding="utf-8", errors="replace").read()
    s = re.sub(r"<script.*?</script>", " ", s, flags=re.S)
    s = re.sub(r"<style.*?</style>", " ", s, flags=re.S)
    txt = html.unescape(re.sub(r"<[^>]+>", "\n", s))
    return [l.strip() for l in txt.split("\n")
            if 4 <= len(l.strip()) <= 60 and re.search(r"[A-Za-z]", l) and "{{" not in l]

for f in sorted(os.listdir(REF)):
    if not f.endswith(".dc.html"):
        continue
    seen, missing = set(), []
    for l in strings_of(os.path.join(REF, f)):
        if l in seen:
            continue
        seen.add(l)
        if l.lower() not in blob:
            missing.append(l)
    print(f"\n== {f}: {len(missing)}/{len(seen)} unmatched ==")
    for m in missing:
        print("   -", m)
```

It over-reports (demo content, and copy we deliberately reworded) and under-reports
(it cannot see layout, spacing, icons or motion). It is a **lead generator**, not a
verdict. The verdict is a frame and a screenshot side by side at 1440×900.

---

## 7. What is NOT caught by the scan, and still needs doing

- **Per-type surfaces** — 21 flat `rounded-sm border` boxes across `TypeC/D/E.tsx`
  where the reference has raised keys: drag cards, diagram labels, sequence rows,
  "Lock in", toolbars, slider thumbs.
- **`revealed` / `disabled` states** — every type's component file shows them; React
  has no equivalent for either.
- **Motion** — `quizV2.module.css` has the 20 `qs-*` keyframes from the simulation and
  most are wired; the per-type entrances are not.
- **Icons** — fixed for the 26 question types (`typeIcons.ts`, from
  `Quiz Setup.dc.html`'s `QT` map). The handoff also ships **347 icon SVGs** under
  `docs/design/quiz-v2-reference/assets/icons/<tone>/`, of which the app's inline
  `components/Icon.tsx` set covers ~41 names. Anything the design uses outside those
  41 is currently absent.
- **Fonts** — no gap. The handoff ships Aleo + SUSE + IBM Plex Mono; the app already
  loads Aleo and SUSE from `src/app/fonts/`. **Gummi is not in the handoff and must
  never be committed** (licensed to saplinglearn.com only).
