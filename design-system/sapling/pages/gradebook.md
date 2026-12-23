# Gradebook overrides

> Overrides `../MASTER.md` for the gradebook only. Code lives in
> `frontend/src/components/Gradebook/` and `frontend/src/components/screens/Gradebook/`.

## Intent

- Adding an assignment and seeing your grade should take as few steps as possible.
- Lean on icons with few words. Every icon-only control still needs an accessible label.
- Grades and deadlines can come from Gradescope; show where a value came from.

## Rules

- Grade colours are `--grade-a` to `--grade-f` only (90/80/70/60 scale). Pair the
  colour with the letter or number; colour alone never carries the grade.
- Numbers are SUSE with tabular figures so columns line up.
- Category groups use type and spacing to separate, not a card per category.
- Dense tables use compact rows (`--row-h`, 34px) and `--bg-subtle` for row hover.
- Wide tables scroll horizontally inside their container on small screens; the
  page itself never scrolls sideways.
- Predicted grades, curves and AI recommendations are labelled as such and sit
  visually apart from recorded grades.
