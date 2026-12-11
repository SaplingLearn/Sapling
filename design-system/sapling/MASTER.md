# Sapling design system: master rules for the ui-ux-pro-max skill

> This file was written by hand from the code. It is not generated, so never
> regenerate it with `--force`. Page files in `pages/` override it for one screen.
>
> The code is the source of truth. If anything here disagrees with these files,
> the files win and this one is out of date:
> - `frontend/src/styles/tokens.css` and `frontend/src/styles/theme.css` (every value)
> - `frontend/design-system/brand.md` (the brand book)
> - `.impeccable.md` (design context and anti-references)
> - `frontend/src/components/ui/` (the components, with a story each)

**Product:** AI study companion for students: a knowledge graph of what you are
learning, a tutor (Clov), quizzes, flashcards, study guides, a gradebook.
**Feel:** a thriving plant in a quiet library. Alive, but calm and focused.
**Mode:** light only. **Density:** compact (`html[data-density="compact"]`).

---

## Rules that override the skill's defaults

- Do not suggest a new palette, font pairing or style. Sapling has one.
- Never write a hex value or a px literal in a component. Use the tokens through
  Tailwind v4 classes (`bg-bg-panel`, `text-text-dim`, `rounded-md`, `text-md`).
  Tailwind is the one styling method: no inline styles, no new CSS modules.
- Use `src/components/ui` before building anything. No hand-built modals or menus.
- No blur, glass, frosted or translucent panels. Modal overlays do not blur.
- No grids of identical rounded cards (icon + heading + line). Lead with type,
  spacing and layout instead.
- No gradient text, purple-to-blue gradients, neon or cyan, "AI-powered" pills,
  a hero of one big number with a small label, or dark UI with glowing chrome.
- No GSAP and no scroll-triggered reveals. Motion uses the CSS tokens below.
- No emoji in the interface. Icons come from `src/components/Icon.tsx`.

## Colour

All values live in `tokens.css`. Roles, not hex:

| Role | Token | Value today |
|---|---|---|
| Page background | `--bg` | `#faf8f3` (warm paper, `ink-0`) |
| Raised surface (cards, panels, dialogs, menus) | `--bg-panel` | `#fdfcf9` |
| Quiet fill, hover row | `--bg-subtle` | `#f4f1ea` |
| Input | `--bg-input` | `#fdfcf9` |
| Body and heading text | `--text` | `#1a1814` |
| Secondary text | `--text-dim` | `#3f3b31` |
| Hints, labels | `--text-muted` | `#696252` (AA on every surface) |
| Lines | `--border` / `--border-strong` | warm ink at 10% / 18% |
| Primary action fill (white text, 7.4:1) | `--brand-forest` | `#445D22` moss olive |
| Primary hover | `--brand-forest-hover` | `#384E19` |
| Brighter CTA / highlight | `--brand-forest-bright` | `#597536` |
| Focus, selected state | `--accent` | `#4e6a2d` |
| Side nav rail | `--sidenav-bg` | `#5f7a3b` |
| Green tints | `--sap-50` to `--sap-900` | olive ramp; never invent a new green |

Status colour carries meaning, never decoration:

- Mastered / correct: `--positive`, `--state-mastery` (`#3a7d4e`)
- In progress: `--state-progress` (amber)
- Struggling: `--state-struggle` (`#b25855`)
- Messages: `--warn`, `--err`, `--info`, each with a `-soft` background for chips and banners
- Course colours: the ten `--c-*` category hues. Grades: `--grade-a` to `--grade-f`.
- Public pages (landing, careers, news) use `moss-*`, `leaf-*`, `paper-*`, not the app's `ink-*`.

There is no blue brand colour. `--c-sky` and `--info` are the only blues, and
both are status or category colours.

## Type

- UI chrome: **SUSE** (`--font-sans`). Labels and numbers stay SUSE with tabular figures.
- Headings, brand moments, long-form prose and the tutor's voice: **Aleo** (`--font-serif`, `--font-display`).
- Production heading face is **Gummi**, licensed for saplinglearn.com only. Use
  `var(--font-gummi)`, never a bare `'Gummi'`, and never commit a Gummi file.
- Code, ids, pasted tokens: system monospace (`--font-code`).
- Scale (no other sizes): `fs-2xs` 10, `fs-xs` 11, `fs-sm` 12, `fs-md` 13 (body),
  `fs-base` 14, `fs-lg` 16, `fs-xl` 18, `fs-2xl` 22, `fs-3xl` 26, `fs-4xl` 30
  (screen title), `fs-5xl` 32 (display numeral), `fs-6xl` 42 (page title).
- Sentence case. Short, plain labels: "Upload notes".

## Space, radius, depth

- Spacing is `--sp-N` = N x 2px (`--sp-4` = 8px, `--sp-8` = 16px). No odd values.
- Compact density (the app default): `pad-sm` 8, `pad-md` 12, `pad-lg` 16,
  `pad-xl` 22, rows 34px (`--row-h`).
- Radii: `r-xs` 4 (small marks), `r-sm` 6 (buttons, fields), `r-md` 10 (menus),
  `r-lg` 16 (cards, dialogs), `r-xl` 22 (hero surfaces), `r-full` (pills).
  Quiz v2 has its own `r-quiz` 14 and `r-quiz-key` 12.
- Shadows are faint and green-tinted (`rgba(25, 37, 11, ...)`): `shadow-sm`
  resting cards, `shadow-md` hover and popovers, `shadow-lg` dialogs and menus.
  Every raised surface also has a `border`.

## Motion

- Entrances fade and rise a few pixels: `--dur` 220ms with `--ease` or `--ease-out`.
- Press feedback `--dur-instant` 60ms; small changes `--dur-fast` 140ms;
  large surfaces `--dur-slow` 420ms / `--dur-slower` 600ms.
- Nothing bounces or flashes. Respect `prefers-reduced-motion`.

## Components (`src/components/ui`)

- One primary `Button` per surface. Cancel, Done and similar are `Button variant="link"`.
- Status label: `Chip`. Custom-hue label (grade, role, rarity): `Badge`.
- View switch: `Toggle`. Choice inside a form: `SegmentedControl`. On/off: `Switch`.
- Blocking decision: `Dialog`. Help or details beside the page: `Sheet`.
  Read-mostly list: `PanelModal`. List of actions: `Menu`. Small detail: `Popover` / `Tooltip`.
- Filters: `FilterPills`. Search: `SearchField` / `SearchFieldMenu`. Inline message: `InlineBanner`.
- Empty list or screen: `EmptyState` that says what will appear and offers one action.
- App shell: `ShellFrame`, `SideNav`, `TopBar`. Screens live inside it.
- A new component gets a story beside it, an export from `index.ts`, and a
  `npm run design-system` regeneration in the same PR.

## Writing

- Speak to the student as "you". Direct and warm, never cute.
- Say what happened and what to do next: "Couldn't upload that file. Try again."

## Pre-delivery checklist

- [ ] Every colour, size, radius, shadow and duration is a token
- [ ] Built from `src/components/ui`; anything new has a story
- [ ] One primary action per surface
- [ ] No blur, glass, card grids, gradient text or emoji
- [ ] WCAG 2.1 AA: text colours from the tokens (never an opacity dim on text),
      visible keyboard focus, focus handed on when a control removes itself
- [ ] New student surface or state added to `frontend/e2e/a11y.spec.ts`
- [ ] `prefers-reduced-motion` respected
- [ ] Checked at 375, 768, 1024 and 1440px; no horizontal scroll on mobile
